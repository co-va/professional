import { zonedDateTimeToDate } from '../../core/time/zone.js';

const arr=value=>Array.isArray(value)?value:[];
const obj=value=>value&&typeof value==='object'&&!Array.isArray(value)?value:{};
const text=value=>String(value??'').trim();
const day=value=>String(value instanceof Date?value.toISOString():value??'').slice(0,10);
const key=(procedureId,itemId)=>JSON.stringify([procedureId,itemId]);

// Compatibility with the units already stored in existing recipes. Keep
// these conversions until the existing movement owner is removed, not as
// an alternate pricing calculator for stock cards.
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

function stockQuantityForUnit(item, quantity, enteredUnit, roundToStockPrecision = true) {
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
    const capacity = Number.isFinite(specifiedSize) && specifiedSize > 0 ? specifiedSize
      : stock === 'г' && Number.isFinite(netMass) && netMass > 0 ? netMass : null;
    if (capacity === null) throw new Error(
      requested === 'уп.' ? 'Укажите количество внутри упаковки' : 'Сначала укажите содержимое одной штуки',
    );
    return finish(quantity * capacity);
  }
  throw new Error('Нельзя пересчитать единицу списания в единицу складского учёта');
}


function datedRate(periods,visitDay) {
  let chosen=null;
  for (const row of arr(periods)) {
    const date=day(row.effectiveFrom);
    if(!date||date>visitDay||row.unitCost==null||chosen&&date<=chosen.date)continue;
    const value=Number(row.unitCost);
    if(!Number.isFinite(value)||value<0)throw Error('Некорректная сохранённая себестоимость.');
    chosen={date,value};
  }
  return chosen?.value??null;
}

/** Professional's deterministic movement plan. The caller chooses when
 * a recipe becomes final. Core supplies a dated snapshot and must commit
 * a plan only when the record and stock versions still match. */
export function planRecordConsumption(facts,input,{phase}={}) {
  if(!['draft','posted','reverse'].includes(phase))throw Error('Не указан этап расхода.');
  const record=obj(facts?.record),body=obj(input);
  const items=new Map(arr(facts?.items).map(item=>[item.itemId,item]));
  const validProcedures=new Set(arr(record.procedures).map(p=>text(p.id)));
  const source=phase==='reverse'?[]:body.templates;
  if(!Array.isArray(source)||source.length>100)throw Error('Некорректный шаблон расхода.');
  const templates=[],desired=new Map(),seen=new Set();
  for(const raw of source){
    const t=obj(raw),procedureId=text(t.procedureId),groups=[];
    if(!procedureId||!validProcedures.has(procedureId)||seen.has(procedureId)||!Array.isArray(t.groups)||t.groups.length>100)
      throw Error('Некорректный шаблон услуги.');
    seen.add(procedureId);
    for(const entry of t.groups){
      const group=obj(entry),rows=[];
      if(!Array.isArray(group.items)||group.items.length>200)throw Error('Некорректные материалы.');
      for(const row of group.items.map(obj)){
        const itemId=text(row.itemId),quantity=Number(row.quantity),unit=canonicalInventoryUnit(row.unit),item=items.get(itemId);
        if(!itemId||!Number.isFinite(quantity)||quantity<=0||quantity>100000000||!unit)
          throw Error('Укажите товар, количество и единицу расхода.');
        if(!item)throw Error('Складская позиция расхода не найдена.');
        const contents=item.grossWeight!=null&&item.tareWeight!=null?Number(item.grossWeight)-Number(item.tareWeight):null;
        const amount=stockQuantityForUnit({...item,netPackageWeight:contents},quantity,unit);
        if(!(amount>0)||!Number.isFinite(amount))throw Error('Некорректное количество: '+item.name);
        if(unit==='шт.'&&canonicalInventoryUnit(item.unit)==='шт.'&&!Number.isSafeInteger(amount))
          throw Error('Количество штук должно быть целым');
        if(phase==='draft'&&(item.archivedAt||item.canConsume===false))throw Error('Товар недоступен для расхода: '+item.name);
        rows.push({itemId,quantity,unit});
        const k=key(procedureId,itemId),existing=desired.get(k)??{procedureId,itemId,amount:0};
        existing.amount+=amount;
        desired.set(k,existing);
      }
      if(rows.length)groups.push({name:text(group.name).slice(0,120),items:rows});
    }
    if(groups.length)templates.push({procedureId,groups});
  }
  const note=phase==='reverse'||!Object.hasOwn(body,'note')?record.consumablesNote??'':body.note??'';
  if(typeof note!=='string')throw Error('Примечание должно быть текстом.');
  const plan={stockVersion:facts.stockVersion,recordId:record.id,
    recipe:phase==='reverse'?null:{templates,posted:phase==='posted'&&templates.length>0,note},movements:[]};
  if(phase==='draft')return plan;
  const previous=new Map(),when=new Map();
  for(const m of arr(facts.movements))for(const line of arr(m.lines)){
    const procedureId=text(m.procedureKey),itemId=text(line.item?.itemId),k=key(procedureId,itemId);
    if(!items.has(itemId))throw Error('Складская позиция расхода не найдена.');
    if(!when.has(procedureId))when.set(procedureId,new Date(m.occurredAt).toISOString());
    const row=previous.get(k)??{procedureId,itemId,amount:0,unitCost:line.costKnown===false?null:Number(line.unitCost)};
    row.amount+=(line.direction==='OUT'?1:-1)*Number(line.quantity);
    previous.set(k,row);
  }
  if(!desired.size&&!previous.size)return plan;
  const visitDay=day(record.date),from=/^\d{2}:\d{2}$/.test(text(record.from))?text(record.from):'12:00';
  const date=zonedDateTimeToDate(visitDay+'T'+from,facts.timeZone);
  if(!date||!Number.isFinite(date.getTime()))throw Error('Дата записи не определена.');
  const changes=new Map();
  for(const k of new Set([...desired.keys(),...previous.keys()])){
    const after=desired.get(k),old=previous.get(k),{procedureId,itemId}=after??old;
    const delta=Math.round(((after?.amount??0)-(old?.amount??0))*1000)/1000;
    if(!delta)continue;
    const item=items.get(itemId);
    if(delta>0&&(item.archivedAt||item.canConsume===false))throw Error('Товар недоступен для расхода: '+item.name);
    const group=changes.get(procedureId)??{out:[],returns:[]};
    if(delta>0)group.out.push({itemId,quantity:delta,direction:'OUT',unitCost:datedRate(item.unitCostPeriods,visitDay)});
    else group.returns.push({itemId,quantity:-delta,direction:'IN',unitCost:old?.unitCost??null});
    changes.set(procedureId,group);
  }
  for(const [procedureKey,group] of changes){
    const common={procedureKey,occurredAt:when.get(procedureKey)??date.toISOString()};
    if(group.returns.length)plan.movements.push({...common,kind:'CORRECTION',lines:group.returns});
    if(group.out.length)plan.movements.push({...common,kind:'CONSUMPTION',lines:group.out});
  }
  return plan;
}
