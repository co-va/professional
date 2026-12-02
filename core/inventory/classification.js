import { button, emptyState, field, modal, mountModal, openNotice,
  initV2ListReorder, compactButton } from '../../ui/ui.js';
import { DATA_EXCHANGE_ICON } from '../../ui/buttons/index.js';
import { inventoryTable } from './desktop.js';
import { getInventoryCriteria, getInventoryItems, getInventoryClassificationGroups } from './data.js';
import { loadInventoryCriteria, loadInventory, createInventoryCriterion, updateInventoryCriterion,
  createInventoryCriterionValue, updateInventoryCriterionValue,
  removeInventoryCriterionValueAndAssignments, reorderInventoryCriterionValues } from './service.js';
import { escapeHtml } from '../../ui/utils/escape-html.js';
import { openInventoryClassificationRecovery } from './classification-recovery.js';
import { moveDesktopQTool } from '../../ui/v2/z-layout.js';
import { groupValuesMarkup,groupValueDraft,groupEditorActions,confirmGroupRemoval,renderGroupValues } from '../../ui/groups/group-values.js';

// Only these three legacy keys retain the existing InventoryItem columns.
// User-facing names and all additional groups are read from Core.
const LEGACY = [
  {id:'manufacturer',name:'Производитель',legacyField:'manufacturer'},
  {id:'category',name:'Категория',legacyField:'category'},
  {id:'productType',name:'Тип',legacyField:'productType'},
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

// Inventory owns criterion persistence. Desktop only adapts the already
// approved Service/Article directory and group/value editor UI.
export function openInventoryClassificationGroups(onSaved = () => {}){
  const q=mountModal(document.body,modal(
    '<output data-service-group-count aria-label="Количество групп" aria-live="polite"></output><div data-desktop-group-content></div><p class="form-error" role="alert" data-inventory-group-error></p>'+
    button(DATA_EXCHANGE_ICON,{variant:'secondary',data:'data-inventory-criteria-recovery title="Восстановить из таблицы"',aria:'Восстановить из таблицы'})+
    compactButton({kind:'add',className:'v2-desktop-tool-primary',data:'data-inventory-group-add title="Добавить группу"',aria:'Добавить группу'}),
    {title:'Группы',variant:'q',surface:'app',className:'desktop-service-groups-q inventory-classification-q'}));
  if(!q)return null;
  const host=q.querySelector('[data-desktop-group-content]'),count=q.querySelector('[data-service-group-count]'),add=q.querySelector('[data-inventory-group-add]'),error=q.querySelector('[data-inventory-group-error]');
  const recovery=q.querySelector('[data-inventory-criteria-recovery]');
  moveDesktopQTool(recovery,{compactHeader:true});
  moveDesktopQTool(add,{compactHeader:true});
  let current=getInventoryCriteria()||[],busy=false,dispose=()=>{};
  const expanded=new Set();
  const fresh=id=>current.find(group=>group.id===id);
  const fail=cause=>{error.textContent=cause?.message||'Не удалось сохранить.';openNotice({title:'Группы',message:error.textContent});};
  const sync=()=>{add.disabled=busy;recovery.disabled=busy;host.querySelectorAll('button').forEach(control=>control.disabled=busy);};
  const update=rows=>{current=rows;render();onSaved();};
  const confirmRemoveGroup=(id,after=()=>{})=>{
    const group=fresh(id);if(busy||!group||isFixedManufacturerCriterion(group))return;
    confirmGroupRemoval({title:'Удалить группу?',message:'Группа «'+group.name+'» исчезнет из списка. Товары и остатки сохранятся.',onConfirm:async()=>{
      if(busy||!fresh(id)||isFixedManufacturerCriterion(fresh(id)))throw Error('Группа недоступна.');
      busy=true;sync();try{update(await updateInventoryCriterion(id,{archived:true}));after();}finally{busy=false;sync();}
    }});
  };
  function openEditor(previous=null,initialValue=null){
    if(busy)return;
    const id=previous?.id,fixed=isFixedManufacturerCriterion(previous);
    const x=mountModal(q,modal('<form class="compact-form" data-inventory-desktop-group-form>'+
      field({label:'Наименование группы',name:'name',value:previous?.name||'',required:true,maxlength:80,disabled:fixed})+
      (previous?groupValuesMarkup(): '')+
      '<div class="form-error" role="alert" data-inventory-group-editor-error></div>'+
      groupEditorActions({canDelete:Boolean(previous&&!fixed)})+'</form>',
      {title:'Группа',variant:'x',xRole:'editor',surface:'app',className:'desktop-service-group-editor-x'}));
    if(!x)return;
    const form=x.querySelector('form'),nameInput=form.elements.namedItem('name'),save=x.querySelector('[data-desktop-group-save]'),remove=x.querySelector('[data-desktop-group-delete]'),plus=x.querySelector('[data-group-value-add]'),draft=x.querySelector('[data-group-value-draft]'),values=x.querySelector('[data-group-values-list]'),problem=x.querySelector('[data-inventory-group-editor-error]');
    let pending=false,edit=null,disposeValues=()=>{};
    const name=()=>valueText(nameInput?.value),valueName=()=>valueText(draft?.querySelector('[name="valueName"]')?.value);
    const dirtyName=()=>!fixed&&name()!==valueText(fresh(id)?.name);
    const valid=()=>edit?Boolean(valueName()&&(edit.isNew||valueName()!==edit.name)):Boolean(name()&&dirtyName());
    const syncEditor=()=>{
      nameInput.disabled=fixed||pending||Boolean(edit);
      save.disabled=pending||!valid();
      if(remove){remove.disabled=pending;remove.hidden=Boolean(edit);}
      if(plus)plus.disabled=pending||Boolean(edit)||dirtyName();
      values?.querySelectorAll('[data-desktop-value-row-delete]').forEach(control=>control.disabled=pending||Boolean(edit)||dirtyName());
    };
    const startValue=value=>{
      if(pending||edit||dirtyName())return;
      edit=value?{...value,isNew:false}:{id:null,name:'',isNew:true};
      draft.innerHTML=groupValueDraft(edit);drawValues();draft.querySelector('input')?.focus();syncEditor();
    };
    const drawValues=()=>{
      if(!values)return;
      disposeValues();
      disposeValues=renderGroupValues(values,{
        values:fresh(id)?.values||[],selectedId:edit?.id,reorder:!edit,
        onEdit:value=>startValue(value),
        onRemove:value=>{
          if(pending||edit||dirtyName())return;
          confirmGroupRemoval({title:'Удалить значение?',message:'Значение «'+value.name+'» будет удалено, а его назначения в товарах сняты. Товары и остатки сохранятся.',onConfirm:async()=>{
            const group=fresh(id),entry=group?.values?.find(item=>item.id===value.id);
            if(pending||!entry)throw Error('Значение недоступно.');
            pending=true;syncEditor();
            try{const result=await removeInventoryCriterionValueAndAssignments(group,entry);update(result.groups);drawValues();}
            finally{pending=false;syncEditor();}
          }});
        },
        onReorder:async ids=>{
          if(pending||edit||dirtyName())throw Error('Сначала завершите редактирование.');
          const expected=(fresh(id)?.values||[]).map(v=>v.id);
          if(ids.length!==expected.length||new Set(ids).size!==expected.length||ids.some(v=>!expected.includes(v)))throw Error('Список значений изменился.');
          pending=true;syncEditor();try{update(await reorderInventoryCriterionValues(id,ids));}finally{pending=false;syncEditor();}
        },onError:fail
      });syncEditor();
    };
    plus?.addEventListener('click',()=>startValue(null));
    form.addEventListener('input',syncEditor);form.addEventListener('change',syncEditor);
    form.addEventListener('submit',async event=>{
      event.preventDefault();if(pending||!valid())return;
      const title=name(),nextValue=valueName();pending=true;syncEditor();problem.textContent='';
      try{
        if(edit){
          const group=fresh(id);
          if(!group||(!edit.isNew&&!group.values?.some(value=>value.id===edit.id)))throw Error('Значение больше не существует.');
          const rows=edit.isNew?await createInventoryCriterionValue(id,nextValue):await updateInventoryCriterionValue(id,edit.id,{name:nextValue});
          if(!edit.isNew)await loadInventory();
          update(rows);edit=null;draft.innerHTML=groupValueDraft(null);drawValues();
        }else{
          update(id?await updateInventoryCriterion(id,{name:title}):await createInventoryCriterion(title));
          pending=false;x.v2Close?.();
        }
      }catch(cause){problem.textContent=cause?.message||'Не удалось сохранить.';}
      finally{pending=false;syncEditor();}
    });
    remove?.addEventListener('click',()=>{if(!pending&&!edit)confirmRemoveGroup(id,()=>x.v2Close?.());});
    const close=x.v2Close?.bind(x);if(close)x.v2Close=()=>{if(!pending){disposeValues();close();}};
    drawValues();syncEditor();
    if(initialValue)startValue(initialValue);
  }
  async function reorder(ids){
    if(busy)throw Error('Дождитесь сохранения.');
    const ordered=orderedInventoryCriteria(current).filter(group=>!isFixedManufacturerCriterion(group)),expected=ordered.map(g=>g.id);
    if(ids.length!==expected.length||new Set(ids).size!==expected.length||ids.some(id=>!expected.includes(id)))throw Error('Состав групп изменился.');
    if(ids.every((id,index)=>id===expected[index]))return;
    const previous=new Map(ordered.map(g=>[g.id,Number(g.position)||0]));
    const offset=Math.max(0,...current.map(g=>Number(g.position)||0))+1,changed=[];
    if(!Number.isSafeInteger(offset+ids.length))throw Error('Невозможно сохранить порядок.');
    busy=true;sync();
    try{
      for(const [index,id] of ids.entries()){current=await updateInventoryCriterion(id,{position:offset+index});changed.push(id);}
      render();onSaved();
    }catch(cause){
      let failed=false;
      for(const id of changed.reverse())try{current=await updateInventoryCriterion(id,{position:previous.get(id)});}catch{failed=true;}
      render();throw failed?Error('Не удалось полностью восстановить прежний порядок. Обновите группы.'):cause;
    }finally{busy=false;sync();}
  }
  function render(){
    if(!q.isConnected)return;
    dispose();const groups=orderedInventoryCriteria(current);count.textContent=String(groups.length);
    if(!groups.length){host.innerHTML=emptyState('Групп пока нет');sync();return;}
    const rows=groups.flatMap(group=>[{group,kind:'group'},...(group.values||[]).map(value=>({group,value,kind:'value'}))]);
    const columns=[
      {key:'drag',label:'',narrow:true,render:row=>row.kind==='group'&&!isFixedManufacturerCriterion(row.group)?
        '<span class="list-entry__reorder-handle" data-reorder-handle role="button" tabindex="0" aria-label="'+escapeHtml('Переместить '+row.group.name)+'"><span aria-hidden="true">⋮⋮</span></span>':''},
      {key:'name',label:'Наименование',render:row=>{
        const id=escapeHtml(row.group.id);
        if(row.kind==='group')return '<details class="dds-table-disclosure" data-criterion-disclosure="'+id+'"'+(expanded.has(row.group.id)?' open':'')+'><summary class="inventory-editor-summary">'+escapeHtml(row.group.name)+'</summary></details>';
        return '<button type="button" class="desktop-group-table-name" data-criterion-value="'+escapeHtml(row.value.id)+'" data-criterion-parent="'+id+'">'+escapeHtml(row.value.name)+'</button>';
      }},
      {key:'values',label:'Кол-во',narrow:true,render:row=>row.kind==='group'?String(row.group.values?.length||0):''},
      {key:'edit',label:'',narrow:true,render:row=>row.kind==='group'?compactButton({kind:'edit',data:'data-criterion-edit="'+escapeHtml(row.group.id)+'"',aria:'Редактор '+row.group.name}):''},
      {key:'delete',label:'',narrow:true,render:row=>row.kind==='group'&&!isFixedManufacturerCriterion(row.group)?compactButton({kind:'remove',data:'data-desktop-group-row-delete="'+escapeHtml(row.group.id)+'"',aria:'Удалить группу '+row.group.name}):''},
    ];
    host.innerHTML='<div class="desktop-table-popup" data-group-directory data-inventory-criteria-table>'+inventoryTable(rows,columns,'Группы')+'</div>';
    const body=host.querySelector('tbody');body.classList.add('list-entries');
    const trs=[...body.rows];
    const children=new Map();
    rows.forEach((row,index)=>{
      const tr=trs[index],id=row.group.id;
      if(row.kind==='group'){
        tr.dataset.tableGroupLevel=isFixedManufacturerCriterion(row.group)?'system':'group';
        if(!isFixedManufacturerCriterion(row.group))tr.dataset.reorderId=id;
        const details=tr.querySelector('details');
        details.addEventListener('toggle',()=>{
          if(!tr.isConnected)return;
          if(details.open)expanded.add(id);else expanded.delete(id);
          for(const child of children.get(id)||[])child.hidden=!details.open;
        });
      }else{
        tr.hidden=!expanded.has(id);
        const members=children.get(id)||[];members.push(tr);children.set(id,members);
      }
    });
    host.querySelectorAll('[data-criterion-edit]').forEach(control=>control.addEventListener('click',()=>{const group=fresh(control.dataset.criterionEdit);if(group)openEditor(group);}));
    host.querySelectorAll('[data-criterion-value]').forEach(control=>control.addEventListener('click',()=>{const group=fresh(control.dataset.criterionParent),value=group?.values?.find(item=>item.id===control.dataset.criterionValue);if(group&&value)openEditor(group,value);}));
    host.querySelectorAll('[data-desktop-group-row-delete]').forEach(control=>control.addEventListener('click',()=>confirmRemoveGroup(control.dataset.desktopGroupRowDelete)));
    dispose=initV2ListReorder(body,{selector:'tr[data-reorder-id]',onReorder:reorder,onError:fail});
    sync();
  }
  add.addEventListener('click',()=>openEditor());
  recovery.addEventListener('click',()=>{if(!busy)openInventoryClassificationRecovery(()=>{current=getInventoryCriteria()||[];render();onSaved();});});
  const close=q.v2Close?.bind(q);if(close)q.v2Close=()=>{if(!busy){dispose();close();}};
  if(current.length)render();else host.innerHTML=emptyState('Загружаем группы…');
  busy=true;sync();
  void loadInventoryCriteria().then(rows=>{current=rows;render();}).catch(fail).finally(()=>{busy=false;if(q.isConnected)sync();});
  return q;
}
