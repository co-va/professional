import { text, dataAttributes } from './html.js';
import { ACCOUNT_SETTINGS_ICON, WORKPLACES_ICON } from '../buttons/index.js';
import { v2BackIcon } from './z-affordance.js';

const STACKED_TITLE_LABEL_STYLE = 'display:block;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis';
const STACKED_TITLE_SUBTITLE_BASE = 'display:block;min-width:0;margin-top:1px;color:#fff;font-size:13px;line-height:1.1;font-weight:600;opacity:.82';
const STACKED_TITLE_SUBTITLE_STYLE = STACKED_TITLE_SUBTITLE_BASE + ';white-space:nowrap;overflow:hidden;text-overflow:ellipsis';
const FIXED_LINES_TITLE_SUBTITLE_STYLE = STACKED_TITLE_SUBTITLE_BASE + ';white-space:pre;font-variant-numeric:tabular-nums';

function defaultChatBadge() {
  if (typeof globalThis === 'undefined') return 0;
  const value = Number(globalThis.__VA_TOOLS_ACCOUNT_UNREAD__?.total || 0);
  return Number.isFinite(value) ? Math.max(0, Math.trunc(value)) : 0;
}

function avatarControl(slot = {}) {
  if (!slot || slot.hidden) return '';
  const label = text(slot.label || '');
  const image = String(slot.image || '').trim();
  const initials = text(slot.initials || (slot.label || '').split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join('').toUpperCase());
  const body = image
    ? `<span class="v2-header__avatar" style="--v2-avatar:url('${text(image)}');--v2-avatar-position:${text(slot.imagePosition || '50% 50%')}" aria-hidden="true"></span>`
    : `<span class="v2-header__avatar v2-header__avatar--initials" aria-hidden="true">${initials || label.slice(0, 1)}</span>`;
  const control = slot.data
    ? `<button type="button" class="v2-header__control v2-header__control--avatar"${dataAttributes(slot.data)} aria-label="${text(slot.aria || label)}">${body}</button>`
    : `<div class="v2-header__control v2-header__control--avatar" aria-hidden="true">${body}</div>`;
  return `<div class="v2-header__slot v2-header__slot--a">${control}</div>`;
}

function titleControl(slot = '') {
  if (!slot || typeof slot !== 'object') return `<h1 class="v2-header__title">${text(slot)}</h1>`;
  const label = text(slot.label || '');
  const subtitle = text(slot.subtitle || '');
  const subtitleStyle = slot.subtitleLines ? FIXED_LINES_TITLE_SUBTITLE_STYLE : STACKED_TITLE_SUBTITLE_STYLE;
  const content = `<span class="v2-header__title-label"${subtitle ? ` style="${STACKED_TITLE_LABEL_STYLE}"` : ''}>${label}</span>${subtitle ? `<span class="v2-header__title-subtitle" style="${subtitleStyle}">${subtitle}</span>` : ''}`;
  if (slot.data) {
    return `<button type="button" class="v2-header__title v2-header__title-control"${dataAttributes(slot.data)} aria-label="${text(slot.aria || label)}">${content}</button>`;
  }
  const aria = slot.aria || (slot.subtitleLines && subtitle ? (slot.label || '') + ', ' + (slot.subtitle || '') : slot.label || '');
  return `<div class="v2-header__title" aria-label="${text(aria)}">${content}</div>`;
}

function actionControl(slot = {}, role = '') {
  if (!slot || slot.hidden) return '';
  const label = text(slot.label || '');
  const kind = slot.kind || 'text';
  const aria = text(slot.aria || slot.label || role);
  if(kind==='counter'&&role==='c')return `<div class="v2-header__slot v2-header__slot--c"><output class="v2-header__counter" aria-live="polite" aria-label="${aria}">${label}</output></div>`;
  const badgeValue = slot.badge == null && kind === 'chat' ? defaultChatBadge() : Number(slot.badge || 0);
  const badge = badgeValue > 0 ? `<span class="v2-header__badge">${Math.min(99, badgeValue)}</span>` : '';
  const variant = slot.variant === 'danger' ? 'danger' : (slot.variant === 'white' || slot.variant === 'secondary' ? 'white' : '');
  const variantClass = variant ? ` v2-header__control--${variant}` : '';
  let body = label;
  if (kind === 'mode') {
    body = '<span class="v2-header__icon v2-header__icon--mode" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M4 7h12M13 4l3 3-3 3M20 17H8M11 14l-3 3 3 3"></path></svg></span>';
  } else if (kind === 'chat') {
    body = '<span class="v2-header__icon v2-header__icon--chat" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M12 4c-4.7 0-8 2.8-8 6.7 0 2.5 1.4 4.6 3.8 5.8L7.2 20l3.6-2.1c.4.1.8.1 1.2.1 4.7 0 8-2.8 8-7.3S16.7 4 12 4Z"></path></svg></span>';
  } else if (kind === 'contacts') {
    body = '<span class="v2-header__icon" aria-hidden="true"><svg viewBox="0 0 24 24"><circle cx="7" cy="8" r="2.2"></circle><path d="M3.8 14.5c.7-2.1 1.8-3.1 3.2-3.1s2.5 1 3.2 3.1M13 7h7M13 12h7M13 17h7"></path></svg></span>';
  } else if (kind === 'attachment') {
    body = '<span class="v2-header__icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="m8.5 12.5 6.2-6.2a3.2 3.2 0 0 1 4.5 4.5l-8.3 8.3a5 5 0 0 1-7.1-7.1l8.1-8.1"></path></svg></span>';
  } else if (kind === 'settings') {
    body = '<span class="v2-header__icon" aria-hidden="true"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"></circle><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6 7 7M17 17l1.4 1.4M18.4 5.6 17 7M7 17l-1.4 1.4"></path></svg></span>';
  } else if (kind === 'back') {
    body = '<span class="v2-header__back" aria-hidden="true">‹</span>';
  } else if (kind === 'h-back') {
    body = v2BackIcon();
  }
  return `<div class="v2-header__slot v2-header__slot--${role}"><button type="button" class="v2-header__control v2-header__control--${kind}${variantClass}"${dataAttributes(slot.data)} aria-label="${aria}"${slot.disabled ? ' disabled' : ''}>${body}${badge}</button></div>`;
}

export function v2Header({ a = null, b = '', c = null, d = null, desktopAccount = '', desktopContextRedundant = false, desktopToolbar = false, desktopContext = '', desktopProfileAllowed = false, desktopWorkplacesAllowed = false, desktopWorkplacesActive = false } = {}) {
  const title = titleControl(b);
  const headerClasses = ['v2-header', c && !c.hidden ? 'has-c' : '', d && !d.hidden ? 'has-d' : ''].filter(Boolean).join(' ');
  return `<header class="${headerClasses}" data-v2-header${desktopContextRedundant ? ' data-v2-desktop-context-redundant' : ''}>
    ${avatarControl(a)}
    ${desktopToolbar ? `<div class="v2-desktop-toolbar-context"><span>Кабинет</span><span class="v2-desktop-toolbar-divider">/</span><span>${text(desktopContext)}</span></div><div class="v2-desktop-toolbar-user">${desktopProfileAllowed ? `<button type="button" data-desktop-profile>${text(desktopAccount)}</button>` : `<span>${text(desktopAccount)}</span>`}${desktopWorkplacesAllowed ? `<button type="button" data-desktop-workplaces aria-label="Рабочие пространства" title="Рабочие пространства"${desktopWorkplacesActive ? ' aria-current="page"' : ''}>${WORKPLACES_ICON}</button>` : ''}<button type="button" data-desktop-notices aria-label="Уведомления"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18s-3-2-3-9"></path><path d="M10 21h4"></path></svg></button><button type="button" data-desktop-account-menu aria-label="Аккаунт" title="Аккаунт">${ACCOUNT_SETTINGS_ICON}</button></div>` : desktopAccount ? `<span class="v2-header__desktop-account">${text(desktopAccount)}</span>` : ''}
    ${title}
    ${actionControl(c, 'c')}
    ${actionControl(d, 'd')}
  </header>`;
}
