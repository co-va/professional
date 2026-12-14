import { desktopExcelActionLabel } from '../ui/buttons/index.js';
import {
  button, datePicker, initDatePickers, modal, mountModal, openNotice,
  select, twoColumnLayout,
} from '../ui/ui.js';
import { getRecordsInRange, getRecordEvents, refreshRecordsFromServer } from '../core/record/index.js';
import { moveDesktopQTool } from '../ui/v2/z-layout.js';
import { actorName, indexCreationPeople, recordCreationDetails, splitMoment } from './record-origin.js';
import { actionLabels, visitLabels, paymentLabels, recordCriteria } from './record-criteria.js';
import { getWorkplaces } from '../core/workplace-time.js';
import { getPeople } from '../core/people/data.js';
import { getProfile } from '../core/profile/data.js';
import { resolveRecordSettlement } from '../core/finance/settlement.js';
import { buildScopedCsv, chooseScopedImport, exportScopedCsv, exportScopedWorkbook, prepareScopedWorkbook, reportExcelError } from '../core/excel/scoped.js';

const integrationLabels={
  'online-booking':'Онлайн-запись','public-booking':'Онлайн-запись',
  'account-journal':'Приложение','user':'Приложение',
  'journal':'Журнал','manual':'Журнал',
};
function quotedServicesTotal(record){
  if(record?.historicalQuotedTotal!==undefined && record?.historicalQuotedTotal!==null
    && record?.historicalQuotedTotal!=='')return Number(record.historicalQuotedTotal);
  const settlement=resolveRecordSettlement(record);
  return (Array.isArray(settlement?.items)?settlement.items:[])
    .filter(item=>item.sourceType==='procedure')
    .reduce((sum,item)=>sum+Math.max(0,Number(item.planAmount)||0),0);
}
function getRows(from,to,{action='',visit='',payment='',workplaceId='',recordIds=null}={}){
  const catalog=getWorkplaces();
  const people=getPeople();
  const persons=new Map(people.map(person=>[String(person.key),person]));
  const creationPeople=indexCreationPeople(people);
  const profile=getProfile();
  const selected=recordIds ? new Set(recordIds.map(String)) : null;
  return getRecordsInRange({from,to,workplaceId}).flatMap(record=>{
    if(selected&&!selected.has(String(record.id)))return [];
    const events=getRecordEvents(record.id);
    const status=recordCriteria(record,events);
    const actionForExport=status.action;
    if(action&&actionForExport!==action)return [];
    if(visit&&status.visit!==visit)return [];
    if(payment&&status.payment!==payment)return [];
    const owner=persons.get(String(record.person?.key||''))||{};
    const place=catalog.find(w=>String(w.key)===String(record.workplaceId));
    const timezone=String(place?.timeZone||'');
    const createdEvent=events.find(event=>event.type==='created');
    const created=recordCreationDetails(record,{createdEvent,owner,profile,people:creationPeople,timeZone:timezone});
    const changedEvent=[...events].reverse().find(event=>
      event.type==='cancelled'||event.type==='rescheduled');
    const changed=splitMoment(changedEvent?.at,timezone);
    const actionStatus=actionLabels[actionForExport]||'Записался';
    const changer=String(record.historicalChangedBy||'')
      ||(changedEvent?actorName(changedEvent.actor,{},owner,profile):'');
    return [{
      recordId:String(record.id||''),
      workplace:String(place?.name||''),
      uei:String(record.person?.uei||owner.uei||''),
      name:String(record.person?.name||owner.name||''),
      surname:String(record.person?.surname||owner.surname||''),
      phone:String(record.person?.phone||owner.phones?.[0]||''),
      email:String(record.person?.email||owner.emails?.[0]||''),
      date:String(record.date||''),from:String(record.from||''),to:String(record.to||''),
      creatorName:created.name,
      createdDate:created.date,
      createdTime:created.time,
      actionStatus,changedBy:changer,
      changedDate:String(record.historicalChangedDate||changed.date||''),
      changedTime:String(record.historicalChangedTime||changed.time||''),
      services:(Array.isArray(record.procedures)?record.procedures:[]).map(item=>({
        name:String(item.name||''),
      })),
      quotedTotal:quotedServicesTotal(record),
      visitStatus:visitLabels[status.visit]||'',
      paymentStatus:status.payment,
      paidFull:status.payment==='Оплачено'?'Да':'Нет',
      comment:String(record.historicalComment||record.comment||''),
      integrationSource:String(record.historicalIntegrationSource
        ||integrationLabels[String(record.source||'')]||record.source||''),
    }];
  });
}
function openSelectedJournalExport(root,recordIds){
  const rows=getRows('','',{recordIds});
  const layer=mountModal(root,modal(
    '<p>Выбрано записей: '+rows.length+'</p>'
    +'<div class="people-action-menu" data-journal-selected-export>'
    +'<a class="ui-button ui-button--primary" data-journal-download="csv">Скачать CSV</a>'
    +button('Подготовить Excel',{variant:'secondary',data:'data-journal-prepare-xlsx'})
    +'<a class="ui-button ui-button--secondary" data-journal-download="xlsx" hidden>Скачать Excel</a>'
    +'</div>',
    {title:'Выгрузка выбранных',variant:'q',surface:'app'},
  ));
  if(!layer)return;
  const urls=[];
  const attach=(link,blob,filename)=>{
    const url=URL.createObjectURL(blob);
    urls.push(url);
    link.href=url;
    link.download=filename;
    link.hidden=false;
  };
  attach(layer.querySelector('[data-journal-download="csv"]'),
    new Blob([buildScopedCsv('records',rows)],{type:'text/csv;charset=utf-8'}),'Записи.csv');
  const prepare=layer.querySelector('[data-journal-prepare-xlsx]');
  prepare?.addEventListener('click',async ()=>{
    prepare.disabled=true;
    try{
      const {blob,filename}=await prepareScopedWorkbook('records',rows);
      if(!layer.isConnected)return;
      attach(layer.querySelector('[data-journal-download="xlsx"]'),blob,filename);
      prepare.hidden=true;
    }catch(error){reportExcelError(error);}
    finally{prepare.disabled=false;}
  });
  const observer=new MutationObserver(()=>{
    if(layer.isConnected)return;
    observer.disconnect();
    for(const url of urls)URL.revokeObjectURL(url);
  });
  observer.observe(document.body,{childList:true,subtree:true});
}

function openJournalExport(root){
  const places=getWorkplaces();
  const formId = 'journal-excel-export-form';
  const markup='<form class="form-grid" id="'+formId+'" data-journal-excel-export>'
    +twoColumnLayout(
      datePicker({label:'С',name:'from',required:true,allowClear:false,showYear:true}),
      datePicker({label:'По',name:'to',required:true,allowClear:false,showYear:true}),
      {ariaLabel:'Период выгрузки'})
    +select({label:'Запись',name:'action',value:'',options:[
      {value:'',label:'Все'},...Object.entries(actionLabels).map(([value,label])=>({value,label})),
    ]})
    +select({label:'Посещение',name:'visit',value:'',options:[
      {value:'',label:'Все'},...Object.entries(visitLabels).map(([value,label])=>({value,label})),
    ]})
    +select({label:'Оплата',name:'payment',value:'',options:[
      {value:'',label:'Все'},
      ...paymentLabels.map(value=>({value,label:value})),
    ]})
    +select({label:'Рабочее пространство',name:'workplaceId',value:'',options:[
      {value:'',label:'Все'},...places.map(p=>({value:p.key,label:p.name})),
    ]})
    +select({label:'Формат',name:'format',value:'xlsx',options:[
      {value:'xlsx',label:'Excel'},{value:'csv',label:'CSV'},
    ]})
    +'</form>'
    +button('Выгрузить',{type:'submit',data:'form="'+formId+'" data-journal-excel-submit'});
  const layer=mountModal(root,modal(markup,{
    title:'Выгрузка',variant:'q',surface:'app',
  }));
  if(!layer)return;
  initDatePickers(layer);
  const form=layer.querySelector('[data-journal-excel-export]');
  const submit=layer.querySelector('[data-journal-excel-submit]');
  moveDesktopQTool(submit,{compactHeader:true,titleBelow:true});
  let running=false;
  const runExport=async event=>{
    event.preventDefault();
    if(!form||running)return;
    const data=new FormData(form);
    const from=String(data.get('from')||''),to=String(data.get('to')||'');
    if(!from||!to){openNotice({title:'Выгрузка',message:'Выберите период «С — По»'});return;}
    if(from>to){openNotice({title:'Выгрузка',message:'Дата «С» не может быть позже «По»'});return;}
    running=true;
    if(submit)submit.disabled=true;
    try{
      const rows=getRows(from,to,{
        action:String(data.get('action')||''),
        visit:String(data.get('visit')||''),
        payment:String(data.get('payment')||''),
        workplaceId:String(data.get('workplaceId')||''),
      });
      if(String(data.get('format'))==='csv')exportScopedCsv('records',rows);
      else await exportScopedWorkbook('records',rows);
      layer.v2Close?.();
    }catch(error){reportExcelError(error);}
    finally{running=false;if(submit)submit.disabled=false;}
  };
  form?.addEventListener('submit',runExport);
}
export function openJournalExcel(root,{onImported=()=>{},anchor=null,selectedRecordIds=[]}={}){
  const actions=[
    ...(selectedRecordIds.length?[{key:'export-selected',name:'Выгрузить выбранные ('+selectedRecordIds.length+')',
      run:()=>openSelectedJournalExport(root,selectedRecordIds)}]:[]),
    {key:'export',name:'Выгрузка',run:()=>openJournalExport(root)},
    {key:'import',name:'Загрузка',run:()=>chooseScopedImport(root,'records',{
      onImported:async()=>{await refreshRecordsFromServer();await onImported();},
      compactHeader:true,
    })},
    {key:'template',name:'Шаблон',run:()=>exportScopedWorkbook('records',[],{template:true})},
  ];
  const layer=mountModal(anchor||root,modal('<div class="people-action-menu" data-journal-excel-menu>'
    +actions.map(item=>button(anchor&&item.key!=='export-selected'?desktopExcelActionLabel(item.key,item.name):item.name,{variant:'secondary',data:'data-journal-excel-'+item.key})).join('')
    +'</div>',{title:'Excel',variant:'x',surface:'app',xRole:'action',className:'people-action-popup'}));
  if(!layer)return;
  actions.forEach(item=>layer.querySelector('[data-journal-excel-'+item.key+']')?.addEventListener('click',()=>{
    layer.v2Close?.();
    try{Promise.resolve(item.run()).catch(reportExcelError);}
    catch(error){reportExcelError(error);}
  }));
}
