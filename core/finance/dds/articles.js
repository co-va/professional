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
import { financeDesktop } from '../desktop.js';
import { canUseCapability } from '../../access.js';
import { desktopAvailableArticles, desktopArticleGroups, desktopArticleValues } from './classification.js';
import { openColorPickerAction } from '../../../ui/colors/index.js';
import { stockColorStyle } from '../../inventory/grouping.js';
import { moveDesktopQTool } from '../../../ui/v2/z-layout.js';
import { getFinanceArticles, getFinanceArticleCatalog } from '../data.js';
import { availableArticleDirectory, mechanismValueParents } from './article-view.js';
import {readArticleOrder,sortArticleDirectory,saveArticleSectionOrder,readArticleColor,saveArticleColor} from './article-order.js';
import { archiveFinanceArticle, createFinanceArticle, updateFinanceArticle } from '../service.js';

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

const cashGroupDirections = [{value:'IN',label:'Приход'},{value:'OUT',label:'Расход',default:true}];
function newCashGroup(items,name,direction) {
  const parentKey=direction==='IN'?'INCOME_ROOT':direction==='OUT'?'EXPENSE_ROOT':'';
  return {name,parentArticleId:parentKey?items.find(a=>a.systemKey===parentKey&&a.direction===direction)?.articleId||'':'',
    direction,economicType:({IN:'OPERATING_REVENUE',OUT:'OPERATING_EXPENSE',TRANSFER:'TRANSFER'})[direction]};
}

function articleColorMarkup(color){
  const swatch=color&&color!=='none'?' style="background:'+escapeHtml(color)+'"':'';
  return '<div class="stock-position-group-heading"><span>Цвет группы</span>'+
    '<input type="hidden" name="articleColor" value="'+escapeHtml(color)+'">'+
    '<button type="button" class="ui-select__control color-picker__compact" data-article-color data-ui-toolbar-picker data-v2-anchor-width="246" aria-label="Цвет группы" aria-haspopup="dialog"><span class="color-picker__swatch'+(swatch?'':' is-empty')+'" data-color-swatch'+swatch+'></span><span class="ui-select__chevron" aria-hidden="true">⌄</span></button></div>';
}
function bindArticleColor(form){
  const anchor=form.querySelector('[data-article-color]'),field=form.elements.articleColor;
  anchor?.addEventListener('click',()=>openColorPickerAction({anchor,value:field.value,allowNone:true,onSelect:color=>{
    const swatch=anchor.querySelector('[data-color-swatch]');
    swatch.style.background=color==='none'?'':color;
    swatch.classList.toggle('is-empty',color==='none');
    field.value=color;field.dispatchEvent(new Event('input',{bubbles:true}));
  }}));
}

function openArticleX(existing = null, onSaved = () => {}, getArticles = getFinanceArticles) {
  if(existing?.systemKey&&(existing.direction==='TRANSFER'||existing.economicType==='GROUP'))return null;
  const items = getArticles();
  const isSystem = Boolean(existing?.systemKey);
  const title = existing?'Группа':'Новая группа';
  const direction = existing?.direction || 'OUT';
  const desktopDirections=[...cashGroupDirections];
  // Legacy user-created transfer articles remain editable without silently changing their direction.
  if(existing?.direction==='TRANSFER')desktopDirections.push({value:'TRANSFER',label:'Транзакция'});
  const descendants=new Set(existing?[existing.articleId]:[]);
  for(let changed=true;changed;){changed=false;for(const a of items)if(descendants.has(a.parentArticleId)&&!descendants.has(a.articleId)){descendants.add(a.articleId);changed=true;}}
  const existingParent=String(existing?.parentArticleId||'');
  const economicType = existing?.economicType || 'OPERATING_EXPENSE';
  const initialColor=existing?readArticleColor(existing.articleId):'';
  const content = `<form class="compact-form" data-finance-article-form novalidate>
    ${field({label:'Название',name:'articleName',value:existing?.name||'',required:true,readonly:isSystem,placeholder:'Например, Краска'})}
    ${select({label:'Направление',name:'direction',value:direction,options:desktopDirections})}
    ${existing?articleColorMarkup(initialColor):''}
    ${existing&&existing.direction!=='TRANSFER'?groupValuesMarkup({addData:'data-article-value-add',draftData:'data-article-value-draft',listData:'data-article-values'}):''}
    <div class="form-error" role="alert" data-article-error></div>
    ${groupEditorActions({canDelete:Boolean(existing&&!isSystem),removeData:'data-delete-finance-article',saveData:'data-finance-article-save'})}
  </form>`;
  const layer=mountModal(document.body,modal(content,{title,variant:'x',surface:'app',xRole:'editor',className:'desktop-service-group-editor-x'}));
  if(!layer)return null;
  const form=layer.querySelector('[data-finance-article-form]');
  const save=form.querySelector('[data-finance-article-save]');
  const remove=form.querySelector('[data-delete-finance-article]');
  bindArticleColor(form);
  const currentColor=()=>form.elements.articleColor?.value||'';
  const plus=form.querySelector('[data-article-value-add]');
  const draftHost=form.querySelector('[data-article-value-draft]');
  const valueHost=form.querySelector('[data-article-values]');
  const errorHost=form.querySelector('[data-article-error]');
  let valueEdit=null;
  const currentValues=()=>desktopArticleValues(getArticles(),existing?.articleId);
  const valueName=()=>String(draftHost?.querySelector('[name="valueName"]')?.value||'').trim();
  // A saved Desktop article must keep its direction for historical corrections.
  const directionLocked=Boolean(existing);
  if(isSystem||directionLocked)for(const name of ['direction','economicType']){
    const trigger=form.querySelector('input[name="'+name+'"]')?.closest('.ui-select')?.querySelector('[data-ui-select-trigger]');
    if(trigger)trigger.disabled=true;
  }
  const read=()=>{
    if(isSystem)return {name:existing.name,parentArticleId:existingParent,direction,economicType};
    const data=new FormData(form);
    const nextDirection=directionLocked?direction:String(data.get('direction')||'');
    const name=String(data.get('articleName')||'').trim();
    if(!existing)return newCashGroup(items,name,nextDirection);
    return {name,parentArticleId:existingParent,direction,economicType};
  };
  const initial=JSON.stringify(read());
  let pending=false;
  const sync=()=>{
    const value=read(),parent=items.find(a=>a.articleId===value.parentArticleId);
    const invalid=(!desktopDirections.some(a=>a.value===value.direction)||(parent&&parent.direction!==value.direction)||((descendants.size>1||currentValues().length>0||valueEdit)&&value.direction!==direction));
    const duplicate=valueEdit&&currentValues().some(a=>a.articleId!==valueEdit.articleId&&normalized(a.name)===normalized(valueName()));
    const valueChanged=valueEdit&&valueName()&&!duplicate&&(!valueEdit.articleId||valueName()!==valueEdit.name);
    const groupChanged=JSON.stringify(value)!==initial;
    const colorChanged=Boolean(existing&&currentColor()!==initialColor);
    save.disabled=pending||(isSystem&&!valueEdit&&!colorChanged)||!value.name||invalid||Boolean(valueEdit&&(!valueChanged||groupChanged||colorChanged))||Boolean(existing&&!valueEdit&&!groupChanged&&!colorChanged);
    if(remove){remove.disabled=pending;remove.hidden=Boolean(valueEdit);}
    if(plus)plus.disabled=pending||Boolean(valueEdit)||groupChanged||colorChanged;
    valueHost?.querySelectorAll('[data-article-value-delete]').forEach(a=>a.disabled=pending||Boolean(valueEdit)||groupChanged||colorChanged);
  };
  const drawValues=()=>{
    if(!valueHost)return;
    renderGroupValues(valueHost,{
      values:currentValues(),getId:a=>a.articleId,selectedId:valueEdit?.articleId,
      valueData:a=>'data-article-value="'+escapeHtml(a.articleId)+'"',removeData:'data-article-value-delete',
      onEdit:a=>{if(pending||valueEdit||JSON.stringify(read())!==initial||currentColor()!==initialColor)return;valueEdit={articleId:a.articleId,name:a.name};drawDraft();drawValues();draftHost.querySelector('input')?.focus();},
      onRemove:a=>{
        if(pending||valueEdit||JSON.stringify(read())!==initial||currentColor()!==initialColor)return;
        confirmGroupRemoval({title:'Удалить значение?',message:'Значение «'+a.name+'» будет удалено из списка. Проведённые операции останутся в истории.',onConfirm:async()=>{
          if(pending||valueEdit||JSON.stringify(read())!==initial||currentColor()!==initialColor)throw new Error('Завершите редактирование.');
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
  plus?.addEventListener('click',()=>{if(pending||valueEdit||JSON.stringify(read())!==initial||currentColor()!==initialColor)return;valueEdit={articleId:'',name:''};drawDraft();drawValues();draftHost.querySelector('input')?.focus();});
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
      if(valueEdit){
        const payload={name:valueName(),direction,parentArticleId:existing.articleId,economicType:existing.economicType};
        const result=valueEdit.articleId?await updateFinanceArticle(valueEdit.articleId,payload):await createFinanceArticle(payload);
        if(!result)throw new Error('Сервер не подтвердил сохранение значения.');
        valueEdit=null;drawDraft();onSaved();drawValues();return;
      }
      const payload=read();
      if(!existing||(!isSystem&&JSON.stringify(payload)!==initial)){
        const result=existing?await updateFinanceArticle(existing.articleId,payload):await createFinanceArticle(payload);
        if(!result)throw new Error('Сервер не подтвердил сохранение группы.');
      }
      if(existing&&currentColor()!==initialColor)saveArticleColor(existing.articleId,currentColor());

      layer.v2Close?.();onSaved();
    }catch(error){openNotice({message:String(error?.message||'Не удалось сохранить группу')});}
    finally{pending=false;sync();}
  });
  remove?.addEventListener('click',()=>{
    if(pending)return;
    confirmGroupRemoval({title:'Удалить группу?',message:articleRemovalMessage(existing),onConfirm:async()=>{
        const fresh=getArticles().find(a=>a.articleId===existing.articleId);
        if(pending||!fresh||fresh.systemKey)throw new Error('Группа недоступна для удаления.');
        pending=true;sync();try{return await archiveFinanceArticle(existing.articleId);}finally{pending=false;sync();}
      },onSuccess:()=>{layer.v2Close?.();onSaved();}});
  });
  drawValues();sync();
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
function renderArticleTable(host,rows,collapsed,onOpen,onDelete,canonical=false,reorder={},headerless=false){
  return renderGroupDirectory(host,{
    rows,sections:canonical?[['system','СИСТЕМНЫЕ'],['custom','ПОЛЬЗОВАТЕЛЬСКИЕ']]:[['IN','ПРИХОД'],['OUT','РАСХОД'],['TRANSFER','ТРАНЗАКЦИЯ']],collapsed,caption:'Группы',
    getId:a=>a.articleId,getSection:a=>canonical?(a.systemKey?'system':'custom'):a.direction,getCount:a=>a.childCount,getDepth:a=>a.depth,
    canOpen:a=>canonical||!a.systemKey||a.direction!=='TRANSFER',canDelete:a=>!a.systemKey,
    nameData:a=>'data-article-row="'+escapeHtml(a.articleId)+'"'+(canonical||!a.systemKey||a.direction!=='TRANSFER'?' data-finance-article="'+escapeHtml(a.articleId)+'"':''),
    deleteData:'data-article-row-delete',deleteLabel:'Удалить группу',openLabel:'Открыть группу',onOpen,onDelete,headerless,
    rowStyle:a=>stockColorStyle(readArticleColor(a.articleId)),...reorder,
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
function openMechanismArticleX(article,onSaved,getArticles){
  const freshArticle=()=>getFinanceArticleCatalog()?.find(a=>a.articleId===article.articleId)||article;
  const parents=()=>mechanismValueParents(freshArticle(),getArticles());
  let baselineColor=readArticleColor(article.articleId);
  const content='<form class="compact-form" data-mechanism-form novalidate>'+field({label:'Название',name:'articleName',value:article.name,readonly:true})+articleColorMarkup(baselineColor)+
    groupValuesMarkup({add:parents().length>0,addData:'data-mechanism-add',draftData:'data-mechanism-draft',listData:'data-mechanism-values'})+
    '<div class="form-error" role="alert" data-mechanism-error></div>'+groupEditorActions({saveData:'data-finance-article-save'})+'</form>';
  const layer=mountModal(document.body,modal(content,{title:'Группа',variant:'x',surface:'app',xRole:'editor',className:'desktop-service-group-editor-x'}));
  if(!layer)return null;
  const form=layer.querySelector('[data-mechanism-form]'),host=form.querySelector('[data-mechanism-values]'),
    draft=form.querySelector('[data-mechanism-draft]'),plus=form.querySelector('[data-mechanism-add]'),
    save=form.querySelector('[data-finance-article-save]'),error=form.querySelector('[data-mechanism-error]');
  bindArticleColor(form);
  const currentColor=()=>form.elements.articleColor?.value||'';
  let edit=null,pending=false;
  const values=()=>freshArticle().values.filter(v=>!v.archived);
  const name=()=>String(draft.querySelector('[name="valueName"]')?.value||'').trim();
  const parent=()=>{const options=parents();return options.length===1?options[0]:options.find(a=>a.articleId===draft.querySelector('[name="valueParent"]')?.value);};
  const sync=()=>{
    const duplicate=edit&&values().some(v=>v.valueId!==edit.valueId&&normalized(v.name)===normalized(name()));
    save.disabled=pending||(edit?(!name()||Boolean(duplicate)||Boolean(edit.valueId&&name()===edit.name)||Boolean(!edit.valueId&&!parent())):currentColor()===baselineColor);
    if(plus)plus.disabled=pending||Boolean(edit)||!parents().length||currentColor()!==baselineColor;
    host.querySelectorAll('[data-mechanism-value-delete]').forEach(control=>control.disabled=pending||Boolean(edit));
  };
  const drawDraft=()=>{
    draft.innerHTML=edit?groupValueDraft(edit)+(!edit.valueId&&parents().length>1?select({label:'Направление',name:'valueParent',value:'',options:[{value:'',label:'Выберите направление'},...parents().map(a=>({value:a.articleId,label:a.direction==='IN'?'Приход':'Расход'}))]}):''):'';
    sync();
  };
  const begin=value=>{
    if(pending||edit||currentColor()!==baselineColor)return;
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
    event.preventDefault();sync();if(save.disabled||pending)return;
    if(!edit){try{saveArticleColor(article.articleId,currentColor());baselineColor=currentColor();onSaved();sync();layer.v2Close?.();}catch(cause){error.textContent=cause?.message||'Не удалось сохранить цвет.';}return;}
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
  return layer;
}
export function openFinanceArticlesQ(root,{onSaved=()=>{}}={}){
  const getArticles=()=>desktopAvailableArticles(getFinanceArticles(),canUseCapability);
  const getDirectory=()=>availableArticleDirectory(getFinanceArticleCatalog(),getArticles(),canUseCapability);
  const desktop=financeDesktop(root);

  const state={query:'',filters:{},sort:'tree'};
  const collapsed=new Set();
  const layer=mountModal(root,modal(
    '<output data-article-count aria-label="Количество групп" aria-live="polite"></output><div data-finance-article-list></div>'+
    compactButton({kind:'add',className:desktop?'v2-desktop-tool-primary':'',data:'data-add-finance-article title="Добавить группу"',aria:'Добавить группу'}),
    {title:'Группы',variant:'q',surface:'app',className:'desktop-service-groups-q'}
  ));
  if(!layer)return null;
  const host=layer.querySelector('[data-finance-article-list]'),count=layer.querySelector('[data-article-count]'),
    add=layer.querySelector('[data-add-finance-article]');
  moveDesktopQTool(add,{compactHeader:!desktop});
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
    if(item)openArticleX(item,changed,getArticles);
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
    dispose=rows.length?renderArticleTable(host,rows,collapsed,openRow,deleteFromDirectory,canonical,canonical?{
      busy:()=>busy,onReorder:async(section,ids)=>{
        if(busy)throw Error('Дождитесь завершения сохранения.');
        busy=true;sync();
        try{saveArticleSectionOrder(getDirectory()||[],section,ids);onSaved();}finally{busy=false;sync();}
      },onError:cause=>openNotice({title:'Порядок групп',message:cause?.message||'Не удалось сохранить порядок.'}),
    }:{},!desktop):()=>{};
    if(!rows.length)host.innerHTML=emptyState(items.length?'Группы не найдены':'Групп пока нет');
    sync();
  }
  add.addEventListener('click',()=>{if(!busy)openArticleX(null,changed,getArticles);});
  const close=layer.v2Close?.bind(layer);
  if(close)layer.v2Close=()=>{if(!busy){dispose();close();}};
  refresh();
  return layer;
}
