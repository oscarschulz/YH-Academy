import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
const {PGlite}=await import(pathToFileURL(process.env.YHU_PGLITE_MODULE).href);
const db=new PGlite();
const a='bbbbbbbb-0000-4000-8000-000000000001',b='bbbbbbbb-0000-4000-8000-000000000002';
const v='cccccccc-0000-4000-8000-000000000001';
const q=async(s,x)=>(await db.query(s,x)).rows;
try {
 await db.exec('create role anon;create role authenticated;create role service_role;create schema legion_referral_report;create table public.legion_rr_influencers(code uuid primary key);create table legion_referral_report.signup(entity text);insert into legion_referral_report.signup values (\'ae\');');
 await db.exec(await readFile(process.env.YHU_LEGION_LEDGER_SQL,'utf8'));
 await q('insert into public.legion_rr_influencers values ($1)',[a]);
 const attempt=async(sub,visit,influencer)=>(await q('select public.legion_rr_record_yhu_signup($1,$2,$3) as outcome',[sub,visit,influencer]))[0].outcome;
 assert.equal(await attempt('a'.repeat(43),v,b),'unknown_influencer');
 assert.equal(await attempt('a'.repeat(43),v,a),'inserted');
 assert.equal(await attempt('a'.repeat(43),v,a),'duplicate');
 assert.equal(await attempt('b'.repeat(43),v,a),'conflict');
 assert.deepEqual((await q('select public.legion_rr_yhu_signup_totals($1) as totals',[[a]]))[0].totals,{total:1,byInfluencer:{[a]:1}});
 assert.equal(Number((await q('select count(*) as n from legion_referral_report.signup'))[0].n),1);
 await db.exec('set role authenticated');
 await assert.rejects(attempt('a'.repeat(43),v,a),/permission denied/i);
 await assert.rejects(q('select public.legion_rr_yhu_signup_totals($1)',[[a]]),/permission denied/i);
 console.log('PASS: YHU ledger and totals, exact repeat is idempotent, wrong influencer/reused visit blocked, AE untouched, operator-level database role denied.');
}finally{await db.close();}
