import { apiRequest } from '../auth.js';
import { escapeHtml, modal, mountModal } from '../../ui/ui.js';
import { getServiceUnseenState, publishServiceUnseen } from './app-badge.js';

const SERVICE_UNSEEN_ROLLOUT_AT = Date.parse('2026-10-29T17:20:31.000Z');
const REFRESH_INTERVAL_MS = 15_000;
let refreshBusy = false;
let refreshQueued = false;
let initialized = false;

function text(value) {
  return String(value ?? '').trim();
}

function normalizedServiceType(value) {
  return text(value).toLowerCase().replaceAll('_', '.');
}

function isProfessionalJournalMounted() {
  return Boolean(document.querySelector('[data-journal-context="professional"]'));
}

function afterRollout(value) {
  const stamp = Date.parse(String(value || ''));
  return Number.isFinite(stamp) && stamp >= SERVICE_UNSEEN_ROLLOUT_AT;
}

function recordIds(value) {
  const source = Array.isArray(value) ? value : [];
  return [...new Set(source.map((item) => text(item)).filter(Boolean))];
}

function normalizeProfessionalItems(rows) {
  return (Array.isArray(rows) ? rows : [])
    .filter((item) => !item?.readAt)
    .filter((item) => ['booking.created','booking.preliminary-received'].includes(normalizedServiceType(item?.type)))
    .filter((item) => afterRollout(item?.createdAt))
    .map((item) => {
      const metadata = item?.metadata && typeof item.metadata === 'object' && !Array.isArray(item.metadata) ? item.metadata : {};
      const type=normalizedServiceType(item.type);
      const preliminary=type==='booking.preliminary-received';
      const ids = preliminary ? [] : recordIds(Array.isArray(metadata.recordIds) ? metadata.recordIds : [metadata.recordId, metadata.entityId]);
      return {
        id: text(item?.id),
        tenantId: text(metadata.tenantId),
        type,
        entityType: preliminary?'preliminary-booking':'record',
        entityId: preliminary?text(metadata.entityId):ids[0] || '',
        workplaceKey: text(metadata.workplaceKey),
        recordIds: ids,
        date: text(metadata.date).slice(0, 10),
        createdAt: item?.createdAt || '',
        owner: 'professional',
      };
    })
    .filter((item) => item.id && (item.entityType==='preliminary-booking'?item.entityId:item.recordIds.length));
}

function professionalDeletedItems(rows) {
  return (Array.isArray(rows) ? rows : [])
    .filter((item) => !item?.readAt)
    .filter((item) => normalizedServiceType(item?.type) === 'booking.deleted')
    .filter((item) => afterRollout(item?.createdAt))
    .sort((a, b) => Date.parse(b?.createdAt || 0) - Date.parse(a?.createdAt || 0));
}

async function professionalRequest(path, options = {}) {
  const response = await apiRequest(path, options);
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload?.message || 'Не удалось обновить сервисные уведомления');
  return payload;
}

async function loadState() {
  const rows = await professionalRequest('/notifications/service-notices');
  return { items: normalizeProfessionalItems(rows), professionalRows: Array.isArray(rows) ? rows : [] };
}

async function markProfessionalNoticeSeen(id) {
  return professionalRequest(`/notifications/service-notices/${encodeURIComponent(id)}/read`, {
    method: 'POST',
    body: JSON.stringify({}),
  });
}

function unseenRecordIds() {
  return new Set(getServiceUnseenState().items.flatMap((item) => recordIds(item?.recordIds)));
}

function professionalListButton() {
  if (!isProfessionalJournalMounted()) return null;
  return document.querySelector('[data-view-navigation] [data-view="list"]');
}

function syncProfessionalListBadge() {
  if(typeof document==='undefined')return;
  const state=getServiceUnseenState();
  const preliminary=state.items.filter(item=>item.entityType==='preliminary-booking');
  const desired=new Map();
  const countText=value=>value>99?'99+':String(value);
  const button=professionalListButton();
  if(button&&state.total)desired.set(button,{label:countText(state.total),kind:'list',count:state.total});
  // Journal entry and existing house picker use the same unread facts.
  if(state.total)for(const item of document.querySelectorAll('[data-v2-root-item="journal"],[data-v2-card-item="journal"]')){
    desired.set(item,{label:countText(state.total),kind:'journal',count:state.total});
  }
  for(const item of document.querySelectorAll('[data-journal-workplace-choice]')){
    const count=state.items.filter(notice=>notice.workplaceKey===item.dataset.journalWorkplaceChoice).length;
    if(count)desired.set(item,{label:countText(count),kind:'workplace',count});
  }
  for(const node of document.querySelectorAll('[data-preliminary-id]')){
    const count=preliminary.filter(item=>item.entityId===node.dataset.preliminaryId).length;
    if(count){
      const target=node.querySelector(':scope > .list-entry__content')||node;
      desired.set(target,{label:countText(count),kind:'row',count});
    }
  }
  for(const marker of document.querySelectorAll('[data-service-unseen-marker]')){
    if(!desired.has(marker.parentElement))marker.remove();
  }
  for(const [node,{label,kind,count}] of desired){
    let marker=node.querySelector(':scope > [data-service-unseen-marker]');
    if(!marker){
      marker=document.createElement('span');marker.dataset.serviceUnseenMarker='true';
      marker.dataset.serviceUnseenKind=kind;
      if(kind==='list')marker.dataset.serviceUnseenListBadge='true';
      if(kind==='row')marker.className='list-entry__status-mark';
      marker.setAttribute('role','img');
      node.append(marker);
    }
    const aria=`Непрочитанных записей: ${count}`;
    if(marker.getAttribute('aria-label')!==aria){marker.setAttribute('aria-label',aria);marker.title=aria;}
    if(marker.textContent!==label)marker.textContent=label;
  }
}

async function markPreliminarySeen(entityId) {
  const items=getServiceUnseenState().items.filter(item=>item.entityType==='preliminary-booking'&&item.entityId===entityId);
  const completed=new Set();
  await Promise.all(items.map(async item=>{try{await markProfessionalNoticeSeen(item.id);completed.add(item.id);}catch{}}));
  if(completed.size)publish(getServiceUnseenState().items.filter(item=>!completed.has(item.id)));
}

async function markRecordsSeen(ids) {
  const values=recordIds(ids);
  if(!values.length)return;
  const items=getServiceUnseenState().items.filter(item=>item.recordIds.some(id=>values.includes(id)));
  const completed=new Set();
  await Promise.all(items.map(async item=>{try{await markProfessionalNoticeSeen(item.id);completed.add(item.id);}catch{}}));
  if(completed.size)publish(getServiceUnseenState().items.filter(item=>!completed.has(item.id)));
}

async function showDeletedNotice(rows) {
  if (typeof document === 'undefined') return;
  if (!document.querySelector('[data-v2-app]') || document.querySelector('[data-service-deleted-modal]')) return;
  const item = professionalDeletedItems(rows)[0];
  if (!item) return;
  if (document.querySelector('[data-platform-notice-modal],[data-platform-push-setup-modal]')) return;

  const layer = mountModal(document.body, modal(`<div class="modal-title"><h2>${escapeHtml(item.title || 'Запись удалена')}</h2><p>${escapeHtml(item.body || '')}</p></div>`, {
    title: item.title || 'Запись удалена',
    variant: 's',
    surface: 'app',
  }));
  if (!layer) return;
  layer.dataset.serviceDeletedModal = text(item.id);

  try {
    await markProfessionalNoticeSeen(item.id);
  } catch {
    layer.remove();
    return;
  }

  const observer = new MutationObserver(() => {
    if (layer.isConnected) return;
    observer.disconnect();
    void refreshServiceUnseen();
  });
  observer.observe(document.body, { childList: true, subtree: true });
}

function publish(items) {
  const state = publishServiceUnseen(items);
  syncProfessionalListBadge();
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('va-tools:service-unseen', { detail: state }));
  }
  return state;
}

export async function refreshServiceUnseen() {
  if (refreshBusy) {
    refreshQueued = true;
    return;
  }
  refreshBusy = true;
  try {
    const state = await loadState();
    publish(state.items);
    await showDeletedNotice(state.professionalRows);
  } catch {
    // Auth/network readiness belongs to the Professional runtime.
  } finally {
    refreshBusy = false;
    if (refreshQueued) {
      refreshQueued = false;
      queueMicrotask(() => void refreshServiceUnseen());
    }
  }
}

export function startServiceUnseenRuntime() {
  if (initialized || typeof window === 'undefined' || typeof document === 'undefined') return () => {};
  initialized = true;
  let disposed = false;
  const observer = new MutationObserver(() => {
    if (!disposed) syncProfessionalListBadge();
  });
  observer.observe(document.documentElement, { childList: true, subtree: true });

  const onRefresh = () => void refreshServiceUnseen();
  const onFocus = () => {
    if (!document.hidden) void refreshServiceUnseen();
  };
  const onClick = (event) => {
    const row=event.target.closest?.('[data-preliminary-id]');
    if(row){void markPreliminarySeen(row.dataset.preliminaryId);return;}
    const record=event.target.closest?.('[data-journal-list-record]');
    if(record){void markRecordsSeen([record.dataset.journalListRecord]);return;}
    const listButton = event.target.closest?.('[data-view-navigation] [data-view="list"]');
    if (!listButton || !isProfessionalJournalMounted()) return;
    const marker=event.target.closest?.('[data-service-unseen-list-badge]');
    const preliminary=getServiceUnseenState().items.find(item=>item.entityType==='preliminary-booking');
    if(marker&&preliminary){event.preventDefault();event.stopPropagation();window.dispatchEvent(new CustomEvent('professional:preliminary-unseen-open',{detail:preliminary}));return;}
    // Opening List in another workplace is not reading its unseen records.
    // The existing List click acknowledges only the records actually in view.
    queueMicrotask(()=>{
      const visible=new Set([...document.querySelectorAll('[data-journal-context="professional"] [data-journal-list-record]')].map(row=>row.dataset.journalListRecord));
      const ids=[...unseenRecordIds()].filter(id=>visible.has(id));
      if(ids.length)void markRecordsSeen(ids);
    });
  };

  window.addEventListener('va-tools:service-unseen-refresh', onRefresh);
  window.addEventListener('focus', onFocus);
  document.addEventListener('visibilitychange', onFocus);
  document.addEventListener('click', onClick, true);

  void refreshServiceUnseen();
  const interval = window.setInterval(() => {
    if (!document.hidden) void refreshServiceUnseen();
  }, REFRESH_INTERVAL_MS);

  return () => {
    disposed = true;
    observer.disconnect();
    window.clearInterval(interval);
    window.removeEventListener('va-tools:service-unseen-refresh', onRefresh);
    window.removeEventListener('focus', onFocus);
    document.removeEventListener('visibilitychange', onFocus);
    document.removeEventListener('click', onClick, true);
    initialized = false;
  };
}

if (typeof window !== 'undefined') startServiceUnseenRuntime();
