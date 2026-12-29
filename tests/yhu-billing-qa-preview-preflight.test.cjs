'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {assertBillingQaPreview:check,qaPreviewTesterAllowed,qaPreviewIdentifierAllowed,qaPreviewApiRouteAllowed,qaPreviewGlobalRouteAllowed}=require('../backend/services/yhuBillingQaPreviewPreflight.cjs');
const fake=(ref,role)=>'fake.'+Buffer.from(JSON.stringify({ref,role})).toString('base64url')+'.fake';
const stage='https://blsdlhrmfwpftotflaan.supabase.co';
const valid={YHU_GOOGLE_PLAY_QA_PREVIEW:'true',YHU_GOOGLE_PLAY_QA_ENABLED:'true',YHU_DEPLOYMENT_STAGE:'qa',VERCEL_ENV:'preview',
 YHU_GOOGLE_PLAY_QA_USER_IDS:'qa-tester-0123',YHU_GOOGLE_PLAY_QA_LOGIN_IDENTIFIERS:'qa@example.invalid',
 YHU_SUPABASE_URL:stage,YHU_GOOGLE_PLAY_QA_DATABASE_URL:stage,YHU_SUPABASE_SERVICE_ROLE_KEY:fake('blsdlhrmfwpftotflaan','service_role'),
 BUSINESS_CHAT_EMAIL_NOTIFICATIONS_ENABLED:'false',YHU_GOOGLE_PLAY_QA_FIREBASE_PROJECT_ID:'synthetic-stage',
 YHU_GOOGLE_PLAY_QA_FIREBASE_SERVICE_ACCOUNT_EMAIL:'test@synthetic-stage.invalid',
 FIREBASE_SERVICE_ACCOUNT_JSON:JSON.stringify({project_id:'synthetic-stage',client_email:'test@synthetic-stage.invalid',private_key:'synthetic'}),
 JWT_SECRET:'1'.repeat(64),YHU_GOOGLE_PLAY_QA_JWT_SECRET:'1'.repeat(64),YHU_GOOGLE_PLAY_QA_ANDROID_PUBLIC_KEY:'goog_Synthetic'};
test('ordinary production source startup remains unchanged when QA flags disabled',()=>assert.equal(check({VERCEL_ENV:'production',STRIPE_SECRET_KEY:'synthetic'}),false));
test('only specifically isolated QA preview preflight passes, no network I/O',()=>assert.equal(check(valid),true));
test('preview credentials never admit old production or superdev accounts',()=>{
 assert.equal(qaPreviewTesterAllowed('qa-tester-0123',valid),true);
 assert.equal(qaPreviewTesterAllowed('production-account',valid),false);
 assert.equal(qaPreviewTesterAllowed('local-superdev',{...valid,YHU_GOOGLE_PLAY_QA_USER_IDS:'local-superdev'}),false);
 assert.equal(qaPreviewIdentifierAllowed('QA@example.invalid',valid),true);
 assert.equal(qaPreviewIdentifierAllowed('old@example.invalid',valid),false);
 assert.throws(()=>check({...valid,YHU_GOOGLE_PLAY_QA_USER_IDS:''}),/tester allowlist/);
});
for(const [label,change] of Object.entries({
 'production hosting':{VERCEL_ENV:'production'},'generic preview':{YHU_GOOGLE_PLAY_QA_PREVIEW:''},
 'production DB':{YHU_SUPABASE_URL:'https://mxswibewphdpceelrweq.supabase.co'},'prod service credential':{YHU_SUPABASE_SERVICE_ROLE_KEY:fake('mxswibewphdpceelrweq','service_role')},
 'public DB credential':{YHU_SUPABASE_SERVICE_ROLE_KEY:fake('blsdlhrmfwpftotflaan','anon')},'Stripe key':{STRIPE_SECRET_KEY:'synthetic'},
 'RevenueCat secret':{REVENUECAT_SECRET_API_KEY:'synthetic'},'OxaPay key':{OXAPAY_API_KEY:'synthetic'},'production pilot':{YHU_AUTH_NEW_RUNTIME:'pilot'},
 'live auth key':{YHU_AUTH_RUNTIME_DB_PASSWORD:'synthetic'},'Legion':{YHU_LEGION_SIGNUPS_ENABLED:'true'},'email':{BUSINESS_CHAT_EMAIL_NOTIFICATIONS_ENABLED:'true'},
 'Firebase absent':{FIREBASE_SERVICE_ACCOUNT_JSON:''},'Firebase mismatched':{YHU_GOOGLE_PLAY_QA_FIREBASE_PROJECT_ID:'different'},
 'known live Firebase':{YHU_GOOGLE_PLAY_QA_FIREBASE_PROJECT_ID:'yh-academy',FIREBASE_SERVICE_ACCOUNT_JSON:JSON.stringify({project_id:'yh-academy',client_email:'test@synthetic-stage.invalid',private_key:'synthetic'})},
 'shared sessions':{JWT_SECRET:'2'.repeat(64)},'missing SDK':{YHU_GOOGLE_PLAY_QA_ANDROID_PUBLIC_KEY:''}
 }))test('refuse '+label,()=>assert.throws(()=>check({...valid,...change}),/YHU billing QA startup blocked/));

test('preview route allowlist admits Google receipt sync but never real payment/admin/credential writes',()=>{
 for(const path of ['/register/','/forgot-password','/account/','/academy/account/password','/payments/badges/academy/checkout-session','/payments/badges/academy/ledger','/payments/badges/federation/oxapay-invoice','/payouts/withdrawal-requests'])
   assert.equal(qaPreviewApiRouteAllowed('POST',path,'google_play'),false,path);
 assert.equal(qaPreviewApiRouteAllowed('POST','/payments/badges/academy/revenuecat-sync','google_play'),true);
 assert.equal(qaPreviewApiRouteAllowed('POST','/payments/badges/federation/revenuecat-sync/','google_play'),true);
 assert.equal(qaPreviewApiRouteAllowed('POST','/payments/badges/academy/revenuecat-sync','apple'),false);
 assert.equal(qaPreviewApiRouteAllowed('GET','/payments/badges/academy/eligibility','google_play'),true);
 assert.equal(qaPreviewApiRouteAllowed('POST','/login',''),true);
 for(const path of ['/admin','/api/admin/login','/api/admin-auth/login','/api/stripe/webhook','/api/oxapay/webhook','/api/revenuecat/webhook'])
   assert.equal(qaPreviewGlobalRouteAllowed(path),false,path);
 assert.equal(qaPreviewGlobalRouteAllowed('/api/login'),true);
});
