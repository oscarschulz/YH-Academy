import {createClient} from 'npm:@supabase/supabase-js@2.57.4';
import {createYhuSender,importYhuDeliveryKey} from '../_shared/yhu-referral-signups/transport.mjs';
import {runYhuSignupSync} from '../_shared/yhu-referral-signups/sync.mjs';
const env=(name:string)=>Deno.env.get(name)??'';
const hex=/^[a-f0-9]{64}$/;
const supplied=(v:string)=>/^Bearer ([a-f0-9]{64})$/.exec(v)?.[1]??'';
const headers={'Cache-Control':'no-store'};
function equal(a:string,b:string){if(a.length!==b.length)return false;let n=0;for(let i=0;i<a.length;i++)n|=a.charCodeAt(i)^b.charCodeAt(i);return n===0;}
Deno.serve(async request=>{
  const project=env('SUPABASE_URL'), role=env('SUPABASE_SERVICE_ROLE_KEY');
  const realm=env('YHU_RR_REALM'),expected=env('YHU_RR_SCHEDULER_TOKEN'),delivery=env('YHU_RR_DELIVERY_KEY'),subject=env('YHU_RR_SUBJECT_KEY');
  if(env('YHU_RR_WORKER_ENABLED')!=='true'||!project||!role||project!==env('YHU_RR_EXPECTED_PROJECT')||
    ![expected,delivery,subject].every(x=>hex.test(x))||new Set([expected,delivery,subject]).size!==3)
    return new Response(null,{status:503,headers});
  if(request.method!=='POST')return new Response(null,{status:405,headers});
  if(!equal(expected,supplied(request.headers.get('Authorization')??'')))return new Response(null,{status:401,headers});
  try{
    const db=createClient(project,role,{auth:{persistSession:false,autoRefreshToken:false}});
    const send=createYhuSender({key:await importYhuDeliveryKey(delivery),realm,project:env('YHU_RR_LEGION_PROJECT')});
    return Response.json(await runYhuSignupSync({db,subjectKey:await importYhuDeliveryKey(subject),realm,send}),{headers});
  }catch{return new Response(null,{status:503,headers});}
});
