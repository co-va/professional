import { createHash } from 'node:crypto';
import { planRecordConsumption } from '../inventory/record-consumption.mjs';
import { prepareJournalCashRefund, previewJournalCashRefund } from '../../professional/finance/cash-refund-command.js';
import { prepareJournalCashPayment, previewJournalCashPayment } from '../../professional/finance/cash-payment-command.js';

const route=/^\/finance\/journal-cash\/([a-zA-Z0-9_-]{1,160})(?:\/refunds\/([a-zA-Z0-9_%:-]{1,180}))?$/;
const uuid=/^[a-zA-Z0-9][a-zA-Z0-9_-]{9,127}$/;
const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const keys=new Set(['requestId','allocations','serviceAmount','tips','depositAllocations','personalAccountAmount','finalizeDebt','expectedDue','paymentTiming']);

function reply(res,status,body){
  res.setHeader('Cache-Control','private, no-store');
  res.setHeader('Content-Type','application/json; charset=utf-8');
  res.writeHead(status).end(JSON.stringify(body));
  return true;
}

async function choice(req,originalOperationId){
  if(!/^application\/json(?:;|$)/i.test(req.headers['content-type']??''))throw new Error('INVALID_PAYMENT_INPUT');
  let length=0;
  let chunks=[];
  for await (const chunk of req){
    if((length+=chunk.length)>8192)throw new Error('INVALID_PAYMENT_INPUT');
    chunks.push(chunk);
  }
  let raw;
  try {raw=JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{throw new Error('INVALID_PAYMENT_INPUT');}
  if(originalOperationId){
    const refundKeys=new Set(['requestId','amount','walletId','occurredAt','reason','finalizeDebt']);
    if(!raw||Array.isArray(raw)||typeof raw!=='object'||Object.keys(raw).some(k=>!refundKeys.has(k))||
       typeof raw.requestId!=='string'||!uuid.test(raw.requestId))
      throw new Error('INVALID_PAYMENT_INPUT');
    return {...raw,originalOperationId};
  }
  if(!raw||Array.isArray(raw)||typeof raw!=='object'||Object.keys(raw).some(k=>!keys.has(k))||
     typeof raw.requestId!=='string'||!uuid.test(raw.requestId)||!Array.isArray(raw.allocations)||
     (raw.paymentTiming!=null&&!['prepayment','settlement'].includes(raw.paymentTiming)))
    throw new Error('INVALID_PAYMENT_INPUT');
  return {
    requestId:raw.requestId,
    ...(raw.paymentTiming==null?{}:{paymentTiming:raw.paymentTiming}),
    allocations:raw.allocations.map(item=>({walletId:String(item?.walletId||''),amount:item?.amount})),
    serviceAmount:raw.serviceAmount,expectedDue:raw.expectedDue,tips:raw.tips??0,depositAllocations:raw.depositAllocations??[],
    personalAccountAmount:raw.personalAccountAmount??0,finalizeDebt:raw.finalizeDebt??false,
  };
}

export function createJournalCashHandler({journalCashStore:store,clock=()=>new Date()}={}){
  if(!store||typeof store.facts!=='function'||typeof store.commit!=='function')return async()=>false;
  return async function journalCash(req,res){
    if(req.url==='/finance/journal-cash/__capability'){
      if(req.method!=='GET')return reply(res,405,{code:'METHOD_NOT_ALLOWED'});
      if(typeof req.headers.authorization!=='string'||!/^Bearer [^\s]+$/.test(req.headers.authorization))
        return reply(res,401,{code:'UNAUTHORIZED'});
      return reply(res,200,{available:true});
    }
    const match=route.exec(req.url||'');
    if(!match)return false;
    if(!['GET','POST'].includes(req.method))return reply(res,405,{code:'METHOD_NOT_ALLOWED'});
    const authorization=req.headers.authorization;
    if(typeof authorization!=='string'||!/^Bearer [^\s]+$/.test(authorization))return reply(res,401,{code:'UNAUTHORIZED'});
    const recordId=match[1];
    let originalOperationId;
    if(match[2]){
      try{originalOperationId=decodeURIComponent(match[2]);}catch{return reply(res,400,{code:'INVALID_PAYMENT_INPUT'});}
      if(!/^[a-zA-Z0-9_:-]{1,160}$/.test(originalOperationId))return reply(res,400,{code:'INVALID_PAYMENT_INPUT'});
    }
    try{
      const input=req.method==='POST'?await choice(req,originalOperationId):null;
      const rawFacts=await store.facts({authorization,recordId});
      const facts=rawFacts&&{...rawFacts,stockPostingAvailable:
        rawFacts.stockPostingAvailable===true&&typeof store.recordStockFacts==='function'};
      if(!facts||facts.record?.id!==recordId||!facts.tenantId)return reply(res,404,{code:'RECORD_NOT_FOUND'});
      if(!input){
        if(originalOperationId){
          const {remaining}=previewJournalCashRefund(facts,originalOperationId);
          return reply(res,200,{available:true,remaining});
        }
        const {payment}=previewJournalCashPayment(facts,{now:clock()});
        return reply(res,200,{available:true,due:payment.total});
      }
      const operationId=(originalOperationId?'professional-cash-refund:':'professional-cash:')+
        digest(originalOperationId?[facts.tenantId,recordId,originalOperationId,input.requestId]:
          [facts.tenantId,recordId,input.requestId]);
      const intent=digest(input);
      const existing=facts.payments?.find(e=>e.operationId===operationId);
      if(existing){
        const stored=existing.data?.professionalWrite;
        if(stored?.intent!==intent||stored?.requestId!==input.requestId||existing.status!=='completed')
          return reply(res,409,{code:'PAYMENT_REQUEST_CONFLICT'});
        return reply(res,200,{operationId,replayed:true,due:stored.due});
      }
      const plan={...(originalOperationId?prepareJournalCashRefund(facts,input,{operationId}):
        prepareJournalCashPayment(facts,input,{operationId,now:clock()})),intent};
      const recipe=facts.record.consumableTemplates;
      if(!originalOperationId&&plan.data.paymentTiming==='settlement'&&plan.dueAfter===0&&Array.isArray(recipe)&&recipe.length){
        const stock=await store.recordStockFacts({authorization,recordId,itemIds:[]});
        if(stock?.record?.id!==recordId||!Array.isArray(stock.record.consumableTemplates))
          throw new Error('PAYMENT_FACTS_CHANGED');
        // Core checks both revisions before writing cash and warehouse changes.
        // Never plan using a stale recipe returned by the first read.
        const stockPlan=planRecordConsumption(stock,{templates:stock.record.consumableTemplates},{phase:'posted'});
        plan.stockPlan=stockPlan;
      }
      const saved=await store.commit({authorization,recordId,plan});
      if(saved?.operationId!==operationId)return reply(res,502,{code:'PAYMENT_RESULT_UNAVAILABLE'});
      return reply(res,200,{operationId,replayed:saved.replayed===true,due:saved.due});
    }catch(error){
      if(error?.message==='INVALID_PAYMENT_INPUT')return reply(res,400,{code:'INVALID_PAYMENT_INPUT'});
      if([401,403,404].includes(error?.status))return reply(res,error.status,{code:'PAYMENT_ACCESS_DENIED'});
      if(error?.status===409||/^(PAYMENT_|INVALID_PAYMENT_)/.test(error?.message??'')){
        if(req.method==='GET'&&error?.message==='PAYMENT_SCENARIO_NOT_MIGRATED')return reply(res,404,{code:'PAYMENT_SCENARIO_NOT_MIGRATED'});
        return reply(res,409,{code:error.message?.startsWith('PAYMENT_')?error.message:'PAYMENT_CONFLICT'});
      }
      return reply(res,502,{code:'PAYMENT_SERVICE_UNAVAILABLE'});
    }
  };
}
