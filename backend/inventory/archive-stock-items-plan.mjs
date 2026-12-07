const EPSILON = 0.000001;
export function planArchiveStockItems({items, totals, orderStatuses}) {
  const byItem = new Map();
  for (const row of totals) {
    const locations = byItem.get(row.inventoryItemId) ?? new Map();
    const id = row.storageLocationId || 'primary';
    const balance = locations.get(id) ?? { quantity: 0, containers: 0 };
    balance.quantity += (row.direction === 'OUT' ? -1 : 1) * Number(row.quantity ?? 0);
    balance.containers += Number(row.containerDelta ?? 0);
    locations.set(id, balance);
    byItem.set(row.inventoryItemId, locations);
  }
  const occupied = items.filter(item => Number(item.containerCount ?? 0) > 0 ||
    [...(byItem.get(item.id)?.values() ?? [])].some(balance =>
      Math.abs(balance.quantity) > EPSILON || balance.containers !== 0));
  if (occupied.length) throw Error('Нельзя удалить товары с остатками. Сначала оформите движение: ' +
    occupied.slice(0, 4).map(item => item.name).join(', '));
  if (orderStatuses.some(status => ['formed', 'paid'].includes(status)))
    throw Error('Нельзя удалить позицию из не полученного заказа.');
  return { archive: true };
}
