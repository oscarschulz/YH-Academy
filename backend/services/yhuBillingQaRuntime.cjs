'use strict';
const express=require('express');
const cors=require('cors');
const {rateLimit}=require('express-rate-limit');
const jwt=require('jsonwebtoken');
const {createClient}=require('@supabase/supabase-js');
const path=require('node:path');
const {assertBillingQaPreview,qaPreviewTesterAllowed,qaPreviewIdentifierAllowed}=require('./yhuBillingQaPreviewPreflight.cjs');
const {createGooglePlaySandboxClaimsRepo}=require('../repositories/yhuGooglePlaySandboxClaimsRepo');
function createQaRuntime({app=express(),env=process.env,makeClient=createClient,sign=jwt.sign,memberRepo,admin,payments,authenticate,nativeSession,clock=Date.now}={}){
  if(!assertBillingQaPreview(env))throw Error('Dedicated billing QA runtime required');
  const member=memberRepo||require('../repositories/yhuUsersSupabaseRepo');
  const db=admin||require('../../config/supabaseAdmin').yhuSupabaseAdmin;
  const payment=payments||require('../../controllers/paymentControllers');
  const auth=authenticate||require('../../middlewares/auth');
  const native=nativeSession||require('../../controllers/nativeSessionControllers').makeHandlers(auth);
  const claims=createGooglePlaySandboxClaimsRepo(db);
  app.disable('x-powered-by');
  app.set('trust proxy',1);
  app.use(cors({origin:(origin,cb)=>{
    if(!origin||['https://localhost','http://localhost','capacitor://localhost'].includes(origin)||origin==='https://'+env.VERCEL_URL) return cb(null,true);
    cb(null,false);
  },credentials:true,allowedHeaders:['Content-Type','Authorization','X-YHU-Native-Store']}));
  app.use(express.json({limit:'16kb'}));
  app.use('/api',(_req,res,next)=>{res.set('Cache-Control','private, no-store');next()});
  const limiter=rateLimit({windowMs:60_000,limit:10,standardHeaders:true,legacyHeaders:false});
  const error=(res,status,message='Dedicated billing QA account required')=>res.status(status).json({success:false,qaOnly:true,message});
  const ownRow=async uid=>{
    if(!qaPreviewTesterAllowed(uid,env))return null;
    const row=await member.getByUid(uid);
    return row?.auth_uid===uid&&row.user_id===uid&&row.raw_data?.billingQaOnly===true&&row.is_deleted===false&&row.account_status==='active'?row:null;
  };
  // Use existing Supabase Auth, not a password mirror or production auth.
  app.post('/api/login',limiter,async(req,res)=>{
    const identifier=typeof req.body?.identifier==='string'?req.body.identifier.trim().toLowerCase():'';
    const password=typeof req.body?.password==='string'?req.body.password:'';
    if(!qaPreviewIdentifierAllowed(identifier,env)||identifier.length>254||!identifier.includes('@')||password.length<1||password.length>128)
      return error(res,401,'Invalid QA email or password');
    try{
      const client=makeClient(env.YHU_SUPABASE_URL,env.YHU_SUPABASE_ANON_KEY,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
      const {data,error:failure}=await client.auth.signInWithPassword({email:identifier,password});
      const uid=data?.user?.id;
      if(failure||!uid||data.user.email_confirmed_at==null||data.user.email?.toLowerCase()!==identifier)return error(res,401,'Invalid QA email or password');
      const row=await ownRow(uid);
      if(!row||row.email?.toLowerCase()!==identifier)return error(res,401,'Invalid QA account');
      const user={id:uid,uid,firebaseUid:uid,email:identifier,fullName:row.full_name||'Billing QA',name:row.full_name||'Billing QA',displayName:row.display_name||'Billing QA',username:row.username||'billingqa',authSessionVersion:Number(row.raw_data.authSessionVersion||0)};
      const token=sign(user,env.JWT_SECRET,{algorithm:'HS256',expiresIn:'2h'});
      return res.json({success:true,qaOnly:true,token,user,message:'QA login successful'});
    }catch{return error(res,503,'QA authentication temporarily unavailable');}
  });
  // Authenticate every protected request with existing session-version checks,
  // then re-confirm it belongs to the explicitly created staging user.
  function protectedQa(req,res,next){return auth(req,res,async()=>{
    try{const row=await ownRow(req.user?.id); if(!row)return error(res,401); req.qaMember=row; next();}
    catch{return error(res,503,'QA account verification unavailable');}
  });}
  app.get('/api/yhu-billing-qa/health',async(_req,res)=>{
    const ready=await claims.ready().catch(()=>false);
    return res.status(ready?200:503).json({success:ready,qaOnly:true,stage:'qa',receiptSchemaReady:ready,paymentsEnabled:env.YHU_GOOGLE_PLAY_QA_ENABLED==='true'&&env.YHU_GOOGLE_PLAY_QA_LICENSE_TESTER_CONFIRMED==='true'});
  });
  app.post('/api/logout',(_req,res)=>res.json({success:true,qaOnly:true}));
  app.post('/api/native-session/enroll',limiter,protectedQa,native.enroll);
  app.post('/api/native-session/refresh',limiter,native.refresh);
  app.post('/api/native-session/revoke',limiter,native.revoke);
  // Minimal authenticated identity contract for the native RevenueCat bridge; no member details.
  app.get('/api/universe/profile',protectedQa,(req,res)=>res.json({success:true,qaOnly:true,profile:{id:req.qaMember.auth_uid,uid:req.qaMember.auth_uid}}));
  app.get('/api/payments/options',protectedQa,(_req,res)=>res.json({success:true,qaOnly:true,paymentProviders:[]}));
  app.get('/api/payments/subscriptions',protectedQa,payment.listMySubscriptions);
  const store=(req,res,next)=>['academy','federation'].includes(req.params.division)&&req.get('X-YHU-Native-Store')==='google_play'?next():error(res,403,'Google Play billing QA only');
  app.get('/api/payments/badges/:division/eligibility',protectedQa,store,payment.getVerifiedBadgeEligibility);
  app.post('/api/payments/badges/:division/revenuecat-sync',limiter,protectedQa,store,payment.syncVerifiedBadgeRevenueCat);
  app.use('/api',(_req,res)=>error(res,404,'Not available in billing QA'));
  // Serve the existing built React assets when opening protected web preview.
  const dist=path.resolve(__dirname,'../../frontend/dist');
  app.use(express.static(dist,{index:false}));
  app.get(/^\/(?:login|settings|dashboard)?\/?$/,(req,res)=>res.sendFile(path.join(dist,'index.html')));
  app.use((_req,res)=>res.status(404).send('Billing QA preview only'));
  return app;
}
module.exports={createQaRuntime};
