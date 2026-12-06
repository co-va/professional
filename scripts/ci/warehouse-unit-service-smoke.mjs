import assert from 'node:assert/strict';
import { planStockCardEdit,stockCardView,normalizeUnitPatch } from '../../backend/inventory/warehouse-unit-service.mjs';
import { startProfessionalBackend } from '../../backend/server.mjs';
const today=new Date().toISOString().slice(0,10);
const raw={item:{itemId:'11N',unit:'г',receiptUnit:'шт.',consumeUnit:'г',grossWeight:'107',tareWeight:'20',packageQuantity:'1',referencePrice:'1075.25'},
  offers:[],periods:[{effectiveFrom:'2012-01-01',unitCost:'8'}],movementCount:2,version:'v1'};
const edit=planStockCardEdit(raw,{patch:{grossWeight:107,tareWeight:20},effectiveFrom:today},today);
assert.equal(edit.calculated.stockUnitCost,12.3592);
assert.equal(edit.baseUnitPrice,12.3592);
assert.equal(edit.periods[0].unitCost,8);
assert.equal(edit.periods.at(-1).unitCost,12.3592);
const edited={...raw,item:{...raw.item,...edit.patch,baseUnitPrice:edit.baseUnitPrice},periods:edit.periods};
assert.equal(stockCardView(edited,today).consumeUnitPrice,12.3592);
assert.equal(planStockCardEdit(edited,{patch:{canSell:true}},today).periods.length,2);
assert.throws(()=>planStockCardEdit(edited,{patch:{unit:'шт.'}},today),/истории/);
assert.throws(()=>planStockCardEdit(edited,{patch:{referencePrice:1200},effectiveFrom:'2012-01-01'},today),/подтверждения/);
const missing=planStockCardEdit(edited,{patch:{referencePrice:null}},today);
assert.equal(missing.baseUnitPrice,null);
assert.equal(missing.periods[0].unitCost,8);
assert.equal(missing.periods.at(-1).unitCost,null);
assert.equal(stockCardView({...edited,periods:missing.periods},today).consumeUnitPrice,null);
assert.throws(()=>normalizeUnitPatch({tenantId:'foreign'}));
assert.throws(()=>normalizeUnitPatch({baseUnitPrice:1}));
assert.throws(()=>normalizeUnitPatch({grossWeight:-1}));
assert.throws(()=>normalizeUnitPatch({conversionRules:[{unit:'шт.',stockPerUnit:85},{unit:'шт',stockPerUnit:87}]}));
let persisted=structuredClone(raw), writes=0, calls=[];
const backend=await startProfessionalBackend({port:0,coreOrigin:'http://127.0.0.1:9000',serviceKey:'fixture-only',fetchImpl:async(url,opts)=>{
  calls.push(opts);
  if(opts.headers.authorization==='Bearer foreign')return new Response('{}',{status:404});
  assert.equal(String(url),'http://127.0.0.1:9000/warehouse-storage/items/11N');
  assert.equal(opts.headers['X-VA-Warehouse-Service-Key'],'fixture-only');
  if(opts.method==='PUT'){
    const p=JSON.parse(opts.body);
    assert.equal(p.expectedVersion,persisted.version);
    persisted={...persisted,item:{...persisted.item,...p.patch,baseUnitPrice:p.baseUnitPrice},periods:p.periods,version:'v'+(++writes+1)};
  }
  return new Response(JSON.stringify(persisted),{status:200});
}});
try{
  const path='http://127.0.0.1:'+backend.address().port+'/inventory/items/11N/unit-rules';
  const headers={Authorization:'Bearer owner','Content-Type':'application/json'};
  assert.equal((await fetch(path)).status,401);
  assert.equal((await fetch(path,{headers:{Authorization:'Bearer foreign'}})).status,404);
  const before=await (await fetch(path,{headers})).json();
  assert.equal(before.expected.stockUnitCost,12.3592);
  assert.equal(before.unitCost,8,'Read must expose old stored rate separately from calculated target');
  const update=await fetch(path,{method:'PUT',headers,body:JSON.stringify({expectedVersion:'v1',patch:{grossWeight:107,tareWeight:20}})});
  assert.equal(update.status,200,update.ok?undefined:await update.text());
  const after=await update.json();
  assert.equal(after.unitCost,12.3592);
  assert.equal(after.consumeUnitPrice,12.3592);
  assert.equal(after.periods[0].unitCost,8);
  assert.equal(writes,1);
  assert.equal((await fetch(path,{method:'PUT',headers,body:JSON.stringify({expectedVersion:'v1',patch:{grossWeight:108}})})).status,409);
  assert.equal(writes,1);
  assert.equal((await fetch(path,{method:'PUT',headers,body:JSON.stringify({expectedVersion:'v2',patch:{unit:'шт.'}})})).status,400);
  assert.equal(writes,1);
}finally{await new Promise(r=>backend.close(r));}
console.log('PASS: Professional unit card writes, preserved history, incomplete cards, optimistic version and restricted storage transport');

const noHistory={...raw,movementCount:0,periods:[],item:{...raw.item,unit:'шт.',consumeUnit:'г',grossWeight:100,tareWeight:15,nominalQuantity:85,nominalUnit:'г'}};
const noTare=planStockCardEdit(noHistory,{patch:{tareWeight:null}},today);
assert.equal(noTare.patch.nominalQuantity,100);
assert.equal(noTare.patch.grossWeight,null);
assert.equal(noTare.patch.tareWeight,null);
assert.equal(noTare.patch.packageQuantity,null);
const liquidEdit=planStockCardEdit(noHistory,{patch:{consumeUnit:'мл',nominalUnit:'мл',nominalQuantity:250}},today);
assert.equal(liquidEdit.patch.nominalQuantity,250);
assert.equal(liquidEdit.patch.grossWeight,null);
assert.equal(liquidEdit.patch.tareWeight,null);
assert.equal(liquidEdit.calculated.expenseUnitCost,4.301);
console.log('PASS: storage write-set contains only canonical nominal or weighed inputs; stale fields cleared');

for(const alias of ['Гр','гр.','граммы','g'])assert.deepEqual(normalizeUnitPatch({unit:alias,consumeUnit:alias}),{unit:'г',consumeUnit:'г'});
