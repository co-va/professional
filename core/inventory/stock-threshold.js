// Replenishment uses Core's signed balance and documented measurement facts.
// Only Professional decides how much of a threshold unit is on hand.
function canonicalInventoryUnit(value) {
  const unit = String(value ?? '').trim().toLocaleLowerCase('ru-RU');
  if (['г', 'гр', 'гр.', 'грамм', 'граммы'].includes(unit)) return 'г';
  if (['мл', 'миллилитр', 'миллилитры'].includes(unit)) return 'мл';
  if (['шт', 'шт.', 'штука', 'штуки'].includes(unit)) return 'шт.';
  if (['уп', 'уп.', 'упаковка', 'упаковки', 'пачка', 'пачки'].includes(unit)) return 'уп.';
  if (['кг', 'килограмм', 'килограммы'].includes(unit)) return 'кг';
  if (['л', 'литр', 'литры'].includes(unit)) return 'л';
  if (['м', 'метр', 'метры'].includes(unit)) return 'м';
  if (['см', 'сантиметр', 'сантиметры'].includes(unit)) return 'см';
  if (['м²', 'кв.м', 'кв. м'].includes(unit)) return 'м²';
  if (['пара', 'пары', 'пар'].includes(unit)) return 'пара';
  if (['компл.', 'комплект', 'комплекты'].includes(unit)) return 'компл.';
  return null;
}

const metric = {'кг>г':1000, 'г>кг':0.001, 'л>мл':1000, 'мл>л':0.001, 'м>см':100, 'см>м':0.01};
const round = value => Math.round(value * 1000) / 1000;
const positive = value => Number.isFinite(Number(value)) && Number(value) > 0;
const asFactor = value => Number.isFinite(value) && round(value) > 0 ? round(value) : null;

export function inventoryThresholdStockFactor(item = {}) {
  const stock = canonicalInventoryUnit(item.unit);
  const requested = canonicalInventoryUnit(item.thresholdUnit || item.receiptUnit
    || (stock === 'г' ? 'шт.' : item.unit));
  if (!stock || !requested) return null;
  if (stock === requested) return 1;
  const intrinsic = metric[requested + '>' + stock];
  if (intrinsic) return intrinsic;
  const explicit = (Array.isArray(item.conversionRules) ? item.conversionRules : [])
    .find(rule => canonicalInventoryUnit(rule?.unit) === requested);
  if (explicit) return positive(explicit.stockPerUnit) ? asFactor(Number(explicit.stockPerUnit)) : null;
  if (canonicalInventoryUnit(item.nominalUnit) === requested
    && positive(item.nominalQuantity) && positive(item.packageQuantity)) {
    return asFactor(Number(item.packageQuantity) / Number(item.nominalQuantity));
  }
  if (requested === 'уп.' || (requested === 'шт.' && (stock === 'г' || stock === 'мл'))) {
    if (positive(item.packageQuantity)) return asFactor(Number(item.packageQuantity));
    if (stock === 'г' && item.grossWeight != null && item.tareWeight != null) {
      return asFactor(Number(item.grossWeight) - Number(item.tareWeight));
    }
  }
  return null;
}

export function inventoryStockBalanceInThresholdUnits(item = {}) {
  const balance = Number(item.balance);
  if (item.balance == null || item.balance === '' || !Number.isFinite(balance) || balance < 0) return null;
  if (balance === 0) return 0;
  const factor = inventoryThresholdStockFactor(item);
  return factor == null ? null : round(balance / factor);
}
