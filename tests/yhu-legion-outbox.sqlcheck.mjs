import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
const {PGlite}=await import(pathToFileURL(process.env.YHU_PGLITE_MODULE).href);
const db=new PGlite();
const uid='new-user',visit='cccccccc-0000-4000-8000-000000000001',
  second='cccccccc-0000-4000-8000-000000000002',code='bbbbbbbb-0000-4000-8000-000000000001';
const q=async(s,args)=>(await db.query(s,args)).rows;
const claim=()=>q('select * from public.yhu_legion_claim_signup(5)');
try {
 await db.exec('create role anon; create role authenticated; create role service_role; create table public.yhu_users(user_id text primary key, created_at_source timestamptz, is_deleted boolean, account_status text, public_meta jsonb, raw_data jsonb, data jsonb);');
 await db.exec(await readFile(new URL('../supabase/migrations/20261207021000_yhu_legion_signup_outbox.sql',import.meta.url),'utf8'));
 const current=new Date(Date.now()-1000).toISOString();
 const stage=async(u,v,created=current)=>(await q('select public.yhu_legion_stage_signup($1,$2,$3,$4) as queued',[u,v,code,created]))[0].queued;
 assert.equal(await stage(uid,visit),false);
 await db.exec("update yhu_legion_signup.policy set activated_at=now()-interval '1 minute',capture_enabled=true,delivery_enabled=true;");
 assert.equal(await stage('old-user',visit,'2020-01-01T00:00:00Z'),false);
 assert.equal(await stage(uid,visit),true);
 assert.equal(await stage(uid,second),false);
 assert.equal(await stage('duplicate-visit',visit),false);
 assert.equal(await stage('native-credit',second),true);
 await q("insert into public.yhu_users values ('new-user',$1,false,'pending_verification',$2,'{}','{}'),('native-credit',$1,false,'active',$3,$4,'{}')",[current,JSON.stringify({isVerified:false}),JSON.stringify({isVerified:true}),JSON.stringify({referredBy:{referrerUid:'native-owner'}})]);
 assert.deepEqual(await claim(),[]);
 await db.exec('set role authenticated');await assert.rejects(claim(),/permission denied/i);await db.exec('reset role');
 await q("update public.yhu_users set account_status='active',public_meta=$1 where user_id='new-user'",[JSON.stringify({isVerified:true})]);
 const [first,...rest]=await claim();assert.equal(first.user_uid,uid);assert.equal(first.visit,visit);assert.equal(rest.length,0);
 assert.deepEqual(await claim(),[]);
 const finish=async(l,v)=>(await q('select public.yhu_legion_finish_signup($1,$2,$3) as ok',[uid,l,v]))[0].ok;
 assert.equal(await finish(first.lease,'retry'),true);
 await db.exec("update yhu_legion_signup.outbox set next_at=now() where user_uid='new-user'");
 const [retry]=await claim();assert.equal(retry.visit,visit);assert.notEqual(retry.lease,first.lease);
 assert.equal(await finish(first.lease,'sent'),false);assert.equal(await finish(retry.lease,'sent'),true);
 assert.deepEqual(await claim(),[]);
 console.log('PASS: disabled default, no backfill, zero before verified identity, one after, native credit priority, retry lease and dedup, permission gate.');
}finally{await db.close();}
