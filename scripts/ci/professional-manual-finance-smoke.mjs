import assert from 'node:assert/strict';
import { planManualFinance } from '../../backend/finance/manual-finance-plan.mjs';

const lines=[{ref:'i0',quantity:2,unitPrice:'12,50'},{ref:'i1',quantity:1,unitPrice:5.01}];
const result=planManualFinance({lines,allocations:[{ref:'w0',amount:10},{ref:'w1',amount:20.01}]});
assert.equal(result.total,30.01);
assert.deepEqual(result.documents.map(x=>[x.ref,x.total,x.lines.map(row=>[row.ref,row.quantity,row.total,row.positionTotal,row.partial])]),[
  ['w0',10,[['i0',2,10,25,true]]],['w1',20.01,[['i0',2,15,25,true],['i1',1,5.01,5.01,false]]],
]);
assert.equal(planManualFinance({lines,defaultWallet:'w0'}).documents[0].total,30.01);
assert.throws(()=>planManualFinance({lines,allocations:[{ref:'w0',amount:10},{ref:'w0',amount:20.01}]}),/разные кошельки/);
assert.throws(()=>planManualFinance({lines,allocations:[{ref:'w0',amount:30}]}),/не совпадает/);
assert.throws(()=>planManualFinance({lines:[{ref:'i0',quantity:0,unitPrice:15}],defaultWallet:'w0'}),/положительную сумму/);
console.log('PASS: manual operation positions, multi-wallet allocation, exact kopecks, and duplicate protection');
