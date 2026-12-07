-- Staging only: configure an approved project and the matching worker token in
-- Vault, then schedule privately. Applying this migration schedules nothing.
begin;
create table yhu_legion_signup.scheduler_binding (
  singleton boolean primary key default true check(singleton),
  project_ref text not null check(project_ref ~ '^[a-z0-9]{20}$'),
  enabled boolean not null default false,
  last_queued_at timestamptz,
  last_request_id bigint
);
alter table yhu_legion_signup.scheduler_binding enable row level security;
revoke all on yhu_legion_signup.scheduler_binding from public,anon,authenticated,service_role;
create function yhu_legion_signup.queue_delivery()
returns bigint language plpgsql security definer set search_path='' as $$
declare cfg yhu_legion_signup.scheduler_binding%rowtype; bearer text; req bigint;
begin
  if not exists(select 1 from yhu_legion_signup.policy where singleton and delivery_enabled and activated_at is not null) then return null; end if;
  select * into cfg from yhu_legion_signup.scheduler_binding
   where singleton and enabled and (last_queued_at is null or last_queued_at<=now()-interval '50 seconds')
   for update skip locked;
  if not found then return null; end if;
  select decrypted_secret into bearer from vault.decrypted_secrets where name='yhu_legion_scheduler_token' limit 1;
  if bearer is null or bearer !~ '^[a-f0-9]{64}$' then return null; end if;
  select net.http_post(url := 'https://' || cfg.project_ref || '.supabase.co/functions/v1/yhu-rr-signup-worker',
    body := '{}'::jsonb, headers := jsonb_build_object('Content-Type','application/json','Authorization','Bearer '||bearer),
    timeout_milliseconds := 15000) into req;
  update yhu_legion_signup.scheduler_binding set last_queued_at=now(),last_request_id=req where singleton;
  return req;
end;
$$;
revoke all on function yhu_legion_signup.queue_delivery() from public,anon,authenticated,service_role;
commit;
-- Prerequisites (staging only): pg_cron, pg_net, Vault installed. Populate the private
-- singleton, supply yhu_legion_scheduler_token matching the Edge worker, confirm the
-- project pairing before enabling, then schedule: select yhu_legion_signup.queue_delivery();
-- Match the generated ID to net._http_response, not just cron job status.
