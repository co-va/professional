import { getNotificationDeliveryLog } from '../../core/notifications/routing.js';
import { button, dataTable, datePicker, emptyState, escapeHtml, field, initDatePickers, modal, mountModal, select } from '../../ui/ui.js';
import { mobileInlineTableMarkup, syncMobileInlineTableScroll } from '../../ui/lists/inline-editor.js';
import { compactButton, HISTORY_ICON } from '../../ui/buttons/index.js';
import { getPeople } from '../../core/people/data.js';
import { personDisplay } from '../../core/people/presentation.js';

// Same outline geometry as the appointment reminder control in User.
export const NOTIFICATION_BELL = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 8a6 6 0 0 0-12 0c0 6-3 6-3 8h18c0-2-3-2-3-8Zm-8 12a2 2 0 0 0 4 0"/></svg>';

function notificationIconButton(icon, data, aria) {
  const size='style="display:grid;place-items:center;flex:none;width:36px;min-width:36px;max-width:36px;height:36px;min-height:36px;max-height:36px;padding:0;border-radius:10px"';
  return button(icon,{variant:'outline',data:data+' '+size,aria});
}

export function notificationBellButton(data, aria) {
  return notificationIconButton(NOTIFICATION_BELL,data,aria);
}

export function deliveryReportButton() {
  return notificationIconButton(HISTORY_ICON,'data-notification-delivery-report','Журнал доставки уведомлений');
}

const CHANNELS = {PUSH:'Пуш',TELEGRAM:'Telegram',EMAIL:'Почта',SMS:'СМС',IN_APP:'В приложении'};
const STATUSES = {
  pending:'Ожидает отправки', processing:'Отправляется', sent:'Отправлено',
  delivered:'Доставлено', read:'Прочитано', failed:'Ошибка отправки',
  skipped:'Не отправлено', unknown:'Неизвестно',
};
const dateTime = new Intl.DateTimeFormat('ru-RU',{dateStyle:'short',timeStyle:'short'});
const key = value => String(value || '').trim().toUpperCase().replaceAll('-','_');

function options(entries, any) {
  return [{value:'',label:any},...Object.entries(entries).map(([value,label])=>({value,label}))];
}

const DESTINATION_LABELS = {
  PUSH:'Устройство клиента', TELEGRAM:'Чат Telegram', IN_APP:'Приложение User',
  EMAIL:'Адрес получателя', SMS:'Номер получателя',
};
const UNCONFIRMED_CHANNELS = new Set(['PUSH','TELEGRAM','EMAIL','SMS']);

const displayText = value => String(value ?? '').trim() || '—';
const formatTime = value => {
  const d = new Date(value || '');
  return Number.isNaN(d.getTime()) ? '—' : dateTime.format(d);
};
const eventName = row => displayText(row.eventLabel || row.title || row.eventType);
const channelName = row => CHANNELS[key(row.channel)] || displayText(row.channel);
const channelLine = row => {
  const values=Array.isArray(row.channels) && row.channels.length ? row.channels : row.channel ? [row.channel] : [];
  const short={PUSH:'Пуш',TELEGRAM:'ТГ',EMAIL:'Почта',SMS:'СМС',IN_APP:'Прил.'};
  return [...new Set(values.map(value=>short[key(value)] || displayText(value)))].join('/') || '—';
};
const clientPhone = row => displayText(row.recipientPhone || (/^•••/.test(String(row.recipientName || '')) ? row.recipientName : ''));
const clientName = row => row.recipientResolved === false || !row.recipientName || /^•••/.test(row.recipientName) ? 'Не определён' : displayText(row.recipientName);
const shortStatus = row => {
  const status=String(row.status || '').toLowerCase();
  if(status==='pending' && Date.parse(row.scheduledAt)>Date.now())return 'Запланировано';
  return ({pending:'Ожидает',processing:'В процессе',sent:'Отправлено',delivered:'Доставлено',read:'Прочитано',failed:'Ошибка',skipped:'Не отправлено',mixed:'Разные статусы'})[status] || 'Неизвестно';
};
function deliveryDestination(row) {
  const channel=key(row.channel);
  const label=DESTINATION_LABELS[channel] || '—';
  const value=String(row.destination ?? '').trim();
  return ['EMAIL','SMS'].includes(channel) && /[*•●…]/.test(value) ? value : label;
}

function deliveryStatus(row) {
  const status=String(row.status || '').toLowerCase();
  if (status === 'pending' && Date.parse(row.scheduledAt) > Date.now()) return 'Запланировано';
  const text=status==='mixed' ? 'Разные результаты доставки' : STATUSES[status] || 'Неизвестно';
  return status === 'sent' && UNCONFIRMED_CHANNELS.has(key(row.channel)) && !row.deliveredAt && !row.readAt
    ? 'Отправлено (без подтверждения)' : text;
}

const clientTitle = row => [row.recipientCode,clientName(row)].filter(Boolean).join(' ');
const clientContact = row => displayText(row.recipientContact || (key(row.channel)==='EMAIL' ? row.destination : '') || clientPhone(row));
// Report the first blocked delivery phase, not a vague mixed-status label.
const diagnosticAttempt = row => {
  const deliveries=Array.isArray(row.deliveries)?row.deliveries:[];
  for(const state of ['failed','skipped','processing','pending']){
    const matches=deliveries.filter(item=>item.status===state);
    if(matches.length)return matches.reduce((latest,item)=>{
      const time=item.failedAt || item.scheduledAt || item.createdAt || '';
      const latestTime=latest.failedAt || latest.scheduledAt || latest.createdAt || '';
      return Date.parse(time)>Date.parse(latestTime)?item:latest;
    });
  }
  return null;
};
const reportStatus = row => {
  const attempt=diagnosticAttempt(row);
  return attempt ? [shortStatus(attempt),channelLine(attempt)].filter(value=>value!=='—').join(' · ') : shortStatus(row);
};
const reportTime = row => {
  row=diagnosticAttempt(row)||row;
  const status=String(row.status || '').toLowerCase();
  const value=row.statusAt || ({read:row.readAt,delivered:row.deliveredAt,sent:row.sentAt,failed:row.failedAt,skipped:row.createdAt,pending:row.scheduledAt || row.createdAt,processing:row.scheduledAt || row.createdAt})[status] || null;
  const date=new Date(value || '');
  if(Number.isNaN(date.getTime()))return '—';
  const format=new Intl.DateTimeFormat('ru-RU',{day:'2-digit',month:'2-digit',...(date.getFullYear()!==new Date().getFullYear()?{year:'2-digit'}:{}),hour:'2-digit',minute:'2-digit'});
  return format.format(date).replace(/, /g,' ');
};
function twoLines(primary,secondary,attributes='') {
  return '<div class="stock-mobile-identity" '+attributes+'><strong title="'+escapeHtml(displayText(primary))+'">'+escapeHtml(displayText(primary))+'</strong><span title="'+escapeHtml(displayText(secondary))+'">'+escapeHtml(displayText(secondary))+'</span></div>';
}

export function deliveryReportTable(rows = []) {
  return mobileInlineTableMarkup(dataTable({
    caption:'Журнал доставки',
    compact:true,
    columnLayout:true,
    columns:[
      {key:'identity',label:'Клиент',render:r=>'<button type="button" class="stock-mobile-identity" data-delivery-log-detail="'+escapeHtml(r.id)+'" aria-label="Подробнее: '+escapeHtml(clientTitle(r))+'"><strong title="'+escapeHtml(clientTitle(r))+'">'+escapeHtml(clientTitle(r))+'</strong><span title="'+escapeHtml(clientContact(r))+'">'+escapeHtml(clientContact(r))+'</span></button>'},
      {key:'title',label:'Уведомление',render:r=>twoLines(eventName(r),channelLine(r))},
      {key:'status',label:'Доставка',render:r=>twoLines(reportStatus(r),reportTime(r))},
    ].map(column=>({...column,sortable:false})),
    rows,
  })).replace('data-stock-mobile-table-scroll ', 'data-stock-mobile-table-scroll data-table-readonly ');
}

// Three existing composite table cells: 2 deliberate lines within 44px,
// never natural line wrapping. On narrow viewports retain readable minimums.
const REPORT_WIDTHS = available => {
  const width=Math.max(322,available);
  const identity=Math.round(width*.33), title=Math.round(width*.36);
  return {identity,title,status:width-identity-title};
};

// Read-only S: continuous information, not an editor or a bordered data grid.
export function deliveryDetailMarkup(row) {
  const clean=value=>escapeHtml(displayText(value));
  const contact=clientContact(row);
  const line=(label,value)=>'<div>'+escapeHtml(label)+': '+clean(value)+'</div>';
  const attempts=Array.isArray(row.deliveries) && row.deliveries.length ? row.deliveries : [row];
  const actionForReason = reason => ({
    'У клиента нет связанного аккаунта User':'Проверьте, зарегистрирован ли клиент в User.',
    'Этот тип уведомлений выключен в настройках Prof':'Если уведомление нужно, включите его в настройках.',
    'У клиента нет адреса или подключённого канала':'Проверьте контакт клиента для этого канала.',
    'У клиента нет активной подписки на Push':'Клиенту нужно включить пуш-уведомления в приложении.',
    'Отправка по этому каналу не разрешена':'Проверьте разрешение клиента на этот канал.',
    'Не удалось подтвердить связь с аккаунтом клиента':'Проверьте связь с карточкой клиента.',
    'Подписка или подключение больше не действует':'Проверьте подключение канала.',
    'Канал отправки недоступен':'Проверьте подключение канала.',
    'Канал не ответил вовремя':'Проверьте статус позднее.',
    'Канал вернул ошибку отправки':'Проверьте подключение канала.',
    'Попытки отправки исчерпаны':'Проверьте канал и актуальность контакта.',
  })[reason] || '';
  const byChannel=new Map();
  for(const attempt of attempts){
    const channel=key(attempt.channel);
    if(!byChannel.has(channel))byChannel.set(channel,[]);
    byChannel.get(channel).push(attempt);
  }
  const createdTime=row.createdAt ? formatTime(row.createdAt) : '';
  const timeFor=value=>{
    if(!value)return '';
    const formatted=formatTime(value);
    if(formatted==='—'||formatted===createdTime)return '';
    // Date is already displayed once in the notification header.
    const [day,clock]=formatted.split(', ');
    return day===createdTime.split(', ')[0] && clock ? clock : formatted;
  };
  const stagesFor=(attempt,channel)=>{
    const status=String(attempt.status||'').toLowerCase();
    const stages=[];
    const add=(label,value)=>stages.push({label,time:timeFor(value)});
    // The in-app notice becomes available immediately; no separate send exists.
    const inApp=channel==='IN_APP' && (attempt.deliveredAt || ['delivered','read'].includes(status));
    if(attempt.scheduledAt && ['pending','processing'].includes(status))add('Запланировано',attempt.scheduledAt);
    if(inApp){
      add('Размещено',attempt.deliveredAt);
      if(attempt.readAt||status==='read')add('Прочитано',attempt.readAt);
      else add('Чтение не подтверждено',null);
    }else{
      const sent=Boolean(attempt.sentAt)||status==='sent';
      const delivered=Boolean(attempt.deliveredAt)||status==='delivered';
      const read=Boolean(attempt.readAt)||status==='read';
      if(sent)add('Отправлено',attempt.sentAt);
      if(delivered)add('Доставлено',attempt.deliveredAt);
      if(read)add('Прочитано',attempt.readAt);
      if(sent&&!delivered&&!read&&status!=='failed')add('Доставка не подтверждена',null);
      if(status==='failed'||attempt.failedAt)add('Ошибка отправки',attempt.failedAt);
      if(status==='skipped')add('Не отправлено',null);
      if(status==='processing')add('Отправляется',null);
      if(status==='pending')add('Ожидает отправки',null);
      if(!stages.length)add(deliveryStatus(attempt),null);
    }
    // Multiple stages at one actual minute share a single time label.
    const groups=[];
    for(const stage of stages){
      const previous=groups.at(-1);
      if(stage.time && previous?.time===stage.time)previous.labels.push(stage.label);
      else groups.push({labels:[stage.label],time:stage.time});
    }
    return groups.map(({labels,time})=>'<div>'+clean(labels.join(' · '))+(time?' · '+clean(time):'')+'</div>').join('');
  };
  const groups=[...byChannel.entries()].map(([channel,items])=>{
    const title=channel ? channelName(items[0]) : 'Без канала';
    const deliveries=items.map((attempt,index)=>{
      const address=clientContact(attempt);
      const destination=['EMAIL','SMS'].includes(channel) ? address : deliveryDestination(attempt);
      return '<div>'+
        (items.length>1 ? '<div>Доставка '+(index+1)+'</div>' : '')+
        (channel!=='IN_APP' && destination!=='—' && destination!==contact ? '<div>'+clean(destination)+'</div>' : '')+
        stagesFor(attempt,channel)+
        (attempt.reason ? '<div>'+clean(attempt.reason)+'</div>' : '')+
        (actionForReason(attempt.reason) ? '<div>'+clean(actionForReason(attempt.reason))+'</div>' : '')+'</div>';
    }).join('');
    return '<div><strong>'+clean(title)+'</strong>'+deliveries+'</div>';
  }).join('');
  return '<div class="modal-title"><h2>Доставка уведомления</h2></div>'+
    '<div class="compact-form" data-delivery-log-detail-content>'+
    '<div><strong>'+clean(clientTitle(row))+'</strong>'+
      (contact!=='—' ? '<br>'+clean(contact) : '')+'</div>'+
    '<div><strong>'+clean(eventName(row))+'</strong>'+
      (row.title && row.title!==eventName(row) ? '<br>'+clean(row.title) : '')+
      (row.createdAt ? line('Создано',formatTime(row.createdAt)) : '')+'</div>'+
    groups+'</div>';
}

function openDeliveryDetail(row) {
  return mountModal(document.body,modal(deliveryDetailMarkup(row),{title:'Доставка уведомления',variant:'s',surface:'app'}));
}

const REPORT_SORTS = [['newest','Сначала новые'],['oldest','Сначала старые']];

function deliveryReportQuery() {
  return `<form class="ui-header-query" role="search" data-delivery-log-query>
    <div class="ui-search-field">${field({name:'q',type:'search',placeholder:'Поиск',autocomplete:'off',maxlength:100,data:'data-delivery-log-search aria-label="Поиск по журналу уведомлений"'})}</div>
    ${compactButton({kind:'filter',data:'data-delivery-log-filter data-v2-anchor-width="340" title="Фильтр" aria-haspopup="dialog" aria-pressed="false"',aria:'Фильтр'})}
    ${compactButton({kind:'sort',data:'data-delivery-log-sort title="Сортировка" aria-haspopup="dialog" aria-pressed="false"',aria:'Сортировка'})}
  </form>`;
}

const FILTER_KEYS=['client','eventType','period','dateFrom','dateTo','channel','status'];
const hasDeliveryFilters=state=>FILTER_KEYS.some(name=>Boolean(state[name]));
// Date controls use local calendar days. API boundaries are UTC and exclusive at the end.
export function deliveryReportFilters(state) {
  const {client='',eventType='',period='',channel='',status='',sort='newest'}=state;
  let {dateFrom='',dateTo=''}=state;
  const boundary=(day,end=false)=>{
    if(!day)return '';
    const date=new Date(day+'T00:00:00');
    if(end)date.setDate(date.getDate()+1);
    return date.toISOString();
  };
  if(period==='recent'){
    const start=new Date();
    start.setHours(0,0,0,0);start.setDate(start.getDate()-29);
    return {client:client.trim(),eventType,dateFrom:start.toISOString(),dateTo:'',channel,status,sort};
  }
  return {client:client.trim(),eventType,dateFrom:boundary(dateFrom),dateTo:boundary(dateTo,true),channel,status,sort};
}
// The standard contact picker uses canonical Professional contacts. Historical
// report contacts augment it without extra requests, and custom search is still
// sent to Core so unseen pages and older recipients remain discoverable.
function deliveryClientOptions(rows) {
  const values=new Map();
  const normalizeContact=value=>{
    const text=String(value||'').trim();
    if(/^[+\d\s().-]+$/.test(text)){
      const digits=text.replace(/\D/g,'');
      if(digits.length>=10)return digits.length===11 && digits[0]==='8' ? '7'+digits.slice(1) : digits;
    }
    return text.toLowerCase();
  };
  const contactOwners=new Map();
  const add=({label,value,meta=''})=>{
    const key=normalizeContact(value);
    if(key && label && !values.has(key))values.set(key,{value,label,meta});
  };
  for(const person of getPeople()){
    const display=personDisplay(person);
    const code=display.uei && display.uei!=='0000' ? display.uei : '';
    const phone=String(person.phones?.[0] || person.phone || '').replace(/\D/g,'');
    const label=[code,display.name].filter(Boolean).join(' ');
    const value=code ? label : phone.length>=10 ? phone : display.name==='Без имени' ? '' : display.name;
    add({value,label,meta:display.phone});
    for(const contact of [...(person.phones||[]),...(person.emails||[])]){
      const key=normalizeContact(contact);
      if(!key)continue;
      if(contactOwners.has(key) && contactOwners.get(key)!==value)contactOwners.set(key,'');
      else if(!contactOwners.has(key))contactOwners.set(key,value);
    }
  }
  for(const row of rows){
    const contact=clientContact(row);
    const label=clientTitle(row);
    const code=String(row.recipientCode||'').trim();
    const actualContacts=[contact,...(row.deliveries||[]).map(attempt=>attempt.recipientContact)].map(normalizeContact);
    // Only collapse into a known contact when a resolved row has the same
    // unique stored contact; never merge different clients by display name.
    const known=row.recipientResolved!==false ? [...new Set(actualContacts.map(key=>contactOwners.get(key)).filter(Boolean))] : [];
    if(!code && known.length===1 && values.has(normalizeContact(known[0])))continue;
    const phone=actualContacts.find(value=>/^\d{10,15}$/.test(value));
    const value=code && row.recipientResolved!==false ? label : phone || (contact!=='—' ? contact : row.recipientResolved!==false ? clientName(row) : '');
    if(label!=='Не определён' || contact!=='—')add({value,label,meta:contact==='—'?'':contact});
  }
  return [{value:'',label:'Все клиенты'},...Array.from(values.values()).sort((a,b)=>a.label.localeCompare(b.label,'ru',{numeric:true}))];
}
function openDeliveryFilters(anchor,state,refresh,eventOptions,rows) {
  const draft={...state};
  const clients=deliveryClientOptions(rows);
  const fields = () => '<div class="form-grid">'
    +(eventOptions ? select({label:'Клиент',name:'client',value:draft.client,options:clients,searchable:true,allowCustom:true,placeholder:'Имя, код или контакт'})
    +select({label:'Уведомление',name:'eventType',value:draft.eventType,options:[{value:'',label:'Все уведомления'},...eventOptions],searchable:true}) : '')
    +select({label:'Канал',name:'channel',value:draft.channel,options:options(CHANNELS,'Все каналы')})
    +select({label:'Статус',name:'status',value:draft.status,options:options(STATUSES,'Все статусы')})
    +(eventOptions ? select({label:'Период',name:'period',value:draft.period,options:[
      {value:'',label:'За всё время'},
      {value:'recent',label:'Последние 30 дней и будущие'},
      {value:'range',label:'Выбрать даты'},
    ]})
    +'<div class="form-grid form-grid--two" data-delivery-filter-date-range'+(draft.period==='range'?'':' hidden')+'>'
    +datePicker({name:'dateFrom',value:draft.dateFrom,placeholder:'С даты',anchored:true,allowClear:true,modalSurface:'app'})
    +datePicker({name:'dateTo',value:draft.dateTo,placeholder:'По дату',anchored:true,allowClear:true,modalSurface:'app'})
    +'</div>' : '')
    +'</div>';
  const popup=mountModal(anchor,modal('<div data-delivery-filter-fields>'+fields()+'</div>'
    +'<p class="form-error" data-delivery-filter-period-error hidden></p>'
    +'<div class="modal-actions" data-people-filter-actions'+(hasDeliveryFilters(draft) ? '' : ' hidden')+'>'
    +button('Сбросить',{variant:'secondary',data:'data-people-filter-action data-delivery-filter-reset'})+'</div>',
    {title:'Фильтр',variant:'x',surface:'app',className:'people-action-popup people-filter-popup'}));
  if(!popup)return;
  const host=popup.querySelector('[data-delivery-filter-fields]');
  const actions=popup.querySelector('[data-people-filter-actions]');
  const error=popup.querySelector('[data-delivery-filter-period-error]');
  initDatePickers(host);
  popup.addEventListener('change',event=>{
    const name=event.target?.name;
    if(!FILTER_KEYS.includes(name))return;
    draft[name]=String(event.target.value||'');
    if(name==='period'){
      if(draft.period!=='range')draft.dateFrom=draft.dateTo='';
      host.innerHTML=fields();
      initDatePickers(host);
    }
    actions.hidden=!hasDeliveryFilters(draft);
    const invalid=Boolean(draft.dateFrom && draft.dateTo && draft.dateFrom>draft.dateTo);
    error.hidden=!invalid;
    error.textContent=invalid?'Начальная дата позже конечной.':'';
    if(invalid)return;
    for(const key of FILTER_KEYS)state[key]=draft[key];
    refresh();
  });
  popup.querySelector('[data-delivery-filter-reset]').addEventListener('click',()=>{
    for(const name of FILTER_KEYS)state[name]=draft[name]='';
    host.innerHTML=fields();
    initDatePickers(host);
    error.hidden=true;error.textContent='';
    actions.hidden=true;refresh();
  });
}

function openDeliverySort(anchor,state,refresh) {
  const markup='<div class="people-action-menu">'+REPORT_SORTS.map(([value,label])=>
    button(label,{variant:'secondary',data:`data-delivery-sort-choice="${value}" aria-pressed="${value===state.sort}"`})).join('')+'</div>';
  const popup=mountModal(anchor,modal(markup,{title:'Сортировка',variant:'x',surface:'app',xRole:'action',className:'people-action-popup people-sort-popup'}));
  popup?.querySelectorAll('[data-delivery-sort-choice]').forEach(control=>control.addEventListener('click',()=>{
    const sort=control.dataset.deliverySortChoice;
    popup.v2Close?.();
    if(sort===state.sort)return;
    state.sort=sort;refresh();
  }));
}

export function openDeliveryReport() {
  const content='<div data-delivery-log>'
    +'<div data-delivery-log-status role="status" aria-live="polite"></div>'
    +'<div data-delivery-log-table data-v2-layer-gesture-ignore style="min-width:0;max-width:100%"></div>'
    +'</div>';
  const layer=mountModal(document.body,modal(content,{title:'Журнал доставки',variant:'q',surface:'app'}));
  if(!layer)return null;
  layer.querySelector('[data-v2-q-header-content]').insertAdjacentHTML('beforeend',deliveryReportQuery());
  const form=layer.querySelector('[data-delivery-log-query]');
  const search=layer.querySelector('[data-delivery-log-search]');
  const filterControl=layer.querySelector('[data-delivery-log-filter]');
  const sortControl=layer.querySelector('[data-delivery-log-sort]');
  const table=layer.querySelector('[data-delivery-log-table]');
  const status=layer.querySelector('[data-delivery-log-status]');
  const state={client:'',eventType:'',period:'',dateFrom:'',dateTo:'',channel:'',status:'',sort:'newest'};
  let eventOptions=null;
  let rows=[], cursor='', request=0, pending=false, changeTimer=0, pageFailed=false;
  const scrollBody=layer.querySelector('[data-v2-q-body]');
  const nearEnd=event=>{
    const scroller=event.currentTarget;
    if(!layer.isConnected || pending || pageFailed || !cursor || scroller.scrollHeight<=scroller.clientHeight)return;
    if(scroller.scrollHeight-scroller.clientHeight-scroller.scrollTop<=88)void load();
  };
  scrollBody?.addEventListener('scroll',nearEnd,{passive:true});

  async function load({reset=false}={}) {
    if(!layer.isConnected || (!reset && (pending || !cursor)))return;
    if(reset){rows=[];cursor='';pageFailed=false;table.replaceChildren();}
    const token=++request;
    const usedCursor=cursor;
    const q=search.value.trim();
    const filters=deliveryReportFilters(state);
    pending=true;
    pageFailed=false;
    if(reset || !rows.length)status.textContent='Загрузка…';
    try {
      const result=await getNotificationDeliveryLog({cursor:usedCursor,q,...filters});
      if(token!==request || !layer.isConnected)return;
      if(!Array.isArray(result?.items))throw new Error('Сервер не вернул журнал доставки.');
      if(Array.isArray(result.eventOptions))eventOptions=result.eventOptions;
      const seen=new Set(rows.map(row=>String(row.id || '')));
      const appended=[];
      for(const row of result.items){
        const id=String(row?.id || '');
        if(!id || seen.has(id))continue;
        seen.add(id);rows.push(row);appended.push(row);
      }
      cursor=typeof result.nextCursor==='string' && result.nextCursor!==usedCursor ? result.nextCursor : '';
      const rail=table.querySelector('[data-stock-mobile-table-scroll]');
      if(rail && !reset){
        // Keep scroll position and the existing header. Only append returned rows.
        if(appended.length){
          const fragment=document.createElement('template');
          fragment.innerHTML=deliveryReportTable(appended);
          rail.querySelector('tbody').append(...fragment.content.querySelectorAll('tbody tr'));
        }
      } else {
        table.innerHTML=rows.length ? deliveryReportTable(rows)
          : emptyState(q || hasDeliveryFilters(state) ? 'Ничего не найдено' : 'Пока нет уведомлений',
            q || hasDeliveryFilters(state) ? 'Измените запрос или фильтр.' : 'Здесь появятся запланированные и отправленные уведомления.');
        if(rows.length){
          syncMobileInlineTableScroll(table,0,0,{columnWidths:REPORT_WIDTHS});
          table.querySelector('[data-stock-mobile-table-scroll]').addEventListener('scroll',nearEnd,{passive:true});
        }
      }
      status.textContent='';
    } catch(error) {
      if(token!==request || !layer.isConnected)return;
      pageFailed=true;
      const message=error.status===404 ? 'Этот сервер пока не поддерживает журнал уведомлений.'
        : error.status===403 ? 'Журнал уведомлений доступен владельцу.'
          : 'Не удалось загрузить журнал.';
      status.innerHTML='<p class="form-error">'+escapeHtml(message)+'</p>'
        +button('Повторить',{data:'data-delivery-log-retry',variant:'secondary'});
      status.querySelector('[data-delivery-log-retry]').addEventListener('click',()=>void load({reset}));
    } finally {
      if(token===request && layer.isConnected)pending=false;
    }
  }

  const refresh=()=>{
    clearTimeout(changeTimer);
    filterControl.setAttribute('aria-pressed',String(hasDeliveryFilters(state)));
    sortControl.setAttribute('aria-pressed',String(state.sort!=='newest'));
    void load({reset:true});
  };
  table.addEventListener('click',event=>{
    const control=event.target.closest('tbody tr')?.querySelector('[data-delivery-log-detail]');
    if(!control)return;
    const row=rows.find(item=>String(item.id)===control.dataset.deliveryLogDetail);
    if(row)openDeliveryDetail(row);
  });
  form.addEventListener('input',()=>{
    clearTimeout(changeTimer);
    ++request;pending=true;
    changeTimer=setTimeout(refresh,250);
  });
  form.addEventListener('submit',event=>{event.preventDefault();refresh();});
  filterControl.addEventListener('click',()=>openDeliveryFilters(filterControl,state,refresh,eventOptions,rows));
  sortControl.addEventListener('click',()=>openDeliverySort(sortControl,state,refresh));
  refresh();
  return layer;
}
