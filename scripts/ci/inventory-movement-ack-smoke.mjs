import assert from 'node:assert/strict';import fs from 'node:fs';
const strip=s=>s.replace(/^import [^\n]+\n/gm,'').replace(/^export /gm,'');
const read=p=>strip(fs.readFileSync(new URL('../../'+p,import.meta.url),'utf8'));
const code=read('core/inventory/stock-movement-quantity.js')+'\n'+read('core/inventory/service.js')+'\nreturn {createInventoryMovement,transferInventoryStock,loadInventoryCorrectionFacts,correctInventoryMovement};';
let response,applied=0;
const item={itemId:'a',unit:'г',receiptUnit:'шт.',grossWeight:70,tareWeight:10,packageQuantity:60,conversionRules:[{unit:'шт.',stockPerUnit:60}]};
const f=Function('apiRequest','getAuthToken','applyInventorySnapshot','getInventorySnapshot','getInventoryItem',code)(async()=>({ok:true,status:200,json:async()=>response}),()=> 'token',x=>{applied++;return x},()=>({}),()=>item);
const req={movementId:'receipt',kind:'RECEIPT',sourceType:'manual',occurredAt:'2026-12-22T11:00:00Z',lines:[{itemId:'a',quantity:2,quantityUnit:'шт.',storageLocationId:'primary',containerDelta:2}]},doc={movementId:'receipt',kind:'RECEIPT',status:'completed',sourceType:'manual',occurredAt:req.occurredAt,lines:[{itemId:'a',direction:'IN',quantity:120,storageLocationId:'primary',containerDelta:2}]};
for(const docs of [[],[{...doc,movementId:'wrong'}],[{...doc,lines:[{...doc.lines[0],quantity:2}]}],[{...doc,lines:[{...doc.lines[0],storageLocationId:'wrong'}]}]]){response={items:[item],movements:docs};await assert.rejects(f.createInventoryMovement(req),/не подтвердил/);}
assert.equal(applied,0);response={items:[item],movements:[doc]};await f.createInventoryMovement(req);
for(const [kind,id,quantity,containerDelta] of [['CONSUMPTION','consume',25,null],['WRITE_OFF','writeoff',60,-1]]){const line={itemId:'a',quantity,storageLocationId:'primary',...(containerDelta==null?{}:{containerDelta})};response={items:[item],movements:[{...doc,kind,movementId:id,lines:[{...line,direction:'OUT'}]}]};await f.createInventoryMovement({...req,kind,movementId:id,lines:[line]});}
assert.equal(applied,3);
const transfer={transferId:'transfer',fromLocationId:'primary',toLocationId:'other',lines:[{itemId:'a',unit:'г',expectedStockQuantity:40,measurement:{count:1,grossWeight:50}}]},pair={movementId:'transfer',sourceId:'transfer',kind:'TRANSFER',status:'completed',sourceType:'inventory-storage-transfer',lines:[{itemId:'a',direction:'OUT',quantity:40,storageLocationId:'primary',containerDelta:-1},{itemId:'a',direction:'IN',quantity:40,storageLocationId:'other',containerDelta:1}]};
for(const docs of [[],[{...pair,lines:[pair.lines[0],{...pair.lines[1],storageLocationId:'wrong'}]}],[{...pair,lines:[pair.lines[0],{...pair.lines[1],containerDelta:2}]}]]){response={items:[item],movements:docs};await assert.rejects(f.transferInventoryStock(transfer),/не подтвердил/);}
assert.equal(applied,3);response={items:[item],movements:[pair]};await f.transferInventoryStock(transfer);assert.equal(applied,4);
console.log('PASS exact receipt, consumption, write-off and transfer documents confirmed before stock cache mutation.');
const rev='a'.repeat(64),nextRev='b'.repeat(64);
const facts={movementId:'old-root',kind:'RECEIPT',status:'completed',sourceType:'manual',occurredAt:'2026-01-01T10:00:00Z',revision:rev,facts:[{itemId:'a',direction:'IN',quantity:10,containerDelta:1},{itemId:'a',direction:'IN',quantity:2,containerDelta:0}]};
response={items:[item],movements:[]};await assert.rejects(f.loadInventoryCorrectionFacts('old-root'),/не подтвердил/);
response=facts;assert.deepEqual(await f.loadInventoryCorrectionFacts('old-root'),facts);
response={items:[item],movements:[]};await assert.rejects(f.correctInventoryMovement('old-root',{expectedCorrectionRevision:rev,lines:[{itemId:'a',quantity:12}]}),/не подтвердил/);
response={items:[item],movements:[],correction:{rootMovementId:'old-root',movementId:null,applied:false,revision:rev}};await f.correctInventoryMovement('old-root',{expectedCorrectionRevision:rev,lines:[{itemId:'a',quantity:12}]});
response={items:[item],movements:[],correction:{rootMovementId:'old-root',movementId:'new-correction',applied:true,revision:nextRev}};await f.correctInventoryMovement('old-root',{expectedCorrectionRevision:rev,lines:[{itemId:'a',quantity:13}]});
response={items:[item],movements:[],correction:{rootMovementId:'old-root',movementId:'new-correction',applied:true,revision:rev}};await assert.rejects(f.correctInventoryMovement('old-root',{expectedCorrectionRevision:rev,lines:[{itemId:'a',quantity:13}]}),/не подтвердил/);
console.log('PASS authoritative correction facts read, exact root and no-op/applied revision receipt');
