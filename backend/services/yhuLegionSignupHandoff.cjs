const {createPublicKey,verify}=require('node:crypto');
const shape=/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;
const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const ttl=86400;

function verifyYhuLegionSignup({enabled,token,verificationKey,registeredAt=Date.now(),existingYhuReferrer}={}){
  // Undefined/unknown native attribution fails closed. Pass true only from confirmed YHU attribution.
  if(enabled!==true||existingYhuReferrer!==false||typeof token!=='string'||token.length>800||!shape.test(token))return null;
  try{
    const registered=Math.floor(registeredAt/1000);
    if(!Number.isSafeInteger(registered)||registered<=0||!verificationKey)return null;
    const key=typeof verificationKey==='string'?createPublicKey(verificationKey):verificationKey;
    if(key.type!=='public'||key.asymmetricKeyType!=='ed25519')return null;
    const [body,sig]=token.split('.');
    const bodyBytes=Buffer.from(body,'base64url'), signature=Buffer.from(sig,'base64url');
    if(bodyBytes.toString('base64url')!==body||signature.length!==64||signature.toString('base64url')!==sig||
      !verify(null,Buffer.from(body,'ascii'),key,signature))return null;
    const payload=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bodyBytes));
    if(!payload||Object.keys(payload).sort().join(',')!=='entity,exp,iat,influencer,v,visit'||payload.v!==1||payload.entity!=='yhu'||
      typeof payload.influencer!=='string'||!uuid.test(payload.influencer)||typeof payload.visit!=='string'||!uuid.test(payload.visit)||
      !Number.isSafeInteger(payload.iat)||!Number.isSafeInteger(payload.exp)||payload.exp-payload.iat!==ttl||
      registered<payload.iat||registered>=payload.exp)return null;
    return {influencer:payload.influencer,visit:payload.visit};
  }catch{return null;}
}

module.exports={verifyYhuLegionSignup};
