import assert from 'node:assert/strict';
import {planOrderDisposition as plan} from '../../backend/inventory/order-disposition.mjs';

const item=(id,packages,packPrice)=>({id,itemId:id,name:id,unit:'шт.',packages,packPrice,packageSize:1});
const pair=(n,rootLines,childLines,details=[])=>{
  const order={orderId:n,supplier:'Поставщик',status:'formed',lines:rootLines};
  const followUp={orderId:n+'-01',parentOrderId:n,supplier:order.supplier,status:'formed',lines:childLines};
  return {stage:'adjust-follow-up',mode:'restore',order,followUp,details,entries:childLines.map(({id})=>({lineId:id}))};
};
const a=item('a',1,1320),b=item('b',1,1075),c=item('c',1,125),d=item('d',2,130);
const first=pair('000001',[a,d],[{...b,packPrice:0},{...c,packPrice:0}],
  [{itemId:'b',kind:'unavailable',undoSource:{...b,position:1}},{itemId:'c',kind:'unavailable',undoSource:{...c,position:2}}]);
const second=pair('000002',[a],[d]);
const back=plan(first);
assert.equal(back.restoreOriginal,true);
assert.deepEqual(back.remaining,[a,b,c,d]);
assert.deepEqual(back.followUpLines,[]);
assert.deepEqual(back.deferredDetails,[]);
assert.equal(first.order.orderId,'000001');
assert.deepEqual(first.order.lines,[a,d],'The plan must not mutate source snapshots');
assert.deepEqual(second.followUp.lines,[d]);
assert.deepEqual(plan(second).remaining,[a,d],'Use the stored line when older transfer notes have no price history');
assert.deepEqual(plan({...first,entries:[{lineId:'b'}]}).followUpLines,[{...c,packPrice:0}]);
const overlap=pair('000002',[d],[{...d,packages:4,packPrice:135}]);
assert.deepEqual(plan(overlap).remaining,[{...d,packages:6}],'Keep the original terms and retain every unit');
assert.throws(()=>plan({...first,order:{...first.order,status:'paid'}}),/оплачен/);
assert.throws(()=>plan({...first,details:[{kind:'shortage',itemId:'b'}]}),/приёмке/);
assert.throws(()=>plan({...first,followUp:{...first.followUp,parentOrderId:'000002'}}),/неоплаченный/);
assert.throws(()=>plan({...first,entries:[{lineId:'x'}]}),/изменились/);
assert.throws(()=>plan({stage:'before-payment',order:first.order}),/Неизвестный этап/);
console.log('PASS: existing unpaid pairs can be restored without reintroducing order splitting');
