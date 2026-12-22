import { normalizePhysicalLines } from './physical-movement-plan.mjs';
import { groupMovementCorrectionFacts } from '../../core/inventory/stock-movement-quantity.js';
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
  const current = groupMovementCorrectionFacts(facts, true), desired = groupMovementCorrectionFacts(normalized, false);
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
