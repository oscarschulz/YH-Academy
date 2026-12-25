'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const {PLANS,BADGE_CATALOG_VERSION,resolveFixedStripeBadgeCheckout}=require('../backend/services/yhuStripeBadgeFixedPrices');
const approved={
    'academy:monthly':['price_1Uq2GIEq6ofpwbPFhUJAbkpQ',281],
    'academy:lifetime':['price_1Uq2GREq6ofpwbPFK1LlEoXU',2812],
    'federation:monthly':['price_1Uq2GQEq6ofpwbPFXcyLkKQP',2812],
    'federation:lifetime':['price_1Uq2GOEq6ofpwbPFo1YaiH8Y',28120]
};
const testIds={
    YHU_STRIPE_TEST_PRICE_YHA_MONTHLY:'price_qa_yha_monthly',
    YHU_STRIPE_TEST_PRICE_YHA_LIFETIME:'price_qa_yha_lifetime',
    YHU_STRIPE_TEST_PRICE_YHF_MONTHLY:'price_qa_yhf_monthly',
    YHU_STRIPE_TEST_PRICE_YHF_LIFETIME:'price_qa_yhf_lifetime'
};
const env=(mode='test',extra={})=>({YHU_STRIPE_FIXED_BADGE_PRICES_ENABLED:'1',
    YHU_STRIPE_FIXED_BADGE_PRICE_MODE:mode,STRIPE_SECRET_KEY:'sk_'+mode+'_synthetic_fixture_not_a_real_key',...testIds,...extra});
function options(key,mode='test',patch={}){
    const plan=PLANS[key];
    const id=mode==='live'?approved[key][0]:testIds[plan.testEnv], monthly=plan.billingPlan==='monthly';
    const price={id,object:'price',livemode:mode==='live',active:true,currency:'usd',
        unit_amount:approved[key][1],billing_scheme:'per_unit',type:monthly?'recurring':'one_time',
        custom_unit_amount:null,transform_quantity:null,
        recurring:monthly?{interval:'month',interval_count:1,usage_type:'licensed'}:null,...patch};
    const calls=[];
    const stripe={syntheticFixture:true,prices:{retrieve:async got=>{calls.push(got);return {...price};}}};
    return {stripe,env:env(mode),division:plan.division,billingPlan:plan.billingPlan,unitAmount:plan.unitAmount,
        currency:'USD',price,calls};
}

test('owner-confirmed four exact IDs and amounts match only simulated live mode; test mode uses separate IDs',async()=>{
    assert.equal(Object.keys(PLANS).length,4);
    for(const [key,[id,amount]] of Object.entries(approved)){
        assert.equal(PLANS[key].liveId,id);assert.equal(PLANS[key].unitAmount,amount);
        for(const mode of ['live','test']){
            const x=options(key,mode),result=await resolveFixedStripeBadgeCheckout(x);
            const expected=mode==='live'?id:testIds[PLANS[key].testEnv];
            assert.deepEqual(x.calls,[expected]);assert.deepEqual(result.lineItem,{price:expected,quantity:1});
            assert.deepEqual(result.metadata,{stripeBadgeCatalogVersion:BADGE_CATALOG_VERSION,
                stripeBadgePriceId:expected,stripeBadgePriceMode:mode});
        }
    }
});
test('feature off, omitted, or 30-day one-time never reads fixed prices',async()=>{
    for(const enabled of [undefined,'','0']){
        const x=options('academy:monthly');x.env.YHU_STRIPE_FIXED_BADGE_PRICES_ENABLED=enabled;
        assert.equal(await resolveFixedStripeBadgeCheckout(x),null);assert.deepEqual(x.calls,[]);
    }
    const legacy=options('federation:monthly');legacy.billingPlan='one_time';legacy.env={};
    assert.equal(await resolveFixedStripeBadgeCheckout(legacy),null);assert.deepEqual(legacy.calls,[]);
});
test('enabled feature refuses missing/malformed test configuration, live ID in test allowlist, duplicate ID and key mode mismatch',async()=>{
    for(const change of [
        {YHU_STRIPE_FIXED_BADGE_PRICES_ENABLED:'yes'},
        {YHU_STRIPE_FIXED_BADGE_PRICE_MODE:''},
        {STRIPE_SECRET_KEY:'sk_live_synthetic_wrong_mode'},
        {YHU_STRIPE_TEST_PRICE_YHA_MONTHLY:undefined},
        {YHU_STRIPE_TEST_PRICE_YHA_MONTHLY:approved['academy:monthly'][0]},
        {YHU_STRIPE_TEST_PRICE_YHA_MONTHLY:testIds.YHU_STRIPE_TEST_PRICE_YHA_LIFETIME}]){
        const x=options('academy:monthly');Object.assign(x.env,change);
        await assert.rejects(resolveFixedStripeBadgeCheckout(x),{statusCode:503});assert.deepEqual(x.calls,[]);
    }
    const live=options('academy:lifetime','live');live.env.STRIPE_SECRET_KEY='sk_test_synthetic_wrong_mode';
    await assert.rejects(resolveFixedStripeBadgeCheckout(live),{statusCode:503});assert.deepEqual(live.calls,[]);
});
test('provider Price object must match active ID, livemode, USD amount, fixed recurring cadence and licensed billing',async()=>{
    for(const patch of [
        {id:approved['federation:lifetime'][0]}, {object:'product'}, {livemode:true},{active:false},
        {currency:'php'},{unit_amount:282},{billing_scheme:'tiered'},{custom_unit_amount:{enabled:true}},
        {transform_quantity:{divide_by:2}},{type:'one_time'},{recurring:{interval:'year',interval_count:1,usage_type:'licensed'}},
        {recurring:{interval:'month',interval_count:2,usage_type:'licensed'}},
        {recurring:{interval:'month',interval_count:1,usage_type:'metered'}}]){
        const x=options('academy:monthly','test',patch);await assert.rejects(resolveFixedStripeBadgeCheckout(x),{statusCode:503});
    }
    const x=options('academy:lifetime','test',{recurring:{interval:'month',interval_count:1,usage_type:'licensed'}});
    await assert.rejects(resolveFixedStripeBadgeCheckout(x),{statusCode:503});
});
test('price metadata config or provider outage fails closed; no API details or secrets leak',async()=>{
    const x=options('academy:monthly');x.stripe.prices.retrieve=async()=>{throw Error('sk_private_should_never_escape');};
    await assert.rejects(resolveFixedStripeBadgeCheckout(x),e=>e.statusCode===503&&!e.message.includes('sk_private'));
    const bad=options('academy:monthly');bad.unitAmount=2812;
    await assert.rejects(resolveFixedStripeBadgeCheckout(bad),{statusCode:503});assert.deepEqual(bad.calls,[]);
});

// Exercise the exact route function from the candidate controller. Real provider,
// ledger, entitlement sync and Firestore are not constructed. Their boundaries
// are instrumented so no payment can be made even if the test fails.
const controller=fs.readFileSync(path.join(__dirname,'../controllers/paymentControllers.js'),'utf8');
function routeFixture(key,mode='test',patch={},billingPlan=PLANS[key].billingPlan,enabled='1'){
    const o=options(key,mode,patch), counts={initial:0,checkout:0,final:0,user:0,sync:0}, observed={};
    o.env.YHU_STRIPE_FIXED_BADGE_PRICES_ENABLED=enabled;
    const originalPriceRead=o.stripe.prices.retrieve;
    o.stripe.prices.retrieve=async id=>{
        assert.equal(counts.initial,0,'catalog must be verified before pending payment ledger');
        return originalPriceRead(id);
    };
    o.stripe.checkout={sessions:{create:async payload=>{counts.checkout++;observed.payload=payload;return {id:'cs_'+mode+'_fixture',url:'https://invalid.example/fixture'};}}};
    const p=PLANS[key],plan={division:p.division,code:p.division==='academy'?'YHA':'YHF',currency:'USD',publicName:'Fixture badge',
        lifetimePublicName:'Fixture lifetime',sourceFeature:'verified_badge',
        amountMonthly:p.division==='academy'?2.81:28.12,
        amountOneTime:p.division==='academy'?2.81:28.12,
        amountLifetime:p.division==='academy'?28.12:281.20};
    const ctx={
        resolveFixedStripeBadgeCheckout,process:{env:o.env},getViewer:()=>({id:'fixture_user',email:'fixture@example.invalid',name:'Fixture'}),
        getVerifiedBadgePlan:division=>division===plan.division?plan:null,
        resolveStripeCheckoutOrigin:()=> 'https://invalid.example',getBadgeStripeClient:()=>o.stripe,
        normalizeVerifiedBadgeBillingPlan:x=>x,buildVerifiedBadgeBillingMetadata:(_p,b)=>({billingPlan:b,billingInterval:b==='monthly'?'month':b}),
        getVerifiedBadgeBillingAmount:(p,b)=>b==='lifetime'?p.amountLifetime:b==='one_time'?p.amountOneTime:p.amountMonthly,
        createOrRefreshVerifiedBadgePayment:async(_v,_p,params)=>{
            counts.initial++;observed.initial=params;
            return {payment:{id:'ledger_fixture'},userData:{},userRef:{set:async()=>{counts.user++;}}};
        },buildStripeCheckoutReturnUrl:(_o,_p,meta)=>'https://invalid.example/'+meta.badge_checkout,
        paymentLedgerRepo:{upsertPaymentRecord:async params=>{counts.final++;observed.final=params;return {...params};}},
        cleanText:x=>x==null?'':String(x),buildPendingVerifiedBadgePayload:()=>({status:'pending'}),
        syncVerifiedBadgeStatusToSupabase:async()=>{counts.sync++;},getVerifiedBadgeBillingLabel:x=>x,
        console:{error(){}}};
    const start=controller.indexOf('async function createVerifiedBadgeStripeCheckoutSession('),
        end=controller.indexOf('async function createVerifiedBadgeOxaPayInvoice(',start);
    assert(start>=0&&end>start);
    const handler=vm.runInNewContext(controller.slice(start,end)+';createVerifiedBadgeStripeCheckoutSession',ctx);
    let status=200,result;
    const res={status(n){status=n;return this;},json(value){result=value;return this;}};
    const run=async()=>{await handler({params:{division:plan.division},body:{billingPlan}},res);return {status,result};};
    return {o,counts,observed,run,ctx};
}
test('actual Checkout route creates one fixed ID line item after verification and preserves immutable ledger references, metadata and modes',async()=>{
    for(const key of Object.keys(approved)){
        const f=routeFixture(key,'live'),r=await f.run();
        assert.equal(r.status,200);assert.equal(r.result.success,true);
        const p=f.observed.payload, expected=approved[key][0], monthly=key.endsWith(':monthly');
        assert.equal(p.mode,monthly?'subscription':'payment');
        assert.deepEqual(JSON.parse(JSON.stringify(p.line_items)),[{price:expected,quantity:1}]);
        assert.equal(p.client_reference_id,'ledger_fixture');assert.equal(p.metadata.paymentLedgerId,'ledger_fixture');
        assert.equal(p.metadata.kind,'verified_badge');assert.equal(p.metadata.userId,'fixture_user');
        assert.equal(p.metadata.stripeBadgePriceId,expected);assert.equal(p.metadata.stripeBadgePriceMode,'live');
        assert.equal(p.metadata.stripeBadgeCatalogVersion,BADGE_CATALOG_VERSION);
        assert.equal(f.observed.initial.metadata.stripeBadgePriceId,expected);
        assert.equal(f.observed.final.metadata.stripeBadgePriceId,expected);
        assert.equal(f.observed.final.metadata.stripeCheckoutSessionId,'cs_live_fixture');
        assert.equal(f.observed.final.providerPaymentId,'cs_live_fixture');
        assert.deepEqual(f.counts,{initial:1,checkout:1,final:1,user:1,sync:1});
        if(monthly)assert.equal(p.subscription_data.metadata.stripeBadgePriceId,expected);
        else assert.equal(p.subscription_data,undefined);
    }
});
test('actual route on failed price lookup or mismatch makes zero ledger, checkout, or entitlement writes',async()=>{
    for(const patch of [{active:false},{livemode:true},{unit_amount:28120},{currency:'eur'}]){
        const f=routeFixture('academy:monthly','test',patch),r=await f.run();
        assert.equal(r.status,503);assert.deepEqual(f.counts,{initial:0,checkout:0,final:0,user:0,sync:0});
    }
    const f=routeFixture('academy:monthly');delete f.o.env.YHU_STRIPE_TEST_PRICE_YHA_MONTHLY;
    assert.equal((await f.run()).status,503);
    assert.deepEqual(f.counts,{initial:0,checkout:0,final:0,user:0,sync:0});
});
test('actual route keeps original 30-day payment and disabled monthly dynamic price data; no new metadata',async()=>{
    for(const [billing,enabled] of [['one_time','1'],['monthly','0']]){
        const f=routeFixture('academy:monthly','test',{},billing,enabled),r=await f.run(),p=f.observed.payload;
        assert.equal(r.status,200);assert.deepEqual(f.o.calls,[]);
        assert.equal(p.line_items[0].price_data.unit_amount,281);
        assert.equal(p.line_items[0].price,undefined);assert.equal(p.metadata.stripeBadgePriceId,undefined);
        assert.equal(f.observed.final.metadata.stripeBadgePriceId,null);
        assert.equal(f.observed.initial.metadata.stripeBadgeCatalogVersion,null);
        assert.equal(f.observed.final.metadata.stripeBadgePriceMode,null);
        assert.equal(p.mode,billing==='monthly'?'subscription':'payment');
        assert.equal(p.line_items[0].price_data.recurring?.interval,billing==='monthly'?'month':undefined);
    }
});
const ledgerSource=fs.readFileSync(path.join(__dirname,'../backend/repositories/paymentLedgerSupabaseRepo.js'),'utf8');
function nativeMapPaymentData(){
    const start=ledgerSource.indexOf('function mapPaymentDataFromInput('),end=ledgerSource.indexOf('function mapPayoutDataFromInput(',start);
    assert(start>=0&&end>start);
    return vm.runInNewContext(ledgerSource.slice(start,end)+';mapPaymentDataFromInput',{
        nowIso:()=> '2026-12-24T00:00:00.000Z',cleanText:x=>x==null?'':String(x),
        normalizePaymentProvider:x=>x,normalizeCurrency:x=>x,normalizePaymentStatus:x=>x,
        toNumber:x=>Number(x),toIso:x=>x||''
    });
}
test('actual initial creation function forwards options.metadata intact before provider checkout writes',async()=>{
    const start=controller.indexOf('async function createOrRefreshVerifiedBadgePayment(');
    const end=controller.indexOf('\n}',start)+2;
    assert(start>=0&&end>start);
    let initialInput;
    const func=vm.runInNewContext(controller.slice(start,end)+';createOrRefreshVerifiedBadgePayment',{
        readBadgeEligibility:async()=>true,firestore:{collection:()=>({doc:()=>({get:async()=>({exists:true,data:()=>({})}),set:async()=>{}})})},
        loadVerifiedBadgeStatusesSupabaseMerged:async()=>({}),isVerifiedBadgeActiveState:()=>false,
        cleanLower:x=>String(x).toLowerCase(),cleanText:x=>x==null?'':String(x),
        normalizeVerifiedBadgeBillingPlan:x=>x,buildVerifiedBadgeBillingMetadata:(_p,b)=>({billingPlan:b}),
        getVerifiedBadgeBillingAmount:()=>2.81,getVerifiedBadgePaymentRecordId:()=> 'ledger_fixture',
        paymentLedgerRepo:{upsertPaymentRecord:async input=>{initialInput=input;return input;}},
        buildPendingVerifiedBadgePayload:()=>({}),syncVerifiedBadgeStatusToSupabase:async()=>{}
    });
    const m={stripeBadgeCatalogVersion:BADGE_CATALOG_VERSION,stripeBadgePriceId:testIds.YHU_STRIPE_TEST_PRICE_YHA_MONTHLY,stripeBadgePriceMode:'test'};
    await func({id:'fixture_user',email:'fixture@example.invalid',name:'Fixture'},
        {division:'academy',sourceFeature:'verified_badge',currency:'USD'},{
            provider:'stripe',billingPlan:'monthly',paymentMethod:'card_bank_wallet',status:'checkout_started',metadata:m
        });
    for(const [k,v] of Object.entries(m))assert.equal(initialInput.metadata[k],v);
    assert.equal(initialInput.metadata.billingPlan,'monthly');
});
test('actual ledger metadata merge preserves fixed origin through settlement, clears only stale new fields on dynamic fallback, and retains renewal link',async()=>{
    const map=nativeMapPaymentData();
    const f=routeFixture('academy:monthly','test');
    await f.run(); const added=f.observed.final.metadata;
    const existing={id:'ledger_fixture',metadata:{other:'preserve_me'}};
    const pending=map({metadata:added},existing);
    const paid=map({status:'paid',metadata:{stripeCheckoutSessionId:'cs_test_fixture',
        stripePaymentIntentId:'pi_fixture',stripeSubscriptionId:'sub_fixture'}},pending);
    assert.equal(paid.metadata.stripeBadgePriceId,testIds.YHU_STRIPE_TEST_PRICE_YHA_MONTHLY);
    assert.equal(paid.metadata.stripeBadgeCatalogVersion,BADGE_CATALOG_VERSION);
    assert.equal(paid.metadata.stripeBadgePriceMode,'test');
    assert.equal(paid.metadata.other,'preserve_me');assert.equal(paid.metadata.stripeSubscriptionId,'sub_fixture');
    const dynamic=routeFixture('academy:monthly','test',{},'one_time','1');
    await dynamic.run(); const fresh=map({metadata:dynamic.observed.initial.metadata},paid);
    assert.equal(fresh.metadata.stripeBadgePriceId,null);assert.equal(fresh.metadata.stripeBadgePriceMode,null);
    assert.equal(fresh.metadata.stripeBadgeCatalogVersion,null);assert.equal(fresh.metadata.other,'preserve_me');
    assert.match(ledgerSource,/sourceFeature:'verified_badge_renewal'[\s\S]*?initialPaymentId:parent\.id/);
    assert.match(ledgerSource,/metadata:\s*\{\s*stripeCheckoutSessionId:\s*proof\.sessionId/);
});
