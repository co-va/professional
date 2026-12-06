import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import pg from 'pg';
import {createPurchaseHistoryStore} from '../../backend/inventory/purchase-history-store.mjs';
import {startProfessionalBackend} from '../../backend/server.mjs';
const {Pool}=pg;
const db=new Pool({connectionString:process.env.WAREHOUSE_TEST_DATABASE_URL});
try{
  await db.query(readFileSync('backend/inventory/schema.sql','utf8'));
  const store=createPurchaseHistoryStore(db);
  const fixture={itemId:'11N',supplierId:'supplier-a',receiptUnit:'шт.'};
  const source=(kind,sourceId,effectiveFrom,purchasePrice)=>({...fixture,kind,sourceId,effectiveFrom,purchasePrice});
  await store.commitSource('tenant-a',async tx=>{
    await tx.query("INSERT INTO warehouse_counterparty (tenant_id,counterparty_id,name) VALUES ('tenant-a','supplier-a','Поставщик А')");
    await tx.query("INSERT INTO warehouse_item (tenant_id,item_id,name,receipt_unit,accounting_unit,measured_amount,tare_weight) VALUES ('tenant-a','11N','Краситель','шт.','г',100,15)");
    return source('created','1','2026-01-01',1000);
  });
  const put=f=>store.commitSource('tenant-a',async()=>f);
  await put(source('supplier-linked','2','2026-02-01',1050));
  await put(source('supplier-price-changed','3','2026-03-01',1100));
  await put(source('price-list-imported','4','2026-04-01',1150));
  await put(source('price-list-changed','5','2026-05-01',1200));
  await put(source('price-list-imported','6','2012-01-01',500));
  await put(source('price-list-imported','7','9999-01-01',1300));
  await put(source('price-list-imported','7','9999-01-01',1300));
  assert.deepEqual((await store.history('tenant-a','11N')).map(r=>r.sourceId),['6','1','2','3','4','5','7']);
  assert.equal((await store.at('tenant-a','11N','2026-12-07')).purchasePrice,1200);
  assert.equal((await store.at('tenant-a','11N','2012-12-07')).purchasePrice,500);
  assert.equal(await store.at('tenant-a','11N','2011-12-31'),null);
  assert.equal((await store.history('tenant-b','11N')).length,0);
  await assert.rejects(put(source('price-list-imported','7','9999-01-01',1400)));
  await assert.rejects(store.commitSource('tenant-a',async tx=>{
    await tx.query("UPDATE warehouse_item SET name='Uncommitted' WHERE tenant_id='tenant-a' AND item_id='11N'");
    return source('supplier-price-changed','8','2026-06-01',-1);
  }));
  assert.equal((await db.query("SELECT name FROM warehouse_item WHERE tenant_id='tenant-a' AND item_id='11N'")).rows[0].name,'Краситель');
  assert.equal((await store.at('tenant-a','11N','2026-12-07')).purchasePrice,1200);
  const backend=await startProfessionalBackend({port:0,warehouseDb:db,historyToday:()=> '2026-12-07',
    coreOrigin:'http://127.0.0.1:9000',fetchImpl:async(url,options)=>{
      const token=options.headers.authorization;
      if(token==='Bearer invalid')return new Response('{}',{status:401});
      const tenantId=token==='Bearer foreign'?'tenant-b':'tenant-a';
      const role=token==='Bearer member'?'MEMBER':'OWNER';
      const status=token==='Bearer suspended'?'SUSPENDED':'ACTIVE';
      return new Response(JSON.stringify(url.pathname==='/auth/me'?{tenant:{id:tenantId},role}:{tenantId,status}),{status:200});
    }});
  try{
    const path='http://127.0.0.1:'+backend.address().port+'/inventory/items/11N/purchase-history';
    const get=token=>fetch(path,{headers:{Authorization:'Bearer '+token}});
    assert.equal((await fetch(path)).status,401);
    assert.equal((await get('invalid')).status,401);
    assert.equal((await get('foreign')).status,404);
    assert.equal((await get('member')).status,403);
    assert.equal((await get('suspended')).status,403);
    const response=await get('owner');
    assert.equal(response.status,200);
    const data=await response.json();
    assert.equal(data.currentPurchase.purchasePrice,1200);
    assert.equal(data.currentPurchase.supplier,'Поставщик А');
    assert.equal(data.purchaseHistory[0].purchasePrice,500);
    assert.equal(data.purchaseHistory.at(-1).purchasePrice,1300);
    assert.equal(data.purchaseHistory.length,7);
    assert.equal((await fetch(path,{method:'POST',headers:{Authorization:'Bearer owner'}})).status,405);
    assert.equal(data.unitCost,14.1176);
    const batchPath='http://127.0.0.1:'+backend.address().port+'/inventory/unit-prices';
    assert.equal((await fetch(batchPath)).status,401);
    const prices=async token=>fetch(batchPath,{headers:{Authorization:'Bearer '+token}});
    assert.deepEqual((await (await prices('foreign')).json()).items,[]);
    assert.equal((await prices('member')).status,403);
    const projected=(await (await prices('owner')).json()).items;
    assert.deepEqual(projected,[{itemId:data.itemId,currentPurchase:data.currentPurchase,accountingUnit:data.accountingUnit,unitCost:data.unitCost}]);
    const card='http://127.0.0.1:'+backend.address().port+'/inventory/items/new-tube/unit-rules';
    const headers={Authorization:'Bearer owner','Content-Type':'application/json'};
    const created=await fetch(card,{method:'POST',headers,body:JSON.stringify({patch:{name:'Краситель',receiptUnit:'шт.',accountingUnit:'г',measuredAmount:100,tareWeight:15},initialPurchase:{effectiveFrom:'2026-12-07',purchasePrice:1075.25}})});
    assert.equal(created.status,201,created.ok?undefined:await created.text());
    const saved=await created.json();
    assert.equal(saved.currentPurchase.purchasePrice,1075.25);
    assert.equal(saved.unitCost,12.65);
    assert.equal(saved.purchaseHistory.length,1);
    const edit=await fetch(card,{method:'PUT',headers,body:JSON.stringify({expectedVersion:saved.version,patch:{tareWeight:null}})});
    assert.equal(edit.status,200,edit.ok?undefined:await edit.text());
    const after=await edit.json();
    assert.equal(after.purchaseHistory.length,1);
    assert.equal(after.unitCost,10.7525);
    const refreshed=(await (await prices('owner')).json()).items.find(row=>row.itemId==='new-tube');
    assert.equal(refreshed.unitCost,10.7525);
    assert.equal(refreshed.currentPurchase.purchasePrice,1075.25);
    assert.equal((await fetch(card,{method:'PUT',headers,body:JSON.stringify({expectedVersion:after.version,patch:{referencePrice:2}})})).status,400);

  }finally{await new Promise(resolve=>backend.close(resolve));}
  console.log('PASS: PostgreSQL history, source transaction rollback, idempotency, original dates, tenant isolation, current projection');
}finally{await db.end();}
