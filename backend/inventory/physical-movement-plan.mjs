import { canonicalInventoryUnit, stockQuantityForUnit } from './stock-movement-quantity.mjs';
const OUT=new Set(['CONSUMPTION','SALE','WRITE_OFF','SUPPLIER_RETURN']), IN=new Set(['RECEIPT','RETURN']);
const KINDS=new Set([...OUT,...IN,'ADJUSTMENT','CORRECTION']);
const txt=value=>String(value??'').trim();
const num=(value,fallback=0)=>{
  const n=Number(String(value??'').replace(',','.'));
  return Number.isFinite(n)?n:fallback;
};
const positive=value=>value==null||value===''?null:Math.max(0,num(value,NaN));
function count(value,label,allowNegative=false){
  if(value==null||value==='')return null;
  const n=num(value,NaN);
  if(!Number.isSafeInteger(n)||Math.abs(n)>2147483647||(!allowNegative&&n<0))throw Error(label+': укажите целое число.');
  return n;
}
export function normalizePhysicalLines(kind,rows,items){
  if(!KINDS.has(kind))throw Error('Неизвестный тип складского движения');
  const byId=new Map(items.map(item=>[item.itemId,item])),result=[];
  for(const row of Array.isArray(rows)?rows:[]){
    const id=txt(row?.itemId),signed=num(row?.quantity),provided=txt(row?.direction).toUpperCase();
    const direction=['IN','OUT'].includes(provided)?provided:IN.has(kind)?'IN':OUT.has(kind)?'OUT':signed<0?'OUT':'IN';
    let quantity=Math.abs(signed);
    const containerDelta=count(row?.containerDelta,'Изменение тюбиков',true);
    const actualContainerCount=count(row?.actualContainerCount,'Фактические тюбики');
    if(!id||!(quantity>0||containerDelta!==null&&containerDelta!==0||kind==='ADJUSTMENT'&&actualContainerCount!==null))continue;
    const item=byId.get(id);
    if(!item)throw Error('Одна из позиций склада не найдена');
    const unit=txt(row.quantityUnit);
    if(unit){
      const net=item.grossWeight!=null&&item.tareWeight!=null?num(item.grossWeight)-num(item.tareWeight):null;
      quantity=stockQuantityForUnit({...item,netPackageWeight:net},quantity,unit);
      if(canonicalInventoryUnit(unit)==='шт.'&&canonicalInventoryUnit(item.unit)==='шт.'&&!Number.isSafeInteger(quantity))
        throw Error('Количество штук должно быть целым');
    }
    const discount=positive(row.discountPercent);
    // The book balance can be negative; the physical count cannot.
    const expectedQuantity=row.expectedQuantity==null||row.expectedQuantity===''?null:num(row.expectedQuantity,NaN);
    if(expectedQuantity!==null&&!Number.isFinite(expectedQuantity))throw Error('Некорректный учётный остаток.');
    result.push({itemId:id,quantity,direction,storageLocationId:txt(row.storageLocationId)||'primary',quantityUnit:unit,
      unitCost:positive(row.unitCost??row.actualPrice),expectedQuantity,actualQuantity:positive(row.actualQuantity),
      containerDelta,expectedContainerCount:count(row.expectedContainerCount,'Учётные тюбики'),actualContainerCount,
      supplier:txt(row.supplier),offerId:txt(row.offerId),listPrice:positive(row.listPrice),
      discountPercent:discount==null?null:Math.min(100,discount),note:txt(row.note)});
  }
  return result;
}
export function planPhysicalMovement({kind,rows,items,normalizeOnly}){
  const lines=normalizePhysicalLines(kind,rows,items);
  if(normalizeOnly)return {lines};
  if(!lines.length)throw Error('Добавьте хотя бы одну позицию');
  const known=new Map(items.map(item=>[item.itemId,item.containerCount==null?null:Number(item.containerCount)]));
  return {lines:lines.map(line=>{
    const before=known.get(line.itemId);
    let next=before,delta=line.containerDelta;
    if(delta!==null&&line.actualContainerCount===null){
      if(kind==='RECEIPT'&&delta<0)throw Error('Приход не может уменьшать число тюбиков.');
      if(['CONSUMPTION','SALE','WRITE_OFF'].includes(kind)&&delta>0)throw Error('Расход не может увеличивать число тюбиков.');
    }
    if(kind==='ADJUSTMENT'&&line.actualContainerCount!==null){
      if(line.expectedContainerCount!==before)throw Error('Количество тюбиков изменилось. Повторите инвентаризацию.');
      next=line.actualContainerCount;
      delta=before===null?null:next-before;
    }else if(line.actualContainerCount!==null){
      throw Error('Фактическое число тюбиков задаётся только инвентаризацией.');
    }else if(delta!==null&&before!==null){
      next=before+delta;
      if(next<0){
        if(!['SALE','CONSUMPTION'].includes(kind))throw Error('Нельзя списать больше тюбиков, чем числится.');
        // Quantity in the real stock unit can be negative, but a counted
        // physical container total is no longer known until inventory.
        next=null;
      }
    }
    known.set(line.itemId,next);
    return {...line,beforeContainers:before,nextContainers:next,plannedContainerDelta:delta,
      expectedContainerCount:kind==='ADJUSTMENT'&&line.actualContainerCount!==null?before:line.expectedContainerCount};
  })};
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

export function planResourceUse({quantity,limit,unit,action,stockQuantity,progress,available}) {
  const EPSILON = 0.000001;
  const amount = quantity == null || quantity === '' ? null : Number(String(quantity).replace(',', '.'));
  if (amount === null) throw Error('Укажите позицию и количество использования.');
  if (!Number.isFinite(amount) || amount <= 0)
    throw Error('Количество использования: укажите положительное число.');
  if (!(Number(limit) > 0) || !unit) throw Error('Сначала настройте ресурс в карточке товара.');
  const next = Number(progress) + amount;
  const units = action === 'WRITE_OFF' ? Math.floor((next + EPSILON) / Number(limit)) : 0;
  const remaining = action === 'WRITE_OFF' ? Math.max(0, next - units * Number(limit)) : next;
  const stockAmount = Number(stockQuantity ?? 1);
  if (Number(available) + EPSILON < Math.max(units * stockAmount, stockAmount))
    throw Error('Недостаточно товара для использования в выбранном месте хранения.');
  const round = value => Math.round(value * 1000) / 1000;
  return { amount, remaining: round(remaining), writeOffQuantity: units ? round(units * stockAmount) : null,
    lineNote: 'Использование: ' + String(amount) + ' ' + unit };
}

export function planStorageLocation({operation,name,otherNames,balances,unfinished}) {
  if (operation === 'archive') {
    if (balances.some(value => Math.abs(Number(value)) > 0.000001))
      throw Error('Нельзя закрыть место хранения с остатками.');
    if (unfinished) throw Error('Здесь есть незавершённый ресурс использования.');
    return { archive: true };
  }
  if (operation !== 'rename') throw Error('Некорректное действие с местом хранения.');
  const label = String(name ?? '').trim();
  if (!label || label.length > 120) throw Error('Название места хранения: 1–120 символов.');
  const key = value => String(value).toLocaleLowerCase('ru-RU');
  if (key(label) === 'основное' || otherNames.some(other => key(other) === key(label)))
    throw Error('Такое место хранения уже существует.');
  return { name: label };
}
