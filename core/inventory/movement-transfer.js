// E «Движения» owns the only transfer editor. «Остатки» passes its
// selection to this editor; Core is the sole owner of quantities/movements.
import { actionBlock, button, compactButton, field, list, modal, mountModal, select, twoColumnLayout } from '../../ui/ui.js';
import { escapeHtml } from '../../ui/utils/escape-html.js';
import { getInventoryItem, getInventoryItems, getInventoryStorageLocations } from './data.js';
import { transferInventoryStock, unassignInventoryStorageItems } from './service.js';
import { inventoryDesktop, inventoryTable, inventoryDesktopSort, inventoryDesktopFilter, applyInventoryTableHierarchy } from './desktop.js';
import { compactCheck } from '../../ui/selection/check-list.js';
import { getAuthToken as getInventorySupplierAuthToken } from '../auth.js';
import { inventoryItemBelongsToStorage } from './stock-targets.js';
import { moveDesktopQTool, pinDesktopQDanger } from '../../ui/v2/z-layout.js';

import { mobileCatalogTable, mobileCatalogRow, groupMobileCatalogRows } from './catalog-ui.js';
import { inventoryCriterionGroups } from './classification.js';
import { stockRootCriterion, stockNestedCriteria } from './stock-catalog.js';
import { stockTableBalanceValues, stockTableCanonicalUnit } from './stock-table-values.js';
import { stocktakeBalanceLabel } from './stocktake-units.js';

const EPS = 0.000001;
const locations = () => getInventoryStorageLocations().filter(item => item && !item.archivedAt);
const options = () => locations().map(place => ({
  value: place.locationId, label: place.isPrimary ? 'Не распределено' : place.name,
}));
const quantityLabel = value => Number(value || 0).toLocaleString('ru-RU', {
  maximumFractionDigits: 3,
});
const stockAt = (item, locationId) => Number((item?.locationBalances || [])
  .find(row => row.locationId === locationId)?.balance || 0);

// Before choosing a source, filter against aggregate stock. Once chosen,
// only that warehouse's own stock may make a position visible.
function transferAvailabilityMatches(item, source, availability) {
  const balance=source?stockAt(item,source):Number(item?.balance||0);
  if(availability==='positive')return balance>EPS;
  if(availability==='zero')return Math.abs(balance)<=EPS;
  return true;
}

function transferUnits(item) {
  if (!item) return [];
  const stock = String(item.unit || '').trim();
  const receipt = String(item.receiptUnit || '').trim();
  const explicit = Array.isArray(item.conversionRules)
    && item.conversionRules.some(row => row.unit === receipt && Number(row.stockPerUnit) > 0);
  const net = item.grossWeight != null && item.tareWeight != null
    ? Number(item.grossWeight) - Number(item.tareWeight)
    : Number(item.netPackageWeight || 0);
  const knownPack = Number(item.packageQuantity) > 0 || net > 0 || explicit;
  return [...new Set([...(receipt && (receipt === stock || knownPack) ? [receipt] : []), stock])].filter(Boolean);
}

// In the overall view, infer a source only if it is unambiguous. In a
// warehouse-scoped view the passed location is authoritative.
function inferredSource(items, places) {
  const candidates = new Set();
  for (const item of items) {
    const occupied = (item.locationBalances || [])
      .filter(row => Number(row.balance) > EPS).map(row => row.locationId);
    let origins = occupied;
    if (!origins.length) {
      origins = (item.assignedStorageLocations || [])
        .filter(id => places.some(place => place.value === id));
    }
    if (!origins.length && item.location) {
      origins = places.filter(place => place.label === item.location)
        .map(place => place.value);
    }
    if (origins.length > 1) return '';
    if (origins.length === 1) candidates.add(origins[0]);
  }
  return candidates.size === 1 ? [...candidates][0] : '';
}

function displayUnit(value){const raw=String(value||'').trim();return /^(г|гр\.?|грамм(?:ы|ов)?|gr)$/i.test(raw)?'г':raw;}
const pieceUnit=value=>/^(шт\.?|уп\.?|pcs)$/i.test(String(value||''));
function transferQuantityField(item,index,desktop=false,value='') {
  const unit=desktop?displayUnit(item.unit):String(item.unit||'шт.');
  return '<div class="inventory-editor-number">'+
    field({label:'',name:'transferQuantity-'+index,value,placeholder:'—',type:'number',min:'0',
      step:pieceUnit(unit)?'1':'0.001',inputmode:'decimal',autocomplete:'off'})+
    '<span class="inventory-editor-number__suffix">'+escapeHtml(unit)+'</span></div>';
}
function compactTransferRow(item, index, from, checked=false, value='') {
  const balance = stockAt(item, from);
  // Shared Inventory / Audit geometry: name and balance on the left,
  // editable numerical quantity on the right. Never render V2 cards here.
  return '<div class="data-edit-row inventory-transfer-row inventory-transfer-mobile-row" data-inventory-transfer-row="' + index + '">' +
    '<div class="inventory-transfer-mobile-name">'+compactCheck({data:'data-transfer-check="'+escapeHtml(item.itemId)+'"',aria:'Выбрать '+item.name,checked})+
    '<div class="data-edit-row__name inventory-transfer-row__name">' +
      '<strong title="' + escapeHtml(item.name) + '">' + escapeHtml(item.name) + '</strong>' +
      '<small>Остаток: ' + quantityLabel(balance) + ' ' + escapeHtml(displayUnit(item.unit)) + '</small>' +
    '</div></div>' +
    transferQuantityField(item,index,true,value) +
  '</div>';
}

// Location labels and balances come from the same authoritative stock snapshot.
export function positionTransferLocations(item, places) {
  const unit=displayUnit(item.unit);
  return places.map(place=>{
    const value=String(place.locationId);
    const balance=stockAt(item,value);
    const name=place.isPrimary?'Не распределено':place.name;
    return {value,name,label:name+' — '+quantityLabel(balance)+' '+unit,balance,primary:Boolean(place.isPrimary)};
  });
}

// A single position has its own compact X presentation of the existing
// movement API. No search, table, selection, or deletion of stock identities.
export function openPositionTransferX(itemId, fromLocationId = '', onSaved = () => {}) {
  const item=getInventoryItem(itemId);
  if(!item)return null;
  const places=positionTransferLocations(item,locations());
  const empty=Number(item.balance)===0;
  const sources=places.filter(place=>place.balance>EPS||empty);
  const destinations=places.filter(place=>!place.primary);
  const validSource=id=>sources.some(place=>place.value===id);
  const validDestination=id=>destinations.some(place=>place.value===id);
  const unallocated=places.find(place=>place.primary&&place.balance>EPS);
  const inferred=inferredSource([item],places.map(place=>({...place,label:place.name})));
  const fromDefault=validSource(fromLocationId)?fromLocationId:
    unallocated?.value||(validSource(inferred)?inferred:
      sources.length===1?sources[0].value:empty?sources.find(place=>place.primary)?.value||'':'');
  const token=getInventorySupplierAuthToken(),unit=String(item.unit||'').trim();
  const layer=mountModal(document.body,modal(
    '<form class="compact-form" data-position-transfer-form>'+
    '<strong>'+escapeHtml(item.name)+'</strong>'+
    list({className:'ui-list--dense',items:places.map(place=>({title:place.label}))})+
    select({label:'Из склада',name:'fromLocationId',value:fromDefault,options:[{value:'',label:'Выберите склад'},...sources]})+
    select({label:'В склад',name:'toLocationId',value:'',options:[{value:'',label:'Выберите склад'},...destinations]})+
    field({label:'Количество, '+displayUnit(unit),name:'quantity',value:'',type:'number',min:pieceUnit(unit)?'1':'0.001',step:pieceUnit(unit)?'1':'0.001',inputmode:'decimal',autocomplete:'off'})+
    '<p class="form-error" data-position-transfer-error role="alert"></p>'+
    '<div data-position-transfer-actions hidden>'+actionBlock(button('Применить',{type:'submit',data:'data-position-transfer-apply'}))+'</div></form>',
    {title:'Перемещение',variant:'x',xRole:'editor',surface:'app'}));
  const form=layer?.querySelector('[data-position-transfer-form]');
  if(!form)return layer;
  const from=form.elements.namedItem('fromLocationId'),to=form.elements.namedItem('toLocationId');
  const qty=form.elements.namedItem('quantity');
  const actions=form.querySelector('[data-position-transfer-actions]'),apply=form.querySelector('[data-position-transfer-apply]');
  const error=form.querySelector('[data-position-transfer-error]');
  const transferId=globalThis.crypto?.randomUUID?.()||'';
  let busy=false,submitted=null,previousSource=from.value;
  const draft=()=>{
    const live=getInventoryItem(itemId);
    const available=stockAt(live,from.value);
    const raw=String(qty.value).trim();
    const quantity=Number(raw.replace(',','.'));
    const quantityValid=raw!==''&&Number.isFinite(quantity)&&quantity>0&&quantity<=available+EPS&&
      (pieceUnit(unit)?Number.isSafeInteger(quantity):Math.abs(quantity*1000-Math.round(quantity*1000))<EPS);
    // A genuinely empty position may be assigned to another warehouse
    // without fabricating a physical movement.
    const emptyAssignment=live&&Number(live.balance)===0&&available===0&&raw==='';
    const ready=Boolean(live&&unit&&transferId&&validSource(from.value)&&validDestination(to.value)&&from.value!==to.value&&(quantityValid||emptyAssignment));
    return {available,ready,emptyAssignment,quantity,fromLocationId:from.value,toLocationId:to.value};
  };
  const sync=()=>{
    if(previousSource!==from.value){qty.value='';previousSource=from.value;}
    const d=draft();
    qty.max=String(Math.max(0,d.available));
    qty.disabled=busy||!validSource(from.value)||d.available<=0;
    actions.hidden=!d.ready&&!busy;
    apply.disabled=busy||!d.ready;
  };
  form.addEventListener('change',sync);form.addEventListener('input',sync);
  form.addEventListener('submit',async event=>{
    event.preventDefault();
    const d=draft();if(busy||!d.ready||token!==getInventorySupplierAuthToken())return;
    const candidate={transferId,fromLocationId:d.fromLocationId,toLocationId:d.toLocationId,
      lines:d.emptyAssignment?[]:[{itemId,quantity:d.quantity,unit}],assignmentItemIds:[itemId]};
    if(submitted&&JSON.stringify(submitted)!==JSON.stringify(candidate)){
      error.textContent='Предыдущая операция не подтверждена. Откройте перемещение заново.';return;
    }
    submitted=candidate;busy=true;sync();error.textContent='';
    try{
      await transferInventoryStock(candidate);
      if(token!==getInventorySupplierAuthToken())return;
      layer.v2Close?.();onSaved();
    }catch(cause){error.textContent=cause?.message||'Не удалось переместить позицию.';}
    finally{busy=false;if(layer.isConnected)sync();}
  });
  sync();return layer;
}

export function openInventoryTransfer(onSaved = () => {}, {
  selectedItemIds = [], fromLocationId = '', existingLayer = null, tableMode = false, manufacturer = '',
} = {}) {
  const desktop=inventoryDesktop(document.querySelector('[data-v2-app]'));
  const stock = getInventoryItems();
  const explicitlySelected = [...new Set(selectedItemIds)].map(id => getInventoryItem(id)).filter(Boolean);
  const selected = tableMode && !selectedItemIds.length
    ? stock.filter(item=>!manufacturer||(String(item.manufacturer||'').trim()||'Без производителя')===manufacturer)
    : explicitlySelected;
  const batch = tableMode || selected.length > 0;
  const workbench=batch;
  const chosen=new Set(),drafts=new Map(),expanded=new Map();
  const criteria=inventoryCriterionGroups(),levels=[stockRootCriterion(criteria),...stockNestedCriteria(criteria)];
  let membership=new Map();
  let filters={availability:tableMode?'positive':'',unit:'',category:'',productType:''},sort='original',query='';
  const token=getInventorySupplierAuthToken();
  const liveItem=row=>getInventoryItem(row.itemId);
  const filterOptions=key=>[...new Set(sourceRows().map(({item})=>String(item[key]||'')).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'ru'));
  const matchesSource=item=>!fromSource()||inventoryItemBelongsToStorage(item,fromSource());
  let fromSource=()=>fromDefault;
  // The initial selection is the pool, never permission to transfer from another warehouse.
  const sourceRows=()=>selected.map((row,index)=>({item:liveItem(row),index})).filter(({item})=>item&&matchesSource(item));
  const visibleRows=()=>{
    const needle=query.trim().toLocaleLowerCase('ru');
    const rows=sourceRows().filter(({item})=>(!needle||[item.name,item.sku,item.barcode,item.manufacturer,item.category,item.productType].some(v=>String(v||'').toLocaleLowerCase('ru').includes(needle)))&&transferAvailabilityMatches(item,fromSource(),filters.availability)&&(!filters.unit||displayUnit(item.unit)===filters.unit)&&(!filters.category||item.category===filters.category)&&(!filters.productType||item.productType===filters.productType));
    if(sort==='name-asc'||sort==='name-desc')rows.sort((a,b)=>a.item.name.localeCompare(b.item.name,'ru',{numeric:true})*(sort==='name-asc'?1:-1));
    if(sort==='balance-asc'||sort==='balance-desc')rows.sort((a,b)=>(stockAt(a.item,fromSource())-stockAt(b.item,fromSource()))*(sort==='balance-asc'?1:-1));
    return rows;
  };
  const places = options();
  const validLocation = id => places.some(place => place.value === id);
  const fromDefault = validLocation(fromLocationId) ? fromLocationId
    : batch && (!tableMode||selectedItemIds.length) ? inferredSource(selected, places) : '';
  const toDefault = '';
  let transferId = globalThis.crypto?.randomUUID?.() || '';
  let pending = false;
  let submittedPayload = null;

  const markup = '<form class="form-grid'+(tableMode?' inventory-transfer-table-form':'')+'" data-inventory-transfer-form>' +
      select({ label: 'Из склада', name: 'fromLocationId', value: fromDefault, className:desktop?'stock-desktop-select':'',
        options: [{ value: '', label: 'Выберите исходный склад' }, ...places] }) +
      select({ label: 'В склад', name: 'toLocationId', value: toDefault, className:desktop?'stock-desktop-select':'',
        options: [{ value: '', label: 'Выберите склад назначения' }, ...places] }) +
      (batch
        ? '<div class="ui-table-totals stock-selection-totals" data-transfer-summary><output class="inventory-transfer-count stock-table-selection-count" aria-label="Всего позиций: '+selected.length+'; выбрано: 0" aria-live="polite">'+selected.length+' / 0</output><output data-transfer-total aria-live="polite">0</output></div>' +
          '<div data-inventory-transfer-rows></div>' +
          '<p class="ui-list__secondary">Без количества — только карточка в другом складе. С количеством — перемещение остатка.</p>'
        : select({ label: 'Складская единица', name: 'itemId', value: '',
            options: [{ value: '', label: 'Выбрать позицию' },
              ...stock.map(item => ({
                value: item.itemId,
                label: [item.manufacturer, item.name].filter(Boolean).join(' · '),
              }))], searchable: true }) +
          twoColumnLayout(
            field({ label: 'Количество', name: 'quantity', value: '', type: 'number',
              min: '0.001', step: 'any', required: true }),
            '<div data-inventory-transfer-unit-picker></div>',
            { ariaLabel: 'Количество и единица переноса' },
          ) +
          '<p class="ui-list__secondary" data-inventory-transfer-unit></p>') +
      '<p class="form-error" role="alert" data-inventory-transfer-error></p>' +
      (batch?'<p class="ui-list__secondary" role="status" data-inventory-transfer-result hidden></p>':'') +
      '<div data-inventory-transfer-actions hidden>' +
        actionBlock(button('Применить', { type: 'submit' })) +
      '</div>' +
    '</form>'+ (batch?actionBlock(button('Удалить',{variant:'danger',data:'data-transfer-unassign data-ui-keyboard-action="auxiliary"',disabled:true}),{className:'inventory-transfer-delete-footer'}):'');
  const host = existingLayer?.isConnected ? existingLayer : mountModal(document.body, modal(
    markup, { title: 'Перемещение', variant: 'q', surface: 'app', ...(tableMode?{className:'inventory-transfer-table-q'}:{}) },
  ));
  if (!host) return;
  if (existingLayer) {
    const body = host.querySelector('[data-v2-q-body]');
    if (!body) return;
    body.innerHTML = markup;
  }
  const form = host.querySelector('[data-inventory-transfer-form]');
  const error = form.querySelector('[data-inventory-transfer-error]');
  const unit = form.querySelector('[data-inventory-transfer-unit]');
  const unitHost = form.querySelector('[data-inventory-transfer-unit-picker]');
  const rowsHost = form.querySelector('[data-inventory-transfer-rows]');
  const actions = form.querySelector('[data-inventory-transfer-actions]');
  const submit = actions.querySelector('[type="submit"]');
  const result=form.querySelector('[data-inventory-transfer-result]');
  const remove=host.querySelector('[data-transfer-unassign]');
  const removeFooter=remove?.parentElement;
  if(removeFooter){removeFooter.hidden=true;if(desktop)pinDesktopQDanger(remove);}
  let headerSelectors=null,search=null,filterButton=null,sortButton=null;
  if(desktop){
    // Keep the standard Q action row, use the standard secondary row for
    // search/filter/sort, and start the batch body with warehouse selectors.
    form.id='inventory-transfer-'+(transferId||String(Date.now()));
    submit.setAttribute('form',form.id);
    actions.hidden=false;
    if(moveDesktopQTool(submit)){
      const sheet=host.querySelector('.v2-layer--standard');
      const header=host.querySelector('[data-v2-q-header-content]');
      sheet?.classList.add('inventory-transfer-desktop-q');
      submit.classList.add('inventory-transfer-apply');
      const warehouseSelectors=document.createElement('div');
      warehouseSelectors.className='inventory-transfer-selectors';
      warehouseSelectors.setAttribute('data-v2-layer-gesture-ignore','');
      if(workbench){
        // Keep inputs in their original form; events bubble exactly once.
        form.prepend(warehouseSelectors);
      }else{
        headerSelectors=warehouseSelectors;
        headerSelectors.setAttribute('data-desktop-q-secondary-tools','');
        header.append(headerSelectors);
      }
      for(const name of ['fromLocationId','toLocationId']){
        const input=form.elements.namedItem(name);
        const wrapper=input?.closest('.ui-select');
        if(!wrapper)continue;
        if(!workbench)input.setAttribute('form',form.id);
        warehouseSelectors.append(wrapper);
      }
      if(workbench){
        const tools=document.createElement('div');tools.className='inventory-transfer-query people-desktop-tools';
        tools.setAttribute('data-desktop-q-secondary-tools','');
        tools.setAttribute('data-v2-layer-gesture-ignore','');
        tools.innerHTML=field({name:'transferSearch',type:'search',placeholder:'Поиск',aria:'Поиск'})+
          compactButton({kind:'filter',data:'data-transfer-filter title="Фильтр" aria-pressed="false"',aria:'Фильтр'})+
          compactButton({kind:'sort',data:'data-transfer-sort title="Сортировка" aria-pressed="false"',aria:'Сортировка'});
        header.append(tools);
        search=tools.querySelector('input');filterButton=tools.querySelector('[data-transfer-filter]');sortButton=tools.querySelector('[data-transfer-sort]');
      }
      if(!actions.children.length)actions.remove();
    }
  }

  if(tableMode&&!desktop){
    form.id='inventory-transfer-'+(transferId||String(Date.now()));
    submit.setAttribute('form',form.id);
    actions.hidden=false;
    moveDesktopQTool(submit,{compactHeader:true});
    const header=host.querySelector('[data-v2-q-header-content]');
    const tools=document.createElement('div');
    tools.className='ui-header-query inventory-order-mobile-query';
    tools.setAttribute('data-v2-layer-gesture-ignore','');
    tools.innerHTML=field({name:'transferSearch',type:'search',placeholder:'Название, значение, артикул.',aria:'Поиск'})+
      compactButton({kind:'filter',data:'data-transfer-filter aria-pressed="false"',aria:'Фильтр'})+
      compactButton({kind:'sort',data:'data-transfer-sort',aria:'Сортировка'});
    header?.append(tools);
    search=tools.querySelector('input');filterButton=tools.querySelector('[data-transfer-filter]');sortButton=tools.querySelector('[data-transfer-sort]');
    const selectors=document.createElement('div');
    selectors.className='inventory-order-catalog-controls';
    const pair=document.createElement('div');pair.className='inventory-order-catalog-selectors';
    selectors.append(pair);form.prepend(selectors);
    for(const name of ['fromLocationId','toLocationId']){
      const wrapper=form.elements.namedItem(name)?.closest('.ui-select');
      if(wrapper)pair.append(wrapper);
    }
    if(!actions.children.length)actions.remove();
  }
  if(tableMode)filterButton?.setAttribute('aria-pressed','true');
  const currentSource = () => String(form.elements.namedItem('fromLocationId')?.value || '');
  const currentDestination = () => String(form.elements.namedItem('toLocationId')?.value || '');
  fromSource=currentSource;
  const readBatch = () => selected.map((original, index) => ({
    item: workbench?liveItem(original):original,
    input: workbench?(drafts.get(String(original.itemId))||''):String(form.elements.namedItem('transferQuantity-' + index)?.value ?? '').trim(),
  })).filter(row=>row.item&&(!workbench||(matchesSource(row.item)&&chosen.has(String(row.item.itemId)))));
  const quantityTotals=ids=>{
    const totals=new Map();
    for(const id of ids){
      if(!chosen.has(id))continue;
      const item=getInventoryItem(id),quantity=Number(drafts.get(id)||0);
      if(!item||!Number.isFinite(quantity)||quantity<=0)continue;
      const unit=stockTableCanonicalUnit(item.unit);
      if(!unit)continue;
      totals.set(unit,(totals.get(unit)||0)+quantity);
    }
    return [...totals].map(([unit,n])=>quantityLabel(n)+' '+unit.replace(/\.$/,'')).join(' · ')||'0';
  };
  const transferBalance=item=>currentSource()
    ? stocktakeBalanceLabel(item,stockTableBalanceValues(item,currentSource())):'—';
  const compactQuantity=(item,index)=>field({label:'',name:'transferQuantity-'+index,value:drafts.get(String(item.itemId))||'',
    placeholder:stockTableCanonicalUnit(item.unit).replace(/\.$/,''),type:'number',min:'0',
    step:pieceUnit(item.unit)?'1':'0.001',inputmode:'decimal',autocomplete:'off'});
  const syncChecks=()=>{
    if(!workbench)return;
    const checks=[...rowsHost.querySelectorAll('[data-transfer-check]')];
    for(const check of checks)check.checked=chosen.has(check.dataset.transferCheck);
    const all=rowsHost.querySelector('[data-transfer-all]');
    const count=checks.filter(check=>check.checked).length;
    if(all){all.checked=checks.length>0&&count===checks.length;all.indeterminate=count>0&&count<checks.length;all.disabled=pending||!checks.length;}
    const counter=form.querySelector('.inventory-transfer-count');
    const total=sourceRows().length;
    counter.textContent=total+' / '+chosen.size;
    counter.setAttribute('aria-label','Всего позиций: '+total+'; выбрано: '+chosen.size);
    const totalNode=form.querySelector('[data-transfer-total]');if(totalNode)totalNode.textContent=quantityTotals([...chosen]);
    for(const check of rowsHost.querySelectorAll('[data-transfer-group]')){
      const ids=membership.get(check.dataset.transferGroup)||[];
      const n=ids.filter(id=>chosen.has(id)).length;
      check.checked=ids.length>0&&n===ids.length;check.indeterminate=n>0&&n<ids.length;
      const group=check.closest('[data-table-group-level]');
      const output=group?.querySelector(':scope > [data-stock-group-count],:scope > .inventory-editor-heading__controls > .ui-list__secondary');
      if(output)output.textContent=ids.length+' поз. / '+quantityTotals(ids);
    }
  };
  const renderBatch = () => {
    if (!batch || !rowsHost) return;
    if(workbench){
      for(const id of chosen){const item=getInventoryItem(id);if(!item||!matchesSource(item)){chosen.delete(id);drafts.delete(id);}}
      const scroll=rowsHost.querySelector('.ui-data-table')?.scrollTop||0;
      if(tableMode){
        const visible=visibleRows(),items=visible.map(({item})=>({...item,itemId:String(item.itemId),manufacturer:String(item.manufacturer||'').trim()||'Без производителя'}));
        const check=item=>compactCheck({data:'data-transfer-check="'+escapeHtml(item.itemId)+'"',aria:'Выбрать '+item.name,checked:chosen.has(String(item.itemId))});
        rowsHost.innerHTML=desktop?inventoryTable(visible,[
          {key:'select',label:'',narrow:true,header:()=>compactCheck({data:'data-transfer-all',aria:'Выбрать все показанные позиции'}),render:({item})=>check(item)},
          {key:'name',label:'Наименование',render:({item})=>'<span class="stocktake-identity-name">'+escapeHtml(item.name)+'</span><small data-transfer-balance>'+escapeHtml(transferBalance(item))+'</small>'},
          {key:'quantity',label:'Количество',narrow:true,render:({item,index})=>compactQuantity(item,index)}
        ],'Перемещение'):mobileCatalogTable(visible,'data-transfer-mobile-list',({item,index})=>mobileCatalogRow({
          attribute:'data-transfer-mobile-row="'+escapeHtml(item.itemId)+'"',check:check(item),
          identity:list({className:'ui-list--dense',items:[{title:item.name,secondary:transferBalance(item)}]}),
          cells:'<div class="inventory-order-mobile-quantity">'+compactQuantity(item,index)+'</div>'
        }));
        if(desktop)membership=applyInventoryTableHierarchy(rowsHost,items,levels,expanded,chosen,{rowSelector:'[data-transfer-check]',rowId:control=>control.dataset.transferCheck,groupAttribute:'data-transfer-group',openAll:true});
        else{
          const container=rowsHost.querySelector('[data-transfer-mobile-list]');
          const nodes=new Map([...rowsHost.querySelectorAll('[data-transfer-mobile-row]')].map(node=>[node.dataset.transferMobileRow,node]));
          membership=groupMobileCatalogRows(container,items,levels,{nodes,selected:chosen,expanded,criteria,visibleIds:new Set(items.map(item=>item.itemId)),groupAttribute:'data-transfer-group'});
        }
      }else rowsHost.innerHTML=desktop?inventoryTable(visibleRows(),[
        {key:'select',label:'',narrow:true,header:()=>compactCheck({data:'data-transfer-all',aria:'Выбрать все показанные позиции'}),render:row=>compactCheck({data:'data-transfer-check="'+escapeHtml(row.item.itemId)+'"',aria:'Выбрать '+row.item.name,checked:chosen.has(String(row.item.itemId))})},
        {key:'name',label:'Наименование',render:row=>'<span title="'+escapeHtml(row.item.name)+'">'+escapeHtml(row.item.name)+'</span>'},
        {key:'balance',label:'Остаток',narrow:true,render:row=>escapeHtml(quantityLabel(stockAt(row.item,currentSource()))+' '+displayUnit(row.item.unit))},
        {key:'quantity',label:'Количество',narrow:true,render:row=>transferQuantityField(row.item,row.index,true,drafts.get(String(row.item.itemId))||'')}
      ],'Перемещение'):'<div class="inventory-transfer-mobile-select-all">'+compactCheck({label:'Выбрать все',data:'data-transfer-all'})+'</div>'+visibleRows().map(({item,index})=>compactTransferRow(item,index,currentSource(),chosen.has(String(item.itemId)),drafts.get(String(item.itemId))||'')).join('');
      const table=rowsHost.querySelector('.ui-data-table');if(table)table.scrollTop=scroll;
      syncChecks();return;
    }
    const remembered=readBatch().map(row=>row.input);
    rowsHost.innerHTML=selected.map((item,index)=>compactTransferRow(item,index,currentSource())).join('');
    remembered.forEach((value,index)=>{const input=form.elements.namedItem('transferQuantity-'+index);if(input)input.value=value;});
  };
  const updateSingleUnit = () => {
    if (batch) return;
    const item = getInventoryItem(form.elements.namedItem('itemId')?.value);
    const balance = stockAt(item, currentSource());
    const units = transferUnits(item);
    const previous = unitHost.querySelector('[name="quantityUnit"]')?.value;
    unitHost.innerHTML = select({
      label: 'Единица', name: 'quantityUnit',
      value: units.includes(previous) ? previous : units[0] || '',
      options: units.length
        ? units.map(value => ({ value, label: value }))
        : [{ value: '', label: '—' }],
    });
    unit.textContent = item
      ? 'В выбранном складе: ' + quantityLabel(balance) + ' ' + item.unit : '';
  };

  function validate({ message = false } = {}) {
    const from = currentSource();
    const to = currentDestination();
    let problem = '';
    if (!validLocation(to)) problem = '';
    else if (from && from === to) problem = 'Склады должны отличаться.';
    else if (batch) {
      if(workbench&&chosen.size>500)problem='За один раз можно выбрать не более 500 позиций.';
      for (const { item, input } of readBatch()) {
        if(problem)break;
        if (!input || input === '0') continue; // This row only assigns the card.
        const quantity = Number(input.replace(',', '.'));
        const stockUnit = String(item.unit || '');
        if (!stockUnit || !Number.isFinite(quantity) || quantity < 0 ||
            Math.round(quantity * 1000) / 1000 !== quantity ||
            (pieceUnit(stockUnit) && !Number.isSafeInteger(quantity))) {
          problem = 'Проверьте количество для «' + item.name + '».';
          break;
        }
        if (!validLocation(from)) {
          problem = 'Выберите исходный склад для перемещения количества.';
          break;
        }
        if (quantity > stockAt(item, from) + EPS) {
          problem = 'Недостаточный остаток: ' + item.name + '.';
          break;
        }
      }
    } else if (validLocation(from)) {
      const item = getInventoryItem(form.elements.namedItem('itemId')?.value);
      const quantity = Number(form.elements.namedItem('quantity')?.value);
      const chosenUnit = form.elements.namedItem('quantityUnit')?.value;
      if (!(item && Number.isFinite(quantity) && quantity > 0 &&
            transferUnits(item).includes(chosenUnit) &&
            (!['шт.', 'уп.'].includes(chosenUnit) || Number.isSafeInteger(quantity)))) {
        problem = '';
      }
    }
    const ready = !pending && validLocation(to) && (!from || from !== to) &&
      (batch ? !problem&&(!workbench||chosen.size>0&&validLocation(from)&&readBatch().length===chosen.size) : validLocation(from) &&
        Boolean(getInventoryItem(form.elements.namedItem('itemId')?.value)) &&
        Number(form.elements.namedItem('quantity')?.value) > 0 &&
        transferUnits(getInventoryItem(form.elements.namedItem('itemId')?.value))
          .includes(form.elements.namedItem('quantityUnit')?.value));
    // Keep the primary action visible; readiness only controls activation.
    actions.hidden = false;
    submit.hidden = tableMode&&!ready;
    submit.disabled = !ready;
    if(workbench){
      for(const node of [...form.querySelectorAll('input,button'),...headerSelectors?.querySelectorAll('button')||[],search,filterButton,sortButton].filter(Boolean))if(node!==submit)node.disabled=pending;
      if(removeFooter){
        const canRemove=validLocation(from)&&!to&&chosen.size>0;
        removeFooter.hidden=!canRemove;
        remove.disabled=pending||!canRemove||Boolean(submittedPayload);
      }
      syncChecks();
    }
    if (message || problem) error.textContent = problem;
    else error.textContent = '';
    return ready;
  }

  let previousSource=currentSource();
  const onChange=event=>{
    if(workbench&&event.target.matches('[data-transfer-check],[data-transfer-all],[data-transfer-group]')){
      const check=event.target;
      const ids=check.matches('[data-transfer-all]')?visibleRows().map(row=>String(row.item.itemId)):check.matches('[data-transfer-group]')?membership.get(check.dataset.transferGroup)||[]:[check.dataset.transferCheck];
      for(const id of ids){if(check.checked)chosen.add(id);else chosen.delete(id);}
      validate();return;
    }
    if (event.target.name === 'fromLocationId') {
      if(workbench&&previousSource!==currentSource()){chosen.clear();drafts.clear();previousSource=currentSource();}
      renderBatch();
      updateSingleUnit();
    } else if (event.target.name === 'itemId') updateSingleUnit();
    validate();
  };
  const onInput=event=>{
    // Native checkbox input fires before change. Do not reconcile the old Set
    // against the new native checked state until onChange records the choice.
    if(workbench&&event.target.matches('[data-transfer-check],[data-transfer-all],[data-transfer-group]'))return;
    if(workbench&&event.target.name?.startsWith('transferQuantity-')){
      const index=Number(event.target.name.slice('transferQuantity-'.length)),item=selected[index];
      if(item){const id=String(item.itemId);drafts.set(id,event.target.value);if(tableMode&&event.target.value!=='')chosen.add(id);}
    }
    if(event.target.matches('input, select'))validate();
  };
  if(workbench){
    const refresh=()=>{renderBatch();validate();};
    search?.addEventListener('input',()=>{query=search.value;refresh();});
    sortButton?.addEventListener('click',()=>inventoryDesktopSort(sortButton,[
      {value:'original',label:'Исходный порядок'},{value:'name-asc',label:'Наименование: А–Я'},{value:'name-desc',label:'Наименование: Я–А'},
      {value:'balance-asc',label:'Остаток: по возрастанию'},{value:'balance-desc',label:'Остаток: по убыванию'}
    ],sort,value=>{sort=value;sortButton.setAttribute('aria-pressed',String(sort!=='original'));refresh();}));
    const choice=(name,label,values,current)=>select({name,label,value:current,options:[{value:'',label:'Все'},...values]});
    filterButton?.addEventListener('click',()=>inventoryDesktopFilter(filterButton,filters,state=>
      choice('availability','Остаток',[{value:'positive',label:'Есть остаток'},{value:'zero',label:'Нет остатка'}],state.availability)+
      choice('unit','Единица',[...new Set(filterOptions('unit').map(displayUnit))].map(value=>({value,label:value})),state.unit)+
      choice('category','Группа',filterOptions('category').map(value=>({value,label:value})),state.category)+
      choice('productType','Значение',filterOptions('productType').map(value=>({value,label:value})),state.productType),
      value=>{filters=value;refresh();}));
  }
  for(const owner of [form,headerSelectors].filter(Boolean)){
    owner.addEventListener('change',onChange);
    owner.addEventListener('input',onInput);
  }

  remove?.addEventListener('click',()=>{
    if(pending||remove.disabled||currentDestination())return;
    const source=currentSource(),ids=readBatch().map(row=>String(row.item.itemId));
    if(!validLocation(source)||!ids.length)return;
    const warehouse=places.find(place=>place.value===source)?.label||'';
    const dialog=mountModal(document.body,modal(
      '<p>Удалить выбранные позиции со склада «'+escapeHtml(warehouse)+'»? Позиции с остатками останутся. Карточки товаров и другие склады сохранятся.</p>'+
      '<p class="form-error" role="alert" data-transfer-unassign-error></p>'+
      actionBlock(button('Удалить',{variant:'critical',data:'data-transfer-unassign-confirm'})+button('Отмена',{variant:'secondary',data:'data-transfer-unassign-cancel'})),
      {title:'Удаление',variant:'x',xRole:'action',surface:'app'}));
    if(!dialog)return;
    const confirm=dialog.querySelector('[data-transfer-unassign-confirm]');
    const cancel=dialog.querySelector('[data-transfer-unassign-cancel]');
    const problem=dialog.querySelector('[data-transfer-unassign-error]');
    cancel.addEventListener('click',()=>dialog.v2Close?.());
    confirm.addEventListener('click',async()=>{
      if(pending||currentSource()!==source||currentDestination()||token!==getInventorySupplierAuthToken())return;
      pending=true;confirm.disabled=true;cancel.disabled=true;validate();
      const removed=[],retained=[];
      try{
        // Core accepts at most 500 IDs; each response is authoritative.
        for(let i=0;i<ids.length;i+=500){
          const report=await unassignInventoryStorageItems(source,ids.slice(i,i+500));
          removed.push(...report.removedItemIds);retained.push(...report.retainedItemIds);
          for(const id of report.removedItemIds){chosen.delete(String(id));drafts.delete(String(id));}
          if(token!==getInventorySupplierAuthToken())return;
        }
        dialog.v2Close?.();
        if(result){result.hidden=false;result.textContent='Удалено: '+removed.length+'. Осталось: '+retained.length+'.';}
      }catch(cause){
        // If a later batch fails, already confirmed deletions stay committed.
        if(problem)problem.textContent=(removed.length?'Удалено: '+removed.length+'. ':'')+(cause?.message||'Не удалось удалить позиции со склада.');
        confirm.disabled=true;cancel.disabled=false;
      }finally{
        pending=false;
        if(host.isConnected&&token===getInventorySupplierAuthToken()){
          if(removed.length||retained.length)onSaved();
          if(host.isConnected){renderBatch();validate();}
        }
      }
    });
  });
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (pending || !validate({ message: true })) return;
    const from = currentSource(), to = currentDestination();
    let lines = [];
    let assignmentItemIds = [];
    if (batch) {
      assignmentItemIds = readBatch().map(row=>row.item.itemId);
      lines = readBatch().filter(row => Number(row.input) > 0).map(row => ({
        itemId: row.item.itemId, quantity: Number(row.input), unit: row.item.unit,
      }));
    } else {
      const itemId = String(form.elements.namedItem('itemId')?.value || '');
      const quantity = Number(form.elements.namedItem('quantity')?.value);
      const unit = String(form.elements.namedItem('quantityUnit')?.value || '');
      if (!(quantity > 0) || !Number.isFinite(quantity)) return;
      if (['шт.', 'уп.'].includes(unit) && !Number.isSafeInteger(quantity)) return;
      lines = [{ itemId, quantity, unit }];
    }
    if (!transferId) {
      error.textContent = 'Не удалось подготовить идентификатор операции.';
      return;
    }
    const candidate = { transferId, fromLocationId: from || 'primary',
      toLocationId: to, lines, ...(batch ? { assignmentItemIds } : {}) };
    if (submittedPayload && JSON.stringify(submittedPayload) !== JSON.stringify(candidate)) {
      error.textContent = 'Предыдущая попытка не подтверждена. Откройте перенос заново.';
      return;
    }
    submittedPayload = candidate;
    pending = true;
    validate();
    try {
      await transferInventoryStock(submittedPayload);
      if(workbench){
        if(!host.isConnected||token!==getInventorySupplierAuthToken())return;
        for(const id of assignmentItemIds){chosen.delete(String(id));drafts.delete(String(id));}
        submittedPayload=null;transferId=globalThis.crypto?.randomUUID?.()||'';
        pending=false;onSaved();
        if(host.isConnected){renderBatch();validate();}
      }else{
        if (!existingLayer) host.v2Close?.();
        onSaved();
      }
    } catch (cause) {
      pending = false;
      validate();
      error.textContent = cause instanceof Error ? cause.message : 'Не удалось переместить позицию.';
    }
  });
  if (batch) renderBatch();
  else updateSingleUnit();
  validate();
}
