import { calculateSettlement, recordSettlementItems } from '../../core/finance/rules.js';
import { planJournalPayment } from './journal-payment-plan.js';

const key=v=>String(v??'').trim();
const rows=v=>Array.isArray(v)?v:[];
const cents=v=>{
  const n=typeof v==='string' && v.trim()?Number(v):v;
  if(typeof n!=='number'||!Number.isFinite(n)||n<0||!Number.isSafeInteger(Math.round(n*100))||
     Math.abs(n*100-Math.round(n*100))>1e-5)throw new Error('INVALID_PAYMENT_AMOUNT');
  return Math.round(n*100);
};

function acceptedOrdinaryInput(facts, command) {
  const {record, payments}=facts;
  if(!record?.id||!key(record.person?.key)||!facts.version||!key(command?.requestId))
    throw new Error('PAYMENT_FACTS_UNAVAILABLE');
  if(record.status==='cancelled'||rows(facts.recordEvents).some(e=>e.data?.type==='cancelled'))throw new Error('PAYMENT_CANCELLED');
  // Migration is incremental. Non-cash sources, prior payment/refund facts,
  // programmes and stock posting keep their existing routes for now.
  if(!Array.isArray(payments)||payments.length||record.loyaltyProgram||rows(facts.programs).length||
     rows(record.consumableTemplates).length||rows(record.products).length||rows(command.depositAllocations).length||
     cents(command.personalAccountAmount??0)||command.finalizeDebt===true||facts.unhandledPriceCondition)
    throw new Error('PAYMENT_SCENARIO_NOT_MIGRATED');
}

function allocationFacts(allocations,wallets){
  const walletById=new Map(rows(wallets).map(w=>[key(w.id),w]));
  const seen=new Set(),result=[];
  for(const candidate of rows(allocations)){
    const walletId=key(candidate.walletId),wallet=walletById.get(walletId);
    const amount=cents(candidate.amount);
    if(!wallet||wallet.archivedAt||wallet.deletedAt||wallet.active===false||seen.has(walletId)||!amount)
      throw new Error('PAYMENT_WALLET_INVALID');
    seen.add(walletId);
    result.push({walletId,walletName:key(wallet.name),amount:amount/100});
  }
  if(!result.length)throw new Error('PAYMENT_WALLET_INVALID');
  return result;
}

function accountingFacts(operationId, allocations, tips, settlement) {
  let remainingTips=tips;
  const byWallet=allocations.map(a=>({a,service:cents(a.amount),tips:0}));
  // Existing rule: tips draw from the system cash wallet before the others.
  for(const row of [...byWallet.filter(x=>x.a.walletId==='cash'),...byWallet.filter(x=>x.a.walletId!=='cash').reverse()]){
    row.tips=Math.min(row.service,remainingTips);
    row.service-=row.tips;
    remainingTips-=row.tips;
  }
  if(remainingTips)throw new Error('INVALID_PAYMENT_ALLOCATION');
  const entries=[];
  const parts=[];
  const seen=new Map();
  const positions=settlement.items.map(item=>{
    const id=key(item.sourceId),name=key(item.name);
    if(!id||!name||item.sourceType!=='procedure')throw new Error('PAYMENT_FACTS_UNAVAILABLE');
    const k=JSON.stringify(['procedure',id]);
    const n=seen.get(k)||0;
    seen.set(k,n+1);
    return { positionId:id,positionName:name,positionType:'procedure',
      positionKey:JSON.stringify(['procedure',id,n]),left:cents(item.planAmount) };
  });
  const put=(entry,wallet,component,position,amount)=>parts.push({
    id:JSON.stringify([operationId,parts.length]),sourceKind:'wallet',sourceId:wallet.walletId,
    sourceName:wallet.walletName,entryId:entry.entryId,component,route:entry.economicType,
    positionId:position?.positionId||'',positionName:position?.positionName||'',
    positionKey:position?.positionKey||'',positionType:'procedure',amount:amount/100,
  });
  for(const {a,service,tips:tip} of byWallet){
    if(service){
      const entry={entryId:operationId+'-entry-'+entries.length,walletId:a.walletId,walletName:a.walletName,
        direction:'IN',economicType:'SERVICE_REVENUE',component:'service',amount:service/100};
      entries.push(entry);
      let left=service;
      for(const position of positions){
        const used=Math.min(position.left,left);
        if(used){put(entry,a,'position',position,used);left-=used;position.left-=used;}
        if(!left)break;
      }
      if(left)throw new Error('INVALID_PAYMENT_ALLOCATION');
    }
    if(tip){
      const entry={entryId:operationId+'-entry-'+entries.length,walletId:a.walletId,walletName:a.walletName,
        direction:'IN',economicType:'TIPS',component:'tips',amount:tip/100};
      entries.push(entry);put(entry,a,'tips',null,tip);
    }
  }
  if(positions.some(p=>p.left))throw new Error('INVALID_PAYMENT_ALLOCATION');
  return {entries,parts};
}


export function previewJournalCashPayment(facts,{now=new Date()}={}){
  acceptedOrdinaryInput(facts,{requestId:'preview-check'});
  const {record}=facts;
  const deleted=new Set(rows(facts.deletedWalletIds).map(key));
  if(!rows(facts.wallets).some(w=>key(w.id)&&!deleted.has(key(w.id))&&!w.archivedAt&&!w.deletedAt&&w.active!==false))
    throw new Error('PAYMENT_SCENARIO_NOT_MIGRATED');
  const saved=new Map(rows(facts.settlement?.items).map(p=>[p.sourceType+':'+p.sourceId,p]));
  const items=recordSettlementItems(record).map(item=>{
    const s=saved.get(item.sourceType+':'+item.sourceId);
    if(cents(s?.pricePercent??0))throw new Error('PAYMENT_SCENARIO_NOT_MIGRATED');
    return {...item,pricePercent:0,...(s?{price:s.price,correctionMode:s.correctionMode,
      correctionPercent:s.correctionPercent,correctionMoney:s.correctionMoney}:{})};
  });
  if(!items.length)throw new Error('PAYMENT_FACTS_UNAVAILABLE');
  const settlement=calculateSettlement(items);
  const payment=planJournalPayment({record,settlement,payment:{paidTotal:0},timeZone:facts.timeZone,now});
  if(payment.timing!=='settlement'||payment.problem||payment.total<=0)throw new Error('PAYMENT_SCENARIO_NOT_MIGRATED');

  return {record,settlement,payment};
}
/** Ordinary, first, full cash settlement. Reads and writes are injected by
 * the server; no UI-supplied prices, timestamps, categories or facts. */
export function prepareJournalCashPayment(facts,command,{operationId,now=new Date()}={}){
  acceptedOrdinaryInput(facts,command);
  if(!key(operationId))throw new Error('PAYMENT_FACTS_UNAVAILABLE');
  const {record,settlement,payment}=previewJournalCashPayment(facts,{now});
  const due=cents(payment.total);
  const deleted=new Set(rows(facts.deletedWalletIds).map(key));
  const allocations=allocationFacts(command.allocations,rows(facts.wallets).filter(w=>!deleted.has(key(w.id))));
  const tips=cents(command.tips??0);
  const cash=allocations.reduce((n,a)=>n+cents(a.amount),0);
  if(cash!==due+tips||cents(command.serviceAmount??payment.total)!==due)throw new Error('PAYMENT_AMOUNT_CHANGED');
  const {entries,parts}=accountingFacts(operationId,allocations,tips,settlement);
  return {recordId:record.id,version:facts.version,requestId:command.requestId,operationId,occurredAt:now.toISOString(),
    settlement,entries,data:{workplace:key(facts.workplace?.name),person:record.person,allocations,
      depositAllocations:[],personalAccountAmount:0,priceCondition:null,depositDiscount:null,
      paymentTiming:'settlement',visitDate:key(record.date).slice(0,10),cashTotal:cash/100,
      cashServiceAmount:due/100,total:cash/100,serviceAmount:due/100,tips:tips/100,settlement,
      positionMovements:parts}};
}
