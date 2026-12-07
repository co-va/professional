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
  // Reserved sources retain their incumbent protocols. A visit with a recipe
  // requires the same atomic stock writer as the payment bridge.
  if(!Array.isArray(payments)||record.loyaltyProgram||rows(facts.programs).length||
     rows(record.consumableTemplates).length&&facts.stockPostingAvailable!==true||rows(record.products).length&&facts.stockPostingAvailable!==true||rows(command.depositAllocations).length||
     cents(command.personalAccountAmount??0)||facts.unhandledPriceCondition)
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

function accountingFacts(operationId, allocations, tips, positions, serviceType) {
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
  const tipType=positions.some(position=>position.positionType==='procedure')?'procedure':'product';
  const positionRoute=(entry,component,position)=>component==='tips'
    ?(tipType==='product'?'PRODUCT_TIPS':entry.economicType)
    :(position.positionType==='product'?'PRODUCT_REVENUE':entry.economicType);
  const put=(entry,wallet,component,position,amount)=>parts.push({
    id:JSON.stringify([operationId,parts.length]),sourceKind:'wallet',sourceId:wallet.walletId,
    sourceName:wallet.walletName,entryId:entry.entryId,component,route:positionRoute(entry,component,position),
    positionId:position?.positionId||'',positionName:position?.positionName||'',
    positionKey:position?.positionKey||'',positionType:position?.positionType||tipType,amount:amount/100,
  });
  for(const {a,service,tips:tip} of byWallet){
    if(service){
      const entry={entryId:operationId+'-entry-'+entries.length,walletId:a.walletId,walletName:a.walletName,
        direction:'IN',economicType:serviceType,component:'service',amount:service/100};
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
  return {entries,parts};
}



function remainingPositions(settlement, payments){
  const seen=new Map();
  const positions=settlement.items.map(item=>{
    const id=key(item.sourceId),name=key(item.name);
    const type=item.sourceType;
    if(!id||!name||!['procedure','product'].includes(type))throw new Error('PAYMENT_SCENARIO_NOT_MIGRATED');
    const k=JSON.stringify([type,id]);
    const n=seen.get(k)||0;seen.set(k,n+1);
    const capacity=cents(item.planAmount);
    return {positionId:id,positionName:name,positionType:type,
      positionKey:JSON.stringify([type,id,n]),capacity,left:capacity};
  });
  const byKey=new Map(positions.map(row=>[row.positionKey,row]));
  let paid=0;
  for(const operation of payments){
    if(!operation.status)throw new Error('PAYMENT_SCENARIO_NOT_MIGRATED');
    if(operation.status!=='completed')continue;
    const d=operation.data;
    const refund=operation.kind==='refund';
    if((!refund&&operation.kind!=='payment')||!d||rows(d.depositAllocations).length||
       cents(d.personalAccountAmount??0)||cents(d.personalAccountRestored??0)||
       !Array.isArray(d.positionMovements))throw new Error('PAYMENT_SCENARIO_NOT_MIGRATED');
    let subtotal=0;
    for(const part of d.positionMovements){
      if(part.component==='tips')continue;
      const position=byKey.get(part.positionKey);
      if(!position||part.component!=='position'||part.sourceKind!=='wallet')
        throw new Error('PAYMENT_SCENARIO_NOT_MIGRATED');
      const amount=cents(part.amount);
      subtotal+=amount;
      position.left+=refund?amount:-amount;
    }
    if(subtotal!==cents(d.serviceAmount))throw new Error('PAYMENT_SCENARIO_NOT_MIGRATED');
    paid+=refund?-subtotal:subtotal;
  }
  if(paid<0||positions.some(p=>p.left<0||p.left>p.capacity))throw new Error('PAYMENT_SCENARIO_NOT_MIGRATED');
  return {positions,paid,remaining:positions.reduce((n,p)=>n+p.left,0)};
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
  const prior=facts.payments.some(row=>row.status==='completed');
  if(prior&&!facts.settlement)throw new Error('PAYMENT_SCENARIO_NOT_MIGRATED');
  // Historical receipts lock the saved settlement and their position basis.
  const settlement=prior?facts.settlement:calculateSettlement(items);
  if(!rows(settlement.items).length||cents(settlement.pricePercent??0)||
     rows(settlement.items).some(i=>cents(i.pricePercent??0)))throw new Error('PAYMENT_SCENARIO_NOT_MIGRATED');
  const basis=remainingPositions(settlement,facts.payments);
  const payment=planJournalPayment({record,settlement,payment:{paidTotal:basis.paid/100},timeZone:facts.timeZone,now});
  if(cents(payment.total)!==basis.remaining)throw new Error('PAYMENT_SCENARIO_NOT_MIGRATED');
  if(!payment.timing||payment.problem||payment.total<=0)throw new Error('PAYMENT_SCENARIO_NOT_MIGRATED');
  if(payment.prepayment&&(
    ['Отменил','Удалена'].includes(key(record.historicalAction))||
    rows(facts.recordEvents).some(e=>['cancelled','completed'].includes(e.data?.type))
  ))throw new Error('PAYMENT_CANCELLED');

  return {record,settlement,payment,positions:basis.positions};
}
/** Ordinary wallet advance or complete or partial settlement. Reads and writes are injected by
 * the server; no UI-supplied prices, timestamps, categories or facts. */
export function prepareJournalCashPayment(facts,command,{operationId,now=new Date()}={}){
  acceptedOrdinaryInput(facts,command);
  if(!key(operationId))throw new Error('PAYMENT_FACTS_UNAVAILABLE');
  const {record,settlement,payment,positions}=previewJournalCashPayment(facts,{now});
  if((command.paymentTiming??'settlement')!==payment.timing)throw new Error('PAYMENT_TIMING_CHANGED');
  const due=cents(payment.total);
  if(command.expectedDue!=null&&cents(command.expectedDue)!==due)throw new Error('PAYMENT_AMOUNT_CHANGED');
  const deleted=new Set(rows(facts.deletedWalletIds).map(key));
  const allocations=allocationFacts(command.allocations,rows(facts.wallets).filter(w=>!deleted.has(key(w.id))));
  const tips=cents(command.tips??0);
  const cash=allocations.reduce((n,a)=>n+cents(a.amount),0);
  const received=cents(command.serviceAmount??payment.total);
  if(cash!==received+tips||received<=0||received>due)throw new Error('PAYMENT_AMOUNT_CHANGED');
  const dueAfter=due-received;
  if(payment.prepayment&&(tips>0||received>=due||command.finalizeDebt===true))
    throw new Error('PAYMENT_PREPAYMENT_RESTRICTIONS');
  const serviceType=payment.prepayment?'SERVICE_PREPAYMENT':'SERVICE_REVENUE';
  const {entries,parts}=accountingFacts(operationId,allocations,tips,positions,serviceType);
  const debt=!payment.prepayment&&(command.finalizeDebt===true||facts.debt?.id)?{personKey:record.person.key,outstandingAmount:dueAfter/100}:null;
  return {recordId:record.id,version:facts.version,requestId:command.requestId,operationId,occurredAt:now.toISOString(),
    settlement,entries,effects:{debt},dueAfter:dueAfter/100,data:{workplace:key(facts.workplace?.name),person:record.person,allocations,
      depositAllocations:[],personalAccountAmount:0,priceCondition:null,depositDiscount:null,
      paymentTiming:payment.timing,visitDate:key(record.date).slice(0,10),cashTotal:cash/100,
      cashServiceAmount:received/100,total:cash/100,serviceAmount:received/100,tips:tips/100,settlement,
      positionMovements:parts}};
}
