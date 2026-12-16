import { zonedDateTimeToDate } from '../../core/time/zone.js';
import { canonicalInventoryUnit, stockQuantityForUnit } from './stock-movement-quantity.mjs';

const arr=value=>Array.isArray(value)?value:[];
const obj=value=>value&&typeof value==='object'&&!Array.isArray(value)?value:{};
const text=value=>String(value??'').trim();
const day=value=>String(value instanceof Date?value.toISOString():value??'').slice(0,10);
const key=(procedureId,itemId)=>JSON.stringify([procedureId,itemId]);

// Compatibility with the units already stored in existing recipes. Keep
// these conversions until the existing movement owner is removed, not as
// an alternate pricing calculator for stock cards.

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
        if(!itemId||!item)throw Error('Складская позиция расхода не найдена.');
        if(row.used===true&&(row.quantity===null||row.quantity===undefined||row.quantity==='')){
          if(phase==='draft'&&(item.archivedAt||item.canConsume===false))throw Error('Товар недоступен для расхода: '+item.name);
          rows.push({itemId,quantity:null,unit:unit||'',used:true});
          continue;
        }
        if(!Number.isFinite(quantity)||quantity<=0||quantity>100000000||!unit)
          throw Error('Укажите товар, количество и единицу расхода.');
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
