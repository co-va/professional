import { canonicalInventoryUnit, stockQuantityForUnit } from './stock-movement-quantity.js';

const text=value=>String(value??'').trim();
const list=value=>Array.isArray(value)?value:[];
const number=value=>value==null||text(value)===''?NaN:Number(value);
const round=value=>Math.round(value*1000)/1000;
const personKeys=record=>[record?.person?.key,record?.person?.id].map(text).filter(Boolean);
const moment=record=>text(record?.date).slice(0,10)+'T'+(text(record?.from)||'00:00');
export function recipeChoices(records,personIds,procedureId,excludedRecordId=''){
  const identities=new Set(personIds.map(text).filter(Boolean));
  return list(records).filter(record=>text(record.id)!==excludedRecordId&&record.status!=='cancelled'&&personKeys(record).some(id=>identities.has(id)))
    .sort((a,b)=>moment(b).localeCompare(moment(a))).flatMap(record=>{
      const template=list(record.consumableTemplates).find(template=>text(template.procedureId)===text(procedureId));
      const items=list(template?.groups).flatMap(group=>list(group.items)).filter(item=>item&&[item.itemId,item.itemName,item.name].some(v=>text(v)));
      return items.length?[{id:text(record.id),date:record.date,from:record.from,items}]:[];
    });
}
export function normalizeRecipe(items,catalog,{allowUnresolved=false}={}){
  const mapped=new Map(catalog.map(item=>[text(item.itemId),item]));
  return list(items).map(row=>{
    const item=mapped.get(text(row.itemId));
    const quantity=number(row.quantity),unit=canonicalInventoryUnit(row.unit)||'';
    const unresolved={itemId:text(row.itemId)||null,itemName:text(row.itemName||row.name||item?.name||row.itemId)||'Неизвестный расходник',quantity:Number.isFinite(quantity)&&quantity>0?quantity:null,unit};
    try{
      if(!item)throw Error('В рецепте есть отсутствующая складская позиция. Выберите её вручную.');
      if(!(quantity>0))throw Error('В рецепте есть позиция без количества. Укажите её вручную.');
      if(!unit)throw Error('В рецепте неизвестная единица расхода.');
      const converted=stockQuantityForUnit(item,quantity,unit,false);
      if(!(converted>0)||!Number.isFinite(converted))throw Error('Не удалось пересчитать единицу рецепта.');
      return {itemId:text(item.itemId),quantity,unit};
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
export function packingTotals(plan,catalog){
  const items=new Map(catalog.map(item=>[text(item.itemId),item]));
  const required=new Map(),packed=new Map(),warnings=[];
  const accumulate=(map,rows,label)=>{
    for(const row of list(rows)){
      const item=items.get(text(row.itemId)),quantity=number(row.quantity);
      if(!item){warnings.push(label+': '+(row.itemName||row.itemId||'Расходник')+' — отсутствует складская позиция');continue}
      if(quantity===0&&map===packed)continue;
      if(!(quantity>0)){warnings.push(label+': '+(item.name||row.itemName)+' — количество не рассчитано');continue;}
      try{
        const amount=stockQuantityForUnit(item,quantity,row.unit,false);
        if(!Number.isFinite(amount)||amount<=0)throw Error('Некорректное количество');
        map.set(text(item.itemId),(map.get(text(item.itemId))||0)+amount);
      }catch(error){warnings.push(label+': '+item.name+' — '+error.message)}
    }
  };
  list(plan.clients).forEach(row=>{
    const label=row.personName+' · '+row.procedureName;
    if(!list(row.recipeItems).length)warnings.push(label+': рецепт не рассчитан');
    accumulate(required,row.recipeItems,label);
  });
  accumulate(required,plan.extras,'Дополнительно');
  accumulate(packed,plan.packed,'Собрано');
  const rows=[...required].map(([itemId,amount])=>{
    const item=items.get(itemId),unit=canonicalInventoryUnit(item.unit)||item.unit;
    const need=round(amount),have=plan.storageLocationId?round(Number(list(item.locationBalances).find(l=>text(l.locationId)===text(plan.storageLocationId))?.balance||0)):null;
    const collect=round(Math.max(0,need-(have??0))),gathered=round(packed.get(itemId)||0);
    const factor=Number(item.thresholdStockFactor),packageUnit=canonicalInventoryUnit(item.thresholdUnit||item.receiptUnit);
    const packages=packageUnit&&packageUnit!==unit&&factor>0?Math.ceil(collect/factor):null;
    return {itemId,name:item.name||itemId,unit,need,have,collect,gathered,remaining:round(Math.max(0,collect-gathered)),packages,packageUnit};
  }).sort((a,b)=>a.name.localeCompare(b.name,'ru',{numeric:true}));
  return {rows,warnings};
}
