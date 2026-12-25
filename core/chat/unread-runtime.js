import { apiRequest, getAuthToken } from '../auth.js';
import { getPlatformSupportSummary } from '../communications/platform-support.js';
import { publishChatUnreadCount, syncApplicationBadge } from '../notifications/app-badge.js';
import { refreshServiceUnseen } from '../notifications/service-unseen.js';

const CHAT_UNREAD_KEY = '__VA_TOOLS_CHAT_UNREAD__';
let refreshBusy = false;
let refreshQueued = false;
let pendingReadRow = null;
let timer = null;
let appReadyRefreshDone = false;
let badgeToken=null,clientUnread=0,supportUnread=0;

function normalizedCount(value) {
  return Math.max(0, Math.trunc(Number(value) || 0));
}

function professionalUnread(conversations = []) {
  return (Array.isArray(conversations) ? conversations : [])
    .reduce((sum, conversation) => sum + normalizedCount(conversation?.unreadCount), 0);
}

function syncHeaderBadges(total) {
  if (typeof document === 'undefined') return;
  const combined = normalizedCount(total);
  document.querySelectorAll('.v2-header__control--chat').forEach((button) => {
    const count=button.hasAttribute('data-v2-workspace-support')?supportUnread:combined;
    let badge = button.querySelector(':scope > .v2-header__badge');
    if (count <= 0) {
      badge?.remove();
      return;
    }
    if (!badge) {
      badge = document.createElement('span');
      badge.className = 'v2-header__badge';
      button.append(badge);
    }
    const next = String(Math.min(99, count));
    if (badge.textContent !== next) badge.textContent = next;
  });
}

function syncThreadUnreadRows() {
  if (typeof document === 'undefined') return;
  document.querySelectorAll('[data-chat-thread]').forEach((row) => {
    const indicator = row.querySelector('.list-entry__right small');
    const label = String(indicator?.textContent || '').replace(/^🔴\s*/u, '');
    const unread = /\d+\s+нов/i.test(label);
    if (indicator && unread && indicator.textContent !== `🔴 ${label}`) {
      indicator.textContent = `🔴 ${label}`;
    }
    if (row.classList.contains('chat-thread--unread') !== unread) {
      row.classList.toggle('chat-thread--unread', unread);
    }
  });
}

function publish(total) {
  const count = publishChatUnreadCount(total);
  syncHeaderBadges(count);
  syncThreadUnreadRows();
  syncApplicationBadge();
  return count;
}

async function loadTotal() {
  const token=getAuthToken();
  if(token!==badgeToken){badgeToken=token;clientUnread=0;supportUnread=0;}
  if(!token)return 0;
  const [client,support]=await Promise.allSettled([
    apiRequest('/communications/messenger/conversations').then(async response=>{
      if(response.status===403)return 0; // client chat is not entitled
      const conversations=await response.json();
      if(!response.ok||!Array.isArray(conversations))throw new Error('Не удалось загрузить Messenger');
      return professionalUnread(conversations);
    }),
    getPlatformSupportSummary(),
  ]);
  if(getAuthToken()!==token||badgeToken!==token)return null;
  if(client.status==='fulfilled')clientUnread=client.value;
  if(support.status==='fulfilled'){
    supportUnread=normalizedCount(support.value?.unreadCount);
    window.dispatchEvent(new CustomEvent('va-tools:platform-support-summary',{detail:support.value}));
  }
  return clientUnread+supportUnread;
}

export async function refreshChatUnread() {
  if (refreshBusy) {
    refreshQueued = true;
    return;
  }
  refreshBusy = true;
  try {
    const total=await loadTotal();
    if(total!==null)publish(total);
  } catch {
    // Authentication and network readiness are owned by their runtimes.
  } finally {
    refreshBusy = false;
    if (refreshQueued) {
      refreshQueued = false;
      queueMicrotask(() => void refreshChatUnread());
    }
  }
}

function clearPendingReadRow() {
  if (!pendingReadRow?.isConnected) {
    pendingReadRow = null;
    return;
  }
  pendingReadRow.classList.remove('chat-thread--unread');
  const indicator = pendingReadRow.querySelector('.list-entry__right small');
  if (/\d+\s+нов/i.test(String(indicator?.textContent || ''))) indicator.remove();
  if (!pendingReadRow.querySelector('.list-entry__right > *')) pendingReadRow.querySelector('.list-entry__right')?.remove();
  pendingReadRow = null;
}

function scheduleRefresh() {
  if (timer) window.clearTimeout(timer);
  timer = window.setTimeout(() => {
    timer = null;
    void refreshChatUnread();
  }, 80);
}

if (typeof document !== 'undefined') {
  document.addEventListener('click', (event) => {
    const row = event.target.closest?.('[data-chat-thread]');
    if (row) pendingReadRow = row;
  }, true);

  const observer = new MutationObserver(() => {
    const current = normalizedCount(globalThis[CHAT_UNREAD_KEY]?.total);
    syncHeaderBadges(current);
    syncThreadUnreadRows();
    syncApplicationBadge();
    if (!appReadyRefreshDone && document.querySelector('[data-v2-app]')) {
      appReadyRefreshDone = true;
      scheduleRefresh();
    }
  });
  observer.observe(document.documentElement, { childList: true, subtree: true });
}

if (typeof window !== 'undefined') {
  window.addEventListener('va-tools:chat-thread-read', () => {
    clearPendingReadRow();
    void refreshChatUnread();
  });
  window.addEventListener('va-tools:chat-unread-refresh', () => void refreshChatUnread());
  window.addEventListener('professional:auth-logout',()=>{badgeToken=null;clientUnread=0;supportUnread=0;publish(0);});
  window.addEventListener('focus', () => void refreshChatUnread());
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) void refreshChatUnread();
  });

  navigator.serviceWorker?.addEventListener?.('message', (event) => {
    if (event.data?.type !== 'va-tools:push-unread') return;
    void refreshChatUnread();
    void refreshServiceUnseen();
  });

  void refreshChatUnread();
  void refreshServiceUnseen();
  window.setInterval(() => {
    if (!document.hidden) void refreshChatUnread();
  }, 15_000);
}
