import { canonicalInventoryUnit, stockQuantityForUnit } from './stock-movement-quantity.js';
import { currentWarehouseQuote, physicalPricingItem } from './warehouse-pricing.js';

export function currentStockAmount(item,balance) {
  const costUnit=physicalPricingItem(item)?.accountingUnit;
  if(!costUnit)return null;
  try {
    const factor=stockQuantityForUnit(item,1,costUnit,false);
    if(!Number.isFinite(factor)||factor<=0)return null;
    const {amount}=currentWarehouseQuote(item,Math.abs(balance)/factor,costUnit);
    return amount==null?null:Math.sign(balance)*amount;
  } catch { return null; }
}

// One weighted format for today's warehouse quote or a dated monetary fact.
// The same priced quantities must contribute to both sides of the average.
export function consumptionGroupTotals(items, unit, stockAmount=currentStockAmount) {
  unit=canonicalInventoryUnit(unit);
  let quantity=0, pricedQuantity=0, value=0, measured=0;
  let pricePartial=false;
  const unknownQuantityIndices=[];
  for (const [index,item] of items.entries()) {
    if (!item || item.balance==null || item.balance==='' || !Number.isFinite(Number(item.balance))) {
      unknownQuantityIndices.push(index);
      pricePartial=true;
      continue;
    }
    const balance=Number(item.balance);
    if (balance===0) {
      measured++;
      continue;
    }
    let factor;
    try { factor=stockQuantityForUnit(item,1,unit,false); } catch { /* Missing conversion. */ }
    if (!Number.isFinite(factor) || factor<=0) {
      unknownQuantityIndices.push(index);
      pricePartial=true;
      continue;
    }
    measured++;
    const amount=balance/factor;
    quantity+=amount;
    const cost=stockAmount(item,balance);
    if (cost==null || !Number.isFinite(cost)) {
      pricePartial=true;
      continue;
    }
    pricedQuantity+=amount;
    value+=cost;
  }
  return {
    quantity:measured ? quantity : null,
    averageUnitCost:pricedQuantity>0 ? value/pricedQuantity : null,
    quantityPartial:unknownQuantityIndices.length>0,
    pricePartial,
    unknownQuantityIndices,
    knownStockValue:value,
  };
}
