-- LOCAL REVIEW CANDIDATE ONLY. Do not apply to production until release gates pass.
-- Keep the canonical badge record and immutable Play receipt ownership in one transaction.
create table public.yhu_google_play_production_claims (
 receipt_hash text primary key check (receipt_hash ~ '^[0-9a-f]{64}$'),
 owner_id text not null,
 division text not null check (division in ('academy','federation')),
 product_identifier text not null,
 billing_plan text not null check (billing_plan in ('monthly','lifetime')),
 is_sandbox boolean not null default false check (is_sandbox=false),
 last_observed_at timestamptz not null,
 last_store_transaction_id text not null,
 last_status text not null check (last_status in ('active','expired','refunded','revoked'))
);
alter table public.yhu_google_play_production_claims enable row level security;
revoke all on public.yhu_google_play_production_claims from public, anon, authenticated;
grant select, insert, update on public.yhu_google_play_production_claims to service_role;
create function public.yhu_apply_google_play_production_badge(
 p_uid text,p_division text,p_proof jsonb,p_state text,p_observed_at timestamptz,p_expected_updated_at timestamptz
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
 u public.yhu_users%rowtype;
 b public.yhu_verified_badge_records%rowtype;
 c public.yhu_google_play_production_claims%rowtype;
 product text; plan text; tx text; chain text; hash text; exp timestamptz; bought timestamptz; prefix text; approved text;
 legacy jsonb; badge_data jsonb; badge_active boolean; recorded boolean;
begin
 if p_uid is null or p_uid='' or p_uid like '$RCAnonymousID:%' or p_division not in ('academy','federation') or p_state not in ('active','expired','refunded','revoked') or p_observed_at is null or p_observed_at<now()-interval '5 minutes' or p_observed_at>now()+interval '30 seconds' or jsonb_typeof(p_proof)<>'object' or p_proof->'isSandbox' is distinct from 'false'::jsonb or p_proof->>'provider' is distinct from 'google_play' or p_proof->>'division' is distinct from p_division then return jsonb_build_object('ok',false,'code','invalid_verified_proof'); end if;
 prefix:=case when p_division='academy' then 'yha' else 'yhf' end;
 plan:=p_proof->>'billingPlan'; product:=p_proof->>'productIdentifier'; tx:=p_proof->>'providerPaymentId'; hash:=p_proof->>'receiptHash';
 if plan is null or plan not in ('monthly','lifetime') or product is distinct from 'com.younghustlersuniverse.'||prefix||'.'||plan or tx is null or tx !~ '^GPA\.[0-9]{4}-[0-9]{4}-[0-9]{4}-[0-9]{5}(\.\.[0-9]+)?$' then return jsonb_build_object('ok',false,'code','invalid_catalog'); end if;
 chain:=case when plan='monthly' then split_part(tx,'..',1) else tx end;
 if (plan='lifetime' and tx like '%..%') or hash is distinct from encode(sha256(convert_to('yhu-google-play-production:'||chain,'UTF8')),'hex') then return jsonb_build_object('ok',false,'code','invalid_receipt_chain');end if;
 begin
 bought:=(p_proof->>'purchasedAt')::timestamptz;exp:=nullif(p_proof->>'expiresAt','')::timestamptz;
 exception when others then return jsonb_build_object('ok',false,'code','invalid_period'); end;
 if bought is null or bought>now() or (plan='monthly' and (exp is null or exp<=bought)) or (plan='lifetime' and exp is not null) or (p_state='active' and plan='monthly' and exp<=now()) or (p_state='expired' and (exp is null or exp>now())) then return jsonb_build_object('ok',false,'code','invalid_period'); end if;
 select * into u from public.yhu_users where user_id=p_uid and (auth_uid=p_uid or (coalesce(auth_uid,'')='' and firebase_uid=p_uid and source_document_id=p_uid)) for update;
 if not found or u.is_deleted or u.account_status is distinct from 'active' or coalesce(u.raw_data->>'billingQaOnly','false')='true' then return jsonb_build_object('ok',false,'code','account_not_eligible');end if;
 -- Serialize attempts for one receipt, including cross-account races.
 perform pg_advisory_xact_lock(hashtextextended(hash,0));
 select * into c from public.yhu_google_play_production_claims where receipt_hash=hash for update;
 recorded:=found;
 if recorded and (c.owner_id is distinct from p_uid or c.division is distinct from p_division or c.product_identifier is distinct from product or c.billing_plan is distinct from plan) then return jsonb_build_object('ok',false,'code','receipt_owner_mismatch');end if;
 if recorded and c.last_observed_at>=p_observed_at then return jsonb_build_object('ok',false,'code','stale_observation');end if;
 select * into b from public.yhu_verified_badge_records where user_id=p_uid and division=p_division for update;
 if b.updated_at is distinct from p_expected_updated_at then return jsonb_build_object('ok',false,'code','badge_changed_retry');end if;
 if b.active and b.provider is distinct from 'google_play' then return jsonb_build_object('ok',false,'code','other_provider_active');end if;
 legacy:=u.raw_data->'verificationBadges'->p_division;
 if b.id is null and legacy->'active'='true'::jsonb then return jsonb_build_object('ok',false,'code','legacy_active_reconcile_first');end if;
 if p_state='active' then
  approved:=coalesce(nullif(u.public_meta->>(p_division||'MembershipStatus'),''),nullif(u.public_meta->>(p_division||'ApplicationStatus'),''),nullif(u.public_meta->p_division->>'status',''),nullif(u.data->>(p_division||'MembershipStatus'),''),nullif(u.data->>(p_division||'ApplicationStatus'),''),nullif(u.raw_data->>(p_division||'MembershipStatus'),''),nullif(u.raw_data->>(p_division||'ApplicationStatus'),''));
  if lower(coalesce(approved,''))<>'approved' then return jsonb_build_object('ok',false,'code','approval_required');end if;
  if b.provider='google_play' and b.active and b.data->>'receiptHash' is distinct from hash then return jsonb_build_object('ok',false,'code','different_active_google_receipt');end if;
  if recorded and c.last_status in ('refunded','revoked') and tx=c.last_store_transaction_id then return jsonb_build_object('ok',false,'code','terminal_receipt_review');end if;
  if b.provider='google_play' and b.data->>'receiptHash'=hash and b.expires_at_source>exp then return jsonb_build_object('ok',false,'code','stale_period');end if;
 else
  if not recorded or b.provider is distinct from 'google_play' or b.data->>'receiptHash' is distinct from hash then return jsonb_build_object('ok',false,'code','unrelated_terminal_receipt');end if;
  -- Older renewal/refund cannot revoke a newer paid period without current proof.
  if b.provider_payment_id is distinct from tx then return jsonb_build_object('ok',false,'code','different_transaction_review');end if;
 end if;
 badge_active:=p_state='active';
 badge_data:=jsonb_build_object('division',p_division,'code',upper(prefix),'active',badge_active,'status',p_state,'provider','google_play','paymentMethod','google_play_billing','paymentStatus',case when badge_active then 'paid' else p_state end,'productIdentifier',product,'billingPlan',plan,'receiptHash',hash,'providerPaymentId',tx,'lifetimeAccess',plan='lifetime','expiresAt',exp,'activatedAt',bought,'cancelAtPeriodEnd',coalesce(p_proof->'cancelAtPeriodEnd','false'::jsonb),'verifiedBy','revenuecat-google-play-production','observedAt',p_observed_at);
 -- A write collision or error rolls back the claim along with the badge.
 insert into public.yhu_google_play_production_claims(receipt_hash,owner_id,division,product_identifier,billing_plan,last_observed_at,last_store_transaction_id,last_status) values(hash,p_uid,p_division,product,plan,p_observed_at,tx,p_state)
 on conflict(receipt_hash) do update set last_observed_at=excluded.last_observed_at,last_store_transaction_id=excluded.last_store_transaction_id,last_status=excluded.last_status;
 insert into public.yhu_verified_badge_records(user_id,division,badge_code,active,status,payment_status,provider,payment_method,billing_plan,lifetime_access,provider_payment_id,activated_at_source,expires_at_source,updated_at_source,source_document_path,public_meta,data,updated_at)
 values(p_uid,p_division,upper(prefix),badge_active,p_state,case when badge_active then 'paid' else p_state end,'google_play','google_play_billing',plan,plan='lifetime',tx,bought,exp,now(),'users/'||p_uid||'/verificationBadges/'||p_division,jsonb_build_object('active',badge_active,'status',p_state),badge_data,clock_timestamp())
 on conflict(user_id,division) do update set badge_code=excluded.badge_code,active=excluded.active,status=excluded.status,payment_status=excluded.payment_status,provider=excluded.provider,payment_method=excluded.payment_method,billing_plan=excluded.billing_plan,lifetime_access=excluded.lifetime_access,provider_payment_id=excluded.provider_payment_id,activated_at_source=excluded.activated_at_source,expires_at_source=excluded.expires_at_source,updated_at_source=excluded.updated_at_source,source_document_path=excluded.source_document_path,public_meta=excluded.public_meta,data=excluded.data,updated_at=excluded.updated_at
 where public.yhu_verified_badge_records.updated_at=p_expected_updated_at;
 if not found then raise exception 'concurrent badge write';end if;
 return jsonb_build_object('ok',true,'badge',badge_data);
end $$;
revoke all on function public.yhu_apply_google_play_production_badge(text,text,jsonb,text,timestamptz,timestamptz) from public, anon, authenticated;
grant execute on function public.yhu_apply_google_play_production_badge(text,text,jsonb,text,timestamptz,timestamptz) to service_role;