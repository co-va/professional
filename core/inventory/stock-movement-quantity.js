// Optional preferences, not stock facts. All movements and balances remain in InventoryItem.unit.

export function canonicalInventoryUnit(value) {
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

// Converting a pack requires its explicitly known contents. The pack does
// not create another stock unit: 1 уп. -> N шт., N г, or N мл.
// Whole pieces of measured product are also convertible using their net
// contents. g <-> ml requires density and is never inferred.
export function stockQuantityForUnit(item, quantity, enteredUnit, roundToStockPrecision = true) {
  const finish = (value) => roundToStockPrecision ? Math.round(value * 1000) / 1000 : value;
  const stock = canonicalInventoryUnit(item.unit);
  const requested = canonicalInventoryUnit(enteredUnit);
  if (!stock || !requested) throw new Error('Неизвестная единица списания');
  if (!Number.isFinite(quantity) || quantity <= 0) throw new Error('Укажите положительное количество');
  if (stock === requested) return quantity;
  // Intrinsic metric conversions never require a new stock unit.
  const metric = Object.fromEntries([['кг>г', 1000], ['г>кг', 0.001], ['л>мл', 1000], ['мл>л', 0.001], ['м>см', 100], ['см>м', 0.01]]);
  const intrinsic = metric[requested + '>' + stock];
  if (intrinsic) return finish(quantity * intrinsic);
  // Receipt kind determines the meaning of contents. For one physical piece
  // with documented net weight or volume, derive both directions from those
  // facts, never from a stale cached conversion or the default piece count.
  const receipt = canonicalInventoryUnit(item.receiptUnit) ?? (stock === 'уп.' ? 'уп.' : 'шт.');
  const measuredUnit = stock === 'шт.' ? requested : stock;
  if (receipt === 'шт.' && (measuredUnit === 'г' || measuredUnit === 'мл')
      && (stock === 'шт.' || requested === 'шт.')) {
    const net = Number(item.netPackageWeight);
    const nominal = Number(item.nominalQuantity);
    const pack = Number(item.packageQuantity);
    const contents = measuredUnit === 'г' && Number.isFinite(net) && net > 0 ? net
      : canonicalInventoryUnit(item.nominalUnit) === measuredUnit && Number.isFinite(nominal) && nominal > 0 ? nominal
      : stock === measuredUnit && Number.isFinite(pack) && pack > 1 ? pack : null;
    if (contents !== null) {
      if (requested === 'шт.' && !Number.isSafeInteger(quantity))
        throw new Error('Количество штук должно быть целым');
      return finish(stock === 'шт.' ? quantity / contents : quantity * contents);
    }
  }
  const rules = Array.isArray(item.conversionRules) ? item.conversionRules : [];
  const explicit = rules.find((entry) => canonicalInventoryUnit(entry?.unit) === requested);
  if (explicit) {
    const factor = Number(explicit.stockPerUnit);
    if (!(factor > 0) || !Number.isFinite(factor)) throw new Error('Неверный коэффициент пересчёта');
    return finish(quantity * factor);
  }
  // A commercial nominal (100 ml) never implies a weight. A distinct,
  // explicitly saved stock quantity (85 g) is required for this conversion.
  const nominalUnit = canonicalInventoryUnit(item.nominalUnit);
  const nominal = Number(item.nominalQuantity);
  const stockPack = Number(item.packageQuantity);
  if (nominalUnit === requested && nominal > 0 && stockPack > 0 && Number.isFinite(nominal) && Number.isFinite(stockPack)) {
    return finish(quantity * stockPack / nominal);
  }
  if (requested === 'уп.' || (requested === 'шт.' && (stock === 'г' || stock === 'мл'))) {
    if (!Number.isSafeInteger(quantity)) throw new Error('Количество упаковок и штук должно быть целым');
    const specifiedSize = item.packageQuantity == null || item.packageQuantity === ''
      ? NaN : Number(item.packageQuantity);
    const netMass = item.netPackageWeight == null || item.netPackageWeight === ''
      ? NaN : Number(item.netPackageWeight);
    const capacity = Number.isFinite(specifiedSize) && specifiedSize > 0
      && !(receipt === 'шт.' && requested === 'шт.' && specifiedSize === 1) ? specifiedSize
      : stock === 'г' && Number.isFinite(netMass) && netMass > 0 ? netMass : null;
    if (capacity === null) throw new Error(
      requested === 'уп.' ? 'Укажите количество внутри упаковки' : 'Сначала укажите содержимое одной штуки',
    );
    return finish(quantity * capacity);
  }
  throw new Error('Нельзя пересчитать единицу списания в единицу складского учёта');
}

/** A new movement uses its configured unit; corrections use the stored stock unit. */
export function movementDocumentUnit(item,kind,correcting=false){
  const stored=String(item.unit??'').trim();
  if(correcting||!['CONSUMPTION','RECEIPT'].includes(kind))return stored;
  if(kind==='RECEIPT'){
    const receipt=canonicalInventoryUnit(item.receiptUnit);
    return receipt==='шт.'||receipt==='уп.'?receipt:'';
  }
  return canonicalInventoryUnit(item.consumeUnit)||canonicalInventoryUnit(stored)||'';
}


/** A write-off is entered as one amount in the stock unit or a documented pack unit. */
export function writeOffMovementUnits(item){
  const stock=canonicalInventoryUnit(item.unit);
  if(!stock)return [String(item.unit??'').trim()].filter(Boolean);
  const receipt=canonicalInventoryUnit(item.receiptUnit);
  const hasRule=unit=>(item.conversionRules||[]).some(rule=>canonicalInventoryUnit(rule.unit)===unit&&Number(rule.stockPerUnit)>0);
  const pieceRule=hasRule('шт.');
  const measured=stock==='г'||stock==='мл';
  const gross=Number(String(item.grossWeight??'').replace(',','.'));
  const tare=Number(String(item.tareWeight??'').replace(',','.'));
  const net=item.grossWeight!=null&&item.tareWeight!=null?gross-tare:null;
  const tube=measured&&item.containerMode!=='NONE'&&receipt!=='уп.'&&
    (receipt==='шт.'||(net>0&&tare>0)||Number(item.containerCount)>0);
  const candidates=[...(pieceRule||tube?['шт.']:[]),...(receipt==='уп.'||hasRule('уп.')?['уп.']:[])];
  return [stock,...candidates.filter(unit=>{
    if(unit===stock)return false;
    try{
      const factor=stockQuantityForUnit({...item,netPackageWeight:net},1,unit,false);
      if(!(factor>0))return false;
      if(unit==='шт.'&&!pieceRule&&receipt!=='шт.'&&stock==='г'&&net>0&&Math.abs(factor-net)>=0.001)return false;
      return unit!=='шт.'||pieceRule||net>0||Number(item.packageQuantity)!==1;
    }catch{return false;}
  })];
}
