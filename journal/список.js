import { apiRequest } from '../core/auth.js';
import { modal, mountModal } from '../ui/modals/index.js';
import { recordConfirmationMark } from '../ui/record/confirmation-mark.js';
import { statusMarkMarkup } from '../ui/utils/status-mark.js';
import { compactCheck } from '../ui/selection/check-list.js';
import { ALL_WORKPLACES_ID, escapeHtml, v2ListEntries, v2ListEntry, shortDate, dataTable, button, actionBlock } from '../ui/ui.js';
import { bindWorkplacePager, mobileDayPager } from './mobile-day-pager.js';
import { indexActiveDDSMovementsBySource } from '../core/finance/read.js';
import { isV2DesktopWorkspace } from '../ui/v2/geometry.js';
import { getEvents } from '../core/event/index.js';
import { getWorkplaces } from '../core/workplace-time.js';
import { recordPersonDisplay } from '../core/people/presentation.js';
import { getRecordPaymentState } from '../core/finance/index.js';
import { getAllRecordEvents, getRecordsInRange } from '../core/record/index.js';
import { getPeople } from '../core/people/data.js';
import { getProfile } from '../core/profile/data.js';
import { indexCreationPeople, recordCreationDetails } from './record-origin.js';
import { isRecordCompletedSide, recordActivityTime, recordAppointmentTime, recordListStatusClass } from '../core/record/index.js';
import { recordCriteria, journalClientKey } from './record-criteria.js';

let recordViewModulePromise = null;
function loadRecordViewModule() {
  recordViewModulePromise ||= import('../core/records/view.js');
  return recordViewModulePromise;
}

function formatMoney(value = 0) {
  const amount = Math.max(0, Number(value) || 0);
  return `${new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 }).format(amount).replaceAll('\u00a0', ' ')} ₽`;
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
  return { workplace: workplaceName(workplaces, record?.workplaceId), client: recordPersonDisplay(record) };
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

function recordEntry(record, workplaces, { focus = false, paid = false, amountDue = 0, imported = '', confirmationMark = null } = {}) {
  const presentation = recordPresentation(record, workplaces);
  const {name,uei:code} = presentation.client;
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
    statusMark:confirmationMark,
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

const preliminaryTitle=value=>String(value.person?.name || 'Клиент');
const preliminaryServices=value=>(value.procedures||[]).map(p=>p.name).filter(Boolean).join(', ');
const preliminaryDuration=value=>(value.procedures||[]).reduce((sum,p)=>sum+(Number(p.duration)||0),0);
function preliminaryEntry(value,workplaces,focus){
  return v2ListEntry({overline:workplaceName(workplaces,value.workplaceId)+' · Предварительная запись',fullWidthOverline:true,title:preliminaryTitle(value),
    subtitle:preliminaryServices(value),rightTop:shortDate(value.date),rightBottom:preliminaryDuration(value)+' мин',fillColor:'#ffffff',
    className:'journal-list-preliminary'+(focus?' journal-list-focus':''),interactive:true,data:`data-journal-list-preliminary="${escapeHtml(value.id)}" data-preliminary-id="${escapeHtml(value.preliminaryId)}"`,aria:'Предварительная запись '+preliminaryTitle(value)});
}
function openPreliminaryDetails(root,value,rerender) {
  const title='Предварительная запись';
  const details=`${preliminaryTitle(value)} · ${shortDate(value.date)}. ${preliminaryServices(value)}. ${preliminaryDuration(value)} мин. Время ещё не выбрано.`;
  const deleteButton=button('Удалить',{variant:'delete-outline',className:'ui-button--content-width',data:'data-preliminary-delete',disabled:!value.participantId});
  const layer=mountModal(document.body,modal(
    `<div class="modal-title"><p>${escapeHtml(details)}</p></div><div class="record-payment-menu-footer">${deleteButton}</div>`,
    {title,variant:'q',surface:'app'},
  ));
  if(!layer)return;
  layer.querySelector('[data-preliminary-delete]')?.addEventListener('click',()=>{
    if(!value.participantId)return;
    const confirm=mountModal(document.body,modal(
      `<div class="modal-title"><h2>Удалить?</h2><p>Удалить предварительную запись: ${escapeHtml(preliminaryTitle(value))}?</p></div><p data-preliminary-delete-error role="alert" hidden></p>${actionBlock(button('Удалить',{variant:'critical',data:'data-preliminary-delete-confirm'}))}`,
      {title:'Удалить',variant:'x',surface:'app'},
    ));
    if(!confirm)return;
    const submit=confirm.querySelector('[data-preliminary-delete-confirm]');
    submit?.addEventListener('click',async()=>{
      if(submit.disabled)return;
      submit.disabled=true;
      const error=confirm.querySelector('[data-preliminary-delete-error]');
      try{
        const response=await apiRequest('/online-booking/owner/preliminary/'+encodeURIComponent(value.preliminaryId)+'/participants/'+encodeURIComponent(value.participantId),{method:'DELETE'});
        const receipt=await response.json().catch(()=>({}));
        if(!response.ok)throw Error(receipt.message||'Не удалось удалить предварительную запись');
        if(receipt.id!==value.preliminaryId||receipt.participantId!==value.participantId||!Number.isInteger(receipt.remaining)||receipt.remaining<0||receipt.deleted!==(receipt.remaining===0))throw Error('Сервер не подтвердил удаление');
        const cache=preliminaryLoads.get(root);
        if(cache){
          cache.epoch++;cache.pending=false;cache.fetchedAt=0;
          cache.rows=cache.rows.flatMap(row=>{
            if(row.id!==value.preliminaryId)return [row];
            const participants=(row.participants||[]).filter(person=>String(person.id)!==value.participantId);
            return receipt.deleted?[]:[{...row,participants}];
          });
        }
        confirm.v2Close?.();layer.v2Close?.();
        rerender();window.dispatchEvent(new CustomEvent('va-tools:service-unseen-refresh'));
      }catch(e){if(error){error.hidden=false;error.textContent=String(e?.message||'Не удалось удалить предварительную запись');}submit.disabled=false;}
    });
  });
}
function bindListClicks(root, items, rerender, desktop) {
  const preliminary=new Map(items.filter(item=>item.kind==='preliminary').map(item=>[item.value.id,item.value]));
  root.querySelectorAll('[data-journal-list-preliminary]').forEach(node=>node.addEventListener('click',()=>{
    const value=preliminary.get(node.dataset.journalListPreliminary);if(!value)return;
    openPreliminaryDetails(root,value,rerender);
  }));
  bindRecordClicks(root, items.filter(item => item.kind === 'record').map(item => item.value));
  root.querySelectorAll('[data-journal-list-event]').forEach(node => node.addEventListener('click', async () => {
    const { openEventView } = await import('./event-view.js');
    if (node.isConnected) openEventView(node.dataset.journalListEvent, { onClose: rerender, presentation: desktop ? 'q' : 'x' });
  }));
}

function renderDesktopRows(root, items, workplaces, focused, narrowed, workplacePager, combined, selectedRecordIds) {
  const workplace = workplaces[0];
  const workplaceNames=new Map(workplaces.map(place=>[String(place.key),place.name]));
  const viewKey=combined ? 'all' : String(workplace.key);
  const previousViewport = root.dataset.journalListWorkplace===viewKey
    ? root.querySelector('.ui-data-table--compact') : null;
  const previousScrollTop = previousViewport?.scrollTop || 0;
  root.dataset.journalListWorkplace=viewKey;
  const records=items.filter(item=>item.kind==='record');
  const profile=records.length?getProfile():null;
  const people=records.length?getPeople():[];
  const peopleById=new Map(people.map(person=>[String(person.key),person]));
  const creationPeople=indexCreationPeople(people);
  const createdByRecord=new Map();
  if(records.length)for(const event of getAllRecordEvents()){
    if(event.type!=='created')continue;
    const id=String(event.recordId);
    const previous=createdByRecord.get(id);
    if(!previous||Date.parse(event.at)<Date.parse(previous.at))createdByRecord.set(id,event);
  }
  const rows=items.map(({kind,value,payment,zone},index)=>{
    if(kind==='preliminary')return {kind,id:value.id,preliminaryId:value.preliminaryId,workplace:workplaceNames.get(value.workplaceId),focused:items[index]===focused,date:shortDate(value.date),time:'Предварительная',name:preliminaryTitle(value),phone:value.person?.phone||'',services:preliminaryServices(value)+' · '+preliminaryDuration(value)+' мин',amount:'',author:'Онлайн-запись',created:'',fill:'#ffffff',statusClass:'journal-list-table-event'};
    if(kind==='event')return {
      kind,id:value.id,workplace:workplaceNames.get(String(value.workplaceId)),focused:items[index]===focused,date:shortDate(value.date),time:eventTime(value),name:eventTitle(value),phone:'',
      services:value.description || 'Событие',amount:'',author:'',created:'',fill:eventFill(value),statusClass:'journal-list-table-event',
    };
    const origin=recordCreationDetails(value,{
      createdEvent:createdByRecord.get(String(recordId(value))),
      owner:peopleById.get(String(value.personKey||value.person?.key||'')),
      profile,people:creationPeople,timeZone:zone,
    });
    const creationDate=/^\d{4}-\d{2}-\d{2}$/.test(origin.date)?shortDate(origin.date):origin.date;
    return {
      author:origin.name||'Не указан',created:[creationDate,origin.time].filter(Boolean).join(' – '),
      kind,id:recordId(value),workplace:workplaceNames.get(String(value.workplaceId)),date:shortDate(value.date),time:[value.from,value.to].filter(Boolean).join(' – '),
      name:recordPersonDisplay(value).title,phone:value.person?.phone || '',
      services:(Array.isArray(value.procedures)?value.procedures:[]).map(item=>item.name||item.title||'').filter(Boolean).join(', '),
      confirmationMark:recordConfirmationMark(value,{timeZone:zone}),
      amount:payment.imported||formatMoney(payment.total),statusClass:recordListStatusClass(value,{paid:payment.paid}),
      focused:items[index]===focused,
    };
  });
  const singleLine = (value, css='') => value
    ? `<span class="${css}" data-table-cell-single-line title="${escapeHtml(value)}">${escapeHtml(value)}</span>` : '';
  const stacked = (top,bottom, css='') => `<div class="journal-list-stack ${css}">${top}${singleLine(bottom,'journal-list-stack__detail')}</div>`;
  const recordRows=rows.filter(row=>row.kind==='record'&&row.id);
  const allChecked=recordRows.length>0&&recordRows.every(row=>selectedRecordIds?.has(String(row.id)));
  const pairedHeading = (label, detail) => ({label, header:()=>`<span class="journal-list-heading"><span>${escapeHtml(label)}</span>${detail?`<span class="journal-list-heading__detail">${escapeHtml(detail)}</span>`:''}</span>`});
  const name=combined ? 'Все выбранные пространства' : workplace.name || 'Рабочее пространство';
  const pager=workplacePager || {pages:[workplace],index:0,onSelect:()=>{}};
  root.innerHTML=dataTable({
    caption:'Записи и события',compact:true,columnLayout:true,
    columns:[
      ...(selectedRecordIds?[{
        key:'select',label:'Выбор записей',sortable:false,
        header:()=>compactCheck({checked:allChecked,disabled:!recordRows.length,aria:'Выбрать все записи в таблице',data:'data-journal-list-check-all'}),
        render:row=>row.kind==='record'&&row.id ? compactCheck({
          checked:selectedRecordIds.has(String(row.id)),aria:'Выбрать запись: '+row.name,
          data:'data-journal-list-check="'+escapeHtml(row.id)+'"',
        }) : '',
      }]:[]),
      ...(combined?[{key:'workplace',...pairedHeading('Пространство'),sortable:false,render:row=>singleLine(row.workplace)}]:[]),
      {key:'date',...pairedHeading('Дата','Время'),sortable:false,render:row=>stacked(singleLine(row.date),row.time,'journal-list-stack--date')},
      {key:'name',...pairedHeading('Клиент / событие','Телефон'),sortable:false,render:row=>{
        const action=row.kind==='event'?eventActionData(row):row.kind==='preliminary'?`data-journal-list-preliminary="${escapeHtml(row.id)}" data-preliminary-id="${escapeHtml(row.preliminaryId)}"`:`data-journal-list-record="${escapeHtml(row.id)}"`;
        const mark=statusMarkMarkup(row.confirmationMark);
        return stacked(`<button type="button" class="journal-list-client" ${action} title="${escapeHtml(row.name)}">${mark}${singleLine(row.name)}</button>`,row.phone);
      }},
      {key:'services',...pairedHeading('Услуги','Сумма'),sortable:false,render:row=>stacked(singleLine(row.services),row.amount,'journal-list-stack--services')},
      {key:'origin',...pairedHeading('Кто записал','Дата и время'),sortable:false,render:row=>stacked(singleLine(row.author),row.created,'journal-list-stack--date')},
    ],
    sections:[{
      label:name, rows, emptyText:narrowed?'Ничего не найдено':'Записей и событий пока нет',
      header:()=>combined ? escapeHtml(name) : mobileDayPager(pager.pages,pager.index,{list:true}),
    }],
  });
  const viewport=root.querySelector('.ui-data-table--compact');
  if(!viewport)return;
  if(!combined)bindWorkplacePager(viewport,pager.pages,pager.index,pager.onSelect);
  [...viewport.querySelectorAll('tbody tr:not([data-table-section-empty])')].forEach((tr,i)=>{
    const row=rows[i];
    if(!row)return;
    const button=tr.querySelector('button[data-journal-list-record],button[data-journal-list-event],button[data-journal-list-preliminary]');
    if(row.statusClass)tr.classList.add(row.statusClass);
    if(row.fill)tr.style.setProperty('--list-entry-fill',row.fill);
    if(row.focused)tr.dataset.journalDesktopFocus='';
    if(button){
      tr.classList.add('journal-desktop-open-row');
      tr.addEventListener('click',event=>{
        if(!event.target.closest('button,a,input,select,textarea,label,[data-table-column="select"],[contenteditable="true"]'))button.click();
      });
    }
  });
  if(selectedRecordIds){
    const selectAll=viewport.querySelector('[data-journal-list-check-all]');
    const checks=[...viewport.querySelectorAll('[data-journal-list-check]')];
    const sync=()=>{
      let count=0;
      for(const check of checks){
        check.checked=selectedRecordIds.has(check.dataset.journalListCheck);
        if(check.checked)count++;
      }
      if(selectAll){
        selectAll.checked=checks.length>0&&count===checks.length;
        selectAll.indeterminate=count>0&&count<checks.length;
      }
    };
    selectAll?.addEventListener('change',()=>{
      for(const check of checks){
        const id=check.dataset.journalListCheck;
        if(selectAll.checked)selectedRecordIds.add(id);
        else selectedRecordIds.delete(id);
      }
      sync();
    });
    checks.forEach(check=>check.addEventListener('change',()=>{
      const id=check.dataset.journalListCheck;
      if(check.checked)selectedRecordIds.add(id);
      else selectedRecordIds.delete(id);
      sync();
    }));
    sync();
  }
  if(previousViewport){viewport.scrollTop=previousScrollTop;return;}
  const focusRow=root.querySelector('[data-journal-desktop-focus]');
  if(!focusRow)return;
  // Reveal the current entry without scrolling H, the tools, or the page.
  const tableTop=viewport.getBoundingClientRect().top+viewport.clientTop;
  const headerHeight=viewport.querySelector('thead')?.getBoundingClientRect().height||0;
  const box=focusRow.getBoundingClientRect();
  const top=tableTop+headerHeight,bottom=tableTop+viewport.clientHeight;
  if(box.bottom>bottom)viewport.scrollTop+=box.bottom-bottom;
  else if(box.top<top)viewport.scrollTop+=box.top-top;
}

function renderItems(root, items, workplaces, { desktop, mode, focusCurrent, rerender, narrowed, workplacePager, combined, selectedRecordIds }) {
  const now = Date.now();
  const descending = mode === 'time-desc';
  let ordered;
  let focused;
  if (mode === 'time' || descending) {
    ordered = items.slice().sort((a, b) => (a.from - b.from) * (descending ? -1 : 1));
    if (focusCurrent && !descending) focused = ordered.find(item => item.to > now);
  } else if(mode!=='flow') {
    const [key,dir]=mode.split('-');
    const value=item=>key==='amount'?item.payment?.total:key==='service'?(item.value.procedures||[]).map(p=>p.name||p.title).join(', '):key==='code'?(item.kind==='record'?recordPersonDisplay(item.value).uei:''):(item.kind==='record'?recordPersonDisplay(item.value).name:item.kind==='preliminary'?preliminaryTitle(item.value):eventTitle(item.value));
    ordered=items.slice().sort((a,b)=>{const x=value(a),y=value(b);return (key==='amount'?(Number(x)||0)-(Number(y)||0):String(x||'').localeCompare(String(y||''),'ru',{numeric:true}))*(dir==='desc'?-1:1)||a.from-b.from;});
  } else {
    const completed = [];
    const pending = [];
    for (const item of items) {
      const isEvent = item.kind === 'event';
      const done = item.kind==='preliminary' ? false : isEvent ? item.to > 0 && item.to <= now
        : isRecordCompletedSide(item.value, { paid: item.payment.paid, now, timeZone: item.zone });
      const activity = item.kind==='preliminary' ? Date.parse(item.value.createdAt)||item.from : isEvent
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
    renderDesktopRows(root, ordered, workplaces, focused, narrowed, workplacePager, combined, selectedRecordIds);
  } else {
    root.innerHTML = v2ListEntries(ordered.map(item => item.kind === 'event'
      ? eventEntry(item.value, item === focused)
      : item.kind==='preliminary' ? preliminaryEntry(item.value,workplaces,item===focused)
      : recordEntry(item.value, workplaces, {
        focus: item === focused,
        confirmationMark:recordConfirmationMark(item.value,{timeZone:item.zone,now}),
        paid: item.payment.paid, amountDue: item.payment.total, imported: item.payment.imported,
      })));
    if (focusCurrent && !descending) scrollToCurrentRecord(root);
    else root.scrollTop = 0;
  }
  bindListClicks(root, ordered, rerender, desktop);

}

function listPeriod({ now = new Date(), from = '', to = '', allTime = false } = {}) {
  const cutoff = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  cutoff.setDate(cutoff.getDate() - 30);
  const earliest = `${cutoff.getFullYear()}-${String(cutoff.getMonth() + 1).padStart(2, '0')}-${String(cutoff.getDate()).padStart(2, '0')}`;
  return allTime ? { from:'', to:'' } : { from: from || (to ? '' : earliest), to };
}

// Default List period: previous 30 calendar days, today, and every future date.
export function getJournalListRecords({ workplaceId = ALL_WORKPLACES_ID, now, from, to, allTime = false } = {}) {
  return getRecordsInRange({
    ...listPeriod({ now, from, to, allTime }),
    workplaceId: workplaceId === ALL_WORKPLACES_ID ? '' : workplaceId,
  });
}

const searchText = value => String(value || '').toLocaleLowerCase('ru').replaceAll('ё', 'е');

function matchesSearch(record, query) {
  const words = searchText(query).trim().split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const person = record.person || {};
  const phone = String(person.phone || '').replace(/\D/g, '');
  const client = recordPersonDisplay(record);
  const searchable = searchText([
    client.firstName, client.surname, client.uei, person.phone, phone, person.email,
    record.date, shortDate(record.date),
    ...(Array.isArray(record.procedures) ? record.procedures : []).map(item => item.name || item.title),
    ...(Array.isArray(record.products) ? record.products : []).map(item=>item.name||item.title),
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
    from: kind==='preliminary'?Date.parse(value.date+'T00:00:00'):recordAppointmentTime(value, 'from', zone),
    to: kind==='preliminary'?Date.parse(value.date+'T00:00:00'):recordAppointmentTime(value, 'to', zone),
    payment: kind === 'record' ? paymentFor(value, paymentsByRecord ? paymentsByRecord.get(recordId(value)) || [] : null) : null,
  };
}

const preliminaryLoads=new WeakMap();
export function renderJournalList(root, { mode = 'flow', combined = false, workplaceId = ALL_WORKPLACES_ID, workplaceIds = null, query = '', filters = {}, workplacePager = null, selectedRecordIds = null, onRecords = () => {}, preliminaryRows = null } = {}) {
  if(preliminaryRows===null){
    let cache=preliminaryLoads.get(root);
    if(!cache){cache={rows:[],fetchedAt:0,pending:false,render:null,epoch:0};preliminaryLoads.set(root,cache);}
    preliminaryRows=cache.rows;
    cache.render=rows=>renderJournalList(root,{mode,combined,workplaceId,workplaceIds,query,filters,workplacePager,selectedRecordIds,onRecords,preliminaryRows:rows});
    if(!cache.pending&&Date.now()-cache.fetchedAt>5000){
      cache.pending=true;const epoch=cache.epoch;
      void apiRequest('/online-booking/owner/preliminary').then(async response=>{
        if(!response.ok)throw Error('Предварительные записи недоступны');return response.json();
      }).then(data=>{
        if(cache.epoch!==epoch||preliminaryLoads.get(root)!==cache)return;
        const rows=Array.isArray(data.items)?data.items:[];
        const changed=JSON.stringify(rows)!==JSON.stringify(cache.rows);
        cache.rows=rows;cache.fetchedAt=Date.now();
        // Empty/unchanged results must never rebuild the existing Journal DOM.
        if(changed&&root.isConnected&&preliminaryLoads.get(root)===cache)cache.render(rows);
      }).catch(()=>{if(cache.epoch===epoch)cache.fetchedAt=Date.now();}).finally(()=>{if(cache.epoch===epoch)cache.pending=false;});
    }
  }
  root.dataset.journalListContext = 'professional';
  const desktop = isV2DesktopWorkspace(root.closest('[data-v2-app]'));
  root.toggleAttribute('data-journal-desktop-list-host', desktop);
  const included = Array.isArray(workplaceIds) ? new Set(workplaceIds.map(String)) : null;
  const catalog = getWorkplaces();
  const catalogById = new Map(catalog.map(item=>[String(item.key || ''),item]));
  const workplaces = included ? [...included].map(id=>catalogById.get(id)).filter(Boolean) : catalog;
  const inScope = id => !included || included.has(String(id || ''));
  if (included && !workplaces.length) {
    onRecords([]);
    root.innerHTML = '<p role="status">Выберите рабочие пространства в домике.</p>';
    return;
  }
  const { kind, action, visit, payment, client, procedure, product, workplace, amountMin='', amountMax='', from, to } = filters;
  const allTime = filters.period === 'all';
  const records = kind === 'event' ? [] : getJournalListRecords({ workplaceId, from, to, allTime }).filter(record => {
    if (!inScope(record.workplaceId) || (workplace&&String(record.workplaceId)!==workplace) || !matchesSearch(record, query)) return false;
    if(client&&journalClientKey(record)!==client)return false;
    if(procedure&&!(record.procedures||[]).some(item=>String(item.id||'')===procedure))return false;
    if(product&&!(record.products||[]).some(item=>String(item.id||item.productId||'')===product))return false;
    if(amountMin!==''||amountMax!==''){const total=paymentFor(record).total;if(total==null||!Number.isFinite(Number(total))||amountMin!==''&&Number(total)<Number(amountMin)||amountMax!==''&&Number(total)>Number(amountMax))return false;}
    if (!action && !visit && !payment) return true;
    const status = recordCriteria(record);
    return (!action || status.action === action) && (!visit || status.visit === visit) && (!payment || status.payment === payment);
  });
  onRecords(records);
  const period = listPeriod({ from, to, allTime });
  const events = kind === 'record' || action || visit || payment || client || procedure || product || amountMin!=='' || amountMax!=='' ? [] : getEvents().filter(event =>
    event.date && inScope(event.workplaceId) && (!workplace||String(event.workplaceId)===workplace) && (workplaceId === ALL_WORKPLACES_ID || event.workplaceId === workplaceId)
    && (!period.from || event.date >= period.from) && (!period.to || event.date <= period.to)
    && eventMatchesSearch(event, query));
  const preliminary=(kind==='event'||action||visit||payment||product||amountMin!==''||amountMax!==''||client?[]:(preliminaryRows||[])).flatMap(row=>(row.participants||[]).map((person,index)=>({id:`${row.id}:${person.id||index}`,preliminaryId:row.id,participantId:String(person.id||''),date:row.date,workplaceId:row.workplaceId,createdAt:row.createdAt,person:{name:person.name,phone:person.phone},procedures:person.procedures||[]}))).filter(row=>inScope(row.workplaceId)&&(!workplace||String(row.workplaceId)===workplace)&&(workplaceId===ALL_WORKPLACES_ID||row.workplaceId===workplaceId)&&(!period.from||row.date>=period.from)&&(!period.to||row.date<=period.to)&&(!procedure||row.procedures.some(p=>String(p.id)===procedure))&&searchText(query).trim().split(/\s+/).every(word=>searchText([preliminaryTitle(row),row.person.phone,row.date,shortDate(row.date),preliminaryServices(row),'Предварительная запись'].join(' ')).includes(word)));
  const narrowed = Boolean(query.trim() || Object.values(filters).some(Boolean));
  if (!desktop && !records.length && !events.length && !preliminary.length) {
    root.innerHTML = `<p role="status">${narrowed ? 'Ничего не найдено.' : 'Записей и событий пока нет.'}</p>`;
    return;
  }
  const paymentsByRecord = desktop && records.length ? indexActiveDDSMovementsBySource('record') : null;
  const items = [
    ...records.map(record => prepareItem('record', record, workplaces, paymentsByRecord)),
    ...events.map(event => prepareItem('event', event, workplaces)),
    ...preliminary.map(value=>prepareItem('preliminary',value,workplaces)),
  ];
  renderItems(root, items, workplaces, {
    desktop, mode, combined, focusCurrent: !narrowed, narrowed, workplacePager, selectedRecordIds,
    rerender: () => { if (root.isConnected) renderJournalList(root, { mode, combined, workplaceId, workplaceIds, query, filters, workplacePager, selectedRecordIds, onRecords }); },
  });
}
