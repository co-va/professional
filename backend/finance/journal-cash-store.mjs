/** The bridge is unavailable unless an isolated storage origin is configured. */
export function createJournalCashStore({
  origin:value=process.env.INTERNAL_JOURNAL_CASH_ORIGIN,
  key=process.env.INTERNAL_JOURNAL_CASH_KEY,fetchImpl=fetch,
}={}){
  if(!value||typeof key!=='string'||key.length<32)return undefined;
  const origin=new URL(value);
  const host=origin.hostname.toLowerCase().replace(/\.$/,'');
  const loopback=['localhost','127.0.0.1','[::1]'].includes(host);
  if(origin.username||origin.password||origin.pathname!=='/'||origin.search||origin.hash||
      ['api.va-tools.ru','prof.va-tools.ru'].includes(host)||!(origin.protocol==='https:'||origin.protocol==='http:'&&loopback))
    throw new Error('INVALID_JOURNAL_STORAGE_ORIGIN');
  async function send(method,{authorization,recordId,plan},segment=''){
    const url=new URL('/internal/professional/journal-cash/'+encodeURIComponent(recordId)+segment,origin);
    const response=await fetchImpl(url,{method,signal:AbortSignal.timeout(12000),redirect:'error',cache:'no-store',
      headers:{authorization,'x-professional-journal-key':key,accept:'application/json',
        ...(method==='POST'?{'content-type':'application/json'}:{})},
      ...(method==='POST'?{body:JSON.stringify(plan)}:{})});
    if(!response.ok){
      const error=await response.json().catch(()=>({}));
      throw Object.assign(new Error('JOURNAL_STORAGE_REJECTED'),{status:response.status,detail:typeof error.message==='string'?error.message:''});
    }
    return response.json();
  }
  return {
    facts:v=>send('GET',v),commit:v=>send('POST',v),
    recordStockFacts:({itemIds,saleEdit,...v})=>send('POST',{...v,plan:{itemIds,saleEdit}},'/stock-facts'),
    commitRecordStock:({itemIds,plan,saleEdit,...v})=>send('POST',{...v,plan:{itemIds,plan,saleEdit}},'/stock-commit'),
    legacyPaymentWithStock:({payment,stockPlan,...v})=>send('POST',{...v,plan:{payment,stockPlan}},'/payment-with-stock'),
    deleteRecordStock:({plan,...v})=>send('POST',{...v,plan:{plan}},'/stock-delete'),
  };
}
