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

