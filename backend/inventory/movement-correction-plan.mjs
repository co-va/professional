import { normalizePhysicalLines } from './physical-movement-plan.mjs';
const number = value => { const n = Number(value ?? 0); return Number.isFinite(n) ? n : 0; };
function group(lines, saved) {
  const values = new Map();
  for (const line of lines) {
    const unitCost = saved ? number(line.unitCost) : line.unitCost;
    const value = values.get(line.itemId) ?? { signed: 0, unitCost, containers: 0 };
    value.signed += (line.direction === 'OUT' ? -1 : 1) * number(line.quantity);
    value.containers += number(line.containerDelta);
    if ((saved ? !value.unitCost : value.unitCost == null) && unitCost != null) value.unitCost = unitCost;
    values.set(line.itemId, value);
  }
  return values;
}
export function planMovementCorrection({kind, sourceType, facts, rows, items}) {
  if (kind === 'TRANSFER') throw Error('Перенос между местами нельзя корректировать обычной корректировкой.');
  if (facts.some(line => (line.storageLocationId || 'primary') !== 'primary'))
    throw Error('Движение по месту хранения исправляется отдельным компенсирующим движением.');
  if (sourceType === 'record-consumption') throw Error('Расход корректируется в записи.');
  if (sourceType === 'inventory-purchase-order') throw Error('Приход полученного заказа нельзя исправлять отдельно от заказа');
  if (facts.some(line => line.actualContainerCount != null))
    throw Error('Физическую инвентаризацию корректируйте новой инвентаризацией.');
  const normalized = normalizePhysicalLines(kind, rows, items);
  if (!normalized.length) throw Error('В корректировке нет позиций');
  const current = group(facts, true), desired = group(normalized, false);
  const lines = [];
  for (const itemId of new Set([...current.keys(), ...desired.keys()])) {
    const old = current.get(itemId), next = desired.get(itemId);
    const quantity = (next?.signed || 0) - (old?.signed || 0);
    const containerDelta = (next?.containers || 0) - (old?.containers || 0);
    if (Math.abs(quantity) < 0.000001 && containerDelta === 0) continue;
    lines.push({ itemId, quantity, ...(containerDelta !== 0 ? { containerDelta } : {}),
      unitCost: quantity > 0 ? (next?.unitCost ?? old?.unitCost ?? null) : null });
  }
  return { lines };
}
