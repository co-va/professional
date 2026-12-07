import { getAuthToken, apiRequest } from '../auth.js';

const pending=new Map();
let discovery=null;
const previewHost='professional-volokovykh.msk1.amvera.tech';

async function acceptsProfessionalCash(){
  if(globalThis.__PROFESSIONAL_JOURNAL_CASH__===true)return true;
  if(globalThis.location?.hostname!==previewHost)return false;
  const token=getAuthToken();
  if(!token)return false;
  if(discovery?.token===token)return discovery.result;
  const result=apiRequest('/professional/finance/journal-cash/__capability',{timeoutMs:5000})
    .then(async response=>response.ok&&(await response.json()).available===true)
    .catch(()=>false);
  discovery={token,result};
  return result;
}
const errorForStatus=(status)=>status===409
  ? 'Платёж или запись изменились. Обновите Журнал.'
  : 'Сервер Professional не подтвердил оплату. Повторите сохранение, не создавая новый платёж.';

/** Never fall back after POST, even on timeout: the original request may
 * have committed. An explicit GET can decline unsupported legacy cases. */
async function perform(path,input,checkQuote){
  if(!await acceptsProfessionalCash())return null;
  const fingerprint=JSON.stringify(input);
  let current=pending.get(path);
  if(current&&current.fingerprint!==fingerprint)
    throw new Error('Сначала подтвердите результат предыдущей операции в Журнале.');
  if(!current){
    const quote=await apiRequest(path,{timeoutMs:8000});
    if(quote.status===404){
      const failure=await quote.json().catch(()=>null);
      if(failure?.code==='PAYMENT_SCENARIO_NOT_MIGRATED')return null;
    }
    if(!quote.ok)throw new Error(errorForStatus(quote.status));
    const estimate=await quote.json();
    if(estimate.available!==true||!checkQuote(estimate))
      throw new Error('Сумма изменилась. Откройте платёж заново.');
    current={fingerprint,requestId:crypto.randomUUID()};
    pending.set(path,current);
  }
  const response=await apiRequest(path,{method:'POST',timeoutMs:16000,
    body:JSON.stringify({...input,requestId:current.requestId})});
  if(!response.ok)throw new Error(errorForStatus(response.status));
  const result=await response.json();
  if(!result?.operationId||!Number.isFinite(result.due)||result.due<0)throw new Error(errorForStatus(502));
  return {operationId:result.operationId,due:result.due,finish:()=>{if(pending.get(path)===current)pending.delete(path);}};
}

export async function tryProfessionalJournalCash(recordId,{allocations,serviceAmount,tips,expectedDue,finalizeDebt,paymentTiming}={}){
  const path='/professional/finance/journal-cash/'+encodeURIComponent(String(recordId||''));
  const input={allocations:allocations.map(({walletId,amount})=>({walletId,amount})),serviceAmount,tips,expectedDue,finalizeDebt,paymentTiming};
  return perform(path,input,estimate=>!Number.isFinite(expectedDue)||Math.round(100*estimate.due)===Math.round(100*expectedDue));
}

export async function tryProfessionalJournalCashRefund(recordId,paymentId,{amount,walletId,occurredAt,reason}={}){
  if(!recordId||!paymentId||!Number.isFinite(Number(amount))||Number(amount)<=0)return null;
  const path='/professional/finance/journal-cash/'+encodeURIComponent(String(recordId))+'/refunds/'+encodeURIComponent(String(paymentId));
  return perform(path,{amount,walletId,occurredAt,reason},estimate=>Math.round(Number(amount)*100)<=Math.round(estimate.remaining*100));
}

if(typeof window!=='undefined')window.addEventListener('professional:auth-logout',()=>{pending.clear();discovery=null;});
