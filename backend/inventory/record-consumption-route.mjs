import { planUnpaidRecordSale } from './record-sale-edit.mjs';
import { planRecordSaleReversal } from './record-sale.mjs';
import { planRecordConsumption } from './record-consumption.mjs';

const path=/^\/(?:inventory\/)?records\/([a-zA-Z0-9_-]{1,160})(\/(?:consumables|products|payment-with-stock))?$/;
const arr=value=>Array.isArray(value)?value:[];
const txt=value=>String(value??'').trim();
const money=value=>Math.round(Math.max(0,Number(String(value??'').replace(',','.'))||0)*100)/100;

function postingPhase(facts) {
  const record=facts.record,events=arr(facts.events).slice().sort((a,b)=>txt(a?.at).localeCompare(txt(b?.at)));
  let cancelled=['Отменил','Удалена'].includes(txt(record.historicalAction));
  let noShow=txt(record.historicalVisit)==='Не пришёл';
  for(const event of events){
    const type=txt(event?.type);
    if(type==='cancelled')cancelled=true;
    if(type==='no-show')noShow=true;
    if(type==='arrived'||type==='attendance-cleared')noShow=false;
  }
  if(cancelled||noShow)throw Error('Посещение не состоялось.');
  const paid=Math.max(0,money(arr(facts.payments).reduce((sum,p)=>sum+(p.kind==='refund'?-1:1)*money(p.serviceAmount),0)));
  const settled=facts.settlement!==null&&money(money(facts.settlement.planTotal)-paid)<=0.009;
  return record.consumablesPosted===true||settled&&(paid>0||events.some(event=>txt(event?.type)==='completed'))?'posted':'draft';
}

function reply(res,status,data){
  res.setHeader('Cache-Control','private, no-store');
  res.setHeader('Content-Type','application/json; charset=utf-8');
  res.writeHead(status).end(JSON.stringify(data));
  return true;
}

async function parseJson(req) {
  if(!/^application\/json(?:;|$)/i.test(req.headers['content-type']??''))throw Error('Неверные данные расхода.');
  const chunks=[];let size=0;
  for await(const chunk of req){
    if((size+=chunk.length)>200000)throw Error('Таблица расхода слишком большая.');
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

async function parseInput(req) {
  const input=await parseJson(req);
  if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).some(k=>!['templates','note'].includes(k))||!Array.isArray(input.templates))
    throw Error('Некорректный шаблон расхода.');
  const itemIds=[...new Set(input.templates.flatMap(t=>arr(t?.groups).flatMap(g=>arr(g?.items).map(i=>txt(i?.itemId)))).filter(Boolean))].sort();
  if(itemIds.length>1200||itemIds.some(id=>id.length>200))throw Error('Некорректные складские позиции.');
  return {input,itemIds};
}

export function createRecordConsumptionHandler({journalCashStore:store}={}) {
  return async(req,res)=>{
    const match=path.exec(req.url??'');
    if(!match)return false;
    const deleting=!match[2], selling=match[2]==='/products', paying=match[2]==='/payment-with-stock';
    if(deleting&&req.method!=='DELETE')return false;
    const method=paying?'POST':'PUT';
    if(!deleting&&req.method!==method){res.setHeader('Allow',method);return reply(res,405,{message:'Метод не поддерживается.'});}
    if(!/^Bearer [^\s]+$/.test(req.headers.authorization??''))return reply(res,401,{message:'Требуется авторизация.'});
    if(paying){
      if(!store?.recordStockFacts||!store?.legacyPaymentWithStock)return reply(res,503,{message:'Сохранение оплаты недоступно.'});
      const recordId=match[1],authorization=req.headers.authorization;
      let payment;
      try{
        payment=await parseJson(req);
        if(payment?.source?.type!=='record'||payment?.source?.id!==recordId)throw Error('Неверная запись оплаты.');
      }catch{return reply(res,400,{message:'Некорректная оплата записи.'});}
      try{
        const facts=await store.recordStockFacts({authorization,recordId,itemIds:[]});
        if(facts?.record?.id!==recordId)throw Error('INCOMPLETE_STOCK_FACTS');
        let stockPlan=null;
        if(payment.paymentTiming!=='prepayment'&&facts.record.consumableTemplates?.length){
          // The existing finance transaction decides if funds close the
          // charge. It may discard this plan for a partial or historic
          // payment, but may never compute another warehouse plan.
          try{stockPlan=planRecordConsumption(facts,{templates:facts.record.consumableTemplates},{phase:'posted'});}
          catch{stockPlan=null;}
        }
        const result=await store.legacyPaymentWithStock({authorization,recordId,payment,stockPlan});
        return reply(res,200,result);
      }catch(error){
        const status=[400,401,403,404,409].includes(error.status)?error.status:502;
        return reply(res,status,{message:error.detail|| (status===409?'Расход или запись изменились. Обновите Журнал.':'Не удалось сохранить оплату.')});
      }
    }
    if(selling){
      if(!store?.recordStockFacts||!store?.commitRecordStock)return reply(res,503,{message:'Сохранение продажи недоступно.'});
      const recordId=match[1],authorization=req.headers.authorization;
      let products,itemIds;
      try{
        const input=await parseJson(req);
        if(!Array.isArray(input?.products)||input.products.length>100)throw Error('Некорректная продажа.');
        products=input.products;
        itemIds=[...new Set(products.map(row=>txt(row?.inventoryItemId)).filter(Boolean))].sort();
        if(itemIds.some(id=>id.length>200))throw Error('Некорректный артикул.');
      }catch{return reply(res,400,{message:'Некорректная продажа.'});}
      try{
        const facts=await store.recordStockFacts({authorization,recordId,itemIds,saleEdit:true});
        if(facts?.record?.id!==recordId||!Object.hasOwn(facts,'saleSettlement')||!Array.isArray(facts.saleStockBalances))
          throw Error('INCOMPLETE_STOCK_FACTS');
        let plan;
        try{plan=planUnpaidRecordSale(facts,products);}
        catch(error){return reply(res,409,{message:error.message});}
        const saved=await store.commitRecordStock({authorization,recordId,itemIds,plan,saleEdit:true});
        if(saved?.recordId!==recordId||!saved.saleEdit)throw Error('INVALID_STOCK_RECEIPT');
        return reply(res,200,{recordId,...saved.saleEdit});
      }catch(error){
        const status=[401,403,404,409].includes(error.status)?error.status:502;
        return reply(res,status,{message:status===409?'Склад или запись изменились. Обновите Журнал.':'Не удалось сохранить продажу.'});
      }
    }
    if(deleting){
      if(!store?.recordStockFacts||!store?.deleteRecordStock)return reply(res,503,{message:'Удаление записи недоступно.'});
      const recordId=match[1],authorization=req.headers.authorization;
      try{
        const facts=await store.recordStockFacts({authorization,recordId,itemIds:[]});
        if(facts?.record?.id!==recordId||!Array.isArray(facts.salesMovements))throw Error('INCOMPLETE_STOCK_FACTS');
        let plan;
        try{plan={...planRecordConsumption(facts,{}, {phase:'reverse'}),saleReturn:planRecordSaleReversal(facts)};}
        catch(error){return reply(res,409,{message:error.message});}
        const saved=await store.deleteRecordStock({authorization,recordId,plan});
        if(typeof saved?.deleted!=='number')throw Error('INVALID_STOCK_RECEIPT');
        return reply(res,200,saved);
      }catch(error){
        const status=[401,403,404,409].includes(error.status)?error.status:502;
        return reply(res,status,{message:status===409?'Склад или запись изменились. Обновите Журнал.':'Не удалось удалить запись.'});
      }
    }
    if(!store?.recordStockFacts||!store?.commitRecordStock)return reply(res,503,{message:'Сохранение расхода недоступно.'});
    let parsed;
    try{parsed=await parseInput(req);}catch{return reply(res,400,{message:'Некорректный шаблон расхода.'});}
    const {input,itemIds}=parsed,recordId=match[1],authorization=req.headers.authorization;
    try{
      const facts=await store.recordStockFacts({authorization,recordId,itemIds});
      if(facts?.record?.id!==recordId||!Array.isArray(facts.payments)||!Object.hasOwn(facts,'settlement'))throw Error('INCOMPLETE_STOCK_FACTS');
      let plan;
      try{plan=planRecordConsumption(facts,input,{phase:postingPhase(facts)});}
      catch(error){return reply(res,400,{message:error.message});}
      const saved=await store.commitRecordStock({authorization,recordId,itemIds,plan});
      if(saved?.recordId!==recordId||!saved.recipe)throw Error('INVALID_STOCK_RECEIPT');
      return reply(res,200,{recordId,...saved.recipe});
    }catch(error){
      const status=[401,403,404,409].includes(error.status)?error.status:502;
      return reply(res,status,{message:status===409?'Склад или запись изменились. Обновите Журнал.':'Не удалось сохранить расход.'});
    }
  };
}
