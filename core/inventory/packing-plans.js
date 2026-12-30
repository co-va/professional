import { inventoryPositionComparator } from './inventory.js';
import { inventoryDesktop, inventoryDesktopHeader, inventoryDesktopFilter, inventoryDesktopSort, inventoryTable, inventoryRowButton, bindInventoryTableRows } from './desktop.js';
import { actionBlock, button, compactButton, emptyState, escapeHtml, field, modal, mountModal, page, select, setV2ZHeaderRows, workspaceHeaderContext } from '../../ui/ui.js';
import { openSelectorAt } from '../../ui/selectors/index.js';
import { compactCheck } from '../../ui/selection/check-list.js';
import { initV2ListReorder } from '../../ui/lists/list-entry.js';
import { CONSUMABLES_ICON } from '../../ui/buttons/index.js';
import { openRecordConsumptionEditor } from '../records/consumables.js';
import { bindDesktopQStickyCatalog, moveDesktopQTool } from '../../ui/v2/z-layout.js';
import { apiRequest, apiResponseJson, getAuthToken } from '../auth.js';
import { getInventoryItems } from './data.js';
import { getInventorySessionEpoch, loadInventory } from './service.js';
import { inventoryLocations, storageName } from './stock-targets.js';
import { stockIdentitySearchValues } from './stock-identity.js';
import { canonicalInventoryUnit } from './stock-movement-quantity.js';
import { getPeople, getIdentityMemberKeys, getIdentityPeople } from '../people/data.js';
import { getRecords } from '../record/read.js';
import { getProcedures } from '../service/procedures/data.js';
import { loadRecordCreationOperationalState } from '../runtime/operational-state.js';
import { loadBusinessState } from '../runtime/business-state.js';
import { flattenRecipeGroups, recipeGroups, isPastRecipeRecord, normalizeRecipe, latestExpectedClient, groupPackingClients, addExpectedClients, packingTotals, packingClientVisits, packingPackedRows, packingProductName, replacePackingProduct, packingClientProcedures, packingStoredOrder, packingOrderedFacts, removePackingProduct, packingCounts } from './packing-plan-model.js';

const PATH='/inventory/packing-plans';
const text=v=>String(v??'').trim();
const clone=v=>JSON.parse(JSON.stringify(v));
const qty=v=>Number(v).toLocaleString('ru-RU',{maximumFractionDigits:3});
const today=()=>{const d=new Date();return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-')};
const option=(value,label)=>({value:text(value),label:text(label)});
const labelPerson=p=>[p.name,p.surname].filter(Boolean).join(' ')||text(p.id)||text(p.key);
const identities=key=>[...new Set([key,...getIdentityMemberKeys(key),...getIdentityPeople(key).flatMap(p=>[p.key,p.id])].map(text).filter(Boolean))];
const catalog=()=>getInventoryItems().filter(i=>!i.archivedAt).sort(inventoryPositionComparator);
const request=async(path='',method='GET',body)=>apiResponseJson(await apiRequest(PATH+path,{method,...(body===undefined?{}:{body:JSON.stringify(body)})}),'Не удалось сохранить или загрузить комплектацию');
const pick=(name,label,opts,value='',searchable=true)=>select({name,label,value,options:[option('','Выберите'),...opts],searchable});
const removeButton=(attr,index,aria='Удалить')=>compactButton({kind:'remove',data:attr+'="'+index+'"',aria});
const formValue=(host,name)=>text(host.querySelector('[name="'+name+'"]')?.value);
const rowItems=items=>Array.isArray(items)?items:[];
const planPayload=draft=>({name:text(draft.name),workplaceId:null,storageLocationId:draft.storageLocationId||null,from:draft.from||null,to:draft.to||null,clients:draft.clients,extras:draft.extras,packed:draft.packed});

function openPackingEditor(current,onSaved){
  const token=getAuthToken(),epoch=getInventorySessionEpoch();
  const validSession=()=>token===getAuthToken()&&epoch===getInventorySessionEpoch();
  const desktop=inventoryDesktop(document.querySelector('[data-v2-app]'));
  const stock=catalog(),people=getPeople(),procedures=getProcedures(),locations=inventoryLocations();
  const records=getRecords();
  const draft=clone(current||{id:crypto.randomUUID(),name:'',storageLocationId:'',from:null,to:null,clients:[],extras:[],packed:[]});
  const selectedProducts=new Set(),invalidPacked=new Set();
  let replacementId='',positionOrder=packingStoredOrder(draft,stock),disposeReorder=()=>{};
  const heading=(label,action='')=>'<div class="ui-table-totals" data-table-totals-align="'+(action?'edges':'start')+'"><output>'+label+'</output>'+action+'</div>';
  const body=['<div class="compact-form inventory-stocktake-form" data-packing-editor>',
    '<div class="inventory-order-catalog-controls">',
    field({name:'packingName',label:'Название',value:draft.name,required:true,maxlength:'160'}),
    '</div>',
    '<div data-q-sticky-section><div data-q-sticky-section-heading>'+heading('Клиенты <span data-packing-client-count></span>',compactButton({kind:'add',data:'data-packing-add-client',aria:'Добавить клиентов'}))+
    '</div><div data-packing-clients data-v2-layer-gesture-ignore></div></div>',
    '<div data-q-sticky-section><div data-q-sticky-section-heading>'+heading('Комплектация',select({name:'packingProduct',value:'',options:stock.map(i=>({value:text(i.itemId),label:packingProductName(i),searchText:stockIdentitySearchValues(i).filter(Boolean).join(' ')})),searchable:true,triggerKind:'add',pickerTitle:'Продукция',placeholder:'Название, артикул',data:'data-packing-add-extra',aria:'Добавить продукцию'}))+
    '<div class="ui-table-totals" data-table-totals-align="edges"><output data-packing-product-count></output><output data-packing-piece-count></output></div></div><div data-packing-totals data-v2-layer-gesture-ignore></div></div><p class="form-error" role="alert" data-packing-error hidden></p>',
    '</div>',compactButton({kind:'storage',data:'data-packing-storage',aria:'Склад назначения'}),button('Применить',{className:'ui-button--content-width',data:'data-packing-save'}),
    current?compactButton({kind:'trash',data:'data-packing-delete',aria:'Удалить комплектацию'}):'',
  ].join('');
  const layer=mountModal(document.body,modal(body,{title:'Комплектация',variant:'q',surface:'app',className:'inventory-stocktake-q'}));
  if(!layer)return;
  const host=layer.querySelector('[data-packing-editor]'),clients=host.querySelector('[data-packing-clients]'),totals=host.querySelector('[data-packing-totals]'),error=host.querySelector('[data-packing-error]');
  const save=layer.querySelector('[data-packing-save]');
  bindDesktopQStickyCatalog(host,host.querySelector('[data-q-sticky-section-heading]'),{wide:true});
  const storageButton=layer.querySelector('[data-packing-storage]');
  moveDesktopQTool(storageButton,{actionBelowTitle:true});
  moveDesktopQTool(save,{actionBelowTitle:true});
  const toolbar=save.closest('.desktop-q-toolbar');
  toolbar?.setAttribute('data-q-primary-leading','');
  storageButton.classList.add('desktop-q-leading-icon');
  save.classList.add('desktop-q-h-action');
  const deletePlan=layer.querySelector('[data-packing-delete]');
  if(deletePlan)moveDesktopQTool(deletePlan,{actionBelowTitle:true});
  const storageChoices=[option('','Без склада'),...locations.map(p=>option(p.locationId,storageName(p)))];
  const syncStorage=()=>{
    const choice=storageChoices.find(p=>p.value===text(draft.storageLocationId));
    storageButton.setAttribute('aria-label','Склад назначения: '+(choice?.label||'Не выбран'));
    storageButton.title=storageButton.getAttribute('aria-label');
    storageButton.setAttribute('aria-pressed',String(Boolean(draft.storageLocationId)));
  };
  storageButton.addEventListener('click',()=>{
    const content='<div class="people-action-menu">'+storageChoices.map(choice=>button(escapeHtml(choice.label)+(choice.value===text(draft.storageLocationId)?' <span aria-hidden="true">✓</span>':''),{variant:'secondary',data:'data-packing-storage-choice="'+escapeHtml(choice.value)+'" aria-pressed="'+(choice.value===text(draft.storageLocationId))+'"',aria:choice.label})).join('')+'</div>';
    const popup=mountModal(storageButton,modal(content,{title:'Склад назначения',variant:'x',xRole:'action',surface:'app',className:'people-action-popup'}));
    popup?.querySelectorAll('[data-packing-storage-choice]').forEach(control=>control.addEventListener('click',()=>{
      draft.storageLocationId=control.dataset.packingStorageChoice||null;popup.v2Close?.();syncStorage();renderTotals();
    }));
  });
  syncStorage();
  const fail=err=>{error.textContent=err?.message||String(err);error.hidden=!error.textContent};
  const clearError=()=>{error.textContent='';error.hidden=true};
  const readFields=()=>{
    draft.name=formValue(host,'packingName');
  };
  const clientProcedures=key=>packingClientProcedures(procedures,records,identities(key),today());
  const groupedClients=()=>groupPackingClients(draft.clients,identities);
  const materialCount=rows=>rows.reduce((n,row)=>n+rowItems(row.recipeItems).length,0);
  let previousDemand=new Set(packingTotals(draft,stock).rows.filter(row=>row.forecast>0||row.extra>0).map(row=>row.itemId));
  function renderDetails(){
    const demand=new Set(packingTotals(draft,stock).rows.filter(row=>row.forecast>0||row.extra>0).map(row=>row.itemId));
    // Ordered zero placeholders must not turn a removed client's forecast into
    // an extra product; keep any measured or explicitly selected product.
    draft.packed=draft.packed.filter(row=>Number(row.quantity)>0||!previousDemand.has(text(row.itemId))||demand.has(text(row.itemId))||selectedProducts.has(text(row.itemId)));
    previousDemand=demand;
    const groups=groupedClients();
    host.querySelector('[data-packing-client-count]').textContent=groups.length?' · '+groups.length:'';
    clients.innerHTML=groups.length?inventoryTable(groups,[
      {key:'name',label:'Клиент',render:group=>'<button type="button" class="stock-mobile-identity" data-packing-client-expenses="'+escapeHtml(group.key)+'" aria-label="'+escapeHtml(group.personName)+'"><strong>'+escapeHtml(group.personName)+'</strong><span class="ui-list__secondary">'+escapeHtml(materialCount(group.rows)?[...new Set(group.rows.filter(row=>row.recipeItems.length).map(row=>row.procedureName).filter(Boolean))].join(', ')+' · '+materialCount(group.rows)+' поз.':'Рецепта пока нет')+'</span></button>'},
      {key:'actions',label:'',width:72,render:group=>'<div class="ui-header-actions ui-header-actions--end"><span data-packing-client-icon aria-hidden="true">'+CONSUMABLES_ICON+'</span>'+
        removeButton('data-packing-remove-client',escapeHtml(group.key),'Убрать '+group.personName)+'</div>'},
    ],'Клиенты',{columnLayout:true,headerless:!desktop}):'';
    clients.querySelectorAll('tbody tr').forEach(tr=>{tr.dataset.packingClientRow=''});
    renderTotals();
  }
  const resultRows=()=>packingTotals(draft,stock,{selectedItemIds:[...selectedProducts],positionOrder});
  const updateProductCount=rows=>{const c=packingCounts(rows);host.querySelector('[data-packing-product-count]').textContent=c.positions+' поз.';host.querySelector('[data-packing-piece-count]').textContent=qty(c.pieces)+' шт.'+(c.packages?' / '+qty(c.packages)+' уп.':'');};
  const amount=(n,row)=>n===null?'—':qty(n)+' '+row.unit;
  const coverageLabel=r=>amount(r.coverage.value,r);
  const coverageTitle=r=>({short:'Не хватает',exact:'Расход покрыт',surplus:'Больше необходимого'})[r.coverage.state];
  function renderTotals(){
    if(invalidPacked.size){invalidPacked.clear();clearError();}
    readFields();
    disposeReorder();
    const result=resultRows();
    updateProductCount(result.rows);
    const input=(r,kind,value,unit,integer=false)=>unit?'<div class="stock-inline-cell packing-quantity-field">'+field({name:kind+'_'+r.itemId,type:'number',min:'0',step:integer?'1':'0.001',inputmode:integer?'numeric':'decimal',value:value||'',data:'data-packing-'+kind+'="'+escapeHtml(r.itemId)+'" aria-label="'+escapeHtml((kind==='packed-loose'&&unit==='г'?'Общий вес с тарой, ':'Взял с собой, ')+unit+': '+r.name)+'"'}).replace('<span></span>','')+'<small aria-hidden="true">'+escapeHtml(unit)+'</small></div>':'';
    const columns=[
      {key:'drag',width:36,render:r=>'<span class="list-entry__reorder-handle" data-reorder-handle role="button" tabindex="0" aria-label="Переместить '+escapeHtml(r.name)+'"><span aria-hidden="true">⋮⋮</span></span>'},
      {key:'name',render:r=>'<button type="button" class="stock-mobile-identity" data-packing-replace-product="'+escapeHtml(r.itemId)+'" aria-label="'+escapeHtml('Выбрать продукт вместо '+r.name)+'"><span class="packing-product-name"><strong>'+escapeHtml(r.name)+'</strong></span><span class="packing-product-coverage"><span data-packing-collect="'+escapeHtml(r.itemId)+'">'+escapeHtml(amount(r.collect,r))+'</span><strong data-packing-coverage="'+escapeHtml(r.itemId)+'" data-coverage-state="'+r.coverage.state+'" title="'+coverageTitle(r)+'">'+escapeHtml(coverageLabel(r))+'</strong></span></button>'},
      {key:'count',width:54,render:r=>input(r,'packed-count',r.packedFields.count,r.packedFields.countUnit,true)},
      {key:'loose',width:68,render:r=>input(r,'packed-loose',r.packedFields.loose,r.packedFields.looseUnit)},
      {key:'actions',width:36,render:r=>removeButton('data-packing-remove-reserve',escapeHtml(r.itemId),'Убрать '+r.name)},
    ];
    totals.innerHTML=result.warnings.map(w=>'<p class="form-error">'+escapeHtml(w)+'</p>').join('')+
      (result.rows.length?inventoryTable(result.rows,columns,'Комплектация',{columnLayout:true,headerless:true}):'');
    const tbody=totals.querySelector('tbody');
    if(tbody){
      tbody.classList.add('list-entries');tbody.setAttribute('data-ui-table-reorder','');
      tbody.querySelectorAll('tr').forEach((tr,i)=>{tr.dataset.packingTotalRow='';tr.dataset.reorderId=result.rows[i].itemId;});
      disposeReorder=initV2ListReorder(tbody,{selector:'tr[data-reorder-id]',onReorder:ids=>{positionOrder=ids;},onError:fail});
    }
  }
  function updateRow(id){
    const rows=resultRows().rows;updateProductCount(rows);
    const row=rows.find(r=>r.itemId===id);
    if(!row)return;
    const find=attr=>[...totals.querySelectorAll('['+attr+']')].find(node=>node.getAttribute(attr)===id);
    const collect=find('data-packing-collect'),coverage=find('data-packing-coverage');
    if(collect)collect.textContent=amount(row.collect,row);
    if(coverage){coverage.textContent=coverageLabel(row);coverage.dataset.coverageState=row.coverage.state;coverage.title=coverageTitle(row);}
  }
  function selectProduct(id){
    const item=stock.find(i=>text(i.itemId)===id);
    if(!item)return;
    selectedProducts.add(id);
    if(!draft.packed.some(r=>r.itemId===id))draft.packed.push({itemId:id,quantity:0,unit:canonicalInventoryUnit(item.unit)||item.unit});
    renderTotals();
    const input=[...totals.querySelectorAll('[data-packing-packed-count],[data-packing-packed-loose]')].find(node=>node.dataset.packingPackedCount===id||node.dataset.packingPackedLoose===id);
    input?.focus({preventScroll:true});input?.scrollIntoView({block:'nearest'});
  }
  const openReplacement=(id,anchor)=>{
    replacementId=id;
    const input=host.querySelector('[name="packingProduct"]'),trigger=host.querySelector('button[data-packing-add-extra]');
    if(!input||!trigger)return;
    input.value=id;
    openSelectorAt(trigger,anchor);
  };
  const replaceProduct=(sourceId,targetId)=>{
    if(sourceId===targetId)return;
    try{
      const visible=resultRows().rows.map(row=>row.itemId);
      const changed=replacePackingProduct(draft,sourceId,targetId,stock);
      if(positionOrder.length)positionOrder=visible.includes(targetId)?visible.filter(id=>id!==sourceId):visible.map(id=>id===sourceId?targetId:id);
      draft.clients=changed.clients;draft.extras=changed.extras;draft.packed=changed.packed;
      selectedProducts.delete(sourceId);selectedProducts.add(targetId);invalidPacked.delete(sourceId);
      renderDetails();
    }catch(err){fail(err)}
  };
  const savedTemplates=rows=>{
    const byProcedure=new Map();
    for(const row of rows){
      if(!row.procedureId)continue;
      if(!byProcedure.has(row.procedureId))byProcedure.set(row.procedureId,[]);
      byProcedure.get(row.procedureId).push(...rowItems(row.recipeItems));
    }
    return [...byProcedure].map(([procedureId,items])=>({procedureId,groups:recipeGroups(items)}));
  };
  const openClientExpenses=(key,anchor)=>{
    readFields();clearError();
    const group=groupedClients().find(g=>g.key===key);
    if(!group)return;
    const choices=packingClientVisits(records,clientProcedures(group.personKey),identities(group.personKey),today());
    if(choices.length<2){editClientExpenses(group,choices[0]||null);return;}
    const currentSource=group.rows.find(row=>row.recipeRecordId)?.recipeRecordId;
    const currentChoice=choices.some(r=>text(r.id)===currentSource);
    const options=(currentChoice?'':button('Текущий рецепт',{variant:'secondary',data:'data-packing-recipe-date=""'}))+choices.map(visit=>button(escapeHtml(text(visit.date).slice(0,10).split('-').reverse().join('.')+(visit.from?' · '+text(visit.from):'')),{variant:'secondary',data:'data-packing-recipe-date="'+escapeHtml(text(visit.id))+'"'})).join('');
    const popup=mountModal(anchor,modal('<div class="people-action-menu" data-packing-recipe-dates>'+options+'</div>',{title:'История расхода',variant:'x',surface:'app',xRole:'action',className:'people-action-popup'}));
    popup?.querySelectorAll('[data-packing-recipe-date]').forEach(control=>control.addEventListener('click',()=>{
      const visit=choices.find(r=>text(r.id)===control.dataset.packingRecipeDate)||null;
      popup.v2Close?.();editClientExpenses(group,visit);
    }));
  };
  const editClientExpenses=(group,visit)=>{
    const available=new Map(clientProcedures(group.personKey).map(p=>[text(p.id),{id:text(p.id),name:text(p.name||p.title),rows:[]}]));
    for(const row of group.rows)if(row.procedureId&&!available.has(row.procedureId))available.set(row.procedureId,{id:row.procedureId,name:row.procedureName||row.procedureId,rows:[]});
    if(!available.size){fail('Нет услуг для формирования рецепта');return}
    const person=people.find(p=>identities(group.personKey).includes(p.key));
    const sourceId=text(visit?.id),currentSource=group.rows.find(row=>row.recipeRecordId)?.recipeRecordId;
    // Keep edits to the source already selected; selecting another date replaces only this plan snapshot.
    const chosenRows=visit&&sourceId!==currentSource?latestExpectedClient({...person,key:group.personKey,name:group.personName,surname:''},[visit],clientProcedures(group.personKey),identities(group.personKey),today(),stock):group.rows;
    const local={person:{key:group.personKey,id:person?.id||'',name:group.personName},consumableTemplates:savedTemplates(chosenRows)};
    openRecordConsumptionEditor(local,[...available.values()],{planDraft:{noHistory:true,onApply:templates=>{
      const replacement=[];
      for(const template of templates){
        const id=text(template.procedureId),previous=group.rows.find(row=>row.procedureId===id);
        const recipeItems=normalizeRecipe(flattenRecipeGroups(template.groups),stock,{allowUnresolved:true});
        if(!recipeItems.length)continue;
        if(recipeItems.some(item=>text(item.groupName).length>160||item.groupIndex>499))throw Error('Сократите название группы или количество групп.');
        const chosen=chosenRows.find(row=>row.procedureId===id)?.recipeRecordId;
        replacement.push({key:previous?.key||crypto.randomUUID(),personKey:group.personKey,personName:group.personName,recordId:group.recordId,procedureId:id,procedureName:available.get(id)?.name||previous?.procedureName||id,recipeRecordId:chosen||null,recipeItems});
      }
      if(!replacement.length)replacement.push({key:group.key,personKey:group.personKey,personName:group.personName,recordId:group.recordId,procedureId:'',procedureName:'',recipeRecordId:null,recipeItems:[]});
      const index=draft.clients.indexOf(group.rows[0]);
      const retained=draft.clients.filter(row=>!group.rows.includes(row));
      retained.splice(Math.max(0,index),0,...replacement);
      draft.clients=retained;renderDetails();
    }}});
  };
  host.addEventListener('change',event=>{
    const name=event.target.name||'';
    if(name==='packingProduct'&&event.target.value){const id=event.target.value,source=replacementId;event.target.value='';replacementId='';if(source)replaceProduct(source,id);else selectProduct(id);}
  });
  host.addEventListener('input',event=>{
    const id=event.target.dataset.packingPackedCount??event.target.dataset.packingPackedLoose;
    if(id===undefined)return;
    const item=stock.find(i=>text(i.itemId)===id),row=event.target.closest('tr');
    try{
      if(!item||event.target.validity?.badInput)throw Error('Проверьте количество');
      const rows=packingPackedRows(item,row.querySelector('[data-packing-packed-count]')?.value,row.querySelector('[data-packing-packed-loose]')?.value);
      draft.packed=draft.packed.filter(r=>r.itemId!==id).concat(rows);
      selectedProducts.add(id);invalidPacked.delete(id);if(!invalidPacked.size)clearError();updateRow(id);
    }catch{invalidPacked.add(id);fail('Проверьте количество взятого продукта');}
  });
  const addPeople=()=>{
    readFields();clearError();
    const occupied=new Set(draft.clients.flatMap(row=>identities(row.personKey))),seen=new Set();
    const candidates=people.filter(p=>{const keys=identities(p.key);if(keys.some(key=>occupied.has(key)||seen.has(key)))return false;keys.forEach(key=>seen.add(key));return true;});
    const chosen=new Set(),historical=records.filter(r=>isPastRecipeRecord(r,today()));
    const withHistory=new Set(historical.filter(r=>rowItems(r.consumableTemplates).some(t=>text(t.procedureId)&&flattenRecipeGroups(t.groups).length)).flatMap(r=>[text(r.person?.key),text(r.person?.id)]).filter(Boolean));
    const hasHistory=p=>identities(p.key).some(key=>withHistory.has(key));
    let filters={history:''},sort='name-asc';
    const body='<div data-packing-client-picker><div class="ui-header-query"><div class="ui-search-field">'+field({name:'packingClientSearch',type:'search',placeholder:'Поиск',autocomplete:'off',data:'data-packing-client-search'})+'</div>'+
      compactButton({kind:'filter',data:'data-packing-client-filter',aria:'Фильтр'})+compactButton({kind:'sort',data:'data-packing-client-sort',aria:'Сортировка'})+'</div>'+
      '<div class="ui-table-totals" data-table-totals-align="start"><output data-packing-client-picker-count></output></div><div data-packing-client-options></div></div>'+
      actionBlock(button('Применить',{data:'data-packing-confirm-people'}));
    const picker=mountModal(document.body,modal(body,{title:'Клиенты',variant:'x',xRole:'editor',surface:'app',className:'modal--form-sheet'}));
    if(!picker)return;
    const search=picker.querySelector('[data-packing-client-search]'),optionsHost=picker.querySelector('[data-packing-client-options]'),confirmation=picker.querySelector('[data-packing-confirm-people]');
    const sync=()=>{picker.querySelector('[data-packing-client-picker-count]').textContent=candidates.length+' / '+chosen.size;confirmation.disabled=!chosen.size};
    const draw=()=>{
      const keywords=text(search.value).toLocaleLowerCase('ru').split(/\s+/).filter(Boolean);
      const visible=candidates.filter(p=>(!filters.history||(filters.history==='yes')===hasHistory(p))&&keywords.every(word=>[labelPerson(p),p.id,p.uei,...rowItems(p.phones)].join(' ').toLocaleLowerCase('ru').includes(word))).sort((a,b)=>labelPerson(a).localeCompare(labelPerson(b),'ru')*(sort==='name-desc'?-1:1));
      optionsHost.innerHTML=visible.length?inventoryTable(visible,[
        {key:'select',label:'',width:36,render:p=>compactCheck({checked:chosen.has(p.key),data:'data-packing-person-check="'+escapeHtml(p.key)+'"',aria:labelPerson(p)})},
        {key:'name',label:'Клиент',render:p=>'<strong>'+escapeHtml(labelPerson(p))+'</strong><br><span class="ui-list__secondary">'+escapeHtml(p.uei||p.id||'')+'</span>'},
      ],'Клиенты',{columnLayout:true,headerless:!desktop}):'<p class="ui-list__secondary">Клиенты не найдены</p>';
      sync();
    };
    optionsHost.addEventListener('change',event=>{const key=event.target.dataset.packingPersonCheck;if(key===undefined)return;event.target.checked?chosen.add(key):chosen.delete(key);sync()});
    optionsHost.addEventListener('click',event=>{if(event.target.closest('label,input'))return;event.target.closest('tr')?.querySelector('[data-packing-person-check]')?.click()});
    search.addEventListener('input',draw);
    picker.querySelector('[data-packing-client-filter]').addEventListener('click',e=>inventoryDesktopFilter(e.currentTarget,filters,state=>select({name:'history',label:'Рецепты',value:state.history,options:[option('','Все'),option('yes','С историей'),option('no','Без истории')]}),value=>{filters=value;draw()}));
    picker.querySelector('[data-packing-client-sort]').addEventListener('click',e=>inventoryDesktopSort(e.currentTarget,[option('name-asc','Имя А—Я'),option('name-desc','Имя Я—А')],sort,value=>{sort=value;draw()}));
    confirmation.addEventListener('click',()=>{
      for(const person of candidates.filter(p=>chosen.has(p.key)))draft.clients=addExpectedClients(draft.clients,latestExpectedClient(person,historical,clientProcedures(person.key),identities(person.key),today(),stock),identities);
      picker.v2Close?.();renderDetails();
    });
    draw();
  };
  host.addEventListener('click',event=>{
    const target=event.target.closest('button'),clientRow=event.target.closest('[data-packing-client-row]');
    const productRow=event.target.closest('[data-packing-total-row]');
    if(productRow&&event.target.closest('[data-table-column="name"]')&&!event.target.closest('[data-packing-remove-reserve]')){const anchor=productRow.querySelector('[data-packing-replace-product]');if(anchor)openReplacement(anchor.dataset.packingReplaceProduct,anchor);return;}
    if(target?.hasAttribute('data-packing-add-extra')){replacementId='';host.querySelector('[name="packingProduct"]').value='';}
    if(clientRow&&!target?.hasAttribute('data-packing-remove-client')){
      const anchor=clientRow.querySelector('[data-packing-client-expenses]');
      if(anchor)openClientExpenses(anchor.dataset.packingClientExpenses,anchor);
      return;
    }
    if(!target)return;
    if(target.hasAttribute('data-packing-add-client'))addPeople();
    else if(target.hasAttribute('data-packing-remove-client')){
      const group=groupedClients().find(g=>g.key===target.dataset.packingRemoveClient);
      if(group){draft.clients=draft.clients.filter(row=>!group.rows.includes(row));renderDetails();}
    }else if(target.hasAttribute('data-packing-remove-reserve')){const id=target.dataset.packingRemoveReserve;const changed=removePackingProduct(draft,id);draft.clients=changed.clients;draft.extras=changed.extras;draft.packed=changed.packed;positionOrder=positionOrder.filter(value=>value!==id);selectedProducts.delete(id);invalidPacked.delete(id);renderDetails();}
  });
  save.addEventListener('click',async()=>{
    readFields();clearError();
    if(!validSession()){fail('Сеанс изменился. Откройте раздел заново.');return}
    if(invalidPacked.size){fail('Проверьте количество взятого продукта');return;}
    if(!draft.name){fail('Укажите название');return}
    if(draft.from&&draft.to&&draft.from>draft.to){fail('Проверьте период');return}
    save.disabled=true;
    try{
      const payload=planPayload({...draft,packed:packingOrderedFacts(draft.packed,resultRows().rows)});
      const response=current?await request('/'+encodeURIComponent(current.id),'PUT',{...payload,expectedUpdatedAt:current.updatedAt}):await request('','POST',{...payload,id:draft.id});
      if(!response.plan?.id)throw Error('Сохранение не подтверждено');
      if(!validSession())return;
      layer.v2Close?.();onSaved();
    }catch(err){fail(err);save.disabled=false}
  });
  layer.querySelector('[data-packing-delete]')?.addEventListener('click',async()=>{
    if(!validSession()||!window.confirm('Удалить план комплектации?'))return;
    try{const response=await request('/'+encodeURIComponent(current.id),'DELETE',{expectedUpdatedAt:current.updatedAt});if(!response.deleted)throw Error('Удаление не подтверждено');if(validSession()){layer.v2Close?.();onSaved()}}
    catch(err){fail(err)}
  });
  renderDetails();
}

export function renderPackingPlans(root){
  const desktop=inventoryDesktop(root);
  let disposed=false,ready=false,plans=[],filters={storage:''},sort='date-desc';
  root.innerHTML=page([workspaceHeaderContext({title:'Комплектация'}),'<div class="ui-table-totals" data-table-totals-align="start"><output data-packing-count></output></div><div data-packing-list'+(desktop?' data-inventory-desktop-table':' data-stock-mobile-table-scroll data-v2-layer-gesture-ignore')+'></div>']);
  const host=root.querySelector('[data-packing-list]'),count=root.querySelector('[data-packing-count]');
  const search=field({name:'packingSearch',type:'search',placeholder:'Поиск',autocomplete:'off',data:'data-packing-search'});
  const header=desktop?inventoryDesktopHeader(root,'Комплектация',search,[{kind:'filter',data:'data-packing-filter',aria:'Фильтр'},{kind:'sort',data:'data-packing-sort',aria:'Сортировка'},{label:'+',className:'v2-desktop-tool-primary',data:'data-packing-new',aria:'Создать комплектацию'}]):setV2ZHeaderRows(root,['<div class="ui-header-action-stack"><div class="ui-header-actions">'+compactButton({kind:'add',data:'data-packing-new',aria:'Создать комплектацию'})+'</div><div class="ui-header-query"><div class="ui-search-field">'+search+'</div>'+compactButton({kind:'filter',data:'data-packing-filter',aria:'Фильтр'})+compactButton({kind:'sort',data:'data-packing-sort',aria:'Сортировка'})+'</div></div>'])[0];
  const render=()=>{
    if(disposed||!host.isConnected)return;
    const keywords=text(header?.querySelector('[data-packing-search]')?.value).toLocaleLowerCase('ru').split(/\s+/).filter(Boolean);
    const rows=plans.filter(p=>(!filters.storage||p.storageLocationId===filters.storage)&&keywords.every(k=>[p.name,...rowItems(p.clients).map(c=>c.personName)].join(' ').toLocaleLowerCase('ru').includes(k))).sort((a,b)=>sort==='name'?a.name.localeCompare(b.name,'ru'):text(b.updatedAt).localeCompare(text(a.updatedAt)));
    count.textContent='Планов: '+rows.length;
    const clientsCount=p=>groupPackingClients(p.clients,identities).length;
    const cols=desktop?[{key:'name',label:'Комплектация',render:p=>inventoryRowButton(p.name,'data-packing-open',p.id)},{key:'clients',label:'Клиентов',render:p=>String(clientsCount(p))}]:[{key:'name',render:p=>'<button class="stock-mobile-identity" type="button" data-packing-open="'+escapeHtml(p.id)+'"><strong>'+escapeHtml(p.name)+'</strong></button>'},{key:'clients',width:80,render:p=>String(clientsCount(p))}];
    host.innerHTML=rows.length?inventoryTable(rows,cols,'Комплектация',{columnLayout:true,headerless:!desktop}):'<p class="ui-list__secondary">Планы не найдены</p>';
    bindInventoryTableRows(host,'[data-packing-open]',node=>openPackingEditor(plans.find(p=>p.id===node.dataset.packingOpen),refresh));
  };
  const refresh=async()=>{
    if(disposed)return;host.innerHTML=emptyState('Загрузка','Загружаем комплектацию.');
    try{const [result]=await Promise.all([request(),loadInventory({preferRecent:true}),loadRecordCreationOperationalState(),loadBusinessState()]);if(disposed)return;plans=rowItems(result.plans);ready=true;render();}
    catch(error){if(!disposed)host.innerHTML=emptyState('Не удалось загрузить комплектацию',error.message);}
  };
  header?.querySelector('[data-packing-search]')?.addEventListener('input',render);
  header?.querySelector('[data-packing-new]')?.addEventListener('click',()=>{if(ready)openPackingEditor(null,refresh)});
  header?.querySelector('[data-packing-sort]')?.addEventListener('click',e=>inventoryDesktopSort(e.currentTarget,[option('date-desc','Недавно изменённые'),option('name','Название А—Я')],sort,value=>{sort=value;render()}));
  header?.querySelector('[data-packing-filter]')?.addEventListener('click',e=>inventoryDesktopFilter(e.currentTarget,filters,state=>pick('storage','Место назначения',inventoryLocations().map(p=>option(p.locationId,storageName(p))),state.storage),value=>{filters=value;render()}));
  void refresh();
  return()=>{disposed=true};
}
