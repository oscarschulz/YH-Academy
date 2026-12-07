import {yhuSubject} from './transport.mjs';
export async function runYhuSignupSync({db,subjectKey,realm,send}){
  const claim=await db.rpc('yhu_legion_claim_signup',{p_limit:5});
  if(claim.error||!Array.isArray(claim.data)||claim.data.length>5)throw Error('YHU queue unavailable');
  let delivered=0,retried=0;
  await Promise.all(claim.data.map(async row=>{
    let result='retry';
    try{
      const subject=await yhuSubject(subjectKey,realm,row.user_uid);
      const event={v:1,entity:'yhu',subject,visit:row.visit,influencer:row.influencer};
      const ack=await send(event);
      if(ack?.v===1&&ack.entity===event.entity&&ack.subject===subject&&ack.visit===event.visit&&
         ack.influencer===event.influencer&&['inserted','duplicate'].includes(ack.outcome))result='sent';
    }catch{/* Do not log raw identity or payload. Retry via lease. */}
    const finish=await db.rpc('yhu_legion_finish_signup',{p_uid:row.user_uid,p_lease:row.lease,p_result:result});
    if(finish.error||finish.data!==true)throw Error('YHU queue checkpoint unavailable');
    if(result==='sent')delivered++;else retried++;
  }));
  return {claimed:claim.data.length,delivered,retried};
}
