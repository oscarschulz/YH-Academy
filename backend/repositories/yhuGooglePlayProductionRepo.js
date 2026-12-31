'use strict';
// No client access or direct badge mutation. All production grants go through the
// reviewed atomic RPC; schema and ledger readiness must be explicitly confirmed.
function createGooglePlayProductionRepo({client,users,badges,readOrder}){
 return {
  orderLedgerRequired:true,
  async ready(){
    if(typeof readOrder!=='function')return false;
    const {data,error}=await client.rpc('yhu_google_play_production_ready');
    return !error&&data===true;
  },
  readMember:userId=>users.getByUid(userId),
  async readBadge(userId,division){
    const row=await badges.getVerifiedBadgeRecord(userId,division);
    return row?{updated_at:row.updated_at,mapped:badges.mapVerifiedBadgeRecord(row)}:null;
  },
  async readReceipt(receiptHash){
    const {data,error}=await client.from('yhu_google_play_production_claims').select('receipt_hash,owner_id,division,product_identifier,billing_plan,is_sandbox,last_status,last_store_transaction_id').eq('receipt_hash',receiptHash).maybeSingle();
    if(error)throw Error('Production receipt lookup unavailable');return data;
  },
  async applyHistoricalOrder({userId,division,proof}){
    if(typeof readOrder!=='function')return {ok:false};
    const order=await readOrder(proof);
    if(order?.ok!==true)return {ok:false,code:'google_play_order_not_verified'};
    const {data,error}=await client.rpc('yhu_reconcile_google_play_historical_order',{p_uid:userId,p_division:division,p_proof:proof,p_order:order});
    if(error)throw Error('Historical order reconciliation unavailable');return data;
  },
  async atomicApply({userId,division,proof,state,observedAt,expectedUpdatedAt}){
    if(typeof readOrder!=='function')throw Error('Order verification not configured');
    const order=await readOrder(proof);
    if(order?.ok!==true)return {ok:false,code:'google_play_order_not_verified'};
    // Never grant or extend entitlement if Google confirms a complete refund;
    // wait for the authoritative subscription snapshot to agree.
    if((state==='active'&&order.paymentStatus!=='paid')||(state==='refunded'&&order.paymentStatus!=='refunded'))return {ok:false,code:'google_play_order_state_mismatch'};
    const {data,error}=await client.rpc('yhu_apply_google_play_badge_and_order',{p_uid:userId,p_division:division,p_proof:proof,p_state:state,p_observed_at:observedAt,p_expected_updated_at:expectedUpdatedAt,p_order:order});
    if(error)throw Error('Production atomic receipt update unavailable');return data;
  }
 };
}
module.exports={createGooglePlayProductionRepo};