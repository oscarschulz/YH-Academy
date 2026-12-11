import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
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
      source_record_id text,source_payment_id text,provider text,status text,method text,amount numeric not null default 0,
      commission_amount numeric not null default 0,currency text not null default 'USD',data jsonb not null default '{}',
      created_at_source timestamptz,updated_at_source timestamptz,updated_at timestamptz not null default now(),paid_at_source timestamptz);
    grant select,insert,update on public.yhu_payment_ledger_records to service_role;`);
  await db.exec(readFileSync(new URL('../supabase/migrations/20261211150500_yhu_referral_money.sql', import.meta.url),'utf8'));
  await db.exec(readFileSync(new URL('../supabase/migrations/20261211150600_yhu_referral_money_bank_privacy.sql', import.meta.url),'utf8'));
  await db.exec(readFileSync(new URL('../supabase/migrations/20261211152500_yhu_referral_withdrawal_backing.sql', import.meta.url),'utf8'));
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
  assert.deepEqual(await balance('referrer'),{currency:'USD',earnedMinor:791,paidMinor:0,reservedMinor:0,availableMinor:791,payingReferrals:1,commissionedPayments:1});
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
  console.log('PASS: referral wallet SQL permissions, current earnings, separate ledgers, bank redaction, replay, overspend, rejection release, paid deduction, refund filtering');
} finally { await db.close(); }
