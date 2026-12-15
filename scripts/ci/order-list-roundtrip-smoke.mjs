import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {createHash} from 'node:crypto';
import {createPurchaseOrderPlanHandler} from '../../backend/inventory/purchase-order-plan-route.mjs';

const route=createPurchaseOrderPlanHandler();
const server=createServer((req,res)=>{void route(req,res);});
server.listen(0,'127.0.0.1');
await once(server,'listening');
try {
  const item={itemId:'same-item',offerId:'offer',sku:'SKU',name:'Fixture',unit:'шт.',packageSize:1,packPrice:0};
  const source={orderId:'base-uuid',status:'formed',supplier:'Supplier',lines:[]};
  const child={orderId:'child-uuid',parentOrderId:source.orderId,status:'formed',supplier:source.supplier,lines:[
    {...item,id:'chosen-line',packages:10},{...item,itemId:'other-item',sku:'KEEP',id:'keep-line',packages:1},
  ]};
  const intent='purchase-order-deferral';
  const base={stage:'adjust-follow-up',order:source,followUp:child,mode:'restore',entries:[{lineId:'chosen-line'}],
    details:[{itemId:item.itemId,kind:'unavailable',packages:1,amount:0}]};
  const request=async facts=>{
    const revision=createHash('sha256').update(JSON.stringify([intent,facts])).digest('hex');
    const response=await fetch('http://127.0.0.1:'+server.address().port+'/inventory/purchase-order-plan',{
      method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({intent,revision,facts}),
    });
    const data=await response.json();
    if(response.ok)assert.equal(data.revision,revision);
    return {status:response.status,...data};
  };
  const restored=await request(base);
  assert.equal(restored.status,200,JSON.stringify(restored));
  assert.equal(restored.plan.restoreOriginal,true);
  assert.deepEqual(restored.plan.remaining.map(x=>[x.itemId,x.packages,x.packPrice]),[[item.itemId,10,0]]);
  assert.deepEqual(restored.plan.followUpLines.map(x=>x.id),['keep-line']);
  assert.deepEqual(restored.plan.deferredDetails,[]);
  const wrongParent=await request({...base,followUp:{...child,parentOrderId:'unrelated-order'}});
  assert.equal(wrongParent.status,400);
  const paid=await request({...base,order:{...source,status:'paid'}});
  assert.equal(paid.status,400);
  console.log('PASS: HTTP order planner moves the current rows between linked unpaid lists, without stock, price or a second API');
} finally { await new Promise(resolve=>server.close(resolve)); }
