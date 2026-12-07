import { calculateSettlement, financialMoney, repriceSettlement } from '../../core/finance/rules.js';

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
