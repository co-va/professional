import assert from 'node:assert/strict';
import { planFinanceRepricing, planStoredFinanceSettlement } from '../../backend/finance/canonical-settlement-plan.mjs';

const prior={pricePercent:0,planTotal:140,items:[
  {ref:'i0',kind:'procedure',matchId:'m0',price:100,correctionMode:'money',correctionMoney:10},
  {ref:'i1',kind:'product',matchId:'m1',price:60,correctionMode:'percent',correctionPercent:10},
]};
const items=[
  {ref:'i0',kind:'product',matchId:'m1',cost:50},
  {ref:'i1',kind:'procedure',matchId:'m0',cost:120},
  {ref:'i2',kind:'procedure',matchId:'m2',cost:45},
];
const out=planFinanceRepricing({mode:'reprice',items,previous:prior,pricePercent:0});
assert.deepEqual(out.items.map(row=>[row.ref,row.correctionMode,row.planAmount]),[['i0','percent',45],['i1','money',110],['i2','none',45]]);
assert.equal(out.planTotal,200);
const active=planFinanceRepricing({mode:'reprice',items,previous:prior,pricePercent:20});
assert.deepEqual(active.items.map(row=>[row.correctionMode,row.planAmount]),[['none',40],['none',96],['none',36]]);
assert.deepEqual(planFinanceRepricing({mode:'calculate',items:[],pricePercent:0}).items,[]);
console.log('PASS: Professional repricing keeps historical corrections by source and mixes services with products safely');

const stored=planStoredFinanceSettlement({items:[
  {ref:'i0',price:100,correctedPrice:89.96,correctionMode:'percent',correctionPercent:10,correctionMoney:10.04,pricePercent:20,planAmount:71.95},
  {ref:'i1',cost:50,correctionMode:'money',correctionMoney:1,pricePercent:10,pricePercentMoney:5},
]});
assert.equal(stored.items[0].correctedPrice,89.96,'Do not reprice a paid legacy receipt');
assert.equal(stored.items[0].planAmount,71.95);
assert.equal(stored.items[0].pricePercentMoney,18.01);
assert.equal(stored.items[1].planAmount,44);
assert.equal(stored.planTotal,115.95);
assert.equal(stored.pricePercent,null,'Mixed saved rates stay mixed');
assert.equal(planStoredFinanceSettlement({items:[]}).planTotal,0);
