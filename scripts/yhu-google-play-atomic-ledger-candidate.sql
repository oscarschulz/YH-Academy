-- LOCAL REVIEW ONLY: installs alongside yhu-google-play-production-atomic-candidate.sql.
-- Order evidence is produced by the server's authenticated GET to Google, not a client.
create function public.yhu_apply_google_play_badge_and_order(
 p_uid text,p_division text,p_proof jsonb,p_state text,p_observed_at timestamptz,p_expected_updated_at timestamptz,p_order jsonb
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare
 r jsonb; tx text; row_key text; doc_path text; gross numeric; refunded numeric; cur text; pay_status text; paid_at timestamptz; event_at timestamptz; previous public.yhu_payment_ledger_records%rowtype; payload jsonb;
begin
 if p_order->'ok' is distinct from 'true'::jsonb or p_order->>'orderId' is distinct from p_proof->>'providerPaymentId' or p_order->>'productIdentifier' is distinct from p_proof->>'productIdentifier' then return jsonb_build_object('ok',false,'code','order_proof_mismatch');end if;
 tx:=p_order->>'orderId'; cur:=p_order->>'currency';pay_status:=p_order->>'paymentStatus';
 if tx is null or tx !~ '^GPA\.[0-9]{4}-[0-9]{4}-[0-9]{4}-[0-9]{5}(\.\.[0-9]+)?$' or cur is null or cur !~ '^[A-Z]{3}$' or pay_status is null or pay_status not in ('paid','refunded') or coalesce(p_order->>'grossAmount','') !~ '^[0-9]{1,12}\.[0-9]{9}$' or coalesce(p_order->>'refundedAmount','') !~ '^[0-9]{1,12}\.[0-9]{9}$' then return jsonb_build_object('ok',false,'code','order_fields_invalid');end if;
 begin
 gross:=(p_order->>'grossAmount')::numeric;refunded:=(p_order->>'refundedAmount')::numeric;paid_at:=(p_order->>'paidAt')::timestamptz;event_at:=(p_order->>'lastEventAt')::timestamptz;
 exception when others then return jsonb_build_object('ok',false,'code','order_fields_invalid');end;
 if paid_at is null or event_at is null or paid_at>event_at or event_at>now()+interval '30 seconds' or refunded>gross or (pay_status='refunded' and refunded<>gross) or (pay_status='paid' and refunded=gross and gross>0) then return jsonb_build_object('ok',false,'code','order_fields_invalid');end if;
 row_key:='pay_google_play_'||encode(sha256(convert_to(tx,'UTF8')),'hex');doc_path:='yhPaymentLedger/'||row_key;
 -- First acquire the existing canonical receipt locks. On any subsequent ledger failure the entire RPC rolls back.
 r:=public.yhu_apply_google_play_production_badge(p_uid,p_division,p_proof,p_state,p_observed_at,p_expected_updated_at);
 if r->'ok' is distinct from 'true'::jsonb then return r;end if;
 select * into previous from public.yhu_payment_ledger_records where source_document_path=doc_path for update;
 if found and (previous.payer_uid is distinct from p_uid or previous.provider is distinct from 'google_play' or previous.provider_payment_id is distinct from tx or previous.source_division is distinct from p_division or previous.currency is distinct from cur or previous.amount is distinct from gross or previous.paid_at_source is distinct from paid_at or previous.data->'metadata'->>'productIdentifier' is distinct from p_order->>'productIdentifier' or (previous.data->'metadata'->>'orderLastEventAt')::timestamptz>event_at or (previous.status='refunded' and pay_status<>'refunded') or coalesce((previous.data->'metadata'->>'refundedAmount')::numeric,0)>refunded) then raise exception 'google play ledger evidence conflict';end if;
 payload:=jsonb_build_object('id',row_key,'payerUid',p_uid,'sourceDivision',p_division,'sourceFeature','verified_badge','sourceRecordId',tx,'provider','google_play','providerPaymentId',tx,'paymentMethod','google_play_billing','providerStatus',pay_status,'status',pay_status,'amount',gross,'currency',cur,'paidAt',paid_at,'createdAt',paid_at,'updatedAt',now(),'platformCommissionAmount',0,'operatorPayoutAmount',0,'metadata',jsonb_build_object('productIdentifier',p_order->>'productIdentifier','billingPlan',p_proof->>'billingPlan','orderLastEventAt',event_at,'refundedAmount',refunded,'financialProof','google_play_orders_api','referralPayable',false));
 insert into public.yhu_payment_ledger_records(firebase_app,source_collection_path,source_collection_root,source_document_id,source_document_path,record_type,user_id,payer_uid,source_division,source_feature,source_record_id,provider,provider_payment_id,provider_status,status,method,payment_method,amount,currency,platform_commission_amount,operator_payout_amount,commission_amount,data,created_at_source,updated_at_source,paid_at_source,updated_at)
 values('supabase','yhPaymentLedger','yhPaymentLedger',row_key,doc_path,'payment',p_uid,p_uid,p_division,'verified_badge',tx,'google_play',tx,pay_status,pay_status,'google_play_billing','google_play_billing',gross,cur,0,0,0,payload,paid_at,now(),paid_at,now())
 on conflict(source_document_path) do update set status=excluded.status,provider_status=excluded.provider_status,data=excluded.data,updated_at_source=excluded.updated_at_source,updated_at=excluded.updated_at
 where public.yhu_payment_ledger_records.payer_uid=excluded.payer_uid and public.yhu_payment_ledger_records.provider='google_play' and public.yhu_payment_ledger_records.provider_payment_id=excluded.provider_payment_id;
 if not found then raise exception 'google play ledger conflict';end if;
 update public.yhu_verified_badge_records set payment_ledger_id=row_key,data=data||jsonb_build_object('paymentLedgerId',row_key,'amount',gross,'currency',cur) where user_id=p_uid and division=p_division and provider='google_play' and provider_payment_id=tx;
 if not found then raise exception 'google play badge ledger link missing';end if;
 return r||jsonb_build_object('badge',r->'badge'||jsonb_build_object('paymentLedgerId',row_key,'amount',gross,'currency',cur));
end $$;
revoke all on function public.yhu_apply_google_play_badge_and_order(text,text,jsonb,text,timestamptz,timestamptz,jsonb) from public,anon,authenticated;
grant execute on function public.yhu_apply_google_play_badge_and_order(text,text,jsonb,text,timestamptz,timestamptz,jsonb) to service_role;
-- Available only to backend service_role after the full schema is installed.
create function public.yhu_google_play_production_ready() returns boolean
language sql security invoker set search_path='' as $$
 select to_regclass('public.yhu_payment_ledger_records') is not null
 and to_regclass('public.yhu_google_play_production_claims') is not null
 and to_regprocedure('public.yhu_apply_google_play_badge_and_order(text,text,jsonb,text,timestamptz,timestamptz,jsonb)') is not null
$$;
revoke all on function public.yhu_google_play_production_ready() from public,anon,authenticated;
grant execute on function public.yhu_google_play_production_ready() to service_role;
