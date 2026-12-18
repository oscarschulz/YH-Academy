import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { createNetworkProgress } from '../frontend/src/features/contacts/networkProgress.js'
import { normalizeContact, matchesSearch, NETWORK_INDUSTRIES } from '../frontend/src/features/contacts/contactsUtils.js'
import { academyWorkspacePath } from '../frontend/src/app/academyWorkspacePath.js'

test('empty address book shows the entire industry map without fake progress', () => {
  const result=createNetworkProgress({internalContacts:[],externalContacts:[]});
  assert.equal(result.covered,0); assert.equal(result.industries.length,NETWORK_INDUSTRIES.length);
  assert(result.industries.every(x => x.contacts === 0 && x.roles));
});
test('credit is based on active classified contacts and does not expose contact details', () => {
  const result=createNetworkProgress({internalContacts:[
    {id:'a',fullName:'Private Alice',industry:'Technology & Telecom',email:'alice@example.test'},
    {id:'b',fullName:'Pending label',industry:'Not a mapped industry'},
    {id:'c',companyName:'Prospect only',industry:'finance'},
    {id:'d',fullName:'Archived',industry:'finance',status:'archived'},
  ],externalContacts:[
    {id:'x',email:'ALICE@example.test',networkIndustry:'technology',contactDivision:'yhp'},
    {id:'y',phone:'0900-123-1234',networkIndustry:'finance',contactDivision:'yhf'},
  ]});
  assert.equal(result.covered,2); assert.equal(result.uncategorized,1);
  assert.equal(result.industries.find(x=>x.id==='technology').contacts,1);
  assert.equal(result.industries.find(x=>x.id==='finance').contacts,1);
  for(const sensitive of ['Private Alice','alice@example.test','1234','Pending label']) assert(!JSON.stringify(result).includes(sensitive));
});
test('a network fetch error never displays fabricated zero progress', () => {
  assert.throws(()=>createNetworkProgress({internalContacts:[]}), /not returned/);
});
test('mission contacts stay in YHA; existing untagged manual records stay unassigned', () => {
  assert.equal(normalizeContact({contactDivision:'yhf'},'internal').contactDivision,'yha');
  assert.equal(normalizeContact({contactDivision:'admin'},'external').contactDivision,'');
  assert.equal(normalizeContact({},'external').contactDivision,'');
  assert(matchesSearch(normalizeContact({contactDivision:'yhp',networkIndustry:'finance'},'external'),'Plazas'));
  assert.equal(academyWorkspacePath('academy-network'),'/academy/network');
});
test('server validates contact classification and preserves metadata when the old client omits it', () => {
  const ctrl=readFileSync(new URL('../academyControllers.js',import.meta.url),'utf8');
  const span=ctrl.slice(ctrl.indexOf('const contactNetworkIndustryIds'),ctrl.indexOf('function isDashboardInternalContactRecord'));
  const { payload, map }=runInNewContext(span+'\n;({ payload: normalizeDashboardContactPayload, map: mapDashboardContactRecord })',{
    require:()=>NETWORK_INDUSTRIES, sanitize:value=>String(value??'').trim(),
    normalizeDashboardContactText:(value,len)=>String(value??'').slice(0,len),
    normalizeDashboardContactEmail:value=>String(value??''), normalizeDashboardContactPhone:value=>String(value??''),
    academyLeadSupabaseRepo:{normalizeDate:value=>value},
  });
  const old={contactDivision:'yha',networkIndustry:'technology'};
  assert.equal(({...old,...payload({name:'Updated'})}).contactDivision,'yha');
  assert.equal(({...old,...payload({name:'Updated'})}).networkIndustry,'technology');
  assert.equal(payload({contactDivision:'fake',networkIndustry:'bad'}).contactDivision,'');
  const saved=map({data:payload({contactDivision:'YHF',networkIndustry:'technology'})},'external');
  assert.equal(saved.contactDivision,'yhf'); assert.equal(saved.networkIndustry,'technology');
  assert.equal(map({data:{contactDivision:'yhp'}},'internal').contactDivision,'yha');
  const list=ctrl.slice(ctrl.indexOf('exports.listMyContacts'),ctrl.indexOf('exports.createExternalContact'));
  assert.equal([...list.matchAll(/ownerUserId: uid/g)].length,2);
  assert.match(list,/private, no-store/);
});
