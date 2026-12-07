import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
const {PGlite}=await import(pathToFileURL(process.argv[2]).href);
const db=new PGlite();
try{
  await db.exec(`create role anon; create role authenticated; create role service_role;
    create table public.yhu_users(user_id text primary key,created_at_source timestamptz,is_deleted boolean,account_status text,public_meta jsonb,raw_data jsonb,data jsonb);
    create schema vault;create schema net;
    create table vault.decrypted_secrets(name text,decrypted_secret text);
    create table net.calls(id bigint generated always as identity,url text,headers jsonb);
    create function net.http_post(url text, body jsonb, headers jsonb, timeout_milliseconds int) returns bigint language sql as
    $$insert into net.calls(url,headers) values($1,$3) returning id$$;`);
  for(const name of ['20261207021000_yhu_legion_signup_outbox.sql','20261207023500_yhu_legion_scheduler.sql'])
    await db.exec(await readFile(new URL('../supabase/migrations/'+name,import.meta.url),'utf8'));
  const tick=async()=>(await db.query('select yhu_legion_signup.queue_delivery() as id')).rows[0].id;
  assert.equal(await tick(),null);
  await db.exec("update yhu_legion_signup.policy set delivery_enabled=true,activated_at=now(); insert into yhu_legion_signup.scheduler_binding(project_ref) values('aaaaaaaaaaaaaaaaaaaa');");
  assert.equal(await tick(),null);
  await db.exec("update yhu_legion_signup.scheduler_binding set enabled=true;");
  assert.equal(await tick(),null);
  await db.query("insert into vault.decrypted_secrets values('yhu_legion_scheduler_token',$1)",['1'.repeat(64)]);
  assert.equal(Number(await tick()),1);
  assert.equal(await tick(),null);
  const [{url,authorized}]=(await db.query("select url,headers->>'Authorization'=$1 as authorized from net.calls",['Bearer '+'1'.repeat(64)])).rows;
  assert.equal(url,'https://aaaaaaaaaaaaaaaaaaaa.supabase.co/functions/v1/yhu-rr-signup-worker');
  assert.equal(authorized,true);
  await db.exec('set role authenticated'); await assert.rejects(tick(),/permission denied/i);await db.exec('reset role');
  console.log('PASS: scheduler OFF by default, requires explicit enablement and token, dispatches once per window, and denies ordinary roles.');
}finally{await db.close();}
