import { canonicalInventoryUnit, stockQuantityForUnit } from './stock-movement-quantity.js';
import { currentWarehouseQuote, physicalPricingItem } from './warehouse-pricing.js';

// Use the same purchase and net contents as the stock card. Only the same
// priced quantities may contribute to either side of the weighted average.
export function consumptionGroupTotals(items, unit) {
  unit=canonicalInventoryUnit(unit);
  let quantity=0, pricedQuantity=0, value=0, measured=0;
  let quantityPartial=false, pricePartial=false;
  for (const item of items) {
    if (!item || item.balance==null || item.balance==='' || !Number.isFinite(Number(item.balance))) {
      quantityPartial=pricePartial=true;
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
      quantityPartial=pricePartial=true;
      continue;
    }
    measured++;
    const amount=balance/factor;
    quantity+=amount;
    const costUnit=physicalPricingItem(item)?.accountingUnit;
    let quote;
    if(costUnit){
      try {
        const costFactor=stockQuantityForUnit(item,1,costUnit,false);
        if(Number.isFinite(costFactor)&&costFactor>0)
          quote=currentWarehouseQuote(item,Math.abs(balance)/costFactor,costUnit);
      } catch { /* Missing conversion. */ }
    }
    if (quote?.amount==null || !Number.isFinite(quote.amount)) {
      pricePartial=true;
      continue;
    }
    pricedQuantity+=amount;
    value+=Math.sign(balance)*quote.amount;
  }
  return {
    quantity:measured ? quantity : null,
    averageUnitCost:pricedQuantity>0 ? value/pricedQuantity : null,
    quantityPartial,
    pricePartial,
  };
}
