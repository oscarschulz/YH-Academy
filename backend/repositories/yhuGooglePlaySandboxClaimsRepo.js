'use strict';
// This table is only for sandbox receipt ownership. It never grants paid access.
const TABLE='yhu_google_play_sandbox_claims';
function createGooglePlaySandboxClaimsRepo(client) {
  async function read(receiptHash) {
    const {data,error}=await client.from(TABLE).select('receipt_hash,owner_id,division,product_identifier,billing_plan,is_sandbox')
      .eq('receipt_hash',receiptHash).maybeSingle();
    if(error) throw Error('Sandbox claim lookup failed');
    return data;
  }
  return {
    async ready() {
      const {data,error}=await client.rpc('yhu_google_play_sandbox_ready');
      return !error && data===true;
    },
    read,
    async claim(record) {
      const {error}=await client.from(TABLE).upsert(record,{onConflict:'receipt_hash',ignoreDuplicates:true});
      if(error) throw Error('Sandbox claim insert failed');
      return read(record.receipt_hash);
    }
  };
}
module.exports={createGooglePlaySandboxClaimsRepo};
