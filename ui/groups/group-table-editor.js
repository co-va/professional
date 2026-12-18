import { button,compactButton,modal,mountModal,openNotice,select,initV2ListReorder,dataTable } from '../ui.js';
import { BULK_ICON } from '../buttons/index.js';
import { openColorPickerAction } from '../colors/index.js';
import { escapeHtml } from '../utils/escape-html.js';
import { moveDesktopQTool } from '../v2/z-layout.js';
import { confirmGroupRemoval } from './group-values.js';

const valueText=value=>String(value??'').trim();
const table=(rows,columns,captionless)=>dataTable({compact:true,caption:'Группы',rows,columnLayout:true,headerless:captionless,columns:columns.map(c=>({...c,sortable:false}))})
  .replace('<div class="ui-data-table','<div data-inventory-table class="ui-data-table');

import { groupColorStyle } from './group-color.js';

// The same compact native table and server operations serve both viewports.
export function openGroupTableEditor({
  root=document.body,onSaved=()=>{},getGroups,loadGroups,orderGroups=groups=>groups,
  canEditGroup=()=>true,canEditValue=()=>true,canAddValue=()=>true,
  canColor=()=>true,defaultColor=()=>'',groupLevel=()=> 'group',
  createGroup,updateGroup,createValue,updateValue,deleteGroup,deleteValue,
  updateColor,validateColors=()=>{},afterValueRename,canReorderGroup=()=>true,canReorderValue=()=>true,
  reorderGroups,groupReorderScope=()=>'',reorderValues:commitValueOrder,removeMessage,headerless=false,draftOptions=()=>[],
  toolsClass='inventory-group-table-tools',totalsAlign='',sections=[],sectionFor=groupReorderScope,newGroupSection='',
  editGroupOptions=()=>[],groupChoice=()=>'',choiceLabel='Направление',choiceSection=()=>'',
}){
  const hasReorder=Boolean(reorderGroups||commitValueOrder);
  const q=mountModal(root,modal(
    '<div class="'+toolsClass+'"'+(totalsAlign?' data-table-totals-align="'+escapeHtml(totalsAlign)+'"':'')+'><output data-service-group-count aria-label="Количество групп" aria-live="polite"></output>'+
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
  let current=getGroups()||[],busy=false,editing=false,dispose=()=>{},serial=0;
  const expanded=new Set(),drafts=new Map(),collapsedSections=new Set();
  let renderedChildren=new Map();
  const colorDrafts=new Map();
  const dirty=()=>drafts.size+colorDrafts.size;
  const colorFor=group=>colorDrafts.get(group.id)||defaultColor(group);
  const fresh=id=>current.find(group=>group.id===id);
  const key=(groupId,valueId=null)=>JSON.stringify([groupId,valueId]);
  const fail=cause=>{error.textContent=cause?.message||'Не удалось сохранить.';openNotice({title:'Группы',message:error.textContent});};
  const sync=()=>{
    add.disabled=busy;edit.disabled=busy;
    edit.setAttribute('aria-pressed',String(editing));
    save.hidden=!dirty();save.disabled=busy||[...drafts.values()].some(d=>!valueText(d.value)||d.options?.length&&!d.options.some(o=>o.value===d.choice));
    host.querySelectorAll('input,button').forEach(control=>{control.disabled=busy;});
    host.querySelectorAll('[data-criterion-input]').forEach(control=>control.toggleAttribute('data-criterion-dirty',drafts.has(control.dataset.criterionInput)));
    host.toggleAttribute('data-criteria-dirty',dirty()>0);
    host.querySelectorAll('[data-criterion-color]').forEach(control=>control.toggleAttribute('data-criterion-dirty',colorDrafts.has(control.dataset.criterionColor)));
    host.querySelectorAll('[data-reorder-handle]').forEach(handle=>{handle.hidden=busy||dirty()>0;handle.tabIndex=handle.hidden?-1:0;});
  };
  function update(rows){current=rows;render();onSaved();}
  function startNew(groupId=null){
    if(busy||groupId!==null&&!canAddValue(fresh(groupId)))return;
    const section=groupId===null?newGroupSection:sectionFor(fresh(groupId));
    const sectionWasCollapsed=collapsedSections.delete(section);
    const wasEditing=editing&&!sectionWasCollapsed;
    const scrollBody=q.querySelector('[data-v2-q-body]');
    const scrollTop=scrollBody?.scrollTop;
    editing=true;
    if(groupId!==null)expanded.add(groupId);
    const id='new-'+(++serial),k=groupId===null?key(id):key(groupId,id);
    const options=draftOptions(groupId===null?null:fresh(groupId));
    drafts.set(k,{options,choice:options.length===1?options[0].value:(options.find(o=>o.default)?.value||''),groupId:groupId===null?id:groupId,valueId:groupId===null?null:id,kind:groupId===null?'newGroup':'newValue',value:''});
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
    if(!group||(valueId!==null&&!value)||(valueId===null?!canEditGroup(group):!canEditValue(value,group)))return;
    confirmGroupRemoval({title:value?'Удалить значение?':'Удалить группу?',
      message:removeMessage(group,value),
      onConfirm:async()=>{
        if(busy)throw Error('Дождитесь завершения операции.');
        busy=true;sync();
        try{
          const rows=value?await deleteValue(group,value):await deleteGroup(group);
          if(value?rows.find(g=>g.id===groupId)?.values?.some(v=>v.id===valueId):rows.some(g=>g.id===groupId))throw Error('Сервер не подтвердил удаление.');
          discardRemovedDrafts(groupId,valueId);
          update(rows);
        }finally{busy=false;sync();}
      }});
  }
  async function saveDrafts(){
    if(busy||save.disabled||!dirty())return;
    if(colorDrafts.size)try{validateColors(current);}catch(cause){fail(cause);return;}
    busy=true;error.textContent='';sync();
    let changed=false,refreshItems=false;
    try{
      for(const [k,d] of [...drafts]){
        const name=valueText(d.value),group=fresh(d.groupId);
        if(!name)throw Error('Введите наименование.');
        if(d.kind==='newGroup'){
          const color=colorDrafts.get(d.groupId);
          const previousIds=new Set(current.map(g=>g.id));
          current=await createGroup(name,color,d.choice,current);
          collapsedSections.delete(choiceSection(d.choice));
          colorDrafts.delete(d.groupId);
          if(color&&current.find(g=>!previousIds.has(g.id)&&g.name===name)?.color!==color){drafts.delete(k);changed=true;throw Error('Сервер не подтвердил цвет новой группы.');}
        }
        else if(d.kind==='newValue'){
          if(!group||!canAddValue(group))throw Error('Добавление значения недоступно.');
          current=await createValue(group,name,d.choice);
        }else if(d.kind==='group'){
          if(!group||!canEditGroup(group)||group.name!==d.original)throw Error('Наименование группы изменилось. Обновите список.');
          const color=colorDrafts.get(d.groupId);
          current=await updateGroup(group,name,color,d.choice);
          collapsedSections.delete(choiceSection(d.choice));
          if(color&&fresh(d.groupId)?.color!==color){drafts.delete(k);changed=true;throw Error('Сервер не подтвердил цвет группы.');}
          colorDrafts.delete(d.groupId);
        }else{
          const entry=group?.values?.find(value=>value.id===d.valueId);
          if(!entry||!canEditValue(entry,group)||entry.name!==d.original)throw Error('Значение изменилось. Обновите список.');
          current=await updateValue(group,entry,name);refreshItems=true;
        }
        // Acknowledge each successful operation before trying the next.
        drafts.delete(k);changed=true;
      }
      for(const [id,color] of [...colorDrafts]){
        current=await updateColor(fresh(id),color);
        if(fresh(id)?.color!==color)throw Error('Сервер не подтвердил цвет группы.');
        colorDrafts.delete(id);changed=true;
      }
    }catch(cause){fail(cause);}
    finally{
      if(refreshItems)try{await afterValueRename?.();}catch(cause){fail(cause);}
      busy=false;render();if(changed)onSaved();
    }
  }
  async function reorder(action,ids){
    if(busy||dirty())throw Error('Сначала завершите редактирование.');
    busy=true;sync();
    try{current=await action(ids,current);onSaved();}
    finally{busy=false;render();}
  }
  function input(row){
    const k=key(row.group.id,row.value?.id??null),d=drafts.get(k),original=row.value?.name??row.group.name;
    const input='<div class="stock-inline-cell"><input type="text" name="criterionName" maxlength="80" autocomplete="off" value="'+escapeHtml(d?.value??original)+'" data-criterion-input="'+escapeHtml(k)+'" aria-label="'+(row.value?'Значение':'Наименование')+'"></div>';
    const existing=row.kind==='group',options=d?.options||(existing?editGroupOptions(row.group):[]);
    if(options.length<2)return input;
    const choice=d?.choice??(existing?groupChoice(row.group):'');
    return '<div class="criterion-heading-edit" data-group-draft-direction="'+escapeHtml(k)+'">'+input+
      select({label:'',name:'groupDirection',aria:choiceLabel,value:choice,options:[...(!existing?[{value:'',label:choiceLabel}]:[]),...options]})+'</div>';
  }
  function render(appendDraftKey=null){
    if(!q.isConnected)return;
    const groups=orderGroups(current);count.textContent=String(groups.length);
    const entries=groups.flatMap((group,index)=>[
      {group,kind:'group',index},
      ...(group.values||[]).map(value=>({group,value,kind:'value',index})),
      ...[...drafts.values()].filter(d=>d.kind==='newValue'&&d.groupId===group.id).map(d=>({group,value:{id:d.valueId,name:''},kind:'newValue',index}))
    ]);
    for(const d of drafts.values())if(d.kind==='newGroup')entries.push({group:{id:d.groupId,name:'',values:[]},kind:'newGroup',index:groups.length+[...drafts.values()].filter(x=>x.kind==='newGroup').findIndex(x=>x===d)});
    const rowSection=row=>row.kind==='newGroup'?newGroupSection:sectionFor(row.group);
    const rows=sections.length?sections.flatMap(([section,label])=>[
      {kind:'section',section,label},...entries.filter(row=>rowSection(row)===section),
    ]):entries;
    const columns=[
      ...(editing&&hasReorder?[{key:'drag',label:'',narrow:true,render:row=>{
        const can=row.kind==='value'?Boolean(commitValueOrder)&&canReorderValue(row.value,row.group):row.kind==='group'&&Boolean(reorderGroups)&&canReorderGroup(row.group);
        return can?'<span class="list-entry__reorder-handle" data-reorder-handle role="button" tabindex="0" aria-label="Переместить"><span aria-hidden="true">⋮⋮</span></span>':'';
      }}]:[]),
      {key:'order',label:'№',narrow:true,render:row=>['group','newGroup'].includes(row.kind)?String(row.index+1):''},
      {key:'name',label:'Наименование',render:row=>{
        if(row.kind==='section')return '<button type="button" class="desktop-group-section-toggle" aria-expanded="'+!collapsedSections.has(row.section)+'"><span aria-hidden="true">'+(collapsedSections.has(row.section)?'▸':'▾')+'</span><span>'+escapeHtml(row.label)+'</span></button>';
        const id=escapeHtml(row.group.id);
        if(row.kind==='newGroup'||row.kind==='newValue')return input(row);
        if(row.kind==='group'){
          const editable=editing&&canEditGroup(row.group);
          const disclosure='<details class="dds-table-disclosure" data-criterion-disclosure="'+id+'"'+(expanded.has(row.group.id)?' open':'')+'><summary class="inventory-editor-summary" aria-label="'+escapeHtml('Раскрыть '+row.group.name)+'">'+(editable?'':escapeHtml(row.group.name))+'</summary></details>';
          return editable?'<div class="criterion-heading-edit">'+disclosure+input(row)+'</div>':disclosure;
        }
        return editing&&canEditValue(row.value,row.group)?input(row):'<span class="desktop-group-table-name">'+escapeHtml(row.value.name)+'</span>';
      }},
      {key:'values',label:'Кол-во',render:row=>row.kind==='group'?'<div class="criterion-count">'+String(row.group.values?.length||0)+(canAddValue(row.group)?compactButton({kind:'add',data:'data-criterion-add-value="'+escapeHtml(row.group.id)+'"'+(expanded.has(row.group.id)?'':' hidden'),aria:'Добавить значение'}):'<span hidden></span>')+'</div>':''},
      ...(editing?[{key:'color',label:'Цвет',narrow:true,render:row=>['group','newGroup'].includes(row.kind)&&canColor(row.group)?'<button type="button" class="ui-select__control criterion-color-trigger" data-ui-toolbar-picker data-v2-anchor-width="300" data-criterion-color="'+escapeHtml(row.group.id)+'" aria-label="Выбрать цвет группы" aria-haspopup="dialog" title="Выбор цвета"><span class="criterion-color-swatch'+(colorFor(row.group)==='none'?' color-swatch--none':'')+'"'+(colorFor(row.group)==='none'?'':' style="background:'+colorFor(row.group)+'"')+' aria-hidden="true"></span><span class="ui-select__chevron" aria-hidden="true">⌄</span></button>':''}]:[]),
      ...(editing?[{key:'delete',label:'',narrow:true,render:row=>(row.kind==='value'&&canEditValue(row.value,row.group)||row.kind==='newValue'||row.kind==='newGroup'||row.kind==='group'&&canEditGroup(row.group))?compactButton({kind:'remove',data:'data-criterion-remove="'+escapeHtml(key(row.group.id,row.value?.id??null))+'"',aria:row.kind==='group'||row.kind==='newGroup'?'Удалить группу':'Удалить значение'}):''}]:[]),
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
      template.innerHTML=table([draftRow],columns,headerless);
      const tr=template.content.querySelector('tbody tr');
      if(draftRow.kind==='newValue')previous.after(tr);
      else if(sections.length){
        const index=sections.findIndex(([section])=>section===newGroupSection);
        const next=sections[index+1]?.[0];
        const heading=[...body.querySelectorAll('[data-group-section-heading]')].find(row=>row.dataset.groupSectionHeading===next);
        body.insertBefore(tr,heading||null);
      }else body.append(tr);
      renderRows=[draftRow];trs=[tr];
    }else{
      dispose();
      host.innerHTML='<div class="desktop-table-popup" data-group-directory data-inventory-criteria-table>'+table(rows,columns,headerless)+'</div>';
      body=host.querySelector('tbody');body.classList.add('list-entries');
      trs=[...body.rows];renderedChildren=new Map();
    }
    const children=renderedChildren;
    const bindingRoot=incremental?trs[0]:host;
    renderRows.forEach((row,index)=>{
      const tr=trs[index];
      if(row.kind==='section'){
        const heading=tr.querySelector('[data-table-column="name"]'),toggle=heading.firstElementChild;
        tr.dataset.tableGroupLevel='system';
        tr.dataset.groupSectionHeading=row.section;
        for(const cell of [...tr.cells])if(cell!==heading)cell.remove();
        heading.removeAttribute('data-table-column');heading.colSpan=columns.length;
        toggle.addEventListener('click',()=>{
          if(busy)return;
          if(collapsedSections.has(row.section))collapsedSections.delete(row.section);else collapsedSections.add(row.section);
          const open=!collapsedSections.has(row.section);
          toggle.setAttribute('aria-expanded',String(open));toggle.firstElementChild.textContent=open?'▾':'▸';
          for(const member of body.querySelectorAll('[data-group-section-member]')){
            if(member.dataset.groupSectionMember===row.section)member.hidden=!open||(member.hasAttribute('data-member-of-group')&&!expanded.has(member.dataset.memberOfGroup));
          }
        });
        return;
      }
      const id=row.group.id,section=sections.length?rowSection(row):'';
      if(sections.length){
        tr.dataset.groupSectionMember=section;
        tr.hidden=collapsedSections.has(section);
      }
      if(['group','newGroup'].includes(row.kind))tr.style.cssText=groupColorStyle(colorFor(row.group));
      if(row.kind==='group'){
        tr.dataset.tableGroupLevel=groupLevel(row.group,groups);
        if(editing&&reorderGroups&&canReorderGroup(row.group)){
          tr.dataset.reorderId=id;tr.dataset.groupReorderScope=groupReorderScope(row.group);
        }
        const details=tr.querySelector('details'),plus=tr.querySelector('[data-criterion-add-value]');
        details.addEventListener('toggle',()=>{
          if(!tr.isConnected)return;
          if(details.open)expanded.add(id);else expanded.delete(id);
          for(const child of children.get(id)||[])child.hidden=collapsedSections.has(section)||!details.open;
          if(plus)plus.hidden=!details.open;
        });
      }else if(row.kind==='newGroup'){
        tr.dataset.tableGroupLevel=groupLevel(row.group,groups);
      }else{
        tr.hidden=collapsedSections.has(section)||!expanded.has(id);
        if(sections.length)tr.dataset.memberOfGroup=id;
        const members=children.get(id)||[];members.push(tr);children.set(id,members);
        tr.dataset.criterionValueGroup=String(row.index);
        if(editing&&commitValueOrder&&row.kind==='value'&&canReorderValue(row.value,row.group))tr.dataset.reorderId=row.value.id;
      }
    });
    bindingRoot.querySelectorAll('[data-criterion-input]').forEach(control=>control.addEventListener('input',()=>{
      const k=control.dataset.criterionInput,[groupId,valueId]=JSON.parse(k),old=drafts.get(k),group=fresh(groupId);
      if(old?.kind==='newGroup'||old?.kind==='newValue')old.value=control.value;
      else{
        const original=old?.original??(valueId===null?group?.name:group?.values?.find(v=>v.id===valueId)?.name);
        if(original===undefined||(valueId===null?!canEditGroup(group):!canEditValue(group.values.find(v=>v.id===valueId),group)))return;
        const originalChoice=old?.originalChoice??(valueId===null?groupChoice(group):'');
        const choice=old?.choice??originalChoice;
        if(valueText(control.value)===valueText(original)&&choice===originalChoice)drafts.delete(k);
        else drafts.set(k,{groupId,valueId,kind:valueId===null?'group':'value',original,value:control.value,originalChoice,choice,...(valueId===null?{options:editGroupOptions(group)}:{})});
      }
      sync();
    }));
    bindingRoot.querySelectorAll('[data-group-draft-direction]').forEach(control=>control.addEventListener('change',()=>{
      const k=control.dataset.groupDraftDirection,choice=control.querySelector('[name="groupDirection"]')?.value||'',d=drafts.get(k);
      if(d?.kind==='newGroup'||d?.kind==='newValue'){d.choice=choice;sync();return;}
      const [groupId,valueId]=JSON.parse(k),group=fresh(groupId);
      if(valueId!==null||!group||!canEditGroup(group))return;
      const original=d?.original??group.name,originalChoice=d?.originalChoice??groupChoice(group),value=d?.value??original;
      if(valueText(value)===valueText(original)&&choice===originalChoice)drafts.delete(k);
      else drafts.set(k,{kind:'group',groupId,valueId,original,value,originalChoice,choice,options:editGroupOptions(group)});
      sync();
    }));
    bindingRoot.querySelectorAll('[data-criterion-color]').forEach(control=>control.addEventListener('click',()=>{
      const id=control.dataset.criterionColor,group=fresh(id)||{id};
      openColorPickerAction({anchor:control,value:colorFor(group),allowNone:true,onSelect:color=>{
        if(color===defaultColor(group))colorDrafts.delete(id);else colorDrafts.set(id,color);
        render();
      }});
    }));
    bindingRoot.querySelectorAll('[data-criterion-add-value]').forEach(control=>control.addEventListener('click',()=>startNew(control.dataset.criterionAddValue)));
    bindingRoot.querySelectorAll('[data-criterion-remove]').forEach(control=>control.addEventListener('click',()=>removeRow(...JSON.parse(control.dataset.criterionRemove))));
    const disposers=[];
    if(editing&&!incremental){
      if(reorderGroups){
        const scopes=new Set(groups.filter(canReorderGroup).map(groupReorderScope));
        for(const scope of scopes){
          const selector='tr[data-table-group-level][data-reorder-id][data-group-reorder-scope="'+CSS.escape(scope)+'"]';
          disposers.push(initV2ListReorder(body,{selector,onReorder:ids=>reorder((next,rows)=>reorderGroups(next,rows,scope),ids),onError:fail}));
        }
      }
      if(commitValueOrder)groups.forEach((group,index)=>{if((group.values||[]).length>1)disposers.push(initV2ListReorder(body,{selector:'tr[data-criterion-value-group="'+index+'"][data-reorder-id]',onReorder:ids=>reorder((next,rows)=>commitValueOrder(group.id,next,rows),ids),onError:fail}));});
    }
    if(!incremental)dispose=()=>disposers.forEach(fn=>fn());
    sync();
  }
  add.addEventListener('click',()=>startNew());
  edit.addEventListener('click',()=>{if(busy)return;editing=!editing;if(!editing){drafts.clear();colorDrafts.clear();}render();});
  save.addEventListener('click',saveDrafts);
  const close=q.v2Close?.bind(q);if(close)q.v2Close=()=>{if(!busy){dispose();close();}};
  busy=Boolean(loadGroups);render();
  if(loadGroups)void loadGroups().then(rows=>{current=rows;render();}).catch(fail).finally(()=>{busy=false;if(q.isConnected)sync();});
  return q;
}
