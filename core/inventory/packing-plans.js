import { inventoryDesktop, inventoryDesktopHeader, inventoryDesktopFilter, inventoryDesktopSort, inventoryTable, inventoryRowButton, bindInventoryTableRows } from './desktop.js';
import { actionBlock, button, compactButton, emptyState, escapeHtml, field, modal, mountModal, page, select, setV2ZHeaderRows, workspaceHeaderContext } from '../../ui/ui.js';
import { moveDesktopQTool } from '../../ui/v2/z-layout.js';
import { apiRequest, apiResponseJson, getAuthToken } from '../auth.js';
import { getInventoryItems } from './data.js';
import { getInventorySessionEpoch, loadInventory } from './service.js';
import { inventoryLocations, storageName } from './stock-targets.js';
import { canonicalInventoryUnit } from './stock-movement-quantity.js';
import { getPeople, getIdentityMemberKeys, getIdentityPeople } from '../people/data.js';
import { getWorkplaces } from '../profile/workplaces/data.js';
import { getRecords, getRecordsInRange } from '../record/read.js';
import { getProcedures } from '../service/procedures/data.js';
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
  const draft=clone(current||{id:crypto.randomUUID(),name:'',workplaceId:'',storageLocationId:'',from:today(),to:today(),clients:[],extras:[],packed:[]});
  const body=['<div class="form-grid" data-packing-editor>',
    field({name:'packingName',label:'Название',value:draft.name,required:true,maxlength:'160'}),
    pick('packingWorkplace','Рабочее пространство',places.map(p=>option(p.key,[p.name,p.city].filter(Boolean).join(' · '))),draft.workplaceId),
    pick('packingStorage','Остаток в месте назначения',locations.map(p=>option(p.locationId,storageName(p))),draft.storageLocationId),
    field({name:'packingFrom',label:'С',type:'date',value:draft.from}),
    field({name:'packingTo',label:'По',type:'date',value:draft.to}),
    '<h3>Клиенты и услуги</h3>',
    '<div data-packing-upcoming></div>',
    button('Добавить записи',{variant:'secondary',data:'data-packing-add-records'}),
    pick('packingPerson','Предполагаемый клиент',people.map(p=>option(p.key,labelPerson(p)+' · '+text(p.id))), ''),
    pick('packingProcedure','Услуга',procedures.map(p=>option(p.id,p.name||p.title)), ''),
    button('Добавить клиента',{variant:'secondary',data:'data-packing-add-person'}),
    '<div data-packing-clients></div><h3>Дополнительно</h3>',
    '<div data-packing-extras></div>',
    button('+',{variant:'secondary',data:'data-packing-add-extra',aria:'Добавить расходник'}),
    '<h3>Список сбора</h3><div data-packing-totals></div><p class="form-error" role="alert" data-packing-error></p>',
    '</div>',actionBlock(button('Применить',{data:'data-packing-save'})),
    current?button('Удалить',{variant:'danger',data:'data-packing-delete'}):'',
  ].join('');
  const layer=mountModal(document.body,modal(body,{title:'Комплектация',variant:'q',surface:'app'}));
  if(!layer)return;
  const host=layer.querySelector('[data-packing-editor]'),clients=host.querySelector('[data-packing-clients]'),extras=host.querySelector('[data-packing-extras]'),totals=host.querySelector('[data-packing-totals]'),error=host.querySelector('[data-packing-error]');
  const save=layer.querySelector('[data-packing-save]');
  moveDesktopQTool(save,{compactHeader:true});
  const fail=err=>{error.textContent=err?.message||String(err)};
  const readFields=()=>{
    draft.name=formValue(host,'packingName');draft.workplaceId=formValue(host,'packingWorkplace');draft.storageLocationId=formValue(host,'packingStorage');
    draft.from=formValue(host,'packingFrom');draft.to=formValue(host,'packingTo');
  };
  const eligible=()=>upcomingRows(getRecordsInRange({from:draft.from,to:draft.to,workplaceId:draft.workplaceId}));
  const renderUpcoming=()=>{
    readFields();
    const rows=draft.from&&draft.to&&draft.from<=draft.to?eligible():[];
    const remaining=rows.filter(r=>!draft.clients.some(c=>c.recordId===r.recordId&&c.procedureId===r.procedureId));
    host.querySelector('[data-packing-upcoming]').textContent='Записей к добавлению: '+new Set(remaining.map(r=>r.recordId)).size;
  };
  const choices=row=>recipeChoices(records,identities(row.personKey),row.procedureId).sort((a,b)=>Number(b.id===row.recordId)-Number(a.id===row.recordId));
  const applyRecipe=(row,id)=>{
    const choice=choices(row).find(r=>r.id===id);
    if(!choice)throw Error('Рецепт недоступен');
    row.recipeItems=normalizeRecipe(choice.items,stock,{allowUnresolved:true});row.recipeRecordId=id;
  };
  const chooseInitial=row=>{const choicesList=choices(row);if(choicesList.length){try{applyRecipe(row,choicesList[0].id)}catch{}}return row};
  const itemName=entry=>stock.find(i=>text(i.itemId)===text(entry.itemId))?.name||entry.itemName||entry.itemId||'Отсутствующая позиция';
  const displayItems=(rows,scope)=>rows.map((entry,index)=>'<div class="data-edit-row"><span class="data-edit-row__name">'+escapeHtml(itemName(entry))+'</span><span>'+escapeHtml(entry.quantity==null?'Не рассчитано':qty(entry.quantity)+' '+entry.unit)+'</span>'+compactButton({kind:'edit',data:'data-packing-edit-item="'+scope+':'+index+'"',aria:'Уточнить расходник'})+removeButton('data-packing-remove-item',scope+':'+index)+'</div>').join('');
  function renderDetails(){
    clients.innerHTML=draft.clients.map((row,index)=>{
      const list=choices(row),selected=row.recipeRecordId||'';
      return '<div class="compact-form"><div class="data-edit-row"><strong>'+escapeHtml(row.personName+' · '+row.procedureName)+'</strong>'+removeButton('data-packing-remove-client',index)+'</div>'+
        '<p class="ui-list__secondary">'+(row.recordId?'Запись':'Предполагаемый клиент')+'</p>'+
        pick('packingRecipe'+index,'Рецепт',list.map(r=>option(r.id,dateLabel(r.date)+' '+text(r.from))),selected)+
        (row.recipeItems.length?displayItems(row.recipeItems,index):'<p class="form-error">Рецепт не рассчитан</p>')+
        button('Добавить расходник',{variant:'secondary',data:'data-packing-add-item="'+index+'"'})+'</div>';
    }).join('');
    extras.innerHTML=displayItems(draft.extras,'extra');
    renderTotals();renderUpcoming();
  }
  function renderTotals(){
    readFields();
    const result=packingTotals(draft,stock);
    const amount=(n,row)=>n===null?'—':qty(n)+' '+row.unit;
    const columns=[
      {key:'name',label:'Наименование',render:r=>escapeHtml(r.name)},
      {key:'need',label:'Расход',render:r=>escapeHtml(amount(r.need,r))},
      {key:'have',label:'На месте',render:r=>escapeHtml(amount(r.have,r))},
      {key:'collect',label:'Собрать',render:r=>'<strong>'+escapeHtml(amount(r.collect,r))+'</strong>'+(r.packages!==null?'<br><small>'+escapeHtml('≈ '+r.packages+' '+r.packageUnit)+'</small>':'')},
      {key:'gathered',label:'Собрано',render:r=>field({name:'packed_'+r.itemId,label:'Собрано',type:'number',min:'0',step:'0.001',inputmode:'decimal',value:r.gathered||'',data:'data-packing-packed="'+escapeHtml(r.itemId)+'"'})+'<small data-packing-remaining="'+escapeHtml(r.itemId)+'">'+escapeHtml('Осталось: '+amount(r.remaining,r))+'</small>'},
    ];
    const mobileColumns=[
      {key:'name',render:r=>'<strong>'+escapeHtml(r.name)+'</strong><br><span>'+escapeHtml('Расход: '+amount(r.need,r)+' · На месте: '+amount(r.have,r))+'</span><br><strong>'+escapeHtml('Собрать: '+amount(r.collect,r))+'</strong>'+(r.packages!==null?'<br><small>'+escapeHtml('≈ '+r.packages+' '+r.packageUnit)+'</small>':'')},
      {key:'gathered',width:100,render:r=>columns[4].render(r)},
    ];
    totals.innerHTML=result.warnings.map(w=>'<p class="form-error">'+escapeHtml(w)+'</p>').join('')+
      (result.rows.length?inventoryTable(result.rows,desktop?columns:mobileColumns,'Список сбора',{columnLayout:true,headerless:!desktop}):emptyState('Материалов пока нет','Добавьте рецепты и расходники.'))+
      '<p class="ui-list__secondary">План не списывает и не перемещает материалы на складе.</p>';
  }
  const addItem=(scope,index=null)=>{
    const row=scope==='extra'?null:draft.clients[Number(scope)];if(scope!=='extra'&&!row)return;
    const entries=row?row.recipeItems:draft.extras, prior=index==null?null:entries[index];
    const form='<div class="form-grid">'+pick('packingItem','Расходник',stock.map(i=>option(i.itemId,[i.name,i.code,i.sku].filter(Boolean).join(' · '))),prior?.itemId||'')+
      field({name:'packingQuantity',label:'Количество',type:'number',step:'0.001',min:'0.001',inputmode:'decimal',required:true,value:prior?.quantity??''})+
      '<div data-packing-unit></div><p role="alert" class="form-error" data-packing-item-error></p></div>'+actionBlock(button('Добавить',{data:'data-packing-confirm-item'}));
    const itemLayer=mountModal(document.body,modal(form,{title:'Расходник',variant:'q',surface:'app'}));
    if(!itemLayer)return;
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
      }catch(err){itemLayer.querySelector('[data-packing-item-error]').textContent=err.message}
    });
  };
  host.addEventListener('change',event=>{
    const name=event.target.name||'';
    if(['packingWorkplace','packingStorage','packingFrom','packingTo'].includes(name)){renderUpcoming();renderTotals();}
    if(name.startsWith('packingRecipe')){
      const row=draft.clients[Number(name.slice('packingRecipe'.length))];
      if(!row||!event.target.value)return;
      try{applyRecipe(row,event.target.value);error.textContent='';}catch(err){fail(err)}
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
  host.addEventListener('click',event=>{
    const target=event.target.closest('button');
    if(!target)return;
    if(target.hasAttribute('data-packing-add-records')){
      readFields();
      if(!draft.from||!draft.to||draft.from>draft.to){fail('Укажите корректный период');return}
      for(const row of eligible())draft.clients=addPlannedClient(draft.clients,chooseInitial(row),identities);
      renderDetails();
    }else if(target.hasAttribute('data-packing-add-person')){
      const person=people.find(p=>p.key===formValue(host,'packingPerson')),procedure=procedures.find(p=>text(p.id)===formValue(host,'packingProcedure'));
      if(!person||!procedure){fail('Выберите клиента и услугу');return}
      const row=chooseInitial({key:crypto.randomUUID(),personKey:person.key,personName:labelPerson(person),procedureId:text(procedure.id),procedureName:procedure.name||procedure.title||text(procedure.id),recordId:null,recipeRecordId:null,recipeItems:[]});
      draft.clients=addPlannedClient(draft.clients,row,identities);renderDetails();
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
    readFields();error.textContent='';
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
    host.innerHTML=rows.length?inventoryTable(rows,cols,'Комплектация',{columnLayout:true,headerless:!desktop}):emptyState('Планы не найдены','Создайте комплектацию кнопкой «+».');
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
