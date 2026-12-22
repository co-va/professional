import assert from 'node:assert/strict';
import fs from 'node:fs';

const strip = source => source.replace(/^import\s+[\s\S]*?\s+from\s+['"][^'"]+['"];\s*/gm,'').replace(/^export\s+/gm,'');
const read = path => strip(fs.readFileSync(new URL('../../'+path,import.meta.url),'utf8'));
const calc = ['core/finance/rules.js','core/loyalty/price-condition.js','core/finance/settlement.js'].map(read).join('\n');

for(const [kind,want] of [['personal',6300],['program',5600],['none',7000]]) {
  let dialog,total;
  const person={key:'fixture',discountPercent:kind==='personal'?10:0};
  const procedure={id:'haircut',name:'Haircut',cost:7000,duration:60};
  const created={id:'record-fixture',person,date:'2026-12-22',procedures:[procedure]};
  const state={date:created.date,from:'12:00',workplaceId:'fixture',procedures:[{...procedure,raw:{}}]};
  const getPersonPriceCondition = (p,at) => business.resolvePersonPriceCondition(p,kind==='program'
    ? [{type:'program',name:'Program',programType:'deposit',percent:20}] : []);
  const business = Function('getAllPeople','getPersonPriceCondition','getStoredSettlement',
    'getActiveDDSMovementsForSource','supersededPersonalPricePercent',
    calc+';return {calculateSettlement,recordSettlementPricePercent,resolveRecordSettlement,resolvePersonPriceCondition}')
    (()=>[person],getPersonPriceCondition,()=>null,()=>[],()=>0);
  const open = Function('openRecords','listPersonDeposits','openNotice','openRecordConfirmationNotice','getProfile',
    'loadRecordCreationOperationalState','procedurePricingForWorkplace','calculateSettlement','recordSettlementPricePercent','resolveRecordSettlement',
    read('core/people/record-creation.js')+';return openPersonRecordCreation')
    (a=>{dialog=a},async()=>{},()=>{},a=>{total=a.total},()=>({}),async()=>{},()=>({value:procedure.cost,variable:false,free:false}),
    business.calculateSettlement,business.recordSettlementPricePercent,business.resolveRecordSettlement);
  await open({person});
  dialog.onCreated(created,state);
  assert.equal(total,want,kind);
  assert.equal(total,business.resolveRecordSettlement(created).planTotal);
}
console.log('PASS: confirmed person booking uses canonical manual discount, deposit discount and undiscounted settlement');
