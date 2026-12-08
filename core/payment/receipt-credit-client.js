import { apiRequest } from '../auth.js';

function request(operationId, options={}) {
  if (!/^[a-zA-Z0-9_-]{1,160}$/.test(String(operationId))) throw new Error('Платёж недоступен.');
  return apiRequest('/finance/payment-credits/'+encodeURIComponent(operationId),options);
}

export async function paymentCreditChoices(operationId) {
  try {
    const response=await request(operationId);
    if(!response.ok) return [];
    const payload=await response.json();
    if(payload.operationId!==operationId || !Array.isArray(payload.targets)) return [];
    const seen=new Set();
    return payload.targets.filter(option=>{
      const valid=typeof option?.value==='string' && option.value &&
        typeof option?.label==='string' && option.label.trim() && !seen.has(option.value);
      if(valid)seen.add(option.value);
      return valid;
    }).map(({value,label})=>({value,label}));
  } catch { return []; }
}

export async function savePaymentCredit(operationId, choice) {
  const response=await request(operationId,{method:'POST',body:JSON.stringify(choice)});
  if(response.status===409) throw new Error('Платёж или программа изменились. Откройте платёж заново.');
  if(!response.ok) throw new Error('Сервер не подтвердил перевод. Повторите сохранение, не создавая новый платёж.');
  const result=await response.json();
  if (result.operationId!==operationId) throw new Error('Сервер не подтвердил перевод.');
  return result;
}
