import assert from 'node:assert/strict';
import {supportsDraftList,orderListRows,orderListChanges} from '../../core/inventory/order-list-formation.js';
const root={orderId:'stable-order',status:'formed',draftListSupported:true,updatedAt:'revision',lines:[
  {lineId:'same-01',itemId:'colour',packages:1,packPrice:0,availability:'active'},
  {lineId:'same-02',itemId:'gloves',packages:10,packPrice:350,availability:'deferred'},
  {lineId:'same-03',itemId:'shampoo',packages:2,packPrice:0,availability:'active'},
]};
assert.ok(supportsDraftList(root));
assert.deepEqual(orderListRows(root,root.lines).map(row=>row.index),[0,2]);
assert.deepEqual(orderListRows(root,root.lines,'deferred').map(row=>row.index),[1]);
const request=orderListChanges(root,[0,2],'active');
assert.deepEqual(request,{expectedUpdatedAt:'revision',changes:[{lineId:'same-01',availability:'deferred'},{lineId:'same-03',availability:'deferred'}]});
const changed={...root,updatedAt:'next',lines:root.lines.map(row=>request.changes.some(x=>x.lineId===row.lineId)?{...row,availability:'deferred'}:row)};
assert.equal(changed.orderId,root.orderId);
assert.deepEqual(orderListRows(changed,changed.lines,'active'),[]);
assert.equal(orderListChanges(changed,[0],'deferred').changes[0].availability,'active');
assert.throws(()=>orderListChanges(root,[1],'active'),/изменился/);
assert.throws(()=>orderListChanges(root,[0,0],'active'),/изменился/);
assert.throws(()=>orderListChanges({...root,status:'paid'},[0],'active'),/изменился/);
console.log('PASS: one order ID, same position IDs in both views, quantity and price not involved');

const {readFileSync}=await import('node:fs');
const orders=readFileSync(new URL('../../core/inventory/orders.js',import.meta.url),'utf8');
const service=readFileSync(new URL('../../core/inventory/service.js',import.meta.url),'utf8');
assert.doesNotMatch(orders+service,/openLegacyTransfer|transferMissingOrderLines|order-selection-undo|\/undo-defer|\/defer`/);
assert.match(orders,/patchInventoryOrderLineAvailability\(orderId,orderListChanges/);
const {planOrderDisposition}=await import('../../backend/inventory/order-disposition.mjs');
assert.throws(()=>planOrderDisposition({stage:'before-payment'}),/Неизвестный этап/);
assert.throws(()=>planOrderDisposition({stage:'undo',order:{status:'formed'}}),/Неизвестный этап/);
