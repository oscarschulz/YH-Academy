-- Service-role-only bounded audit of historical, already-claimed monthly Play orders.
-- No access grants, charges, refunds, balances or membership writes.
create table if not exists public.yhu_google_play_historical_audit_checks (
 order_id text primary key check (order_id ~ '^GPA\.[0-9]{4}-[0-9]{4}-[0-9]{4}-[0-9]{5}(\.\.[0-9]+)?$'),
 last_attempt_at timestamptz not null,
 last_success_at timestamptz
);
alter table public.yhu_google_play_historical_audit_checks enable row level security;
revoke all on public.yhu_google_play_historical_audit_checks from public,anon,authenticated;
grant select,insert,update on public.yhu_google_play_historical_audit_checks to service_role;
create or replace function public.yhu_claim_google_play_historical_audit_batch(p_limit integer)
returns table(user_id text,division text,transaction_id text,product_identifier text)
language sql security invoker set search_path='' as $$
 with candidates as (
  select l.payer_uid::text as uid,l.source_division::text as div,l.provider_payment_id::text as tx,c.product_identifier::text as product
  from public.yhu_payment_ledger_records l
  join public.yhu_google_play_production_claims c on c.receipt_hash=encode(sha256(convert_to('yhu-google-play-production:'||split_part(l.provider_payment_id,'..',1),'UTF8')),'hex')
  left join public.yhu_google_play_historical_audit_checks a on a.order_id=l.provider_payment_id
  where l.provider='google_play' and l.source_feature='verified_badge' and l.status in ('paid','refunded')
    and l.provider_payment_id ~ '^GPA\.[0-9]{4}-[0-9]{4}-[0-9]{4}-[0-9]{5}(\.\.[0-9]+)?$'
    and l.paid_at_source>now()-interval '3 years' and c.is_sandbox=false and c.billing_plan='monthly'
    and c.owner_id=l.payer_uid and c.division=l.source_division
    and c.product_identifier=l.data->'metadata'->>'productIdentifier'
    and c.product_identifier in ('com.younghustlersuniverse.yha.monthly','com.younghustlersuniverse.yhf.monthly')
    and split_part(c.last_store_transaction_id,'..',1)=split_part(l.provider_payment_id,'..',1)
    and c.last_store_transaction_id<>l.provider_payment_id
    and case when l.provider_payment_id ~ '^GPA\.[0-9]{4}-[0-9]{4}-[0-9]{4}-[0-9]{5}(\.\.[0-9]+)?$'
      and c.last_store_transaction_id ~ '^GPA\.[0-9]{4}-[0-9]{4}-[0-9]{4}-[0-9]{5}(\.\.[0-9]+)?$'
      then coalesce(nullif(split_part(l.provider_payment_id,'..',2),'')::numeric,-1)<coalesce(nullif(split_part(c.last_store_transaction_id,'..',2),'')::numeric,-1) else false end
    and (a.last_attempt_at is null or a.last_attempt_at<now()-interval '24 hours')
  order by a.last_attempt_at asc nulls first,l.paid_at_source,l.provider_payment_id
  limit least(greatest(coalesce(p_limit,1),1),12)
  for update of l skip locked
 ), leased as (
  insert into public.yhu_google_play_historical_audit_checks(order_id,last_attempt_at)
  select distinct tx,now() from candidates
  on conflict(order_id) do update set last_attempt_at=excluded.last_attempt_at
  where public.yhu_google_play_historical_audit_checks.last_attempt_at<now()-interval '24 hours'
  returning order_id
 )
 select distinct c.uid,c.div,c.tx,c.product from candidates c join leased on leased.order_id=c.tx;
$$;
revoke all on function public.yhu_claim_google_play_historical_audit_batch(integer) from public,anon,authenticated;
grant execute on function public.yhu_claim_google_play_historical_audit_batch(integer) to service_role;
