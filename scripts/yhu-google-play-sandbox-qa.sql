-- QA ONLY: apply to an isolated QA database, not production. No paid grants.
create table public.yhu_google_play_sandbox_claims (
    receipt_hash text primary key check (receipt_hash ~ '^[0-9a-f]{64}$'),
    owner_id text not null check (length(owner_id) between 1 and 128),
    division text not null check (division in ('academy','federation')),
    product_identifier text not null,
    billing_plan text not null check (billing_plan in ('monthly','lifetime')),
    is_sandbox boolean not null check (is_sandbox is true),
    claimed_at timestamptz not null default now(),
    check (product_identifier = 'com.younghustlersuniverse.' ||
      case division when 'academy' then 'yha' else 'yhf' end || '.' || billing_plan)
);
alter table public.yhu_google_play_sandbox_claims enable row level security;
revoke all on public.yhu_google_play_sandbox_claims from public, anon, authenticated, service_role;
grant select, insert on public.yhu_google_play_sandbox_claims to service_role;
-- No UPDATE/DELETE rights. Unique receipt hash arbitrates concurrent inserts.

-- Invoker-only readiness contract: permission errors cannot enable checkout.
create function public.yhu_google_play_sandbox_ready() returns boolean
language sql stable security invoker set search_path = ''
as $$
  select current_user = 'service_role'
    and pg_catalog.has_table_privilege(current_user,'public.yhu_google_play_sandbox_claims','SELECT')
    and pg_catalog.has_table_privilege(current_user,'public.yhu_google_play_sandbox_claims','INSERT')
    and not pg_catalog.has_table_privilege(current_user,'public.yhu_google_play_sandbox_claims','UPDATE,DELETE')
    and not pg_catalog.has_table_privilege('anon','public.yhu_google_play_sandbox_claims','SELECT,INSERT,UPDATE,DELETE')
    and not pg_catalog.has_table_privilege('authenticated','public.yhu_google_play_sandbox_claims','SELECT,INSERT,UPDATE,DELETE')
    and (select relrowsecurity from pg_catalog.pg_class
         where oid='public.yhu_google_play_sandbox_claims'::pg_catalog.regclass)
$$;
revoke all on function public.yhu_google_play_sandbox_ready() from public,anon,authenticated,service_role;
grant execute on function public.yhu_google_play_sandbox_ready() to service_role;
