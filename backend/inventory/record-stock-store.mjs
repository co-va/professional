/** The app continues using the old active route unless the deployment
 * has separately opted into this verified owner. Never guess its origin. */
export function createRecordStockStore({
  origin:value=process.env.INTERNAL_PROFESSIONAL_STOCK_ORIGIN,
  key=process.env.INTERNAL_PROFESSIONAL_STOCK_KEY,fetchImpl=fetch,
}={}){
  if(!value||typeof key!=='string'||key.length<32)return undefined;
  const origin=new URL(value);
  const local=['localhost','127.0.0.1','[::1]'].includes(origin.hostname);
  if(origin.username||origin.password||origin.pathname!=='/'||origin.search||origin.hash||
      !(origin.protocol==='https:'||origin.protocol==='http:'&&local))throw Error('INVALID_RECORD_STOCK_ORIGIN');
  async function send(authorization,recordId,action,input){
    const url=new URL('/internal/professional/record-stock/'+encodeURIComponent(recordId)+'/'+action,origin);
    const response=await fetchImpl(url,{method:'POST',signal:AbortSignal.timeout(15000),redirect:'error',cache:'no-store',
      headers:{authorization,'x-professional-stock-key':key,accept:'application/json','content-type':'application/json'},
      body:JSON.stringify(input)});
    if(!response.ok){
      const error=await response.json().catch(()=>({}));
      throw Object.assign(Error('PROFESSIONAL_STOCK_REJECTED'),{status:response.status,detail:typeof error.message==='string'?error.message:''});
    }
    return response.json();
  }
  return {
    recordStockFacts:({authorization,recordId,itemIds})=>send(authorization,recordId,'stock-facts',{itemIds}),
    commitRecordStock:({authorization,recordId,itemIds,plan})=>send(authorization,recordId,'stock-commit',{itemIds,plan}),
    deleteRecordStock:({authorization,recordId,plan})=>send(authorization,recordId,'stock-delete',{plan}),
    legacyPaymentWithStock:({authorization,recordId,payment,stockPlan})=>send(authorization,recordId,'payment-with-stock',{payment,stockPlan}),
  };
}
