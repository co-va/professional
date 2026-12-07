import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { startProfessionalBackend } from '../../backend/server.mjs';

const backend = await startProfessionalBackend({ port: 0 });
try {
  assert.equal(backend.address().address, '127.0.0.1');
  const origin = `http://127.0.0.1:${backend.address().port}`;
  const health = await fetch(origin + '/health');
  assert.equal(health.status, 200);
  assert.equal(health.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await health.json(), { service: 'professional', status: 'ok' });
  const head = await fetch(origin + '/health', { method: 'HEAD' });
  assert.equal(head.status, 200);
  assert.equal(await head.text(), '');
  const post = await fetch(origin + '/health', { method: 'POST' });
  assert.equal(post.status, 405);
  assert.equal(post.headers.get('allow'), 'GET, HEAD');
  for (const route of ['/inventory', '/api/inventory', '/health?anything=1']) {
    const response = await fetch(origin + route);
    assert.equal(response.status, 404);
    assert.deepEqual(await response.json(), { error: 'not_found' });
  }
  await assert.rejects(startProfessionalBackend({ port: backend.address().port }), { code: 'EADDRINUSE' });
  await assert.rejects(startProfessionalBackend({ port: -1 }), RangeError);
} finally {
  await new Promise(resolve => backend.close(resolve));
}

const child = spawn(process.execPath, ['backend/server.mjs'], {
  env: { ...process.env, PROFESSIONAL_BACKEND_PORT: '0' },
  stdio: ['ignore', 'pipe', 'pipe'],
});
const exited = once(child, 'exit');
const startup = new Promise((resolve, reject) => {
  let output = '';
  const timer = setTimeout(() => reject(new Error('Backend startup timeout')), 5000);
  child.once('error', err => { clearTimeout(timer); reject(err); });
  child.once('exit', code => { clearTimeout(timer); reject(new Error(`Backend exited: ${code}`)); });
  child.stdout.on('data', chunk => {
    output += chunk;
    const match = output.match(/listening on 127\.0\.0\.1:(\d+)/);
    if (match) { clearTimeout(timer); resolve(Number(match[1])); }
  });
});
try {
  const port = await startup;
  const response = await fetch(`http://127.0.0.1:${port}/health`);
  assert.equal(response.status, 200);
  await response.text();
  child.kill('SIGTERM');
  assert.deepEqual(await exited, [0, null]);
} finally {
  if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
}
console.log('PASS: independent Professional backend, loopback isolation, health, closed business routes, port collision, process startup/shutdown');


// Compare the extracted Professional plan to the three persisted transitions
// covered by the companion Core PostgreSQL lifecycle test. No production I/O.
{
  const {planRecordConsumption}=await import('../../backend/inventory/record-consumption.mjs');
  const facts={stockVersion:'fixture',record:{id:'visit',date:'2026-12-05',from:'12:00',consumablesNote:'Примечание',
    procedures:[{id:'dye'}]},timeZone:'Europe/Moscow',items:[{
    itemId:'colour',unit:'г',grossWeight:'100',tareWeight:'15',canConsume:true,
    unitCostPeriods:[{effectiveFrom:'2026-12-04',unitCost:'16'},{effectiveFrom:'2026-12-06',unitCost:'20'}],
  }],movements:[]};
  const recipe=quantity=>({templates:[{procedureId:'dye',groups:[{name:'Корни',items:[{itemId:'colour',unit:'г',quantity}]}]}]});
  const get=(f,quantity,phase='posted')=>planRecordConsumption(f,recipe(quantity),{phase});
  assert.equal(get(facts,10,'draft').recipe.posted,false);
  assert.deepEqual(get(facts,10,'draft').movements,[]);
  assert.equal(get(facts,10).recipe.note,'Примечание');
  const initial=get(facts,10).movements;
  assert.deepEqual(initial,[{procedureKey:'dye',occurredAt:'2026-12-05T09:00:00.000Z',
    kind:'CONSUMPTION',lines:[{itemId:'colour',quantity:10,direction:'OUT',unitCost:16}]}]);
  const posted={...facts,movements:initial.map(m=>({...m,lines:m.lines.map(l=>({...l,costKnown:true,item:{itemId:l.itemId}}))}))};
  assert.deepEqual(get(posted,10).movements,[]);
  assert.deepEqual(get(posted,14).movements[0].lines,[{itemId:'colour',quantity:4,direction:'OUT',unitCost:16}]);
  const reverse=get(posted,0,'reverse');
  assert.equal(reverse.recipe,null,'Reversal does not erase the saved recipe or its note');
  assert.deepEqual(reverse.movements[0].lines,[{itemId:'colour',quantity:10,direction:'IN',unitCost:16}]);
  const reversed={...posted,movements:[...posted.movements,...reverse.movements.map(m=>({...m,
    lines:m.lines.map(l=>({...l,costKnown:true,item:{itemId:l.itemId}}))}))]};
  assert.deepEqual(get(reversed,0,'reverse').movements,[]);
  const beforeAll={...facts,record:{...facts.record,date:'2026-12-03'}};
  assert.equal(get(beforeAll,10).movements[0].lines[0].unitCost,null,'No future rate for an earlier visit');
  const converted=recipe(1);
  converted.templates[0].groups[0].items[0].unit='шт.';
  assert.equal(planRecordConsumption(facts,converted,{phase:'posted'}).movements[0].lines[0].quantity,85);
}

// Exercise the real HTTP entry point, not just the pure movement planner.
{
  const open={record:{id:'stock-smoke',date:'2026-12-07',from:'12:00',procedures:[{id:'p'}]},
    events:[],payments:[],settlement:null,items:[{itemId:'dye',unit:'г',unitCostPeriods:[]}],movements:[],stockVersion:'v1'};
  let version=open, captured;
  const store={recordStockFacts:async ({itemIds})=>{assert.deepEqual(itemIds,['dye']);return version;},
    commitRecordStock:async ({plan})=>{captured=plan;return {recordId:plan.recordId,recipe:plan.recipe};}};
  const server=await startProfessionalBackend({port:0,journalCashStore:store});
  const url='http://127.0.0.1:'+server.address().port+'/records/stock-smoke/consumables';
  const save=(authorization='Bearer fixture')=>fetch(url,{method:'PUT',headers:{authorization,'content-type':'application/json'},
    body:JSON.stringify({templates:[{procedureId:'p',groups:[{items:[{itemId:'dye',unit:'г',quantity:1}]}]}]})});
  try{
    assert.equal((await save('')).status,401);
    assert.equal((await save()).status,200);
    assert.equal(captured.recipe.posted,false);
    assert.equal(captured.movements.length,0);
    version={...open,settlement:{planTotal:100},payments:[{kind:'payment',serviceAmount:100}]};
    assert.equal((await save()).status,200);
    assert.equal(captured.recipe.posted,true);
    assert.equal(captured.movements[0].kind,'CONSUMPTION');
    version={...version,events:[{type:'no-show'}]};
    assert.equal((await save()).status,400);
  }finally{await new Promise(resolve=>server.close(resolve));}
}


{
  const {supplierPurchasePrice,catalogPurchaseFact}=await import('../../core/inventory/warehouse-pricing.js');
  const {resolveInventoryPurchaseDisplay}=await import('../../core/inventory/data.js');
  const live={offerId:'primary',listPrice:'125,5',discountPercent:20,actualPrice:122,agreementPriced:true,effectivePrice:777};
  assert.equal(supplierPurchasePrice(live),100.4);
  assert.equal(supplierPurchasePrice(live,{archived:true}),122);
  assert.equal(supplierPurchasePrice({actualPrice:0,listPrice:125.5}),0);
  assert.equal(supplierPurchasePrice({actualPrice:null,listPrice:null,effectivePrice:125.5}),null);
  assert.equal(supplierPurchasePrice({effectivePrice:123}),123);
  const item={primaryOfferId:'primary',supplierOffers:[live],receiptUnit:'шт.'};
  assert.equal(resolveInventoryPurchaseDisplay(item).basePrice,100.4);
  const dated=catalogPurchaseFact(item,{catalogItemId:'catalog-row'},{id:'supplier'},
    {effectiveFrom:'2026-12-01',revision:1},[{...live,id:'catalog-row',effectivePrice:777}]);
  assert.equal(dated.purchasePrice,122,'Dated purchase uses the original explicit price, not the outgoing derived field');
}


{
  const {purchaseCatalogSources,catalogPurchaseFact,purchasePeriods,purchaseAt}=await import('../../core/inventory/warehouse-pricing.js');
  const item={primaryOfferId:'active',receiptUnit:'шт.',identifierPairs:[{sku:'OLD',barcode:'123'}],
    supplierOffers:[{offerId:'active',counterpartyId:'current',catalogItemId:'fresh-row',supplierSku:'NEW'}],
    purchaseCatalogIds:['historic']};
  const edition=(id,date,revision)=>({id,parserStatus:'READY',effectiveFrom:date,revision});
  const old=edition('historic','2026-03-01',6),other=edition('unlinked','2026-04-01',7),fresh=edition('current-price','2026-06-01',1);
  const scope=purchaseCatalogSources(item,[{id:'prev',priceLists:[old,other]},{id:'current',priceLists:[fresh]}]);
  assert.deepEqual(scope.map(s=>[s.list.id,s.primary]),[['historic',false],['current-price',true]]);
  const rows={'historic':[{id:'old-row',supplierSku:'OLD',barcode:'123',actualPrice:50}],
    'current-price':[{id:'fresh-row',supplierSku:'NEW',actualPrice:150}]};
  const dates=purchasePeriods(scope.map(s=>({...catalogPurchaseFact(item,s.offer,s.company,s.list,rows[s.list.id]),primary:s.primary})));
  assert.equal(purchaseAt(dates,'2026-04-01').purchasePrice,50);
  assert.equal(purchaseAt(dates,'2026-07-01').purchasePrice,150);
  const sameDay=purchasePeriods([{...dates[0],primary:false},{...dates[1],effectiveFrom:dates[0].effectiveFrom,primary:true}]);
  assert.equal(sameDay[0].purchasePrice,150,'Current supplier wins only when dates coincide');
}


{
  const {planRecordSaleReversal}=await import('../../backend/inventory/record-sale.mjs');
  const item={itemId:'physical',lastPurchasePrice:'12.1000'};
  const line=(direction,quantity,containerDelta)=>({direction,quantity,containerDelta,item:{itemId:item.itemId}});
  const facts={items:[item],salesMovements:[{lines:[line('OUT','170',-2)]},{lines:[line('IN','85',1)]}]};
  const now=new Date('2026-12-07T10:00:00Z');
  assert.deepEqual(planRecordSaleReversal(facts,now),{occurredAt:now.toISOString(),
    lines:[{itemId:'physical',quantity:85,containerDelta:1,unitCost:12.1}]});
  const done={...facts,salesMovements:[...facts.salesMovements,{lines:[line('IN','85',1)]}]};
  assert.equal(planRecordSaleReversal(done,now),null);
}

// Stock sale delta uses the same legacy physical quantity conversion as a recipe
// but preserves the independent container counter. Never sell unavailable stock.
{
  const {planRecordSales}=await import('../../backend/inventory/record-sale.mjs');
  const item={itemId:'physical',name:'Тюбик',unit:'г',saleUnit:'шт.',grossWeight:'100',tareWeight:'15',lastPurchasePrice:'12.1000',canSell:true};
  const facts={items:[item],salesMovements:[],saleStockBalances:[{itemId:item.itemId,quantity:'170',direction:'IN'}]};
  const now=new Date('2026-12-07T10:00:00Z');
  const product=quantity=>[{inventoryItemId:item.itemId,unit:'шт.',quantity}];
  const first=planRecordSales(facts,product(1),now);
  assert.deepEqual(first,{saleReturn:null,saleOut:{occurredAt:now.toISOString(),
    lines:[{itemId:'physical',quantity:85,containerDelta:-1}]}});
  const old={...facts,salesMovements:[{lines:[{item:{itemId:item.itemId},quantity:'85',containerDelta:-1,direction:'OUT'}]}],
    saleStockBalances:[...facts.saleStockBalances,{itemId:item.itemId,quantity:'85',direction:'OUT'}]};
  assert.deepEqual(planRecordSales(old,product(1),now),{saleReturn:null,saleOut:null});
  assert.equal(planRecordSales(old,product(2),now).saleOut.lines[0].quantity,85);
  assert.throws(()=>planRecordSales(old,product(3),now),/Недостаточный остаток/);
  assert.equal(planRecordSales(old,[],now).saleReturn.lines[0].quantity,85);
}


{
  const {saveRecordStock}=await import('../../core/records/stock-save.js');
  const sent=[];
  const request=async (path,options)=>{sent.push({path,options});return {status:503};};
  const recipe={templates:[]};
  const result=await saveRecordStock('visit',recipe,{request,professional:true});
  assert.equal(result.status,503);
  assert.deepEqual(sent.map(x=>[x.path,x.options.method,JSON.parse(x.options.body)]),
    [['/professional/inventory/records/visit/consumables','PUT',recipe]]);
  await saveRecordStock('visit',recipe,{request,professional:false});
  assert.equal(sent[1].path,'/business-state/records/visit/consumables');
}


{
  const {saveRecordProducts}=await import('../../core/records/stock-save.js');
  const sent=[];
  const request=async (path,options)=>{
    sent.push([path,options.method,JSON.parse(options.body)]);
    return new Response(JSON.stringify({message:'Нет остатка'}),{status:409});
  };
  await assert.rejects(saveRecordProducts('record',[],{request}),/Нет остатка/);
  assert.deepEqual(sent,[['/professional/inventory/records/record/products','PUT',{products:[]}]]);
}


{
  const {recordDeletionPath}=await import('../../core/business-persistence.js');
  assert.equal(recordDeletionPath('record',{professional:true}),'/professional/inventory/records/record');
  assert.equal(recordDeletionPath('record',{professional:false}),'/business-state/records/record');
}
