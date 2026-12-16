import {openOrderPhotoDraft} from './order-photo-draft.js';
import {desktopExcelActionLabel} from '../../ui/buttons/index.js';
import {button, escapeHtml, modal, mountModal, openNotice, selectFile, v2ListEntries, v2ListEntry} from '../../ui/ui.js';
import {downloadBlob, excelError, reportExcelError} from '../excel/scoped.js';
import {getInventoryItem,getInventoryItems,getInventoryOrders} from './data.js';
import {readFinanceState} from '../finance/data.js';
import {loadFinanceState,loadWalletCatalog} from '../runtime/auxiliary-state.js';
import {localDateKey} from '../time/index.js';
import {inspectOrderWorkbook,orderWorkbook} from './order-workbook.js';
import {planHistoricalOrderRows} from './order-history-plan.js';
import {apiRequest,getAuthToken} from '../auth.js';
import {loadInventoryOrderCompanies} from './counterparties.js';
import {loadInventory} from './service.js';

const day=value=>value?localDateKey(new Date(value)):'';
async function exportRows(orders) {
  if(orders.some(order=>order.financeOperationId))await loadFinanceState();
  const ids=new Set(orders.map(order=>order.financeOperationId).filter(Boolean));
  const entries=new Map();
  if(ids.size)for(const e of readFinanceState().ledger){
    if(!ids.has(e.operationId)||!e.walletId||e.direction!=='OUT')continue;
    const wallets=entries.get(e.operationId)||new Map();
    const previous=wallets.get(e.walletId);
    wallets.set(e.walletId,{name:e.walletName,amount:(previous?.amount||0)+Math.round(e.amount*100)});
    entries.set(e.operationId,wallets);
  }
  return orders.flatMap(order=>{
    const allocations=[...(entries.get(order.financeOperationId)?.values()||[])];
    const wallet=allocations.length>1?allocations.map(x=>[x.name,x.amount/100].join(': ')).join('; '):
      allocations[0]?.name||'';
    return (order.lines||[]).map(line=>[
      order.displayNumber,day(order.createdAt),order.supplier,order.supplierInvoiceNumber,day(order.paidAt),wallet,
      getInventoryItem(line.itemId)?.code||'',line.sku,line.name,line.packages,Number(line.packPrice)>0||line.invoicePriceExplicitZero===true?line.packPrice:'',order.note,
      day(order.receivedAt),order.displayNumber,{formed:'Сформирован',paid:'Оплачен',received:'Получен'}[order.status]||'',
    ]);
  });
}

const HISTORY_API='/inventory/orders/history-import';
async function orderHistoryRequest(action,payload) {
  const response=await apiRequest(HISTORY_API+'/'+action,{method:'POST',body:JSON.stringify(payload)});
  const data=await response.json().catch(()=>({}));
  if(!response.ok)throw Error(typeof data.message==='string'?data.message:'Заказы не подтверждены.');
  if(!['created','existing','paid'].every(k=>Number.isSafeInteger(data[k])&&data[k]>=0))
    throw Error('Сервер не подтвердил результат. Проверьте заказы перед повтором.');
  return data;
}

async function prepareHistory(orders,host,layer,onLoaded) {
  // Before the storage release, the same staging UI only reads a workbook.
  const token=getAuthToken();
  const response=await apiRequest(HISTORY_API);
  if(response.status===404||response.status===405)return;
  if(!response.ok)throw Error('Не удалось проверить возможность загрузки заказов.');
  const feature=await response.json().catch(()=>null);
  if(feature?.version!==1||!host.isConnected)return;
  const [companies,wallets]=await Promise.all([loadInventoryOrderCompanies(),loadWalletCatalog()]);
  if(token!==getAuthToken()||!host.isConnected)return;
  const {plan,issues,existingCount}=planHistoricalOrderRows(orders,{companies,wallets,items:getInventoryItems(),existing:getInventoryOrders()});
  if(issues.length){
    host.insertAdjacentHTML('beforeend',v2ListEntries(issues.slice(0,20).map(x=>v2ListEntry({title:'Группа '+x.group,subtitle:x.reason,interactive:false}))));
    return;
  }
  if(!plan.length){
    host.insertAdjacentHTML('beforeend','<p>Новых заказов нет.</p>');
    return;
  }
  if(plan.length>25||plan.reduce((sum,o)=>sum+o.lines.length,0)>500)
    throw Error('Разделите файл: до 25 заказов и 500 позиций за раз.');
  const payload={orders:plan};
  const preview=await orderHistoryRequest('preview',payload);
  if(token!==getAuthToken()||!host.isConnected)return;
  host.insertAdjacentHTML('beforeend','<p>'+escapeHtml(
    'К загрузке: '+preview.created+' · уже есть: '+(preview.existing+existingCount)+' · оплат в историю: '+preview.paid)+
    '</p>'+(preview.created?button('Загрузить заказы',{data:'data-orders-excel-apply',className:'ui-button--content-width'}):''));
  const apply=host.querySelector('[data-orders-excel-apply]');
  apply?.addEventListener('click',async()=>{
    if(apply.disabled||token!==getAuthToken())return;
    apply.disabled=true;
    try{
      const result=await orderHistoryRequest('apply',payload);
      if(token!==getAuthToken())return;
      layer.v2Close?.();
      await loadInventory();
      onLoaded();
      openNotice({title:'Заказы',message:'Загружено: '+result.created+' · оплат в историю: '+result.paid+'. Остатки не изменились.'});
    }catch(error){
      if(host.isConnected)host.insertAdjacentHTML('beforeend','<p>'+escapeHtml(excelError(error))+'</p>');
      else reportExcelError(error);
      // An uncertain response is not a reason to double-post; inspect again first.
    }
  });
}

async function chooseWorkbook(root,onLoaded) {
  const file=await selectFile({accept:'.xlsx,.jpg,.jpeg,.png,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,image/jpeg,image/png'});
  if(!file)return;
  if(/\.(?:jpe?g|png)$/i.test(file.name||'')||/^data:image\/(?:jpeg|png);/.test(file.dataUrl||''))
    return openOrderPhotoDraft(root,file,{verify:(order,host,layer)=>prepareHistory([order],host,layer,onLoaded)});
  if(!/\.xlsx$/i.test(file.name||'')||Number(file.size)>10*1024*1024)throw Error('Выберите Excel (.xlsx) до 10 МБ.');
  const layer=mountModal(root,modal('<div data-orders-excel-review aria-live="polite">Проверяем файл…</div>',
    {title:'Загрузка заказов',variant:'q',surface:'app'}));
  if(!layer)return;
  const host=layer.querySelector('[data-orders-excel-review]');
  try{
    const response=await fetch(file.dataUrl);
    const {orders,failures}=await inspectOrderWorkbook(await response.arrayBuffer());
    if(!host?.isConnected)return;
    const summary=orders.length?'В файле заказов: '+orders.length+' · позиций: '+orders.reduce((n,x)=>n+x.lines.length,0):'В файле нет заказов для загрузки.';
    const entries=failures.slice(0,20).map(({row,reason})=>v2ListEntry({title:'Строка '+row,subtitle:reason,interactive:false}));
    host.innerHTML='<p>'+escapeHtml(summary)+'</p>'
      +(failures.length?'<p>Строк с ошибками: '+failures.length+'</p>'+v2ListEntries(entries):'')
      +(orders.length?v2ListEntries(orders.slice(0,20).map(x=>v2ListEntry({
        title:x.supplier,subtitle:[x.date.split('-').reverse().join('.'),x.invoice?'Счёт № '+x.invoice:'',x.wallet].filter(Boolean).join(' · '),
        rightBottom:x.lines.length+' поз.',interactive:false,
      }))):'')+'<p>Файл проверен. Заказы, платежи и поступления не записаны.</p>';
    if(!failures.length&&orders.length)try{await prepareHistory(orders,host,layer,onLoaded);}
    catch(error){if(host.isConnected)host.insertAdjacentHTML('beforeend','<p>'+escapeHtml(excelError(error))+'</p>');}
  }catch(error){
    if(host?.isConnected)host.textContent=error instanceof Error&&/^[А-ЯЁ]/.test(error.message)?error.message:'Не удалось прочитать Excel. Проверьте файл и повторите.';
  }
}
export function openOrdersExcelMenu(root,{anchor,desktop,getOrders,onLoaded=()=>{}}) {
  const actions=[
    ['export','Выгрузка',async()=>downloadBlob(orderWorkbook(await exportRows(getOrders())),'Заказы.xlsx')],
    ['import','Загрузка',()=>chooseWorkbook(root,onLoaded)],
    ['template','Шаблон',()=>downloadBlob(orderWorkbook([],true),'Заказы-шаблон.xlsx')],
  ];
  const layer=mountModal(anchor||root,modal(
    '<div class="'+(desktop?'people-action-menu':'modal-actions')+'">'+actions.map(([key,label])=>
      button(desktop?desktopExcelActionLabel(key,label):label,{type:'button',variant:'secondary',data:'data-orders-excel-action="'+key+'"'})).join('')+'</div>',
    {title:'Excel',variant:'x',surface:'app',xRole:'action',className:desktop?'people-action-popup':''}));
  for(const [key,,run] of actions){
    layer?.querySelector('[data-orders-excel-action="'+key+'"]')?.addEventListener('click',()=>{
      layer.v2Close?.();
      try{Promise.resolve(run()).catch(reportExcelError);}catch(error){reportExcelError(error);}
    });
  }
}
