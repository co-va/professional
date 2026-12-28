import {priceForExpenseAt} from '../../core/inventory/warehouse-pricing.js';
import {currentStockAmount} from '../../core/inventory/consumption-group-totals.js';
import { zonedDateTimeToDate } from '../../core/time/zone.js';
import { canonicalInventoryUnit, stockQuantityForUnit } from './stock-movement-quantity.mjs';
import {projectConsumptionGroups} from './consumption-group-plan.mjs';

const arr=value=>Array.isArray(value)?value:[];
const obj=value=>value&&typeof value==='object'&&!Array.isArray(value)?value:{};
const text=value=>String(value??'').trim();
const day=value=>String(value instanceof Date?value.toISOString():value??'').slice(0,10);
const key=(procedureId,itemId)=>JSON.stringify([procedureId,itemId]);

// Compatibility with the units already stored in existing recipes. Keep
// these conversions until the existing movement owner is removed, not as
// an alternate pricing calculator for stock cards.

function expenseRate(item,visitDay) {
  const valid=arr(item.unitCostPeriods).flatMap(row=>{
    const effectiveFrom=day(row.effectiveFrom);
    if(!effectiveFrom||row.unitCost==null)return [];
    const unitCost=Number(row.unitCost);
    if(!Number.isFinite(unitCost)||unitCost<0)throw Error('Некорректная сохранённая себестоимость.');
    return [{effectiveFrom,unitCost}];
  }).sort((a,b)=>a.effectiveFrom.localeCompare(b.effectiveFrom));
  return priceForExpenseAt(valid,visitDay,()=>{
    const unitCost=currentStockAmount(item,1);
    return unitCost==null?null:{unitCost};
  })?.unitCost??null;
}

// Norms are a separate estimate. They never create movements on individual
// inventory items. An explicit product (including used with no measure)
// suppresses all norms for that procedure, not for the whole appointment.
export function planServiceGroupExpenses(facts,templates,phase){
  if(phase!=='posted'||!Array.isArray(facts.consumptionGroups)||!Array.isArray(facts.procedureGroupNorms))return [];
  const events=arr(facts.events).slice().sort((a,b)=>text(a?.at).localeCompare(text(b?.at)));
  let noShow=text(facts.record?.historicalVisit)==='Не пришёл';
  if(['Отменил','Удалена'].includes(text(facts.record?.historicalAction))||events.some(e=>text(e?.type)==='cancelled'))return [];
  for(const event of events){
    const type=text(event?.type);
    if(type==='no-show')noShow=true;
    if(type==='arrived'||type==='attendance-cleared')noShow=false;
  }
  if(noShow)return [];
  const explicit=new Set(templates.filter(t=>t.groups.some(g=>g.items.length)).map(t=>t.procedureId));
  const historicalIds=new Set(arr(facts.record?.historicalProcedureIds).map(text));
  const serviceIds=new Set(arr(facts.record?.procedures).map(p=>text(p.id)).filter(id=>!historicalIds.has(id)));
  const active=new Map(facts.consumptionGroups.filter(g=>!g.archivedAt).map(g=>[text(g.groupId),g]));
  const visitDay=day(facts.record?.date);
  const from=/^\d{2}:\d{2}$/.test(text(facts.record?.from))?text(facts.record.from):'12:00';
  const date=zonedDateTimeToDate(visitDay+'T'+from,facts.timeZone);
  const old=arr(facts.record?.consumptionGroupExpenses);
  const toBeRestored=new Map();
  for(const movement of arr(facts.movements)){
    if(explicit.has(text(movement.procedureKey)))continue;
    for(const line of arr(movement.lines)){
      const id=text(line.item?.itemId),quantity=Number(line.quantity);
      if(id&&Number.isFinite(quantity))toBeRestored.set(id,(toBeRestored.get(id)||0)+(line.direction==='OUT'?quantity:-quantity));
    }
  }
  const stock=arr(facts.consumptionGroupStock).map(item=>({...item,
    balance:Number(item.balance||0)+(toBeRestored.get(item.itemId)||0)}));
  const amountOnVisit=(item,balance)=>{
    const rate=expenseRate(item,visitDay);
    return rate==null?null:balance*rate;
  };
  const rates=new Map(projectConsumptionGroups({groups:[...active.values()],stock},amountOnVisit).groups
    .map(g=>[g.groupId,g.averageUnitCost]));
  const rows=old.filter(row=>historicalIds.has(text(row.procedureId))),seen=new Set();
  for(const entry of facts.procedureGroupNorms.map(obj)){
    const procedureId=text(entry.procedureId);
    if(!serviceIds.has(procedureId)||explicit.has(procedureId))continue;
    const saved=old.filter(row=>row.procedureId===procedureId);
    // Keep the quantities and historical average attached to an already
    // recorded group estimate when the service price list changes later.
    const norms=saved.length?saved:arr(entry.norms);
    for(const norm of norms.map(obj)){
      const groupId=text(norm.groupId),group=active.get(groupId),identity=key(procedureId,groupId);
      const unit=canonicalInventoryUnit(norm.unit),quantity=Math.round(Number(norm.quantity)*1000)/1000;
      if(seen.has(identity)||!groupId||!unit||!(quantity>0)||quantity>=100000000||!group&&!saved.length)continue;
      if(!saved.length&&canonicalInventoryUnit(group.unit)!==unit)continue;
      seen.add(identity);
      const matchingGroup=group&&canonicalInventoryUnit(group.unit)===unit;
      const unitCost=(matchingGroup?rates.get(groupId):null)??(saved.length?norm.unitCost??null:null);
      if(!date||!Number.isFinite(date.getTime()))throw Error('Дата записи не определена.');
      rows.push({procedureId,groupId,name:text(saved.length?norm.name:group.name).slice(0,120),unit,quantity,unitCost,occurredAt:date.toISOString(),
        amount:unitCost===null?null:Math.round(unitCost*quantity*100)/100});
    }
  }
  return rows;
}

/** Professional's deterministic movement plan. The caller chooses when
 * a recipe becomes final. Core supplies a dated snapshot and must commit
 * a plan only when the record and stock versions still match. */
export function planRecordConsumption(facts,input,{phase}={}) {
  if(!['draft','posted','reverse'].includes(phase))throw Error('Не указан этап расхода.');
  const record=obj(facts?.record),body=obj(input);
  const items=new Map(arr(facts?.items).map(item=>[item.itemId,item]));
  const validProcedures=new Set(arr(record.procedures).map(p=>text(p.id)));
  const historicalIds=new Set(arr(record.historicalProcedureIds).map(text));
  const savedHistorical=arr(record.consumableTemplates).filter(template=>historicalIds.has(text(template?.procedureId)));
  const supplied=phase==='reverse'?[]:body.templates;
  if(!Array.isArray(supplied)||supplied.length>100)throw Error('Некорректный шаблон расхода.');
  // A client that edits a current recipe must not accidentally erase a
  // separately retained historical recipe. Explicitly clearing its row is
  // still allowed in the existing editor.
  const source=phase==='reverse'?[]:[...supplied,...savedHistorical.filter(saved=>
    !supplied.some(template=>text(template?.procedureId)===text(saved.procedureId)))];
  if(source.length>100)throw Error('Некорректный шаблон расхода.');
  const recipeShape=template=>JSON.stringify(arr(template?.groups).map(group=>({name:text(group?.name),items:arr(group?.items).map(row=>({
    itemId:text(row?.itemId),quantity:row?.quantity==null||row.quantity===''?null:Number(row.quantity),unit:canonicalInventoryUnit(row?.unit)||'',used:row?.used===true
  }))})));
  const templates=[],desired=new Map(),seen=new Set();
  for(const raw of source){
    const t=obj(raw),procedureId=text(t.procedureId),groups=[];
    if(!procedureId||!validProcedures.has(procedureId)||seen.has(procedureId)||!Array.isArray(t.groups)||t.groups.length>100)
      throw Error('Некорректный шаблон услуги.');
    seen.add(procedureId);
    const archived=savedHistorical.find(template=>text(template.procedureId)===procedureId);
    // Unchanged historical facts can refer to a now archived item. They
    // are not a new expense and must not prevent unrelated recipe editing.
    if(archived&&recipeShape(archived)===recipeShape(t)){
      templates.push(archived);
      continue;
    }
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
  const historicalUnchanged=new Set();
  if(phase!=='reverse'){
    for(const id of historicalIds){
      const saved=savedHistorical.find(template=>text(template.procedureId)===id);
      const next=templates.find(template=>text(template.procedureId)===id);
      if(recipeShape(saved)===recipeShape(next))historicalUnchanged.add(id);
    }
  }
  const preservedHistoricalMovement=arr(facts.movements).some(movement=>historicalUnchanged.has(text(movement.procedureKey)));
  const consumptionGroupExpenses=planServiceGroupExpenses(facts,templates,phase);
  const plan={stockVersion:facts.stockVersion,recordId:record.id,
    recipe:phase==='reverse'?null:{templates,posted:phase==='posted'&&(templates.length>0||consumptionGroupExpenses.length>0||preservedHistoricalMovement),note,
      ...(Array.isArray(facts.procedureGroupNorms)?{consumptionGroupExpenses}:{})},movements:[]};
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
    if(historicalUnchanged.has(procedureId))continue;
    const delta=Math.round(((after?.amount??0)-(old?.amount??0))*1000)/1000;
    if(!delta)continue;
    const item=items.get(itemId);
    if(delta>0&&(item.archivedAt||item.canConsume===false))throw Error('Товар недоступен для расхода: '+item.name);
    const group=changes.get(procedureId)??{out:[],returns:[]};
    if(delta>0)group.out.push({itemId,quantity:delta,direction:'OUT',unitCost:expenseRate(item,visitDay)});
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
