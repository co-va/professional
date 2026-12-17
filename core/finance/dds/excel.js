import { openTransferMenu, openTransferExport, confirmTransferTemplate } from '../../excel/transfer-ui.js';
import { getFinanceOperation } from '../data.js';
import { getRecord } from '../../record/index.js';
import { getWorkplaces } from '../../workplace-time.js';
import { refreshFinanceState } from '../service.js';
import { chooseScopedImport,openScopedImportHistory,exportScopedCsv,exportScopedWorkbook,reportExcelError,exportFinanceRegistryWorkbook,exportFinanceRegistryCsv } from '../../excel/scoped.js';

const NAMES={
  'manual-income':'Доход','manual-expense':'Расход',transfer:'Перевод',
  payment:'Оплата услуги',refund:'Возврат оплаты',
  'loan-received':'Получение займа','loan-repayment':'Возврат займа',
  'investment-received':'Получение инвестиций',
  'investment-return':'Возврат инвестиций',
  'investment-contribution':'Вклад в инвестицию',
  'investment-capital-return':'Возврат капитала',
  'investment-income':'Доход инвестиции',
  'investment-expense':'Расход инвестиции',
  'investment-income-payment':'Выплата дохода инвестору',
};
export function ddsExportRows(movements){
  const grouped=new Map();
  for(const movement of movements){
    const id=String(movement?.operationId||'');
    if(!id||movement?.operationKind==='cancel')continue;
    if(!grouped.has(id))grouped.set(id,[]);
    grouped.get(id).push(movement);
  }
  return [...grouped.values()].flatMap(lines=>{
    const operation=getFinanceOperation(lines[0]?.operationId);
    if(!operation||!NAMES[operation.kind]||operation.status==='cancelled')return [];
    const data=operation.data&&typeof operation.data==='object'?operation.data:{};
    const quote=data.sourceQuote&&typeof data.sourceQuote==='object'?data.sourceQuote:data;
    const record=operation.source?.type==='record'?getRecord(operation.source.id):null;
    const allocations=Array.isArray(data.allocations)?data.allocations:[];
    // Two wallets are two visible Finance rows. Do not multiply the invoice.
    const walletRows=allocations.length
      ?allocations.map(item=>({wallet:String(item.walletName||''),amount:Number(item.amount||0),direction:'Приход'}))
      :[...lines.reduce((map,movement)=>{
        const wallet=String(movement.walletName||data.walletName||'');
        const direction=movement.direction==='OUT'?'Расход':'Приход';
        const key=direction+'|'+wallet;
        const row=map.get(key)||{wallet,amount:0,direction};
        row.amount+=Number(movement.amount||0);
        map.set(key,row);
        return map;
      },new Map()).values()];
    const person=data.person&&typeof data.person==='object'?data.person:record?.person||{};
    const participant=[person.name,person.surname].filter(Boolean).join(' ')
      ||String(data.participant||data.counterpartyName||'');
    const type=String(quote.purpose||NAMES[operation.kind]||'');
    const subject=String(quote.subject||data.subject||data.financeEntityName
      ||lines[0]?.articleName||data.articleName||'');
    const invoiceDate=String(quote.invoiceDate||record?.date||operation.occurredAt||'').slice(0,10);
    const placeId=String(record?.workplaceId||data.workplace||'');
    const place=getWorkplaces().find(w=>String(w.key)===placeId);
    const quotedTotal=quote.quotedTotal==null?'':Number(quote.quotedTotal);
    const discount=quote.discountPercent!=null?String(quote.discountPercent)+'%'
      :quote.discountMoney!=null?String(quote.discountMoney):'';
    return walletRows.filter(row=>row.amount>0).map(item=>({
      operationId:String(operation.operationId||''),
      kind:NAMES[operation.kind],
      occurredAt:String(operation.occurredAt||''),
      workplace:String(data.workplaceName||place?.name||data.workplace||''),
      invoiceDate,invoiceTime:String(quote.invoiceTime||record?.from||''),
      participantCode:String(person.uei||data.uei||''),
      participant,phone:String(person.phone||record?.person?.phone||data.phone||''),
      documentNumber:String(quote.documentNumber||data.documentNumber||operation.operationId||''),
      purpose:type,subject,
      direction:item.direction,
      price:quote.price==null?'':Number(quote.price),discount,
      quotedTotal,amount:item.amount,
      paymentDate:String(operation.occurredAt||'').slice(0,10),
      wallet:item.wallet,
      note:String(data.note||''),
      integrationSource:String(quote.integrationSource||data.integrationSource||'Приложение'),
      status:'Активна',
    }));
  });
}
function openDDSExport(root,movements,registryRows) {
  const registry=Array.isArray(registryRows);
  return openTransferExport(root,{
    formDataAttribute:'data-dds-excel-export',onError:reportExcelError,
    description:registry?'<p>Для загрузки используйте шаблон ДДС, а не выгруженный реестр.</p>':'',
    exportFile:format=>{
      if(registry)return format==='csv'?exportFinanceRegistryCsv(registryRows):exportFinanceRegistryWorkbook(registryRows);
      const rows=ddsExportRows(movements);
      return format==='csv'?exportScopedCsv('finance',rows):exportScopedWorkbook('finance',rows);
    },
  });
}

export function openDDSExcel(root,movements,{onImported=()=>{},anchor=null,exportMovements=movements,registryRows=null}={}){
  const downloadFile=()=>exportScopedWorkbook('finance',[],{template:true});
  return openTransferMenu(root,{anchor,desktop:Boolean(anchor),prefix:'data-dds-excel-',onError:reportExcelError,actions:[
    {id:'export',label:'Выгрузка',run:()=>openDDSExport(root,exportMovements,registryRows)},
    {id:'import',label:'Загрузка',run:()=>chooseScopedImport(root,'finance',{
      onImported:async()=>{await refreshFinanceState();await onImported();},
    })},
    {id:'template',label:'Шаблон',run:()=>anchor?confirmTransferTemplate(root,{downloadFile,onError:reportExcelError}):downloadFile()},
    {id:'history',label:'История загрузок',run:()=>openScopedImportHistory(root,'finance')},
  ]});
}
