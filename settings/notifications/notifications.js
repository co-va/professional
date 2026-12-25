import { settingsSectionHeader, setSettingsDetailOpen } from '../settings.js';
import { compactCheck } from '../../ui/selection/check-list.js';
import {
  getNotificationCatalog,
  getNotificationDeliveryRouting,
  getNotificationRouting,
  saveNotificationDeliveryRouting,
  saveNotificationRouting,
  setAllNotificationsEnabled,
  setNotificationEnabled,
  validateNotificationRouting,
} from '../../core/notifications/routing.js';
import {
  actionBlock,
  button,
  compactButton,
  dataTable,
  emptyState,
  escapeHtml,
  field,
  modal,
  mountModal,
  mountV2ZLayer,
  openNotice,
  page,
  select,
  smallActionButton,
  textareaField,
  v2Section,
  v2ListEntry,
  v2ListEntries,
  v2ZLayer,
  workspaceHeaderContext,
} from '../../ui/ui.js';
import { messageBubble } from '../../ui/chat/index.js';
import { notificationBellButton, deliveryReportButton, openDeliveryReport } from './delivery-report.js';
import { createTableGroupDisclosure, syncTableGroupVisibility } from '../../ui/page/page.js';

const EXTERNAL_CHANNEL_OPTIONS = Object.freeze([
  { value: 'TELEGRAM', label: 'Telegram' },
  { value: 'EMAIL', label: 'Email' },
  { value: '', label: 'Не использовать' },
]);

const ROUTING_MODE_OPTIONS = Object.freeze([
  { value: 'always', label: 'Во все выбранные каналы' },
  { value: 'fallback', label: 'По очереди, если предыдущий не доставлен' },
]);

const PREVIEW_VALUES = Object.freeze({
  date: '18 октября',
  time: '14:30',
  workplace: 'Рабочее пространство',
  amount: '5 000 ₽',
  document: 'Согласие на обработку данных',
  program: 'Программа лояльности',
  investment: 'Инвестиционная программа',
  status: 'Подтверждено',
  person: { name: 'Александр', surname: 'Иванов' },
});

function text(value = '') {
  return String(value ?? '').trim();
}

const BOOKING_REMINDER = 'booking.reminder';
const DEFAULT_BOOKING_REMINDER_MINUTES = Object.freeze([1440, 180, 60]);
const MAX_BOOKING_REMINDERS = 10;
const MAX_REMINDER_MINUTES = 525600;
const REMINDER_UNITS = Object.freeze([
  { value: '1', label: 'Минуты' },
  { value: '60', label: 'Часы' },
  { value: '1440', label: 'Дни' },
]);

function validReminderMinutes(values) {
  return Array.isArray(values) && values.length > 0 && values.length <= MAX_BOOKING_REMINDERS
    && values.every(value => Number.isInteger(value) && value >= 1 && value <= MAX_REMINDER_MINUTES)
    && new Set(values).size === values.length;
}

function reminderMinutesFromDraft(rows) {
  const values = rows.map(([raw, unit]) => {
    const value = Number(raw);
    return String(raw).trim() && Number.isInteger(value) && REMINDER_UNITS.some(item => item.value === unit)
      ? value * Number(unit) : NaN;
  });
  return validReminderMinutes(values) ? values.sort((a, b) => b - a) : null;
}

function reminderRowMarkup(minutes = null) {
  const unit = minutes == null ? 60 : [1440, 60, 1].find(value => minutes % value === 0);
  return `<div data-booking-reminder-row style="display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr) auto;align-items:end;gap:8px">
    ${field({ label: 'За', name: 'reminderAmount', type: 'number', inputmode: 'numeric', min: 1, step: 1, value: minutes == null ? '' : minutes / unit, data: 'aria-label="За сколько до визита"' })}
    ${select({ label: 'Единица', name: 'reminderUnit', value: unit, options: REMINDER_UNITS })}
    ${compactButton({ kind: 'remove', data: 'data-booking-reminder-remove', aria: 'Убрать время напоминания' })}
  </div>`;
}

function timingHeader(label) {
  return `<div class="notification-editor-heading"><strong>${label}</strong>
    ${notificationBellButton('data-notification-timing-toggle aria-expanded="false"','Настройки времени уведомления')}
  </div>`;
}

function bindTimingToggle(form) {
  const toggle = form?.querySelector('[data-notification-timing-toggle]');
  const fields = form?.querySelector('[data-notification-timing-fields]');
  if (!toggle || !fields) return;
  toggle.addEventListener('click',()=>{
    fields.hidden = !fields.hidden;
    toggle.setAttribute('aria-expanded',String(!fields.hidden));
  });
}

function notificationTimingMarkup(event, policy) {
  if (event.type !== BOOKING_REMINDER) {
    const minutes = policy.delayMinutes;
    const unit = minutes > 0 ? [1440,60,1].find(value => minutes % value === 0) : 1;
    return `<div class="form-grid" data-notification-delay>
      ${timingHeader('Когда отправить')}
      <div data-notification-timing-fields hidden><div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px">
        ${field({label:'Через',name:'delayAmount',type:'number',inputmode:'numeric',min:0,step:1,value:minutes/unit,data:'aria-label="Задержка после события"'})}
        ${select({label:'Единица',name:'delayUnit',value:unit,options:REMINDER_UNITS})}
      </div>
      <small class="muted">0 — сразу после события.</small></div>
    </div>`;
  }
  return `<div class="form-grid" data-booking-reminders>
    ${timingHeader('Напоминать до визита')}
    <div data-notification-timing-fields hidden>
      <div class="form-grid" data-booking-reminder-rows>${policy.reminderMinutes.map(reminderRowMarkup).join('')}</div>
      ${compactButton({ kind: 'add', data: 'data-booking-reminder-add', aria: 'Добавить время напоминания' })}
    </div>
  </div>`;
}

function reminderDraft(form) {
  return [...form.querySelectorAll('[data-booking-reminder-row]')].map(row => [
    row.querySelector('[name="reminderAmount"]').value, row.querySelector('[name="reminderUnit"]').value,
  ]);
}

function bindBookingReminders(form, redraw) {
  const host = form?.querySelector('[data-booking-reminders]');
  if (!host) return;
  const rows = host.querySelector('[data-booking-reminder-rows]');
  const add = host.querySelector('[data-booking-reminder-add]');
  const sync = () => {
    add.disabled = rows.childElementCount >= MAX_BOOKING_REMINDERS;
    for (const control of rows.querySelectorAll('[data-booking-reminder-remove]')) {
      control.disabled = rows.childElementCount <= 1;
    }
  };
  host.addEventListener('click', event => {
    const addControl = event.target.closest('[data-booking-reminder-add]');
    const removeControl = event.target.closest('[data-booking-reminder-remove]');
    if (addControl && rows.childElementCount < MAX_BOOKING_REMINDERS) {
      rows.insertAdjacentHTML('beforeend', reminderRowMarkup());
      rows.lastElementChild.querySelector('[name="reminderAmount"]').focus();
    } else if (removeControl && rows.childElementCount > 1) {
      removeControl.closest('[data-booking-reminder-row]').remove();
      add.focus();
    } else return;
    sync();
    redraw();
  });
  sync();
  return values => { rows.innerHTML = values.map(reminderRowMarkup).join(''); sync(); };
}

function normalizeDelayMinutes(value) {
  return Number.isInteger(value) && value >= 0 && value <= MAX_REMINDER_MINUTES ? value : null;
}

function timingPatch(form, current, event) {
  if (event.type !== BOOKING_REMINDER) {
    const raw = String(new FormData(form).get('delayAmount') ?? '').trim();
    const unit = String(new FormData(form).get('delayUnit') ?? '');
    const amount = Number(raw);
    const delayMinutes = raw && Number.isInteger(amount) && REMINDER_UNITS.some(item => item.value === unit)
      ? normalizeDelayMinutes(amount * Number(unit)) : null;
    if (delayMinutes === null) throw new Error('Укажите целую задержку от 0 до 365 дней.');
    return delayMinutes !== current.delayMinutes ? { delayMinutes } : {};
  }
  const reminderMinutes = reminderMinutesFromDraft(reminderDraft(form));
  if (!reminderMinutes) throw new Error('Укажите разные интервалы: от 1 минуты до 365 дней.');
  return reminderMinutes.join(',') !== current.reminderMinutes.join(',') ? { reminderMinutes } : {};
}

async function saveEditorPolicy(event, values, schedule) {
  const saved = await saveNotificationRouting(event.type, { ...values, ...schedule });
  if (schedule.reminderMinutes && (!validReminderMinutes(saved?.reminderMinutes)
    || [...saved.reminderMinutes].sort((a, b) => b - a).join(',') !== schedule.reminderMinutes.join(','))) {
    throw new Error('Сервер не подтвердил сохранение времени напоминаний.');
  }
  if (schedule.delayMinutes !== undefined && saved?.delayMinutes !== schedule.delayMinutes) {
    throw new Error('Сервер не подтвердил сохранение задержки уведомления.');
  }
  return saved;
}

function policyFor(routing, event) {
  const source = Array.isArray(routing) ? routing.find((item) => item?.eventType === event.type) : null;
  return {
    enabled: source?.enabled === true,
    delayMinutes: normalizeDelayMinutes(source?.delayMinutes) ?? 0,
    reminderMinutes: validReminderMinutes(source?.reminderMinutes)
      ? [...source.reminderMinutes].sort((a, b) => b - a) : [...DEFAULT_BOOKING_REMINDER_MINUTES],
    titleTemplate: text(source?.titleTemplate) || text(event.defaultTitle) || event.title,
    bodyTemplate: text(source?.bodyTemplate) || text(event.defaultBody),
  };
}

function externalChannelValues(policy = {}) {
  const values = [];
  for (const value of Array.isArray(policy.channels) ? policy.channels : []) {
    const channel = String(value || '').trim().toUpperCase();
    if (!['TELEGRAM', 'EMAIL'].includes(channel) || values.includes(channel)) continue;
    values.push(channel);
  }
  while (values.length < 2) values.push('');
  return values.slice(0, 2);
}

function selectedExternalChannels(form) {
  const data = new FormData(form);
  const values = ['channel1', 'channel2']
    .map((name) => String(data.get(name) || '').trim().toUpperCase())
    .filter((value) => ['TELEGRAM', 'EMAIL'].includes(value));
  return [...new Set(values)];
}

function openPushInfo() {
  const content = '<div class="modal-title"><h2>Push</h2><p>Push отправляется всегда отдельно. Порядок доставки применяется только к Telegram и Email. «Во все выбранные каналы» — отправка в оба выбранных канала. «По очереди» — следующий канал используется, если предыдущий не доставил сообщение.</p></div>';
  return mountModal(document.body, modal(content, {
    title: 'О Push',
    variant: 's',
    surface: 'app',
  }));
}

function deliveryFields(policy = {}, { desktop = false } = {}) {
  const channels = externalChannelValues(policy);
  const modeOptions = desktop ? ROUTING_MODE_OPTIONS.map(option => option.value === 'fallback' ? {...option,label:'По очереди'} : option) : ROUTING_MODE_OPTIONS;
  const pushInfo = desktop ? '' : `<div class="field-inline-label"><span>Push — всегда</span>${smallActionButton({
    icon: 'info', data: 'data-notification-push-info', aria: 'О Push',
  })}</div>`;
  return `${pushInfo}
    ${select({label:'Порядок отправки',name:'mode',value:policy?.mode === 'fallback'?'fallback':'always',options:modeOptions,className:desktop?'settings-delivery-mode':''})}
    ${select({label:'Канал 1',name:'channel1',value:channels[0],options:EXTERNAL_CHANNEL_OPTIONS})}
    ${select({label:'Канал 2',name:'channel2',value:channels[1],options:EXTERNAL_CHANNEL_OPTIONS})}`;
}

function deliveryDraft(form) {
  const data = new FormData(form);
  return {mode:data.get('mode') === 'fallback'?'fallback':'always',channels:['PUSH',...selectedExternalChannels(form)]};
}

export async function renderDeliveryCard(host) {
  const card = host.closest('.settings-notification-card');
  const save = card?.querySelector('[data-notification-card-save]');
  if (!save) return;
  const info = card.querySelector('[data-notification-card-info]');
  if (info) info.onclick = openPushInfo;
  save.hidden = true;
  let policy;
  try { policy = await getNotificationDeliveryRouting(); }
  catch (error) {
    if (host.isConnected) host.innerHTML=emptyState('Настройки недоступны',error?.message||'Не удалось загрузить настройки доставки.');
    return;
  }
  if (!host.isConnected) return;
  const draw = current => {
    host.innerHTML = `<form id="settings-notification-delivery-form" class="form-grid settings-notification-delivery-form" data-notification-delivery-form>
      ${deliveryFields(current,{desktop:true})}
      <div class="muted" data-notification-delivery-status aria-live="polite"></div>
    </form>`;
    const form = host.querySelector('form');
    const status = form.querySelector('[data-notification-delivery-status]');
    const baseline = JSON.stringify(deliveryDraft(form));
    let busy = false;
    const sync = () => {
      save.hidden = JSON.stringify(deliveryDraft(form)) === baseline;
      save.disabled = busy;
      form.querySelectorAll('button').forEach(control=>{control.disabled=busy;});
    };
    form.addEventListener('input',sync);
    form.addEventListener('change',sync);
    form.addEventListener('submit',async event=>{
      event.preventDefault();
      const draft=deliveryDraft(form);
      if(busy || JSON.stringify(draft)===baseline)return;
      busy=true;sync();status.textContent='Сохраняем…';
      try {
        const saved=await saveNotificationDeliveryRouting(draft);
        if(host.isConnected)draw(saved);
      } catch(error) {
        status.textContent=error?.message||'Не удалось сохранить настройки доставки';
      } finally {
        busy=false;
        if(form.isConnected)sync();
      }
    });
    sync();
  };
  draw(policy);
}

export async function openDeliverySettings() {
  let policy;
  try { policy = await getNotificationDeliveryRouting(); }
  catch (error) {
    openNotice({title:'Настройки недоступны',message:error?.message||'Не удалось загрузить настройки доставки.'});
    return null;
  }
  const body = `<div data-notification-delivery-settings>
    <form class="form-grid" data-notification-delivery-form>
      ${deliveryFields(policy)}
      <div class="muted" data-notification-delivery-status aria-live="polite"></div>
      ${button('Сохранить', { type: 'submit' })}
    </form>
  </div>`;
  const layer = mountModal(document.body, modal(body, {
    title: 'Настройки уведомлений',
    variant: 'x',
    className: 'modal--form-sheet',
  }));
  if (!layer) return null;

  layer.querySelector('[data-notification-push-info]')?.addEventListener('click', openPushInfo);
  const form = layer.querySelector('[data-notification-delivery-form]');
  form?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const status = layer.querySelector('[data-notification-delivery-status]');
    const submit = form.querySelector('button[type="submit"]');
    if (submit) submit.disabled = true;
    if (status) status.textContent = 'Сохраняем…';
    try {
      await saveNotificationDeliveryRouting(deliveryDraft(form));
      layer.v2Close?.();
    } catch (error) {
      if (submit) submit.disabled = false;
      if (status) status.textContent = error instanceof Error ? error.message : 'Не удалось сохранить';
    }
  });
  return layer;
}

function renderTemplate(template, values = PREVIEW_VALUES) {
  return String(template || '').replace(/\{\{\s*([\w.]+)\s*\}\}/g, (_match, path) => {
    const value = String(path || '').split('.').reduce((current, key) => current && typeof current === 'object' ? current[key] : '', values);
    return String(value ?? '');
  });
}

function previewMarkup(titleTemplate, bodyTemplate) {
  const title = renderTemplate(titleTemplate);
  const body = renderTemplate(bodyTemplate);
  return `<div data-notification-preview>${messageBubble({
    direction: 'outbound',
    body: [title, body].filter(Boolean).join('\n\n'),
  }, { viewer: 'profile' })}</div>`;
}

function editorSignature(form) {
  if (!form) return '';
  const data = new FormData(form);
  return JSON.stringify([
    String(data.get('titleTemplate') || ''),
    String(data.get('bodyTemplate') || ''),
    reminderDraft(form),
    String(data.get('delayAmount') ?? ''),
    String(data.get('delayUnit') ?? ''),
  ]);
}

function editorMarkup(event, current) {
  return `${workspaceHeaderContext({ title: event.title })}
    ${v2Section('Предпросмотр', previewMarkup(current.titleTemplate, current.bodyTemplate))}
    ${v2Section('Сообщение', `
      <form class="form-grid" data-notification-policy-form>
        ${field({ label: 'Заголовок сообщения', name: 'titleTemplate', value: current.titleTemplate, required: true })}
        ${textareaField({ label: 'Текст сообщения', name: 'bodyTemplate', value: current.bodyTemplate, rows: 7, required: true })}
        ${notificationVariableMarkup(event)}
        ${notificationTimingMarkup(event, current)}
        <div class="muted" data-notification-editor-status aria-live="polite"></div>
        ${actionBlock(button('Сохранить',{type:'submit',data:'data-notification-mobile-save hidden',aria:'Сохранить сообщение'}),{className:'notification-mobile-save-actions'})}
      </form>
    `)}`;
}

function openEditor(root, routing, event) {
  const current = policyFor(routing, event);
  const layer = mountV2ZLayer(root, v2ZLayer(editorMarkup(event, current), { className: 'notification-editor-z' }), { stack: true });
  if (!layer) return null;

  const form = layer.querySelector('[data-notification-policy-form]');
  const preview = layer.querySelector('[data-notification-preview]');
  const save = layer.querySelector('[data-notification-mobile-save]');
  const actions = save?.closest('.modal-actions');
  const status = layer.querySelector('[data-notification-editor-status]');
  const initial = editorSignature(form);
  let busy = false;

  const redraw = () => {
    if (!form) return;
    const data = new FormData(form);
    if (preview) {
      preview.innerHTML = messageBubble({
        direction: 'outbound',
        body: [
          renderTemplate(data.get('titleTemplate')),
          renderTemplate(data.get('bodyTemplate')),
        ].filter(Boolean).join('\n\n'),
      }, { viewer: 'profile' });
    }
    const dirty = editorSignature(form) !== initial;
    if (actions) actions.hidden = !dirty;
    if (save) {save.hidden = !dirty; save.disabled = busy;}
  };

  bindTimingToggle(form);
  bindBookingReminders(form, redraw);
  form?.addEventListener('input', redraw);
  if(form) bindNotificationVariables(form, redraw);
  form?.addEventListener('submit', async (submitEvent) => {
    submitEvent.preventDefault();
    if (!form || busy || editorSignature(form) === initial) return;
    busy = true;
    redraw();
    if (status) status.textContent = 'Сохраняем…';
    const data = new FormData(form);
    try {
      await saveEditorPolicy(event, {
        titleTemplate: data.get('titleTemplate'),
        bodyTemplate: data.get('bodyTemplate'),
      }, timingPatch(form, current, event));
      layer.v2Close?.();
      await render(root);
    } catch (error) {
      busy = false;
      if (status) status.textContent = error instanceof Error ? error.message : 'Не удалось сохранить сообщение';
      redraw();
    }
  });
  redraw();
  return layer;
}


const VARIABLE_LABELS = Object.freeze({
  date:'Дата', time:'Время', workplace:'Рабочее пространство', amount:'Сумма',
  document:'Название документа', program:'Название программы лояльности',
  investment:'Название инвестиции', status:'Статус участия',
  'person.name':'Имя клиента', 'person.surname':'Фамилия клиента',
});

function notificationVariableMarkup(event) {
  const variables=Array.isArray(event.variables)?event.variables:[];
  return variables.length?`<div class="notification-variables"><small>Подставить данные в заголовок или текст</small><div class="notification-variable-chips">${variables.map(key=>`<button type="button" class="settings-outline-action ui-button" data-notification-variable="${escapeHtml(key)}" title="${escapeHtml('{{'+key+'}}')}">${escapeHtml(VARIABLE_LABELS[key]||key)}</button>`).join('')}</div><small>Выберите поле и нажмите нужную переменную. При отправке она заменится фактическими данными.</small></div>`:'';
}

function bindNotificationVariables(form, redraw) {
  const title=form.elements.titleTemplate;
  const body=form.elements.bodyTemplate;
  let active=body;
  [title,body].forEach(input=>input.addEventListener('focus',()=>{active=input;}));
  form.querySelectorAll('[data-notification-variable]').forEach(control=>{
    control.addEventListener('pointerdown',event=>event.preventDefault());
    control.addEventListener('click',()=>{
      const token='{{'+control.dataset.notificationVariable+'}}';
      const start=active.selectionStart??active.value.length,end=active.selectionEnd??start;
      active.setRangeText(token,start,end,'end');
      active.focus({preventScroll:true});
      redraw();
    });
  });
}

function desktopGroups(catalog) {
  const groups = new Map(['Запись','Финансы','Лояльность','Документы и согласия'].map(name=>[name,[]]));
  for (const event of catalog) {
    const type = String(event.type || '');
    const name = /^(loyalty|personal-account|investment|deposit)\./.test(type)
      ? 'Лояльность' : text(event.group) || 'Другие';
    if (!groups.has(name)) groups.set(name,[]);
    groups.get(name).push(event);
  }
  return [...groups].filter(([,events])=>events.length);
}

function desktopRow(event, routing) {
  const type = escapeHtml(event.type);
  const policy = policyFor(routing,event);
  return `<div class="notification-desktop-item" data-notification-item="${type}">
    <div class="notification-desktop-row">
      ${compactCheck({checked:policy.enabled,data:'data-notification-enabled="'+type+'"',aria:'Отправлять: '+event.title})}
      ${v2ListEntry({title:event.title,subtitle:event.description||'',omitEmptySubtitle:true,initial:'',className:'notification-desktop-entry',data:'data-notification-open="'+type+'" aria-expanded="false"',aria:'Редактировать: '+event.title})}
    </div>
    <div class="notification-desktop-editor" data-notification-editor="${type}" hidden></div>
  </div>`;
}

function desktopCatalogMarkup(catalog,routing,{groupedTable=false}={}) {
  const groups=desktopGroups(catalog);
  const editors=groupedTable
    ? '<div class="settings-notification-grouped">'+dataTable({
      caption:'Уведомления',columns:[{key:'event',label:'Уведомление',sortable:false,render:event=>desktopRow(event,routing)}],
      sections:groups.map(([label,rows])=>({label,rows})),
    })+'</div>'
    : groups.map(([group,events])=>`<section class="notification-desktop-group"><h3>${escapeHtml(group)}</h3>${v2ListEntries(events.map(event=>desktopRow(event,routing)))}</section>`).join('');

  return `<div class="notification-desktop-master">${compactCheck({label:'Сервисные уведомления',checked:allEventsEnabled(catalog,routing),data:'data-notification-service-enabled',aria:'Все сервисные уведомления'})}</div>
    <div class="muted" data-notification-catalog-status aria-live="polite"></div>
    ${editors}`;
}

function desktopEditor(panel,event,routing,close) {
  const current=policyFor(routing,event);
  panel.innerHTML=`<form class="form-grid" data-notification-policy-form>
    <div class="notification-editor-heading"><strong>${escapeHtml(event.title)}</strong><div class="notification-editor-actions">
      ${button('Сохранить',{type:'submit',className:'settings-h-action',data:'data-notification-editor-save hidden'})}
      ${compactButton({kind:'remove',className:'settings-detail-close',data:'data-notification-editor-close',aria:'Закрыть редактор'})}
    </div></div>
    <div class="notification-editor-columns"><div class="form-grid">
      ${field({label:'Заголовок',name:'titleTemplate',value:current.titleTemplate,required:true})}
      ${textareaField({label:'Текст',name:'bodyTemplate',value:current.bodyTemplate,rows:5,required:true})}
      ${notificationVariableMarkup(event)}
      ${notificationTimingMarkup(event, current)}
      <div class="muted" data-notification-editor-status aria-live="polite"></div>
    </div><div class="notification-editor-preview"><strong>Предпросмотр</strong><small>Пример сообщения</small>${previewMarkup(current.titleTemplate,current.bodyTemplate)}</div></div>
  </form>`;
  const form=panel.querySelector('form');
  const title=form.elements.titleTemplate;
  const body=form.elements.bodyTemplate;
  const save=form.querySelector('[data-notification-editor-save]');
  const preview=form.querySelector('[data-notification-preview]');
  const status=form.querySelector('[data-notification-editor-status]');
  let baseline=editorSignature(form),busy=false;
  const redraw=()=>{
    preview.innerHTML=messageBubble({direction:'outbound',body:[renderTemplate(title.value),renderTemplate(body.value)].filter(Boolean).join('\n\n')},{viewer:'profile'});
    save.hidden=editorSignature(form)===baseline;
    save.disabled=busy;
  };
  bindTimingToggle(form);
  const resetReminders=bindBookingReminders(form,redraw);
  form.addEventListener('input',redraw);
  bindNotificationVariables(form,redraw);
  form.querySelector('[data-notification-editor-close]').addEventListener('click',close);
  form.addEventListener('submit',async e=>{
    e.preventDefault();
    if(busy||editorSignature(form)===baseline)return;
    busy=true;redraw();status.textContent='Сохраняем…';
    try {
      const saved=await saveEditorPolicy(event,{titleTemplate:title.value,bodyTemplate:body.value},timingPatch(form,current,event));
      const index=routing.findIndex(item=>item?.eventType===event.type);
      if(index>=0)routing[index]=saved;else routing.push(saved);
      title.value=saved?.titleTemplate??title.value;
      body.value=saved?.bodyTemplate??body.value;
      if (validReminderMinutes(saved?.reminderMinutes)) {
        current.reminderMinutes=[...saved.reminderMinutes].sort((a,b)=>b-a);
        resetReminders?.(current.reminderMinutes);
      }
      if (normalizeDelayMinutes(saved?.delayMinutes) !== null) current.delayMinutes=saved.delayMinutes;
      baseline=editorSignature(form);status.textContent='';
    } catch(error) {status.textContent=error?.message||'Не удалось сохранить сообщение';}
    finally {busy=false;redraw();}
  });
  redraw();
}

function bindNotificationGroups(host) {
  const table=host.querySelector('.settings-notification-grouped table');
  if (!table) return;
  const entries=[...table.querySelectorAll('tr[data-table-group-level]')].map((tr,index)=>{
    const cell=tr.cells[0];
    const {details}=createTableGroupDisclosure(cell.ownerDocument,{label:cell.textContent,open:true});
    cell.replaceChildren(details);
    const leaves=[...table.tBodies[index].rows].filter(row=>row.firstElementChild?.matches('td[data-table-column="event"]'));
    return {details,tr,leaves,ancestors:[]};
  });
  const sync=()=>syncTableGroupVisibility(entries);
  for (const {details} of entries) details.addEventListener('toggle',sync);
  sync();
}

function bindDesktopEditors(root,host,catalog,routing) {
  const buttons=[...host.querySelectorAll('[data-notification-open]')];
  const closeAll=except=>{
    for(const control of buttons){
      if(control===except)continue;
      const panel=control.closest('[data-notification-item]')?.querySelector('[data-notification-editor]');
      if(panel)panel.hidden=true;
      control.setAttribute('aria-expanded','false');
    }
  };
  root.closest('[data-settings-panel="notifications"]')?.addEventListener('settings-detail-closed',()=>closeAll());
  for(const control of buttons) control.addEventListener('click',()=>{
    const panel=control.closest('[data-notification-item]')?.querySelector('[data-notification-editor]');
    const event=catalog.find(item=>item.type===control.dataset.notificationOpen);
    if(!panel||!event)return;
    const show=panel.hidden;
    closeAll();
    if(!show)return;
    if(!panel.firstElementChild) desktopEditor(panel,event,routing,()=>{panel.hidden=true;control.setAttribute('aria-expanded','false');control.focus({preventScroll:true});});
    panel.hidden=false;control.setAttribute('aria-expanded','true');
  });
}

function groupedEvents(catalog = []) {
  return new Map(desktopGroups(Array.isArray(catalog)?catalog:[]));
}

function eventRow(event, policy) {
  return `<div class="app-notification-row" data-notification-row="${escapeHtml(event.type)}">
    ${compactCheck({checked: policy.enabled, data: `data-notification-enabled="${escapeHtml(event.type)}"`, aria: 'Отправлять: ' + event.title})}
    <span data-notification-open="${escapeHtml(event.type)}" role="button" tabindex="0" aria-label="Редактировать: ${escapeHtml(event.title)}">
      <strong>${escapeHtml(event.title)}</strong>
      ${event.description ? `<small>${escapeHtml(event.description)}</small>` : ''}
    </span>
  </div>`;
}

function allEventsEnabled(catalog, routing) {
  return catalog.length > 0 && catalog.every((event) => policyFor(routing, event).enabled);
}

function serviceControlMarkup(catalog, routing) {
  return `<div class="notification-mobile-master">${compactCheck({label:'Сервисные уведомления',checked:allEventsEnabled(catalog,routing),data:'data-notification-service-enabled',aria:'Все сервисные уведомления'})}</div>`;
}

function catalogMarkup(catalog, routing) {
  return [...groupedEvents(catalog).entries()].map(([group, events]) => v2Section(
    group,
    `<div class="app-notification-list">${events.map((event) => eventRow(event, policyFor(routing, event))).join('')}</div>`,
  )).join('');
}

function replaceRouting(routing, saved) {
  routing.splice(0, routing.length, ...(Array.isArray(saved) ? saved : []));
}

function bindCatalog(root, host, catalog, routing, {desktop=false}={}) {
  const byType = new Map(catalog.map((event) => [event.type, event]));
  const serviceToggle = host.querySelector('[data-notification-service-enabled]');
  const eventToggles = [...host.querySelectorAll('[data-notification-enabled]')];

  const catalogStatus=host.querySelector('[data-notification-catalog-status]');
  const setCatalogStatus = message => {
    if (!catalogStatus) return;
    catalogStatus.textContent=message;
    if (!desktop) catalogStatus.hidden=!message;
  };
  let saving=false;
  const lock=value=>{saving=value;if(serviceToggle)serviceToggle.disabled=value;eventToggles.forEach(checkbox=>{checkbox.disabled=value;});};
  const syncServiceState = () => {
    if (serviceToggle) {
      serviceToggle.checked = allEventsEnabled(catalog, routing);
      serviceToggle.indeterminate = !serviceToggle.checked && catalog.some(event=>policyFor(routing,event).enabled);
    }
  };
  syncServiceState();

  serviceToggle?.addEventListener('change', async () => {
    if(saving)return;
    const requested = serviceToggle.checked;
    lock(true);setCatalogStatus('');
    try {
      const saved = await setAllNotificationsEnabled(requested,catalog.map(event=>event.type));
      replaceRouting(routing, saved);
      eventToggles.forEach((checkbox) => {
        const type = checkbox.dataset.notificationEnabled || '';
        checkbox.checked = routing.find((item) => item?.eventType === type)?.enabled === true;
      });
      syncServiceState();
    } catch (error) {
      syncServiceState();
      setCatalogStatus(error?.message||'Не удалось изменить уведомления');
    } finally {lock(false);}
  });

  eventToggles.forEach((checkbox) => {
    checkbox.addEventListener('click', (event) => event.stopPropagation());
    checkbox.addEventListener('change', async () => {
      if(saving)return;
      const type = checkbox.dataset.notificationEnabled || '';
      const previous = !checkbox.checked;
      lock(true);setCatalogStatus('');
      try {
        const saved = await setNotificationEnabled(type, checkbox.checked);
        const index = routing.findIndex((item) => item?.eventType === type);
        if (index >= 0) routing[index] = saved;
        else routing.push(saved);
        checkbox.checked = saved?.enabled === true;
        syncServiceState();
      } catch (error) {
        checkbox.checked = previous;
        setCatalogStatus(error?.message||'Не удалось изменить уведомление');
      } finally {lock(false);}
    });
  });

  if(desktop){
    bindNotificationGroups(host);
    bindDesktopEditors(root,host,catalog,routing);
    return;
  }
  const open = (node) => {
    const event = byType.get(node.dataset.notificationOpen || '');
    if (event) openEditor(root, routing, event);
  };
  host.querySelectorAll('[data-notification-open]').forEach((node) => {
    node.addEventListener('click', () => open(node));
    node.addEventListener('keydown', (event) => {
      if (!['Enter', ' '].includes(event.key)) return;
      event.preventDefault();
      open(node);
    });
  });
}

export async function render(root) {
  const desktop=root.hasAttribute('data-settings-embedded');
  root.innerHTML = page([
    desktop?'':settingsSectionHeader(root,{
      title: 'Уведомления',
      v: {
        data: 'data-notification-delivery-settings-open',
        aria: 'Настройки доставки уведомлений',
      },
    },[{label:'Доставка',data:'data-notification-delivery-settings-open',aria:'Настройки доставки уведомлений'}]),
    desktop?'':actionBlock(deliveryReportButton(),{className:'notification-mobile-report-action'}),
    '<div data-notification-routing></div>',
  ]);
  root.querySelector('[data-notification-delivery-report]')?.addEventListener('click', openDeliveryReport);
  root.querySelector('[data-notification-delivery-settings-open]')?.addEventListener('click', () => void openDeliverySettings());

  const host = root.querySelector('[data-notification-routing]');
  if (host) host.innerHTML = emptyState('Загрузка', 'Загружаем уведомления.');

  try {
    const [catalog, routing] = await Promise.all([
      getNotificationCatalog(),
      getNotificationRouting(),
    ]);
    if (!host) return;
    validateNotificationRouting(catalog,routing);
    host.innerHTML = desktop?desktopCatalogMarkup(catalog,routing,{groupedTable:Boolean(root.closest('[data-v2-settings-h],[data-chat-notifications]'))}):`${serviceControlMarkup(catalog, routing)}<div class="muted" data-notification-catalog-status aria-live="polite" hidden></div>${catalogMarkup(catalog, routing)}`;
    bindCatalog(root, host, catalog, routing,{desktop});
  } catch (error) {
    if (host) host.innerHTML = emptyState('Настройки недоступны', error instanceof Error ? error.message : 'Не удалось загрузить уведомления.');
  }
}

/** Existing settings editor, moved into the Chat H surface. */
export function renderChatNotificationSettings(root) {
  root.innerHTML = '<div class="settings-overview settings-overview--mobile"><section class="settings-overview-card settings-notification-card" data-settings-section-owner="notifications"><div class="settings-inline-heading settings-notification-card-heading"><button type="button" class="settings-notification-title" data-settings-tile="notifications" aria-expanded="false" aria-controls="settings-panel-notifications"><span>Уведомления</span><span class="settings-notification-chevron" aria-hidden="true">⌄</span></button><div class="settings-notification-card-actions">'+button('Сохранить',{type:'submit',className:'settings-h-action',data:'data-notification-card-save form="settings-notification-delivery-form" hidden'})+deliveryReportButton()+compactButton({kind:'info',data:'data-notification-card-info',aria:'О доставке уведомлений'})+'</div></div><div data-notification-delivery-card></div><section id="settings-panel-notifications" class="settings-notification-inline-detail" data-settings-panel="notifications" data-settings-detail data-settings-section-owner="notifications" hidden><div data-settings-embedded></div></section></section></div>';
  const card=root.querySelector('.settings-notification-card');
  const panel=card.querySelector('[data-settings-panel]');
  const detail=panel.querySelector('[data-settings-embedded]');
  let mounted=false,pending=false;
  async function toggle() {
    const show=panel.hidden;
    setSettingsDetailOpen(panel,show);
    if(!show||mounted||pending)return;
    pending=true;
    detail.innerHTML=emptyState('Загрузка','Загружаем настройки.');
    try { await render(detail);mounted=true; }
    finally { pending=false; }
  }
  card.querySelector('[data-settings-tile]').addEventListener('click',()=>void toggle());
  card.addEventListener('click',event=>{
    if(event.target.closest('button,input,select,textarea,label,[data-settings-detail],[data-notification-delivery-status]'))return;
    void toggle();
  });
  card.querySelector('[data-notification-delivery-report]').addEventListener('click',openDeliveryReport);
  const host=card.querySelector('[data-notification-delivery-card]');
  host.innerHTML=emptyState('Загрузка','Загружаем настройки доставки.');
  void renderDeliveryCard(host);
}
