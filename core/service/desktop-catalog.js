// Desktop and Mobile project one active section of the existing Service catalogue.
// Keep V2 rows, catalogue disclosure, price format and reorder owner.
import {button,compactButton,field,select,modal,mountModal,emptyState,v2ListEntry,v2ListEntries,initV2ListReorder,openNotice,costListParts,durationText,durationPicker,initDurationPickers,escapeHtml,costField,initCostFields,collectCost,validateCostDefinition} from '../../ui/ui.js';
import {WORKPLACES_ICON,WORKPLACE_ADD_ICON} from '../../ui/buttons/index.js';
import {checkControl,compactCheck,sortGroupingSection} from '../../ui/selection/check-list.js';
import {serviceTree,serviceTableColumns,serviceUsageText,SERVICE_GROUP_PREFIX as prefix} from './catalog-view.js';
import {getProfile} from '../profile/data.js';
import {catalogDisclosure} from '../inventory/catalog-ui.js';
import {sortedStockChildren} from '../inventory/grouping.js';
import {getProcedures,commitReorderProcedures,commitProcedureBatch} from './procedures/data.js';
import {getProducts,commitReorderProducts,getServiceGroupLevels,getServiceGroupEntries,commitProduct,commitInventoryProductPresentation} from './products/data.js';
import {getWorkplaces} from '../profile/workplaces/data.js';
import {procedureCardPhoto,productCardPhoto} from './card-presentation.js';
import {loadInventory} from '../inventory/service.js';
import {loadAuxiliaryState} from '../runtime/auxiliary-state.js';
import {loadServiceStatistics,serviceCatalogStatistics,serviceSpentText} from './statistics.js';

import {serviceEditFields,serviceDraftValue,serviceSameValue,serviceWorkplaceIds,applyServiceDraft} from './catalog-edit.js';

const key=v=>String(v??'');
const normalize=v=>key(v).toLocaleLowerCase('ru').replace(/ё/g,'е').trim();
const compare=(a,b)=>key(a).localeCompare(key(b),'ru',{numeric:true,sensitivity:'base'});
const money=v=>new Intl.NumberFormat('ru-RU',{maximumFractionDigits:2}).format(v)+' ₽';
const ids=serviceWorkplaceIds;
const dataFor=kind=>kind==='procedures'?getProcedures():getProducts();
const priceText=item=>Object.values(costListParts(item.cost)).filter(Boolean).join(' ');
const numberOrMissing=value=>value==null||key(value).trim()===''?undefined:(Number.isFinite(Number(value))?Number(value):undefined);
const priceNumber=item=>{
  const cost=item.cost||{};
  if(cost.free)return 0;
  return numberOrMissing(cost.mode==='from'||cost.mode==='from-to'?(cost.from!==''&&cost.from!=null?cost.from:cost.amount):(cost.amount!==''&&cost.amount!=null?cost.amount:cost.from));
};
const labels={name:'Наименование',price:'Цена',duration:'Время работы',workplaces:'Число рабочих пространств',count:'Количество выполненных услуг',minutes:'Итог времени',revenue:'Доход'};
const rangeKeys=['price','duration','count','minutes','revenue'];
const hasRange=range=>Boolean(range&&(key(range.min)!==''||key(range.max)!==''));
const filtersActive=state=>Boolean(state.group||state.value||state.workplace||rangeKeys.some(k=>hasRange(state.ranges?.[k])));
export function matchesServiceRanges(data,ranges={}){
  return rangeKeys.every(k=>{
    const range=ranges[k];
    if(!hasRange(range))return true;
    const value=data[k],min=numberOrMissing(range.min),max=numberOrMissing(range.max);
    if(!Number.isFinite(value))return false;
    return (min===undefined||value>=min)&&(max===undefined||value<=max);
  });
}
export function mergeServiceOrder(all,changed){
  const set=new Set(changed);
  if(set.size!==changed.length||changed.some(id=>!all.includes(id)))throw Error('Список изменился.');
  let offset=0;return all.map(id=>set.has(id)?changed[offset++]:id);
}
function groupingKey(kind){
 const p=getProfile(),id=p.platformAccountId||p.id;
 return id?'professional.service.grouping.v1:'+id+':'+kind:'';
}
function readGrouping(kind){
 try{const id=groupingKey(kind),v=id?JSON.parse(localStorage.getItem(id)||'null'):null;
 if(v&&typeof v.groupGroups==='boolean'&&typeof v.groupValues==='boolean')return v;}catch{}
 return {groupGroups:true,groupValues:true};
}
function saveGrouping(kind,st){
 try{const id=groupingKey(kind);if(id)localStorage.setItem(id,JSON.stringify({groupGroups:st.groupGroups,groupValues:st.groupValues}));}catch{}
}
export function renderDesktopServiceCatalog(host,{root,toolbar,onChanged,state,kind:activeKind,desktop=true,onCount,loadProceduresModule,loadProductsModule}){
  let disposed=false,statistics=null,serial=0;
  let disposers=[];
  const fail=error=>openNotice({title:'Сервис',message:error?.message||'Не удалось сохранить.'});
  const kinds=[activeKind==='products'?'products':'procedures'];
  const check=(data,aria,checked=false)=>'<label class="ui-compact-check service-table-check">'+checkControl({data,aria,checked})+'</label>';
  const isServiceKind=kinds[0]==='procedures';
  const sortColumns=Object.entries({...labels,count:isServiceKind?'Количество выполненных услуг':'Количество визитов с товаром'}).filter(([id])=>isServiceKind||!['duration','minutes'].includes(id));
  const columns=serviceTableColumns(kinds[0]);
  const st=state;
  st.drafts ||= new Map();
  st.originals ||= new Map();
  st.editField ||= '';
  st.editActive ||= false;
  st.saving ||= false;
  let ready=false;
  const preferenceKey=()=>{const id=groupingKey(kinds[0]);return id?id+':columns:'+(desktop?'desktop':'mobile'):'';};
  const defaults=()=>Object.fromEntries(columns.map(([id])=>[id,desktop||!['minutes','revenue'].includes(id)]));
  const readColumns=()=>{try{const id=preferenceKey();const saved=id?JSON.parse(localStorage.getItem(id)||'null'):null;return {...defaults(),...Object.fromEntries(columns.filter(([id])=>id!=='name'&&typeof saved?.[id]==='boolean').map(([id])=>[id,saved[id]])),name:true};}catch{return defaults();}};
  const shown=st[desktop?'desktopColumns':'mobileColumns'] ||= readColumns();
  const editable=serviceEditFields(kinds[0]);
  const visible=id=>id==='name'||Boolean(shown[id])||(desktop&&st.editActive&&(editable.includes(id)||(isServiceKind&&id==='usage')));
  const fieldLabel=id=>id==='workplaces'?'Рабочие пространства':columns.find(([k])=>k===id)?.[1]||id;
  const trackWidths={name:['minmax(155px,1fr)',155],price:['minmax(85px,.65fr)',85],duration:['minmax(80px,.45fr)',80],usage:['minmax(130px,.85fr)',130],minutes:['minmax(100px,.65fr)',100],revenue:['minmax(105px,.75fr)',105]};
  const activeRangeKeys=rangeKeys.filter(id=>sortColumns.some(([column])=>column===id));
  const header=columns.map(([id,label])=>{
    const lines=id==='usage'?['Пространства','/ Количество']:id==='duration'?['Время','работы']:id==='minutes'?['Итог','времени']:[label];
    const title=id==='usage'?(isServiceKind?'Рабочие пространства / количество выполненных услуг':'Рабочие пространства / количество визитов с товаром'):label;
    return '<span data-service-column="'+id+'" title="'+escapeHtml(title)+'">'+lines.map(line=>'<span>'+escapeHtml(line)+'</span>').join('')+'</span>';
  });
  const sectionsMarkup=kinds.map(kind=>'<section data-service-desktop-section="'+kind+'"><div data-service-table-host></div></section>').join('');
  host.innerHTML=(desktop?'<section data-service-desktop-group-list data-service-table-kind="combined" data-service-table-mode="'+kinds[0]+'"><div class="service-desktop-table-track"><div class="service-desktop-group-header"><span aria-hidden="true"></span>'+check('data-service-select-all','Выбрать все позиции')+header.join('')+'<span aria-hidden="true"></span></div><div class="service-desktop-group-body" data-service-group-catalog>'+sectionsMarkup+'</div></div></section>':'<div data-service-mobile-list data-service-group-catalog>'+sectionsMarkup+'</div>')+button('Сохранить',{data:'data-service-table-save hidden'});
  const sections=[...host.querySelectorAll('[data-service-desktop-section]')];
  const shell=host.querySelector('[data-service-table-kind]');
  const saveButton=host.querySelector('[data-service-table-save]');
  // The Z work area owns the persistent action; the catalogue owns its
  // visibility and save handler. It must not move with the scrolling rows.
  const surfaceBody=host.closest('[data-v2-z-body]');
  if(saveButton&&surfaceBody?.parentElement?.matches('[data-v2-z],[data-v2-z-layer]')){
    surfaceBody.insertAdjacentElement('afterend',saveButton);
  }
  const editButton=toolbar.querySelector('[data-service-table-edit]');
  const columnsButton=toolbar.querySelector('[data-service-columns]');
  const syncColumns=()=>{
    if(!shell)return;
    const displayed=columns.filter(([id])=>visible(id));
    shell.style.setProperty('--service-columns',['36px','28px',...displayed.map(([id])=>trackWidths[id][0]),'28px'].join(' '));
    shell.style.setProperty('--service-track-min',String((isServiceKind?886:704)-columns.filter(([id])=>!visible(id)).reduce((n,[id])=>n+trackWidths[id][1]+10,0))+'px');
    shell.style.setProperty('--service-edit-column',String(displayed.length+3));
    for(const [id] of columns){
      const index=displayed.findIndex(([k])=>k===id);
      if(index>=0)shell.style.setProperty('--service-column-'+id,String(index+3));
    }
    shell.querySelectorAll('.service-desktop-group-header>[data-service-column]').forEach(node=>{node.hidden=!visible(node.dataset.serviceColumn);});
  };
  const syncEdit=()=>{
    const active=st.editActive,dirty=st.drafts.size>0;
    host.toggleAttribute('data-service-table-editing',active);
    host.toggleAttribute('data-service-table-dirty',active&&dirty);
    if(saveButton){saveButton.hidden=!active||!dirty;saveButton.disabled=st.saving||!ready;}
    if(editButton){editButton.disabled=!ready||st.saving;editButton.setAttribute('aria-pressed',String(active||st.selected?.size>0));editButton.title=st.selected?.size?'Операции с выбранными позициями':active?'Выйти из редактора без сохранения':'Редактор';editButton.setAttribute('aria-label',editButton.title);}
    if(columnsButton)columnsButton.disabled=active||st.saving;
    toolbar.querySelectorAll('[data-view-navigation] button,[data-service-tool],[data-service-add]').forEach(node=>node.disabled=active||st.saving);
    toolbar.querySelectorAll('[data-service-search],[data-service-sort],[data-service-filter]').forEach(node=>node.disabled=st.saving);
    const label=toolbar.querySelector('[data-service-mobile-edit-label]');
    if(label){label.hidden=!active;label.textContent=active?fieldLabel(st.editField):'';}
    if(shell)shell.inert=st.saving;
    const mobileList=host.querySelector('[data-service-mobile-list]');if(mobileList)mobileList.inert=st.saving;
    host.querySelectorAll('[data-service-inline-field]').forEach(cell=>cell.toggleAttribute('data-service-cell-dirty',Object.hasOwn(st.drafts.get(cell.dataset.serviceInlineId)||{},cell.dataset.serviceInlineField)));
  };
  const setDraft=(item,id,value,update=true)=>{
    const itemId=key(item.id),originals=st.originals.get(itemId)||{},draft=st.drafts.get(itemId)||{};
    const original=Object.hasOwn(originals,id)?originals[id]:serviceDraftValue(item,id);
    if(serviceSameValue(id,original,value)){delete draft[id];delete originals[id];}
    else{draft[id]=value;originals[id]=original;}
    if(Object.keys(draft).length){st.drafts.set(itemId,draft);st.originals.set(itemId,originals);}
    else{st.drafts.delete(itemId);st.originals.delete(itemId);}
    if(update)syncEdit();
  };
  const valueFor=(item,id)=>st.drafts.get(key(item.id))?.[id]??serviceDraftValue(item,id);
  const inlineCell=(item,id)=>{
    if(!editable.includes(id)||(id==='name'&&item.inventoryItemId))return '';
    const val=valueFor(item,id);
    const data='data-service-inline-field="'+id+'" data-service-inline-id="'+escapeHtml(item.id)+'"';
    if(id==='workplaces')return '<span class="stock-inline-cell" '+data+'><button type="button" class="ui-select__control service-workplace-trigger" data-service-workplace-editor="'+escapeHtml(item.id)+'" aria-label="'+escapeHtml('Добавить рабочее пространство: '+item.name)+'"><span class="ui-select__value">'+val.length+'</span>'+WORKPLACE_ADD_ICON+'</button></span>';
    if(id==='duration')return '<span class="stock-inline-cell" '+data+'>'+durationPicker({name:'serviceInline_duration',label:'',value:val})+'</span>';
    if(id==='price'&&!item.inventoryItemId&&(val.free||val.mode!=='amount')){
      return '<span class="stock-inline-cell" '+data+'><button type="button" class="ui-select__control" data-service-cost-editor="'+escapeHtml(item.id)+'" aria-label="'+escapeHtml('Цена '+item.name)+'"><span class="ui-select__value">'+escapeHtml(Object.values(costListParts(val)).filter(Boolean).join(' ')||'Цена')+'</span><span class="ui-select__chevron" aria-hidden="true">⌄</span></button></span>';
    }
    return '<span class="stock-inline-cell" '+data+'>'+field({name:'serviceInline_'+id,value:id==='price'?key(val.amount??val.from):key(val),type:id==='name'?'text':'number',min:id==='name'?undefined:'0',step:id==='price'?'0.01':undefined,inputmode:id==='price'?'decimal':undefined,aria:fieldLabel(id)+' '+item.name})+'</span>';
  };
  const openCostEditor=(item,anchor)=>{
    const layer=mountModal(anchor,modal(costField({name:'serviceInlineCost',value:valueFor(item,'price')})+'<p class="form-error" data-service-cost-error role="alert"></p>'+button('Применить',{data:'data-service-cost-apply'}),{title:'Цена',variant:'x',xRole:'editor',surface:'app'}));
    if(!layer)return;initCostFields(layer);
    layer.querySelector('[data-service-cost-apply]')?.addEventListener('click',()=>{
      const next=collectCost(layer,'serviceInlineCost'),error=validateCostDefinition(next);
      if(error){layer.querySelector('[data-service-cost-error]').textContent=error;return;}
      setDraft(item,'price',next);layer.v2Close?.();refresh();
    });
  };
  columnsButton?.addEventListener('click',event=>{
    if(st.editActive||st.saving)return;
    const layer=mountModal(event.currentTarget,modal('<div class="sort-grouping-options">'+columns.map(([id,label])=>compactCheck({label,checked:visible(id),disabled:id==='name',data:'data-service-view-column="'+id+'"'})).join('')+'</div>',{variant:'x',title:desktop?'Столбцы':'Поля списка',surface:'app',className:'people-action-popup people-sort-popup'}));
    layer?.querySelectorAll('[data-service-view-column]').forEach(control=>control.addEventListener('change',()=>{
      if(control.dataset.serviceViewColumn==='name')return;
      shown[control.dataset.serviceViewColumn]=control.checked;
      try{const id=preferenceKey();if(id)localStorage.setItem(id,JSON.stringify(shown));}catch{}
      refresh();
    }));
  });
  const selectedItems=()=>dataFor(kinds[0]).filter(item=>st.selected?.has(selectionKey(kinds[0],item.id)));
  const openWorkplaceEditor=(anchor,items)=>{
    const catalog=getWorkplaces().map(w=>({value:key(w.key||w.id),label:w.name||'Рабочее пространство'})).filter(w=>w.value);
    const available=catalog.filter(w=>items.some(item=>!valueFor(item,'workplaces').includes(w.value)));
    if(!available.length){openNotice({title:'Рабочие пространства',message:catalog.length?'Все рабочие пространства уже добавлены.':'Нет рабочих пространств.'});return;}
    const markup=select({label:'Рабочее пространство',name:'serviceWorkplaceAdd',value:'',options:[{value:'',label:'Выбрать'},...available]})+'<p class="form-error" data-service-workplace-error role="alert"></p>'+button('Применить',{data:'data-service-workplace-apply'});
    const layer=mountModal(anchor,modal(markup,{title:'Рабочие пространства',variant:'x',xRole:'editor',surface:'app'}));
    layer?.querySelector('[data-service-workplace-apply]')?.addEventListener('click',()=>{
      if(st.saving||disposed)return;
      try{
        const id=layer.querySelector('[name="serviceWorkplaceAdd"]')?.value;
        const spaces=getWorkplaces();
        if(!id||!available.some(w=>w.value===id)||!spaces.some(w=>key(w.key||w.id)===id))throw Error('Выберите рабочее пространство.');
        const current=new Map(getProcedures().map(item=>[key(item.id),item]));
        const changes=items.map(old=>{
          const item=current.get(key(old.id));if(!item)throw Error('Список изменился.');
          const value=[...new Set([...valueFor(item,'workplaces'),id])];
          applyServiceDraft(item,{workplaces:value},'procedures',validateCostDefinition,spaces);
          return {item,value};
        });
        if(!desktop){st.editField='workplaces';st.editActive=true;}
        for(const {item,value} of changes)setDraft(item,'workplaces',value,false);
        layer.v2Close?.();refresh();
      }catch(error){layer.querySelector('[data-service-workplace-error]').textContent=error.message;}
    });
  };
  const openBulk=(anchor,items,fields)=>{
    const layer=mountModal(anchor,modal('<div class="people-action-menu">'+fields.map(id=>button(escapeHtml(id==='price'?'Фиксированная цена':fieldLabel(id)),{variant:'secondary',data:'data-service-bulk-field="'+id+'"'})).join('')+'</div>',{variant:'x',xRole:'action',title:'Действия',surface:'app',className:'people-action-popup people-sort-popup'}));
    layer?.querySelectorAll('[data-service-bulk-field]').forEach(control=>control.addEventListener('click',()=>{
      const id=control.dataset.serviceBulkField;if(!fields.includes(id))return;layer.v2Close?.();
      if(id==='workplaces'){openWorkplaceEditor(anchor,items);return;}
      const inputMarkup=id==='duration'
        ?durationPicker({name:'serviceBulkValue',label:fieldLabel(id),value:valueFor(items[0],id)})
        :field({name:'serviceBulkValue',type:'number',min:'0',step:'0.01',inputmode:'decimal',label:fieldLabel(id)});
      const popup=mountModal(anchor,modal(inputMarkup+'<p class="form-error" data-service-bulk-error role="alert"></p>'+button('Применить',{data:'data-service-bulk-apply'}),{variant:'x',xRole:'picker',title:fieldLabel(id),surface:'app'}));
      if(popup&&id==='duration')initDurationPickers(popup);
      popup?.querySelector('[data-service-bulk-apply]')?.addEventListener('click',()=>{
        if(st.saving||disposed)return;
        const raw=popup.querySelector('[name="serviceBulkValue"]')?.value||'';
        const value=id==='price'?{mode:'amount',free:false,amount:raw,from:'',to:''}:raw;
        try{
          if(!raw.trim())throw Error('Укажите значение.');
          const current=dataFor(kinds[0]),byId=new Map(current.map(item=>[key(item.id),item]));
          const target=items.map(item=>byId.get(key(item.id)));
          if(target.some(item=>!item))throw Error('Список изменился.');
          for(const item of target)applyServiceDraft(item,{[id]:value},kinds[0],validateCostDefinition);
          if(!desktop){st.editField=id;st.editActive=true;}
          for(const item of target)setDraft(item,id,value,false);
          popup.v2Close?.();refresh();
        }catch(error){popup.querySelector('[data-service-bulk-error]').textContent=error.message;}
      });
    }));
  };
  editButton?.addEventListener('click',event=>{
    if(!ready||st.saving)return;
    const selected=selectedItems(),bulkFields=editable.filter(id=>id!=='name'&&(desktop||!st.editActive||st.editField===id));
    if(selected.length&&bulkFields.length){
      if(desktop&&!st.editActive){st.editActive=true;refresh();}
      openBulk(event.currentTarget,selected,bulkFields);return;
    }
    if(st.editActive){st.editActive=false;st.editField='';st.drafts.clear();st.originals.clear();refresh();return;}
    if(desktop){st.editActive=true;refresh();return;}
    const layer=mountModal(event.currentTarget,modal('<div class="people-action-menu">'+editable.map(id=>button(escapeHtml(fieldLabel(id)),{variant:'secondary',data:'data-service-edit-field="'+id+'"'})).join('')+'</div>',{variant:'x',title:'Редактировать поле',surface:'app',className:'people-action-popup people-sort-popup'}));
    layer?.querySelectorAll('[data-service-edit-field]').forEach(control=>control.addEventListener('click',()=>{
      if(!editable.includes(control.dataset.serviceEditField))return;
      st.editField=control.dataset.serviceEditField;st.editActive=true;layer.v2Close?.();refresh();
    }));
  });
  saveButton?.addEventListener('click',async()=>{
    if(st.saving||!ready||!st.drafts.size)return;
    st.saving=true;syncEdit();
    try{
      const kind=kinds[0],current=dataFor(kind),byId=new Map(current.map(item=>[key(item.id),item]));
      const checkedDraft=(item,draft)=>{
        const original=st.originals.get(key(item.id))||{};
        for(const field of Object.keys(draft))if(!serviceSameValue(field,serviceDraftValue(item,field),original[field]))throw Error('Данные изменились: '+item.name);
        return applyServiceDraft(item,draft,kind,validateCostDefinition,getWorkplaces());
      };
      for(const [id,draft] of st.drafts){
        if(!byId.has(id))throw Error('Позиция больше не доступна.');
        checkedDraft(byId.get(id),draft);
      }
      if(kind==='procedures'){
        await commitProcedureBatch(values=>{
          const active=new Set(values.filter(item=>!item.deletedAt).map(item=>key(item.id)));
          if([...st.drafts.keys()].some(id=>!active.has(id)))throw Error('Список изменился.');
          return values.map(item=>st.drafts.has(key(item.id))&&!item.deletedAt?checkedDraft(item,st.drafts.get(key(item.id))):item);
        });
        st.drafts.clear();st.originals.clear();
      }else{
        for(const [id,draft] of [...st.drafts]){
          const item=getProducts().find(row=>key(row.id)===id);
          if(!item)throw Error('Товар больше не доступен.');
          const updated=checkedDraft(item,draft);
          if(item.inventoryItemId)await commitInventoryProductPresentation(item.inventoryItemId,{price:updated.cost.amount,about:item.about,groupValues:item.groupValues});
          else await commitProduct(updated);
          st.drafts.delete(id);st.originals.delete(id);
        }
      }
      st.editActive=false;st.editField='';
    }catch(error){fail(error);}
    finally{st.saving=false;if(!disposed)refresh();}
  });
  if(typeof st.groupGroups!=='boolean'||typeof st.groupValues!=='boolean')Object.assign(st,readGrouping(kinds[0]));
  st.selected ||= new Set();
  st.ranges ||= {};
  for(const id of Object.keys(st.ranges))if(!activeRangeKeys.includes(id))delete st.ranges[id];
  if(!activeRangeKeys.includes(st.rangeMetric))st.rangeMetric='';
  if(st.sort!=='manual'&&!sortColumns.some(([id])=>id===st.sort.split(':')[0]))st.sort='manual';
  st.groupCollapsed ||= new Set();
  let selectable=[];
  const selectionKey=(kind,id)=>JSON.stringify([kind,key(id)]);
  const syncSelection=()=>{
    const available=new Set(selectable);
    for(const id of st.selected)if(!available.has(id))st.selected.delete(id);
    host.querySelectorAll('[data-service-select]').forEach(control=>{control.checked=st.selected.has(control.value);});
    const all=host.querySelector('[data-service-select-all]');
    if(all){all.disabled=!selectable.length;all.checked=selectable.length>0&&st.selected.size===selectable.length;all.indeterminate=st.selected.size>0&&!all.checked;}
    onCount(selectable.length,st.selected.size);
    syncEdit();
  };
  host.querySelector('[data-service-select-all]')?.addEventListener('change',event=>{
    st.selected=new Set(event.target.checked?selectable:[]);syncSelection();
  });
  const refresh=()=>{
    if(disposed||!host.isConnected)return;
    disposers.forEach(fn=>fn());disposers=[];serial=0;
    selectable=[];
    syncColumns();
    for(const section of sections){
      const kind=section.dataset.serviceDesktopSection,isService=kind==='procedures',all=dataFor(kind),levels=getServiceGroupLevels(kind);
      const workplaceNames=new Map(getWorkplaces().map(w=>[key(w.key||w.id),w.name]));
      const valueNames=item=>levels.flatMap(g=>item.groupValues?.[g.id]?[g.name,g.values?.find(v=>v.id===item.groupValues[g.id])?.name||'']:[]);
      const stat=item=>statistics?.[kind]?.get(key(item.id));
      const data=item=>({name:item.name,price:priceNumber(item),duration:isService?numberOrMissing(item.duration):undefined,workplaces:ids(item).length,count:stat(item)?.count,minutes:isService?stat(item)?.minutes:undefined,revenue:stat(item)?.revenue});
      const rows=all.filter(item=>normalize([item.name,priceText(item),...ids(item).map(id=>workplaceNames.get(id)),...valueNames(item)].join(' ')).includes(normalize(st.query)) &&(!st.group||levels.some(g=>kind+':'+g.id===st.group&&Boolean(item.groupValues?.[g.id])))&&(!st.value||levels.some(g=>kind+':'+g.id===st.group&&key(item.groupValues?.[g.id])===st.value))&&(!st.workplace||(st.workplace==='none'?!ids(item).length:ids(item).includes(st.workplace)))&&matchesServiceRanges(data(item),st.ranges));
      if(st.sort!=='manual'){
        const [column,dir]=st.sort.split(':');
        rows.sort((a,b)=>{const x=data(a)[column],y=data(b)[column];if(x==null||y==null)return x==null?(y==null?compare(a.name,b.name):1):-1;return ((typeof x==='number'&&typeof y==='number')?x-y:compare(x,y))*(dir==='desc'?-1:1)||compare(a.name,b.name)});
      }
      const manual=!st.editActive&&st.sort==='manual'&&!st.query&&!filtersActive(st);
      selectable.push(...rows.map(item=>selectionKey(kind,item.id)));
      const {tree,criteria}=serviceTree(rows,levels,st);
      const scopes=[];
      const row=(item,scope)=>{
        const stats=stat(item),price=costListParts(item.cost);
        const cells={duration:isService?durationText(item.duration):'',usage:serviceUsageText(ids(item).length,stats?.count),minutes:isService?(stats?serviceSpentText(stats.minutes):'—'):'',revenue:stats?money(stats.revenue):'—'};
        const selectedId=selectionKey(kind,item.id);
        const checkbox='<label class="ui-compact-check service-table-check">'+checkControl({data:'data-service-select',aria:'Выбрать '+item.name,value:selectedId,checked:st.selected.has(selectedId)})+'</label>';
        const title=item.name||'';
        const mobileEdit=st.editActive&&!desktop;
        if(!desktop){
          const duration=mobileEdit||!isService||!visible('duration')?'':cells.duration;
          const showUsage=!mobileEdit&&visible('usage');
          const spaces=ids(item).length,visits=stats?.count;
          const usageLabel='Рабочие пространства: '+spaces+'; '+(isService?'Визиты с выполненной услугой: ':'Визиты с товаром: ')+(visits??'—');
          const subtitle=[duration,showUsage?cells.usage:''].filter(Boolean).join(' — ');
          const usageMarkup=showUsage?'<span class="service-mobile-usage" title="'+escapeHtml(usageLabel)+'" aria-label="'+escapeHtml(usageLabel)+'">'+WORKPLACES_ICON+'<span>'+escapeHtml(cells.usage)+'</span></span>':'';
          const subtitleMarkup='<small class="service-mobile-meta">'+escapeHtml(duration)+(duration&&showUsage?' — ':'')+usageMarkup+'</small>';
          const totals=[isService&&visible('minutes')?cells.minutes:'',visible('revenue')?cells.revenue:''].filter(Boolean).join(' / ');
          const right=mobileEdit?(inlineCell(item,st.editField)||'<span class="service-mobile-readonly">Недоступно</span>'):'<span class="list-entry__right">'+
            (visible('price')?[price.rightTop,price.rightBottom].filter(Boolean).map((v,i)=>'<'+(i?'small':'strong')+'>'+escapeHtml(v)+'</'+(i?'small':'strong')+'>').join(''):'')+'</span>'+
            (totals?'<small class="service-mobile-totals">'+escapeHtml(totals)+'</small>':'');
          let html=v2ListEntry({title,subtitle,omitEmptySubtitle:true,image:isService?procedureCardPhoto(item):productCardPhoto(item),initial:(title||'?').slice(0,1).toUpperCase(),interactive:true,reorderHandle:manual,reorderAria:'Изменить порядок',className:'service-mobile-entry'+(mobileEdit?' service-mobile-entry--editing':''),data:'data-service-position="'+escapeHtml(item.id)+'" data-reorder-id="'+escapeHtml(item.id)+'" data-service-reorder-scope="'+scope+'"',aria:'Открыть '+title});
          if(subtitle)html=html.replace('<small>'+escapeHtml(subtitle)+'</small>',()=>subtitleMarkup);
          html=html.replace(/^<button\b/,'<div role="group"').replace(/ type="button"/,'').replace(/ aria-pressed="[^"]*"/,'').replace(/ aria-label="[^"]*"/,'').replace(/<\/button>\s*$/,'</div>');
          html=html.replace('<span class="list-entry__main',checkbox+'<span class="list-entry__main');
          if(!mobileEdit)html=html.replace('<span class="list-entry__main','<span tabindex="0" role="button" data-service-open aria-label="'+escapeHtml('Открыть '+title)+'" class="list-entry__main');
          html=html.replace(/(\s*<\/span>\s*<\/div>)$/,right+'$1');
          return html.replace('data-reorder-handle','data-reorder-handle data-service-handle="'+scope+'"');
        }
        const priceEdit=st.editActive?inlineCell(item,'price'):'';
        const values=(visible('price')?'<span class="list-entry__right service-desktop-price" data-service-column="price">'+(priceEdit||[price.rightTop,price.rightBottom].filter(Boolean).map((v,i)=>'<'+(i?'small':'strong')+'>'+escapeHtml(v)+'</'+(i?'small':'strong')+'>').join(''))+'</span>':'')+columns.filter(([id])=>visible(id)&&Object.hasOwn(cells,id)).map(([id])=>'<span class="service-desktop-value" data-service-column="'+id+'">'+(st.editActive&&id==='duration'?inlineCell(item,id):st.editActive&&isService&&id==='usage'?inlineCell(item,'workplaces')+'<small>'+escapeHtml(stats?.count==null?'—':String(stats.count))+'</small>':escapeHtml(cells[id]))+'</span>').join('');
        let html=v2ListEntry({title,subtitle:'',omitEmptySubtitle:true,image:isService?procedureCardPhoto(item):productCardPhoto(item),initial:(title||'?').slice(0,1).toUpperCase(),interactive:true,reorderHandle:manual,reorderAria:'Изменить порядок',data:'data-service-position="'+escapeHtml(item.id)+'" data-reorder-id="'+escapeHtml(item.id)+'" data-service-reorder-scope="'+scope+'"',aria:'Открыть '+title});
        html=html.replace(/^<button\b/,'<div role="group"').replace(/ type="button"/,'').replace(/ aria-pressed="[^"]*"/,'').replace(/ aria-label="[^"]*"/,'').replace(/<\/button>\s*$/,'</div>');
        html=html.replace('<span class="list-entry__main',checkbox+'<span class="list-entry__main');
        const nameEdit=st.editActive?inlineCell(item,'name'):'';
        if(nameEdit)html=html.replace(/<span class="list-entry__main"><span class="list-entry__text">.*?<\/span><\/span>/s,'<span class="list-entry__main">'+nameEdit+'</span>');
        const edit=st.editActive?'':compactButton({kind:'edit',className:'service-table-edit',data:'data-service-edit title="Редактировать"',aria:'Редактировать '+title});
        html=html.replace(/(\s*<\/span>\s*<\/div>)$/,values+edit+'$1');
        if(!st.editActive)html=html.replace('<span class="list-entry__main','<span tabindex="0" role="button" data-service-open aria-label="'+escapeHtml('Открыть '+title)+'" class="list-entry__main');
        return html.replace('data-reorder-handle','data-reorder-handle data-service-handle="'+scope+'"');
      };
      const walk=node=>{
        const children=sortedStockChildren(node,criteria);
        // Group and value order belongs exclusively to the Groups editor.
        // Catalogue headings disclose content; only positions can be reordered here.
        let html=children.length?'<div class="list-entries service-desktop-branch">'+children.map(child=>{
          const groupOrder=child.group.id.startsWith(prefix);
          const collapseKey=JSON.stringify([kind,child.key]);
          return catalogDisclosure(child.value,walk(child),Boolean(node.key),child.items.length)
            .replace('<section ','<section data-service-collapse-key="'+escapeHtml(collapseKey)+'" data-table-group-level="'+(groupOrder?'group':'value')+'" ');
        }).join('')+'</div>':'';
        if(node.direct.length){
          const scope='s'+(++serial);scopes.push(scope);
          html+='<div class="list-entries" data-service-scope="'+scope+'">'+node.direct.map(item=>row(item,scope)).join('')+'</div>';
        }
        return html;
      };
      const table=section.querySelector('[data-service-table-host]');
      table.innerHTML=rows.length?walk(tree):emptyState(all.length?'Ничего не найдено':isService?'Услуг пока нет':'Товаров пока нет');
      table.querySelectorAll('[data-service-collapse-key]').forEach(panel=>{
        const details=panel.querySelector(':scope > details');
        if(!details)return;
        const id=panel.dataset.serviceCollapseKey;
        st.groupOpened ||= new Set();
        details.open=desktop?!st.groupCollapsed.has(id):st.groupOpened.has(id);
        details.addEventListener('toggle',()=>{if(details.open){st.groupCollapsed.delete(id);st.groupOpened.add(id);}else{st.groupCollapsed.add(id);st.groupOpened.delete(id);}});
      });
      table.querySelectorAll('[data-service-select]').forEach(control=>control.addEventListener('change',()=>{
        if(control.checked)st.selected.add(control.value);else st.selected.delete(control.value);syncSelection();
      }));
      table.querySelectorAll('[data-service-position]').forEach(el=>{
        const openRow=async()=>{
          try{const m=await (isService?loadProceduresModule():loadProductsModule());if(disposed)return;const open=isService?m.openProcedureOverview:m.openProductOverview;open(root,el.dataset.servicePosition,{onChanged});}catch(e){fail(e)}
        };
        el.addEventListener('click',event=>{if(!st.editActive&&!event.target.closest('.service-table-check,[data-reorder-handle],[data-service-edit]'))void openRow();});
        const item=all.find(row=>key(row.id)===el.dataset.servicePosition);
        if(item){
          el.querySelectorAll('[data-service-inline-field]').forEach(cell=>{
            const id=cell.dataset.serviceInlineField;
            const input=cell.querySelector(id==='duration'?'[data-duration-value]':'input');if(!input)return;
            if(id==='duration')initDurationPickers(cell);
            input.addEventListener(id==='duration'?'change':'input',()=>{
              const raw=input.value;
              const val=id==='price'?{...valueFor(item,id),mode:'amount',free:false,amount:raw}:raw;
              setDraft(item,id,val);
            });
          });
          el.querySelector('[data-service-workplace-editor]')?.addEventListener('click',event=>{event.stopPropagation();openWorkplaceEditor(event.currentTarget,[item]);});
          el.querySelector('[data-service-cost-editor]')?.addEventListener('click',event=>{event.stopPropagation();openCostEditor(item,event.currentTarget);});
        }
        el.querySelector('[data-service-edit]')?.addEventListener('click',async event=>{
          event.stopPropagation();
          try{
            const m=await (isService?loadProceduresModule():loadProductsModule());
            if(disposed)return;
            const item=dataFor(kind).find(row=>key(row.id)===el.dataset.servicePosition);
            if(!item)return;
            const edit=isService?m.openProcedureEditor:m.openProductEditor;
            edit(root,item,{onChanged});
          }catch(error){fail(error)}
        });
        el.querySelector('[data-service-open]')?.addEventListener('keydown',event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();void openRow();}});
      });
      if(manual)for(const scope of scopes){
        const list=table.querySelector('[data-service-scope="'+scope+'"]');
        if(!list)continue;
        disposers.push(initV2ListReorder(list,{selector:'[data-service-reorder-scope="'+scope+'"]',handleSelector:'[data-service-handle="'+scope+'"]',onReorder:async ordered=>{
          const merged=mergeServiceOrder(dataFor(kind).map(i=>key(i.id)),ordered);
          await (isService?commitReorderProcedures(merged):commitReorderProducts(merged));
          refresh();
        },onError:fail}));
      }
    }
    toolbar.querySelector('[data-service-filter]')?.setAttribute('aria-pressed',String(filtersActive(st)));
    toolbar.querySelector('[data-service-sort]')?.setAttribute('aria-pressed',String(st.sort!=='manual'));
    syncSelection();
  };
  toolbar.querySelector('[data-service-search]')?.addEventListener('input',e=>{st.query=e.target.value;refresh()});
  toolbar.querySelector('[data-service-filter]')?.addEventListener('click',e=>{
    const anchor=e.currentTarget;anchor.dataset.v2AnchorWidth='360';
    const none={value:'',label:'Без фильтра'};
    const rangeLabels={price:'Цена, ₽',duration:'Время работы, мин',count:isServiceKind?'Количество выполненных услуг':'Количество визитов с товаром',minutes:'Итог времени, мин',revenue:'Доход, ₽'};
    const rangeFields=()=>{
      const k=st.rangeMetric||'';
      const range=st.ranges[k]||{};
      const integer=k==='count'||k==='duration'||k==='minutes';
      const bound=(side,label)=>field({name:'range_'+side,type:'number',inputmode:integer?'numeric':'decimal',placeholder:label,value:key(range[side]),disabled:!k,step:integer?'1':'0.01',min:k==='revenue'?'':'0',data:'data-service-range="'+escapeHtml(k)+'" data-service-bound="'+side+'" aria-label="'+escapeHtml((rangeLabels[k]||'Показатель')+' '+label.toLowerCase())+'"'});
      return select({name:'rangeMetric',value:k,options:[{value:'',label:'Выбрать показатель'},...activeRangeKeys.map(value=>({value,label:rangeLabels[value]}))]})+
        '<div class="service-filter-range">'+bound('min','От')+bound('max','До')+'</div>';
    };
    const selectors=()=>{
      const entries=getServiceGroupEntries().filter(g=>g.kind===kinds[0]);
      const group=entries.find(g=>g.key===st.group);
      return select({label:'Группа',name:'group',value:st.group,options:[none,...entries.map(g=>({value:g.key,label:g.name}))]})+
      (group?.values?.length?select({label:'Значение',name:'value',value:st.value,options:[none,...group.values.map(v=>({value:v.id,label:v.name}))]}):'')+
      select({label:'Рабочие пространства',name:'workplace',value:st.workplace,options:[none,{value:'none',label:'Без рабочего пространства'},...getWorkplaces().map(w=>({value:key(w.key||w.id),label:w.name}))]});
    };
    const fields=()=>'<div class="form-grid"><div class="form-grid" data-service-filter-selectors>'+selectors()+'</div><div class="form-grid" data-service-range-fields>'+rangeFields()+'</div></div>';
    const layer=mountModal(anchor,modal('<div data-people-filter-fields>'+fields()+'</div><div class="modal-actions" data-people-filter-actions'+(filtersActive(st)?'':' hidden')+'>'+button('Сбросить',{variant:'secondary',data:'data-people-filter-action'})+'</div>',{title:'Фильтр',variant:'x',surface:'app',className:'people-action-popup people-filter-popup'}));
    if(!layer)return;
    const actions=layer.querySelector('[data-people-filter-actions]');
    const apply=()=>{actions.hidden=!filtersActive(st);refresh()};
    layer.addEventListener('change',ev=>{
      if(ev.target.name==='rangeMetric'){
        const metric=ev.target.value;
        if(!activeRangeKeys.includes(metric)&&metric!=='')return;
        if(metric!==st.rangeMetric){st.rangeMetric=metric;st.ranges={};}
        layer.querySelector('[data-service-range-fields]').innerHTML=rangeFields();
        apply();return;
      }
      if(!['group','value','workplace'].includes(ev.target.name))return;
      st[ev.target.name]=ev.target.value;
       if(ev.target.name==='group')st.value='';
      if(ev.target.name==='group')layer.querySelector('[data-service-filter-selectors]').innerHTML=selectors();
      apply();
    });
    layer.addEventListener('input',ev=>{
      const input=ev.target;
      const k=input.dataset.serviceRange,side=input.dataset.serviceBound;
      if(!activeRangeKeys.includes(k)||!['min','max'].includes(side)||!input.validity.valid)return;
      const next={...(st.ranges[k]||{}),[side]:input.value};
      st.ranges[k]=next;
      apply();
    });
    layer.querySelector('[data-people-filter-action]')?.addEventListener('click',()=>{
      st.group='';st.value='';st.workplace='';st.ranges={};st.rangeMetric='';
      layer.querySelector('[data-people-filter-fields]').innerHTML=fields();apply();
    });
  });
  toolbar.querySelector('[data-service-sort]')?.addEventListener('click',e=>{
    const anchor=e.currentTarget;
    const options=[['manual','Ручной порядок'],...sortColumns.flatMap(([id,label])=>[
      [id+':asc',label+' — '+(id==='name'?'от А до Я':'по возрастанию')],
      [id+':desc',label+' — '+(id==='name'?'от Я до А':'по убыванию')]
    ])];
    const grouping=sortGroupingSection([
      {label:'По группам',checked:st.groupGroups,data:'data-service-group-groups',aria:'Группировать по группам'},
      {label:'По значениям',checked:st.groupValues,data:'data-service-group-values',aria:'Группировать по значениям'}
    ]);
    const markup='<div class="people-action-menu">'+grouping+options.map(([value,label])=>
      button(escapeHtml(label),{variant:'secondary',data:'data-service-sort-choice="'+escapeHtml(value)+'" aria-pressed="'+(value===st.sort)+'"'})).join('')+'</div>';
    const layer=mountModal(anchor,modal(markup,{title:'Сортировка',variant:'x',surface:'app',xRole:'action',className:'people-action-popup people-sort-popup'}));
    for(const [selector,key] of [['[data-service-group-groups]','groupGroups'],['[data-service-group-values]','groupValues']]){
      const control=layer?.querySelector(selector);
      control?.addEventListener('change',()=>{st[key]=control.checked;saveGrouping(kinds[0],st);refresh();});
    }
    layer?.querySelectorAll('[data-service-sort-choice]').forEach(control=>control.addEventListener('click',()=>{
      const next=control.dataset.serviceSortChoice;
      if(!options.some(([value])=>value===next))return;
      st.sort=next;layer.v2Close?.();refresh();
    }));
  });
  refresh();
  void Promise.all([...(isServiceKind?[]:[loadInventory()]),loadAuxiliaryState('service')]).then(()=>{if(disposed)return;ready=true;refresh();return loadServiceStatistics()}).then(()=>{if(disposed)return;statistics=serviceCatalogStatistics(isServiceKind?getProcedures():[],isServiceKind?[]:getProducts());if(!st.editActive)refresh()}).catch(e=>{if(!disposed)console.error('Service statistics unavailable',e)});
  return ()=>{disposed=true;disposers.forEach(fn=>fn());saveButton?.remove();};
}
