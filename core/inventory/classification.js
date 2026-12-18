import { stockHierarchyLevel,stockCriterionColor } from './grouping.js';
import { getInventoryCriteria,getInventoryItems,getInventoryClassificationGroups } from './data.js';
import { loadInventoryCriteria,loadInventory,createInventoryCriterion,updateInventoryCriterion,
  createInventoryCriterionValue,updateInventoryCriterionValue,removeInventoryCriterionValueAndAssignments,
  reorderInventoryCriterionValues } from './service.js';
import { openGroupTableEditor } from '../../ui/groups/group-table-editor.js';

// Only these three legacy keys retain the existing InventoryItem columns.
// User-facing names and all additional groups are read from Core.
const LEGACY = [
  {id:'manufacturer',name:'Производитель',legacyField:'manufacturer'},
  {id:'category',name:'Группа',legacyField:'category'},
  {id:'productType',name:'Значение',legacyField:'productType'},
];
const valueText = value => String(value ?? '').trim();
const compare = (a,b) => String(a).localeCompare(String(b),'ru',{numeric:true,sensitivity:'base'});
export const isFixedManufacturerCriterion = group =>
  group?.id === 'manufacturer' || group?.legacyField === 'manufacturer';

export function orderedInventoryCriteria(groups = []) {
  // Manufacturer is the immutable platform-owned root. Only subsequent
  // user-defined groups participate in hierarchy order.
  return [...groups].sort((a,b) =>
    (isFixedManufacturerCriterion(a) ? -1 : isFixedManufacturerCriterion(b) ? 1 : 0)
    || (Number(a.position) || 0) - (Number(b.position) || 0)
    || compare(a.name,b.name));
}


export function inventoryCriterionGroups() {
  const stored = getInventoryCriteria();
  return Array.isArray(stored) ? orderedInventoryCriteria(stored) : LEGACY.map(seed=>({
    ...seed,values:[...new Set(getInventoryItems().map(item=>valueText(item[seed.legacyField])).filter(Boolean))]
      .sort(compare).map(name=>({id:name,name})),
  }));
}

export function criterionOptions(group, current = '') {
  const options = [{value:'',label:'Не указано'}];
  const entries = Array.isArray(group?.values) ? group.values : [];
  entries.forEach(entry=>options.push({
    value: group.legacyField ? entry.name : entry.id,label:entry.name,
  }));
  const existing = valueText(current);
  if (existing && !options.some(option=>option.value===existing))
    options.push({value:existing,label:existing});
  return options;
}

// Legacy tree options are still used by the existing item-specific filter.
// They do not define the new editable criteria; no group tree in product forms.
export function classificationOptions(value = '') {
  const rows = getInventoryClassificationGroups().filter(group=>group && group.groupId);
  const byParent = new Map();
  rows.forEach(group=>{
    const parent=group.parentGroupId||'';
    const children=byParent.get(parent)||[];
    children.push(group);byParent.set(parent,children);
  });
  const options=[{value:'',label:'Все группы'}];
  const seen=new Set();
  const walk=(parent,depth=0)=>{
    if(depth>64)return;
    (byParent.get(parent)||[]).sort((a,b)=>(a.position||0)-(b.position||0)
      ||compare(a.name,b.name)).forEach(group=>{
      if(seen.has(group.groupId))return;
      seen.add(group.groupId);
      options.push({value:group.groupId,label:'— '.repeat(Math.min(depth,8))+group.name});
      walk(group.groupId,depth+1);
    });
  };
  walk('');
  if(value&&!options.some(item=>item.value===value))
    options.push({value,label:'Ранее выбранная группа'});
  return options;
}

export function openInventoryClassificationGroups(onSaved=()=>{}){
  async function reorderGroups(ids,current){
    const ordered=orderedInventoryCriteria(current).filter(group=>!isFixedManufacturerCriterion(group)),expected=ordered.map(g=>g.id);
    if(ids.length!==expected.length||new Set(ids).size!==expected.length||ids.some(id=>!expected.includes(id)))throw Error('Состав групп изменился.');
    if(ids.every((id,index)=>id===expected[index]))return current;
    const previous=new Map(ordered.map(g=>[g.id,Number(g.position)||0]));
    const offset=Math.max(0,...current.map(g=>Number(g.position)||0))+1,changed=[];
    if(!Number.isSafeInteger(offset+ids.length))throw Error('Невозможно сохранить порядок.');
    try{
      for(const [index,id] of ids.entries()){current=await updateInventoryCriterion(id,{position:offset+index});changed.push(id);}
      return current;
    }catch(cause){
      let failed=false;
      for(const id of changed.reverse())try{current=await updateInventoryCriterion(id,{position:previous.get(id)});}catch{failed=true;}
      throw failed?Error('Не удалось полностью восстановить прежний порядок. Обновите группы.'):cause;
    }
  }
  async function reorderValues(groupId,ids,current){
    const expected=(current.find(group=>group.id===groupId)?.values||[]).map(v=>v.id);
    if(ids.length!==expected.length||new Set(ids).size!==expected.length||ids.some(id=>!expected.includes(id)))throw Error('Состав значений изменился.');
    if(ids.every((id,index)=>id===expected[index]))return current;
    return reorderInventoryCriterionValues(groupId,ids);
  }
  const editable=group=>!isFixedManufacturerCriterion(group);
  return openGroupTableEditor({
    onSaved,getGroups:getInventoryCriteria,loadGroups:loadInventoryCriteria,orderGroups:orderedInventoryCriteria,
    canEditGroup:editable,canReorderGroup:editable,
    defaultColor:stockCriterionColor,
    groupLevel:(group,groups)=>{
      if(!editable(group))return stockHierarchyLevel(-1);
      const index=groups.findIndex(g=>g.id===group.id);
      return stockHierarchyLevel(groups.slice(0,index<0?groups.length:index).filter(editable).length);
    },
    createGroup:createInventoryCriterion,updateGroup:(group,name,color)=>updateInventoryCriterion(group.id,{name,...(color?{color}:{})}),
    createValue:(group,name)=>createInventoryCriterionValue(group.id,name),
    updateValue:(group,value,name)=>updateInventoryCriterionValue(group.id,value.id,{name}),
    deleteGroup:group=>updateInventoryCriterion(group.id,{archived:true}),
    deleteValue:async(group,value)=>(await removeInventoryCriterionValueAndAssignments(group,value)).groups,
    updateColor:(group,color)=>updateInventoryCriterion(group.id,{color}),
    validateColors:groups=>{if(!groups.some(group=>Object.prototype.hasOwnProperty.call(group,'color')))throw Error('Сохранение цветов требует обновления Core.');},
    afterValueRename:loadInventory,reorderGroups,reorderValues,
    removeMessage:(group,value)=>value?'Значение «'+value.name+'» будет удалено, его назначения в товарах сняты. Товары и остатки сохранятся.':'Группа «'+group.name+'» исчезнет из списка. Товары и остатки сохранятся.',
  });
}
