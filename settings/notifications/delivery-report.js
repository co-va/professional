import { getNotificationDeliveryLog } from '../../core/notifications/routing.js';
import { button, dataTable, emptyState, escapeHtml, field, modal, mountModal, select } from '../../ui/ui.js';
import { HISTORY_ICON } from '../../ui/buttons/index.js';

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

const CHANNELS = {PUSH:'Push',TELEGRAM:'Telegram',EMAIL:'Email',SMS:'СМС',IN_APP:'В приложении'};
const STATUSES = {
  pending:'Ожидает отправки', processing:'Отправляется', sent:'Отправлено',
  delivered:'Доставлено', read:'Прочитано', failed:'Ошибка отправки',
  skipped:'Не отправлено', unknown:'Неизвестно',
};
const DATE_FIELDS = [
  ['createdAt','Создано'],['scheduledAt','Запланировано'],['sentAt','Отправлено'],
  ['deliveredAt','Доставлено'],['readAt','Прочитано'],['failedAt','Ошибка'],
];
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

function deliveryDestination(row) {
  const channel=key(row.channel);
  const label=DESTINATION_LABELS[channel] || '—';
  const value=String(row.destination ?? '').trim();
  const masked=['EMAIL','SMS'].includes(channel) && /[*•●…]/.test(value);
  return escapeHtml(label)+(masked ? '<div class="muted">'+escapeHtml(value)+'</div>' : '');
}

function deliveryStatus(row) {
  const status=String(row.status || '').toLowerCase();
  if (status === 'pending' && Date.parse(row.scheduledAt) > Date.now()) return 'Запланировано';
  const text=escapeHtml(STATUSES[status] || 'Неизвестно');
  return status === 'sent' && UNCONFIRMED_CHANNELS.has(key(row.channel)) && !row.deliveredAt && !row.readAt
    ? text+'<div class="muted">Доставка не подтверждена</div>' : text;
}

function renderDeliveryTimes(row) {
  return DATE_FIELDS.flatMap(([field,label])=>{
    if (!row[field]) return [];
    const value = new Date(row[field]);
    if (Number.isNaN(value.getTime())) return [];
    return ['<div>'+escapeHtml(label)+': '+escapeHtml(dateTime.format(value))+'</div>'];
  }).join('') || '—';
}

export function deliveryReportTable(rows = []) {
  const label = value => String(value ?? '').trim() || '—';
  return dataTable({
    caption:'Журнал доставки уведомлений',
    columns:[
      {key:'recipientName',label:'Клиент',render:r=>escapeHtml(label(r.recipientName))},
      {key:'title',label:'Уведомление',render:r=>{
        const title=String(r.title || '').trim(), event=String(r.eventLabel || '').trim();
        return escapeHtml(label(event || title || r.eventType))+(title && event && title !== event
          ? '<div class="muted">'+escapeHtml(title)+'</div>' : '');
      }},
      {key:'channel',label:'Канал',render:r=>escapeHtml(CHANNELS[key(r.channel)] || label(r.channel))},
      {key:'destination',label:'Адресат',render:deliveryDestination},
      {key:'status',label:'Статус',render:deliveryStatus},
      {key:'time',label:'Время',render:renderDeliveryTimes},
      {key:'reason',label:'Причина',render:r=>escapeHtml(label(r.reason))},
    ].map(column=>({...column,sortable:false})),
    rows,
  }).replace('<caption>', '<caption class="sr-only">');
}

function deliveryReportMarkup() {
  return '<div class="form-grid" data-delivery-log>'+
    '<form class="form-grid" data-delivery-log-filters role="search">'+
      field({label:'Поиск',name:'q',type:'search',placeholder:'Клиент или уведомление',maxlength:100})+
      '<div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px">'+
        select({label:'Канал',name:'channel',options:options(CHANNELS,'Все каналы')})+
        select({label:'Статус',name:'status',options:options(STATUSES,'Все статусы')})+
      '</div>'+
    '</form>'+
    '<div data-delivery-log-status role="status" aria-live="polite"></div>'+
    '<div data-delivery-log-table data-v2-layer-gesture-ignore style="min-width:0;max-width:100%"></div>'+
    button('Показать ещё',{data:'data-delivery-log-next hidden',variant:'outline'})+
  '</div>';
}

export function openDeliveryReport() {
  const layer = mountModal(document.body,modal(deliveryReportMarkup(),{title:'Журнал доставки уведомлений',variant:'q'}));
  if (!layer) return null;
  const form = layer.querySelector('[data-delivery-log-filters]');
  const table = layer.querySelector('[data-delivery-log-table]');
  const next = layer.querySelector('[data-delivery-log-next]');
  const status = layer.querySelector('[data-delivery-log-status]');
  let rows = [], cursor = '', request = 0, pending = false, changeTimer = 0;

  async function load({reset = false} = {}) {
    if (!layer.isConnected || (!reset && (pending || !cursor))) return;
    if (reset) {
      rows = [];
      cursor = '';
      table.innerHTML = '';
    }
    const token = ++request;
    const filters = new FormData(form);
    const usedCursor = cursor;
    const q = String(filters.get('q') || '').trim();
    const channel = String(filters.get('channel') || '');
    const filterStatus = String(filters.get('status') || '');
    pending = true;
    next.disabled = true;
    next.hidden = !cursor;
    status.textContent = 'Загрузка…';
    try {
      const result = await getNotificationDeliveryLog({cursor:usedCursor,q,channel,status:filterStatus});
      if (token !== request || !layer.isConnected) return;
      if (!Array.isArray(result?.items)) throw new Error('Сервер не вернул журнал доставки.');
      const seen = new Set(rows.map(row=>String(row.id || '')));
      for (const row of result.items) {
        const id = String(row?.id || '');
        if (!id || seen.has(id)) continue;
        seen.add(id);
        rows.push(row);
      }
      cursor = typeof result.nextCursor === 'string' && result.nextCursor !== usedCursor ? result.nextCursor : '';
      table.innerHTML = rows.length ? deliveryReportTable(rows)
        : emptyState(q || channel || filterStatus ? 'Ничего не найдено' : 'Пока нет уведомлений',
          q || channel || filterStatus ? 'Измените запрос или фильтр.' : 'Здесь появятся запланированные и отправленные уведомления.');
      status.textContent = '';
    } catch {
      if (token !== request || !layer.isConnected) return;
      status.innerHTML = 'Не удалось загрузить журнал. '+button('Повторить',{data:'data-delivery-log-retry',variant:'outline'});
      status.querySelector('[data-delivery-log-retry]')?.addEventListener('click',()=>void load({reset}));
    } finally {
      if (token === request && layer.isConnected) {
        pending = false;
        next.disabled = false;
        next.hidden = !cursor;
      }
    }
  }

  form.addEventListener('input',()=>{
    clearTimeout(changeTimer);
    ++request; pending = true;
    cursor = '';
    next.hidden = true;
    changeTimer = setTimeout(()=>void load({reset:true}),250);
  });
  form.addEventListener('submit',event=>{
    event.preventDefault();
    clearTimeout(changeTimer);
    void load({reset:true});
  });
  next.addEventListener('click',()=>void load());
  void load({reset:true});
  return layer;
}
