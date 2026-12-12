begin;

-- Exact Stripe state for an already-matched USD source payment. Keep the
-- gross commission immutable and apply current holds/reversals on reads.
create table public.yhu_stripe_referral_exposure (
  payment_row_id uuid primary key references public.yhu_payment_ledger_records(id) on delete restrict,
  payment_intent_id text not null unique,
  charge_id text not null unique,
  revision bigint not null check (revision > 0),
  captured_minor bigint not null check (captured_minor > 0),
  earned_basis_minor bigint not null,
  available_basis_minor bigint not null,
  check (0 <= available_basis_minor and available_basis_minor <= earned_basis_minor and earned_basis_minor <= captured_minor)
);
alter table public.yhu_stripe_referral_exposure enable row level security;
revoke all on public.yhu_stripe_referral_exposure from public, anon, authenticated, service_role;
grant select, insert, update on public.yhu_stripe_referral_exposure to service_role;

-- Two concurrent callbacks must not credit the same captured renewal twice.
create unique index yhu_one_stripe_badge_renewal_per_payment_intent
on public.yhu_payment_ledger_records(provider_payment_id)
where record_type='payment' and source_feature='verified_badge_renewal' and provider='stripe';

create sequence public.yhu_stripe_referral_read_revision as bigint;
revoke all on sequence public.yhu_stripe_referral_read_revision from public, anon, authenticated, service_role;
grant usage on sequence public.yhu_stripe_referral_read_revision to service_role;

create function public.yhu_reserve_stripe_referral_revision()
returns bigint language sql volatile security invoker set search_path = ''
as $$ select pg_catalog.nextval('public.yhu_stripe_referral_read_revision'::regclass) $$;
revoke all on function public.yhu_reserve_stripe_referral_revision() from public, anon, authenticated;
grant execute on function public.yhu_reserve_stripe_referral_revision() to service_role;

create function public.yhu_write_stripe_referral_exposure(
  p_payment uuid, p_intent text, p_charge text, p_revision bigint,
  p_captured bigint, p_earned_basis bigint, p_available_basis bigint
) returns boolean language plpgsql volatile security invoker set search_path = ''
as $$
declare
  owner_uid text;
  existing public.yhu_stripe_referral_exposure%rowtype;
begin
  if p_intent is null or p_charge is null or
    p_intent !~ '^pi_[a-zA-Z0-9_]+$' or p_charge !~ '^ch_[a-zA-Z0-9_]+$' or
    p_revision is null or p_revision <= 0 or p_captured is null or p_captured <= 0 or
    p_earned_basis is null or p_available_basis is null or p_available_basis < 0 or
    p_available_basis > p_earned_basis or p_earned_basis > p_captured
  then raise exception 'Invalid Stripe referral exposure'; end if;

  -- Serialize writers and recheck the current provider binding. Do not use a
  -- subscription ID or email to infer which charge paid this source record.
  perform 1 from public.yhu_payment_ledger_records p
   where p.id=p_payment and p.record_type='payment' and p.provider='stripe' and p.currency='USD'
     and p.status='paid' and p.paid_at_source is not null and round(p.amount*100)=p_captured
     and (p.provider_payment_id=p_intent or p.data#>>'{metadata,stripePaymentIntentId}'=p_intent)
     and (p.data#>>'{metadata,stripePaymentIntentId}' is null or
          p.data#>>'{metadata,stripePaymentIntentId}' in ('',p_intent))
   for update;
  if not found then raise exception 'Stripe referral source no longer matches'; end if;

  select * into existing from public.yhu_stripe_referral_exposure e where e.payment_row_id=p_payment;
  if found then
    if existing.payment_intent_id<>p_intent or existing.charge_id<>p_charge or existing.captured_minor<>p_captured
    then raise exception 'Stripe charge binding cannot change'; end if;
    if existing.revision>=p_revision then return false; end if;
  end if;

  -- Use the same per-user lock as referral withdrawals. Ordering also keeps
  -- historical duplicate referral rows from creating deadlock risks.
  for owner_uid in
    select distinct c.referrer_uid
    from public.yhu_payment_ledger_records c join public.yhu_payment_ledger_records p on p.id=p_payment
    where c.record_type='universe_referral_commission' and c.source_payment_id=p.source_document_id
      and c.referred_uid=p.payer_uid and c.referrer_uid<>c.referred_uid and c.currency='USD'
    order by c.referrer_uid
  loop
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('yhu-referral-usd:'||owner_uid,0));
  end loop;

  insert into public.yhu_stripe_referral_exposure
    (payment_row_id,payment_intent_id,charge_id,revision,captured_minor,earned_basis_minor,available_basis_minor)
    values(p_payment,p_intent,p_charge,p_revision,p_captured,p_earned_basis,p_available_basis)
    on conflict(payment_row_id) do update set
      revision=excluded.revision,earned_basis_minor=excluded.earned_basis_minor,available_basis_minor=excluded.available_basis_minor;
  return true;
end $$;

revoke all on function public.yhu_write_stripe_referral_exposure(uuid,text,text,bigint,bigint,bigint,bigint) from public, anon, authenticated;
grant execute on function public.yhu_write_stripe_referral_exposure(uuid,text,text,bigint,bigint,bigint,bigint) to service_role;

create or replace function public.yhu_referral_wallet_balance(p_uid text)
returns jsonb language sql stable security invoker set search_path = ''
as $$
 with eligible as (
   select distinct on (c.source_payment_id) c.commission_amount,c.referred_uid,
      e.captured_minor,e.earned_basis_minor,e.available_basis_minor
   from public.yhu_payment_ledger_records c
   join lateral (
      select p.id from public.yhu_payment_ledger_records p
      where p.record_type='payment' and p.source_document_id=c.source_payment_id and p.payer_uid=c.referred_uid
        and p.currency='USD' and p.status='paid' and p.paid_at_source is not null order by p.id limit 1
   ) s on true
   left join public.yhu_stripe_referral_exposure e on e.payment_row_id=s.id
   where c.record_type='universe_referral_commission' and c.referrer_uid=p_uid and c.referred_uid<>p_uid
     and c.currency='USD' and c.commission_amount>=0
     and c.status in ('available','approved','earned','paid','settled')
     and (e.earned_basis_minor is null or e.earned_basis_minor>0)
   order by c.source_payment_id,c.created_at_source nulls last,c.id
 ), amounts as (
   select referred_uid,
      round(round(commission_amount*100)*coalesce(earned_basis_minor::numeric/nullif(captured_minor,0),1)) amount_earned,
      round(round(commission_amount*100)*coalesce(available_basis_minor::numeric/nullif(captured_minor,0),1)) amount_releasable
   from eligible
 ), earned as (
   select coalesce(sum(amount_earned),0)::bigint cents,
      coalesce(sum(amount_releasable),0)::bigint releasable,
      count(distinct referred_uid) paying,count(*) payments from amounts
 ), payout as (
   select coalesce(sum(round(amount*100)) filter(where status in ('pending_review','approved','processing')),0)::bigint reserved,
          coalesce(sum(round(amount*100)) filter(where status='paid'),0)::bigint paid
   from public.yhu_payment_ledger_records
   where record_type='payout' and receiver_uid=p_uid and source_feature='universe_referral_withdrawal' and currency='USD'
 )
 select jsonb_build_object('currency','USD','earnedMinor',earned.cents,'heldMinor',earned.cents-earned.releasable,
   'reservedMinor',payout.reserved,'paidMinor',payout.paid,'payingReferrals',earned.paying,'commissionedPayments',earned.payments,
   'availableMinor',greatest(earned.releasable-payout.reserved-payout.paid,0))
 from earned cross join payout
$$;

create or replace function public.yhu_referral_withdrawal_is_backed(p_uid text)
returns boolean language sql stable security invoker set search_path = ''
as $$
  select coalesce((b->>'earnedMinor')::bigint - (b->>'heldMinor')::bigint >= (b->>'reservedMinor')::bigint + (b->>'paidMinor')::bigint,false)
  from public.yhu_referral_wallet_balance(p_uid) b
$$;
commit;
