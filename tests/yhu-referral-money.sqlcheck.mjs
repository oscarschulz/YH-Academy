import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';
const require=createRequire(import.meta.url);
const {supportsStripeReferralAdjustment,reconcileStripeReferralAdjustment}=require('../backend/services/yhuStripeReferralEvents');
import { pathToFileURL } from 'node:url';
const { PGlite } = await import(pathToFileURL(process.argv[2]).href);
const db = new PGlite();
try {
  await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
    create table public.yhu_payment_ledger_records(
      id uuid primary key default gen_random_uuid(),
      firebase_app text not null default 'default',source_collection_path text not null,source_collection_root text not null,
      source_document_id text not null,source_document_path text not null unique,record_type text not null,user_id text,
      receiver_uid text,referrer_uid text,referred_uid text,payer_uid text,source_division text,source_feature text,
      source_record_id text,source_payment_id text,provider text,provider_payment_id text,status text,method text,amount numeric not null default 0,
      commission_amount numeric not null default 0,currency text not null default 'USD',data jsonb not null default '{}',
      created_at_source timestamptz,updated_at_source timestamptz,updated_at timestamptz not null default now(),paid_at_source timestamptz);
    grant select,insert,update on public.yhu_payment_ledger_records to service_role;`);
  await db.exec(readFileSync(new URL('../supabase/migrations/20261211150500_yhu_referral_money.sql', import.meta.url),'utf8'));
  await db.exec(readFileSync(new URL('../supabase/migrations/20261211150600_yhu_referral_money_bank_privacy.sql', import.meta.url),'utf8'));
  await db.exec(readFileSync(new URL('../supabase/migrations/20261211152500_yhu_referral_withdrawal_backing.sql', import.meta.url),'utf8'));
  await db.exec(readFileSync(new URL('../supabase/migrations/20261212004000_yhu_stripe_referral_exposure.sql', import.meta.url),'utf8'));
  const has = (await db.query(`select has_function_privilege('anon','public.yhu_referral_wallet_balance(text)','execute') a,
    has_function_privilege('authenticated','public.yhu_submit_referral_withdrawal(text,uuid,bigint,text,text,text,text)','execute') u,
    has_function_privilege('service_role','public.yhu_referral_wallet_balance(text)','execute') s`)).rows[0];
  assert.deepEqual(has,{a:false,u:false,s:true});
  await db.exec(`insert into public.yhu_payment_ledger_records(source_collection_path,source_collection_root,source_document_id,source_document_path,
      record_type,status,payer_uid,referrer_uid,referred_uid,source_payment_id,paid_at_source,commission_amount,amount,currency,receiver_uid,source_feature)
    values
      ('payments','payments','p','payments/p','payment','paid','buyer',null,null,null,now(),0,28.12,'USD',null,null),
      ('comm','comm','c','comm/c','universe_referral_commission','available',null,'referrer','buyer','p',null,7.91,7.91,'USD',null,null),
      ('comm','comm','duplicate','comm/duplicate','universe_referral_commission','available',null,'referrer','buyer','p',null,7.91,7.91,'USD',null,null),
      ('comm','comm','unpaid','comm/unpaid','universe_referral_commission','available',null,'referrer','buyer','not_found',null,10,10,'USD',null,null),
      ('payouts','payouts','regular','payouts/regular','payout','paid',null,null,null,null,now(),0,9,'USD','referrer','universal_withdrawal');`);
  await db.exec('set role service_role');
  const balance=async uid => (await db.query('select public.yhu_referral_wallet_balance($1) as a',[uid])).rows[0].a;
  const submit=async (uid,i,amount)=>(await db.query('select public.yhu_submit_referral_withdrawal($1,$2,$3,$4,$5,$6,$7) as a',
    [uid,`00000000-0000-4000-8000-00000000000${i}`,amount,'Philippines','Example Bank','Synthetic Example','1234567'])).rows[0].a;
  assert.deepEqual(await balance('referrer'),{currency:'USD',earnedMinor:791,heldMinor:0,paidMinor:0,reservedMinor:0,availableMinor:791,payingReferrals:1,commissionedPayments:1});
  assert.equal((await balance('another')).availableMinor,0);
  assert.equal((await submit('referrer',1,792)).error,'insufficient_balance');
  const queued=await submit('referrer',1,500);
  assert.equal(queued.status,'pending_review');assert.ok(!('accountNumber' in queued));
  assert.deepEqual(await submit('referrer',1,500),queued);
  assert.deepEqual((await db.query("select data ? 'accountNumber' as raw, data->>'accountNumberMasked' as masked from public.yhu_payment_ledger_records where source_document_id=$1",[queued.id])).rows[0],{raw:false,masked:'****4567'});
  assert.equal((await db.query('select public.yhu_referral_bank_destination($1) as a',[queued.id])).rows[0].a,null);
  await db.query("update public.yhu_payment_ledger_records set status='processing' where source_document_id=$1",[queued.id]);
  assert.equal((await db.query('select public.yhu_referral_bank_destination($1) as a',[queued.id])).rows[0].a.accountNumber,'1234567');
  const backed=async()=> (await db.query("select public.yhu_referral_withdrawal_is_backed('referrer') as a")).rows[0].a;
  assert.equal(await backed(),true);
  await db.exec("update public.yhu_payment_ledger_records set status='refunded' where source_document_id='p'");
  assert.equal(await backed(),false);
  assert.equal((await db.query('select public.yhu_referral_bank_destination($1) as a',[queued.id])).rows[0].a,null);
  await db.exec("update public.yhu_payment_ledger_records set status='paid' where source_document_id='p'");


  assert.equal((await submit('another',1,500)).error,'request_conflict');
  assert.equal((await submit('referrer',1,200)).error,'request_conflict');
  assert.equal((await submit('referrer',2,300)).error,'insufficient_balance');
  assert.equal((await balance('referrer')).availableMinor,291);
  await db.query("update public.yhu_payment_ledger_records set status='rejected' where source_document_id=$1",[queued.id]);
  assert.equal((await balance('referrer')).availableMinor,791);
  const rest=await submit('referrer',2,791);
  await db.query("update public.yhu_payment_ledger_records set status='paid' where source_document_id=$1",[rest.id]);
  assert.equal((await balance('referrer')).paidMinor,791);
  assert.equal((await balance('referrer')).availableMinor,0);
  await db.exec("update public.yhu_payment_ledger_records set status='refunded' where source_document_id='p'");
  assert.equal((await balance('referrer')).earnedMinor,0);
  assert.equal((await balance('referrer')).availableMinor,0);

  // Keep the same historical gross credit. Only the proven net basis changes.
  await db.exec("update public.yhu_payment_ledger_records set status='paid',provider='stripe',provider_payment_id='pi_qaYHF' where source_document_id='p'");
  await db.query("update public.yhu_payment_ledger_records set status='processing' where source_document_id=$1",[rest.id]);
  const {id:rowId}=(await db.query("select id from public.yhu_payment_ledger_records where source_document_id='p'")).rows[0];
  const scalar=async(q,params=[]) => (await db.query(q,params)).rows[0]?.a;
  const reserve=()=>scalar('select public.yhu_reserve_stripe_referral_revision() as a');
  const write=(rev,earned,available,pi='pi_qaYHF',ch='ch_qaYHF')=>scalar(
    'select public.yhu_write_stripe_referral_exposure($1,$2,$3,$4,$5,$6,$7) as a',[rowId,pi,ch,rev,2812,earned,available]);
  const acl=(await db.query("select has_table_privilege('anon','public.yhu_stripe_referral_exposure','select') as readable, has_function_privilege('authenticated','public.yhu_write_stripe_referral_exposure(uuid,text,text,bigint,bigint,bigint,bigint)','execute') as writable")).rows[0];
  assert.deepEqual(acl,{readable:false,writable:false});
  const earlier=await reserve();
  let refunds=[],disputes=[], unavailable=false;
  const fixtureCharge={id:'ch_qaYHF',livemode:false,paid:true,captured:true,amount_captured:2812,payment_intent:'pi_qaYHF',currency:'usd'};
  const signer=require('stripe')('sk_test_fixture_no_requests');
  const stripe={
    webhooks:signer.webhooks,
    charges:{retrieve:async()=>{if(unavailable)throw Error('simulated provider outage');return fixtureCharge;}},
    refunds:{list:async()=>({data:refunds,has_more:false})},
    disputes:{list:async()=>({data:disputes,has_more:false})}
  };
  const repository={
    async findStripeReferralSource(id){return id==='pi_qaYHF'?{rowId,capturedMinor:2812}:null;},
    reserveStripeReferralRevision:reserve,
    writeStripeReferralExposure:p=>write(p.revision,p.earnedBasisMinor,p.availableBasisMinor,p.intentId,p.chargeId)
  };
  let hook;
  const server=readFileSync(new URL('../server.js', import.meta.url),'utf8');
  const hookStart=server.indexOf("app.post('/api/stripe/webhook'");
  const hookEnd=server.indexOf("\napp.post('/api/oxapay/webhook'",hookStart);
  runInNewContext(server.slice(hookStart,hookEnd),{
    app:{post(_u,_m,h){hook=h;}},express:{raw:()=>()=>{}},Buffer,console:{error(){}},getStripeClient:()=>stripe,
    paymentLedgerRepo:repository, sanitizeText:x=>String(x??'').trim(),
    supportsStripeReferralAdjustment,reconcileStripeReferralAdjustment,
    process:{env:{NODE_ENV:'development',STRIPE_WEBHOOK_SECRET:'whsec_test_fixture',YHU_STRIPE_REFERRAL_EXPOSURE_ENABLED:'1'}}
  });
  const emit=async(type,object,key='whsec_test_fixture')=>{
    const payload=JSON.stringify({type,livemode:false,data:{object}});
    const signature=signer.webhooks.generateTestHeaderString({payload,secret:key});
    const res={statusCode:200,status(n){this.statusCode=n;return this;},send(){return this;},json(){return this;}};
    await hook({body:Buffer.from(payload),headers:{'stripe-signature':signature}},res);
    return res.statusCode;
  };
  const sample=(id,amount,status)=>({id,amount,status,currency:'usd',charge:'ch_qaYHF',payment_intent:'pi_qaYHF'});
  refunds=[sample('re_qaPartial',1000,'succeeded')];
  assert.equal(await emit('refund.created',refunds[0],'bad_signature'),400);
  assert.equal((await balance('referrer')).earnedMinor,791);
  assert.equal(await emit('refund.created',refunds[0]),200);
  assert.equal(await emit('refund.updated',refunds[0]),200);
  assert.equal((await balance('referrer')).earnedMinor,510);
  assert.equal(await backed(),false);
  assert.equal(await scalar("select public.yhu_referral_bank_destination($1) as a",[rest.id]),null);
  assert.equal(await write(earlier,2812,2812),false);
  assert.equal((await balance('referrer')).earnedMinor,510);

  await db.query("update public.yhu_payment_ledger_records set status='rejected' where source_document_id=$1",[rest.id]);
  disputes=[sample('dp_qaYHF',1812,'needs_response')];
  assert.equal(await emit('charge.dispute.created',disputes[0]),200);
  assert.equal((await balance('referrer')).heldMinor,510);
  assert.equal((await balance('referrer')).availableMinor,0);
  assert.equal((await submit('referrer',3,1)).error,'insufficient_balance');
  disputes[0]={...disputes[0],status:'won'};
  unavailable=true;
  assert.equal(await emit('charge.dispute.closed',disputes[0]),500);
  assert.equal((await balance('referrer')).heldMinor,510);
  unavailable=false;
  assert.equal(await emit('charge.dispute.closed',disputes[0]),200);
  assert.equal((await balance('referrer')).availableMinor,510);
  assert.equal(await emit('charge.dispute.created',{...disputes[0],status:'needs_response'}),200); // delayed event re-reads current won state
  assert.equal((await balance('referrer')).availableMinor,510);
  refunds.push(sample('re_qaRemaining',1812,'succeeded'));
  assert.equal(await emit('charge.refunded',fixtureCharge),200);
  const full=await balance('referrer');
  assert.equal(full.earnedMinor,0);
  assert.equal(full.payingReferrals,0);
  assert.equal(full.availableMinor,0);
  await assert.rejects(write(await reserve(),2812,2812,'pi_wrong'),/source no longer matches/);
  await assert.rejects(write(await reserve(),2812,2812,'pi_qaYHF','ch_wrong'),/binding cannot change/);


  console.log('PASS: signed refund/dispute roundtrips,  referral wallet SQL permissions, current earnings, separate ledgers, bank redaction, replay, overspend, rejection release, paid deduction, refund filtering');
} finally { await db.close(); }
