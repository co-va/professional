import assert from 'node:assert/strict';
import {supportsDraftList,orderListRows,orderListChanges,orderListStages,orderListEntries,matchesOrderListStatus,orderListDocument} from '../../core/inventory/order-list-formation.js';
const root={orderId:'stable-order',status:'formed',draftListSupported:true,updatedAt:'revision',lines:[
  {lineId:'same-01',itemId:'colour',packages:1,packPrice:0,availability:'active'},
  {lineId:'same-02',itemId:'gloves',packages:10,packPrice:350,availability:'deferred'},
  {lineId:'same-03',itemId:'shampoo',packages:2,packPrice:0,availability:'active'},
]};
assert.ok(supportsDraftList(root));
assert.deepEqual(orderListRows(root,root.lines).map(row=>row.index),[0,2]);
assert.deepEqual(orderListRows(root,root.lines,1).map(row=>row.index),[1]);
const request=orderListChanges(root,[0,2],0);
assert.deepEqual(request,{expectedUpdatedAt:'revision',changes:[{lineId:'same-01',availability:'deferred'},{lineId:'same-03',availability:'deferred'}]});
const changed={...root,updatedAt:'next',lines:root.lines.map(row=>request.changes.some(x=>x.lineId===row.lineId)?{...row,availability:'deferred'}:row)};
assert.equal(changed.orderId,root.orderId);
assert.deepEqual(orderListRows(changed,changed.lines,0),[]);
assert.equal(orderListChanges(changed,[0],1,-1).changes[0].availability,'active');
assert.throws(()=>orderListChanges(root,[1],0),/изменился/);
assert.throws(()=>orderListChanges(root,[0,0],0),/изменился/);
assert.throws(()=>orderListChanges({...root,status:'paid'},[0],0),/изменился/);
let order=structuredClone(changed);
for (const [from,step,to] of [[1,1,2],[2,1,3],[3,1,4],[4,-1,3],[3,-1,2],[2,-1,1],[1,-1,0]]) {
  const request=orderListChanges(order,[0],from,step);
  order.lines[0].availability=request.changes[0].availability;
  assert.equal(order.orderId,root.orderId);
  assert.equal(orderListRows(order,order.lines,to).some(x=>x.line===order.lines[0]),true);
  assert.equal(orderListRows(order,order.lines,from).some(x=>x.line===order.lines[0]),false);
  assert.ok(orderListStages(order.lines).includes(to));
  assert.deepEqual(order.lines[0],{...root.lines[0],availability:request.changes[0].availability});
}
console.log('PASS: same order and position IDs through four supplements and back');

const {readFileSync}=await import('node:fs');
const orders=readFileSync(new URL('../../core/inventory/orders.js',import.meta.url),'utf8');
const service=readFileSync(new URL('../../core/inventory/service.js',import.meta.url),'utf8');
assert.doesNotMatch(orders+service,/openLegacyTransfer|transferMissingOrderLines|order-selection-undo|\/undo-defer|\/defer`/);
assert.match(orders,/patchInventoryOrderLineAvailability\(orderId,orderListChanges/);
const {planOrderDisposition}=await import('../../backend/inventory/order-disposition.mjs');
assert.throws(()=>planOrderDisposition({stage:'before-payment'}),/Неизвестный этап/);
assert.throws(()=>planOrderDisposition({stage:'undo',order:{status:'formed'}}),/Неизвестный этап/);

const tiered={...root,lines:[...root.lines,{lineId:'same-04',itemId:'foil',packages:2,packPrice:100,availability:'deferred:2'}]};
assert.deepEqual(orderListEntries(tiered,'000001').map(row=>[row.number,row.stage,row.orderId,row.count,row.total]),[
  ['000001',0,root.orderId,2,0],
  ['000001-01',1,root.orderId,1,3500],
  ['000001-02',2,root.orderId,1,200],
]);
const paid={...root,orderId:'separate-paid-order',status:'paid',lines:root.lines.filter(x=>x.availability==='active'),total:50};
assert.deepEqual([...orderListEntries(tiered,'000001'),...orderListEntries(paid,'000002')]
  .filter(row=>matchesOrderListStatus(row,'unpaid')).map(row=>row.number),['000001','000001-01','000001-02']);
assert.deepEqual(orderListEntries(root,'000001').map(row=>row.stage),[0,1]);
assert.match(orders,/data-order-list-stage/);
assert.match(orders,/null,Number\(node.dataset.orderListStage\)/);
console.log('PASS: V2 direct rows with one order ID, independent totals, and unpaid filter');

const lifecycle={...tiered,stageLifecycleSupported:true,stageLifecycle:[
  {stage:0,status:'paid',supplierInvoiceNumber:'Тест 10B',financeOperationId:'expense-0'},
]};
assert.deepEqual(orderListEntries(lifecycle,'000001').map(row=>[row.number,row.status]),[
  ['000001','paid'],['000001-01','formed'],['000001-02','formed'],
]);
assert.equal(orderListDocument(lifecycle,0).status,'paid');
assert.equal(orderListDocument(lifecycle,0).financeOperationId,'expense-0');
assert.deepEqual(orderListDocument(lifecycle,1).lines.map(row=>row.lineId),['same-02']);
assert.equal(orderListDocument(lifecycle,1).status,'formed');
const received={...lifecycle,stageLifecycle:[{...lifecycle.stageLifecycle[0],
  status:'received',receiptTargetStage:1,receiptMovementId:'receipt-0'}]};
assert.deepEqual(orderListEntries(received,'000001').map(row=>[row.number,row.status]),[
  ['000001','received'],['000001-01-01','formed'],['000001-02','formed'],
]);
assert.deepEqual(orderListEntries({...received,stageLifecycle:[]},'000001').map(row=>row.number),['000001','000001-01','000001-02']);
assert.equal(orderListEntries(received,'000001').every(row=>row.orderId===root.orderId),true);
