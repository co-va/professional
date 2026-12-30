import { canonicalInventoryUnit, inventoryCardReceiptUnit, stockQuantityForUnit } from './stock-movement-quantity.js';
import { netStocktakeGrams } from './completeness.js';

const text=value=>String(value??'').trim();
const list=value=>Array.isArray(value)?value:[];
const number=value=>value==null||text(value)===''?NaN:Number(value);
const round=value=>Math.round(value*1000)/1000;
export const packingProductName=item=>text(item?.shortName)||text(item?.name)||text(item?.catalogName)||text(item?.itemId);
const personKeys=record=>[record?.person?.key,record?.person?.id].map(text).filter(Boolean);
const moment=record=>text(record?.date).slice(0,10)+'T'+(text(record?.from)||'00:00');
const groupMeta=row=>({...((typeof row.groupName==='string')?{groupName:row.groupName}:{}),...(Number.isInteger(row.groupIndex)&&row.groupIndex>=0?{groupIndex:row.groupIndex}:{})});
export const flattenRecipeGroups=groups=>list(groups).flatMap((group,groupIndex)=>list(group.items).filter(item=>item&&[item.itemId,item.itemName,item.name].some(v=>text(v))).map(item=>({...item,groupIndex,groupName:text(group.name)})));
export function recipeGroups(items){
  const groups=new Map();
  for(const item of list(items)){const index=Number.isInteger(item.groupIndex)?item.groupIndex:0;if(!groups.has(index))groups.set(index,{name:text(item.groupName),items:[]});groups.get(index).items.push({...item});}
  return [...groups.entries()].sort(([a],[b])=>a-b).map(([,group])=>group);
}
export function isPastRecipeRecord(record,date){const day=text(record.date).slice(0,10);return record.status!=='cancelled'&&record.attendance!=='no-show'&&day&&(!date||day<date||day===date&&(record.completed||record.attendance==='arrived'||record.consumablesPosted===true));}
export function recipeChoices(records,personIds,procedureId,excludedRecordId=''){
  const identities=new Set(personIds.map(text).filter(Boolean));
  return list(records).filter(record=>text(record.id)!==excludedRecordId&&record.status!=='cancelled'&&record.attendance!=='no-show'&&personKeys(record).some(id=>identities.has(id)))
    .sort((a,b)=>moment(b).localeCompare(moment(a))).flatMap(record=>{
      const template=list(record.consumableTemplates).find(template=>text(template.procedureId)===text(procedureId));
      const items=flattenRecipeGroups(template?.groups);
      return items.length?[{id:text(record.id),date:record.date,from:record.from,items}]:[];
    });
}
export function normalizeRecipe(items,catalog,{allowUnresolved=false}={}){
  const mapped=new Map(catalog.map(item=>[text(item.itemId),item]));
  return list(items).map(row=>{
    const item=mapped.get(text(row.itemId));
    const quantity=number(row.quantity),unit=canonicalInventoryUnit(row.unit)||'';
    const unresolved={itemId:text(row.itemId)||null,itemName:text(row.itemName||row.name||item?.name||row.itemId)||'Неизвестный расходник',quantity:Number.isFinite(quantity)&&quantity>0?quantity:null,unit,...groupMeta(row)};
    try{
      if(!item)throw Error('В рецепте есть отсутствующая складская позиция. Выберите её вручную.');
      if(!(quantity>0))throw Error('В рецепте есть позиция без количества. Укажите её вручную.');
      if(!unit)throw Error('В рецепте неизвестная единица расхода.');
      const converted=stockQuantityForUnit(item,quantity,unit,false);
      if(!(converted>0)||!Number.isFinite(converted))throw Error('Не удалось пересчитать единицу рецепта.');
      return {itemId:text(item.itemId),quantity,unit,...groupMeta(row)};
    }catch(error){if(allowUnresolved)return unresolved;throw error;}
  });
}
export function upcomingRows(records){
  return list(records).filter(r=>r.status!=='cancelled'&&!r.completed&&r.attendance!=='no-show'&&!r.attendance)
    .flatMap(record=>list(record.procedures).filter(p=>text(p.id)).map(p=>({
      key:crypto.randomUUID(),recordId:text(record.id),personKey:personKeys(record)[0]||'',personName:[record.person?.name,record.person?.surname].filter(Boolean).join(' ')||text(record.person?.id),procedureId:text(p.id),procedureName:p.name||p.title||text(p.id),recipeRecordId:null,recipeItems:[],
    }))).filter(row=>row.personKey);
}
export function addPlannedClient(rows,next,identityKeys=key=>[key]){
  const same=row=>identityKeys(next.personKey).includes(row.personKey)&&row.procedureId===next.procedureId;
  if(next.recordId){
    if(rows.some(row=>row.recordId===next.recordId&&row.procedureId===next.procedureId))return rows;
    const index=rows.findIndex(row=>!row.recordId&&same(row));
    if(index>=0)return rows.map((row,i)=>i===index?{...row,recordId:next.recordId}:row);
  }else if(rows.some(same))return rows;
  return [...rows,next];
}
// Packing is per client and date, not per workplace. Retain the identity and
// name of historical services even if no longer offered in the active catalogue.
export function packingClientProcedures(procedures,records,personIds,date){
  const ids=new Set(personIds.map(text)),byId=new Map(list(procedures).filter(p=>text(p.id)).map(p=>[text(p.id),p]));
  const visits=list(records).filter(r=>isPastRecipeRecord(r,date)&&personKeys(r).some(key=>ids.has(key))).sort((a,b)=>moment(b).localeCompare(moment(a)));
  for(const visit of visits)for(const template of list(visit.consumableTemplates)){
    const id=text(template.procedureId);
    if(!id||byId.has(id)||!flattenRecipeGroups(template.groups).length)continue;
    const historical=list(visit.procedures).find(p=>text(p.id)===id);
    byId.set(id,{id,name:text(historical?.name||historical?.title||template.procedureName)||id});
  }
  return [...byId.values()];
}
export function packingClientVisits(records,procedures,personIds,date){
  const ids=new Set(personIds.map(text)),allowed=new Set(procedures.map(p=>text(p.id)));
  return list(records).filter(r=>isPastRecipeRecord(r,date)&&personKeys(r).some(key=>ids.has(key))&&list(r.consumableTemplates).some(t=>allowed.has(text(t.procedureId))&&flattenRecipeGroups(t.groups).length)).sort((a,b)=>moment(b).localeCompare(moment(a)));
}
export function latestExpectedClient(person,records,procedures,personIds,date,catalog){
  const byProcedure=new Map(procedures.map(p=>[text(p.id),p]));
  const visit=packingClientVisits(records,procedures,personIds,date)[0];
  const personName=[person.name,person.surname].filter(Boolean).join(' ')||text(person.id)||text(person.key);
  const base={personKey:text(person.key),personName,recordId:null};
  if(!visit)return [{...base,key:crypto.randomUUID(),procedureId:'',procedureName:'',recipeRecordId:null,recipeItems:[]}];
  return list(visit.consumableTemplates).filter(t=>byProcedure.has(text(t.procedureId))&&flattenRecipeGroups(t.groups).length).map(t=>{
    const procedure=byProcedure.get(text(t.procedureId));
    return {...base,key:crypto.randomUUID(),procedureId:text(t.procedureId),procedureName:text(procedure.name||procedure.title)||text(t.procedureId),recipeRecordId:text(visit.id),recipeItems:normalizeRecipe(flattenRecipeGroups(t.groups),catalog,{allowUnresolved:true})};
  });
}
const sameIdentity=(left,right,identityKeys)=>Boolean(left&&right)&&(identityKeys(left).includes(right)||identityKeys(right).includes(left));
export function groupPackingClients(rows,identityKeys=key=>[key]){
  const groups=[];
  for(const row of list(rows)){
    const group=groups.find(g=>row.recordId?g.recordId===row.recordId:!g.recordId&&sameIdentity(g.personKey,row.personKey,identityKeys));
    if(group)group.rows.push(row);
    else groups.push({key:row.key,personKey:row.personKey,personName:row.personName,recordId:row.recordId||null,rows:[row]});
  }
  return groups;
}
export function addExpectedClients(rows,next,identityKeys=key=>[key]){
  const person=next[0];
  return !person||rows.some(row=>sameIdentity(row.personKey,person.personKey,identityKeys))?rows:[...rows,...next];
}
export function mergeBookedClients(rows,booked,identityKeys=key=>[key]){
  let result=[...rows];
  for(const visit of groupPackingClients(booked,identityKeys)){
    const existing=result.filter(r=>r.recordId===visit.recordId);
    const expected=existing.length?[]:result.filter(r=>!r.recordId&&sameIdentity(r.personKey,visit.personKey,identityKeys));
    const retained=expected.filter(r=>text(r.procedureId)||list(r.recipeItems).length).map(r=>({...r,recordId:visit.recordId}));
    if(expected.length)result=result.filter(r=>!expected.includes(r)).concat(retained);
    // A selected real visit replaces one expected visit; local recipe edits take precedence.
    const current=[...existing,...retained];
    result.push(...visit.rows.filter(row=>!current.some(c=>c.procedureId===row.procedureId)));
  }
  return result;
}
// Packed gram quantities are the measured gross of the entered container count.
// The packing sheet follows the consumption measure, not an internal stock unit.
// A gram-based dye can legitimately be accounted for as fractional pieces.
export function packingMeasure(item){
  const stock=canonicalInventoryUnit(item.unit)||item.unit;
  const consume=canonicalInventoryUnit(item.consumeUnit)||canonicalInventoryUnit(item.nominalUnit);
  if(['шт.','уп.'].includes(stock)&&['г','мл'].includes(consume)){
    try{
      const factor=stockQuantityForUnit(item,1,consume,false);
      if(Number.isFinite(factor)&&factor>0)return {unit:consume,perStock:1/factor};
    }catch{/* no documented conversion: retain the known stock unit */}
  }
  return {unit:stock,perStock:1};
}
export function packingPackage(item){
  const {unit,perStock}=packingMeasure(item),packageUnit=inventoryCardReceiptUnit(item);
  if(!['г','мл'].includes(unit)||!packageUnit||packageUnit===unit)return null;
  try{
    const factor=stockQuantityForUnit(item,1,packageUnit,false)*perStock;
    return Number.isFinite(factor)&&factor>0?{factor,packageUnit}:null;
  }catch{return null;}
}
export function packingBreakdown(item,amount){
  const pack=packingPackage(item);
  if(!pack||!Number.isFinite(amount)||amount<0)return null;
  const count=Math.floor((amount+1e-8)/pack.factor);
  return {...pack,count,loose:round(Math.max(0,amount-count*pack.factor))};
}
export function packingReserve(item,count,loose){
  const pack=packingPackage(item),pieces=number(count),rest=number(loose);
  const c=Number.isNaN(pieces)&&text(count)===''?0:pieces;
  const r=Number.isNaN(rest)&&text(loose)===''?0:rest;
  if(!Number.isSafeInteger(c)||c<0||!Number.isFinite(r)||r<0||
    c>0&&!pack)throw Error('Проверьте количество резерва');
  if(['шт.','уп.'].includes(packingMeasure(item).unit)&&!Number.isSafeInteger(r))throw Error('Укажите целое количество');
  const total=round(c*(pack?.factor||0)+r);
  if(!Number.isFinite(total)||total>999999999)throw Error('Проверьте количество резерва');
  return total;
}
// As in stocktake, the measured mass is gross, never nominal contents plus grams.
function packingGathered(item,count,weight){
  const {unit}=packingMeasure(item);
  if(unit==='г'){
    if(count>0)return weight>0?netStocktakeGrams({gross:weight,containers:count,tareWeight:item.tareWeight}):0;
    return weight;
  }
  return packingReserve(item,['шт.','уп.'].includes(unit)?'':count,['шт.','уп.'].includes(unit)?count:weight);
}
// Store the physical count and measured gross separately using the existing plan row units.
export function packingPackedRows(item,count,loose){
  const {unit}=packingMeasure(item),pack=packingPackage(item),countUnit=unit==='г'?inventoryCardReceiptUnit(item):pack?.packageUnit;
  const pieceOnly=['шт.','уп.'].includes(unit);
  const pieces=Number(count||0),rest=Number(loose||0);
  if(!Number.isSafeInteger(pieces)||pieces<0||!Number.isFinite(rest)||rest<0||pieces>999999999||rest>999999999||(!pieceOnly&&pieces>0&&!countUnit))throw Error('Проверьте количество взятого продукта');
  const total=packingGathered(item,pieces,rest);
  const rows=[];
  if(pieceOnly)return [{itemId:text(item.itemId),quantity:total,unit}];
  if(countUnit&&pieces>0)rows.push({itemId:text(item.itemId),quantity:pieces,unit:countUnit});
  if(rest>0||!rows.length)rows.push({itemId:text(item.itemId),quantity:rest,unit});
  return rows;
}
export function packingPackedFields(item,rows){
  const {unit,perStock}=packingMeasure(item),pack=packingPackage(item),pieceOnly=['шт.','уп.'].includes(unit),countUnit=unit==='г'?inventoryCardReceiptUnit(item):pack?.packageUnit;
  let count=0,loose=0;
  for(const row of list(rows)){
    if(text(row.itemId)!==text(item.itemId)||!(Number(row.quantity)>0))continue;
    const source=canonicalInventoryUnit(row.unit);
    if(countUnit&&source===countUnit&&Number.isSafeInteger(Number(row.quantity))){count+=Number(row.quantity);continue;}
    try{
      const amount=stockQuantityForUnit(item,Number(row.quantity),row.unit,false)*perStock;
      if(pieceOnly)count+=amount;else loose+=amount;
    }catch{/* packingTotals reports unresolved quantities */}
  }
  return {count:round(count),loose:round(loose),countUnit:pieceOnly?unit:countUnit||null,looseUnit:pieceOnly?null:unit};
}
export function packingCoverage(required,gathered){
  const gap=round(gathered-required);
  return {value:gap<0?gap:gathered,state:gap<0?'short':gap===0?'exact':'surplus'};
}
// Replace demand in the plan's snapshots; never change a historical Record.
export function replacePackingProduct(plan,sourceId,targetId,catalog){
  if(sourceId===targetId)return plan;
  const source=catalog.find(i=>text(i.itemId)===sourceId),target=catalog.find(i=>text(i.itemId)===targetId);
  if(!source||!target)throw Error('Выберите продукт из склада');
  const from=packingMeasure(source),to=packingMeasure(target);
  const replace=row=>{
    if(text(row.itemId)!==sourceId)return row;
    if(from.unit!==to.unit)throw Error('Выберите продукт с той же единицей расхода');
    let quantity=row.quantity;
    if(quantity!=null){
      quantity=round(stockQuantityForUnit(source,Number(quantity),row.unit,false)*from.perStock);
      stockQuantityForUnit(target,quantity,to.unit,false);
    }
    return {...row,itemId:targetId,quantity,unit:to.unit,...('itemName' in row?{itemName:packingProductName(target)}:{})};
  };
  const clients=list(plan.clients).map(row=>({...row,recipeItems:list(row.recipeItems).map(replace)}));
  const extras=list(plan.extras).map(replace);
  // A different product has different packages. Keep target facts, remove the
  // replaced product's packing entries; do not claim the same tubes were taken.
  const packed=list(plan.packed).filter(row=>text(row.itemId)!==sourceId);
  if(!packed.some(row=>text(row.itemId)===targetId))packed.push({itemId:targetId,quantity:0,unit:to.unit});
  return {...plan,clients,extras,packed};
}
// The plan's ordered packed array is the document's own ordering. A complete
// position list contains a zero fact for any position with no packed quantity.
// Old partial packed lists use canonical warehouse order until saved.
export function packingStoredOrder(plan,catalog){
  const actual=packingTotals(plan,catalog).rows.map(row=>row.itemId),known=new Set(actual);
  const saved=[...new Set(list(plan.packed).map(row=>text(row.itemId)))].filter(id=>known.has(id));
  return saved.length===actual.length?saved:[];
}
export function packingOrderedFacts(facts,rows){
  const pending=new Map();
  for(const fact of list(facts)){
    const id=text(fact.itemId);
    if(!pending.has(id))pending.set(id,[]);
    pending.get(id).push(fact);
  }
  const ordered=[];
  for(const row of rows){
    const same=pending.get(row.itemId);
    ordered.push(...(same?.length?same:[{itemId:row.itemId,quantity:0,unit:row.unit}]));
    pending.delete(row.itemId);
  }
  // Do not discard existing facts for a historical item absent from this catalog.
  return ordered.concat([...pending.values()].flat());
}
export function removePackingProduct(plan,itemId){
  const keep=row=>text(row.itemId)!==itemId;
  return {...plan,clients:list(plan.clients).map(row=>({...row,recipeItems:list(row.recipeItems).filter(keep)})),extras:list(plan.extras).filter(keep),packed:list(plan.packed).filter(keep)};
}
export function packingCounts(rows){
  const counts=new Map();
  for(const row of rows){
    const unit=row.packedFields.countUnit,count=row.packedFields.count;
    if(unit&&Number.isFinite(count))counts.set(unit,(counts.get(unit)||0)+count);
  }
  return {positions:rows.length,pieces:counts.get('шт.')||0,packages:counts.get('уп.')||0};
}
export function packingTotals(plan,catalog,{selectedItemIds=[],positionOrder=[]}={}){
  const items=new Map(catalog.map(item=>[text(item.itemId),item]));
  const required=new Map(),reserve=new Map(),packed=new Map(),warnings=[];
  const accumulate=(map,rows,label)=>{
    for(const row of list(rows)){
      const item=items.get(text(row.itemId)),quantity=number(row.quantity);
      if(!item){warnings.push(label+': '+(row.itemName||row.itemId||'Расходник')+' — отсутствует складская позиция');continue}
      if(quantity===0&&map===packed){if(!map.has(text(item.itemId)))map.set(text(item.itemId),0);continue;}
      if(!(quantity>0)){warnings.push(label+': '+(item.name||row.itemName)+' — количество не рассчитано');continue;}
      try{
        const amount=stockQuantityForUnit(item,quantity,row.unit,false);
        if(!Number.isFinite(amount)||amount<=0)throw Error('Некорректное количество');
        map.set(text(item.itemId),(map.get(text(item.itemId))||0)+amount);
      }catch(error){warnings.push(label+': '+item.name+' — '+error.message)}
    }
  };
  list(plan.clients).forEach(row=>{
    const label=[row.personName,row.procedureName].filter(Boolean).join(' · ');
    accumulate(required,row.recipeItems,label);
  });
  accumulate(reserve,plan.extras,'Дополнительно');
  for(const row of list(plan.packed)){
    const id=text(row.itemId);
    if(!items.has(id)){warnings.push('Собрано: '+(row.itemName||id)+' — отсутствует складская позиция');continue;}
    packed.set(id,0);
  }
  const ids=new Set([...required.keys(),...reserve.keys(),...packed.keys(),...selectedItemIds.filter(id=>items.has(id))]);
  // Default is warehouse order. A manually arranged plan keeps its own order;
  // newly included products follow it in the canonical warehouse order.
  const ordered=[...new Set([...positionOrder,...items.keys()])].filter(itemId=>items.has(itemId)&&ids.has(itemId));
  const rows=ordered.map(itemId=>{
    const item=items.get(itemId),{unit,perStock}=packingMeasure(item);
    const forecast=round((required.get(itemId)||0)*perStock),extra=round((reserve.get(itemId)||0)*perStock),need=round(forecast+extra),have=plan.storageLocationId?round(Number(list(item.locationBalances).find(l=>text(l.locationId)===text(plan.storageLocationId))?.balance||0)*perStock):null;
    const collect=round(Math.max(0,need-Math.max(0,have??0)));
    const packedFields=packingPackedFields(item,plan.packed);
    let gathered=0;
    try{gathered=round(packingGathered(item,packedFields.count,packedFields.loose));}catch(error){warnings.push('Собрано: '+packingProductName(item)+' — '+error.message);}
    const breakdown=packingBreakdown(item,collect),reserveBreakdown=packingBreakdown(item,extra);
    const packageUnit=breakdown?.packageUnit??null,packages=breakdown?Math.ceil(collect/breakdown.factor):null;
    const coverage=packingCoverage(collect,gathered);
    return {itemId,name:packingProductName(item),unit,forecast,extra,need,have,collect,gathered,breakdown,reserveBreakdown,packedFields,coverage,remaining:round(Math.max(0,collect-gathered)),packages,packageUnit};
  });
  return {rows,warnings};
}
