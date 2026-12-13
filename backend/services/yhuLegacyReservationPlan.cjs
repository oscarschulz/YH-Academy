'use strict';
// Local prototype: build legacy reservations from the authoritative users snapshot only.
// Does not export emails, usernames, hashes of passwords, or OTPs. Not production wiring.
const {createHmac}=require('node:crypto');
const normalize=(kind,value)=>{
 const s=typeof value==='string'?value.trim().toLowerCase():'';
 return kind==='username'?s.replace(/[^a-z0-9]+/g,''):s;
};
function identityTag(kind,value,key){
 if(!['email','username'].includes(kind)||!Buffer.isBuffer(key)||key.length<32)throw Error('Use a dedicated reservation key');
 const clean=normalize(kind,value);
 return clean?createHmac('sha256',key).update(kind+'\0'+clean).digest('hex'):null;
}
function planLegacyReservations(entries,key){
 if(!Array.isArray(entries)||entries.length===0||entries.length>1000)throw Error('Verify the authoritative snapshot size');
 const ids=new Set(),aliases=new Map();
 const totals={accounts:entries.length,missingEmail:0,missingUsername:0,sharedEmail:0,sharedUsername:0};
 for(const {uid,email,username} of entries){
  if(typeof uid!=='string'||!uid||ids.has(uid))throw Error('Invalid legacy UID snapshot');
  ids.add(uid);
  for(const [kind,value] of [['email',email],['username',username]]){
   const digest=identityTag(kind,value,key);
   if(!digest){totals[kind==='email'?'missingEmail':'missingUsername']++;continue;}
   const row=aliases.get(digest);
   if(row){row.shared=true;continue;}
   aliases.set(digest,{digest,kind,authority:'firebase',shared:false});
  }
 }
 for(const r of aliases.values())if(r.shared)totals[r.kind==='email'?'sharedEmail':'sharedUsername']++;
 return {totals,aliases:[...aliases.values()]};
}
module.exports={identityTag,planLegacyReservations};
