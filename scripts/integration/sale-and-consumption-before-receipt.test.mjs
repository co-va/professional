
import assert from 'node:assert/strict';
import test from 'node:test';
import {randomUUID} from 'node:crypto';
import {createRequire} from 'node:module';

const root=new URL(process.env.DATABASE_URL);
assert.equal(root.hostname,'127.0.0.1');
assert.equal(root.port,'54329');
assert.equal(root.pathname,'/book_staging');
const require=createRequire(new URL('../server/package.json',import.meta.url));
const {PrismaService}=require('./dist/prisma.service.js');
const {InventoryService}=require('./dist/inventory/inventory.service.js');
const {InventoryCriteriaService}=require('./dist/inventory/inventory-criteria.service.js');
const {FinanceService}=require('./dist/finance/finance.service.js');
const {PaymentSettlementService}=require('./dist/finance/payment-settlement.service.js');
test('sale and consumption can precede receipt; payment and stock stay atomic',async()=>{
 const db=new PrismaService();
 const finance=new FinanceService(db,null);
 const inv=new InventoryService(db,finance,new InventoryCriteriaService(db));
 const payments=new PaymentSettlementService(db,finance,inv);
 try {
 const tenant=await db.tenant.create({data:{name:'Synthetic sale'}});
 const tenantId=tenant.id, itemId='fixture-sale-shampoo', workplace='fixture-studio';
 const account=await db.platformAccount.create({data:{email:randomUUID()+'@example.invalid',passwordHash:'fixture'}});
 const profile=await db.profile.create({data:{tenantId,platformAccountId:account.id,key:'profile',
   phones:[],telegrams:[],emails:[],customProfessions:[]}});
 await db.workplace.create({data:{tenantId,profileId:profile.id,key:workplace,name:'Synthetic studio',links:[]}});
 await db.businessAuxiliaryState.create({data:{tenantId,data:{wallets:[{id:'cash',name:'Касса'}]}}});
 await db.inventoryItem.create({data:{tenantId,itemId,name:'Товар',position:1,unit:'шт.',canSell:true,saleUnit:'шт.',salePrice:1000,saleQuantity:1}});
 await db.$transaction(tx=>inv.createMovementInTx(tx,tenantId,{kind:'RECEIPT',occurredAt:new Date(Date.now()-86400000).toISOString(),
   lines:[{itemId,quantity:3,unitCost:500}]}),{timeout:30000});
 const saleId=randomUUID();
 const input=(id,quantity,received=quantity*1000)=>({
   source:{type:'standalone-sale',id},workplace,occurredAt:new Date().toISOString(),
   saleItems:[{inventoryItemId:itemId,quantity,unit:'шт.',unitPrice:1000}],
   settlement:{items:[{sourceType:'product',sourceId:itemId,name:'Товар',price:quantity*1000}],planTotal:quantity*1000},
   allocations:[{walletId:'cash',walletName:'Касса',amount:received}],serviceAmount:received,
 });
 const tried=async(id,job)=>{await assert.rejects(job);
   assert.equal(await db.financeOperation.count({where:{tenantId,sourceId:id}}),0);
   assert.equal(await db.inventoryMovement.count({where:{tenantId,sourceId:id}}),0);};
 const balance=async()=> (await db.inventoryMovementLine.findMany({where:{tenantId,item:{itemId}},select:{direction:true,quantity:true}}))
   .reduce((sum,line)=>sum+(line.direction==='OUT'?-1:1)*Number(line.quantity),0);
 const futureStockSale=input(randomUUID(),6);
 const earlySale=await payments.recordPayment(tenantId,futureStockSale);
 assert.equal(earlySale.payment.state,'paid');
 assert.equal(await balance(),-3);
 assert.equal((await payments.recordPayment(tenantId,futureStockSale)).financePatch.operation.operationId,earlySale.financePatch.operation.operationId);
 assert.equal(await balance(),-3,'Retry must not repeat stock or payment');
 const receipt=async(quantity)=>db.$transaction(tx=>inv.createMovementInTx(tx,tenantId,{kind:'RECEIPT',
   lines:[{itemId,quantity,unitCost:500}]}),{timeout:30000});
 await receipt(3);
 assert.equal(await balance(),0,'Later delivery offsets the early sale');
 await db.$transaction(tx=>inv.createMovementInTx(tx,tenantId,{kind:'CONSUMPTION',lines:[{itemId,quantity:2}]}),{timeout:30000});
 assert.equal(await balance(),-2,'Consumption can be recorded before delivery');
 await receipt(5);
 assert.equal(await balance(),3,'A later delivery first offsets the recorded consumption');
 const underpaid=randomUUID();await tried(underpaid,payments.recordPayment(tenantId,input(underpaid,2,1000)));
 const clientKey='fixture-client';
 await db.person.create({data:{tenantId,key:clientKey,data:{key:clientKey,name:'Тестовый клиент'}}});
 const noClient=input(randomUUID(),1), anonymous=await payments.recordPayment(tenantId,noClient);
 assert.equal(anonymous.payment.state,'paid');
 assert.deepEqual(anonymous.financePatch.operation.data.person,{});
 await payments.recordRefund(tenantId,anonymous.financePatch.operation.operationId,{amount:1000,walletId:'cash',walletName:'Касса',occurredAt:new Date().toISOString()});
 const badClient=randomUUID();
 await tried(badClient,payments.recordPayment(tenantId,{...input(badClient,1),person:{key:'unknown'}}));
 const shot={...input(saleId,2),person:{key:clientKey,name:'Неверное имя из запроса'}};
 const paid=await payments.recordPayment(tenantId,shot);
 assert.equal(paid.financePatch.operation.data.person.name,'Тестовый клиент');
 assert.equal(paid.payment.state,'paid');
 const receiptId=paid.financePatch.operation.operationId;
 const again=await payments.recordPayment(tenantId,shot);
 assert.equal(again.financePatch.operation.operationId,receiptId);
 assert.equal(await db.record.count({where:{tenantId}}),0);
 assert.equal(await db.financeOperation.count({where:{tenantId,sourceId:saleId,kind:'payment'}}),1);
 const movements=async()=>db.inventoryMovement.findMany({where:{tenantId,sourceType:'standalone-sale',sourceId:saleId},include:{lines:true}});
 assert.deepEqual((await movements()).map(row=>[row.kind,row.recordId,Number(row.lines[0].quantity)]),[['SALE','',2]]);
 await assert.rejects(payments.recordRefund(tenantId,receiptId,{amount:500,walletId:'cash',walletName:'Касса',occurredAt:new Date().toISOString()}),/полный возврат/);
 await payments.recordRefund(tenantId,receiptId,{amount:2000,walletId:'cash',walletName:'Касса',occurredAt:new Date().toISOString()});
 assert.deepEqual((await movements()).map(row=>[row.kind,Number(row.lines[0].quantity)]).sort(),[['RETURN',2],['SALE',2]]);
 assert.equal(await db.financeOperation.count({where:{tenantId,sourceId:saleId,kind:'refund'}}),1);
 } finally {await db.$disconnect();}
});

test('stocktake records ten units from a zero balance without a receipt and leaves uncounted items alone',async()=>{
 const db=new PrismaService();
 const inv=new InventoryService(db,new FinanceService(db,null),new InventoryCriteriaService(db));
 try {
   const tenant=await db.tenant.create({data:{name:'Synthetic stocktake'}});
   const tenantId=tenant.id, itemId='stocktake-counted', untouched='stocktake-untouched';
   await db.inventoryItem.createMany({data:[
     {tenantId,itemId,name:'Counted',position:1,unit:'шт.',receiptUnit:'шт.'},
     {tenantId,itemId:untouched,name:'Not counted',position:2,unit:'шт.',receiptUnit:'шт.'},
   ]});
   const stock=await inv.createMovement(tenantId,{kind:'ADJUSTMENT',sourceType:'inventory-count',
     lines:[{itemId,quantity:10,expectedQuantity:0,actualQuantity:10}],
   });
   assert.equal(stock.items.find(item=>item.itemId===itemId).balance,10);
   assert.equal(stock.items.find(item=>item.itemId===untouched).balance,0);
   const documents=await db.inventoryMovement.findMany({where:{tenantId},include:{lines:true}});
   assert.equal(documents.length,1);
   const [document]=documents;
   assert.deepEqual([document.kind,document.sourceType,document.lines.length],['ADJUSTMENT','inventory-count',1]);
   assert.deepEqual([document.lines[0].direction,Number(document.lines[0].expectedQuantity),Number(document.lines[0].actualQuantity)],['IN',0,10]);
   assert.equal(await db.financeOperation.count({where:{tenantId}}),0);
 } finally {await db.$disconnect();}
});

test('whole-warehouse stocktake saves one document for 500 counted positions',async()=>{
 const db=new PrismaService();
 const inv=new InventoryService(db,new FinanceService(db,null),new InventoryCriteriaService(db));
 try {
   const tenant=await db.tenant.create({data:{name:'Synthetic full stocktake'}});
   const tenantId=tenant.id, untouched='full-stocktake-untouched';
   const items=Array.from({length:500},(_,index)=>({tenantId,itemId:'full-stocktake-'+index,
     name:'Counted '+index,position:index+1,unit:'шт.',receiptUnit:'шт.'}));
   await db.inventoryItem.createMany({data:[...items,{...items[0],itemId:untouched,position:501}]});
   const stock=await inv.createMovement(tenantId,{kind:'ADJUSTMENT',sourceType:'inventory-count',
     lines:items.map(({itemId},index)=>({itemId,quantity:index+1,expectedQuantity:0,actualQuantity:index+1})),
   });
   const balances=new Map(stock.items.map(row=>[row.itemId,row.balance]));
   for(const [{itemId},index] of items.map((item,i)=>[item,i]))assert.equal(balances.get(itemId),index+1);
   assert.equal(balances.get(untouched),0);
   const documents=await db.inventoryMovement.findMany({where:{tenantId},include:{_count:{select:{lines:true}}}});
   assert.deepEqual(documents.map(row=>[row.kind,row.sourceType,row._count.lines]),[['ADJUSTMENT','inventory-count',500]]);
   assert.equal(await db.financeOperation.count({where:{tenantId}}),0);
 } finally {await db.$disconnect();}
});
