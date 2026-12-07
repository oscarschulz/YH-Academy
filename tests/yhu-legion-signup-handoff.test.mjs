import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createPublicKey } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import verifier from '../backend/services/yhuLegionSignupHandoff.cjs';
import {captureYhuLegionSignup,yhuLegionSignupPayload,clearYhuLegionSignup} from '../frontend/src/features/landing/legionYhuSignupHandoff.mjs';

const source=process.env.YHU_LEGION_SIGNER_FILE;
assert(source,'YHU_LEGION_SIGNER_FILE is required');
const {signYhuSignupRedirect}=await import(pathToFileURL(source).href);
const {verifyYhuLegionSignup}=verifier;
const pair=await crypto.subtle.generateKey('Ed25519',true,['sign','verify']);
const verificationKey=createPublicKey({key:Buffer.from(await crypto.subtle.exportKey('spki',pair.publicKey)),format:'der',type:'spki'});
const now=Date.now(), code='bbbbbbbb-0000-4000-8000-000000000001';
const target='https://www.younghustlersuniverse.com/';
const opts={site:'yhu',target,code,enabled:true,privateKey:pair.privateKey,now};
const signed=new URL(await signYhuSignupRedirect(opts));
const token=signed.hash.split('=')[1];
const request={enabled:true,token,verificationKey,registeredAt:now,existingYhuReferrer:false};

test('signer only serves the exact YHU home, with flag on',async()=>{
  assert.match(signed.hash,/^#rr_yhu_signup=/);
  assert.equal(await signYhuSignupRedirect({...opts,enabled:false}),target);
  assert.equal(await signYhuSignupRedirect({...opts,site:'ae'}),target);
  assert.equal(await signYhuSignupRedirect({...opts,target:target+'?ref=NATIVE'}),target+'?ref=NATIVE');
});
test('valid handoff verifies, but native attribution and invalid/expired signatures never do',()=>{
  assert.equal(verifyYhuLegionSignup(request)?.influencer,code);
  assert.equal(verifyYhuLegionSignup({...request,enabled:false}),null);
  assert.equal(verifyYhuLegionSignup({...request,existingYhuReferrer:true}),null);
  assert.equal(verifyYhuLegionSignup({...request,existingYhuReferrer:undefined}),null);
  assert.equal(verifyYhuLegionSignup({...request,registeredAt:now+86400000}),null);
  const [payload,sig]=token.split('.');
  assert.equal(verifyYhuLegionSignup({...request,token:payload+'.'+(sig[0]==='a'?'b':'a')+sig.slice(1)}),null);
});
function mock(){const db=new Map(),replacements=[];return {location:{pathname:'/',search:'?ref=NATIVE',hash:signed.hash},history:{replaceState(...args){replacements.push(args[2]);}},replacements,sessionStorage:{setItem:(k,v)=>db.set(k,v),getItem:k=>db.get(k),removeItem:k=>db.delete(k)}};}
test('browser strips the signed fragment, leaves native ref, and expires or clears its separate value',()=>{
  const b=mock(); captureYhuLegionSignup(b,false,now);assert.deepEqual(yhuLegionSignupPayload(b,true,now),{});
  captureYhuLegionSignup(b,true,now);
  assert.equal(b.replacements.at(-1),'/?ref=NATIVE');
  assert.deepEqual(yhuLegionSignupPayload(b,true,now),{legionYhuSignupHandoff:token});
  b.location.hash='#rr_yhu_signup=second.token';
  captureYhuLegionSignup(b,true,now+1);
  assert.deepEqual(yhuLegionSignupPayload(b,true,now+1),{legionYhuSignupHandoff:token});
  assert.deepEqual(yhuLegionSignupPayload(b,true,now+86400000),{});
  b.location.hash=signed.hash;
  captureYhuLegionSignup(b,true,now);clearYhuLegionSignup(b);
  assert.deepEqual(yhuLegionSignupPayload(b,true,now),{});
});
