begin;
create schema if not exists yhu_referral_private;
revoke all on schema yhu_referral_private from public, anon, authenticated;
grant usage on schema yhu_referral_private to service_role;
create table if not exists yhu_referral_private.bank_details(
  withdrawal_id text primary key, account_number text not null
);
alter table yhu_referral_private.bank_details enable row level security;
revoke all on yhu_referral_private.bank_details from public, anon, authenticated;
grant select, insert on yhu_referral_private.bank_details to service_role;
-- Preserve any requests admitted between migrations without exposing account numbers in shared ledger data.
insert into yhu_referral_private.bank_details(withdrawal_id,account_number)
select source_document_id,data->>'accountNumber' from public.yhu_payment_ledger_records
where record_type='payout' and source_feature='universe_referral_withdrawal' and data ? 'accountNumber'
on conflict (withdrawal_id) do nothing;
update public.yhu_payment_ledger_records set data=(data-'accountNumber')||
  jsonb_build_object('accountNumberMasked','****'||right(data->>'accountNumber',4))
where record_type='payout' and source_feature='universe_referral_withdrawal' and data ? 'accountNumber';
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
        or previous.amount is distinct from amount_usd or not exists (
             select 1 from yhu_referral_private.bank_details d where d.withdrawal_id=key and d.account_number=p_account_number
        )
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
      'bankCountry',p_bank_country,'bankName',p_bank_name,'accountName',p_account_name,'accountNumberMasked','****'||right(p_account_number,4),
      'metadata',jsonb_build_object('requestSource','referral_money','manualReview',true),'createdAt',stamp,'updatedAt',stamp),
    stamp,stamp,stamp
  );
  insert into yhu_referral_private.bank_details(withdrawal_id,account_number) values(key,p_account_number);
  return jsonb_build_object('id',key,'status','pending_review','amount',amount_usd,'currency','USD');
end;
$$;

create or replace function public.yhu_referral_bank_destination(p_id text)
returns jsonb language sql stable security invoker set search_path = ''
as $$
  select jsonb_build_object('bankCountry',p.data->>'bankCountry','bankName',p.data->>'bankName',
    'accountName',p.data->>'accountName','accountNumber',d.account_number)
  from public.yhu_payment_ledger_records p
  join yhu_referral_private.bank_details d on d.withdrawal_id=p.source_document_id
  where p.record_type='payout' and p.source_feature='universe_referral_withdrawal'
    and p.source_document_id=p_id and p.status='processing'
$$;
revoke all on function public.yhu_referral_bank_destination(text) from public,anon,authenticated;
grant execute on function public.yhu_referral_bank_destination(text) to service_role;
commit;
