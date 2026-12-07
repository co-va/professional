import { canonicalInventoryUnit } from './stock-movement-quantity.mjs';
import { selectStockIdentifiers, stockIdentifierPairs } from './catalog-link-plan.mjs';
import { offerPrice } from './purchase-order-plan.mjs';
const RESOURCE_UNITS=new Set(['проц.', 'примен.', 'цикл', 'ч', 'дн.', 'км']);
const text=value=>String(value??'').trim();
const optionalText=text;
const objectValue=value=>value&&typeof value==='object'&&!Array.isArray(value)?value:{};
const rounded=value=>Math.round(value*1000)/1000;
const decimal=value=>Number.isFinite(Number(value))?Number(value):0;
const nonnegative=value=>value==null||value===''?null:Math.max(0,Number(String(value).replace(',','.'))||0);
function optionalPrice(value,title){
  if(value==null||String(value).trim()==='')return null;
  const amount=Number(String(value).replace(',','.'));
  if(!Number.isFinite(amount)||amount<0)throw Error(title+': неверное значение');
  return amount;
}
function optionalUnit(value, title) {
  if (value == null || value === '') return null;
  const unit = canonicalInventoryUnit(value);
  if (!unit) throw new Error(title + ': неизвестная единица.');
  return unit;
}
function optionalDate(value, title) {
  if (value == null || value === '') return null;
  const result = new Date(String(value));
  if (Number.isNaN(result.getTime())) throw new Error(title + ': неверная дата.');
  return result;
}
function optionalPositive(value, title) {
  if (value == null || value === '') return null;
  const parsed = Number(String(value).replace(',', '.'));
  if (!(parsed > 0) || !Number.isFinite(parsed)) throw new Error(title + ': укажите положительное число.');
  return parsed;
}
function optionalRules(value) {
  if (value == null) return null;
  if (!Array.isArray(value) || value.length > 30) throw new Error('Неверные правила пересчёта.');
  const values = value.map((raw) => {
    const item = objectValue(raw);
    const unit = optionalUnit(item.unit, 'Единица пересчёта');
    const stockPerUnit = optionalPositive(item.stockPerUnit, 'Коэффициент пересчёта');
    if (!unit || stockPerUnit == null) throw new Error('Укажите единицу и коэффициент.');
    return { unit, stockPerUnit };
  });
  if (new Set(values.map((row) => row.unit)).size !== values.length)
    throw new Error('Повтор единицы пересчёта.');
  return values;
}
function inventoryCardChanges(source) {
  const result = {};
  if ('catalogName' in source) result.catalogName = optionalText(source.catalogName);
  if ('nominalQuantity' in source) result.nominalQuantity = optionalPositive(source.nominalQuantity, 'Номинал');
  if ('nominalUnit' in source) result.nominalUnit = optionalUnit(source.nominalUnit, 'Единица номинала');
  if ('receiptUnit' in source) result.receiptUnit = optionalUnit(source.receiptUnit, 'Ед. прихода');
  if ('thresholdUnit' in source) result.thresholdUnit = optionalUnit(source.thresholdUnit, 'Ед. остатка');
  if ('containerMode' in source) {
    const mode = text(source.containerMode);
    if (mode && !['WITH', 'NONE'].includes(mode)) throw new Error('Тара: WITH или NONE.');
    result.containerMode = mode || null;
  }
  if ('conversionRules' in source) result.conversionRules = optionalRules(source.conversionRules);
  if ('resourceLimit' in source) result.resourceLimit = optionalPositive(source.resourceLimit, 'Ресурс');
  if ('resourceStockQuantity' in source) result.resourceStockQuantity = optionalPositive(source.resourceStockQuantity, 'Размер списываемой единицы');
  if ('resourceUnit' in source) {
    const unit = text(source.resourceUnit);
    if (unit && !RESOURCE_UNITS.has(unit)) throw new Error('Неверная единица ресурса.');
    result.resourceUnit = unit || null;
  }
  if ('resourceExhaustionAction' in source) {
    const action = text(source.resourceExhaustionAction);
    if (action && !['WRITE_OFF', 'REVIEW'].includes(action)) throw new Error('Неверное действие после выработки ресурса.');
    result.resourceExhaustionAction = action || null;
  }
  if ('serviceStartAt' in source) result.serviceStartAt = optionalDate(source.serviceStartAt, 'Начало эксплуатации');
  if ('serviceEndAt' in source) result.serviceEndAt = optionalDate(source.serviceEndAt, 'Окончание эксплуатации');
  return result;
}
function validateInventoryCard(value) {
  if ((value.nominalQuantity != null) !== (value.nominalUnit != null))
    throw new Error('Номинал: укажите и число, и единицу.');
  if ((value.resourceLimit != null) !== (value.resourceUnit != null))
    throw new Error('Ресурс: укажите количество и единицу.');
  if (value.serviceStartAt != null && value.serviceEndAt != null
    && new Date(value.serviceEndAt).getTime() < new Date(value.serviceStartAt).getTime())
    throw new Error('Окончание эксплуатации раньше начала.');
  if (value.resourceExhaustionAction === 'WRITE_OFF' && value.resourceLimit != null
    && !(Number(value.resourceStockQuantity ?? 1) > 0))
    throw new Error('Укажите количество списания при исчерпании ресурса.');
}

function stockUsageFields(source, previous, create) {
  const values = {};
  if (create || 'sku' in source || 'barcode' in source) {
    if (create) {
      values.sku = text(source.sku);
      values.barcode = text(source.barcode);
      values.identifierPairs = stockIdentifierPairs(values);
    } else Object.assign(values, selectStockIdentifiers(previous, source));
  }
  if (create) {
    values.targetStockMode = 'overall';
    const raw = source.containerCount;
    const count = raw == null || raw === '' ? null : Number(String(raw).replace(',', '.'));
    if (count != null && (!Number.isSafeInteger(count) || count < 0))
      throw Error('Количество тюбиков: укажите целое число тюбиков.');
    values.containerCount = count;
  }
  for (const key of ['trackLots','canConsume','canSell'])
    if (create || key in source) values[key] = key === 'canSell' ? source[key] === true : source[key] !== false;
  for (const key of ['consumeUnit','saleUnit']) {
    if (!create && !(key in source)) continue;
    const raw = source[key];
    const unit = raw == null || raw === '' ? null : canonicalInventoryUnit(raw);
    if (unit == null && raw != null && raw !== '') throw Error('Неизвестная единица списания.');
    values[key] = unit;
  }
  for (const key of ['consumeQuantity','saleQuantity']) {
    if (!create && !(key in source)) continue;
    const value = optionalPrice(source[key], 'Количество списания');
    if (value != null && value > 100000000) throw Error('Количество списания: неверное значение');
    values[key] = value;
  }
  if (create) values.saleMarkupMode = source.saleMarkupMode === 'amount' ? 'amount' : 'percent';
  else if ('saleMarkupMode' in source) {
    if (!['percent', 'amount'].includes(String(source.saleMarkupMode))) throw Error('Наценка: выберите % или ₽');
    values.saleMarkupMode = source.saleMarkupMode;
  }
  if (create || 'saleMarkupValue' in source) {
    const raw = source.saleMarkupValue;
    const parsed = raw == null || String(raw).trim() === '' ? null : Number(String(raw).replace(',', '.'));
    if (parsed != null && (!Number.isFinite(parsed) || Math.abs(parsed) > 9999999999.9999))
      throw Error('Наценка: неверное значение');
    values.saleMarkupValue = parsed;
  }
  if (create || 'salePrice' in source) values.salePrice = optionalPrice(source.salePrice, 'Цена продажи');
  return values;
}

export function planStockCard({input,current,create,hasMovements,targets=[],offer=null}){
  const source=objectValue(input),previous=objectValue(current),plan=inventoryCardChanges(source);
  if(create&&plan.receiptUnit&&!('thresholdUnit' in plan))plan.thresholdUnit=plan.receiptUnit;
  validateInventoryCard({...previous,...plan});
  if(create||'name' in source){
    plan.name=text(source.name);
    if(!plan.name)throw Error('Укажите наименование позиции');
  }
  if(create||'unit' in source){
    plan.unit=text(source.unit)||previous.unit||'шт.';
    if(!create&&plan.unit!==previous.unit&&hasMovements)throw Error('Единицу учёта нельзя менять после складских движений');
  }
  for(const key of ['manufacturer','productType','category','location','supplier']){
    if(create||key in source)plan[key]=text(source[key]);
  }
  for(const key of ['minStock','targetStock','packageQuantity','grossWeight','tareWeight','lastPurchasePrice']){
    if(create||key in source)plan[key]=nonnegative(source[key]);
  }
  if(create)plan.lastPurchasePrice=nonnegative(source.purchasePrice??source.actualPrice??source.lastPurchasePrice);
  const gross='grossWeight' in plan?plan.grossWeight:previous.grossWeight;
  const tare='tareWeight' in plan?plan.tareWeight:previous.tareWeight;
  if(gross!=null&&tare!=null&&Number(tare)>Number(gross))throw Error('Масса тары не может быть больше массы брутто');
  if(!create&&'targetStock' in plan){
    if(previous.targetStockMode==='locations'){
      const stored=previous.targetStock==null?null:decimal(previous.targetStock);
      if(plan.targetStock!==stored)throw Error('Желаемый остаток рассчитывается по складам.');
      delete plan.targetStock;
    }else if(targets.length){
      const allocated=rounded(targets.reduce((sum,row)=>sum+decimal(row.targetStock),0));
      if(plan.targetStock==null||plan.targetStock<allocated)plan.targetStock=allocated;
    }
  }
  if(create||'referencePrice' in source){
    if(!create&&offer&&offerPrice(offer)!=null)throw Error('Цена поступает из прайса поставщика. Измените её у контрагента.');
    plan.referencePrice=optionalPrice(source.referencePrice,'Базовая цена');
  }
  return { ...plan, ...stockUsageFields(source, previous, create) };
}
