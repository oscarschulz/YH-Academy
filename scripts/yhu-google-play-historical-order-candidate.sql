-- STAGING candidate: reconcile independently proven historical Google orders without changing current entitlement.
create function public.yhu_reconcile_google_play_historical_order(p_uid text,p_division text,p_proof jsonb,p_order jsonb) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare
 tx text; row_key text; doc_path text; gross numeric; refunded numeric; cur text; pay_status text; paid_at timestamptz; event_at timestamptz; previous public.yhu_payment_ledger_records%rowtype; payload jsonb; claim public.yhu_google_play_production_claims%rowtype; hash text; chain text; plan text; product text; sku_prefix text;
begin
 if p_uid is null or p_uid='' or p_division not in ('academy','federation') or p_proof->'isSandbox' is distinct from 'false'::jsonb or p_proof->>'provider' is distinct from 'google_play' or p_proof->>'division' is distinct from p_division or p_order->'ok' is distinct from 'true'::jsonb or p_order->>'orderId' is distinct from p_proof->>'providerPaymentId' or p_order->>'productIdentifier' is distinct from p_proof->>'productIdentifier' then return jsonb_build_object('ok',false,'code','order_proof_mismatch');end if;
 tx:=p_order->>'orderId'; cur:=p_order->>'currency';pay_status:=p_order->>'paymentStatus';
 if tx is null or tx !~ '^GPA\.[0-9]{4}-[0-9]{4}-[0-9]{4}-[0-9]{5}(\.\.[0-9]+)?$' or cur is null or cur !~ '^[A-Z]{3}$' or pay_status is null or pay_status not in ('paid','refunded') or coalesce(p_order->>'grossAmount','') !~ '^[0-9]{1,12}\.[0-9]{9}$' or coalesce(p_order->>'refundedAmount','') !~ '^[0-9]{1,12}\.[0-9]{9}$' then return jsonb_build_object('ok',false,'code','order_fields_invalid');end if;
 begin
 gross:=(p_order->>'grossAmount')::numeric;refunded:=(p_order->>'refundedAmount')::numeric;paid_at:=(p_order->>'paidAt')::timestamptz;event_at:=(p_order->>'lastEventAt')::timestamptz;
 exception when others then return jsonb_build_object('ok',false,'code','order_fields_invalid');end;
 if paid_at is null or event_at is null or paid_at>event_at or event_at>now()+interval '30 seconds' or refunded>gross or (pay_status='refunded' and refunded<>gross) or (pay_status='paid' and refunded=gross and gross>0) then return jsonb_build_object('ok',false,'code','order_fields_invalid');end if;

 sku_prefix:=case when p_division='academy' then 'yha' else 'yhf' end; plan:=p_proof->>'billingPlan';product:=p_proof->>'productIdentifier';hash:=p_proof->>'receiptHash';
 if plan is null or plan not in ('monthly','lifetime') or product is distinct from 'com.younghustlersuniverse.'||sku_prefix||'.'||plan or (plan='lifetime' and tx like '%..%') then return jsonb_build_object('ok',false,'code','invalid_catalog');end if;
 chain:=case when plan='monthly' then split_part(tx,'..',1) else tx end;
 if hash is distinct from encode(sha256(convert_to('yhu-google-play-production:'||chain,'UTF8')),'hex') then return jsonb_build_object('ok',false,'code','invalid_receipt_chain');end if;
 perform pg_advisory_xact_lock(hashtextextended(hash,0));
 select * into claim from public.yhu_google_play_production_claims where receipt_hash=hash for update;
 if not found or claim.owner_id is distinct from p_uid or claim.is_sandbox or claim.division is distinct from p_division or claim.product_identifier is distinct from product or claim.billing_plan is distinct from plan then return jsonb_build_object('ok',false,'code','receipt_owner_mismatch');end if;
 if claim.last_store_transaction_id=tx then return jsonb_build_object('ok',false,'code','current_order_requires_atomic_badge_sync');end if;
 if plan<>'monthly' or split_part(claim.last_store_transaction_id,'..',1)<>chain or coalesce(nullif(split_part(tx,'..',2),'')::numeric,-1)>=coalesce(nullif(split_part(claim.last_store_transaction_id,'..',2),'')::numeric,-1) or paid_at>claim.last_observed_at then return jsonb_build_object('ok',false,'code','future_order_review');end if;
 row_key:='pay_google_play_'||encode(sha256(convert_to(tx,'UTF8')),'hex');doc_path:='yhPaymentLedger/'||row_key;
 select * into previous from public.yhu_payment_ledger_records where source_document_path=doc_path for update;
 if found and (previous.payer_uid is distinct from p_uid or previous.provider is distinct from 'google_play' or previous.provider_payment_id is distinct from tx or previous.source_division is distinct from p_division or previous.currency is distinct from cur or previous.amount is distinct from gross or previous.paid_at_source is distinct from paid_at or previous.data->'metadata'->>'productIdentifier' is distinct from p_order->>'productIdentifier' or (previous.data->'metadata'->>'orderLastEventAt')::timestamptz>event_at or (previous.status='refunded' and pay_status<>'refunded') or coalesce((previous.data->'metadata'->>'refundedAmount')::numeric,0)>refunded) then raise exception 'google play ledger evidence conflict';end if;
 payload:=jsonb_build_object('id',row_key,'payerUid',p_uid,'sourceDivision',p_division,'sourceFeature','verified_badge','sourceRecordId',tx,'provider','google_play','providerPaymentId',tx,'paymentMethod','google_play_billing','providerStatus',pay_status,'status',pay_status,'amount',gross,'currency',cur,'paidAt',paid_at,'createdAt',paid_at,'updatedAt',now(),'platformCommissionAmount',0,'operatorPayoutAmount',0,'metadata',jsonb_build_object('productIdentifier',p_order->>'productIdentifier','billingPlan',p_proof->>'billingPlan','orderLastEventAt',event_at,'refundedAmount',refunded,'financialProof','google_play_orders_api','referralPayable',false));
 insert into public.yhu_payment_ledger_records(firebase_app,source_collection_path,source_collection_root,source_document_id,source_document_path,record_type,user_id,payer_uid,source_division,source_feature,source_record_id,provider,provider_payment_id,provider_status,status,method,payment_method,amount,currency,platform_commission_amount,operator_payout_amount,commission_amount,data,created_at_source,updated_at_source,paid_at_source,updated_at)
 values('supabase','yhPaymentLedger','yhPaymentLedger',row_key,doc_path,'payment',p_uid,p_uid,p_division,'verified_badge',tx,'google_play',tx,pay_status,pay_status,'google_play_billing','google_play_billing',gross,cur,0,0,0,payload,paid_at,now(),paid_at,now())
 on conflict(source_document_path) do update set status=excluded.status,provider_status=excluded.provider_status,data=excluded.data,updated_at_source=excluded.updated_at_source,updated_at=excluded.updated_at
 where public.yhu_payment_ledger_records.payer_uid=excluded.payer_uid and public.yhu_payment_ledger_records.provider='google_play' and public.yhu_payment_ledger_records.provider_payment_id=excluded.provider_payment_id;
 if not found then raise exception 'google play ledger conflict';end if;
 return jsonb_build_object('ok',true,'historicalOnly',true);
end; $$;
revoke all on function public.yhu_reconcile_google_play_historical_order(text,text,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.yhu_reconcile_google_play_historical_order(text,text,jsonb,jsonb) to service_role;

create or replace function public.yhu_google_play_production_ready() returns boolean
language sql security invoker set search_path='' as $$
 select to_regclass('public.yhu_payment_ledger_records') is not null
 and to_regclass('public.yhu_google_play_production_claims') is not null
 and to_regprocedure('public.yhu_apply_google_play_badge_and_order(text,text,jsonb,text,timestamptz,timestamptz,jsonb)') is not null
 and to_regprocedure('public.yhu_reconcile_google_play_historical_order(text,text,jsonb,jsonb)') is not null
$$;
revoke all on function public.yhu_google_play_production_ready() from public,anon,authenticated;
grant execute on function public.yhu_google_play_production_ready() to service_role;
