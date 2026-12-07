import { financialMoney } from '../../core/finance/rules.js';

const key=v=>String(v??'').trim();
const rows=v=>Array.isArray(v)?v:[];
const cents=v=>{
  const n=typeof v==='string'&&v.trim()?Number(v):v;
  if(typeof n!=='number'||!Number.isFinite(n)||n<0||!Number.isSafeInteger(Math.round(n*100))||
     Math.abs(n*100-Math.round(n*100))>1e-5)throw new Error('INVALID_PAYMENT_AMOUNT');
  return Math.round(n*100);
};

function cashOnly(op){
  return !rows(op.data?.depositAllocations).length&&
    cents(op.data?.personalAccountAmount??0)===0&&cents(op.data?.personalAccountRestored??0)===0;
}

export function previewJournalCashRefund(facts,originalOperationId){
  const original=rows(facts.payments).find(row=>row.kind==='payment'&&row.operationId===originalOperationId);
  if(!facts.record?.id||!facts.version||!original||original.status!=='completed'||
      !cashOnly(original)||original.data?.depositDiscount||!facts.settlement||
      (rows(original.data?.settlement?.items).some(i=>i.sourceType==='product')&&facts.stockPostingAvailable!==true)||
      !Array.isArray(original.data?.positionMovements))
    throw new Error('PAYMENT_SCENARIO_NOT_MIGRATED');
  const originals=original.data.positionMovements;
  const old=rows(facts.payments).filter(op=>op.kind==='refund'&&op.status==='completed'&&op.originalOperationId===originalOperationId);
  const used=new Map();
  const caps={position:cents(original.data.serviceAmount),tips:cents(original.data.tips??0)};
  const byId=new Map(originals.map(part=>[key(part.id),part]));
  if(byId.size!==originals.length||originals.some(part=>!key(part.id)||part.sourceKind!=='wallet'||
    !['position','tips'].includes(part.component)))throw new Error('PAYMENT_SCENARIO_NOT_MIGRATED');
  for(const category of ['position','tips']){
    const total=originals.filter(part=>part.component===category).reduce((n,part)=>n+cents(part.amount),0);
    if(total!==caps[category])throw new Error('PAYMENT_SCENARIO_NOT_MIGRATED');
  }
  for(const row of old){
    if(!cashOnly(row)||!Array.isArray(row.data?.positionMovements))
      throw new Error('PAYMENT_SCENARIO_NOT_MIGRATED');
    const before={...caps};
    for(const part of row.data.positionMovements){
      const target=byId.get(key(part.originalPartId)),amount=cents(part.amount);
      if(!target||target.component!==part.component||target.positionKey!==part.positionKey||part.sourceKind!=='wallet')
        throw new Error('PAYMENT_SCENARIO_NOT_MIGRATED');
      const consumed=(used.get(target.id)||0)+amount;
      if(cents(target.amount)<consumed)throw new Error('PAYMENT_SCENARIO_NOT_MIGRATED');
      used.set(target.id,consumed);
      caps[target.component]-=amount;
    }
    if(before.position-caps.position!==cents(row.data?.serviceAmount)||
       before.tips-caps.tips!==cents(row.data?.tips??0))
      throw new Error('PAYMENT_SCENARIO_NOT_MIGRATED');
  }
  return {original,originals,used,caps,remaining:(caps.position+caps.tips)/100};
}

/** Ordinary cash refund. Professional computes the wallet, positions, service
 * and tips split and final balance. Core persists those facts unchanged. */
export function prepareJournalCashRefund(facts,command,{operationId}={}){
  const {original,originals,used,caps}=previewJournalCashRefund(facts,command.originalOperationId);
  if(!key(operationId)||!key(command.requestId))throw new Error('PAYMENT_FACTS_UNAVAILABLE');
  const amount=cents(command.amount);
  if(!amount||amount>caps.position+caps.tips)throw new Error('PAYMENT_AMOUNT_CHANGED');
  const occurredAt=new Date(command.occurredAt);
  if(!Number.isFinite(occurredAt.getTime()))throw new Error('INVALID_PAYMENT_AMOUNT');
  const walletId=key(command.walletId);
  const wallet=rows(facts.wallets).find(row=>key(row.id)===walletId&&!row.archivedAt&&!row.deletedAt&&row.active!==false);
  if(!wallet||rows(facts.deletedWalletIds).map(key).includes(walletId))throw new Error('PAYMENT_WALLET_INVALID');
  const walletName=key(wallet.name);
  const service=Math.min(caps.position,amount),tips=amount-service;
  const entries=[],positionMovements=[];
  for(const [category,component,economicType,sum] of [
    ['position','service','SERVICE_REFUND',service],['tips','tips','TIPS_REFUND',tips],
  ]){
    if(!sum)continue;
    const entryId=operationId+'-entry-'+entries.length;
    entries.push({walletId,walletName,entryId,direction:'OUT',economicType,component,amount:sum/100});
    let left=sum;
    for(const part of originals){
      if(part.component!==category||left<=0)continue;
      const usedAmount=Math.min(left,Math.max(0,cents(part.amount)-(used.get(part.id)||0)));
      if(!usedAmount)continue;
      positionMovements.push({
        id:JSON.stringify([operationId,positionMovements.length]),
        originalPartId:part.id,positionType:part.positionType,positionKey:part.positionKey,
        positionName:part.positionName,positionId:part.positionId,
        sourceKind:'wallet',sourceId:walletId,sourceName:walletName,entryId,
        component:category,route:part.positionType==='product'?'PRODUCT_REFUND':economicType,amount:usedAmount/100,
      });
      left-=usedAmount;
    }
    if(left)throw new Error('PAYMENT_SCENARIO_NOT_MIGRATED');
  }
  const settlement=structuredClone(facts.settlement);
  const totalPaid=rows(facts.payments).filter(row=>row.status==='completed').reduce((n,row)=>
    n+(row.kind==='refund'?-1:1)*cents(row.data?.serviceAmount??0),0);
  const dueAfter=financialMoney(Number(settlement.planTotal||0)-(totalPaid-service)/100);
  const person=original.data.person??facts.record.person;
  const debt=(command.finalizeDebt===true||facts.debt?.id)?{personKey:person.key,outstandingAmount:dueAfter}:null;
  return {recordId:facts.record.id,version:facts.version,operationId,requestId:command.requestId,
    originalOperationId:original.operationId,kind:'refund',occurredAt:occurredAt.toISOString(),settlement,entries,dueAfter,
    effects:{debt},data:{workplace:original.data.workplace,person,walletId,walletName,serviceAmount:service/100,
      tips:tips/100,total:amount/100,cashTotal:amount/100,cashServiceAmount:service/100,depositAllocations:[],
      personalAccountRestored:0,reason:key(command.reason),settlement,depositDiscount:null,
      ...(original.data.paymentTiming==='prepayment'?{refundOfPrepayment:true}:{}),positionMovements}};
}
