import { inventoryDesktop, inventoryDesktopHeader, inventoryDesktopFilter, inventoryDesktopSort, inventoryTable, inventoryRowButton, bindInventoryTableRows } from './desktop.js';
import { button, compactButton, emptyState, escapeHtml, field, modal, mountModal, page, select, setV2ZHeaderRows, workspaceHeaderContext } from '../../ui/ui.js';
import { openActionDropdown } from '../../ui/selectors/action-dropdown.js';
import { bindDesktopQStickyCatalog, moveDesktopQTool } from '../../ui/v2/z-layout.js';
import { apiRequest, apiResponseJson, getAuthToken } from '../auth.js';
import { getInventoryItems } from './data.js';
import { getInventorySessionEpoch, loadInventory } from './service.js';
import { inventoryLocations, storageName } from './stock-targets.js';
import { canonicalInventoryUnit } from './stock-movement-quantity.js';
import { getPeople, getIdentityMemberKeys, getIdentityPeople } from '../people/data.js';
import { getWorkplaces } from '../profile/workplaces/data.js';
import { getRecords, getRecordsInRange } from '../record/read.js';
import { getProcedures } from '../service/procedures/data.js';
import { proceduresForWorkplace } from '../service/procedures/selection.js';
import { loadRecordCreationOperationalState } from '../runtime/operational-state.js';
import { loadBusinessState } from '../runtime/business-state.js';
import { recipeChoices, normalizeRecipe, upcomingRows, addPlannedClient, packingTotals } from './packing-plan-model.js';

const PATH='/inventory/packing-plans';
const text=v=>String(v??'').trim();
const clone=v=>JSON.parse(JSON.stringify(v));
const qty=v=>Number(v).toLocaleString('ru-RU',{maximumFractionDigits:3});
const dateLabel=v=>text(v).slice(0,10).split('-').reverse().join('.');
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
  const heading=(label,action='')=>'<div class="ui-table-totals" data-table-totals-align="'+(action?'edges':'start')+'"><output>'+label+'</output>'+action+'</div>';
  const body=['<div class="compact-form inventory-stocktake-form" data-packing-editor>',
    '<div class="inventory-order-catalog-controls">',
    field({name:'packingName',label:'Название',value:draft.name,required:true,maxlength:'160'}),
    '<div class="form-grid form-grid--two">',
    pick('packingWorkplace','Пространство',places.map(p=>option(p.key,[p.name,p.city].filter(Boolean).join(' · '))),draft.workplaceId),
    pick('packingStorage','Склад назначения',locations.map(p=>option(p.locationId,storageName(p))),draft.storageLocationId),
    '</div></div>',
    '<div>'+heading('Клиенты и услуги <span data-packing-client-count></span>',compactButton({kind:'add',data:'data-packing-add-client aria-haspopup="menu" aria-expanded="false"',aria:'Добавить клиента или запись'}))+
    '<div data-packing-clients data-v2-layer-gesture-ignore></div></div>',
    '<div>'+heading('Дополнительно',compactButton({kind:'add',data:'data-packing-add-extra',aria:'Добавить расходник'}))+'<div data-packing-extras data-v2-layer-gesture-ignore></div></div>',
    '<div>'+heading('Список сбора',desktop?'':'<output data-packing-gathered-label hidden>Собрано</output>')+'<div data-packing-totals data-v2-layer-gesture-ignore></div></div><p class="form-error" role="alert" data-packing-error hidden></p>',
    '</div>',button('Применить',{data:'data-packing-save'}),
    current?'<div class="people-overview-footer ui-header-actions">'+button('Удалить',{variant:'danger',data:'data-packing-delete'})+'</div>':'',
  ].join('');
  const layer=mountModal(document.body,modal(body,{title:'Комплектация',variant:'q',surface:'app',className:'inventory-stocktake-q'}));
  if(!layer)return;
  const host=layer.querySelector('[data-packing-editor]'),clients=host.querySelector('[data-packing-clients]'),extras=host.querySelector('[data-packing-extras]'),totals=host.querySelector('[data-packing-totals]'),error=host.querySelector('[data-packing-error]');
  const save=layer.querySelector('[data-packing-save]');
  bindDesktopQStickyCatalog(host,host.querySelector('.ui-table-totals'),{wide:true});
  moveDesktopQTool(save,{compactHeader:true});
  const fail=err=>{error.textContent=err?.message||String(err);error.hidden=!error.textContent};
  const clearError=()=>{error.textContent='';error.hidden=true};
  const readFields=()=>{
    draft.name=formValue(host,'packingName');draft.workplaceId=formValue(host,'packingWorkplace');draft.storageLocationId=formValue(host,'packingStorage');
  };
  const scopedProcedures=()=>proceduresForWorkplace(procedures,draft.workplaceId);
  const eligible=(from=draft.from,to=draft.to)=>upcomingRows(getRecordsInRange({from,to,workplaceId:draft.workplaceId}));
  const syncAddClient=()=>{host.querySelector('[data-packing-add-client]').disabled=!draft.workplaceId;};
  const choices=row=>recipeChoices(records,identities(row.personKey),row.procedureId).sort((a,b)=>Number(b.id===row.recordId)-Number(a.id===row.recordId));
  const applyRecipe=(row,id)=>{
    const choice=choices(row).find(r=>r.id===id);
    if(!choice)throw Error('Рецепт недоступен');
    row.recipeItems=normalizeRecipe(choice.items,stock,{allowUnresolved:true});row.recipeRecordId=id;
  };
  const chooseInitial=row=>{const choicesList=choices(row);if(choicesList.length){try{applyRecipe(row,choicesList[0].id)}catch{}}return row};
  const itemName=entry=>stock.find(i=>text(i.itemId)===text(entry.itemId))?.name||entry.itemName||entry.itemId||'Отсутствующая позиция';
  const itemRows=(items,scope)=>items.map((entry,index)=>({kind:'material',entry,scope,index}));
  const displayItems=rows=>{
    if(!rows.length)return '';
    return inventoryTable(rows,[
      {key:'name',label:'Наименование',render:row=>row.kind==='client'
        ?'<strong>'+escapeHtml(row.client.personName)+'</strong><br><span class="ui-list__secondary">'+escapeHtml(row.client.procedureName)+' · <span>'+(row.client.recordId?'Запись':'План')+'</span></span>'
        :escapeHtml(itemName(row.entry))},
      {key:'quantity',label:'Кол-во',width:68,render:row=>row.kind==='client'
        ?''
        :escapeHtml(row.entry.quantity==null?'—':qty(row.entry.quantity)+' '+row.entry.unit)},
      {key:'actions',label:'',width:120,render:row=>'<div class="ui-header-actions people-overview-tools ui-header-actions--end">'+(row.kind==='client'
        ?select({name:'packingRecipe'+row.index,value:row.client.recipeRecordId||'',options:choices(row.client).map(r=>option(r.id,dateLabel(r.date)+' '+text(r.from))),searchable:true,triggerKind:'history',aria:'Выбрать рецепт'})+
          compactButton({kind:'add',data:'data-packing-add-item="'+row.index+'"',aria:'Добавить расходник'})+
          removeButton('data-packing-remove-client',row.index)
        :compactButton({kind:'edit',data:'data-packing-edit-item="'+row.scope+':'+row.index+'"',aria:'Уточнить расходник'})+
          removeButton('data-packing-remove-item',row.scope+':'+row.index))+'</div>'},
    ],'Расходники',{columnLayout:true,headerless:!desktop});
  };
  function renderDetails(){
    host.querySelector('[data-packing-client-count]').textContent=draft.clients.length?' · '+draft.clients.length:'';
    const rows=draft.clients.flatMap((client,index)=>[{kind:'client',client,index},...itemRows(client.recipeItems,index)]);
    clients.innerHTML=displayItems(rows);
    clients.querySelectorAll('tbody tr').forEach((tr,i)=>{if(rows[i]?.kind==='client'){tr.dataset.packingClientRow='';tr.cells[0].colSpan=2;tr.cells[1].remove();}});
    extras.innerHTML=displayItems(itemRows(draft.extras,'extra'));
    renderTotals();syncAddClient();
  }
  function renderTotals(){
    readFields();
    const result=packingTotals(draft,stock);
    const amount=(n,row)=>n===null?'—':qty(n)+' '+row.unit;
    const remaining=r=>'<small data-packing-remaining="'+escapeHtml(r.itemId)+'">'+escapeHtml('Осталось: '+amount(r.remaining,r))+'</small>';
    if(!desktop)host.querySelector('[data-packing-gathered-label]').hidden=!result.rows.length;
    const columns=[
      {key:'name',label:'Наименование',render:r=>escapeHtml(r.name)},
      {key:'need',label:'Расход',render:r=>escapeHtml(amount(r.need,r))},
      {key:'have',label:'На месте',render:r=>escapeHtml(amount(r.have,r))},
      {key:'collect',label:'Собрать',render:r=>'<strong>'+escapeHtml(amount(r.collect,r))+'</strong>'+(r.packages!==null?'<br><small>'+escapeHtml('≈ '+r.packages+' '+r.packageUnit)+'</small>':'')},
      {key:'gathered',label:'Собрано',render:r=>'<div class="inventory-order-mobile-quantity">'+field({name:'packed_'+r.itemId,type:'number',min:'0',step:'0.001',inputmode:'decimal',value:r.gathered||'',data:'data-packing-packed="'+escapeHtml(r.itemId)+'" aria-label="Собрано"'}).replace('<span></span>','')+'</div>'+(desktop?remaining(r):'')},
    ];
    const mobileColumns=[
      {key:'name',render:r=>'<strong>'+escapeHtml(r.name)+'</strong><br><span class="ui-list__secondary">'+escapeHtml('На месте: '+amount(r.have,r)+' · Расход: '+amount(r.need,r))+'</span><br><strong>'+escapeHtml('Собрать: '+amount(r.collect,r))+'</strong>'+(r.packages!==null?' <span class="ui-list__secondary">'+escapeHtml('≈ '+r.packages+' '+r.packageUnit)+'</span>':'')+'<br>'+remaining(r)},
      {key:'gathered',width:100,render:r=>columns[4].render(r)},
    ];
    totals.innerHTML=result.warnings.map(w=>'<p class="form-error">'+escapeHtml(w)+'</p>').join('')+
      (result.rows.length?inventoryTable(result.rows,desktop?columns:mobileColumns,'Список сбора',{columnLayout:true,headerless:!desktop}):'');
  }
  const addItem=(scope,index=null)=>{
    const row=scope==='extra'?null:draft.clients[Number(scope)];if(scope!=='extra'&&!row)return;
    const entries=row?row.recipeItems:draft.extras, prior=index==null?null:entries[index];
    const form='<div class="inventory-order-catalog-controls">'+pick('packingItem','Расходник',stock.map(i=>option(i.itemId,[i.name,i.code,i.sku].filter(Boolean).join(' · '))),prior?.itemId||'')+
      '<div class="form-grid form-grid--two">'+field({name:'packingQuantity',label:'Количество',type:'number',step:'0.001',min:'0.001',inputmode:'decimal',required:true,value:prior?.quantity??''})+
      '<div data-packing-unit></div></div><p role="alert" class="form-error" data-packing-item-error hidden></p></div>'+button('Добавить',{data:'data-packing-confirm-item'});
    const itemLayer=mountModal(document.body,modal(form,{title:'Расходник',variant:'q',surface:'app',className:'inventory-stocktake-q'}));
    if(!itemLayer)return;
    moveDesktopQTool(itemLayer.querySelector('[data-packing-confirm-item]'),{compactHeader:true});
    const refreshUnit=()=>{
      const i=stock.find(i=>text(i.itemId)===formValue(itemLayer,'packingItem'));
      const units=i?[...new Set([i.unit,i.consumeUnit,i.receiptUnit].map(canonicalInventoryUnit).filter(Boolean))]:[];
      itemLayer.querySelector('[data-packing-unit]').innerHTML=pick('packingUnit','Единица',units.map(u=>option(u,u)),units.includes(prior?.unit)?prior.unit:units[0]||'',false);
    };
    itemLayer.addEventListener('change',e=>{if(e.target.name==='packingItem')refreshUnit()});refreshUnit();
    itemLayer.querySelector('[data-packing-confirm-item]').addEventListener('click',()=>{
      try{const item=normalizeRecipe([{itemId:formValue(itemLayer,'packingItem'),quantity:formValue(itemLayer,'packingQuantity'),unit:formValue(itemLayer,'packingUnit')}],stock)[0];
        if(index==null)entries.push(item);else entries[index]=item;
        itemLayer.v2Close?.();renderDetails();
      }catch(err){const warning=itemLayer.querySelector('[data-packing-item-error]');warning.textContent=err.message;warning.hidden=false}
    });
  };
  host.addEventListener('change',event=>{
    const name=event.target.name||'';
    if(['packingWorkplace','packingStorage'].includes(name)){renderTotals();syncAddClient();}
    if(name.startsWith('packingRecipe')){
      const row=draft.clients[Number(name.slice('packingRecipe'.length))];
      if(!row||!event.target.value)return;
      try{applyRecipe(row,event.target.value);clearError();}catch(err){fail(err)}
      renderDetails();
    }
  });
  host.addEventListener('input',event=>{
    const id=event.target.dataset.packingPacked;
    if(id!==undefined){
      const item=stock.find(i=>text(i.itemId)===id),value=Number(event.target.value);
      if(!item||!Number.isFinite(value)||value<0){fail('Укажите неотрицательное количество');return}
      draft.packed=draft.packed.filter(row=>row.itemId!==id);
      if(value>0)draft.packed.push({itemId:id,quantity:value,unit:canonicalInventoryUnit(item.unit)||item.unit});
      const remaining=packingTotals(draft,stock).rows.find(row=>row.itemId===id);
      const output=[...totals.querySelectorAll('[data-packing-remaining]')].find(node=>node.dataset.packingRemaining===id);
      if(output&&remaining)output.textContent='Осталось: '+qty(remaining.remaining)+' '+remaining.unit;
    }
  });
  const addRecords=()=>{
    readFields();clearError();
    if(!draft.workplaceId){fail('Выберите рабочее пространство');return}
    const form='<div class="inventory-order-catalog-controls"><div class="form-grid form-grid--two">'+
      field({name:'packingFrom',label:'С',type:'date',value:draft.from||today()})+
      field({name:'packingTo',label:'По',type:'date',value:draft.to||draft.from||today()})+
      '</div><output data-packing-upcoming></output><p class="form-error" data-packing-record-error hidden></p></div>'+
      button('Добавить',{data:'data-packing-confirm-records'});
    const picker=mountModal(document.body,modal(form,{title:'Записи',variant:'q',surface:'app',className:'inventory-stocktake-q'}));
    if(!picker)return;
    const confirm=picker.querySelector('[data-packing-confirm-records]');
    moveDesktopQTool(confirm,{compactHeader:true});
    const range=()=>[formValue(picker,'packingFrom'),formValue(picker,'packingTo')];
    const updateCount=()=>{
      const [from,to]=range();
      const rows=from&&to&&from<=to?eligible(from,to):[];
      const count=new Set(rows.filter(r=>!draft.clients.some(c=>c.recordId===r.recordId&&c.procedureId===r.procedureId)).map(r=>r.recordId)).size;
      picker.querySelector('[data-packing-upcoming]').textContent='Записей к добавлению: '+count;
      confirm.disabled=!from||!to||from>to||!count;
    };
    picker.addEventListener('change',updateCount);updateCount();
    confirm.addEventListener('click',()=>{
      const [from,to]=range();
      if(!from||!to||from>to)return;
      draft.from=from;draft.to=to;
      for(const row of eligible())draft.clients=addPlannedClient(draft.clients,chooseInitial(row),identities);
      picker.v2Close?.();renderDetails();
    });
  };
  const addPerson=()=>{
    readFields();clearError();
    if(!draft.workplaceId){fail('Выберите рабочее пространство');return}
    const available=scopedProcedures();
    if(!available.length){fail('В этом пространстве нет услуг');return}
    const form='<div class="inventory-order-catalog-controls">'+
      pick('packingPerson','Клиент',people.map(p=>option(p.key,labelPerson(p)+' · '+text(p.id))), '')+
      pick('packingProcedure','Услуга',available.map(p=>option(p.id,p.name||p.title)), '')+
      '<p class="form-error" data-packing-person-error hidden></p></div>'+
      button('Добавить',{data:'data-packing-add-person'});
    const picker=mountModal(document.body,modal(form,{title:'Клиент и услуга',variant:'q',surface:'app',className:'inventory-stocktake-q'}));
    if(!picker)return;
    const confirm=picker.querySelector('[data-packing-add-person]');
    moveDesktopQTool(confirm,{compactHeader:true});
    confirm.addEventListener('click',()=>{
      const person=people.find(p=>p.key===formValue(picker,'packingPerson')),procedure=available.find(p=>text(p.id)===formValue(picker,'packingProcedure'));
      const warning=picker.querySelector('[data-packing-person-error]');
      if(!person||!procedure){warning.textContent='Выберите клиента и услугу';warning.hidden=false;return}
      const row=chooseInitial({key:crypto.randomUUID(),personKey:person.key,personName:labelPerson(person),procedureId:text(procedure.id),procedureName:procedure.name||procedure.title||text(procedure.id),recordId:null,recipeRecordId:null,recipeItems:[]});
      draft.clients=addPlannedClient(draft.clients,row,identities);
      picker.v2Close?.();renderDetails();
    });
  };
  host.addEventListener('click',event=>{
    const target=event.target.closest('button');
    if(!target)return;
    if(target.hasAttribute('data-packing-add-client')){
      openActionDropdown(target,{label:'Добавить',options:[
        {label:'Записи',attributes:{'data-packing-add-records':''},action:addRecords},
        {label:'Предполагаемый клиент',attributes:{'data-packing-expected-client':''},action:addPerson},
      ]});
    }else if(target.hasAttribute('data-packing-remove-client')){
      draft.clients.splice(Number(target.dataset.packingRemoveClient),1);renderDetails();
    }else if(target.hasAttribute('data-packing-edit-item')){
      const [scope,index]=target.dataset.packingEditItem.split(':');addItem(scope,Number(index));
    }else if(target.hasAttribute('data-packing-remove-item')){
      const [scope,index]=target.dataset.packingRemoveItem.split(':');
      const collection=scope==='extra'?draft.extras:draft.clients[Number(scope)]?.recipeItems;
      collection?.splice(Number(index),1);renderDetails();
    }else if(target.hasAttribute('data-packing-add-item'))addItem(target.dataset.packingAddItem);
    else if(target.hasAttribute('data-packing-add-extra'))addItem('extra');
  });
  save.addEventListener('click',async()=>{
    readFields();clearError();
    if(!validSession()){fail('Сеанс изменился. Откройте раздел заново.');return}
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
    const period=p=>[dateLabel(p.from),dateLabel(p.to)].filter(Boolean).join(' — ');
    const cols=desktop?[{key:'name',label:'Комплектация',render:p=>inventoryRowButton(p.name,'data-packing-open',p.id)},{key:'period',label:'Период',render:p=>escapeHtml(period(p))},{key:'clients',label:'Услуг',render:p=>String(rowItems(p.clients).length)}]:[{key:'name',render:p=>'<button class="stock-mobile-identity" type="button" data-packing-open="'+escapeHtml(p.id)+'"><strong>'+escapeHtml(p.name)+'</strong><span>'+escapeHtml(period(p))+'</span></button>'},{key:'clients',width:80,render:p=>String(rowItems(p.clients).length)}];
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
