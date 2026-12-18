import { groupValuesMarkup, groupValueDraft, groupEditorActions, confirmGroupRemoval, renderGroupValues, renderGroupDirectory } from '../../../ui/groups/group-values.js';
import {
  button,
  compactButton,
  modal,
  mountModal,
  emptyState,
  escapeHtml,
  field,
  formValidationMessage,
  openNotice,
  select,
} from '../../../ui/ui.js';
import { openFinanceDeleteConfirmation, financeDesktop } from '../desktop.js';
import { canUseCapability } from '../../access.js';
import { desktopAvailableArticles, desktopArticleGroups, desktopArticleValues } from './classification.js';
import { openGroupTableEditor } from '../../../ui/groups/group-table-editor.js';
import { moveDesktopQTool } from '../../../ui/v2/z-layout.js';
import { getFinanceArticles, getFinanceArticleCatalog } from '../data.js';
import { availableArticleDirectory, mechanismValueParents } from './article-view.js';
import {readArticleOrder,sortArticleDirectory,saveArticleSectionOrder,readArticleColor,saveArticleColor} from './article-order.js';
import { archiveFinanceArticle, createFinanceArticle, updateFinanceArticle } from '../service.js';

const ECONOMIC_OPTIONS = [
  { value: 'OPERATING_REVENUE', label: 'Операционный доход' },
  { value: 'PRODUCT_REVENUE', label: 'Продажа товаров' },
  { value: 'TIPS', label: 'Чаевые' },
  { value: 'LOAN_RECEIVED', label: 'Полученный займ' },
  { value: 'INVESTMENT_RECEIVED', label: 'Полученная инвестиция' },
  { value: 'OPERATING_EXPENSE', label: 'Операционный расход' },
  { value: 'TAX', label: 'Налог' },
  { value: 'REFUND', label: 'Возврат' },
  { value: 'LOAN_REPAYMENT', label: 'Возврат займа' },
  { value: 'INVESTMENT_RETURN', label: 'Возврат инвестиций' },
  { value: 'TRANSFER', label: 'Перевод' },
];

const DIRECTION_OPTIONS = [
  { value: 'IN', label: 'Доход' },
  { value: 'OUT', label: 'Расход' },
  { value: 'TRANSFER', label: 'Перевод' },
];

function treeRows(items = []) {
  const children = new Map();
  items.forEach((item) => {
    const key = String(item.parentArticleId || '');
    if (!children.has(key)) children.set(key, []);
    children.get(key).push(item);
  });
  const result = [];
  const visit = (parentId = '', depth = 0, visited = new Set()) => {
    (children.get(parentId) || []).forEach((item) => {
      if (visited.has(item.articleId)) return;
      const nextVisited = new Set(visited);
      nextVisited.add(item.articleId);
      result.push({ ...item, depth });
      visit(item.articleId, depth + 1, nextVisited);
    });
  };
  visit('');
  items.filter((item) => !result.some((row) => row.articleId === item.articleId))
    .forEach((item) => result.push({ ...item, depth: 0 }));
  return result;
}

function directionLabel(value) {
  return DIRECTION_OPTIONS.find((item) => item.value === value)?.label || value;
}

function economicLabel(value) {
  if (value === 'GROUP') return 'Группа';
  const labels = {INVESTMENT_CAPITAL_RETURN:'Возврат капитала',INVESTMENT_INCOME:'Доход инвестиции',INVESTMENT_CONTRIBUTION:'Вложение',INVESTMENT_EXPENSE:'Расход инвестиции',INVESTMENT_INCOME_PAYMENT:'Выплата дохода инвестору'};
  return ECONOMIC_OPTIONS.find((item) => item.value === value)?.label || labels[value] || value;
}

function parentOptions(items, currentId = '') {
  return [
    { value: '', label: 'Без группы' },
    ...treeRows(items)
      .filter((item) => item.articleId !== currentId)
      .map((item) => ({
        value: item.articleId,
        label: `${'— '.repeat(item.depth)}${item.name}`,
      })),
  ];
}

const cashGroupDirections = [{value:'IN',label:'Приход'},{value:'OUT',label:'Расход',default:true}];
function newCashGroup(items,name,direction) {
  const parentKey=direction==='IN'?'INCOME_ROOT':direction==='OUT'?'EXPENSE_ROOT':'';
  return {name,parentArticleId:parentKey?items.find(a=>a.systemKey===parentKey&&a.direction===direction)?.articleId||'':'',
    direction,economicType:({IN:'OPERATING_REVENUE',OUT:'OPERATING_EXPENSE',TRANSFER:'TRANSFER'})[direction]};
}

function openArticleX(existing = null, onSaved = () => {}, getArticles = getFinanceArticles, desktop = false, {startValue=false}={}) {
  if(existing?.systemKey&&(!desktop||existing.direction==='TRANSFER'||existing.economicType==='GROUP'))return null;
  const items = getArticles();
  const isSystem = Boolean(existing?.systemKey);
  const title = desktop&&existing?'Группа':existing?'Редактирование группы':'Новая группа';
  const direction = existing?.direction || 'OUT';
  const desktopDirections=[...cashGroupDirections];
  // Legacy user-created transfer articles remain editable without silently changing their direction.
  if(existing?.direction==='TRANSFER')desktopDirections.push({value:'TRANSFER',label:'Транзакция'});
  const roots=new Set(items.filter(a=>['INCOME_ROOT','EXPENSE_ROOT'].includes(a.systemKey)).map(a=>a.articleId));
  const descendants=new Set(existing?[existing.articleId]:[]);
  for(let changed=true;changed;){changed=false;for(const a of items)if(descendants.has(a.parentArticleId)&&!descendants.has(a.articleId)){descendants.add(a.articleId);changed=true;}}
  const existingParent=String(existing?.parentArticleId||'');
  const economicType = existing?.economicType || 'OPERATING_EXPENSE';
  const economicOptions = ECONOMIC_OPTIONS.some(item=>item.value===economicType)
    ? ECONOMIC_OPTIONS : [...ECONOMIC_OPTIONS,{value:economicType,label:economicLabel(economicType)}];
  const content = `<form class="compact-form" data-finance-article-form novalidate>
    ${field({label:'Название',name:'articleName',value:existing?.name||'',required:true,readonly:isSystem,placeholder:'Например, Краска'})}
    ${desktop?select({label:'Направление',name:'direction',value:direction,options:desktopDirections}):select({label:'Группа',name:'parentArticleId',value:existingParent,options:parentOptions(items,existing?.articleId||'')})+select({label:'Направление',name:'direction',value:direction,options:DIRECTION_OPTIONS})}
    ${desktop?'':select({label:'Назначение',name:'economicType',value:economicType,options:economicOptions})}
    ${desktop&&existing&&existing.direction!=='TRANSFER'?groupValuesMarkup({addData:'data-article-value-add',draftData:'data-article-value-draft',listData:'data-article-values'}):''}
    <div class="form-error" role="alert" data-article-error></div>
    ${desktop?groupEditorActions({canDelete:Boolean(existing&&!isSystem),removeData:'data-delete-finance-article',saveData:'data-finance-article-save'}):'<div class="modal-actions finance-receipt-actions finance-receipt-actions--dds">'+(existing&&!isSystem?button('Удалить',{variant:'danger',data:'data-delete-finance-article'}):'')+button('Сохранить',{type:'submit',data:'data-finance-article-save',disabled:true})+'</div>'}
  </form>`;
  const layer=mountModal(document.body,modal(content,{title,variant:'x',surface:'app',...(desktop?{xRole:'editor',className:'desktop-service-group-editor-x'}:{className:'modal--form-sheet'})}));
  if(!layer)return null;
  const form=layer.querySelector('[data-finance-article-form]');
  const save=form.querySelector('[data-finance-article-save]');
  const remove=form.querySelector('[data-delete-finance-article]');
  const plus=form.querySelector('[data-article-value-add]');
  const draftHost=form.querySelector('[data-article-value-draft]');
  const valueHost=form.querySelector('[data-article-values]');
  const errorHost=form.querySelector('[data-article-error]');
  let valueEdit=null;
  const currentValues=()=>desktopArticleValues(getArticles(),existing?.articleId);
  const valueName=()=>String(draftHost?.querySelector('[name="valueName"]')?.value||'').trim();
  // A saved Desktop article must keep its direction for historical corrections.
  const directionLocked=desktop&&Boolean(existing);
  if(isSystem||directionLocked)for(const name of ['direction','economicType']){
    const trigger=form.querySelector('input[name="'+name+'"]')?.closest('.ui-select')?.querySelector('[data-ui-select-trigger]');
    if(trigger)trigger.disabled=true;
  }
  const read=()=>{
    if(isSystem)return {name:existing.name,parentArticleId:existingParent,direction,economicType};
    const data=new FormData(form);
    const nextDirection=directionLocked?direction:String(data.get('direction')||'');
    const name=String(data.get('articleName')||'').trim();
    if(desktop&&!existing)return newCashGroup(items,name,nextDirection);
    let parentArticleId=String(data.get('parentArticleId')||'');
    if(desktop)parentArticleId=existing&&nextDirection===direction?existingParent:(items.find(a=>roots.has(a.articleId)&&a.direction===nextDirection)?.articleId||'');
    if(desktop&&existing&&nextDirection===direction&&!String(data.get('parentArticleId')||'')&&!existingParent)parentArticleId='';
    const nextEconomic=desktop?(directionLocked?economicType:({IN:'OPERATING_REVENUE',OUT:'OPERATING_EXPENSE',TRANSFER:'TRANSFER'})[nextDirection]):String(data.get('economicType')||'');
    return {name,parentArticleId,direction:nextDirection,economicType:nextEconomic};
  };
  const initial=JSON.stringify(read());
  let pending=false;
  const sync=()=>{
    const value=read(),parent=items.find(a=>a.articleId===value.parentArticleId);
    const invalid=desktop&&(!desktopDirections.some(a=>a.value===value.direction)||(parent&&parent.direction!==value.direction)||((descendants.size>1||currentValues().length>0||valueEdit)&&value.direction!==direction));
    const duplicate=valueEdit&&currentValues().some(a=>a.articleId!==valueEdit.articleId&&normalized(a.name)===normalized(valueName()));
    const valueChanged=valueEdit&&valueName()&&!duplicate&&(!valueEdit.articleId||valueName()!==valueEdit.name);
    const groupChanged=JSON.stringify(value)!==initial;
    save.disabled=pending||(isSystem&&!valueEdit)||!value.name||invalid||Boolean(valueEdit&&(!valueChanged||groupChanged))||Boolean(existing&&!valueEdit&&!groupChanged);
    if(remove){remove.disabled=pending;remove.hidden=Boolean(valueEdit);}
    if(plus)plus.disabled=pending||Boolean(valueEdit)||groupChanged;
    valueHost?.querySelectorAll('[data-article-value-delete]').forEach(a=>a.disabled=pending||Boolean(valueEdit)||groupChanged);
  };
  const drawValues=()=>{
    if(!valueHost)return;
    renderGroupValues(valueHost,{
      values:currentValues(),getId:a=>a.articleId,selectedId:valueEdit?.articleId,
      valueData:a=>'data-article-value="'+escapeHtml(a.articleId)+'"',removeData:'data-article-value-delete',
      onEdit:a=>{if(pending||valueEdit||JSON.stringify(read())!==initial)return;valueEdit={articleId:a.articleId,name:a.name};drawDraft();drawValues();draftHost.querySelector('input')?.focus();},
      onRemove:a=>{
        if(pending||valueEdit||JSON.stringify(read())!==initial)return;
        confirmGroupRemoval({title:'Удалить значение?',message:'Значение «'+a.name+'» будет удалено из списка. Проведённые операции останутся в истории.',onConfirm:async()=>{
          if(pending||valueEdit||JSON.stringify(read())!==initial)throw new Error('Завершите редактирование.');
          pending=true;sync();try{return await archiveFinanceArticle(a.articleId);}finally{pending=false;sync();}
        },onSuccess:()=>{onSaved();drawValues();}});
      },
    });
    sync();
  };
  const drawDraft=()=>{
    if(!draftHost)return;
    draftHost.innerHTML=groupValueDraft(valueEdit);
    sync();
  };
  plus?.addEventListener('click',()=>{if(pending||valueEdit||JSON.stringify(read())!==initial)return;valueEdit={articleId:'',name:''};drawDraft();drawValues();draftHost.querySelector('input')?.focus();});
  form.addEventListener('input',sync);
  form.addEventListener('change',sync);
  form.addEventListener('submit',async event=>{
    event.preventDefault();
    sync();
    if(pending||save.disabled)return;
    const validation=formValidationMessage(form);
    if(validation){openNotice({message:validation});return;}
    pending=true;sync();
    try{
      if(desktop&&valueEdit){
        const payload={name:valueName(),direction,parentArticleId:existing.articleId,economicType:existing.economicType};
        const result=valueEdit.articleId?await updateFinanceArticle(valueEdit.articleId,payload):await createFinanceArticle(payload);
        if(!result)throw new Error('Сервер не подтвердил сохранение значения.');
        valueEdit=null;drawDraft();onSaved();drawValues();return;
      }
      if(isSystem)return;
      const payload=read();
      const result=existing?await updateFinanceArticle(existing.articleId,payload):await createFinanceArticle(payload);
      if(!result)throw new Error('Сервер не подтвердил сохранение группы.');
      layer.v2Close?.();onSaved();
    }catch(error){openNotice({message:String(error?.message||'Не удалось сохранить группу')});}
    finally{pending=false;sync();}
  });
  remove?.addEventListener('click',()=>{
    if(pending)return;
    if(desktop){
      confirmGroupRemoval({title:'Удалить группу?',message:articleRemovalMessage(existing),onConfirm:async()=>{
        const fresh=getArticles().find(a=>a.articleId===existing.articleId);
        if(pending||!fresh||fresh.systemKey)throw new Error('Группа недоступна для удаления.');
        pending=true;sync();try{return await archiveFinanceArticle(existing.articleId);}finally{pending=false;sync();}
      },onSuccess:()=>{layer.v2Close?.();onSaved();}});
    }else openFinanceDeleteConfirmation(layer,{message:articleRemovalMessage(existing),onConfirm:()=>archiveFinanceArticle(existing.articleId),onSuccess:onSaved});
  });
  drawValues();sync();
  if(startValue&&!plus?.disabled)plus?.click();
  return layer;
}

const normalized=value=>String(value??'').toLocaleLowerCase('ru').replace(/ё/g,'е').trim();
// Use the same compact table and system disclosure geometry as Service Groups.
function desktopArticleRows(items,state){
  const roots=new Set(items.filter(a=>['INCOME_ROOT','EXPENSE_ROOT'].includes(a.systemKey)).map(a=>a.articleId));
  const articles=items.filter(a=>!roots.has(a.articleId)).map(a=>({...a,parentArticleId:roots.has(a.parentArticleId)?'':a.parentArticleId}));
  const query=normalized(state.query).split(/\s+/).filter(Boolean);
  const names=new Map(articles.map(a=>[a.articleId,a.name]));
  const f=state.filters;
  const count=new Map();for(const a of articles)count.set(a.parentArticleId,(count.get(a.parentArticleId)||0)+1);
  const groups=desktopArticleGroups(articles);
  const sorted=state.sort==='tree'?groups:[...groups].sort((a,b)=>{
    const key=state.sort.startsWith('system')?'systemKey':'name';
    const value=a=>key==='systemKey'?(a.systemKey?'Системная':'Пользовательская'):a.name;
    return String(value(a)).localeCompare(String(value(b)),'ru',{numeric:true})*(state.sort.endsWith('Desc')?-1:1);
  });
  return treeRows(sorted).filter(a=>{
    const direction=({IN:'Приход',OUT:'Расход',TRANSFER:'Транзакция'})[a.direction]||'';
    const type=a.systemKey?'Системная':'Пользовательская';
    return query.every(word=>normalized([a.name,names.get(a.parentArticleId),direction,type,...desktopArticleValues(articles,a.articleId).map(v=>v.name)].join(' ')).includes(word))
      &&(!f.direction||a.direction===f.direction)
      &&(!f.system||f.system===(a.systemKey?'system':'custom'))
      &&(!f.parent||f.parent===(a.parentArticleId?'id:'+a.parentArticleId:'root'));
  }).map(a=>({...a,childCount:desktopArticleValues(articles,a.articleId).length}));
}
const articleRemovalMessage=item=>'Группа «'+item.name+'» и все её значения будут удалены из доступного справочника. Проведённые операции останутся в истории.';
function renderDesktopArticleTable(host,rows,collapsed,onOpen,onDelete,canonical=false,reorder={}){
  return renderGroupDirectory(host,{
    rows,sections:canonical?[['system','СИСТЕМНЫЕ'],['custom','ПОЛЬЗОВАТЕЛЬСКИЕ']]:[['IN','ПРИХОД'],['OUT','РАСХОД'],['TRANSFER','ТРАНЗАКЦИЯ']],collapsed,caption:'Группы',
    getId:a=>a.articleId,getSection:a=>canonical?(a.systemKey?'system':'custom'):a.direction,getCount:a=>a.childCount,getDepth:a=>a.depth,
    canOpen:a=>canonical||!a.systemKey||a.direction!=='TRANSFER',canDelete:a=>!a.systemKey,
    nameData:a=>'data-article-row="'+escapeHtml(a.articleId)+'"'+(canonical||!a.systemKey||a.direction!=='TRANSFER'?' data-finance-article="'+escapeHtml(a.articleId)+'"':''),
    deleteData:'data-article-row-delete',deleteLabel:'Удалить группу',openLabel:'Открыть группу',onOpen,onDelete,...reorder,
  });
}
function canonicalDirectoryRows(items,state,desktop=false){
  const words=normalized(state.query).split(/\s+/).filter(Boolean);
  const rows=items.filter(a=>(!state.filters.system||state.filters.system===(a.systemKey?'system':'custom'))&&words.every(word=>normalized([a.name,...a.values.map(v=>v.name)].join(' ')).includes(word))).map(a=>({...a,depth:0,childCount:a.values.length}));
  if(desktop)return sortArticleDirectory(rows,readArticleOrder());
  if(state.sort!=='tree')rows.sort((a,b)=>{const key=state.sort.startsWith('system')?'systemKey':'name';return String(a[key]||'').localeCompare(String(b[key]||''),'ru',{numeric:true})*(state.sort.endsWith('Desc')?-1:1);});
  return rows;
}
// System labels are immutable. User values use the existing persisted
// route owner and its direction/economic type; no new accounting route.
function openMechanismArticleX(article,onSaved,getArticles,{startValue=false}={}){
  const freshArticle=()=>getFinanceArticleCatalog()?.find(a=>a.articleId===article.articleId)||article;
  const parents=()=>mechanismValueParents(freshArticle(),getArticles());
  const content='<form class="compact-form" data-mechanism-form novalidate>'+field({label:'Название',name:'articleName',value:article.name,readonly:true})+
    groupValuesMarkup({add:parents().length>0,addData:'data-mechanism-add',draftData:'data-mechanism-draft',listData:'data-mechanism-values'})+
    '<div class="form-error" role="alert" data-mechanism-error></div>'+groupEditorActions({saveData:'data-finance-article-save'})+'</form>';
  const layer=mountModal(document.body,modal(content,{title:'Группа',variant:'x',surface:'app',xRole:'editor',className:'desktop-service-group-editor-x'}));
  if(!layer)return null;
  const form=layer.querySelector('[data-mechanism-form]'),host=form.querySelector('[data-mechanism-values]'),
    draft=form.querySelector('[data-mechanism-draft]'),plus=form.querySelector('[data-mechanism-add]'),
    save=form.querySelector('[data-finance-article-save]'),error=form.querySelector('[data-mechanism-error]');
  let edit=null,pending=false;
  const values=()=>freshArticle().values.filter(v=>!v.archived);
  const name=()=>String(draft.querySelector('[name="valueName"]')?.value||'').trim();
  const parent=()=>{const options=parents();return options.length===1?options[0]:options.find(a=>a.articleId===draft.querySelector('[name="valueParent"]')?.value);};
  const sync=()=>{
    const duplicate=edit&&values().some(v=>v.valueId!==edit.valueId&&normalized(v.name)===normalized(name()));
    save.disabled=pending||!edit||!name()||Boolean(duplicate)||Boolean(edit?.valueId&&name()===edit.name)||Boolean(edit&&!edit.valueId&&!parent());
    if(plus)plus.disabled=pending||Boolean(edit)||!parents().length;
    host.querySelectorAll('[data-mechanism-value-delete]').forEach(control=>control.disabled=pending||Boolean(edit));
  };
  const drawDraft=()=>{
    draft.innerHTML=edit?groupValueDraft(edit)+(!edit.valueId&&parents().length>1?select({label:'Направление',name:'valueParent',value:'',options:[{value:'',label:'Выберите направление'},...parents().map(a=>({value:a.articleId,label:a.direction==='IN'?'Приход':'Расход'}))]}):''):'';
    sync();
  };
  const begin=value=>{
    if(pending||edit)return;
    edit=value;error.textContent='';drawDraft();draw();draft.querySelector('[name="valueName"]')?.focus();
  };
  const draw=()=>{
    renderGroupValues(host,{values:values(),getId:v=>v.valueId,selectedId:edit?.valueId||null,
      canEdit:v=>Boolean(v.custom),canRemove:v=>Boolean(v.custom),removeData:'data-mechanism-value-delete',
      onEdit:v=>{if(v.custom&&getArticles().some(a=>a.articleId===v.valueId&&!a.systemKey))begin({valueId:v.valueId,name:v.name});},
      onRemove:v=>{
        if(pending||edit||!v.custom)return;
        confirmGroupRemoval({title:'Удалить значение?',message:'Значение «'+v.name+'» будет удалено из списка. Проведённые операции останутся в истории.',onConfirm:async()=>{
          if(pending||edit||!values().some(a=>a.valueId===v.valueId&&a.custom))throw new Error('Значение недоступно для удаления.');
          pending=true;sync();try{return await archiveFinanceArticle(v.valueId);}finally{pending=false;sync();}
        },onSuccess:()=>{onSaved();draw();}});
      }});
    sync();
  };
  plus?.addEventListener('click',()=>begin({valueId:'',name:''}));
  form.addEventListener('input',sync);form.addEventListener('change',sync);
  form.addEventListener('submit',async event=>{
    event.preventDefault();sync();if(save.disabled||pending||!edit)return;
    const valueName=name(),valueId=edit.valueId,owner=parent();
    pending=true;error.textContent='';sync();
    try{
      let result;
      if(valueId){
        if(!values().some(v=>v.valueId===valueId&&v.custom))throw new Error('Системное значение нельзя изменить.');
        result=await updateFinanceArticle(valueId,{name:valueName});
      }else{
        if(!owner)throw new Error('Выберите направление.');
        result=await createFinanceArticle({name:valueName,parentArticleId:owner.articleId,direction:owner.direction,economicType:owner.economicType});
      }
      if(!result)throw new Error('Сервер не подтвердил сохранение значения.');
      edit=null;drawDraft();onSaved();draw();
    }catch(cause){error.textContent=String(cause?.message||'Не удалось сохранить значение.');}
    finally{pending=false;sync();}
  });
  draw();
  if(startValue&&!plus?.disabled)plus?.click();
  return layer;
}
// Finance supplies articles and permissions, not a second editor.
function openMobileArticleDirectory(root,getArticles,getDirectory,onSaved){
  const readGroups=()=>{
    const raw=getArticles(),catalog=getDirectory();
    const rows=sortArticleDirectory(catalog||desktopArticleRows(raw,{query:'',sort:'tree',filters:{}}),readArticleOrder());
    return rows.map(a=>({
      ...a,id:a.articleId,color:readArticleColor(a.articleId)||undefined,
      values:(catalog?a.values:desktopArticleValues(raw,a.articleId)).map(v=>({
        ...v,id:v.valueId||v.articleId,editable:catalog?Boolean(v.custom)&&raw.some(r=>r.articleId===v.valueId&&!r.systemKey):!v.systemKey,
      })),
    }));
  };
  const parents=group=>{
    if(!group)return [];
    const raw=getArticles();
    if(group.capability)return mechanismValueParents(group,raw);
    return raw.filter(a=>a.articleId===group.id&&['IN','OUT'].includes(a.direction)&&a.economicType!=='GROUP');
  };
  const duplicate=(rows,name,except)=>rows.some(row=>row.id!==except&&normalized(row.name)===normalized(name));
  const checked=async (promise,check)=>{
    if(!await promise)throw Error('Сервер не подтвердил изменение.');
    const next=readGroups();
    if(!check(next))throw Error('Изменение не подтвердилось в справочнике. Откройте группы повторно.');
    return next;
  };
  const rename=async (item,name,peers,check)=>{
    if(duplicate(peers,name,item.id))throw Error('Это название уже используется.');
    if(!getArticles().some(a=>a.articleId===item.id&&!a.systemKey))throw Error('Системное название изменить нельзя.');
    return checked(updateFinanceArticle(item.id,{name}),check);
  };
  const remove=(id,check)=>{
    if(!getArticles().some(a=>a.articleId===id&&!a.systemKey))throw Error('Системную запись удалить нельзя.');
    return checked(archiveFinanceArticle(id),check);
  };
  const values=(rows,group)=>rows.find(g=>g.id===group.id)?.values||[];
  const saveColor=(id,color)=>{if(id&&color)saveArticleColor(id,color);return readGroups();};
  const defaultColor=group=>group.color||'#DCE5EC';
  return openGroupTableEditor({
    root,onSaved,getGroups:readGroups,headerless:true,toolsClass:'ui-table-totals',
    canEditGroup:group=>!group.systemKey,
    canEditValue:value=>Boolean(value?.editable),
    canAddValue:group=>parents(group).length>0,
    defaultColor,
    draftOptions:group=>group?parents(group).map(a=>({value:a.articleId,label:a.direction==='IN'?'Приход':'Расход'})):cashGroupDirections,
    createGroup:async(name,color,direction,before)=>{
      if(duplicate(before,name))throw Error('Группа с таким названием уже есть.');
      const ids=new Set(before.map(g=>g.id));
      const next=await checked(createFinanceArticle(newCashGroup(getArticles(),name,direction)),rows=>rows.some(g=>!g.systemKey&&!ids.has(g.id)&&g.name===name));
      const created=next.find(g=>!g.systemKey&&!ids.has(g.id)&&g.name===name);
      return saveColor(created.id,color);
    },
    updateGroup:async(group,name,color)=>{
      await rename(group,name,readGroups(),rows=>rows.some(g=>g.id===group.id&&g.name===name));
      return saveColor(group.id,color);
    },
    updateColor:async(group,color)=>saveColor(group.id,color),
    createValue:(group,name,route)=>{
      const owner=parents(group).find(a=>a.articleId===route);
      if(!owner)throw Error('Добавление значения недоступно.');
      const before=values(readGroups(),group);
      if(duplicate(before,name))throw Error('Значение с таким названием уже есть.');
      return checked(createFinanceArticle({name,parentArticleId:owner.articleId,direction:owner.direction,economicType:owner.economicType}),
        rows=>values(rows,group).some(v=>v.editable&&v.name===name&&!before.some(b=>b.id===v.id)));
    },
    updateValue:(group,value,name)=>rename(value,name,values(readGroups(),group),rows=>values(rows,group).some(v=>v.id===value.id&&v.name===name)),
    deleteGroup:group=>remove(group.id,rows=>!rows.some(g=>g.id===group.id)),
    deleteValue:(group,value)=>remove(value.id,rows=>!values(rows,group).some(v=>v.id===value.id)),
    removeMessage:(group,value)=>value?'Значение «'+value.name+'» будет удалено из списка. Проведённые операции останутся в истории.':articleRemovalMessage(group),
    canReorderGroup:group=>!group.systemKey,
    reorderGroups:async(ids,current)=>{
      saveArticleSectionOrder(getDirectory()||current,'custom',ids);
      return readGroups();
    },
  });
}

export function openFinanceArticlesQ(root,{onSaved=()=>{}}={}){
  const getArticles=()=>desktopAvailableArticles(getFinanceArticles(),canUseCapability);
  const getDirectory=()=>availableArticleDirectory(getFinanceArticleCatalog(),getArticles(),canUseCapability);
  if(!financeDesktop(root))return openMobileArticleDirectory(root,getArticles,getDirectory,onSaved);

  const state={query:'',filters:{},sort:'tree'};
  const collapsed=new Set();
  const layer=mountModal(root,modal(
    '<output data-article-count aria-label="Количество групп" aria-live="polite"></output><div data-finance-article-list></div>'+
    compactButton({kind:'add',className:'v2-desktop-tool-primary',data:'data-add-finance-article title="Добавить группу"',aria:'Добавить группу'}),
    {title:'Группы',variant:'q',surface:'app',className:'desktop-service-groups-q'}
  ));
  if(!layer)return null;
  const host=layer.querySelector('[data-finance-article-list]'),count=layer.querySelector('[data-article-count]'),
    add=layer.querySelector('[data-add-finance-article]');
  moveDesktopQTool(add);
  let busy=false,dispose=()=>{};
  const sync=()=>{
    add.disabled=busy;
    host.querySelectorAll('[data-article-row-delete],[data-finance-article]').forEach(control=>control.disabled=busy);
  };
  const changed=()=>{refresh();onSaved();};
  const openRow=id=>{
    if(busy)return;
    const mechanism=getDirectory()?.find(a=>a.articleId===id&&a.capability);
    if(mechanism){openMechanismArticleX(mechanism,changed,getArticles);return;}
    const item=getArticles().find(a=>a.articleId===id);
    if(item)openArticleX(item,changed,getArticles,true);
  };
  const deleteFromDirectory=id=>{
    const item=getArticles().find(a=>a.articleId===id);
    if(busy||!item||item.systemKey)return;
    confirmGroupRemoval({title:'Удалить группу?',message:articleRemovalMessage(item),onConfirm:async()=>{
      const fresh=getArticles().find(a=>a.articleId===id);
      if(busy||!fresh||fresh.systemKey)throw Error('Группа недоступна для удаления.');
      busy=true;sync();try{return await archiveFinanceArticle(id);}finally{busy=false;sync();}
    },onSuccess:changed});
  };
  function refresh(){
    const directory=getDirectory(),canonical=Array.isArray(directory),items=getArticles();
    dispose();
    const rows=canonical?canonicalDirectoryRows(directory,state,true):desktopArticleRows(items,state);
    count.textContent=String(rows.length);
    dispose=rows.length?renderDesktopArticleTable(host,rows,collapsed,openRow,deleteFromDirectory,canonical,canonical?{
      busy:()=>busy,onReorder:async(section,ids)=>{
        if(busy)throw Error('Дождитесь завершения сохранения.');
        busy=true;sync();
        try{saveArticleSectionOrder(getDirectory()||[],section,ids);onSaved();}finally{busy=false;sync();}
      },onError:cause=>openNotice({title:'Порядок групп',message:cause?.message||'Не удалось сохранить порядок.'}),
    }:{}):()=>{};
    if(!rows.length)host.innerHTML=emptyState(items.length?'Группы не найдены':'Групп пока нет');
    sync();
  }
  add.addEventListener('click',()=>{if(!busy)openArticleX(null,changed,getArticles,true);});
  const close=layer.v2Close?.bind(layer);
  if(close)layer.v2Close=()=>{if(!busy){dispose();close();}};
  refresh();
  return layer;
}
