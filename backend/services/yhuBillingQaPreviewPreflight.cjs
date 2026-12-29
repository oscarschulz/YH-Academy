'use strict';
const stage='https://blsdlhrmfwpftotflaan.supabase.co';
const fail=reason=>{throw Error('YHU billing QA startup blocked: '+reason)};
const clean=v=>typeof v==='string'?v.trim():'';
const blocked=[
 'STRIPE_SECRET_KEY','STRIPE_WEBHOOK_SECRET','OXAPAY_MERCHANT_API_KEY','OXAPAY_API_KEY',
 'REVENUECAT_SECRET_API_KEY','RESEND_API_KEY','GEMINI_API_KEY','OPENAI_API_KEY',
 'YH_COLLECTIONS_FIREBASE_SERVICE_ACCOUNT_BASE64','YH_COLLECTIONS_FIREBASE_SERVICE_ACCOUNT_JSON',
 'YH_COLLECTIONS_ACCESS_TOKEN_SECRET','YH_COLLECTIONS_LOGIN_PASSWORD','YHU_AUTH_RUNTIME_DB_PASSWORD',
 'YHU_AUTH_ALIAS_KEY_HEX','YHU_AUTH_BODY_KEY_HEX','YHU_LEGION_ED25519_PUBLIC_PEM',
 'LOCAL_SUPERDEV_PASSWORD','LOCATIONIQ_API_KEY','OPENCAGE_API_KEY','MONGO_URI',
 'ADMIN_PASSWORD','ADMIN_PASSWORD_HASH','ADMIN_ROUTE_TOKEN','AI_NURTURE_GATE_TOKEN',
 'YH_COLLECTIONS_LOGIN_URL_KEY','YH_COLLECTIONS_PAGE_ACCESS_KEY'
];
const ids=env=>clean(env.YHU_GOOGLE_PLAY_QA_USER_IDS).split(',').map(clean).filter(Boolean);
const identifiers=env=>clean(env.YHU_GOOGLE_PLAY_QA_LOGIN_IDENTIFIERS).split(',').map(v=>clean(v).toLowerCase()).filter(Boolean);
function qaPreviewTesterAllowed(uid,env=process.env){
  return env.YHU_GOOGLE_PLAY_QA_PREVIEW==='true' && typeof uid==='string' &&
    uid!=='local-superdev' && /^[A-Za-z0-9_-]{8,128}$/.test(uid) && ids(env).includes(uid);
}
function qaPreviewIdentifierAllowed(identifier,env=process.env){
  return env.YHU_GOOGLE_PLAY_QA_PREVIEW==='true' && identifiers(env).includes(clean(identifier).toLowerCase());
}
function assertBillingQaPreview(env=process.env) {
 if(env.YHU_GOOGLE_PLAY_QA_ENABLED!=='true' && env.YHU_GOOGLE_PLAY_QA_PREVIEW!=='true')return false;
 if(env.YHU_GOOGLE_PLAY_QA_PREVIEW!=='true'||env.YHU_DEPLOYMENT_STAGE!=='qa'||
    env.VERCEL_ENV!=='preview'||/^(prod|production)$/i.test(clean(env.RAILWAY_ENVIRONMENT_NAME)))fail('not dedicated preview');
 if(env.YHU_SUPABASE_URL!==stage||env.YHU_GOOGLE_PLAY_QA_DATABASE_URL!==stage)fail('wrong database');
 // The legacy service-role JWT must name the verified staging project.
 // This is an additional config check, not JWT authentication or authorization.
 let claims;
 try{claims=JSON.parse(Buffer.from(clean(env.YHU_SUPABASE_SERVICE_ROLE_KEY).split('.')[1],'base64url').toString('utf8'))}catch{fail('staging database credential missing')}
 if(claims?.ref!=='blsdlhrmfwpftotflaan'||claims?.role!=='service_role')fail('wrong database credential');
 if(blocked.some(k=>!!clean(env[k])))fail('unrelated external credentials present');
 if(env.LOCAL_SUPERDEV_ENABLED==='true'||env.LOCAL_SUPERDEV_WRITE_FIRESTORE==='true'||clean(env.YHU_AUTH_NEW_RUNTIME)==='pilot'||env.YHU_LEGION_SIGNUPS_ENABLED==='true'||env.YHU_STRIPE_BADGE_RENEWALS_ENABLED==='true'||
   env.YHU_STRIPE_REFERRAL_EXPOSURE_ENABLED==='true'||env.AI_NURTURE_WORKER_ENABLED==='true'||
   env.BUSINESS_CHAT_EMAIL_NOTIFICATIONS_ENABLED!=='false')fail('external production feature not disabled');
 if(env.YHU_GOOGLE_PLAY_QA_AUTH_MODE!=='supabase')fail('dedicated Supabase QA auth required');
 if(clean(env.FIREBASE_SERVICE_ACCOUNT_JSON)!==''&&env.FIREBASE_SERVICE_ACCOUNT_JSON!=='QA_NOT_CONFIGURED')fail('Firebase credentials forbidden');
 let anon;
 try{anon=JSON.parse(Buffer.from(clean(env.YHU_SUPABASE_ANON_KEY).split('.')[1],'base64url').toString('utf8'))}catch{fail('staging public credential missing')}
 if(anon?.ref!=='blsdlhrmfwpftotflaan'||anon?.role!=='anon')fail('wrong public database credential');
 if(!/^[0-9a-f]{64}$/.test(clean(env.JWT_SECRET))||
    env.JWT_SECRET!==env.YHU_GOOGLE_PLAY_QA_JWT_SECRET)fail('separate preview session key required');
 if(!/^goog_[A-Za-z0-9]+$/.test(clean(env.YHU_GOOGLE_PLAY_QA_ANDROID_PUBLIC_KEY)))fail('Android SDK key missing');
 if(ids(env).length<1 || ids(env).length>5 || !ids(env).every(uid=>qaPreviewTesterAllowed(uid,env)) ||
    identifiers(env).length<1 || identifiers(env).length>10)fail('dedicated tester allowlist missing');
 return true;
}
function qaPreviewApiRouteAllowed(method,rawPath,store){
  const path=clean(rawPath).toLowerCase().replace(/\/+$/,'')||'/';
  const read=['GET','HEAD','OPTIONS'].includes(method);
  const blocked=/^\/(registration|register|verify-otp|resend-otp|forgot-password|verify-forgot-otp|reset-password)(\/|$)/.test(path)||
    path==='/account'||path==='/academy/account/password';
  const financial=/^\/(payments|payouts)(\/|$)/.test(path);
  const sync=method==='POST' && /^\/payments\/badges\/(academy|federation)\/revenuecat-sync$/.test(path) && store==='google_play';
  return !blocked && (!financial||read||sync);
}
function qaPreviewGlobalRouteAllowed(rawPath){
  const path=clean(rawPath).toLowerCase();
  return !(/^\/(api\/)?admin(?:[-_/]|$)/.test(path)||/^\/api\/(stripe|oxapay|revenuecat)\/webhook(\/|$)/.test(path));
}
module.exports={assertBillingQaPreview,qaPreviewTesterAllowed,qaPreviewIdentifierAllowed,qaPreviewApiRouteAllowed,qaPreviewGlobalRouteAllowed};
