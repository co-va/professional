import { chronologicalStockRows, isStocktake } from './stocktake-reconciliation-plan.mjs';

// Physical lots are assigned in order of receipt. Visit costs already saved
// at their effective date never change merely because physical lots move.
const EPSILON = 0.000001;
const decimal = value => { const n = Number(value ?? 0); return Number.isFinite(n) ? n : 0; };
const compareDate = (left, right) => new Date(String(left)).getTime() - new Date(String(right)).getTime();
function allocate(quantity, candidates, remainingByLot) {
  let remaining = decimal(quantity);
  const allocations = [];
  for (const lot of candidates) {
    if (remaining <= EPSILON) break;
    const available = remainingByLot.get(lot.id) || 0;
    const used = Math.min(available, remaining);
    if (used <= EPSILON) continue;
    const unitCost = decimal(lot.unitCost);
    allocations.push({ lotId: lot.id, quantity: used, unitCost, amount: used * unitCost });
    remainingByLot.set(lot.id, available - used);
    remaining -= used;
  }
  return { allocations, remaining };
}
export function planAppendLots({lots, quantity}) {
  const balances = new Map(lots.map(lot => [lot.id, decimal(lot.quantityRemaining)]));
  return { allocations: allocate(quantity, lots, balances).allocations };
}
export function planRebuildLots({lines, movements, lots, inbound, preserveCosts, currentUnitCost}) {
  const movementsById = new Map(movements.map(movement => [movement.id, movement]));
  const linesById = new Map(lines.map(line => [line.id, line]));
  const lotsById = new Map(lots.map(lot => [lot.id, lot]));
  const inboundLotByLine = new Map(inbound.map(row => [row.inventoryMovementLineId, row.inventoryLotId]));
  const remainingByLot = new Map(lots.map(lot => [lot.id, 0]));
  const hasCheckpoints=lines.some(line=>isStocktake({...line,movement:movementsById.get(line.inventoryMovementId)}));
  const ordered = [...lines].sort((a, b) => {
    const left = movementsById.get(a.inventoryMovementId), right = movementsById.get(b.inventoryMovementId);
    const byFact = compareDate(left.occurredAt, right.occurredAt);
    if (byFact !== 0) return byFact;
    if (hasCheckpoints) return chronologicalStockRows({...a,movement:left},{...b,movement:right});
    if (a.direction !== b.direction) return a.direction === 'IN' ? -1 : 1;
    return compareDate(left.createdAt, right.createdAt) || (Number(a.position || 0) - Number(b.position || 0))
      || String(a.id).localeCompare(String(b.id));
  });
  const allocations = [], prices = [];
  function trimAtCount(line,movement){
    if(!isStocktake({...line,movement}))return;
    // Earlier unallocated expenses can leave more positive lots than the
    // observed accounting balance. An actual count is the physical limit.
    // Do not turn the difference into a purchase or change visit prices.
    const available=lots.reduce((total,lot)=>total+(remainingByLot.get(lot.id)||0),0);
    const excess=Math.max(0,available-decimal(line.actualQuantity));
    if(excess>EPSILON)allocate(excess,lots,remainingByLot);
  }
  for (const line of ordered) {
    const movement=movementsById.get(line.inventoryMovementId);
    if (line.direction === 'IN') {
      const lot = lotsById.get(inboundLotByLine.get(line.id));
      if (lot) remainingByLot.set(lot.id, decimal(lot.quantityReceived));
      trimAtCount(line,movement);
      continue;
    }
    const eligible = lots.filter(lot => compareDate(lot.receivedAt, movement.occurredAt) <= 0);
    const result = allocate(line.quantity, eligible, remainingByLot);
    for (const row of result.allocations) allocations.push({ lineId: line.id, ...row });
    trimAtCount(line,movement);
    if (!preserveCosts && movement.kind !== 'CONSUMPTION') {
      const amount = result.allocations.reduce((total, row) => total + row.amount, 0)
        + (result.remaining > EPSILON ? result.remaining * decimal(currentUnitCost) : 0);
      prices.push({ lineId: line.id, amount, unitCost: decimal(line.quantity) > 0 ? amount / decimal(line.quantity) : 0 });
    }
  }
  const receiptLotIds = new Set();
  for (const [lineId, lotId] of inboundLotByLine) {
    const line = linesById.get(lineId), movement = movementsById.get(line?.inventoryMovementId);
    if (movement?.kind === 'RECEIPT' && line.costKnown !== false && lotsById.get(lotId)?.costKnown !== false)
      receiptLotIds.add(lotId);
  }
  const latest = preserveCosts ? null : lots.filter(lot => receiptLotIds.has(lot.id)).sort((a, b) =>
    compareDate(b.receivedAt, a.receivedAt) || compareDate(b.createdAt, a.createdAt))[0];
  return { allocations, prices, balances: [...remainingByLot].map(([lotId, quantityRemaining]) => ({
    lotId, quantityRemaining: Math.max(0, quantityRemaining),
  })), lastPurchasePrice: latest ? decimal(latest.unitCost) : null };
}
