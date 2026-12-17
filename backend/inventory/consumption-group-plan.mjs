import { canonicalInventoryUnit, stockQuantityForUnit } from './stock-movement-quantity.mjs';
const text = (value) => String(value ?? '').trim();
const asIds = (value) => {
  if (!Array.isArray(value) || value.some(item => typeof item !== 'string'))
    throw Error('Выберите складские позиции.');
  const ids = value.map(text);
  if (ids.some(id => !id) || new Set(ids).size !== ids.length || ids.length > 500)
    throw Error('Список складских позиций содержит дубликаты или неверные значения.');
  return ids;
};
const rounded = (value, digits = 3) => Number(value.toFixed(digits));
const numeric = (value) => value == null || value === '' ? null : Number(value);
const stockFactor = (item, unit) => {
  const gross = numeric(item.grossWeight);
  const tare = numeric(item.tareWeight);
  try {
    const quantity = stockQuantityForUnit({
      ...item,
      netPackageWeight: gross != null && gross > (tare ?? 0) ? gross - (tare ?? 0) : null,
    }, 1, unit, false);
    return Number.isFinite(quantity) && quantity > 0 ? quantity : null;
  } catch {
    return null;
  }
};


export function projectConsumptionGroups({groups,stock,estimates=[]}) {
    const byId = new Map(stock.map(item => [String(item.itemId), item]));
    const used=new Map();
    for(const entry of estimates){
      const key=JSON.stringify([String(entry.groupId),String(entry.unit)]);
      const quantity=Number(entry.quantity);
      if(Number.isFinite(quantity)&&quantity>0)used.set(key,(used.get(key)||0)+quantity);
    }
    return { groups: groups.map(group => {
      const itemIds = Array.isArray(group.itemIds)
        ? group.itemIds.filter(id => typeof id === 'string') : [];
      let physicalBalance = 0;
      let knownStockValue = 0;
      let pricedQuantity = 0;
      const incompatibleItemIds = [];
      for (const id of itemIds) {
        const item = byId.get(id);
        if (!item) { incompatibleItemIds.push(id); continue; }
        const ratio = stockFactor(item, group.unit);
        if (ratio == null) { incompatibleItemIds.push(id); continue; }
        const amount = Number(item.balance || 0) / ratio;
        physicalBalance += amount;
        const price = numeric(item.baseUnitPrice);
        if (price !== null && Number.isFinite(price) && price >= 0) {
          knownStockValue += Number(item.balance || 0) * price;
          pricedQuantity += amount;
        }
      }
      // Unknown purchase price or conversion must not produce a false average.
      const complete = !incompatibleItemIds.length && Math.abs(pricedQuantity - physicalBalance) < 0.000001;
      const estimatedUse=rounded(used.get(JSON.stringify([String(group.groupId),String(group.unit)]))||0);
      return {
        estimatedUse,
        estimatedBalance:incompatibleItemIds.length?null:rounded(physicalBalance-estimatedUse),
        groupId: group.groupId, name: group.name, unit: group.unit, itemIds,
        physicalBalance: incompatibleItemIds.length ? null : rounded(physicalBalance),
        averageUnitCost: complete && physicalBalance > 0
          ? rounded(knownStockValue / physicalBalance, 4) : null,
        knownStockValue: rounded(knownStockValue, 2),
        costComplete: complete,
        incompatibleItemIds,
      };
    }) };
  }

export function planConsumptionGroup({body,stock}) {
  const name = text(body.name).replace(/\s+/g,' ');
  if (!name || name.length>120) throw Error('Укажите название группы (до 120 символов).');
  const unit = canonicalInventoryUnit(body.unit);
  if (!unit) throw Error('Выберите единицу группового расхода.');
  const itemIds = asIds(body.itemIds);
  if (stock.length !== itemIds.length) throw Error('Одна из складских позиций недоступна.');
  for (const item of stock) if (stockFactor(item,unit) == null)
    throw Error('Единицу позиции «' + item.name +
      '» невозможно достоверно пересчитать в ' + unit + '. Проверьте складскую карточку.');
  return { name, unit, itemIds };
}
