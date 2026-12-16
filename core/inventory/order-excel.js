import {desktopExcelActionLabel} from '../../ui/buttons/index.js';
import {button, escapeHtml, modal, mountModal, selectFile, v2ListEntries, v2ListEntry} from '../../ui/ui.js';
import {downloadBlob, reportExcelError} from '../excel/scoped.js';
import {getInventoryItem} from './data.js';
import {readFinanceState} from '../finance/data.js';
import {loadFinanceState} from '../runtime/auxiliary-state.js';
import {localDateKey} from '../time/index.js';
import {inspectOrderWorkbook,orderWorkbook} from './order-workbook.js';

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
      getInventoryItem(line.itemId)?.code||'',line.sku,line.name,line.packages,line.packPrice,order.note,
      day(order.receivedAt),order.displayNumber,{formed:'Сформирован',paid:'Оплачен',received:'Получен'}[order.status]||'',
    ]);
  });
}

async function chooseWorkbook(root) {
  const file=await selectFile({accept:'.xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
  if(!file)return;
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
  }catch(error){
    if(host?.isConnected)host.textContent=error instanceof Error&&/^[А-ЯЁ]/.test(error.message)?error.message:'Не удалось прочитать Excel. Проверьте файл и повторите.';
  }
}
export function openOrdersExcelMenu(root,{anchor,desktop,getOrders}) {
  const actions=[
    ['export','Выгрузка',async()=>downloadBlob(orderWorkbook(await exportRows(getOrders())),'Заказы.xlsx')],
    ['import','Загрузка',()=>chooseWorkbook(root)],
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
