import { button, modal, mountModal, openNotice,
  initV2ListReorder, compactButton } from '../../ui/ui.js';
import { BULK_ICON } from '../../ui/buttons/index.js';
import { inventoryTable } from './desktop.js';
import { stockHierarchyLevel, stockCriterionColor, stockColorStyle } from './grouping.js';
import { openColorPickerAction } from '../../ui/colors/index.js';
import { getInventoryCriteria, getInventoryItems, getInventoryClassificationGroups } from './data.js';
import { loadInventoryCriteria, loadInventory, createInventoryCriterion, updateInventoryCriterion,
  createInventoryCriterionValue, updateInventoryCriterionValue,
  removeInventoryCriterionValueAndAssignments, reorderInventoryCriterionValues } from './service.js';
import { escapeHtml } from '../../ui/utils/escape-html.js';
import { moveDesktopQTool } from '../../ui/v2/z-layout.js';
import { confirmGroupRemoval } from '../../ui/groups/group-values.js';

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

// The same compact native table and server operations serve both viewports.
export function openInventoryClassificationGroups(onSaved = () => {}){
  const q=mountModal(document.body,modal(
    '<div class="inventory-group-table-tools"><output data-service-group-count aria-label="Количество групп" aria-live="polite"></output>'+
    compactButton({kind:'add',data:'data-inventory-group-add title="Добавить группу"',aria:'Добавить группу'})+'</div>'+
    '<div data-desktop-group-content></div><p class="form-error" role="alert" data-inventory-group-error></p>'+
    button('Сохранить',{className:'desktop-q-h-action',data:'data-inventory-group-save hidden'})+
    button(BULK_ICON,{variant:'secondary',data:'data-inventory-criteria-edit aria-pressed="false"',aria:'Редактор'}),
    {title:'Группы',variant:'q',surface:'app',className:'desktop-service-groups-q inventory-classification-q'}));
  if(!q)return null;
  const host=q.querySelector('[data-desktop-group-content]'),count=q.querySelector('[data-service-group-count]'),
    add=q.querySelector('[data-inventory-group-add]'),error=q.querySelector('[data-inventory-group-error]'),
    edit=q.querySelector('[data-inventory-criteria-edit]'),
    save=q.querySelector('[data-inventory-group-save]');
  for(const control of [edit,save])moveDesktopQTool(control,{compactHeader:true});
  let current=getInventoryCriteria()||[],busy=false,editing=false,dispose=()=>{},serial=0;
  const expanded=new Set(),drafts=new Map();
  let renderedChildren=new Map();
  const colorDrafts=new Map();
  const dirty=()=>drafts.size+colorDrafts.size;
  const colorFor=group=>colorDrafts.get(group.id)||stockCriterionColor(group);
  const fresh=id=>current.find(group=>group.id===id);
  const key=(groupId,valueId=null)=>JSON.stringify([groupId,valueId]);
  const fail=cause=>{error.textContent=cause?.message||'Не удалось сохранить.';openNotice({title:'Группы',message:error.textContent});};
  const sync=()=>{
    add.disabled=busy;edit.disabled=busy;
    edit.setAttribute('aria-pressed',String(editing));
    save.hidden=!dirty();save.disabled=busy||[...drafts.values()].some(d=>!valueText(d.value));
    host.querySelectorAll('input,button').forEach(control=>{control.disabled=busy;});
    host.querySelectorAll('[data-criterion-input]').forEach(control=>control.toggleAttribute('data-criterion-dirty',drafts.has(control.dataset.criterionInput)));
    host.toggleAttribute('data-criteria-dirty',dirty()>0);
    host.querySelectorAll('[data-criterion-color]').forEach(control=>control.toggleAttribute('data-criterion-dirty',colorDrafts.has(control.dataset.criterionColor)));
    host.querySelectorAll('[data-reorder-handle]').forEach(handle=>{handle.hidden=busy||dirty()>0;handle.tabIndex=handle.hidden?-1:0;});
  };
  function update(rows){current=rows;render();onSaved();}
  function startNew(groupId=null){
    if(busy)return;
    const wasEditing=editing;
    const scrollBody=q.querySelector('[data-v2-q-body]');
    const scrollTop=scrollBody?.scrollTop;
    editing=true;
    if(groupId!==null)expanded.add(groupId);
    const id='new-'+(++serial),k=groupId===null?key(id):key(groupId,id);
    drafts.set(k,{groupId:groupId===null?id:groupId,valueId:groupId===null?null:id,kind:groupId===null?'newGroup':'newValue',value:''});
    render(wasEditing?k:null);
    if(scrollBody&&scrollTop!==undefined&&scrollBody.scrollTop!==scrollTop)scrollBody.scrollTop=scrollTop;
    // Shared keyboard runtime reveals the field inside the existing Q body.
    [...host.querySelectorAll('[data-criterion-input]')].find(input=>input.dataset.criterionInput===k)?.focus({preventScroll:true});
  }
  function discardRemovedDrafts(groupId,valueId=null){
    if(valueId!==null){drafts.delete(key(groupId,valueId));return;}
    for(const [k,d] of drafts)if(d.groupId===groupId)drafts.delete(k);
    colorDrafts.delete(groupId);
    expanded.delete(groupId);
  }
  function removeRow(groupId,valueId=null){
    if(busy||!editing)return;
    const draft=drafts.get(key(groupId,valueId));
    if(draft?.kind==='newGroup'||draft?.kind==='newValue'){
      discardRemovedDrafts(groupId,valueId);render();return;
    }
    const group=fresh(groupId),value=group?.values?.find(item=>item.id===valueId);
    if(!group||(valueId!==null&&!value)||(valueId===null&&isFixedManufacturerCriterion(group)))return;
    confirmGroupRemoval({title:value?'Удалить значение?':'Удалить группу?',
      message:value?'Значение «'+value.name+'» будет удалено, его назначения в товарах сняты. Товары и остатки сохранятся.':'Группа «'+group.name+'» исчезнет из списка. Товары и остатки сохранятся.',
      onConfirm:async()=>{
        if(busy)throw Error('Дождитесь завершения операции.');
        busy=true;sync();
        try{
          const rows=value?(await removeInventoryCriterionValueAndAssignments(group,value)).groups:await updateInventoryCriterion(groupId,{archived:true});
          if(value?rows.find(g=>g.id===groupId)?.values?.some(v=>v.id===valueId):rows.some(g=>g.id===groupId))throw Error('Сервер не подтвердил удаление.');
          discardRemovedDrafts(groupId,valueId);
          update(rows);
        }finally{busy=false;sync();}
      }});
  }
  async function saveDrafts(){
    if(busy||save.disabled||!dirty())return;
    if(colorDrafts.size&&!current.some(group=>Object.prototype.hasOwnProperty.call(group,'color'))){fail(Error('Сохранение цветов требует обновления Core.'));return;}
    busy=true;error.textContent='';sync();
    let changed=false,refreshItems=false;
    try{
      for(const [k,d] of [...drafts]){
        const name=valueText(d.value),group=fresh(d.groupId);
        if(!name)throw Error('Введите наименование.');
        if(d.kind==='newGroup'){
          const color=colorDrafts.get(d.groupId);
          current=await createInventoryCriterion(name,color);
          colorDrafts.delete(d.groupId);
          if(color&&current.find(g=>g.name===name)?.color!==color){drafts.delete(k);changed=true;throw Error('Сервер не подтвердил цвет новой группы.');}
        }
        else if(d.kind==='newValue'){
          if(!group)throw Error('Группа больше не существует.');
          current=await createInventoryCriterionValue(d.groupId,name);
        }else if(d.kind==='group'){
          if(!group||isFixedManufacturerCriterion(group)||group.name!==d.original)throw Error('Наименование группы изменилось. Обновите список.');
          const color=colorDrafts.get(d.groupId);
          current=await updateInventoryCriterion(d.groupId,{name,...(color?{color}:{})});
          if(color&&fresh(d.groupId)?.color!==color){drafts.delete(k);changed=true;throw Error('Сервер не подтвердил цвет группы.');}
          colorDrafts.delete(d.groupId);
        }else{
          const entry=group?.values?.find(value=>value.id===d.valueId);
          if(!entry||entry.name!==d.original)throw Error('Значение изменилось. Обновите список.');
          current=await updateInventoryCriterionValue(d.groupId,d.valueId,{name});refreshItems=true;
        }
        // Acknowledge each successful operation before trying the next.
        drafts.delete(k);changed=true;
      }
      for(const [id,color] of [...colorDrafts]){
        current=await updateInventoryCriterion(id,{color});
        if(fresh(id)?.color!==color)throw Error('Сервер не подтвердил цвет группы.');
        colorDrafts.delete(id);changed=true;
      }
    }catch(cause){fail(cause);}
    finally{
      if(refreshItems)try{await loadInventory();}catch(cause){fail(cause);}
      busy=false;render();if(changed)onSaved();
    }
  }
  async function reorder(ids){
    if(busy||dirty())throw Error('Сначала завершите редактирование.');
    const ordered=orderedInventoryCriteria(current).filter(group=>!isFixedManufacturerCriterion(group)),expected=ordered.map(g=>g.id);
    if(ids.length!==expected.length||new Set(ids).size!==expected.length||ids.some(id=>!expected.includes(id)))throw Error('Состав групп изменился.');
    if(ids.every((id,index)=>id===expected[index]))return;
    const previous=new Map(ordered.map(g=>[g.id,Number(g.position)||0]));
    const offset=Math.max(0,...current.map(g=>Number(g.position)||0))+1,changed=[];
    if(!Number.isSafeInteger(offset+ids.length))throw Error('Невозможно сохранить порядок.');
    busy=true;sync();
    try{
      for(const [index,id] of ids.entries()){current=await updateInventoryCriterion(id,{position:offset+index});changed.push(id);}
      onSaved();
    }catch(cause){
      let failed=false;
      for(const id of changed.reverse())try{current=await updateInventoryCriterion(id,{position:previous.get(id)});}catch{failed=true;}
      throw failed?Error('Не удалось полностью восстановить прежний порядок. Обновите группы.'):cause;
    }finally{busy=false;render();}
  }
  async function reorderValues(groupId,ids){
    if(busy||dirty())throw Error('Сначала завершите редактирование.');
    const expected=(fresh(groupId)?.values||[]).map(v=>v.id);
    if(ids.length!==expected.length||new Set(ids).size!==expected.length||ids.some(id=>!expected.includes(id)))throw Error('Состав значений изменился.');
    if(ids.every((id,index)=>id===expected[index]))return;
    busy=true;sync();
    try{current=await reorderInventoryCriterionValues(groupId,ids);onSaved();}
    finally{busy=false;render();}
  }
  function input(row){
    const k=key(row.group.id,row.value?.id??null),d=drafts.get(k),original=row.value?.name??row.group.name;
    return '<div class="stock-inline-cell"><input type="text" name="criterionName" maxlength="80" autocomplete="off" value="'+escapeHtml(d?.value??original)+'" data-criterion-input="'+escapeHtml(k)+'" aria-label="'+(row.value?'Значение':'Наименование')+'"></div>';
  }
  function render(appendDraftKey=null){
    if(!q.isConnected)return;
    const groups=orderedInventoryCriteria(current);count.textContent=String(groups.length);
    const rows=groups.flatMap((group,index)=>[
      {group,kind:'group',index},
      ...(group.values||[]).map(value=>({group,value,kind:'value',index})),
      ...[...drafts.values()].filter(d=>d.kind==='newValue'&&d.groupId===group.id).map(d=>({group,value:{id:d.valueId,name:''},kind:'newValue',index}))
    ]);
    for(const d of drafts.values())if(d.kind==='newGroup')rows.push({group:{id:d.groupId,name:'',values:[]},kind:'newGroup',index:groups.length+[...drafts.values()].filter(x=>x.kind==='newGroup').findIndex(x=>x===d)});
    const columns=[
      ...(editing?[{key:'drag',label:'',narrow:true,render:row=>{
        const can=row.kind==='value'||row.kind==='group'&&!isFixedManufacturerCriterion(row.group);
        return can?'<span class="list-entry__reorder-handle" data-reorder-handle role="button" tabindex="0" aria-label="Переместить"><span aria-hidden="true">⋮⋮</span></span>':'';
      }}]:[]),
      {key:'order',label:'№',narrow:true,render:row=>['group','newGroup'].includes(row.kind)?String(row.index+1):''},
      {key:'name',label:'Наименование',render:row=>{
        const id=escapeHtml(row.group.id);
        if(row.kind==='newGroup'||row.kind==='newValue')return input(row);
        if(row.kind==='group'){
          const editable=editing&&!isFixedManufacturerCriterion(row.group);
          const disclosure='<details class="dds-table-disclosure" data-criterion-disclosure="'+id+'"'+(expanded.has(row.group.id)?' open':'')+'><summary class="inventory-editor-summary" aria-label="'+escapeHtml('Раскрыть '+row.group.name)+'">'+(editable?'':escapeHtml(row.group.name))+'</summary></details>';
          return editable?'<div class="criterion-heading-edit">'+disclosure+input(row)+'</div>':disclosure;
        }
        return editing?input(row):'<span class="desktop-group-table-name">'+escapeHtml(row.value.name)+'</span>';
      }},
      {key:'values',label:'Кол-во',render:row=>row.kind==='group'?'<div class="criterion-count">'+String(row.group.values?.length||0)+compactButton({kind:'add',data:'data-criterion-add-value="'+escapeHtml(row.group.id)+'"'+(expanded.has(row.group.id)?'':' hidden'),aria:'Добавить значение'})+'</div>':''},
      ...(editing?[{key:'color',label:'Цвет',narrow:true,render:row=>['group','newGroup'].includes(row.kind)?'<button type="button" class="ui-select__control criterion-color-trigger" data-ui-toolbar-picker data-v2-anchor-width="300" data-criterion-color="'+escapeHtml(row.group.id)+'" aria-label="Выбрать цвет группы" aria-haspopup="dialog" title="Выбор цвета"><span class="criterion-color-swatch'+(colorFor(row.group)==='none'?' color-swatch--none':'')+'"'+(colorFor(row.group)==='none'?'':' style="background:'+colorFor(row.group)+'"')+' aria-hidden="true"></span><span class="ui-select__chevron" aria-hidden="true">⌄</span></button>':''}]:[]),
      ...(editing?[{key:'delete',label:'',narrow:true,render:row=>(row.kind==='value'||row.kind==='newValue'||row.kind==='newGroup'||row.kind==='group'&&!isFixedManufacturerCriterion(row.group))?compactButton({kind:'remove',data:'data-criterion-remove="'+escapeHtml(key(row.group.id,row.value?.id??null))+'"',aria:row.kind==='group'||row.kind==='newGroup'?'Удалить группу':'Удалить значение'}):''}]:[]),
    ];
    // Once editing is active, adding a draft changes only its own row.
    // Reuse the canonical table renderer without replacing existing fields.
    const draftRow=appendDraftKey&&rows.find(row=>['newGroup','newValue'].includes(row.kind)&&key(row.group.id,row.value?.id??null)===appendDraftKey);
    let body=host.querySelector('tbody');
    const previous=draftRow?.kind==='newValue'
      ? (renderedChildren.get(draftRow.group.id)||[]).at(-1)
        || [...(body?.querySelectorAll('[data-criterion-disclosure]')||[])].find(node=>node.dataset.criterionDisclosure===draftRow.group.id)?.closest('tr')
      : null;
    const incremental=Boolean(draftRow&&body&&editing&&(draftRow.kind==='newGroup'||previous));
    let renderRows=rows,trs;
    if(incremental){
      const template=host.ownerDocument.createElement('template');
      template.innerHTML=inventoryTable([draftRow],columns,'Группы',{columnLayout:true});
      const tr=template.content.querySelector('tbody tr');
      if(draftRow.kind==='newValue')previous.after(tr);else body.append(tr);
      renderRows=[draftRow];trs=[tr];
    }else{
      dispose();
      host.innerHTML='<div class="desktop-table-popup" data-group-directory data-inventory-criteria-table>'+inventoryTable(rows,columns,'Группы',{columnLayout:true})+'</div>';
      body=host.querySelector('tbody');body.classList.add('list-entries');
      trs=[...body.rows];renderedChildren=new Map();
    }
    const children=renderedChildren;
    const bindingRoot=incremental?trs[0]:host;
    renderRows.forEach((row,index)=>{
      const tr=trs[index],id=row.group.id;
      if(['group','newGroup'].includes(row.kind))tr.style.cssText=stockColorStyle(colorFor(row.group));
      if(row.kind==='group'){
        tr.dataset.tableGroupLevel=stockHierarchyLevel(isFixedManufacturerCriterion(row.group)?-1:groups.slice(0,row.index).filter(group=>!isFixedManufacturerCriterion(group)).length);
        if(editing&&!isFixedManufacturerCriterion(row.group))tr.dataset.reorderId=id;
        const details=tr.querySelector('details'),plus=tr.querySelector('[data-criterion-add-value]');
        details.addEventListener('toggle',()=>{
          if(!tr.isConnected)return;
          if(details.open)expanded.add(id);else expanded.delete(id);
          for(const child of children.get(id)||[])child.hidden=!details.open;
          if(plus)plus.hidden=!details.open;
        });
      }else if(row.kind==='newGroup'){
        tr.dataset.tableGroupLevel=stockHierarchyLevel(groups.filter(group=>!isFixedManufacturerCriterion(group)).length);
      }else{
        tr.hidden=!expanded.has(id);
        const members=children.get(id)||[];members.push(tr);children.set(id,members);
        tr.dataset.criterionValueGroup=String(row.index);
        if(editing&&row.kind==='value')tr.dataset.reorderId=row.value.id;
      }
    });
    bindingRoot.querySelectorAll('[data-criterion-input]').forEach(control=>control.addEventListener('input',()=>{
      const k=control.dataset.criterionInput,[groupId,valueId]=JSON.parse(k),old=drafts.get(k),group=fresh(groupId);
      if(old?.kind==='newGroup'||old?.kind==='newValue')old.value=control.value;
      else{
        const original=old?.original??(valueId===null?group?.name:group?.values?.find(v=>v.id===valueId)?.name);
        if(original===undefined||valueId===null&&isFixedManufacturerCriterion(group))return;
        if(valueText(control.value)===valueText(original))drafts.delete(k);
        else drafts.set(k,{groupId,valueId,kind:valueId===null?'group':'value',original,value:control.value});
      }
      sync();
    }));
    bindingRoot.querySelectorAll('[data-criterion-color]').forEach(control=>control.addEventListener('click',()=>{
      const id=control.dataset.criterionColor,group=fresh(id)||{id};
      openColorPickerAction({anchor:control,value:colorFor(group),allowNone:true,onSelect:color=>{
        if(color===stockCriterionColor(group))colorDrafts.delete(id);else colorDrafts.set(id,color);
        render();
      }});
    }));
    bindingRoot.querySelectorAll('[data-criterion-add-value]').forEach(control=>control.addEventListener('click',()=>startNew(control.dataset.criterionAddValue)));
    bindingRoot.querySelectorAll('[data-criterion-remove]').forEach(control=>control.addEventListener('click',()=>removeRow(...JSON.parse(control.dataset.criterionRemove))));
    const disposers=[];
    if(editing&&!incremental){
      disposers.push(initV2ListReorder(body,{selector:'tr[data-table-group-level][data-reorder-id]',onReorder:reorder,onError:fail}));
      groups.forEach((group,index)=>{if((group.values||[]).length>1)disposers.push(initV2ListReorder(body,{selector:'tr[data-criterion-value-group="'+index+'"][data-reorder-id]',onReorder:ids=>reorderValues(group.id,ids),onError:fail}));});
    }
    if(!incremental)dispose=()=>disposers.forEach(fn=>fn());
    sync();
  }
  add.addEventListener('click',()=>startNew());
  edit.addEventListener('click',()=>{if(busy)return;editing=!editing;if(!editing){drafts.clear();colorDrafts.clear();}render();});
  save.addEventListener('click',saveDrafts);
  const close=q.v2Close?.bind(q);if(close)q.v2Close=()=>{if(!busy){dispose();close();}};
  busy=true;render();sync();
  void loadInventoryCriteria().then(rows=>{current=rows;render();}).catch(fail).finally(()=>{busy=false;if(q.isConnected)sync();});
  return q;
}
