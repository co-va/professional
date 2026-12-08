import { ALL_WORKPLACES_ID, escapeHtml, v2ListEntries, v2ListEntry, shortDate, dataTable } from '../ui/ui.js';
import { bindDataTableSections } from '../ui/page/page.js';
import { indexActiveDDSMovementsBySource } from '../core/finance/read.js';
import { isV2DesktopWorkspace } from '../ui/v2/geometry.js';
import { getEvents } from '../core/event/index.js';
import { getWorkplaces } from '../core/workplace-time.js';
import { personDisplay } from '../core/people/presentation.js';
import { getRecordPaymentState } from '../core/finance/index.js';
import { getRecordsInRange } from '../core/record/index.js';
import { isRecordCompletedSide, recordActivityTime, recordAppointmentTime, recordListStatusClass } from '../core/record/index.js';
import { recordCriteria } from './record-criteria.js';

let recordViewModulePromise = null;
function loadRecordViewModule() {
  recordViewModulePromise ||= import('../core/records/view.js');
  return recordViewModulePromise;
}

function formatMoney(value = 0) {
  const amount = Math.max(0, Number(value) || 0);
  return `${new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 }).format(amount).replaceAll('\u00a0', ' ')} ₽`;
}

function personName(person = {}, fallback = 'Человек') {
  return [person?.name, person?.surname].filter(Boolean).join(' ').trim() || fallback;
}

function workplaceName(workplaces, workplaceId) {
  const workplace = workplaces.find((item) => String(item?.key || '') === String(workplaceId || ''));
  return workplace?.name || 'Рабочее место';
}

function recordZone(record, workplaces) {
  const workplace = workplaces.find((item) => String(item?.key || '') === String(record?.workplaceId || ''));
  return String(workplace?.timeZone || '');
}

function recordPresentation(record, workplaces) {
  return { workplace: workplaceName(workplaces, record?.workplaceId), person: record?.person || {} };
}

function paymentFor(record, movements = null) {
  const state = getRecordPaymentState(record, { movements });
  const imported = !state.hasPayments && record.historicalTransfer
    ? String(record.historicalPaymentStatus || '') : '';
  return {
    paid: Boolean(state.fullyPaid || imported === 'Оплачено'),
    activity: state.fullyPaid ? state.latestPayment : null,
    total: state.planTotal,
    imported,
  };
}

function recordId(record) {
  return String(record?.id || record?.sourceId || '');
}

function recordEntry(record, workplaces, { focus = false, paid = false, amountDue = 0, imported = '' } = {}) {
  const presentation = recordPresentation(record, workplaces);
  const name = personName(presentation.person, 'Человек');
  const code = personDisplay(presentation.person).uei;
  const classes = [recordListStatusClass(record, { paid }), focus ? 'journal-list-focus' : ''].filter(Boolean).join(' ');
  const id = recordId(record);
  return v2ListEntry({
    overline: presentation.workplace,
    fullWidthOverline: true,
    title: name,
    titlePrefix: code,
    subtitle: record?.person?.phone || '',
    rightTop: [shortDate(record?.date), String(record?.from || '')].filter(Boolean).join(' · '),
    rightBottom: imported || formatMoney(amountDue),
    interactive: Boolean(id),
    data: id ? `data-journal-list-record="${escapeHtml(id)}"` : '',
    aria: id ? `Открыть запись ${[code, name].filter(Boolean).join(' ')}` : '',
    className: classes,
    initial: (name || '?').slice(0, 1).toUpperCase(),
  });
}

function scrollToCurrentRecord(root) {
  requestAnimationFrame(() => {
    const node = root.querySelector('.journal-list-focus');
    if (!node) { root.scrollTop = root.scrollHeight; return; }
    root.scrollTop += node.getBoundingClientRect().top - root.getBoundingClientRect().top;
  });
}

function bindRecordClicks(root, records) {
  if (typeof root?.querySelectorAll !== 'function') return;
  const byId = new Map(records.map((record) => [recordId(record), record]).filter(([id]) => Boolean(id)));
  root.querySelectorAll('[data-journal-list-record]').forEach((node) => node.addEventListener('click', async () => {
    const record = byId.get(String(node.dataset.journalListRecord || ''));
    if (!record) return;
    const { openRecordView } = await loadRecordViewModule();
    openRecordView(record, { presentation: 'q', allowPersonHistory: true });
  }));
}

// Match User: use the saved event color as a pale full-card tint.
function eventFill(event) {
  const saved = String(event.color || '').trim();
  const color = /^#[0-9a-f]{6}$/i.test(saved) ? saved : '#777A7D';
  const fill = '#' + [1, 3, 5].map(offset => Math.round(
    255 - (255 - parseInt(color.slice(offset, offset + 2), 16)) * 0.27,
  ).toString(16).padStart(2, '0')).join('');
  return fill === '#ffffff' ? '#f3f3f3' : fill;
}

const eventTitle = event => String(event.title || '').trim() || 'Событие';
const eventTime = event => [event.from, event.to].filter(Boolean).join('–');
const eventActionData = event => `data-journal-list-event="${escapeHtml(event.id)}"`;

function eventEntry(event, focus) {
  return v2ListEntry({
    overline: 'Событие',
    title: eventTitle(event),
    subtitle: event.description,
    omitEmptySubtitle: true,
    rightTop: shortDate(event.date),
    rightBottom: eventTime(event),
    fillColor: eventFill(event),
    className: 'journal-list-event' + (focus ? ' journal-list-focus' : ''),
    data: eventActionData(event),
    aria: `Открыть событие ${eventTitle(event)}`,
  });
}

function bindListClicks(root, items, rerender, desktop) {
  bindRecordClicks(root, items.filter(item => item.kind === 'record').map(item => item.value));
  root.querySelectorAll('[data-journal-list-event]').forEach(node => node.addEventListener('click', async () => {
    const { openEventView } = await import('./event-view.js');
    if (node.isConnected) openEventView(node.dataset.journalListEvent, { onClose: rerender, presentation: desktop ? 'q' : 'x' });
  }));
}

function renderDesktopRows(root, items, workplaces, focused, narrowed) {
  const previousViewport = root.querySelector('.ui-data-table--compact');
  const previousScrollLeft = previousViewport?.scrollLeft || 0;
  const previousScrollTop = previousViewport?.scrollTop || 0;
  const groupMap = new Map((narrowed ? [] : workplaces).map(workplace => [String(workplace.key),{ label: workplace.name || 'Рабочее пространство', rows: [], emptyText: 'Записей и событий пока нет' }]));
  for (const item of items) {
    const id = String(item.value?.workplaceId || '');
    if (!groupMap.has(id)) groupMap.set(id, { label: workplaceName(workplaces, id), rows: [] });
    groupMap.get(id).rows.push(item);
  }
  const toRow = ({ kind, value, payment }) => {
    if (kind === 'event') return {
      kind, id: value.id, date: shortDate(value.date), time: eventTime(value),
      name: eventTitle(value), phone: '', workplace: workplaceName(workplaces, value.workplaceId),
      services: value.description || 'Событие', amount: '', fill: eventFill(value), statusClass: 'journal-list-table-event',
    };
    const presentation = recordPresentation(value, workplaces);
    return { kind, id: recordId(value), date: shortDate(value.date), time: [value.from, value.to].filter(Boolean).join(' – '),
      name: [personDisplay(presentation.person).uei, personName(presentation.person)].filter(Boolean).join(' '),
      phone: presentation.person.phone || '', workplace: presentation.workplace,
      services: (Array.isArray(value.procedures) ? value.procedures : []).map(item => item.name || item.title || '').filter(Boolean).join(', '),
      amount: payment.imported || formatMoney(payment.total), statusClass: recordListStatusClass(value, { paid: payment.paid }) };
  };
  const sections = [...groupMap.values()].map(group => ({...group,rows:group.rows.map(item=>({...toRow(item),focused:item===focused}))}));
  const rows = sections.flatMap(section=>section.rows);
  const singleLine = value => `<span data-table-cell-single-line title="${escapeHtml(value)}">${escapeHtml(value)}</span>`;
  root.innerHTML = dataTable({ caption: 'Записи и события', compact: true, columnLayout: true,
    columns: [
      {key:'date',label:'Дата',sortable:false},{key:'time',label:'Время',sortable:false},
      {key:'name',label:'Клиент / событие',sortable:false,render:row=>{
        const action = row.kind === 'event' ? eventActionData(row) : row.id ? `data-journal-list-record="${escapeHtml(row.id)}"` : '';
        return action ? `<button type="button" data-table-cell-single-line ${action} title="${escapeHtml(row.name)}">${escapeHtml(row.name)}</button>` : singleLine(row.name);
      }},
      {key:'phone',label:'Телефон',sortable:false},
      {key:'services',label:'Услуги / описание',sortable:false,render:row=>singleLine(row.services)},{key:'amount',label:'Сумма',sortable:false},
    ], sections });
  [...root.querySelectorAll('tbody tr:not([data-table-group-level],[data-table-section-empty]):has(td[data-table-column])')].forEach((node, index) => {
    const row = rows[index];
    if (row?.statusClass) node.classList.add(row.statusClass);
    if (row?.fill) node.style.setProperty('--list-entry-fill', row.fill);
    if (row?.focused) node.dataset.journalDesktopFocus = '';
  });
  const viewport = root.querySelector('.ui-data-table--compact');
  if (!viewport) return;
  bindDataTableSections(viewport);
  viewport.scrollLeft = previousScrollLeft;
  if (previousViewport) {
    viewport.scrollTop = previousScrollTop;
    return;
  }
  const focusRow = root.querySelector('[data-journal-desktop-focus]');
  if (!focusRow) return;
  // Reveal the current entry without scrolling H, the tools, or the page.
  const tableTop = viewport.getBoundingClientRect().top + viewport.clientTop;
  const headerHeight = viewport.querySelector('thead')?.getBoundingClientRect().height || 0;
  const rowBottom = focusRow.getBoundingClientRect().bottom;
  const rowTop = focusRow.getBoundingClientRect().top;
  const bottom = tableTop + viewport.clientHeight;
  const top = tableTop + headerHeight;
  if (rowBottom > bottom) viewport.scrollTop += rowBottom - bottom;
  else if (rowTop < top) viewport.scrollTop += rowTop - top;
}

function renderItems(root, items, workplaces, { desktop, mode, focusCurrent, rerender, narrowed }) {
  const now = Date.now();
  const descending = mode === 'time-desc';
  let ordered;
  let focused;
  if (mode === 'time' || descending) {
    ordered = items.slice().sort((a, b) => (a.from - b.from) * (descending ? -1 : 1));
    if (focusCurrent && !descending) focused = ordered.find(item => item.to > now);
  } else {
    const completed = [];
    const pending = [];
    for (const item of items) {
      const isEvent = item.kind === 'event';
      const done = isEvent ? item.to > 0 && item.to <= now
        : isRecordCompletedSide(item.value, { paid: item.payment.paid, now, timeZone: item.zone });
      const activity = isEvent
        ? Date.parse(item.value.updatedAt || item.value.createdAt || '') || item.from
        : recordActivityTime(item.value, item.payment.activity, { completed: done, timeZone: item.zone });
      (done ? completed : pending).push({ item, activity });
    }
    completed.sort((a, b) => a.activity - b.activity);
    pending.sort((a, b) => b.activity - a.activity);
    ordered = [...completed, ...pending].map(({ item }) => item);
    if (focusCurrent) focused = pending[0]?.item;
  }
  if (desktop) {
    renderDesktopRows(root, ordered, workplaces, focused, narrowed);
  } else {
    root.innerHTML = v2ListEntries(ordered.map(item => item.kind === 'event'
      ? eventEntry(item.value, item === focused)
      : recordEntry(item.value, workplaces, {
        focus: item === focused,
        paid: item.payment.paid, amountDue: item.payment.total, imported: item.payment.imported,
      })));
    if (focusCurrent && !descending) scrollToCurrentRecord(root);
    else root.scrollTop = 0;
  }
  bindListClicks(root, ordered, rerender, desktop);
  if (desktop) root.querySelectorAll('tbody tr').forEach(row => {
    const action = row.querySelector('button[data-journal-list-record],button[data-journal-list-event]');
    if (!action) return;
    row.classList.add('journal-desktop-open-row');
    row.addEventListener('click', event => {
      if (!event.target.closest('button,a,input,select,textarea,[contenteditable="true"]')) action.click();
    });
  });
}

function listPeriod({ now = new Date(), from = '', to = '' } = {}) {
  const cutoff = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  cutoff.setDate(cutoff.getDate() - 30);
  const earliest = `${cutoff.getFullYear()}-${String(cutoff.getMonth() + 1).padStart(2, '0')}-${String(cutoff.getDate()).padStart(2, '0')}`;
  return { from: from || (to ? '' : earliest), to };
}

// Default List period: previous 30 calendar days, today, and every future date.
export function getJournalListRecords({ workplaceId = ALL_WORKPLACES_ID, now, from, to } = {}) {
  return getRecordsInRange({
    ...listPeriod({ now, from, to }),
    workplaceId: workplaceId === ALL_WORKPLACES_ID ? '' : workplaceId,
  });
}

const searchText = value => String(value || '').toLocaleLowerCase('ru').replaceAll('ё', 'е');

function matchesSearch(record, query) {
  const words = searchText(query).trim().split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const person = record.person || {};
  const phone = String(person.phone || '').replace(/\D/g, '');
  const searchable = searchText([
    person.name, person.surname, personDisplay(person).uei, person.phone, phone, person.email,
    record.date, shortDate(record.date),
    ...(Array.isArray(record.procedures) ? record.procedures : []).map(item => item.name || item.title),
  ].join(' '));
  return words.every(word => searchable.includes(word)
    || (/^[+\d().-]+$/.test(word) && /\d/.test(word) && phone.includes(word.replace(/\D/g, ''))));
}

function eventMatchesSearch(event, query) {
  const text = searchText(['Событие', event.title, event.description, event.date, shortDate(event.date)].join(' '));
  return searchText(query).trim().split(/\s+/).every(word => text.includes(word));
}

function prepareItem(kind, value, workplaces, paymentsByRecord = null) {
  const zone = recordZone(value, workplaces);
  return {
    kind, value, zone,
    from: recordAppointmentTime(value, 'from', zone),
    to: recordAppointmentTime(value, 'to', zone),
    payment: kind === 'record' ? paymentFor(value, paymentsByRecord ? paymentsByRecord.get(recordId(value)) || [] : null) : null,
  };
}

export function renderJournalList(root, { mode = 'flow', workplaceId = ALL_WORKPLACES_ID, workplaceIds = null, query = '', filters = {}, onRecords = () => {} } = {}) {
  root.dataset.journalListContext = 'professional';
  const desktop = isV2DesktopWorkspace(root.closest('[data-v2-app]'));
  root.toggleAttribute('data-journal-desktop-list-host', desktop);
  const included = desktop && Array.isArray(workplaceIds) ? new Set(workplaceIds.map(String)) : null;
  const catalog = getWorkplaces();
  const workplaces = included ? catalog.filter(item => included.has(String(item.key || ''))) : catalog;
  const inScope = id => !included || included.has(String(id || ''));
  const { kind, action, visit, payment, from, to } = filters;
  const records = kind === 'event' ? [] : getJournalListRecords({ workplaceId, from, to }).filter(record => {
    if (!inScope(record.workplaceId) || !matchesSearch(record, query)) return false;
    if (!action && !visit && !payment) return true;
    const status = recordCriteria(record);
    return (!action || status.action === action) && (!visit || status.visit === visit) && (!payment || status.payment === payment);
  });
  onRecords(records);
  const period = listPeriod({ from, to });
  const events = kind === 'record' || action || visit || payment ? [] : getEvents().filter(event =>
    event.date && inScope(event.workplaceId) && (workplaceId === ALL_WORKPLACES_ID || event.workplaceId === workplaceId)
    && (!period.from || event.date >= period.from) && (!period.to || event.date <= period.to)
    && eventMatchesSearch(event, query));
  const narrowed = Boolean(query.trim() || Object.values(filters).some(Boolean));
  if (!records.length && !events.length && (!desktop || narrowed || !workplaces.length)) {
    root.innerHTML = `<p role="status">${narrowed ? 'Ничего не найдено.' : 'Записей и событий пока нет.'}</p>`;
    return;
  }
  const paymentsByRecord = desktop && records.length ? indexActiveDDSMovementsBySource('record') : null;
  const items = [
    ...records.map(record => prepareItem('record', record, workplaces, paymentsByRecord)),
    ...events.map(event => prepareItem('event', event, workplaces)),
  ];
  renderItems(root, items, workplaces, {
    desktop, mode, focusCurrent: !narrowed, narrowed,
    rerender: () => { if (root.isConnected) renderJournalList(root, { mode, workplaceId, workplaceIds, query, filters, onRecords }); },
  });
}
