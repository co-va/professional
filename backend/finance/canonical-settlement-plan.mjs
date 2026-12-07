import { clampFinancialPercent, calculateSettlement, financialMoney, repriceSettlement } from '../../core/finance/rules.js';

export function planCanonicalFinanceSettlement(value) {
  if (!Array.isArray(value.items) || !value.items.length) throw new Error('У оплаты отсутствует расчёт');
  const items = value.items.map(item => {
    const price = financialMoney(item.price);
    return {
      sourceType: item.kind || 'procedure',
      sourceId: item.ref,
      price,
      correctionMode: ['percent','money','none'].includes(item.correctionMode) ? item.correctionMode : 'none',
      correctionPercent: item.correctionPercent,
      correctionMoney: Math.min(price, financialMoney(item.correctionMoney)),
    };
  });
  const result = calculateSettlement(items, { pricePercent: value.pricePercent });
  return { ...result, items: result.items.map(({ sourceId, sourceType, name, ...item }) => ({ ref:sourceId, ...item })) };
}

export function planFinanceRepricing(value) {
  const shape = (item) => ({
    sourceType:item.kind, sourceId:item.matchId, price:item.price, cost:item.cost,
    correctionMode:item.correctionMode, correctionPercent:item.correctionPercent,
    correctionMoney:item.correctionMoney, pricePercent:item.pricePercent,
  });
  const input=(value.items??[]).map(shape);
  const old=value.previous?{
    pricePercent:value.previous.pricePercent,
    planTotal:value.previous.planTotal,
    items:(value.previous.items??[]).map(shape),
  }:null;
  const result=value.mode==='reprice'
    ? repriceSettlement(input,old,{ pricePercent:value.pricePercent })
    : calculateSettlement(input,{ pricePercent:value.pricePercent });
  return { ...result, items:result.items.map(({ sourceId, sourceType, name, ...item },index)=>({ ref:value.items[index].ref,...item })) };
}


// Stored figures are historical facts, not a fresh quote. Only fill missing
// fields from the amounts stored at the time and reconcile their totals.
export function planStoredFinanceSettlement(value) {
  const items = (value.items ?? []).map(row => {
    const price = financialMoney(row.price ?? row.cost);
    const correctionMode = ['percent','money','none'].includes(row.correctionMode) ? row.correctionMode : 'none';
    const correctionPercent = clampFinancialPercent(row.correctionPercent);
    const correctionMoney = Math.min(price,financialMoney(row.correctionMoney));
    const correctedPrice = Math.min(price,financialMoney(row.correctedPrice ?? (price - correctionMoney)));
    const pricePercent = clampFinancialPercent(row.pricePercent);
    const inferredDiscount = Math.max(0,correctedPrice - financialMoney(row.planAmount ?? correctedPrice));
    const pricePercentMoney = Math.min(correctedPrice,financialMoney(row.pricePercentMoney ?? inferredDiscount));
    const planAmount = financialMoney(row.planAmount ?? (correctedPrice - pricePercentMoney));
    return { ref:row.ref,price,correctionMode,correctionPercent,correctionMoney,
      correctedPrice,pricePercent,pricePercentMoney,planAmount };
  });
  const sum = key => financialMoney(items.reduce((total,row)=>total+row[key],0));
  const rates = new Set(items.map(item=>Math.round(item.pricePercent*10000)/10000));
  return { items,serviceTotal:sum('price'),correctionTotal:sum('correctionMoney'),
    pricePercentTotal:sum('pricePercentMoney'),planTotal:sum('planAmount'),
    pricePercent:value.pricePercent == null ? (rates.size===1 ? [...rates][0] : null) : clampFinancialPercent(value.pricePercent) };
}
