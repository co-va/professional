// Optional preferences, not stock facts. All movements and balances remain in InventoryItem.unit.

export function canonicalInventoryUnit(value) {
  const unit = String(value ?? '').trim().toLocaleLowerCase('ru-RU');
  if (['г', 'гр', 'гр.', 'грамм', 'граммы', 'граммов', 'gr'].includes(unit)) return 'г';
  if (['мл', 'мл.', 'миллилитр', 'миллилитры', 'миллилитров', 'ml'].includes(unit)) return 'мл';
  if (['шт', 'шт.', 'штука', 'штуки', 'штук', 'pcs'].includes(unit)) return 'шт.';
  if (['уп', 'уп.', 'упаковка', 'упаковки', 'упаковок', 'пачка', 'пачки', 'пачек'].includes(unit)) return 'уп.';
  if (['кг', 'килограмм', 'килограммы'].includes(unit)) return 'кг';
  if (['л', 'литр', 'литры'].includes(unit)) return 'л';
  if (['м', 'метр', 'метры'].includes(unit)) return 'м';
  if (['см', 'сантиметр', 'сантиметры'].includes(unit)) return 'см';
  if (['м²', 'кв.м', 'кв. м'].includes(unit)) return 'м²';
  if (['пара', 'пары', 'пар'].includes(unit)) return 'пара';
  if (['компл.', 'комплект', 'комплекты'].includes(unit)) return 'компл.';
  return null;
}

// Net mass is a documented fact: explicit net, or measured gross minus
// explicitly known tare (zero is valid). Missing tare is not zero.
function documentedNetPackageWeight(item) {
  const numeric=value=>value==null||typeof value==='boolean'||String(value).trim()===''?NaN:Number(String(value).replace(',','.'));
  const explicit=numeric(item.netPackageWeight);
  if(Number.isFinite(explicit)&&explicit>0)return explicit;
  const gross=numeric(item.grossWeight),tare=numeric(item.tareWeight);
  return Number.isFinite(gross)&&Number.isFinite(tare)&&tare>=0&&gross>tare?gross-tare:null;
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
    const net = documentedNetPackageWeight(item);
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
    const netMass = documentedNetPackageWeight(item);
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
  if(kind==='RECEIPT')return inventoryCardReceiptUnit(item);
  return canonicalInventoryUnit(item.consumeUnit)||canonicalInventoryUnit(stored)||'';
}




// Match the card's read-only receipt defaults without rewriting legacy records.
export function inventoryCardReceiptUnit(item){
  const receipt=canonicalInventoryUnit(item.receiptUnit);
  if(receipt==='шт.'||receipt==='уп.')return receipt;
  return canonicalInventoryUnit(item.unit)==='уп.'?'уп.':'шт.';
}

// The displayed receipt default is not necessarily stored on older cards.
export function receiptDocumentQuantity(item,quantity){
  const receipt=inventoryCardReceiptUnit(item);
  const stock=canonicalInventoryUnit(item.unit);
  if(!stock)throw Error('Проверьте единицу складского учёта в карточке.');
  if(!Number.isSafeInteger(quantity)||quantity<=0)throw Error('Укажите целое количество упаковок или штук.');
  if(canonicalInventoryUnit(item.receiptUnit)===receipt)
    return {quantity,...(receipt!==stock?{quantityUnit:receipt}:{})};
  return {quantity:stockQuantityForUnit({...item,receiptUnit:receipt},quantity,receipt)};
}

export function writeOffDocumentUnits(item){
  const stock=canonicalInventoryUnit(item.unit);
  const expense=canonicalInventoryUnit(item.consumeUnit)||canonicalInventoryUnit(item.nominalUnit)||stock;
  return {stock,expense,receipt:stock?inventoryCardReceiptUnit(item):null};
}

/** In a weighed write-off, count plus weight means gross on the scale.
 * For other units, complete packages and the loose remainder are added. */
export function writeOffDocumentLine(item,{receipt,expense},{piecesPerPackage=0}={}){
  const units=writeOffDocumentUnits(item);
  const numeric=(value,label,integer=false)=>{
    if(value==null||String(value).trim()==='')return null;
    const n=Number(String(value).replace(',','.'));
    if(!Number.isFinite(n)||n<0||integer&&!Number.isSafeInteger(n))throw Error('Проверьте '+label+'.');
    return n||null;
  };
  const count=numeric(receipt,'количество штук или упаковок',true);
  const amount=numeric(expense,'количество в единице расхода',['шт.','уп.'].includes(units.expense));
  if(!units.stock||count!==null&&!units.receipt||amount!==null&&!units.expense)
    throw Error('Проверьте единицы приёмки и расхода в карточке.');
  if(count===null&&amount===null)throw Error('Укажите положительное количество.');
  const measured=units.stock==='г'||units.stock==='мл';
  const tare=Number(String(item.tareWeight??'').replace(',','.'));
  const hasTare=item.tareWeight!=null&&String(item.tareWeight).trim()!==''&&Number.isFinite(tare)&&tare>=0;
  const legacyReceipt=canonicalInventoryUnit(item.receiptUnit)!==units.receipt;
  const facts={...item,receiptUnit:units.receipt,netPackageWeight:documentedNetPackageWeight(item)};
  let unit=amount===null?units.receipt:units.expense,quantity=amount??count;
  let containers=count!==null&&measured?(units.receipt==='шт.'?count:count*piecesPerPackage):0;
  if(count!==null&&amount!==null){
    if(units.expense==='г'){
      if(!hasTare)throw Error('Укажите вес тары в карточке.');
      quantity=Math.round((amount-count*tare)*1000)/1000;
      if(!(quantity>0))throw Error('Общий вес должен быть больше веса тары.');
      if(units.stock==='г'&&facts.netPackageWeight>0&&quantity>count*facts.netPackageWeight+0.001)
        throw Error('Масса продукта превышает содержимое указанного количества.');
      if(measured&&units.receipt==='уп.'&&!containers)containers=count;
      unit='г';
    }else{
      const packed=stockQuantityForUnit(facts,count,units.receipt,false);
      const loose=stockQuantityForUnit(facts,amount,units.expense,false);
      quantity=Math.round((packed+loose)*1000)/1000;
      unit=units.stock;
    }
  }
  const stockQuantity=stockQuantityForUnit(facts,quantity,unit);
  // A legacy card's display default is not persisted. Send the verified
  // stock amount when the server would otherwise see a different receipt unit.
  if(legacyReceipt){quantity=stockQuantity;unit=units.stock;}
  return {quantity,...(unit!==canonicalInventoryUnit(item.unit)?{quantityUnit:unit}:{}),
    ...(Number.isSafeInteger(containers)&&containers>0?{containerDelta:-containers}:{})};
}

export function groupMovementCorrectionFacts(lines,saved){
  const values=new Map();
  const number=value=>{const n=Number(value??0);return Number.isFinite(n)?n:0;};
  for(const line of lines){
    const unitCost=saved?number(line.unitCost):line.unitCost;
    const value=values.get(line.itemId)??{signed:0,unitCost,containers:0,hasContainers:false,base:{...line}};
    value.signed+=(line.direction==='OUT'?-1:1)*number(line.quantity);
    value.containers+=number(line.containerDelta);
    value.hasContainers||=line.containerDelta!=null;
    if((saved?!value.unitCost:value.unitCost==null)&&unitCost!=null)value.unitCost=unitCost;
    values.set(line.itemId,value);
  }
  return values;
}
export function effectiveMovementFromFacts(root,facts){
  if(facts.some(line=>(line.storageLocationId||'primary')!=='primary'||line.actualContainerCount!=null))return {...root,lines:facts};
  const lines=[...groupMovementCorrectionFacts(facts,true)].flatMap(([itemId,value])=>{
    const quantity=Math.round(Math.abs(value.signed)*1000)/1000,containers=value.containers;
    if(quantity<0.000001&&containers===0)return [];
    return [{...value.base,itemId,quantity,direction:(quantity>0?value.signed<0:containers<0)?'OUT':'IN',containerDelta:value.hasContainers?containers:null,unitCost:value.unitCost}];
  });
  return {...root,lines};
}

export function planStockTargets({input, minStock}) {
  const clean = value => String(value ?? '').trim();
  const mode = clean(input?.mode);
  if (mode !== 'overall' && mode !== 'locations')
    throw Error('Выберите расчёт: от общего или по складам.');
  if (!Array.isArray(input.locations) || input.locations.length > 100)
    throw Error('Передайте распределение по складам.');
  const parseTarget = raw => {
    if (raw == null || raw === '') return null;
    const numeric = Number(String(raw).replace(',', '.'));
    if (!Number.isFinite(numeric) || numeric < 0 || numeric > 999999999)
      throw Error('Некорректный желаемый остаток.');
    return Math.round(numeric * 1000) / 1000;
  };
  const targets = new Map();
  for (const row of input.locations) {
    const locationId = clean(row?.locationId);
    if (!locationId || targets.has(locationId))
      throw Error('Повторяющееся или пустое место хранения.');
    const amount = parseTarget(row?.targetStock);
    if (amount != null) targets.set(locationId, amount);
  }
  const manual = mode === 'overall' ? parseTarget(input.targetStock) : null;
  const allocated = Math.round([...targets.values()].reduce((sum, value) => sum + value, 0) * 1000) / 1000;
  const targetStock = manual == null ? (targets.size ? allocated : null) : Math.max(manual, allocated);
  if (minStock != null && targetStock != null && targetStock <= Number(minStock))
    throw Error('Желаемый остаток должен быть больше критического.');
  return { mode, targetStock, locations: [...targets].map(([locationId, targetStock]) => ({locationId, targetStock})) };
}
