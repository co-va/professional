import { desktopExcelActionLabel } from '../ui/buttons/index.js';
import {
  button, datePicker, initDatePickers, modal, mountModal, openNotice,
  select, twoColumnLayout,
} from '../ui/ui.js';
import { getRecordsInRange, getRecordEvents, refreshRecordsFromServer } from '../core/record/index.js';
import { moveDesktopQTool } from '../ui/v2/z-layout.js';
import { actionLabels, visitLabels, paymentLabels, recordCriteria } from './record-criteria.js';
import { getWorkplaces } from '../core/workplace-time.js';
import { getPeople } from '../core/people/data.js';
import { getProfile } from '../core/profile/data.js';
import { resolveRecordSettlement } from '../core/finance/settlement.js';
import { chooseScopedImport, exportScopedCsv, exportScopedWorkbook, reportExcelError } from '../core/excel/scoped.js';

const integrationLabels={
  'online-booking':'Онлайн-запись','public-booking':'Онлайн-запись',
  'account-journal':'Приложение','user':'Приложение',
  'journal':'Журнал','manual':'Журнал',
};
function splitMoment(value,timeZone=''){
  const date=new Date(String(value||''));
  if(!Number.isFinite(date.getTime()))return {date:'',time:''};
  const parts=new Intl.DateTimeFormat('ru-RU',{
    timeZone:timeZone||'UTC',year:'numeric',month:'2-digit',day:'2-digit',
    hour:'2-digit',minute:'2-digit',hourCycle:'h23',
  }).formatToParts(date);
  const key=Object.fromEntries(parts.map(part=>[part.type,part.value]));
  return {date:[key.year,key.month,key.day].join('-'),time:key.hour+':'+key.minute};
}
function actorName(actor,record,person,profile){
  const name=String(actor?.name||actor?.displayName||'').trim();
  if(name)return name;
  const profileId=String(actor?.profileId||'');
  const accountId=String(actor?.accountId||'');
  if(profile && (profileId && [profile.id,profile.key].includes(profileId)
    || accountId && accountId===profile.platformAccountId))
    return [profile.name,profile.surname].filter(Boolean).join(' ');
  if(accountId && Array.isArray(person.accounts) && person.accounts.includes(accountId))
    return [person.name,person.surname].filter(Boolean).join(' ');
  return String(record?.historicalCreatorName||'');
}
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
  const persons=new Map(getPeople().map(person=>[String(person.key),person]));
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
    const created=splitMoment(record.createdAt||createdEvent?.at,timezone);
    const changedEvent=[...events].reverse().find(event=>
      event.type==='cancelled'||event.type==='rescheduled');
    const changed=splitMoment(changedEvent?.at,timezone);
    const actionStatus=actionLabels[actionForExport]||'Записался';
    const creator=String(record.historicalCreatorName||'')
      ||actorName(record.createdBy||createdEvent?.actor,record,owner,profile);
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
      creatorName:creator,
      createdDate:String(record.historicalCreatedDate||created.date||''),
      createdTime:String(record.historicalCreatedTime||created.time||''),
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
function openJournalExport(root,{recordIds=null}={}){
  const places=getWorkplaces();
  const formId = 'journal-excel-export-form';
  const markup='<form class="form-grid" id="'+formId+'" data-journal-excel-export>'
    +(recordIds ? '<p>Выбрано записей: '+recordIds.length+'</p>' : twoColumnLayout(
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
    ]}))
    +select({label:'Формат',name:'format',value:'xlsx',options:[
      {value:'xlsx',label:'Excel'},{value:'csv',label:'CSV'},
    ]})
    +'</form>'
    +button('Выгрузить',{type:'submit',data:'form="'+formId+'" data-journal-excel-submit'});
  const layer=mountModal(root,modal(markup,{
    title:recordIds?'Выгрузка выбранных':'Выгрузка',variant:'q',surface:'app',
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
    if(!recordIds&&(!from||!to)){openNotice({title:'Выгрузка',message:'Выберите период «С — По»'});return;}
    if(from>to){openNotice({title:'Выгрузка',message:'Дата «С» не может быть позже «По»'});return;}
    running=true;
    if(submit)submit.disabled=true;
    try{
      const rows=getRows(from,to,{
        action:String(data.get('action')||''),
        visit:String(data.get('visit')||''),
        payment:String(data.get('payment')||''),
        workplaceId:String(data.get('workplaceId')||''),recordIds,
      });
      // Inside the active Q, the download link is not treated as an outside click.
      if(String(data.get('format'))==='csv')exportScopedCsv('records',rows,{downloadRoot:layer});
      else await exportScopedWorkbook('records',rows,{downloadRoot:layer});
      layer.v2Close?.();
    }catch(error){reportExcelError(error);}
    finally{running=false;if(submit)submit.disabled=false;}
  };
  form?.addEventListener('submit',runExport);
  if(recordIds)submit?.addEventListener('click',runExport);
}
export function openJournalExcel(root,{onImported=()=>{},anchor=null,selectedRecordIds=[]}={}){
  const actions=[
    ...(selectedRecordIds.length?[{key:'export-selected',name:'Выгрузить выбранные ('+selectedRecordIds.length+')',
      run:()=>openJournalExport(root,{recordIds:selectedRecordIds})}]:[]),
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
