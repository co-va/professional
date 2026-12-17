import { canonicalInventoryUnit, stockQuantityForUnit } from './stock-movement-quantity.mjs';
import { consumptionGroupTotals } from '../../core/inventory/consumption-group-totals.js';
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


export function projectConsumptionGroups({groups,stock,estimates=[]}, stockAmount) {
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
      const totals=consumptionGroupTotals(itemIds.map(id=>byId.get(id)),group.unit,stockAmount);
      const physicalBalance=totals.quantity??0;
      const incompatibleItemIds=totals.unknownQuantityIndices.map(index=>itemIds[index]);
      const estimatedUse=rounded(used.get(JSON.stringify([String(group.groupId),String(group.unit)]))||0);
      return {
        estimatedUse,
        estimatedBalance:incompatibleItemIds.length?null:rounded(physicalBalance-estimatedUse),
        groupId: group.groupId, name: group.name, unit: group.unit, itemIds,
        physicalBalance: incompatibleItemIds.length ? null : rounded(physicalBalance),
        averageUnitCost: totals.pricePartial||totals.averageUnitCost==null
          ? null : rounded(totals.averageUnitCost, 4),
        knownStockValue: rounded(totals.knownStockValue, 2),
        costComplete: !totals.pricePartial,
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
