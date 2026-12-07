import assert from 'node:assert/strict';
import { hydrateFinanceFromServer } from '../../core/finance/data.js';
import { getZReport } from '../../core/finance/read.js';
import { getWalletBalance } from '../../core/finance/cash/data.js';

const occurredAt='2026-03-10T12:00:00.000Z';
const operations=[
  {operationId:'sale',kind:'payment',data:{positionMovements:[
    {entryId:'e1',sourceKind:'wallet',sourceId:'cash',route:'SERVICE_REVENUE',amount:100},
    {entryId:'e1',sourceKind:'wallet',sourceId:'cash',route:'PRODUCT_REVENUE',amount:44.99},
  ]}},
  {operationId:'refund',kind:'refund',data:{positionMovements:[
    {entryId:'e2',sourceKind:'wallet',sourceId:'cash',route:'PRODUCT_REFUND',amount:44.99},
  ]}},
  {operationId:'transfer',kind:'transfer'},
  {operationId:'old',kind:'payment',status:'cancelled'},
  {operationId:'cancel',kind:'cancel'},
  {operationId:'incomplete',kind:'payment',data:{positionMovements:[
    {entryId:'e7',sourceKind:'wallet',sourceId:'cash',route:'PRODUCT_REVENUE',amount:0.01},
  ]}},
];
const e=(entryId,operationId,walletId,direction,economicType,amount)=>({entryId,operationId,walletId,direction,economicType,amount,occurredAt});
const ledger=[
  e('e1','sale','cash','IN','SERVICE_REVENUE',144.99),
  e('e2','refund','cash','OUT','SERVICE_REFUND',44.99),
  e('e3','transfer','cash','OUT','TRANSFER',34.56), e('e4','transfer','cashless','IN','TRANSFER',34.56),
  e('e5','old','cash','IN','SERVICE_REVENUE',25), e('e6','cancel','cash','OUT','REVERSAL',25),
  e('e7','incomplete','cash','IN','SERVICE_REVENUE',0.10),
];
hydrateFinanceFromServer({operations,ledger});
const r=getZReport({from:occurredAt,to:occurredAt});
assert.deepEqual([r.totals.serviceRevenue,r.totals.productRevenue,r.totals.refunds],[100.1,44.99,44.99]);
assert.deepEqual([r.totals.transferIn,r.totals.transferOut,r.totals.netCash],[34.56,34.56,100.10]);
assert.deepEqual([getWalletBalance('cash'),getWalletBalance('cashless')],[65.54,34.56]);
assert.equal(r.byEconomicType.find(row=>row.id==='PRODUCT_REFUND').outgoing,44.99);
assert.equal(r.entries.length,5,'Cancelled entries and their reversals do not inflate the Z report');
assert.equal(getZReport({from:'2026-03-11T00:00:00.000Z'}).entries.length,0);
console.log('PASS: Z report reconciles service, merchandise, returns and transfers with wallet balances');
