import assert from 'node:assert/strict';
import {planOrderDisposition as plan,planHistoricalReceiptReplacement as recover} from '../../backend/inventory/order-disposition.mjs';

const shade={id:'a',itemId:'8C',name:'8C',packages:2,packPrice:125.5,unit:'г'};
const other={id:'b',itemId:'6N',name:'6N',packages:1,packPrice:110,unit:'г'};
const order={orderId:'origin',status:'formed',supplier:'Ингеоком',lines:[shade,other]};
const followUp={parentOrderId:'origin',supplier:order.supplier,status:'formed',orderId:'one-linked-order',
  lines:[{...shade,packages:1,packPrice:0}]};
const paid={...order,status:'paid',financeOperationId:'payment',lines:[{...shade,packages:1},other]};
const missing=plan({stage:'receipt',order:paid,followUp,entries:[{lineId:'a',packages:1}]});
assert.deepEqual(missing.actual.map(row=>row.itemId),['6N']);
assert.equal(missing.claims[0].amount,125.5);
assert.equal(missing.followUp.orderId,'one-linked-order');
assert.equal(missing.followUp.lines[0].packages,2);
assert.equal(followUp.lines[0].packages,1);
const substitute=plan({stage:'receipt',order:paid,followUp,entries:[{lineId:'a',packages:1,replacementItemId:'8G'}],
  stockItems:[{itemId:'8G',name:'8G',unit:'г',packageQuantity:85}]});
assert.deepEqual(substitute.actual.map(row=>row.itemId),['8G','6N']);
assert.equal(substitute.actual[0].expectedLineId,'a');
assert.equal(substitute.differences[0].replacementItemId,'8G');
assert.deepEqual(substitute.claims,[],'Replacement and an undelivered paid unit cannot both create credit for the same payment');
assert.throws(()=>plan({stage:'receipt',order:paid,followUp,entries:[{lineId:'a',packages:2}]}));
assert.throws(()=>plan({stage:'receipt',order:paid,followUp:{...followUp,parentOrderId:'another-order'},entries:[{lineId:'a',packages:1}]}));
assert.throws(()=>plan({stage:'receipt',order:paid,followUp,entries:[{lineId:'a',packages:1,replacementItemId:'unknown'}]}));
console.log('PASS: receipt keeps an existing follow-up and paid shortages create claims');

const {planPurchaseOrderReceipt,planSupplierReturn}=await import('../../backend/inventory/purchase-order-plan.mjs');
const items=[...paid.lines.map(line=>({itemId:line.itemId,name:line.name,unit:'г',packageQuantity:85})),{itemId:'8G',name:'8G',unit:'г',packageQuantity:85}];
const command={receivedAt:'2026-12-10',storageLocationId:'primary'};
const accepted=planPurchaseOrderReceipt({order:paid,items,followUp,
  command:{...command,discrepancies:[{lineId:'a',packages:1,replacementItemId:'8G'}]}});
assert.deepEqual(accepted.lines.map(row=>[row.itemId,row.quantity]),[['8G',85],['6N',85]]);
const returned=planSupplierReturn({order:{status:'received',lines:accepted.actual},items,claims:[],balances:[{itemId:'8G',direction:'IN',quantity:85,containerDelta:1}],
  command:{returnId:'test-return',storageLocationId:'primary',lines:[{lineId:'replacement:a',itemId:'8G',packages:1,reason:'Не тот оттенок'}]},clock:'2026-12-10T12:00:00Z'});
assert.equal(returned.lines[0].itemId,'8G');
assert.equal(returned.claims[0].amount,125.5);
const none=planPurchaseOrderReceipt({order:paid,items,followUp,command:{...command,
  discrepancies:[{lineId:'a',packages:1},{lineId:'b',packages:1}]}});
assert.equal(none.lines.length,0);
assert.deepEqual(none.claims.map(row=>row.amount),[125.5,110]);
assert.equal(none.followUp.orderId,'one-linked-order');
console.log('PASS: receive the actual substitute, return it independently, and record a wholly missing delivery with no stock movement');

const transferredLine={...followUp.lines[0],id:'child-line'};
const reversibleChild={...followUp,lines:[transferredLine]};
const details=[{kind:'unavailable',itemId:'8C',packages:1,undoSource:{...shade,packages:1}}];
const removing=plan({stage:'undo',order:paid,followUp:reversibleChild,line:'child-line',details});
assert.equal(removing.restoreOriginal,false);
assert.deepEqual(removing.remaining,paid.lines);
assert.deepEqual(removing.followUpLines,[]);
assert.deepEqual(removing.deferredDetails,[]);
assert.throws(()=>plan({stage:'undo',order:paid,followUp:{...reversibleChild,status:'paid'},line:'child-line',details}),/неоплаченного/);

const restoredAfterPayment=plan({stage:'restore-after-payment',order:paid,paymentStash:{
  financeOperationId:paid.financeOperationId,rows:[removing.removedForPayment],
}});
assert.deepEqual(restoredAfterPayment.remaining.map(row=>[row.itemId,row.packages,row.packPrice]),[['8C',2,125.5],['6N',1,110]]);
console.log('PASS: undoing payment restores the suppressed item to the original order at its original price');

const oldReceipt={order:{...paid,status:'received',lines:[{...paid.lines[0],itemId:'8G',name:'8G',sku:'8G-old'},paid.lines[1]]},
  before:{supplier:paid.supplier,lines:paid.lines},reason:'Вместо 8C получен 8G',stockItems:items,receivedItemIds:['8G','6N']};
const correction=recover(oldReceipt);
assert.equal(correction.original.itemId,'8C');
assert.equal(correction.original.id,paid.lines[0].id);
assert.deepEqual(correction.actual.map(x=>x.itemId),['8G','6N']);
assert.equal(correction.actual[0].sku,'8G-old');
assert.deepEqual(correction.followUp.lines.map(x=>[x.itemId,x.packages]),[['8C',1]]);
assert.equal(correction.differences[0].kind,'shortage');
assert.throws(()=>recover({...oldReceipt,reason:'Изменение заказа'}),/История/);
assert.throws(()=>recover({...oldReceipt,receivedItemIds:['8C','6N']}),/История/);
assert.throws(()=>recover({...oldReceipt,before:{...oldReceipt.before,lines:[{...paid.lines[0],packPrice:126},paid.lines[1]]}}),/История/);
console.log('PASS: recover one historical substitution from prior invoice and existing receipt without another movement');
