import { inventoryDesktop, inventoryDesktopHeader, inventoryDesktopFilter, inventoryDesktopSort, inventoryTable, inventoryRowButton, bindInventoryTableRows } from './desktop.js';
import { actionBlock, button, compactButton, emptyState, escapeHtml, field, modal, mountModal, page, select, setV2ZHeaderRows, workspaceHeaderContext } from '../../ui/ui.js';
import { compactCheck } from '../../ui/selection/check-list.js';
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
import { getWorkplaces } from '../profile/workplaces/data.js';
import { getRecords } from '../record/read.js';
import { getProcedures } from '../service/procedures/data.js';
import { proceduresForWorkplace } from '../service/procedures/selection.js';
import { loadRecordCreationOperationalState } from '../runtime/operational-state.js';
import { loadBusinessState } from '../runtime/business-state.js';
import { flattenRecipeGroups, recipeGroups, isPastRecipeRecord, normalizeRecipe, latestExpectedClient, groupPackingClients, addExpectedClients, packingTotals, packingReserve } from './packing-plan-model.js';

const PATH='/inventory/packing-plans';
const text=v=>String(v??'').trim();
const clone=v=>JSON.parse(JSON.stringify(v));
const qty=v=>Number(v).toLocaleString('ru-RU',{maximumFractionDigits:3});
const today=()=>{const d=new Date();return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-')};
const option=(value,label)=>({value:text(value),label:text(label)});
const labelPerson=p=>[p.name,p.surname].filter(Boolean).join(' ')||text(p.id)||text(p.key);
const identities=key=>[...new Set([key,...getIdentityMemberKeys(key),...getIdentityPeople(key).flatMap(p=>[p.key,p.id])].map(text).filter(Boolean))];
const catalog=()=>getInventoryItems().filter(i=>!i.archivedAt);
const request=async(path='',method='GET',body)=>apiResponseJson(await apiRequest(PATH+path,{method,...(body===undefined?{}:{body:JSON.stringify(body)})}),'Не удалось сохранить или загрузить комплектацию');
const pick=(name,label,opts,value='',searchable=true)=>select({name,label,value,options:[option('','Выберите'),...opts],searchable});
const removeButton=(attr,index,aria='Удалить')=>compactButton({kind:'remove',data:attr+'="'+index+'"',aria});
const formValue=(host,name)=>text(host.querySelector('[name="'+name+'"]')?.value);
const rowItems=items=>Array.isArray(items)?items:[];
const planPayload=draft=>({name:text(draft.name),workplaceId:draft.workplaceId||null,storageLocationId:draft.storageLocationId||null,from:draft.from||null,to:draft.to||null,clients:draft.clients,extras:draft.extras,packed:draft.packed});

function openPackingEditor(current,onSaved){
  const token=getAuthToken(),epoch=getInventorySessionEpoch();
  const validSession=()=>token===getAuthToken()&&epoch===getInventorySessionEpoch();
  const desktop=inventoryDesktop(document.querySelector('[data-v2-app]'));
  const stock=catalog(),people=getPeople(),procedures=getProcedures(),places=getWorkplaces(),locations=inventoryLocations();
  const records=getRecords();
  const draft=clone(current||{id:crypto.randomUUID(),name:'',workplaceId:'',storageLocationId:'',from:null,to:null,clients:[],extras:[],packed:[]});
  const selectedReserve=new Set(),invalidReserve=new Set();
  const heading=(label,action='')=>'<div class="ui-table-totals" data-table-totals-align="'+(action?'edges':'start')+'"><output>'+label+'</output>'+action+'</div>';
  const body=['<div class="compact-form inventory-stocktake-form" data-packing-editor>',
    '<div class="inventory-order-catalog-controls">',
    field({name:'packingName',label:'Название',value:draft.name,required:true,maxlength:'160'}),
    '<div class="form-grid form-grid--two">',
    pick('packingWorkplace','Пространство',places.map(p=>option(p.key,[p.name,p.city].filter(Boolean).join(' · '))),draft.workplaceId),
    pick('packingStorage','Склад назначения',locations.map(p=>option(p.locationId,storageName(p))),draft.storageLocationId),
    '</div></div>',
    '<div>'+heading('Клиенты <span data-packing-client-count></span>',compactButton({kind:'add',data:'data-packing-add-client',aria:'Добавить клиентов'}))+
    '<div data-packing-clients data-v2-layer-gesture-ignore></div></div>',
    '<div>'+heading('Комплектация',select({name:'packingReserveProduct',value:'',options:stock.map(i=>({value:text(i.itemId),label:text(i.name),meta:stockIdentitySearchValues(i).filter(Boolean).join(' · ')})),searchable:true,triggerKind:'add',pickerTitle:'Продукция',placeholder:'Название, артикул',data:'data-packing-add-extra',aria:'Добавить продукцию'}))+
    '<div data-packing-totals data-v2-layer-gesture-ignore></div></div><p class="form-error" role="alert" data-packing-error hidden></p>',
    '</div>',button('Применить',{data:'data-packing-save'}),
    current?'<div class="people-overview-footer ui-header-actions">'+button('Удалить',{variant:'danger',data:'data-packing-delete'})+'</div>':'',
  ].join('');
  const layer=mountModal(document.body,modal(body,{title:'Комплектация',variant:'q',surface:'app',className:'inventory-stocktake-q'}));
  if(!layer)return;
  const host=layer.querySelector('[data-packing-editor]'),clients=host.querySelector('[data-packing-clients]'),totals=host.querySelector('[data-packing-totals]'),error=host.querySelector('[data-packing-error]');
  const save=layer.querySelector('[data-packing-save]');
  bindDesktopQStickyCatalog(host,host.querySelector('.ui-table-totals'),{wide:true});
  moveDesktopQTool(save,{compactHeader:true});
  const fail=err=>{error.textContent=err?.message||String(err);error.hidden=!error.textContent};
  const clearError=()=>{error.textContent='';error.hidden=true};
  const readFields=()=>{
    draft.name=formValue(host,'packingName');draft.workplaceId=formValue(host,'packingWorkplace');draft.storageLocationId=formValue(host,'packingStorage');
  };
  const scopedProcedures=()=>proceduresForWorkplace(procedures,draft.workplaceId);
  const syncAddClient=()=>{host.querySelector('[data-packing-add-client]').disabled=!draft.workplaceId;};
  const groupedClients=()=>groupPackingClients(draft.clients,identities);
  const materialCount=rows=>rows.reduce((n,row)=>n+rowItems(row.recipeItems).length,0);
  function renderDetails(){
    const groups=groupedClients();
    host.querySelector('[data-packing-client-count]').textContent=groups.length?' · '+groups.length:'';
    clients.innerHTML=groups.length?inventoryTable(groups,[
      {key:'name',label:'Клиент',render:group=>'<strong>'+escapeHtml(group.personName)+'</strong><br><span class="ui-list__secondary">'+escapeHtml(materialCount(group.rows)?[...new Set(group.rows.filter(row=>row.recipeItems.length).map(row=>row.procedureName).filter(Boolean))].join(', ')+' · '+materialCount(group.rows)+' поз.':'Рецепта пока нет')+'</span>'},
      {key:'actions',label:'',width:92,render:group=>'<div class="ui-header-actions people-overview-tools ui-header-actions--end">'+
        button(CONSUMABLES_ICON,{variant:'secondary',data:'data-packing-client-expenses="'+escapeHtml(group.key)+'" title="Расходники"',aria:'Расходники '+group.personName})+
        removeButton('data-packing-remove-client',escapeHtml(group.key),'Убрать '+group.personName)+'</div>'},
    ],'Клиенты',{columnLayout:true,headerless:!desktop}):'';
    clients.querySelectorAll('tbody tr').forEach(tr=>{tr.dataset.packingClientRow=''});
    renderTotals();syncAddClient();
  }
  const resultRows=()=>packingTotals(draft,stock,{selectedItemIds:[...selectedReserve]});
  const amount=(n,row)=>n===null?'—':qty(n)+' '+row.unit;
  const collectLabel=r=>amount(r.collect,r)+(r.breakdown?.count>0?' · '+qty(r.breakdown.count)+' '+r.breakdown.packageUnit+(r.breakdown.loose?' '+amount(r.breakdown.loose,r):''):'');
  const remainingLabel=r=>'Осталось: '+amount(r.remaining,r);
  const requirementLabel=r=>(r.have>0?'Всего: '+amount(r.need,r)+' · ':'')+'Собрать: '+collectLabel(r);
  const forecastLabel=r=>'Расход: '+amount(r.forecast,r)+(r.have!==null?' · На месте: '+amount(r.have,r):'');
  function renderTotals(){
    // Re-render restores committed valid reserve values, so stale input errors
    // must not silently prevent the user from saving a visible valid draft.
    if(invalidReserve.size){invalidReserve.clear();clearError();}
    readFields();
    const result=resultRows();
    const remaining=r=>'<small data-packing-remaining="'+escapeHtml(r.itemId)+'">'+escapeHtml(remainingLabel(r))+'</small>';
    const metric=(attr,r,value)=>'<span '+attr+'="'+escapeHtml(r.itemId)+'">'+escapeHtml(value)+'</span>';
    const input=(r,kind,value,unit,integer=false)=>field({name:kind+'_'+r.itemId,type:'number',min:'0',step:integer?'1':'0.001',inputmode:integer?'numeric':'decimal',value:value||'',placeholder:unit,data:'data-packing-'+kind+'="'+escapeHtml(r.itemId)+'" aria-label="'+escapeHtml((kind==='packed'?'Собрано':'Резерв')+', '+unit+': '+r.name)+'"'}).replace('<span></span>','');
    const reserveFields=r=>'<div class="form-grid'+(r.reserveBreakdown?' form-grid--two':'')+'" data-packing-reserve-fields>'+
      (r.reserveBreakdown?'<div class="stock-inline-cell"><small>'+escapeHtml(r.reserveBreakdown.packageUnit)+'</small>'+input(r,'reserve-count',r.reserveBreakdown.count,r.reserveBreakdown.packageUnit,true)+'</div>':'')+
      '<div class="stock-inline-cell"><small>'+escapeHtml(r.unit)+'</small>'+input(r,'reserve-loose',r.reserveBreakdown?r.reserveBreakdown.loose:r.extra,r.unit,['шт.','уп.'].includes(r.unit))+'</div></div>';
    const packedField=r=>'<div class="stock-inline-cell">'+(!desktop?'<small>Собрано</small>':'')+input(r,'packed',r.gathered,r.unit)+'</div>';
    const remover=r=>r.forecast===0?removeButton('data-packing-remove-reserve',escapeHtml(r.itemId),'Убрать '+r.name):'';
    const columns=[
      {key:'name',label:'Наименование',render:r=>'<strong>'+escapeHtml(r.name)+'</strong>'+remover(r)+'<br><span class="ui-list__secondary">'+escapeHtml(forecastLabel(r))+'</span>'},
      {key:'reserve',label:'Резерв',width:144,render:reserveFields},
      {key:'collect',label:'Собрать',width:112,render:r=>'<strong>'+metric('data-packing-collect',r,(r.have>0?'Всего: '+amount(r.need,r)+' · ':'')+collectLabel(r))+'</strong>'},
      {key:'gathered',label:'Собрано',width:100,render:r=>packedField(r)+remaining(r)},
    ];
    const mobileColumns=[
      {key:'name',render:r=>'<strong>'+escapeHtml(r.name)+'</strong>'+remover(r)+'<br><span class="ui-list__secondary">'+escapeHtml(forecastLabel(r))+'</span><br><strong>'+metric('data-packing-collect',r,requirementLabel(r))+'</strong><br>'+remaining(r)},
      {key:'reserve',width:120,render:r=>'<small>Резерв</small>'+reserveFields(r)+packedField(r)},
    ];
    totals.innerHTML=result.warnings.map(w=>'<p class="form-error">'+escapeHtml(w)+'</p>').join('')+
      (result.rows.length?inventoryTable(result.rows,desktop?columns:mobileColumns,'Комплектация',{columnLayout:true,headerless:!desktop}):'');
    totals.querySelectorAll('tbody tr').forEach(tr=>{tr.dataset.packingTotalRow='';});
  }
  function updateRow(id){
    const row=resultRows().rows.find(r=>r.itemId===id);
    if(!row)return;
    const find=attr=>[...totals.querySelectorAll('['+attr+']')].find(node=>node.getAttribute(attr)===id);
    const collect=find('data-packing-collect'),remaining=find('data-packing-remaining');
    if(collect)collect.textContent=desktop?(row.have>0?'Всего: '+amount(row.need,row)+' · ':'')+collectLabel(row):requirementLabel(row);
    if(remaining)remaining.textContent=remainingLabel(row);
  }
  function selectReserve(id){
    if(!stock.some(i=>text(i.itemId)===id))return;
    selectedReserve.add(id);renderTotals();
    const input=[...totals.querySelectorAll('[data-packing-reserve-count],[data-packing-reserve-loose]')].find(node=>node.dataset.packingReserveCount===id||node.dataset.packingReserveLoose===id);
    input?.focus({preventScroll:true});input?.scrollIntoView({block:'nearest'});
  }
  const savedTemplates=rows=>{
    const byProcedure=new Map();
    for(const row of rows){
      if(!row.procedureId)continue;
      if(!byProcedure.has(row.procedureId))byProcedure.set(row.procedureId,[]);
      byProcedure.get(row.procedureId).push(...rowItems(row.recipeItems));
    }
    return [...byProcedure].map(([procedureId,items])=>({procedureId,groups:recipeGroups(items)}));
  };
  const openClientExpenses=key=>{
    readFields();clearError();
    const group=groupedClients().find(g=>g.key===key);
    if(!group)return;
    const available=new Map(scopedProcedures().map(p=>[text(p.id),{id:text(p.id),name:text(p.name||p.title),rows:[]}]));
    for(const row of group.rows)if(row.procedureId&&!available.has(row.procedureId))available.set(row.procedureId,{id:row.procedureId,name:row.procedureName||row.procedureId,rows:[]});
    if(!available.size){fail('В этом пространстве нет услуг');return}
    const person=people.find(p=>identities(group.personKey).includes(p.key));
    const local={person:{key:group.personKey,id:person?.id||'',name:group.personName},consumableTemplates:savedTemplates(group.rows)};
    const history=records.filter(r=>isPastRecipeRecord(r,today()));
    openRecordConsumptionEditor(local,[...available.values()],{planDraft:{historyRecords:history,personKeys:identities(group.personKey),onApply:(templates,source)=>{
      const replacement=[];
      for(const template of templates){
        const id=text(template.procedureId),previous=group.rows.find(row=>row.procedureId===id);
        const recipeItems=normalizeRecipe(flattenRecipeGroups(template.groups),stock,{allowUnresolved:true});
        if(!recipeItems.length)continue;
        if(recipeItems.some(item=>text(item.groupName).length>160||item.groupIndex>499))throw Error('Сократите название группы или количество групп.');
        const chosen=source?.recipeRecordId&&history.find(r=>text(r.id)===source.recipeRecordId)?.consumableTemplates?.some(t=>text(t.procedureId)===id);
        replacement.push({key:previous?.key||crypto.randomUUID(),personKey:group.personKey,personName:group.personName,recordId:group.recordId,procedureId:id,procedureName:available.get(id)?.name||previous?.procedureName||id,recipeRecordId:chosen?source.recipeRecordId:previous?.recipeRecordId||null,recipeItems});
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
    if(name==='packingReserveProduct'&&event.target.value){const id=event.target.value;event.target.value='';selectReserve(id);}
    if(['packingWorkplace','packingStorage'].includes(name)){renderTotals();syncAddClient();}
  });
  host.addEventListener('input',event=>{
    const reserveId=event.target.dataset.packingReserveCount??event.target.dataset.packingReserveLoose;
    if(reserveId!==undefined){
      const item=stock.find(i=>text(i.itemId)===reserveId),row=event.target.closest('tr');
      try{
        if(event.target.validity?.badInput)throw Error('Проверьте количество резерва');
        const value=packingReserve(item,row.querySelector('[data-packing-reserve-count]')?.value,row.querySelector('[data-packing-reserve-loose]')?.value);
        draft.extras=draft.extras.filter(r=>r.itemId!==reserveId);
        if(value>0)draft.extras.push({itemId:reserveId,quantity:value,unit:canonicalInventoryUnit(item.unit)||item.unit});
        selectedReserve.add(reserveId);invalidReserve.delete(reserveId);if(!invalidReserve.size)clearError();updateRow(reserveId);
      }catch(err){invalidReserve.add(reserveId);fail(err)}
      return;
    }
    const id=event.target.dataset.packingPacked;
    if(id!==undefined){
      const item=stock.find(i=>text(i.itemId)===id),value=Number(event.target.value);
      if(!item||!Number.isFinite(value)||value<0){fail('Укажите неотрицательное количество');return}
      draft.packed=draft.packed.filter(row=>row.itemId!==id);
      if(value>0)draft.packed.push({itemId:id,quantity:value,unit:canonicalInventoryUnit(item.unit)||item.unit});
      updateRow(id);
    }
  });
  const addPeople=()=>{
    readFields();clearError();
    if(!draft.workplaceId){fail('Выберите рабочее пространство');return}
    const occupied=new Set(draft.clients.flatMap(row=>identities(row.personKey))),seen=new Set();
    const candidates=people.filter(p=>{const keys=identities(p.key);if(keys.some(key=>occupied.has(key)||seen.has(key)))return false;keys.forEach(key=>seen.add(key));return true;});
    const chosen=new Set(),available=scopedProcedures(),historical=records.filter(r=>isPastRecipeRecord(r,today())),services=new Set(available.map(p=>text(p.id)));
    const withHistory=new Set(historical.filter(r=>rowItems(r.consumableTemplates).some(t=>services.has(text(t.procedureId))&&flattenRecipeGroups(t.groups).length)).flatMap(r=>[text(r.person?.key),text(r.person?.id)]).filter(Boolean));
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
      for(const person of candidates.filter(p=>chosen.has(p.key)))draft.clients=addExpectedClients(draft.clients,latestExpectedClient(person,historical,available,identities(person.key),today(),stock),identities);
      picker.v2Close?.();renderDetails();
    });
    draw();
  };
  host.addEventListener('click',event=>{
    const target=event.target.closest('button');
    if(!target)return;
    if(target.hasAttribute('data-packing-add-client'))addPeople();
    else if(target.hasAttribute('data-packing-client-expenses'))openClientExpenses(target.dataset.packingClientExpenses);
    else if(target.hasAttribute('data-packing-remove-client')){
      const group=groupedClients().find(g=>g.key===target.dataset.packingRemoveClient);
      if(group){draft.clients=draft.clients.filter(row=>!group.rows.includes(row));renderDetails();}
    }else if(target.hasAttribute('data-packing-remove-reserve')){const id=target.dataset.packingRemoveReserve;draft.extras=draft.extras.filter(r=>r.itemId!==id);draft.packed=draft.packed.filter(r=>r.itemId!==id);selectedReserve.delete(id);invalidReserve.delete(id);renderTotals();}
  });
  save.addEventListener('click',async()=>{
    readFields();clearError();
    if(!validSession()){fail('Сеанс изменился. Откройте раздел заново.');return}
    if(invalidReserve.size){fail('Проверьте количество резерва');return;}
    if(!draft.name){fail('Укажите название');return}
    if(draft.from&&draft.to&&draft.from>draft.to){fail('Проверьте период');return}
    save.disabled=true;
    try{
      const payload=planPayload(draft);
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
  let disposed=false,ready=false,plans=[],filters={workplace:'',storage:''},sort='date-desc';
  root.innerHTML=page([workspaceHeaderContext({title:'Комплектация'}),'<div class="ui-table-totals" data-table-totals-align="start"><output data-packing-count></output></div><div data-packing-list'+(desktop?' data-inventory-desktop-table':' data-stock-mobile-table-scroll data-v2-layer-gesture-ignore')+'></div>']);
  const host=root.querySelector('[data-packing-list]'),count=root.querySelector('[data-packing-count]');
  const search=field({name:'packingSearch',type:'search',placeholder:'Поиск',autocomplete:'off',data:'data-packing-search'});
  const header=desktop?inventoryDesktopHeader(root,'Комплектация',search,[{kind:'filter',data:'data-packing-filter',aria:'Фильтр'},{kind:'sort',data:'data-packing-sort',aria:'Сортировка'},{label:'+',className:'v2-desktop-tool-primary',data:'data-packing-new',aria:'Создать комплектацию'}]):setV2ZHeaderRows(root,['<div class="ui-header-action-stack"><div class="ui-header-actions">'+compactButton({kind:'add',data:'data-packing-new',aria:'Создать комплектацию'})+'</div><div class="ui-header-query"><div class="ui-search-field">'+search+'</div>'+compactButton({kind:'filter',data:'data-packing-filter',aria:'Фильтр'})+compactButton({kind:'sort',data:'data-packing-sort',aria:'Сортировка'})+'</div></div>'])[0];
  const render=()=>{
    if(disposed||!host.isConnected)return;
    const keywords=text(header?.querySelector('[data-packing-search]')?.value).toLocaleLowerCase('ru').split(/\s+/).filter(Boolean);
    const rows=plans.filter(p=>(!filters.workplace||p.workplaceId===filters.workplace)&&(!filters.storage||p.storageLocationId===filters.storage)&&keywords.every(k=>[p.name,...rowItems(p.clients).map(c=>c.personName)].join(' ').toLocaleLowerCase('ru').includes(k))).sort((a,b)=>sort==='name'?a.name.localeCompare(b.name,'ru'):text(b.updatedAt).localeCompare(text(a.updatedAt)));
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
  header?.querySelector('[data-packing-filter]')?.addEventListener('click',e=>inventoryDesktopFilter(e.currentTarget,filters,state=>pick('workplace','Рабочее пространство',getWorkplaces().map(p=>option(p.key,p.name)),state.workplace)+pick('storage','Место назначения',inventoryLocations().map(p=>option(p.locationId,storageName(p))),state.storage),value=>{filters=value;render()}));
  void refresh();
  return()=>{disposed=true};
}
