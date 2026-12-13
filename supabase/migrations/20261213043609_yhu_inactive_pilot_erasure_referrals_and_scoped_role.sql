begin;
set local lock_timeout='1s';
set local statement_timeout='10s';
do $inactive$
begin
 if (select ready from yhu_auth_identity_private.control where singleton) is distinct from false
   or exists(select 1 from yhu_auth_new_private.accounts)
   or exists(select 1 from yhu_auth_identity_private.alias where owner='supabase')
 then raise exception 'YHU signup foundation is no longer empty and inactive'; end if;
end $inactive$;
-- Local candidate. No enrollment, payment or payout is switched on by this file.
create table yhu_auth_new_private.referral_capture_outbox (
 uid text primary key references yhu_auth_new_private.accounts(uid) on delete cascade,
 requested_at timestamptz not null default now()
);
alter table yhu_auth_new_private.referral_capture_outbox enable row level security;
revoke all on yhu_auth_new_private.referral_capture_outbox from public, anon, authenticated, service_role, authenticator;

create unique index yhu_private_unique_referral_code on yhu_auth_new_private.accounts(refcode_idx) where refcode_idx is not null;

-- Inactive local candidate. Only the verified account UID is queued, not credentials or aliases.
create table yhu_auth_new_private.account_erasures (
 uid text primary key check(uid ~ '^yhus-[a-z0-9-]{3,80}$'),
 requested_at timestamptz not null default now()
);
alter table yhu_auth_new_private.account_erasures enable row level security;
revoke all on yhu_auth_new_private.account_erasures from public, anon, authenticated, service_role, authenticator;

-- Additive, private, not seeded or activated.
create table yhu_auth_new_private.legacy_referral_directory (
 code_digest text not null check(code_digest ~ '^[a-f0-9]{64}$'),
 uid text not null check(uid ~ '^[A-Za-z0-9_-]{1,128}$' and uid !~ '^yhus-'),
 primary key(code_digest,uid)
);
alter table yhu_auth_new_private.legacy_referral_directory enable row level security;
revoke all on yhu_auth_new_private.legacy_referral_directory from public, anon, authenticated, service_role, authenticator;

-- Local-only candidate. The role cannot log in until separately provisioned.
create role yhu_signup_runtime nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
alter table yhu_auth_identity_private.control
 add column enrollment_stage text not null default 'legacy' check(enrollment_stage in ('legacy','pilot','public','paused')),
 add column legacy_writes_fenced boolean not null default false,
 add column ever_enrolled boolean not null default false,
 add constraint yhu_signup_ready_for_enrollment check(enrollment_stage not in ('pilot','public') or (ready and legacy_writes_fenced));
grant usage on schema yhu_auth_identity_private,yhu_auth_new_private to yhu_signup_runtime;
grant select(singleton,ready,source_generation,enrollment_stage,legacy_writes_fenced,ever_enrolled)
 on yhu_auth_identity_private.control to yhu_signup_runtime;
-- PostgreSQL FOR SHARE requires UPDATE on at least one column. singleton cannot
-- be changed to any other value because of its check constraint.
grant update(singleton) on yhu_auth_identity_private.control to yhu_signup_runtime;
create policy signup_runtime_control_read on yhu_auth_identity_private.control for select to yhu_signup_runtime using(singleton);
create policy signup_runtime_control_lock on yhu_auth_identity_private.control for update to yhu_signup_runtime using(singleton) with check(singleton);
grant select(kind,digest,key_version,owner),insert(kind,digest,owner),delete on yhu_auth_identity_private.alias to yhu_signup_runtime;
create policy signup_runtime_alias_read on yhu_auth_identity_private.alias for select to yhu_signup_runtime using(true);
create policy signup_runtime_alias_insert on yhu_auth_identity_private.alias for insert to yhu_signup_runtime
 with check(owner='supabase' and key_version=1 and not shared_legacy);
create policy signup_runtime_alias_delete on yhu_auth_identity_private.alias for delete to yhu_signup_runtime using(owner='supabase' and key_version=1);
grant select,insert,delete,update(sealed_body,otp_idx,refcode_idx,referrer_idx) on yhu_auth_new_private.accounts to yhu_signup_runtime;
create policy signup_runtime_account_scope on yhu_auth_new_private.accounts for all to yhu_signup_runtime using(true) with check(true);
grant select(uid,requested_at),insert(uid),delete on yhu_auth_new_private.account_erasures,yhu_auth_new_private.referral_capture_outbox to yhu_signup_runtime;
create policy signup_runtime_erasures_scope on yhu_auth_new_private.account_erasures for all to yhu_signup_runtime using(true) with check(true);
create policy signup_runtime_outbox_scope on yhu_auth_new_private.referral_capture_outbox for all to yhu_signup_runtime using(true) with check(true);
grant select(code_digest,uid) on yhu_auth_new_private.legacy_referral_directory to yhu_signup_runtime;
create policy signup_runtime_referral_read on yhu_auth_new_private.legacy_referral_directory for select to yhu_signup_runtime using(true);


commit;