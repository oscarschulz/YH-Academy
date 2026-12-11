begin;

-- Authenticated app requests are bound to req.user before reaching these service-role functions.
create or replace function public.yhu_referral_wallet_balance(p_uid text)
returns jsonb
language sql stable security invoker set search_path = ''
as $$
 with eligible as (
   select distinct on (c.source_payment_id) c.commission_amount,c.referred_uid
   from public.yhu_payment_ledger_records c
   where c.record_type='universe_referral_commission' and c.referrer_uid=p_uid and c.referred_uid<>p_uid
     and c.currency='USD' and c.commission_amount >= 0
     and c.status in ('available','approved','earned','paid','settled')
     and exists (select 1 from public.yhu_payment_ledger_records s where s.record_type='payment'
       and s.source_document_id=c.source_payment_id and s.payer_uid=c.referred_uid and s.currency='USD'
       and s.status='paid' and s.paid_at_source is not null)
   order by c.source_payment_id,c.created_at_source nulls last,c.id
 ), earned as (select coalesce(sum(round(commission_amount*100)),0)::bigint cents,
   count(distinct referred_uid) paying,count(*) payments from eligible),
 payout as (
   select coalesce(sum(round(amount*100)) filter(where status in ('pending_review','approved','processing')),0)::bigint reserved,
          coalesce(sum(round(amount*100)) filter(where status='paid'),0)::bigint paid
   from public.yhu_payment_ledger_records
   where record_type='payout' and receiver_uid=p_uid and source_feature='universe_referral_withdrawal' and currency='USD'
 )
 select jsonb_build_object('currency','USD','earnedMinor',earned.cents,'reservedMinor',payout.reserved,
     'paidMinor',payout.paid,'payingReferrals',earned.paying,'commissionedPayments',earned.payments,'availableMinor',greatest(earned.cents-payout.reserved-payout.paid,0))
 from earned cross join payout
$$;

create or replace function public.yhu_submit_referral_withdrawal(
    p_uid text,p_request uuid,p_amount_minor bigint,p_bank_country text,p_bank_name text,p_account_name text,p_account_number text
) returns jsonb
language plpgsql security invoker set search_path = ''
as $$
declare
  key text := 'referral_withdrawal_'||p_request::text;
  stamp timestamptz := clock_timestamp();
  amount_usd numeric := p_amount_minor::numeric / 100;
  previous public.yhu_payment_ledger_records%rowtype;
  available bigint;
begin
  if p_uid is null or length(p_uid) not between 1 and 160 or p_request is null
    or p_amount_minor is null or p_amount_minor not between 1 and 100000000
    or length(btrim(coalesce(p_bank_country,''))) not between 2 and 80
    or length(btrim(coalesce(p_bank_name,''))) not between 2 and 120
    or length(btrim(coalesce(p_account_name,''))) not between 2 and 120
    or coalesce(p_account_number,'') !~ '^[a-zA-Z0-9 -]{4,40}$' or p_account_number !~ '[a-zA-Z0-9]' then
    return jsonb_build_object('error','invalid_request');
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('yhu-referral-usd:'||p_uid,0));
  select * into previous from public.yhu_payment_ledger_records where source_document_path='yhPayoutLedger/'||key;
  if found then
    if previous.receiver_uid is distinct from p_uid or previous.source_feature is distinct from 'universe_referral_withdrawal'
        or previous.amount is distinct from amount_usd or previous.data->>'accountNumber' is distinct from p_account_number
        or previous.data->>'bankName' is distinct from p_bank_name or previous.data->>'bankCountry' is distinct from p_bank_country
        or previous.data->>'accountName' is distinct from p_account_name then
      return jsonb_build_object('error','request_conflict');
    end if;
    return jsonb_build_object('id',key,'status',previous.status,'amount',previous.amount,'currency','USD');
  end if;
  available := (public.yhu_referral_wallet_balance(p_uid)->>'availableMinor')::bigint;
  if p_amount_minor > available then return jsonb_build_object('error','insufficient_balance','availableMinor',available); end if;
  insert into public.yhu_payment_ledger_records(
    firebase_app,source_collection_path,source_collection_root,source_document_id,source_document_path,record_type,
    user_id,receiver_uid,source_division,source_feature,source_record_id,provider,status,method,amount,currency,
    data,created_at_source,updated_at_source,updated_at
  ) values (
    'supabase','yhPayoutLedger','yhPayoutLedger',key,'yhPayoutLedger/'||key,'payout',
    p_uid,p_uid,'universe','universe_referral_withdrawal',key,'manual','pending_review','local_bank',amount_usd,'USD',
    jsonb_build_object('id',key,'receiverUid',p_uid,'sourceDivision','universe','sourceFeature','universe_referral_withdrawal',
      'sourceRecordId',key,'status','pending_review','provider','manual','method','local_bank','amount',amount_usd,'currency','USD',
      'bankCountry',p_bank_country,'bankName',p_bank_name,'accountName',p_account_name,'accountNumber',p_account_number,
      'metadata',jsonb_build_object('requestSource','referral_money','manualReview',true),'createdAt',stamp,'updatedAt',stamp),
    stamp,stamp,stamp
  );
  return jsonb_build_object('id',key,'status','pending_review','amount',amount_usd,'currency','USD');
end;
$$;

revoke all on function public.yhu_referral_wallet_balance(text) from public,anon,authenticated;
revoke all on function public.yhu_submit_referral_withdrawal(text,uuid,bigint,text,text,text,text) from public,anon,authenticated;
grant execute on function public.yhu_referral_wallet_balance(text) to service_role;
grant execute on function public.yhu_submit_referral_withdrawal(text,uuid,bigint,text,text,text,text) to service_role;
commit;
