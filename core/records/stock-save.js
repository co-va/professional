import { apiRequest } from '../auth.js';

/** The isolated/approved Professional cutover uses the same UI and makes
 * exactly one request. A failed write never falls back to another owner. */
export const professionalRecordStockEnabled=()=>globalThis.__PROFESSIONAL_RECORD_STOCK__===true;

export function saveRecordStock(recordId, input, {
  request=apiRequest,professional=professionalRecordStockEnabled(),
}={}){
  const prefix=professional?'/professional/inventory/records/':'/business-state/records/';
  return request(prefix+encodeURIComponent(recordId)+'/consumables',{
    method:'PUT',body:JSON.stringify(input),timeoutMs:60000,
  });
}

export async function saveRecordProducts(recordId,products,{request=apiRequest}={}){
  const response=await request('/professional/inventory/records/'+encodeURIComponent(recordId)+'/products',{
    method:'PUT',body:JSON.stringify({products}),timeoutMs:60000,
  });
  const result=await response.json().catch(()=>({}));
  if(!response.ok)throw Error(typeof result.message==='string'?result.message:'Не удалось сохранить продажу.');
  if(result.recordId!==String(recordId)||!Array.isArray(result.products))
    throw Error('Не удалось подтвердить сохранение продажи.');
  return result;
}
