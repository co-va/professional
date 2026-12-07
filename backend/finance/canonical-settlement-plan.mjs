import { calculateSettlement, financialMoney } from '../../core/finance/rules.js';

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
