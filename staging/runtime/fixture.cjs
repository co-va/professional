// Synthetic fixtures only. Never use this script on a different database.
const { PrismaClient } = require('@prisma/client');
const url = new URL(process.env.DATABASE_URL);
if (process.env.ISOLATED_RECEIPT_STAGING !== 'true' ||
    url.hostname !== '127.0.0.1' || url.pathname !== '/receipt_staging') throw Error('Not the isolated database');
const db = new PrismaClient();
(async () => {
  const account = await db.platformAccount.findUniqueOrThrow({where:{email:process.env.OWNER_EMAIL}});
  const member = await db.membership.findFirstOrThrow({where:{platformAccountId:account.id,role:'OWNER'}});
  const tenantId=member.tenantId, programId='receipt-stage-deposit';
  const recordId='staging-record-paid', operationId='staging-receipt-split';
  const record=await db.record.findUniqueOrThrow({where:{tenantId_recordId:{tenantId,recordId}}});
  await db.$transaction(async tx => {
    await tx.loyaltyDepositProgram.upsert({
      where:{tenantId_programId:{tenantId,programId}},update:{},
      create:{tenantId,programId,data:{id:programId,name:'Тестовый депозит 20%',status:'active',
        amountMode:'fixed',amount:75000,benefitType:'discount',benefitValue:20}},
    });
    if(await tx.financeOperation.findUnique({where:{tenantId_operationId:{tenantId,operationId}}})) return;
    const occurredAt=new Date(Date.now()-60000);
    const allocations=[{walletId:'cash',walletName:'Наличные',amount:500},
      {walletId:'cashless',walletName:'Безналичные',amount:1000}];
    const value={sourceType:'procedure',sourceId:'procedure-cut',name:'Стрижка',price:5000,
      correctionMode:'none',correctedPrice:5000,pricePercent:0,pricePercentMoney:0,planAmount:5000};
    await tx.financeOperation.create({data:{
      tenantId,operationId,kind:'payment',status:'completed',sourceType:'record',sourceId:recordId,occurredAt,
      data:{person:record.data.person,workplace:record.data.workplaceId,tips:0,serviceAmount:1500,cashServiceAmount:1500,cashTotal:1500,total:1500,
        paymentTiming:'settlement',allocations,settlement:{items:[value],planTotal:5000,pricePercent:0}},
      ledgerEntries:{create:allocations.map((row,i)=>({tenantId,entryId:operationId+'-wallet-'+i,
        walletId:row.walletId,direction:'IN',economicType:'SERVICE_REVENUE',amount:row.amount,occurredAt,
        sourceType:'record',sourceId:recordId,data:{walletName:row.walletName}}))},
    }});
  });
})().catch(error=>{console.error(error);process.exitCode=1;}).finally(()=>db.$disconnect());
