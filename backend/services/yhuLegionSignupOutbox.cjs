const {verifyYhuLegionSignup}=require('./yhuLegionSignupHandoff.cjs');

// Only the new-account registration handler calls this. The worker uses verified
// canonical identity before it ever reports, not the initial registration.
async function stageYhuLegionSignup({
  client, enabled, verificationKey, token, uid, registeredAt, referredBy,
  onFailure=()=>{},
}) {
  if(referredBy!==null)return false;
  const attribution=verifyYhuLegionSignup({
    enabled,verificationKey:typeof verificationKey==='string'?verificationKey.replace(/\\n/g,'\n'):verificationKey,
    token,registeredAt:Date.parse(registeredAt),existingYhuReferrer:false,
  });
  if(!attribution||!uid)return false;
  try{
    const {data,error}=await client.rpc('yhu_legion_stage_signup',{
      p_uid:uid,p_visit:attribution.visit,p_influencer:attribution.influencer,p_registered:registeredAt,
    }).abortSignal(AbortSignal.timeout(1200));
    if(error){onFailure();return false;}
    return data===true;
  }catch{onFailure();return false;}
}
module.exports={stageYhuLegionSignup};
