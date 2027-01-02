-- New decision emails only; no historic recipient backfill. No email addresses stored.
create table public.yhu_application_email_deliveries (
  event_key text primary key check (event_key ~ '^[0-9a-f]{64}$'),
  division text not null check (division in ('academyApplication','plazaApplication','federationApplication','plazaPatronApplication')),
  action text not null check (action in ('approved','rejected','waitlisted','unlock_granted','unlock_updated','unlock_removed')),
  state text not null check (state in ('claimed','accepted','failed_or_unknown')),
  created_at timestamptz not null default now(),
  finished_at timestamptz
);
alter table public.yhu_application_email_deliveries enable row level security;
revoke all on table public.yhu_application_email_deliveries from public, anon, authenticated, service_role;
grant insert, update, select on table public.yhu_application_email_deliveries to service_role;
