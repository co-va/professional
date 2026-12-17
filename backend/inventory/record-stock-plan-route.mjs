import {planRecordConsumption,planServiceGroupExpenses} from './record-consumption.mjs';
import {planRecordSaleReversal} from './record-sale.mjs';

const text=value=>String(value??'').trim();
const arr=value=>Array.isArray(value)?value:[];
function salePhase(facts){
  const events=arr(facts.events).slice().sort((a,b)=>text(a?.at).localeCompare(text(b?.at)));
  const record=facts.record;
  let cancelled=['Отменил','Удалена'].includes(text(record.historicalAction));
  let noShow=text(record.historicalVisit)==='Не пришёл';
  for(const event of events){
    const type=text(event?.type);
    if(type==='cancelled')cancelled=true;
    if(type==='no-show')noShow=true;
    if(type==='arrived'||type==='attendance-cleared')noShow=false;
  }
  if(cancelled||noShow)throw Error('Посещение не состоялось.');
  const money=value=>Math.round(Math.max(0,Number(String(value??'').replace(',','.'))||0)*100)/100;
  const paid=money(arr(facts.payments).reduce((sum,p)=>sum+(p.kind==='refund'?-1:1)*money(p.serviceAmount),0));
  const settled=facts.settlement!==null&&money(money(facts.settlement?.planTotal)-paid)<=0.009;
  return record.consumablesPosted===true||settled&&(paid>0||events.some(event=>text(event?.type)==='completed'))?'posted':'draft';
}

function send(res,status,value){
  res.setHeader('Cache-Control','private, no-store');
  res.setHeader('Content-Type','application/json; charset=utf-8');
  res.writeHead(status).end(JSON.stringify(value));
  return true;
}

/** Pure RPC. This endpoint neither reads Core nor changes anything; an
 * unauthenticated caller can only compute with facts they supply themselves.
 * Core accepts a plan only when fetching it directly over its fixed HTTPS origin. */
export function createRecordStockPlanHandler(){
  return async(req,res)=>{
    if(req.url!=='/inventory/record-stock-plan')return false;
    if(req.method!=='POST'){res.setHeader('Allow','POST');return send(res,405,{message:'Метод не поддерживается.'});}
    if(!/^application\/json(?:;|$)/i.test(req.headers['content-type']??''))return send(res,400,{message:'Некорректный запрос склада.'});
    try{
      const data=[];let size=0;
      for await(const part of req){
        if((size+=part.length)>5_000_000)throw Error('Складской документ слишком большой.');
        data.push(part);
      }
      const {intent,facts,input}=JSON.parse(Buffer.concat(data).toString('utf8'));
      if(!['save','post','delete','group-prices'].includes(intent)||typeof facts?.record?.id!=='string'||
        !/^[a-f0-9]{64}$/.test(facts.stockVersion??'')||!Array.isArray(facts.items)||
        !Array.isArray(facts.events)||!Array.isArray(facts.payments)||!Array.isArray(facts.movements))
        throw Error('Некорректный запрос склада.');
      if(intent==='group-prices'){
        return send(res,200,{recordId:facts.record.id,stockVersion:facts.stockVersion,
          consumptionGroupExpenses:planServiceGroupExpenses(facts,arr(facts.record.consumableTemplates),'posted')});
      }
      if(intent==='delete'){
        return send(res,200,{...planRecordConsumption(facts,{}, {phase:'reverse'}),saleReturn:planRecordSaleReversal(facts)});
      }
      if(intent==='post'){
        return send(res,200,planRecordConsumption(facts,{templates:facts.record.consumableTemplates},{phase:'posted'}));
      }
      return send(res,200,planRecordConsumption(facts,input,{phase:salePhase(facts)}));
    }catch(error){return send(res,400,{message:error instanceof Error?error.message:'Некорректный запрос склада.'});}
  };
}
