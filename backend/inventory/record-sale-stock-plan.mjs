import { canonicalInventoryUnit, stockQuantityForUnit } from './stock-movement-quantity.mjs';
const number = value => { const n = Number(value ?? 0); return Number.isFinite(n) ? n : 0; };
const text = value => String(value ?? '').trim();
const EPSILON = 0.000001;
export function planRecordSaleStock({ids, items, requested, previous}) {
  const byId = new Map(items.map(item => [item.itemId, item]));
  const old = new Map(), oldContainers = new Map(), desired = new Map(), desiredContainers = new Map();
  for (const row of previous) {
    if (!row.itemId) continue;
    const sign = row.direction === 'OUT' ? 1 : -1;
    old.set(row.itemId, (old.get(row.itemId) || 0) + sign * number(row.quantity));
    oldContainers.set(row.itemId, (oldContainers.get(row.itemId) || 0) - number(row.containerDelta));
  }
  for (const row of requested) {
    const id = row.inventoryItemId, item = byId.get(id);
    if (!item) throw Error('Товар не найден: ' + id);
    const amount = Number(row.quantity);
    if (!Number.isFinite(amount) || amount <= 0) throw Error('Укажите количество продажи: ' + item.name);
    const unit = text(row.unit) || text(item.saleUnit) || text(item.unit);
    if (item.saleUnit && unit !== text(item.saleUnit))
      throw Error('Единица продажи изменилась. Откройте товар повторно.');
    const stockAmount = stockQuantityForUnit({ ...item,
      netPackageWeight: item.grossWeight != null ? number(item.grossWeight) - number(item.tareWeight) : null,
    }, amount, unit);
    desired.set(id, (desired.get(id) || 0) + stockAmount);
    if (['шт.', 'уп.'].includes(unit) && ['г', 'мл'].includes(canonicalInventoryUnit(item.unit)))
      desiredContainers.set(id, (desiredContainers.get(id) || 0) + amount);
  }
  const sale = [], returns = [];
  for (const id of ids) {
    const item = byId.get(id);
    if (!item) throw Error('Складская позиция продажи не найдена');
    const diff = Math.round(((desired.get(id) || 0) - (old.get(id) || 0)) * 1000) / 1000;
    const countDiff = (desiredContainers.get(id) || 0) - (oldContainers.get(id) || 0);
    if (diff > EPSILON && (item.archivedAt || item.canSell !== true))
      throw Error('Товар недоступен для продажи: ' + item.name);
    const debit = Math.max(0, diff), credit = Math.max(0, -diff);
    if (diff > EPSILON || countDiff > 0) {
      // A sale records a fact even before the purchase is received. The
      // movement remains a debit in the real stock unit; a later receipt
      // offsets the negative balance rather than fabricating a prior lot.
      sale.push({ itemId: id, quantity: debit, ...(countDiff > 0 ? { containerDelta: -countDiff } : {}) });
    }
    if (diff < -EPSILON || countDiff < 0)
      returns.push({ itemId: id, quantity: credit, ...(countDiff < 0 ? { containerDelta: -countDiff } : {}) });
  }
  return { sale, returns };
}
