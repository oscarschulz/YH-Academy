// Versioned YHU-only server protocol. Keep the packaged copies byte-identical.
const encoder=new TextEncoder();
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const sha256=/^[a-f0-9]{64}$/;
const signature=/^[a-f0-9]{64}$/;
const realmValid=x=>typeof x==='string'&&/^[a-z0-9-]{4,100}$/.test(x);
const assertRealm=x=>{if(!realmValid(x))throw Error('Invalid YHU delivery realm');return x};
const bytes=hex=>Uint8Array.from(hex.match(/../g),x=>parseInt(x,16));
const hex=buf=>Array.from(new Uint8Array(buf),v=>v.toString(16).padStart(2,'0')).join('');
const b64=buf=>btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
const canonical=(realm,ts,raw)=>encoder.encode('legion-rr-yhu-v1\n'+realm+'\n'+ts+'\n'+raw);
const valid=event=>event&&typeof event==='object'&&Object.keys(event).sort().join(',')==='entity,influencer,subject,v,visit'&&
  event.entity==='yhu'&&event.v===1&&typeof event.subject==='string'&&/^[A-Za-z0-9_-]{43}$/.test(event.subject)&&
  typeof event.influencer==='string'&&uuid.test(event.influencer)&&typeof event.visit==='string'&&uuid.test(event.visit);
export async function importYhuDeliveryKey(raw){
  if(typeof raw!=='string'||!sha256.test(raw))throw Error('Invalid YHU delivery key');
  return crypto.subtle.importKey('raw',bytes(raw),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
}
export async function yhuSubject(key,realm,uid){
  if(typeof uid!=='string'||uid.length<1||uid.length>160)throw Error('Invalid YHU subject');
  return b64(await crypto.subtle.sign('HMAC',key,encoder.encode('yhu-subject-v1\n'+assertRealm(realm)+'\n'+uid)));
}
export function createYhuSender({key,realm,project,fetcher=fetch,clock=Date.now}){
  assertRealm(realm);
  if(typeof project!=='string'||!/^https:\/\/[a-z0-9]{20}\.supabase\.co$/.test(project))throw Error('Invalid Legion project');
  const url=project+'/functions/v1/legion-rr-yhu-signup';
  return async event=>{
    if(!valid(event))throw Error('Invalid YHU event');
    const ts=String(Math.floor(clock()/1000)),raw=JSON.stringify(event);
    const sig=hex(await crypto.subtle.sign('HMAC',key,canonical(realm,ts,raw)));
    const r=await fetcher(url,{method:'POST',redirect:'error',signal:AbortSignal.timeout(4000),
      headers:{'Content-Type':'application/json','X-RR-Timestamp':ts,'X-RR-Signature':sig},body:raw});
    if(!r.ok)throw Error('Legion YHU receiver not available');
    return r.json();
  };
}
async function readBody(q){
  const reader=q.body?.getReader();
  if(!reader)throw Error('Missing body');
  const decoder=new TextDecoder('utf-8',{fatal:true});
  let count=0,out='';
  try{
    for(;;){
      const {value,done}=await reader.read();
      if(done)break;
      count+=value.length;
      if(count>512){await reader.cancel();throw Error('Request too large');}
      out+=decoder.decode(value,{stream:true});
    }
    return out+decoder.decode();
  } finally{reader.releaseLock();}
}
export function createYhuReceiver({key,realm,record,clock=Date.now}){
  assertRealm(realm);
  const reply=(status,value={})=>Response.json(value,{status,headers:{'Cache-Control':'no-store'}});
  return async request=>{
    if(request.method!=='POST')return reply(405);
    if(request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase()!=='application/json')return reply(415);
    const ts=request.headers.get('X-RR-Timestamp')??'',sig=request.headers.get('X-RR-Signature')??'';
    if(!/^\d{10}$/.test(ts)||Math.abs(Math.floor(clock()/1000)-Number(ts))>60||!signature.test(sig))return reply(401);
    let event;
    try{
      const raw=await readBody(request);
      if(!await crypto.subtle.verify('HMAC',key,bytes(sig),canonical(realm,ts,raw)))return reply(401);
      event=JSON.parse(raw);
      if(!valid(event))return reply(422);
    }catch{return reply(400);}
    try{
      const outcome=await record(event);
      if(!['inserted','duplicate'].includes(outcome))return reply(409);
      return reply(200,{...event,outcome});
    }catch{return reply(503);}
  };
}
