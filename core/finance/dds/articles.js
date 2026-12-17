import { groupValuesMarkup, groupValueDraft, groupEditorActions, confirmGroupRemoval, renderGroupValues, renderGroupDirectory } from '../../../ui/groups/group-values.js';
import {
  actionBlock,
  button,
  compactButton,
  dataTable,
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
import { BULK_ICON } from '../../../ui/buttons/index.js';
import { applyNestedTableHierarchy } from '../../../ui/page/page.js';
import { moveDesktopQTool } from '../../../ui/v2/z-layout.js';
import { getFinanceArticles, getFinanceArticleCatalog } from '../data.js';
import { availableArticleDirectory, mechanismValueParents } from './article-view.js';
import {readArticleOrder,sortArticleDirectory,saveArticleSectionOrder} from './article-order.js';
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

const cashGroupDirections = [{value:'IN',label:'Приход'},{value:'OUT',label:'Расход'}];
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

const ARTICLE_SORTS=[
  ['tree','По структуре'],
  ...[['name','Название'],['parent','Группа'],['direction','Направление'],['economicType','Назначение'],['system','Происхождение']].flatMap(([key,label])=>[[key+'Asc',label+' — от А до Я'],[key+'Desc',label+' — от Я до А']]),
];
const articleFilters=()=>({parent:'',direction:'',economicType:'',system:''});
const normalized=value=>String(value??'').toLocaleLowerCase('ru').replace(/ё/g,'е').trim();
function articleValues(item,names){
  return {name:String(item.name||''),parent:names.get(item.parentArticleId)||'Без группы',direction:directionLabel(item.direction),economicType:economicLabel(item.economicType),system:item.systemKey?'Системная':'Пользовательская'};
}
function visibleArticles(items,state){
  const names=new Map(items.map(item=>[item.articleId,item.name]));
  const words=normalized(state.query).split(/\s+/).filter(Boolean);
  const f=state.filters;
  const rows=treeRows(items).filter(item=>{
    const v=articleValues(item,names);
    return words.every(word=>normalized(Object.values(v).join(' ')).includes(word))
      &&(!f.parent||f.parent===(item.parentArticleId?'id:'+item.parentArticleId:'root'))
      &&(!f.direction||f.direction===item.direction)
      &&(!f.economicType||f.economicType===item.economicType)
      &&(!f.system||f.system===(item.systemKey?'system':'custom'));
  });
  if(state.sort==='tree')return rows;
  const key=state.sort.replace(/Asc$|Desc$/,'');
  const sign=state.sort.endsWith('Desc')?-1:1;
  return rows.sort((a,b)=>String(articleValues(a,names)[key]||'').localeCompare(String(articleValues(b,names)[key]||''),'ru',{numeric:true})*sign||String(a.name).localeCompare(String(b.name),'ru'));
}
function openArticleFilters(anchor,items,state,refresh,desktop=false,canonical=false){
  const names=new Map(items.map(item=>[item.articleId,item.name]));
  const none={value:'',label:'Без фильтра'};
  const parents=[...new Set(items.map(item=>item.parentArticleId||''))].map(id=>({value:id?'id:'+id:'root',label:names.get(id)||'Без группы'}));
  const economics=[...new Set(items.map(item=>item.economicType).filter(Boolean))].map(value=>({value,label:economicLabel(value)}));
  const fields=()=>'<div class="form-grid">'
    +(canonical?'':select({label:'Группа',name:'parent',value:state.filters.parent,options:[none,...parents]})
    +select({label:'Направление',name:'direction',value:state.filters.direction,options:[none,...(desktop?DIRECTION_OPTIONS.map(a=>a.value==='IN'?{...a,label:'Приход'}:a.value==='TRANSFER'?{...a,label:'Транзакция'}:a):DIRECTION_OPTIONS)]})
    +(desktop?'':select({label:'Назначение',name:'economicType',value:state.filters.economicType,options:[none,...economics]})))
    +select({label:'Происхождение',name:'system',value:state.filters.system,options:[none,{value:'system',label:'Системная'},{value:'custom',label:'Пользовательская'}]})+'</div>';
  anchor.dataset.v2AnchorWidth='360';
  const popup=mountModal(anchor,modal('<div data-people-filter-fields>'+fields()+'</div><div class="modal-actions" data-people-filter-actions'+(Object.values(state.filters).some(Boolean)?'':' hidden')+'>'+button('Сбросить',{variant:'secondary',data:'data-people-filter-action'})+'</div>',{title:'Фильтр',variant:'x',surface:'app',className:'people-action-popup people-filter-popup'}));
  if(!popup)return;
  const actions=popup.querySelector('[data-people-filter-actions]');
  popup.addEventListener('change',event=>{
    const key=event.target?.name;
    if(!Object.prototype.hasOwnProperty.call(state.filters,key))return;
    state.filters[key]=String(event.target.value||'');
    actions.hidden=!Object.values(state.filters).some(Boolean);
    refresh();
  });
  popup.querySelector('[data-people-filter-action]')?.addEventListener('click',()=>{
    state.filters=articleFilters();
    popup.querySelector('[data-people-filter-fields]').innerHTML=fields();
    actions.hidden=true;refresh();
  });
}
function openArticleSort(anchor,state,refresh,desktop=false){
  const content='<div class="people-action-menu">'+(desktop?ARTICLE_SORTS.filter(([key])=>key==='tree'||key.startsWith('name')||key.startsWith('system')):ARTICLE_SORTS).map(([value,label])=>button(label,{variant:'secondary',data:'data-article-sort-choice="'+value+'" aria-pressed="'+(value===state.sort)+'"'})).join('')+'</div>';
  const popup=mountModal(anchor,modal(content,{title:'Сортировка',variant:'x',surface:'app',xRole:'action',className:'people-action-popup people-sort-popup'}));
  popup?.querySelectorAll('[data-article-sort-choice]').forEach(control=>control.addEventListener('click',()=>{
    state.sort=control.dataset.articleSortChoice;popup.v2Close?.();refresh();
  }));
}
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
// The DDS directory is a tool, not a navigation destination. The same Q
// and compact X editor are used on desktop and mobile; persisted Core article
// IDs and mutation rules are unchanged until the classification contract changes.
// On the phone, use the same compact DataTable disclosure as stock.
// Finance still owns classification and the editor for existing values.
function renderMobileArticleTable(host, groups, expanded, {editing, draft, openRow, canOpen, canAdd, saveDraft, cancelDraft}) {
  const columns = [
    {key:'order',label:'№',narrow:true,sortable:false},
    {key:'name',label:'Наименование',sortable:false,render:row=>'<span class="desktop-group-table-name">'+escapeHtml(row.name)+'</span>'},
    {key:'values',label:'Кол-во',sortable:false},
  ];
  const section=groups.map((group,index)=>({
    ...group,index,level:index===0?'manufacturer':index===1?'group':index===2?'value':'additional',
    rows:group.values||[],
  }));
  host.innerHTML=dataTable({columns,rows:section.flatMap(group=>group.rows),caption:'Группы',compact:true,columnLayout:true});
  applyNestedTableHierarchy(host,section,{
    openGroup:group=>expanded.has(group.articleId),
    onToggle:(group,open)=>open?expanded.add(group.articleId):expanded.delete(group.articleId),
    decorateHeading:({group,tr,heading,count,details,summary})=>{
      const order=tr.insertCell(0);
      order.dataset.tableColumn='order';order.textContent=String(group.index+1);
      heading.colSpan=1;heading.dataset.tableColumn='name';
      count.dataset.tableColumn='values';
      summary.style.paddingLeft='4px';
      const empty=!group.rows.length;
      if(empty||editing&&canOpen(group)){
        const controls=host.ownerDocument.createElement('div');
        controls.className='dds-group-heading-edit';
        if(!empty){
          controls.append(details);
          summary.textContent='';summary.setAttribute('aria-label','Раскрыть '+group.name);
        }else details.remove();
        if(canOpen(group)){
          controls.insertAdjacentHTML('beforeend','<button type="button" class="desktop-group-table-name" data-finance-article="'+escapeHtml(group.articleId)+'" aria-label="'+escapeHtml('Открыть группу '+group.name)+'">'+escapeHtml(group.name)+'</button>');
          controls.querySelector('[data-finance-article]').addEventListener('click',()=>openRow(group.articleId));
        }else controls.textContent=group.name;
        heading.append(controls);
      }
      if(empty&&canAdd(group)){
        count.innerHTML='<span class="dds-empty-group-count"><span>0</span>'+compactButton({
          kind:'add',data:'data-dds-add-first-value',aria:'Добавить значение в группу '+group.name,
        })+'</span>';
        count.querySelector('[data-dds-add-first-value]').addEventListener('click',()=>openRow(group.articleId,{startValue:true}));
      }
    },
  });
  if(!draft)return;
  const tr=host.querySelector('tbody').insertRow();
  tr.dataset.tableGroupLevel='additional';
  const order=tr.insertCell();order.dataset.tableColumn='order';order.textContent=String(groups.length+1);
  const cell=tr.insertCell();cell.colSpan=2;
  cell.innerHTML='<form data-dds-group-draft novalidate>'+
    field({label:'',name:'articleName',value:draft.name,placeholder:'Наименование',aria:'Наименование',required:true,maxlength:80})+
    select({label:'',name:'direction',value:draft.direction,options:cashGroupDirections,aria:'Направление'})+
    compactButton({kind:'remove',data:'data-dds-discard-draft',aria:'Отменить добавление группы'})+'</form>';
  cell.querySelector('form').addEventListener('submit',event=>{event.preventDefault();void saveDraft();});
  cell.querySelector('[data-dds-discard-draft]').addEventListener('click',cancelDraft);
}

export function openFinanceArticlesQ(root, {onSaved=()=>{}}={}) {
  const desktop=financeDesktop(root);
  const getArticles=()=>desktopAvailableArticles(getFinanceArticles(),canUseCapability);
  const getDirectory=()=>availableArticleDirectory(getFinanceArticleCatalog(),getArticles(),canUseCapability);
  const state={query:'',filters:articleFilters(),sort:'tree'};
  const collapsed=new Set(),expanded=new Set();
  const addControl=compactButton({kind:'add',className:desktop?'v2-desktop-tool-primary':'',data:'data-add-finance-article title="Добавить группу"',aria:'Добавить группу'});
  const counter='<output data-article-count aria-label="Количество групп" aria-live="polite"></output>';
  const layer=mountModal(root,modal(
    (desktop?counter:'<div class="ui-header-query" data-article-query hidden>'
    +field({name:'articleSearch',type:'search',placeholder:'Поиск',autocomplete:'off',value:'',data:'data-article-search'})
    +compactButton({kind:'filter',data:'data-article-filter title="Фильтр" aria-haspopup="dialog" aria-pressed="false"'})
    +compactButton({kind:'sort',data:'data-article-sort title="Сортировка" aria-haspopup="dialog" aria-pressed="false"'})+'</div>'
    +'<div><div class="ui-table-totals">'+counter+addControl+'</div>')
    +'<div data-finance-article-list></div>'+(desktop?'':'</div>')
    +(desktop?addControl:button(BULK_ICON,{variant:'secondary',data:'data-article-edit aria-pressed="false"',aria:'Редактор'})
    +button('Сохранить',{className:'desktop-q-h-action',data:'data-article-header-save hidden'})
    +'<p class="form-error" role="alert" data-article-directory-error hidden></p>'),
    {title:'Группы',variant:'q',surface:'app',className:desktop?'desktop-service-groups-q':'dds-mobile-groups-q'}
  ));
  if(!layer)return null;
  const host=layer.querySelector('[data-finance-article-list]');
  const count=layer.querySelector('[data-article-count]');
  const search=layer.querySelector('[data-article-search]');
  const filter=layer.querySelector('[data-article-filter]');
  const sort=layer.querySelector('[data-article-sort]');
  const add=layer.querySelector('[data-add-finance-article]');
  const edit=layer.querySelector('[data-article-edit]'),save=layer.querySelector('[data-article-header-save]');
  const query=layer.querySelector('[data-article-query]'),error=layer.querySelector('[data-article-directory-error]');
  if(desktop)moveDesktopQTool(add);
  else for(const control of [edit,save])moveDesktopQTool(control,{compactHeader:true});
  let busy=false,editing=false,draft=null,dispose=()=>{};
  const syncDirectory=()=>{
    if(add)add.disabled=busy||Boolean(draft);
    if(edit){edit.disabled=busy;edit.setAttribute('aria-pressed',String(editing));}
    if(query)query.hidden=!editing||Boolean(draft);
    if(save){save.hidden=!draft;save.disabled=busy||!draft?.name.trim()||!cashGroupDirections.some(item=>item.value===draft.direction);}
    host.querySelectorAll('[data-article-row-delete],[data-finance-article],[data-dds-add-first-value],[data-dds-group-draft] input,[data-dds-group-draft] button').forEach(control=>control.disabled=busy);
  };
  const draftError=message=>{if(error){error.textContent=message;error.hidden=!message;}};
  async function saveDraft(){
    if(!draft||busy)return;
    const name=draft.name.trim(),direction=draft.direction;
    if(!name||!cashGroupDirections.some(item=>item.value===direction))return;
    busy=true;draftError('');syncDirectory();
    try{
      const result=await createFinanceArticle(newCashGroup(getArticles(),name,direction));
      if(!result)throw new Error('Сервер не подтвердил сохранение группы.');
      draft=null;changed();
    }catch(cause){draftError(cause?.message||'Не удалось сохранить группу.');}
    finally{busy=false;syncDirectory();}
  }
  const deleteFromDirectory=id=>{
    const item=getArticles().find(a=>a.articleId===id);
    if(busy||!item||item.systemKey)return;
    confirmGroupRemoval({title:'Удалить группу?',message:articleRemovalMessage(item),onConfirm:async()=>{const fresh=getArticles().find(a=>a.articleId===id);if(busy||!fresh||fresh.systemKey)throw new Error('Группа недоступна для удаления.');busy=true;syncDirectory();try{return await archiveFinanceArticle(id);}finally{busy=false;syncDirectory();}},onSuccess:()=>changed()});
  };
  const openRow=(id,options)=>{
    if(busy)return;
    const mechanism=getDirectory()?.find(a=>a.articleId===id&&a.capability);
    if(mechanism){openMechanismArticleX(mechanism,changed,getArticles,options);return;}
    const item=getArticles().find(a=>a.articleId===id);if(item)openArticleX(item,changed,getArticles,true,options);
  };
  const cancelDraft=()=>{
    if(busy)return;
    draft=null;draftError('');refresh();
  };
  const refresh=()=>{
    const directory=getDirectory(),canonical=Array.isArray(directory);
    const items=getArticles();
    dispose();dispose=()=>{};
    const rows=canonical?canonicalDirectoryRows(directory,state,desktop):desktopArticleRows(items,state);
    count.textContent=String(rows.length);
    filter?.setAttribute('aria-pressed',String(Object.values(state.filters).some(Boolean)));
    sort?.setAttribute('aria-pressed',String(state.sort!=='tree'));
    if(desktop&&rows.length){
      dispose=renderDesktopArticleTable(host,rows,collapsed,openRow,deleteFromDirectory,canonical,canonical?{
        busy:()=>busy,onReorder:async(section,ids)=>{
          if(busy)throw new Error('Дождитесь завершения сохранения.');
          busy=true;syncDirectory();
          try{saveArticleSectionOrder(getDirectory()||[],section,ids);onSaved();}finally{busy=false;syncDirectory();}
        },onError:cause=>openNotice({title:'Порядок групп',message:cause?.message||'Не удалось сохранить порядок.'}),
      }:{});
      syncDirectory();return;
    }
    if(!desktop&&(rows.length||draft)){
      renderMobileArticleTable(host,canonical?rows:rows.map(group=>({...group,values:desktopArticleValues(items,group.articleId)})),expanded,{
        editing,draft,openRow,saveDraft,cancelDraft,
        canOpen:group=>canonical||!group.systemKey||group.direction!=='TRANSFER',
        canAdd:group=>group.capability?mechanismValueParents(group,items).length>0
          :items.some(a=>a.articleId===group.articleId&&a.direction!=='TRANSFER'&&!(a.systemKey&&a.economicType==='GROUP')),
      });
    }else host.innerHTML=emptyState(items.length?'Группы не найдены':'Групп пока нет');
    syncDirectory();
  };
  const changed=()=>{refresh();onSaved();};
  search?.addEventListener('input',()=>{state.query=search.value;refresh();});
  filter?.addEventListener('click',()=>{const directory=getDirectory();openArticleFilters(filter,directory|| (desktop?getArticles().filter(a=>!['INCOME_ROOT','EXPENSE_ROOT'].includes(a.systemKey)).map(a=>({...a,parentArticleId:['system-income','system-expense'].includes(a.parentArticleId)?'':a.parentArticleId})):getArticles()),state,refresh,desktop||Boolean(directory),Boolean(directory));});
  sort?.addEventListener('click',()=>openArticleSort(sort,state,refresh,desktop||Boolean(getDirectory())));
  edit?.addEventListener('click',()=>{
    if(busy)return;
    editing=!editing;draft=null;draftError('');
    if(!editing){state.query='';state.filters=articleFilters();state.sort='tree';search.value='';}
    refresh();
  });
  const readDraft=()=>{
    const form=host.querySelector('[data-dds-group-draft]');
    if(!draft||!form)return;
    draft.name=form.elements.articleName.value;draft.direction=form.elements.direction.value;
    syncDirectory();
  };
  host.addEventListener('input',readDraft);
  host.addEventListener('change',readDraft);
  save?.addEventListener('click',()=>{readDraft();void saveDraft();});
  add?.addEventListener('click',()=>{
    if(busy||draft)return;
    if(desktop){openArticleX(null,changed,getArticles,true);return;}
    editing=true;draft={name:'',direction:'OUT'};refresh();
    host.querySelector('[name="articleName"]')?.focus();
  });
  const close=layer.v2Close?.bind(layer);
  if(close)layer.v2Close=()=>{if(!busy){dispose();close();}};
  refresh();
  return layer;
}
