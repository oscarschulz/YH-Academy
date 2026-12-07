-- Staging candidate. Default disabled, no historical data scan or insertion.
begin;
create schema yhu_legion_signup;
revoke all on schema yhu_legion_signup from public, anon, authenticated, service_role;
create table yhu_legion_signup.policy (
  singleton boolean primary key default true check(singleton),
  capture_enabled boolean not null default false,
  delivery_enabled boolean not null default false,
  activated_at timestamptz,
  check(not (capture_enabled or delivery_enabled) or activated_at is not null)
);
insert into yhu_legion_signup.policy default values;
create table yhu_legion_signup.outbox (
  user_uid text primary key check(length(user_uid) between 1 and 160),
  visit uuid not null unique,
  influencer uuid not null,
  registered_at timestamptz not null,
  attempted smallint not null default 0 check(attempted between 0 and 8),
  next_at timestamptz not null default now(),
  lease uuid,
  state text not null default 'pending' check(state in ('pending','sent','failed'))
);
create index yhu_legion_signup_due on yhu_legion_signup.outbox(next_at) where state='pending';
alter table yhu_legion_signup.policy enable row level security;
alter table yhu_legion_signup.outbox enable row level security;
revoke all on all tables in schema yhu_legion_signup from public,anon,authenticated,service_role;

create function public.yhu_legion_stage_signup(p_uid text,p_visit uuid,p_influencer uuid,p_registered timestamptz)
returns boolean language sql security definer set search_path='' as $$
  with inserted as (
    insert into yhu_legion_signup.outbox(user_uid,visit,influencer,registered_at)
    select p_uid,p_visit,p_influencer,p_registered
    from yhu_legion_signup.policy p
    where p.singleton and p.capture_enabled and p_registered >= p.activated_at
      and p_registered between now()-interval '10 minutes' and now()
      and p_uid is not null and length(p_uid) between 1 and 160
      and p_visit is not null and p_influencer is not null
    on conflict do nothing returning 1
  ) select exists(select 1 from inserted)
$$;
create function public.yhu_legion_claim_signup(p_limit integer default 5)
returns table (user_uid text,visit uuid,influencer uuid,lease uuid)
language sql security definer set search_path='' as $$
  with expired as (
    update yhu_legion_signup.outbox o set state='failed',lease=null
    where o.state='pending' and o.attempted=8 and o.next_at<=now()
      and exists(select 1 from yhu_legion_signup.policy p where p.singleton and p.delivery_enabled)
  ), ready as (
    select o.user_uid from yhu_legion_signup.outbox o
    join public.yhu_users u on u.user_id=o.user_uid and u.created_at_source=o.registered_at
    join yhu_legion_signup.policy p on p.singleton
    where p.delivery_enabled and o.registered_at>=p.activated_at
      and o.state='pending' and o.attempted<8 and o.next_at<=now()
      and u.is_deleted is false and u.account_status='active'
      and u.public_meta->'isVerified'='true'::jsonb
      and nullif(u.raw_data#>>'{referredBy,referrerUid}','') is null
      and nullif(u.data#>>'{referredBy,referrerUid}','') is null
    order by o.next_at,o.user_uid limit greatest(1,least(30,coalesce(p_limit,5)))
    for update of o skip locked
  )
  update yhu_legion_signup.outbox o
  set lease=gen_random_uuid(),next_at=now()+interval '2 minutes',attempted=o.attempted+1
  from ready r where o.user_uid=r.user_uid returning o.user_uid,o.visit,o.influencer,o.lease
$$;
create function public.yhu_legion_finish_signup(p_uid text,p_lease uuid,p_result text)
returns boolean language sql security definer set search_path='' as $$
  with changed as (
    update yhu_legion_signup.outbox o
    set state=case when p_result='sent' then 'sent' when o.attempted=8 then 'failed' else 'pending' end,
        lease=null,next_at=now()+make_interval(secs=>least(3600,30*(1 << greatest(o.attempted-1,0))))
    where o.user_uid=p_uid and o.lease=p_lease and o.state='pending' and p_result in ('sent','retry')
    returning 1
  ) select exists(select 1 from changed)
$$;
revoke all on function public.yhu_legion_stage_signup(text,uuid,uuid,timestamptz), public.yhu_legion_claim_signup(integer), public.yhu_legion_finish_signup(text,uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.yhu_legion_stage_signup(text,uuid,uuid,timestamptz), public.yhu_legion_claim_signup(integer), public.yhu_legion_finish_signup(text,uuid,text) to service_role;
commit;
