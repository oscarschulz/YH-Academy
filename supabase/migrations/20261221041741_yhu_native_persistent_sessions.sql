create table public.yhu_native_sessions (
  id uuid primary key,
  uid text not null check (char_length(uid) between 1 and 200),
  account_id uuid not null references public.yhu_users(id) on delete cascade,
  auth_session_version bigint not null check (auth_session_version >= 0),
  refresh_hash text not null check (refresh_hash ~ '^[a-f0-9]{64}$'),
  previous_hash text check (previous_hash is null or previous_hash ~ '^[a-f0-9]{64}$'),
  expires_at timestamptz not null,
  updated_at timestamptz not null default now()
);
alter table public.yhu_native_sessions enable row level security;
revoke all privileges on table public.yhu_native_sessions from public, anon, authenticated, service_role;
grant select, insert, update, delete on table public.yhu_native_sessions to service_role;
create index yhu_native_sessions_account_idx on public.yhu_native_sessions(account_id);
create index yhu_native_sessions_expires_idx on public.yhu_native_sessions(expires_at);
comment on table public.yhu_native_sessions is 'iOS-only rotating hashed refresh credentials; no client privileges, no profile or password data; canonical account deletion cascades.';
