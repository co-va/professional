import { apiRequest } from '../auth.js';

const pending=new Map();
const errorForStatus=(status)=>status===409
  ? 'Платёж или запись изменились. Обновите Журнал.'
  : 'Сервер Professional не подтвердил оплату. Повторите сохранение, не создавая новый платёж.';

/** Only enabled in an explicitly connected Professional runtime. Never fall
 * back after POST, even on timeout: the original request may have committed. */
export async function tryProfessionalJournalCash(recordId,{allocations,serviceAmount,tips,expectedDue,finalizeDebt}={}){
  if(globalThis.__PROFESSIONAL_JOURNAL_CASH__!==true)return null;
  const path='/professional/finance/journal-cash/'+encodeURIComponent(String(recordId||''));
  const input={allocations:allocations.map(({walletId,amount})=>({walletId,amount})),serviceAmount,tips,expectedDue,finalizeDebt};
  const fingerprint=JSON.stringify(input);
  let current=pending.get(recordId);
  if(current&&current.fingerprint!==fingerprint)
    throw new Error('Сначала подтвердите результат предыдущей оплаты в Журнале.');
  if(!current){
    const quote=await apiRequest(path,{timeoutMs:8000});
    if(quote.status===404)return null;
    if(!quote.ok)throw new Error(errorForStatus(quote.status));
    const estimate=await quote.json();
    if(estimate.available!==true||Number.isFinite(expectedDue)&&Math.round(100*estimate.due)!==Math.round(100*expectedDue))
      throw new Error('Сумма к оплате изменилась. Откройте оплату заново.');
    current={fingerprint,requestId:crypto.randomUUID()};
    pending.set(recordId,current);
  }
  const response=await apiRequest(path,{method:'POST',timeoutMs:16000,
    body:JSON.stringify({...input,requestId:current.requestId})});
  if(!response.ok)throw new Error(errorForStatus(response.status));
  const result=await response.json();
  if(!result?.operationId||!Number.isFinite(result.due)||result.due<0)throw new Error(errorForStatus(502));
  return {operationId:result.operationId,due:result.due,finish:()=>{if(pending.get(recordId)===current)pending.delete(recordId);}};
}

if(typeof window!=='undefined')window.addEventListener('professional:auth-logout',()=>pending.clear());
