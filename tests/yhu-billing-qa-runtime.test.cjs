'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),jwt=require('jsonwebtoken');
const {createQaRuntime}=require('../backend/services/yhuBillingQaRuntime.cjs');
const stage='https://blsdlhrmfwpftotflaan.supabase.co';
const fake=(ref,role)=>'fake.'+Buffer.from(JSON.stringify({ref,role})).toString('base64url')+'.fake';
const id='qa-tester-1234',email='qa@example.com';
const env={VERCEL_ENV:'preview',VERCEL_URL:'qa.invalid',YHU_GOOGLE_PLAY_QA_PREVIEW:'true',YHU_DEPLOYMENT_STAGE:'qa',
YHU_GOOGLE_PLAY_QA_ENABLED:'false',YHU_GOOGLE_PLAY_QA_LICENSE_TESTER_CONFIRMED:'false',
YHU_GOOGLE_PLAY_QA_AUTH_MODE:'supabase',YHU_SUPABASE_URL:stage,YHU_GOOGLE_PLAY_QA_DATABASE_URL:stage,
YHU_SUPABASE_SERVICE_ROLE_KEY:fake('blsdlhrmfwpftotflaan','service_role'),YHU_SUPABASE_ANON_KEY:fake('blsdlhrmfwpftotflaan','anon'),
FIREBASE_SERVICE_ACCOUNT_JSON:'QA_NOT_CONFIGURED',JWT_SECRET:'a'.repeat(64),YHU_GOOGLE_PLAY_QA_JWT_SECRET:'a'.repeat(64),
YHU_GOOGLE_PLAY_QA_ANDROID_PUBLIC_KEY:'goog_SyntheticPublic',YHU_GOOGLE_PLAY_QA_USER_IDS:id,YHU_GOOGLE_PLAY_QA_LOGIN_IDENTIFIERS:email,
BUSINESS_CHAT_EMAIL_NOTIFICATIONS_ENABLED:'false'};
const row={auth_uid:id,user_id:id,id:'synthetic-profile-id',account_status:'active',is_deleted:false,email,full_name:'QA Tester',raw_data:{billingQaOnly:true,authSessionVersion:0}};
test('bounded QA HTTP runtime: actual login contract, verified scope, no other payment or account mutation',async()=>{
 let authCalls=0,checkouts=0,profileEnabled=true;
 const auth=(req,res,next)=>{try{req.user=jwt.verify(req.get('Authorization').replace('Bearer ',''),env.JWT_SECRET);next()}catch{return res.status(401).json({success:false})}};
 const native={enroll:(_req,res)=>res.json({success:true}),refresh:(_req,res)=>res.status(401).end(),revoke:(_req,res)=>res.json({success:true})};
 const app=createQaRuntime({env,authenticate:auth,nativeSession:native,
 makeClient:(url,key)=>{assert.equal(url,stage);assert.equal(key,env.YHU_SUPABASE_ANON_KEY);return {auth:{signInWithPassword:async credentials=>{authCalls++;return credentials.password==='synthetic-only'?{data:{user:{id,email,email_confirmed_at:'2026-12-29'}}}:{error:true}}}}},
 admin:{rpc:async()=>({data:true,error:null})},memberRepo:{getByUid:async uid=>uid===id&&profileEnabled?row:null},
 payments:{listMySubscriptions:(_req,res)=>res.json({success:true,qaOnly:true,paymentPlans:[]}),getVerifiedBadgeEligibility:(_req,res)=>res.json({success:true,qaOnly:true,googlePlayBillingReady:false}),syncVerifiedBadgeRevenueCat:(_req,res)=>{checkouts++;res.status(503).json({success:false,qaOnly:true})}}});
 const listener=app.listen(0,'127.0.0.1');
 await new Promise(r=>listener.once('listening',r));
 const origin='http://127.0.0.1:'+listener.address().port;
 const request=(p,opts={})=>fetch(origin+p,opts);
 const login=(identifier,password)=>request('/api/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({identifier,password})});
 try{
  const h=await request('/api/yhu-billing-qa/health');assert.equal(h.status,200);assert.equal((await h.json()).paymentsEnabled,false);
  assert.equal((await login('old@example.com','synthetic-only')).status,401);assert.equal(authCalls,0);
  assert.equal((await login(email,'bad')).status,401);
  const good=await login(email,'synthetic-only');assert.equal(good.status,200);const data=await good.json();assert.equal(data.qaOnly,true);assert.equal(data.user.id,id);
  const headers={Authorization:'Bearer '+data.token,'X-YHU-Native-Store':'google_play'};
  assert.equal((await request('/api/payments/subscriptions',{headers})).status,200);
  const identity=await request('/api/universe/profile',{headers});assert.equal(identity.status,200);assert.deepEqual(await identity.json(),{success:true,qaOnly:true,profile:{id,uid:id}});
  assert.equal((await request('/api/universe/profile')).status,401);
  assert.equal((await request('/api/universe/profile',{headers:{Authorization:'Bearer '+jwt.sign({id},'live-other-key')}})).status,401);
  assert.equal((await request('/api/universe/profile',{headers:{Authorization:'Bearer '+jwt.sign({id:'other-real-member'},env.JWT_SECRET)}})).status,401);
  assert.equal((await request('/api/payments/subscriptions')).status,401);
  assert.equal((await request('/api/payments/subscriptions',{headers:{Authorization:'Bearer '+jwt.sign({id},'live-other-key')}})).status,401);
  for(const p of ['/api/register','/api/payments/badges/academy/checkout-session','/api/payments/badges/academy/ledger','/api/payments/badges/federation/oxapay-invoice','/api/admin','/api/stripe/webhook','/api/account'])
   assert.equal((await request(p,{method:'POST',headers})).status,404,p);
  assert.equal((await request('/api/payments/badges/academy/revenuecat-sync',{method:'POST',headers:{Authorization:'Bearer '+data.token,'X-YHU-Native-Store':'apple'}})).status,403);
  assert.equal(checkouts,0);
  assert.equal((await request('/api/payments/badges/academy/revenuecat-sync',{method:'POST',headers})).status,503);
  assert.equal(checkouts,1);
  profileEnabled=false;assert.equal((await request('/api/payments/subscriptions',{headers})).status,401);assert.equal((await request('/api/universe/profile',{headers})).status,401);
 }finally{await new Promise(r=>listener.close(r));}
});
