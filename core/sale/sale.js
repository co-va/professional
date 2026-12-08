import { operationRequestId } from '../finance/operation-request-id.js';
import {
  actionBlock,
  button,
  compactRemoveButton,
  dataTable,
  select,
  emptyState,
  escapeHtml,
  field,
  initPaymentMethods,
  paymentMethods,
  modal,
  mountModal,
} from '../../ui/ui.js';
import { moveDesktopQTool } from '../../ui/v2/z-layout.js';
import { getPeople } from '../people/data.js';
import { personDisplay } from '../people/presentation.js';
import { loadBusinessState } from '../runtime/business-state.js';
import { getRecord, refreshRecordsFromServer, updateRecordConfirmed } from '../record/index.js';
import { getProducts } from '../service/products/data.js';
import { loadWalletCatalog } from '../runtime/auxiliary-state.js';
import { apiRequest } from '../auth.js';
import { recordPaymentIncome, refreshFinanceState } from '../finance/service.js';
import { getRecordPaymentState } from '../finance/settlement.js';
import { calculateSettlement } from '../finance/rules.js';
import { loadInventory } from '../inventory/service.js';

function workplaceAssignment(item, workplaceId) {
  const id = String(workplaceId || '');
  return (Array.isArray(item?.workplaces) ? item.workplaces : [])
    .find((workplace) => String(workplace?.workplaceId ?? workplace?.id ?? workplace?.key ?? '') === id) || null;
}

function costValue(value) {
  if (value == null || value === '') return '';
  if (typeof value === 'number' || typeof value === 'string') return value;
  if (value?.free) return 0;
  return value?.amount ?? value?.from ?? value?.to ?? '';
}

function productCost(product, workplaceId) {
  const assigned = workplaceAssignment(product, workplaceId);
  const assignedCost = costValue(assigned?.cost);
  if (assignedCost !== '') return assignedCost;
  return costValue(product?.cost);
}

function productAvailable(product, workplaceId) {
  const assigned = Array.isArray(product?.workplaces) ? product.workplaces : [];
  return !assigned.length || Boolean(workplaceAssignment(product, workplaceId));
}

function money(value) {
  if (value === '' || value == null) return '';
  return `${new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 }).format(Number(value) || 0)} ₽`;
}


function clientOptions(people) {
  return [{value:'',label:'Без клиента'},...people.map(person=>{
    const display=personDisplay(person);
    return {value:person.key,label:display.name,meta:[display.uei,display.phone].filter(Boolean).join(' · ')};
  })];
}

export function openSale({
  workplaceId = '',
  workplaces = null,
  presentation = 'x',
  selectedProducts = [],
  preserveSavedProducts = false,
  inventoryOnly = false,
  optionalClient = false,
  actionLabel = 'Применить',
  keepOpenOnSave = false,
  onSave = async () => true,
} = {}) {
  const desktopSale = presentation === 'q';
  const workplaceOptions = desktopSale && Array.isArray(workplaces)
    ? [...new Map(workplaces.flatMap((workplace) => {
      const value = String(workplace?.key || workplace?.id || '').trim();
      return value ? [[value, {value,label:workplace.name || workplace.title || 'Рабочее пространство'}]] : [];
    })).values()]
    : null;
  let saleWorkplaceId = workplaceOptions
    ? (workplaceOptions.find((option) => option.value === String(workplaceId))?.value
      || (workplaceOptions.length === 1 ? workplaceOptions[0].value : ''))
    : workplaceId;
  const current=Array.isArray(selectedProducts)?selectedProducts:[];
  const currentById=new Map(current.map(item=>[String(item.id||''),item]));
  let nextRow=0;
  let rows=current.filter(item=>item?.id).map(item=>({
    key:String(nextRow++),productId:String(item.id),quantity:String(item.quantity??''),
  }));
  const lockedRow = row => preserveSavedProducts && currentById.has(row.productId) && row.originalProduct === row.productId;
  if (preserveSavedProducts) rows.forEach(row=>{row.originalProduct=row.productId;});
  const hasChanges = () => rows.some(row=>row.productId && (!lockedRow(row) ||
    Number(String(row.quantity).replace(',','.')) !== Number(currentById.get(row.productId)?.quantity)));
  let available=[], clients=[], ready=false, saving=false;
  const layer=mountModal(document.body,modal(
    `<div class="compact-form sale-x-content">
      ${desktopSale?'':'<div class="modal-title"><h2>Продажа</h2></div>'}
      ${workplaceOptions?.length>1?'<div data-sale-workplace-picker></div>':''}
      ${optionalClient?'<div data-sale-client></div>':''}
      <div data-sale-products></div>
      <div class="form-error" role="alert" data-sale-error></div>
      ${actionBlock(button(actionLabel,{data:'data-sale-save',disabled:true}))}
    </div>`,{variant:desktopSale?'q':'x',surface:'app',title:'Продажа',className:desktopSale?'sale-q':'modal--form-sheet sale-x'},
  ));
  if(!layer)return null;
  const host=layer.querySelector('[data-sale-products]');
  const buyer=layer.querySelector('[data-sale-client]');
  const saveButton=layer.querySelector('[data-sale-save]');
  const errorHost=layer.querySelector('[data-sale-error]');
  if(desktopSale)moveDesktopQTool(saveButton);
  const refreshSave=()=>{saveButton.disabled=!ready||saving||(workplaceOptions&&!saleWorkplaceId)||
    (inventoryOnly&&!rows.some(row=>row.productId))||(preserveSavedProducts&&!hasChanges());};
  const workplacePicker=layer.querySelector('[data-sale-workplace-picker]');
  if(workplacePicker){
    workplacePicker.innerHTML=select({
      label:'Рабочее пространство',name:'saleWorkplace',value:saleWorkplaceId,
      options:workplaceOptions,placeholder:'Выберите пространство',data:'data-sale-workplace',
    });
    workplacePicker.addEventListener('change',event=>{
      const input=event.target;
      if(!input.matches('input[data-sale-workplace]')||saving||input.value===saleWorkplaceId||
        !workplaceOptions.some(option=>option.value===input.value))return;
      saleWorkplaceId=input.value;
      errorHost.textContent='';
      if(ready)refreshAvailable();
    });
  }
  if(workplaceOptions&&!saleWorkplaceId)renderTable();
  else host.innerHTML=emptyState('Загрузка','Загружаем товары со склада.');
  if(buyer){
    const showClients=()=>{
      if(!layer.isConnected)return;
      clients=getPeople();
      const selected=buyer.querySelector('input[name="salePerson"]')?.value||'';
      buyer.innerHTML=select({label:'Клиент (необязательно)',name:'salePerson',value:selected,
        options:clientOptions(clients),searchable:true,allowCustom:false,aria:'Клиент продажи'});
    };
    showClients();
    if(!clients.length)void loadBusinessState().then(showClients).catch(()=>{});
  }
  function ensureBlank(){
    const filled=rows.filter(row=>row.productId);
    if(filled.length<available.length)filled.push(rows.find(row=>!row.productId)||{key:String(nextRow++),productId:'',quantity:''});
    rows=filled;
  }
  function renderTable(){
    if(workplaceOptions&&!saleWorkplaceId){
      host.innerHTML=workplaceOptions.length
        ? emptyState('Выберите рабочее пространство','После выбора появятся товары и цены для продажи.')
        : emptyState('Нет рабочих пространств','Чтобы оформить продажу, добавьте рабочее пространство.');
      refreshSave();
      return;
    }
    if(!available.length){
      host.innerHTML=emptyState('Товаров пока нет','Создайте товар на складе и включите «Продажа».');
      return;
    }
    ensureBlank();
    const picked=new Set(rows.map(row=>row.productId).filter(Boolean));
    const productOptions=row=>[{value:'',label:'Выбрать товар'},...available.flatMap(item=>{
      const id=String(item.id);
      if(id!==row.productId&&picked.has(id))return [];
      return [{value:id,label:item.name||'Товар',meta:money(currentById.get(id)?.cost??productCost(item,saleWorkplaceId))}];
    })];
    host.innerHTML=dataTable({compact:true,columnLayout:true,caption:'Товары продажи',rows,columns:[
      {key:'product',label:'Товар',sortable:false,render:row=>select({
        name:'saleProduct-'+row.key,value:row.productId,options:productOptions(row),
        searchable:true,allowCustom:false,disabled:lockedRow(row),aria:'Выбрать товар',data:`data-sale-product-row="${row.key}"`,
      })},
      {key:'quantity',label:'Кол-во',sortable:false,narrow:true,render:row=>field({
        name:'saleQuantity-'+row.key,value:row.quantity,disabled:!row.productId,
        inputmode:'decimal',data:`data-sale-quantity-row="${row.key}" aria-label="Количество"`,
      })},
      {key:'remove',label:'',sortable:false,narrow:true,render:row=>row.productId&&!lockedRow(row)?compactRemoveButton({
        data:`data-sale-remove-row="${row.key}"`,aria:'Убрать товар из продажи',
      }):''},
    ]});
    refreshSave();
  }

  host.addEventListener('change',event=>{
    const input=event.target;
    if(!input.matches('input[data-sale-product-row]'))return;
    const row=rows.find(item=>item.key===input.dataset.saleProductRow);
    if(!row||lockedRow(row)||row.productId===input.value||rows.some(item=>item!==row&&item.productId&&item.productId===input.value))return;
    const item=available.find(product=>String(product.id)===input.value);
    row.productId=item?String(item.id):'';
    const defaultQty=item?.inventoryItemId?(item.quantity??1):1;
    row.quantity=item?String(defaultQty):'';
    errorHost.textContent='';
    renderTable();
  });
  host.addEventListener('input',event=>{
    const key=event.target.dataset.saleQuantityRow;
    if(key==null)return;
    const row=rows.find(item=>item.key===key);
    if(row){row.quantity=event.target.value;refreshSave();}
  });
  host.addEventListener('click',event=>{
    const remove=event.target.closest?.('[data-sale-remove-row]');
    if(!remove || rows.some(row=>row.key===remove.dataset.saleRemoveRow&&lockedRow(row)))return;
    rows=rows.filter(item=>item.key!==remove.dataset.saleRemoveRow);
    errorHost.textContent='';
    renderTable();
  });

  function refreshAvailable(){
    const fresh=getProducts().filter(item=>(!inventoryOnly||item.inventoryItemId)&&productAvailable(item,saleWorkplaceId));
    const shown=new Set(fresh.map(item=>String(item.id)));
    // Old saved lines stay editable even if the corresponding product was archived.
    available=[...fresh,...current.filter(item=>!shown.has(String(item.id)))];
    if(workplaceOptions&&saleWorkplaceId){
      const previousCount=rows.length;
      rows=rows.filter(row=>!row.productId||shown.has(row.productId));
      if(rows.length!==previousCount)errorHost.textContent='Товары, недоступные в выбранном пространстве, убраны из продажи.';
    }
    renderTable();
    refreshSave();
  }

  void loadInventory().then(()=>{
    if(!layer.isConnected)return;
    ready=true;
    refreshAvailable();
  }).catch(error=>{
    if(!layer.isConnected)return;
    host.innerHTML='';
    errorHost.textContent=String(error?.message||'Не удалось загрузить склад.');
  });

  saveButton.addEventListener('click',async ()=>{
    if(!ready||saving||saveButton.disabled)return;
    const nextProducts=[];
    for(const row of rows.filter(item=>item.productId)){
      const product=available.find(item=>String(item.id)===row.productId);
      const existing=currentById.get(row.productId);
      const raw=String(row.quantity||'').trim();
      const quantity=Number(raw.replace(',','.'));
      // Historical sale rows stay visible and keep their original price.
      if (lockedRow(row) && quantity===Number(existing?.quantity)) {nextProducts.push(existing);continue;}
      if (lockedRow(row) && quantity<Number(existing?.quantity)) {
        errorHost.textContent='Количество уже внесённого товара можно только увеличить.';
        return;
      }
      const unit=String((lockedRow(row)?existing?.unit:product?.unit)||'шт.');
      if(!product||!raw||!Number.isFinite(quantity)||quantity<=0||
        ((['шт.', 'уп.'].includes(product.unit) || ['шт','уп'].includes(unit)) && !Number.isSafeInteger(quantity))){
        errorHost.textContent='Проверьте количество: '+(product?.name||'товар');
        return;
      }
      const savedUnitPrice=Number(existing?.unitPrice), previousTotal=Number(costValue(existing?.cost)), previousQuantity=Number(existing?.quantity);
      const unitPrice=existing
        ? Number.isFinite(savedUnitPrice)&&savedUnitPrice>=0?savedUnitPrice:Number.isFinite(previousTotal)&&previousQuantity>0?previousTotal / previousQuantity:0
        : Number(product.inventoryItemId
          ? Number(productCost(product, saleWorkplaceId))
            / (Number(product.quantity) > 0 ? Number(product.quantity) : 1)
          : productCost(product, saleWorkplaceId)) || 0;
      nextProducts.push({...existing,id:product.id,name:product.name,
        ...(product.inventoryItemId?{inventoryItemId:product.inventoryItemId}:{}),
        unit,quantity,unitPrice,cost: Math.round(unitPrice * quantity * 100) / 100});
    }
    saving=true;
    refreshSave();
    errorHost.textContent='';
    try{
      const key=buyer?.querySelector('input[name="salePerson"]')?.value||'';
      const person=key?clients.find(item=>item.key===key)||null:null;
      const result=await onSave(nextProducts,{person,productLayer:layer,workplaceId:saleWorkplaceId});
      if(result!==false&&!keepOpenOnSave)layer.v2Close?.();
    } catch (error) {
      const message = String(error?.message || '');
      const interrupted = error?.name === 'AbortError' || error instanceof TypeError || /fetch is aborted/i.test(message);
      errorHost.textContent = interrupted
        ? 'Сервер не подтвердил продажу. Перед повтором откройте запись заново.'
        : (message || 'Не удалось сохранить товары.');
    }
    finally{saving=false;if(layer.isConnected)refreshSave();}
  });
  return layer;
}

export async function openRecordSale(record, { onSaved = () => {}, canOpen = () => true } = {}) {
  if (!record?.id) return null;
  await refreshRecordsFromServer();
  const current = getRecord(record.id);
  if (!canOpen() || !current || current.status === 'cancelled') return null;
  const originalProducts = JSON.stringify(current.products || []);
  const preserveSavedProducts = Boolean(current.completed || getRecordPaymentState(current).hasPayments);
  return openSale({
    workplaceId: current.workplaceId,
    preserveSavedProducts,
    selectedProducts: current.products || [],
    onSave: async (products) => {
      // The record was refreshed before opening this editor. An additional
      // read of the entire Journal can time out before the write even starts.
      const latest = getRecord(current.id);
      if (!latest || latest.status === 'cancelled' || JSON.stringify(latest.products || []) !== originalProducts ||
          (!preserveSavedProducts && (latest.completed || getRecordPaymentState(latest).hasPayments))) {
        throw new Error('Запись изменилась. Откройте продажу заново.');
      }
      const updated = await updateRecordConfirmed(current.id, { products });
      if (!updated) throw new Error('Не удалось обновить состав продажи.');
      let financeRefreshError = null;
      await refreshFinanceState().catch(error => { financeRefreshError = error; });
      const saved = getRecord(current.id) || updated;
      onSaved(saved, { financeRefreshError });
      return saved;
    },
  });
}

function openSalePayment(products, {workplaceId, onSaved, person=null, productLayer}) {
  const settlement=calculateSettlement(products.map(item=>({
    sourceType:'product',sourceId:item.inventoryItemId,name:item.name,price:Number(item.cost),
    quantity:item.quantity,unit:item.unit,inventoryItemId:item.inventoryItemId,
  })));
  const total=Number(settlement.planTotal);
  if (!products.length || !(total>0)) throw new Error('Добавьте товар с ценой продажи.');
  const operationId=operationRequestId();
  const layer=mountModal(document.body,modal(
    `<div class="compact-form">
      <div class="modal-title"><h2>Оплата продажи</h2></div>
      ${person?`<p data-sale-payment-client>Клиент: ${escapeHtml(personDisplay(person).name)}</p>`:''}
      <div data-standalone-sale-lines>${products.map(item=>`<p>${escapeHtml(item.name)} · ${escapeHtml(item.quantity)} ${escapeHtml(item.unit)}</p>`).join('')}</div>
      <div data-standalone-sale-methods></div>
      <div class="form-error" role="alert" data-standalone-sale-error></div>
      ${actionBlock(button('Оплатить', {data:'data-standalone-sale-pay',disabled:true}))}
    </div>`,{variant:'x',surface:'app',title:'Оплата продажи',className:'modal--form-sheet'},
  ));
  if (!layer) return false;
  const methods=layer.querySelector('[data-standalone-sale-methods]');
  const errorHost=layer.querySelector('[data-standalone-sale-error]');
  const pay=layer.querySelector('[data-standalone-sale-pay]');
  let allocation=null, supported=false, busy=false;
  const ready=()=>supported && !busy && allocation?.valid &&
    Math.abs(allocation.applied-total)<0.009 && !(allocation.tips>0);
  const sync=()=>{pay.disabled=!ready();};
  void Promise.all([
    loadWalletCatalog(),
    apiRequest('/finance/sale-persistence').then(async response=>response.ok &&
      (await response.json()).version===1).catch(()=>false),
  ]).then(([wallets,enabled])=>{
    if (!layer.isConnected) return;
    supported=enabled;
    methods.innerHTML=paymentMethods({wallets,total,showAction:false});
    if(!enabled)errorHost.textContent='Сохранение продажи без записи пока недоступно. Деньги не будут приняты.';
    initPaymentMethods(methods.querySelector('[data-payment-methods]'),{onChange:next=>{allocation=next;sync();}});
    sync();
  }).catch(error=>{if(layer.isConnected)errorHost.textContent=String(error?.message||'Не удалось загрузить кассу.');});
  pay.addEventListener('click',async ()=>{
    if(!ready())return;
    busy=true;sync();errorHost.textContent='';
    try {
      const paid=await recordPaymentIncome({
        source:{type:'standalone-sale',id:operationId},workplace:workplaceId,settlement,
        person:person?{key:person.key,name:person.name,surname:person.surname}:null,
        allocations:allocation.allocations,serviceAmount:total,occurredAt:new Date(),
        saleItems:products.map(({inventoryItemId,quantity,unit,unitPrice})=>({inventoryItemId,quantity,unit,unitPrice})),
      });
      if(!paid || paid.paymentState!=='paid')throw new Error('Сервер не подтвердил продажу. Не принимайте оплату повторно.');
      layer.v2Close?.();
      productLayer?.v2Close?.();
      onSaved?.(paid);
    } catch (error) {
      errorHost.textContent=String(error?.message||'Не удалось сохранить продажу.');
    } finally {busy=false;if(layer.isConnected)sync();}
  });
  return layer;
}

export function openStandaloneSale({workplaceId='',workplaces=null,presentation='x',onSaved=()=>{}}={}) {
  return openSale({workplaceId,workplaces,presentation,inventoryOnly:true,optionalClient:true,keepOpenOnSave:true,
    onSave:(products,{person,productLayer,workplaceId:saleWorkplaceId})=>
      Boolean(openSalePayment(products,{workplaceId:saleWorkplaceId,onSaved,person,productLayer}))});
}
