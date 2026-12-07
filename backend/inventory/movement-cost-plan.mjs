import { offerPrice } from './purchase-order-plan.mjs';
const number = value => value == null || value === '' ? null : Number(String(value).replace(',', '.'));
const round = value => Math.round((value + Number.EPSILON) * 10000) / 10000;
const positive = value => { const n = number(value); return Number.isFinite(n) && n > 0 ? n : null; };

export function planInboundMovementCosts({lines, items, offers, historical, explicitPrices, kind, supplier}) {
  const itemById = new Map(items.map(item => [item.id, item]));
  const offerById = new Map(offers.map(offer => [offer.offerId, offer]));
  const last = new Map(items.map(item => [item.id, number(item.lastPurchasePrice)]));
  const outgoing = new Set(items.filter(item => item.laterOut).map(item => item.id));
  const decisions = [];
  for (const line of lines) {
    if (!line.quantity) continue;
    if (line.direction === 'OUT') {
      outgoing.add(line.inventoryItemId);
      continue;
    }
    const item = itemById.get(line.inventoryItemId);
    if (!item) throw Error('Одна из позиций склада не найдена');
    const offer = line.offerId && !historical ? offerById.get(line.offerId) : null;
    if (line.offerId && !historical && (!offer || offer.inventoryItemId !== item.id))
      throw Error('Предложение не принадлежит выбранному продукту');
    const pack = positive(offer?.unitsPerOffer);
    const quote = offer ? offerPrice(offer) : null;
    const offerUnitPrice = quote != null && pack != null ? round(quote / pack) : null;
    const rate = explicitPrices ? line.unitCost : line.unitCost ?? offerUnitPrice ?? (historical ? null : last.get(item.id));
    const known = rate != null && Number.isFinite(rate) && rate >= 0;
    const unitCost = known ? rate : 0;
    const skipRebuild = kind === 'RECEIPT' && !historical && !outgoing.has(item.id);
    const nextPurchasePrice = skipRebuild && known && !item.laterReceipt ? unitCost : null;
    if (nextPurchasePrice !== null) last.set(item.id, nextPurchasePrice);
    decisions.push({ position: line.position, known, unitCost, amount: line.quantity * unitCost,
      listPrice: line.listPrice ?? (offer?.listPrice != null && pack != null ? number(offer.listPrice) / pack : null),
      discountPercent: line.discountPercent ?? number(offer?.discountPercent),
      supplier: line.supplier || offer?.supplier || supplier || item.supplier,
      skipRebuild, nextPurchasePrice });
  }
  return { decisions };
}
