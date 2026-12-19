
-- Squad progression consumes only new, trusted verified division events.
-- This migration does not scan, enqueue, or credit any pre-existing approval.
create schema yhu_squad_xp_private;
revoke all on schema yhu_squad_xp_private from public, anon, authenticated, service_role;
grant usage on schema yhu_squad_xp_private to service_role;

create table yhu_squad_xp_private.rollout (
  singleton boolean primary key default true check (singleton),
  starts_at timestamptz not null default statement_timestamp()
);
insert into yhu_squad_xp_private.rollout default values;

create table yhu_squad_xp_private.delivery (
  id bigint generated always as identity primary key,
  event_type text not null check (event_type in ('plaza_opportunity_approved', 'federation_deal_room_approved')),
  source_id text not null check (length(source_id) > 0),
  owner_uid text not null check (length(owner_uid) > 0),
  event_at timestamptz not null,
  state text not null default 'pending' check (state in ('pending', 'done', 'ignored', 'failed')),
  attempts integer not null default 0 check (attempts >= 0),
  -- Let the pre-existing synchronous path finish first during rolling deploy.
  next_attempt_at timestamptz not null default (statement_timestamp() + interval '2 minutes'),
  lease_token uuid,
  outcome_code text,
  created_at timestamptz not null default statement_timestamp(),
  finished_at timestamptz,
  unique (event_type, source_id)
);
create index yhu_squad_xp_delivery_due on yhu_squad_xp_private.delivery (next_attempt_at, id)
  where state = 'pending';
alter table yhu_squad_xp_private.rollout enable row level security;
alter table yhu_squad_xp_private.delivery enable row level security;
revoke all on table yhu_squad_xp_private.rollout, yhu_squad_xp_private.delivery from public, anon, authenticated, service_role;
grant select, update on table yhu_squad_xp_private.delivery to service_role;

-- Trigger-only functions write into an unexposed schema with fixed names.
-- They have no callable grants for browser or service-role API callers.
create function yhu_squad_xp_private.enqueue_plaza_approval()
returns trigger language plpgsql security definer set search_path = pg_catalog as $$
begin
  if new.event_type = 'opportunity_approved'
      and new.source_type = 'plaza_opportunity'
      and new.beneficiary_role = 'issuer'
      and new.verified_source = 'admin_plaza_listing_status_v1'
      and nullif(btrim(new.verified_by), '') is not null
      and new.reputation_points > 0
      and nullif(btrim(new.user_id), '') is not null
      and nullif(btrim(new.source_id), '') is not null
      and new.occurred_at >= (select starts_at from yhu_squad_xp_private.rollout where singleton)
  then
    insert into yhu_squad_xp_private.delivery(event_type, source_id, owner_uid, event_at)
    values ('plaza_opportunity_approved', new.source_id, new.user_id, new.occurred_at)
    on conflict (event_type, source_id) do nothing;
  end if;
  return new;
end;
$$;
revoke all on function yhu_squad_xp_private.enqueue_plaza_approval() from public, anon, authenticated, service_role;
create trigger yhu_squad_xp_enqueue_plaza_approval_v1
after insert on public.yhu_plaza_event_ledger
for each row execute function yhu_squad_xp_private.enqueue_plaza_approval();

create function yhu_squad_xp_private.enqueue_federation_approval()
returns trigger language plpgsql security definer set search_path = pg_catalog as $$
declare
  trusted_marker text := new.private_meta->>'squadXpDeliveryRequestedAtV1';
  approval_at timestamptz;
begin
  if new.record_type is distinct from 'deal_room'
      or new.data->>'adminStatus' is distinct from 'approved'
      or new.data->>'dualSyncedFrom' is distinct from 'api/admin/federation/deal-rooms/status'
      or nullif(btrim(new.data->>'adminSyncedBy'), '') is null
      or nullif(btrim(new.owner_user_id), '') is null
      or new.data->>'creatorUid' is distinct from new.owner_user_id
      or nullif(btrim(new.source_document_id), '') is null
      or trusted_marker is null
      or trusted_marker !~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$'
      or new.data->>'squadXpApprovedAt' is distinct from trusted_marker
  then
    return new;
  end if;
  if tg_op = 'UPDATE' then
    if old.private_meta->>'squadXpDeliveryRequestedAtV1' = trusted_marker then
      return new;
    end if;
  end if;
  approval_at := trusted_marker::timestamptz;
  if approval_at >= (select starts_at from yhu_squad_xp_private.rollout where singleton) then
    insert into yhu_squad_xp_private.delivery(event_type, source_id, owner_uid, event_at)
    values ('federation_deal_room_approved', new.source_document_id, new.owner_user_id, approval_at)
    on conflict (event_type, source_id) do nothing;
  end if;
  return new;
end;
$$;
revoke all on function yhu_squad_xp_private.enqueue_federation_approval() from public, anon, authenticated, service_role;
create trigger yhu_squad_xp_enqueue_federation_approval_v1
after insert or update on public.yhu_federation_records
for each row execute function yhu_squad_xp_private.enqueue_federation_approval();

-- RPCs are invoker functions: only the already-trusted Railway service role
-- may call them, and it only has read/update rights on the private delivery table.
create function public.yhu_claim_squad_xp_delivery_v1(p_lease uuid, p_limit integer default 4)
returns table (id bigint, event_type text, source_id text, owner_uid text, event_at timestamptz)
language sql security invoker set search_path = pg_catalog as $$
  with due as (
    select d.id
    from yhu_squad_xp_private.delivery d
    where p_lease is not null and d.state = 'pending' and d.next_attempt_at <= statement_timestamp()
    order by d.next_attempt_at, d.id
    limit least(4, greatest(1, coalesce(p_limit, 4)))
    for update skip locked
  )
  update yhu_squad_xp_private.delivery d
  set lease_token = p_lease, next_attempt_at = statement_timestamp() + interval '3 minutes'
  from due where due.id = d.id
  returning d.id, d.event_type, d.source_id, d.owner_uid, d.event_at;
$$;

create function public.yhu_settle_squad_xp_delivery_v1(p_id bigint, p_lease uuid, p_outcome text, p_detail text)
returns text language sql security invoker set search_path = pg_catalog as $$
  update yhu_squad_xp_private.delivery d
  set state = case when p_outcome = 'retry' and d.attempts < 11 then 'pending'
                   when p_outcome = 'retry' then 'failed'
                   else p_outcome end,
      attempts = d.attempts + 1,
      outcome_code = left(coalesce(p_detail, ''), 96),
      next_attempt_at = statement_timestamp() + make_interval(secs => least(1800, 30 * power(2, least(6, d.attempts)))),
      lease_token = null,
      finished_at = case when p_outcome = 'retry' and d.attempts < 11 then null else statement_timestamp() end
  where p_outcome in ('done', 'ignored', 'failed', 'retry')
    and d.id = p_id and d.state = 'pending' and d.lease_token = p_lease
    and d.next_attempt_at > statement_timestamp()
  returning d.state;
$$;
revoke all on function public.yhu_claim_squad_xp_delivery_v1(uuid, integer) from public, anon, authenticated, service_role;
revoke all on function public.yhu_settle_squad_xp_delivery_v1(bigint, uuid, text, text) from public, anon, authenticated, service_role;
grant execute on function public.yhu_claim_squad_xp_delivery_v1(uuid, integer) to service_role;
grant execute on function public.yhu_settle_squad_xp_delivery_v1(bigint, uuid, text, text) to service_role;
