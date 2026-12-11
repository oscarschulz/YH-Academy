begin;
create or replace function public.yhu_referral_withdrawal_is_backed(p_uid text)
returns boolean language sql stable security invoker set search_path = ''
as $$
  select coalesce((b->>'earnedMinor')::bigint >= (b->>'reservedMinor')::bigint + (b->>'paidMinor')::bigint,false)
  from public.yhu_referral_wallet_balance(p_uid) b
$$;
revoke all on function public.yhu_referral_withdrawal_is_backed(text) from public,anon,authenticated;
grant execute on function public.yhu_referral_withdrawal_is_backed(text) to service_role;

create or replace function public.yhu_referral_bank_destination(p_id text)
returns jsonb language sql stable security invoker set search_path = ''
as $$
  select jsonb_build_object('bankCountry',p.data->>'bankCountry','bankName',p.data->>'bankName',
    'accountName',p.data->>'accountName','accountNumber',d.account_number)
  from public.yhu_payment_ledger_records p
  join yhu_referral_private.bank_details d on d.withdrawal_id=p.source_document_id
  where p.record_type='payout' and p.source_feature='universe_referral_withdrawal'
    and p.source_document_id=p_id and p.status='processing'
    and public.yhu_referral_withdrawal_is_backed(p.receiver_uid)
$$;
revoke all on function public.yhu_referral_bank_destination(text) from public,anon,authenticated;
grant execute on function public.yhu_referral_bank_destination(text) to service_role;
commit;
