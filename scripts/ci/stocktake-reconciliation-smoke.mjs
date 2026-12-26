import assert from 'node:assert/strict';
import {planStocktakeReconciliation as reconcile} from '../../backend/inventory/stocktake-reconciliation-plan.mjs';
let id=0;
const line=(date,delta,actual=null,extra={})=>{
  const n=++id;
  return {id:String(n),inventoryItemId:'a',position:0,quantity:Math.abs(delta),direction:delta<0?'OUT':'IN',storageLocationId:'primary',
    actualQuantity:actual,expectedQuantity:actual==null?null:actual-delta,
    movement:{id:String(n),kind:actual===null?(delta<0?'CONSUMPTION':'RECEIPT'):'ADJUSTMENT',sourceType:actual===null?'':'inventory-count',occurredAt:date,createdAt:'2026-12-27T00:00:00Z'},...extra};
};
const item={id:'a'},run=rows=>reconcile({items:[item],rows});
const audit=line('2026-12-25T10:00:00Z',10,10,{actualContainerCount:10});
const later=line('2026-12-26T10:00:00Z',-1,null,{containerDelta:-1});
const earlier=line('2026-12-24T10:00:00Z',-1,null,{containerDelta:-1});
const receipt=line('2026-12-23T10:00:00Z',10,null,{containerDelta:10});
let result=run([audit,later]);assert.equal(result.summaries[0].balance,9);assert.equal(result.summaries[0].discrepancy,10);
result=run([audit,later,earlier]);assert.equal(result.summaries[0].balance,9);assert.equal(result.summaries[0].discrepancy,11);
result=run([audit,later,earlier,receipt]);assert.equal(result.summaries[0].balance,9);assert.equal(result.summaries[0].discrepancy,1);assert.equal(result.summaries[0].containerCount,9);assert.equal(result.summaries[0].containerDiscrepancy,1);
assert.equal(result.checkpoints[0].expectedQuantity,9);assert.equal(result.checkpoints[0].quantity,1);
const fullReceipt=line('2026-12-23T09:00:00Z',1,null,{containerDelta:1});
result=run([audit,later,earlier,receipt,fullReceipt]);assert.equal(result.summaries[0].balance,9);assert.equal(result.summaries[0].discrepancy,0);assert.equal(result.checkpoints[0].quantity,0);assert.equal(result.summaries[0].containerDiscrepancy,0);
const second=line('2026-12-26T12:00:00Z',-1,8,{actualContainerCount:8});
result=run([audit,later,earlier,receipt,second]);assert.equal(result.summaries[0].balance,8);assert.equal(result.summaries[0].discrepancy,0);assert.equal(result.summaries[0].surplus,1);assert.equal(result.summaries[0].shortage,1);
assert.equal(result.checkpoints[1].expectedQuantity,9);assert.equal(result.checkpoints[1].containerDelta,-1);
const future=line('2026-12-27T12:00:00Z',2);result=run([future,audit,later,earlier,receipt,second]);assert.equal(result.summaries[0].balance,10);assert.equal(result.summaries[0].discrepancy,0);
const unchanged=line('2026-12-24T12:00:00Z',0,9);result=run([receipt,earlier,unchanged,later]);assert.equal(result.summaries[0].balance,8);assert.equal(result.checkpoints[0].quantity,0);
console.log('PASS stocktake anchors: backdated расход and receipt change discrepancy, never current physical base; repeated observations retain each interval');
