import { stockIdentifierPairs } from './catalog-link-plan.mjs';
function dateOnly(value,today) {
  const day = String(value ?? '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw Error('Укажите дату начала действия каталога.');
  const result = new Date(day + 'T00:00:00.000Z');
  if (!Number.isFinite(result.getTime()) || result.toISOString().slice(0,10)!==day || day>today)
    throw Error('Некорректная дата начала действия каталога.');
  return result.toISOString();
}
const ordered = rows => [...rows].filter(row=>row.parserStatus==='READY').sort((a,b)=>
  String(b.effectiveFrom).localeCompare(String(a.effectiveFrom)) || b.revision-a.revision);
export function planSupplierCatalogDate({value,today,lists,listId}) {
  const effectiveFrom = dateOnly(value,today);
  if (!listId) return { effectiveFrom };
  const existing = lists.find(row=>row.id === listId);
  if (!existing || existing.parserStatus!=='READY') throw Error('Каталог не найден.');
  const before = ordered(lists)[0], after = ordered(lists.map(row=>row.id===listId?{...row,effectiveFrom}:row))[0];
  return { effectiveFrom, unchanged:new Date(existing.effectiveFrom).getTime()===new Date(effectiveFrom).getTime(),
    activate: after.id!==before?.id ? after.id : null, deactivate: after.id!==before?.id ? before?.id ?? null : null,
    historicalOnly:after.id!==listId };
}

export function projectSupplierCatalogLinks({rows,items,offers}) {
    const norm = (value) => String(value ?? '').trim().toLocaleUpperCase('ru-RU');
    const index = (values, selector) => {
      const result = new Map();
      for (const entry of values) {
        const key = selector(entry);
        if (!key) continue;
        const set = result.get(key) || [];
        set.push(entry);
        result.set(key, set);
      }
      return result;
    };
    const rowBySku = index(rows, row => norm(row.supplierSku));
    const rowByBarcode = index(rows, row => norm(row.barcode));
    const identityRows = items.flatMap(item => stockIdentifierPairs(item).map(pair => ({...item,...pair})));
    const itemBySku = index(identityRows, row => norm(row.sku));
    const itemByBarcode = index(identityRows, row => norm(row.barcode));
    const itemByDbId = new Map(items.map(row => [row.id, row]));
    const offerByRow = index(offers, row => row.catalogItemId || '');
    const itemByItemId = new Map(items.map(item => [item.itemId,item]));
    const linkedStatus = (catalogItemId,itemId,status) => {
      const item = itemByItemId.get(itemId);
      return {catalogItemId,status,itemId,code:item?.code || '',shortName:item?.name || ''};
    };
    const statuses = rows.map(row => {
      const confirmed = [...new Set((offerByRow.get(row.id) || [])
        .map(offer => itemByDbId.get(offer.inventoryItemId)?.itemId).filter(Boolean))];
      if (confirmed.length === 1) return linkedStatus(row.id,confirmed[0], 'linked');
      if (confirmed.length > 1) return { catalogItemId: row.id,
        status: 'conflict', itemId: null };
      const candidates = new Set();
      const sku = norm(row.supplierSku), barcode = norm(row.barcode);
      const skuIds = [...new Set((itemBySku.get(sku) || []).map(item=>item.itemId))];
      const barcodeIds = [...new Set((itemByBarcode.get(barcode) || []).map(item=>item.itemId))];
      if (sku && rowBySku.get(sku)?.length === 1 && skuIds.length === 1) candidates.add(skuIds[0]);
      if (barcode && rowByBarcode.get(barcode)?.length === 1 && barcodeIds.length === 1) candidates.add(barcodeIds[0]);
      if ((sku && skuIds.length > 1) || (barcode && barcodeIds.length > 1))
        return {catalogItemId:row.id,status:'conflict',itemId:null};
      if (candidates.size > 1) return { catalogItemId: row.id, status: 'conflict', itemId: null };
      if (candidates.size === 1) return linkedStatus(row.id,[...candidates][0],'matched');
      return { catalogItemId: row.id, status: 'unlinked', itemId: null };
    });
    return { statuses };
}
