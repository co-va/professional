import { stockQuantityForUnit } from './stock-movement-quantity.js';

// The editor previews the value of the current draft. It never writes stock
// or replaces the authoritative accounting balances and costs.
export function consumptionGroupTotals(items, unit) {
  let quantity=0, value=0, measured=0, priced=0;
  let quantityPartial=false, valuePartial=false;
  for (const item of items) {
    if (!item || item.balance==null || item.balance==='' || !Number.isFinite(Number(item.balance))) {
      quantityPartial=valuePartial=true;
      continue;
    }
    const balance=Number(item.balance);
    if (balance===0) {
      measured++;
      priced++;
      continue;
    }
    let factor;
    try { factor=stockQuantityForUnit(item,1,unit,false); } catch { /* Missing conversion. */ }
    if (!Number.isFinite(factor) || factor<=0) {
      quantityPartial=valuePartial=true;
      continue;
    }
    measured++;
    quantity+=balance/factor;
    const price=item.baseUnitPrice;
    if (price==null || price==='' || !Number.isFinite(Number(price)) || Number(price)<0) {
      valuePartial=true;
      continue;
    }
    priced++;
    value+=balance*Number(price);
  }
  return {
    quantity:measured ? quantity : null,
    value:priced ? value : null,
    quantityPartial,
    valuePartial,
  };
}
