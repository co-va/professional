import assert from 'node:assert/strict';
import { planCanonicalFinanceSettlement } from '../../backend/finance/canonical-settlement-plan.mjs';

const items=[
  {ref:'i0',kind:'procedure',price:104.95,correctionMode:'money',correctionMoney:4.95},
  {ref:'i1',kind:'product',price:49.99,correctionMode:'percent',correctionPercent:10},
];
const result=planCanonicalFinanceSettlement({items,pricePercent:0});
assert.deepEqual(result.items.map(x=>[x.ref,x.price,x.planAmount]),[['i0',104.95,100],['i1',49.99,44.99]]);
assert.deepEqual([result.serviceTotal,result.correctionTotal,result.planTotal],[154.94,9.95,144.99]);
const program=planCanonicalFinanceSettlement({items,pricePercent:20});
assert.deepEqual(program.items.map(x=>[x.correctionMode,x.pricePercent,x.planAmount]),[['none',20,83.96],['none',20,39.99]]);
assert.equal(program.planTotal,123.95);
const capped=planCanonicalFinanceSettlement({items:[{ref:'i0',kind:'product',price:10,correctionMode:'money',correctionMoney:12}],pricePercent:0});
assert.equal(capped.planTotal,0);
assert.throws(()=>planCanonicalFinanceSettlement({items:[]}),/отсутствует расчёт/);
console.log('PASS: one canonical pricing path for services and merchandise, discounts and kopeck rounding');
