import { escapeHtml } from '../utils/escape-html.js';

export const CLIENT_PROFILE_ICON = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="7.5" r="3.3"/><path d="M5 20v-1a7 7 0 0 1 14 0v1"/></svg>';

export const ADD_ICON = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>';

// Desktop Excel entry uses the same symbol in every business module.
export const DATA_EXCHANGE_ICON = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 3v18m-4-4 4 4 4-4M17 21V3m-4 4 4-4 4 4"/></svg>';

// Existing Excel export symbol shared by the export menu and direct export.
export const DATA_EXPORT_ICON = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 16V3m-5 5 5-5 5 5M4 16v4h16v-4"/></svg>';

// Canonical Desktop Excel action labels, taken unchanged from Contacts.
const DESKTOP_EXCEL_ACTION_LABELS = {
  history: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="2"/><path d="M8 9h8M8 13h8M8 17h5"/></svg><span>История загрузок</span>',
  export: DATA_EXPORT_ICON + '<span>Выгрузить</span>',
  import: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v13m-5-5 5 5 5-5M4 16v4h16v-4"/></svg><span>Загрузить</span>',
  template: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 3H5v18h14V8l-5-5Zm0 0v5h5M8 12h8m-8 4h8m-4-4v4"/></svg><span>Скачать шаблон</span>',
};
export function desktopExcelActionLabel(key, fallback = '') {
  return DESKTOP_EXCEL_ACTION_LABELS[key] || escapeHtml(fallback);
}

// Financial operations (income/expense), identical in Cash and DDS.
export const FINANCE_OPERATIONS_ICON = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6.5 5.5v13M1 12h11M16 12h7"/></svg>';

// Shared desktop toolbar symbols; retain the existing button geometry.
// Operations menu: distinct from Add, View and the bulk data editor.
export const OPERATIONS_MENU_ICON = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="5" cy="12" r="1.5"/><circle cx="12" cy="12" r="1.5"/><circle cx="19" cy="12" r="1.5"/></svg>';
export const BULK_ICON = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m3 6 2 2 4-4M3 13l2 2 4-4M3 20l2 2 4-4M12 6h9M12 13h9M12 20h9"/></svg>';
export const ACCOUNT_SETTINGS_ICON = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="9" cy="7" r="3.3"/><path d="M2.5 20v-1.6a5.6 5.6 0 0 1 5.6-5.6h2.1a5.5 5.5 0 0 1 2.2.5"/><circle cx="18" cy="18" r="3.2"/><circle cx="18" cy="18" r="1"/><path d="M18 13.3v1.5m0 6.4v1.5m-4.7-4.7h1.5m6.4 0h1.5m-8-3.3 1 1m4.6 4.6 1 1m0-6.6-1 1m-4.6 4.6-1 1"/></svg>';
export const ACCOUNT_PASSWORD_ICON = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="8" cy="8" r="4"/><path d="m11 11 8 8m-3-3 2-2m0 4 2-2"/></svg>';
export const ACCOUNT_EXIT_ICON = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4m7 14 5-5-5-5m5 5H9"/></svg>';
export const VIEW_ICON = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/></svg>';
// The same gift-box geometry is used by Loyalty navigation and Person programs.
export const PROGRAMS_ICON_PATH = '<rect x="3" y="8" width="18" height="4" rx="1"/><path d="M5 12v9h14v-9M12 8v13"/><path d="M12 8H7.5A2.5 2.5 0 1 1 10 5.5L12 8Zm0 0h4.5A2.5 2.5 0 1 0 14 5.5L12 8Z"/>';
export const PROGRAMS_ICON = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + PROGRAMS_ICON_PATH + '</svg>';
export const GROUP_ICON = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 4h8l10 10-7 7L3 10V4Z"/><circle cx="7.5" cy="8.5" r="1"/></svg>';

// Approved Service Z2 H actions; same outline geometry as the existing toolbar icons.
// The same non-interactive workplace glyph is also used in catalogue metadata.
export const WORKPLACES_ICON = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m3 10 9-7 9 7M5 9v12h14V9M9 21v-8h6v8"></path></svg>';
export const WORKPLACE_ADD_ICON = ADD_ICON;
export const CALENDAR_ICON = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4m10-4v4M3 10h18m-13 5h2m4 0h2m-8 3h2"/></svg>';
export const CALENDAR_OFF_ICON = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4m10-4v4M3 10h18m-12 5h6"/></svg>';
export const WORKING_TIME_ICON = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 6.5V12L16 14"/></svg>';
export const Z_REPORT_ICON = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 3L8.5 5L12 3L15.5 5L19 3V21L15.5 19L12 21L8.5 19L5 21Z"/><path d="M9 8H15L9 16H15"/></svg>';
export const COUNTERPARTY_ICON_PATH = '<path d="M3 21V5h12v16M15 10h6v11M1 21h22M7 9h4M7 13h4M7 17h4M18 14h1M18 17h1"/>';
export const COUNTERPARTY_ICON = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+COUNTERPARTY_ICON_PATH+'</svg>';
export const STORAGE_ICON = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m12 2 9 5v10l-9 5-9-5V7l9-5ZM3 7l9 5 9-5M12 12v10M7.5 4.5l9 5"/></svg>';
export const STORAGE_TOTAL_ICON = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m12 2 4.5 2.5v5L12 12 7.5 9.5v-5L12 2ZM7.5 4.5 12 7l4.5-2.5M12 7v5M6 12l4.5 2.5v5L6 22l-4.5-2.5v-5L6 12Zm-4.5 2.5L6 17l4.5-2.5M6 17v5m12-10 4.5 2.5v5L18 22l-4.5-2.5v-5L18 12Zm-4.5 2.5L18 17l4.5-2.5M18 17v5"/></svg>';
export const STORAGE_ADD_ICON = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 2 8 4.5v5L9 16l-8-4.5v-5L9 2ZM1 6.5 9 11l8-4.5M9 11v5m-4-11.75 8 4.5M19 14v8m-4-4h8"/></svg>';
export const ANALYTICS_ICON = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 3v18h18M7 16l5-5 4 3 5-7"/><path d="M17 7h4v4"/></svg>';
export const HISTORY_ICON = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 1 1 2.6 6.4M3 12V5m0 7h7M12 7v5l3 2"/></svg>';
export const SALE_ICON = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m8 10 4-7 4 7M3 10h18l-2.5 10h-13L3 10ZM2 10h20M9 13.5v3M15 13.5v3"/></svg>';
export const CONSUMABLES_ICON = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m12 7-7.5-4.5L1 7l7.5 4.5L12 7Zm0 0 7.5-4.5L23 7l-7.5 4.5L12 7ZM3.5 8.5v9L12 22l8.5-4.5v-9M12 12v10"/></svg>';

// Program duplication creates a new entity; it is not clipboard copy.
export const PROGRAM_DUPLICATE_ICON = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="13" height="9" rx="2"/><rect x="8" y="15" width="13" height="7" rx="2"/><path d="M19 4v7 M15.5 7.5h7"/></svg>';

// Full-size destructive tool icon; keep Compact remove (×) unchanged.
export const TRASH_ICON = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7M14 10v7"/></svg>';

const BUTTON_VARIANTS = {
  primary: '',
  'delete-outline': 'ui-button--delete-outline',
  secondary: 'ui-button--secondary',
  pearl: 'ui-button--pearl',
  danger: 'ui-button--danger',
  critical: 'ui-button--critical',
  outline: 'ui-button--outline',
};

export function button(label, { className = '', data = '', type = 'button', aria = '', variant = 'primary', disabled = false } = {}) {
  if (/^назад$/i.test(String(label || '').trim())) return '';
  const variantClass = BUTTON_VARIANTS[variant || 'primary'] ?? BUTTON_VARIANTS.secondary;
  if (label === '+') { label = ADD_ICON; aria ||= 'Добавить'; }
  const iconOnly = typeof label === 'string' && /^<svg\b[^>]*>[\s\S]*<\/svg>$/.test(label.trim()) && !['danger','critical','delete-outline'].includes(variant);
  return `<button type="${type}" class="ui-button ${variantClass} ${className}${iconOnly ? ' ui-button--icon' : ''}" ${data}${aria ? ` aria-label="${escapeHtml(aria)}"` : ''}${disabled ? ' disabled' : ''}>${label}</button>`;
}

// One Compact control for inline and mini-card actions, date navigation, add, remove, info and copy.
// Kind changes presentation only; data/aria remain owned by the caller.
const SETTINGS_ICON = '<svg class="mini-card__record-action-icon" viewBox="0 0 24 24" width="23" height="23" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10.5 2.5h3l.6 2.2 2.1.9 2-.9 2.1 2.1-.9 2 .9 2.1 2.2.6v3l-2.2.6-.9 2.1.9 2-2.1 2.1-2-.9-2.1.9-.6 2.2h-3l-.6-2.2-2.1-.9-2 .9-2.1-2.1.9-2-.9-2.1-2.2-.6v-3l2.2-.6.9-2.1-.9-2 2.1-2.1 2 .9 2.1-.9Z"/><circle cx="12" cy="12" r="3"/></svg>';
export function compactButton({ kind = 'add', symbol = '', className = '', data = '', aria = '', disabled = false } = {}) {
  const variant = ['add', 'remove', 'info', 'copy', 'settings', 'repeat', 'card', 'previous', 'next', 'document', 'history', 'payment', 'filter', 'sort', 'group', 'storage', 'edit', 'columns', 'bulk', 'hidden', 'profile', 'programs', 'order-defer', 'order-restore'].includes(kind) ? kind : 'info';
  const labels = { add: 'Добавить', remove: 'Удалить', info: 'Информация', copy: 'Скопировать', settings: 'Настроить', repeat: 'Повторить', card: 'Действие карты', previous: 'Предыдущая дата', next: 'Следующая дата', document: 'Документы', history: 'История', payment: 'Платёж / Возврат', filter: 'Фильтр', sort: 'Сортировка', group: 'Группы', storage: 'Склад', edit: 'Редактировать', columns: 'Столбцы таблицы', bulk: 'Операции с выбранными позициями', hidden: 'Скрытые позиции', profile: 'Профиль', programs: 'Программы', 'order-defer':'Перенести позицию', 'order-restore':'Вернуть позицию в исходный заказ' };
  const copyIcon = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="8" y="8" width="11" height="11" rx="2"></rect><path d="M16 8V7a2 2 0 0 0-2-2H7a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h1"></path></svg><span class="small-action-button__done" aria-hidden="true">✓</span>';
  const glyph = variant === 'add' ? '+' : variant === 'remove' ? '×'
    : variant === 'info' ? '<span class="small-action-button__info" aria-hidden="true">i</span>'
    : variant === 'copy' ? copyIcon
    : variant === 'filter' ? '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 4h18l-7 8v6l-4 2v-8z"/></svg>'
    : variant === 'sort' ? '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 4v16m-3-3 3 3 3-3M10 5h11M10 10h8M10 15h5"/></svg>'
    : variant === 'order-defer' ? '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 17 17 6m-7 0h7v7"/></svg>'
    : variant === 'order-restore' ? '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 5 4 10l5 5M4 10h10a5 5 0 0 1 5 5v4"/></svg>'
    : variant === 'programs' ? PROGRAMS_ICON
    : variant === 'group' ? GROUP_ICON
    : variant === 'columns' ? '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="1"/><path d="M9 4v16M15 4v16M3 9h18"/></svg>'
    : variant === 'bulk' ? BULK_ICON
    : variant === 'profile' ? '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="7" cy="8" r="2.2"/><path d="M3.8 14.5c.7-2.1 1.8-3.1 3.2-3.1s2.5 1 3.2 3.1M13 7h7M13 12h7M13 17h7"/></svg>'
    : variant === 'hidden' ? '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 3l18 18M10.6 10.6a2 2 0 0 0 2.8 2.8M9.3 5.3A11.5 11.5 0 0 1 12 5c6 0 10 7 10 7a19 19 0 0 1-3 3.7M6.5 6.5C3.6 8.5 2 12 2 12s4 7 10 7a10 10 0 0 0 4.5-1.1"/></svg>'
    : variant === 'storage' ? STORAGE_ICON
    : variant === 'edit' ? '✎'
    : variant === 'document' ? '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6M8 13h8M8 17h8"/></svg>'
    : variant === 'payment' ? '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2.5" y="5" width="19" height="14" rx="2"/><path d="M3 9h18M6 15h5"/></svg>'
    : variant === 'history' ? HISTORY_ICON
    : variant === 'settings' ? SETTINGS_ICON
    : variant === 'previous' ? '←' : variant === 'next' ? '→'
    : variant === 'repeat' ? escapeHtml(symbol || '↻')
    : escapeHtml(symbol);
  const legacy = variant === 'info' || variant === 'copy'
    ? ` small-action-button small-action-button--${variant}${variant === 'copy' ? ' copy-icon-button' : ''}`
    : '';
  const classes = `ui-compact-button ui-compact-button--${variant}${legacy}${className ? ' ' + escapeHtml(className) : ''}`;
  return `<button type="button" class="${classes}"${data ? ' ' + data.trim() : ''} aria-label="${escapeHtml(aria || labels[variant])}"${disabled ? ' disabled' : ''}>${glyph}</button>`;
}

export function compactAddButton(options = {}) {
  return compactButton({ ...options, kind: 'add' });
}

export function compactRemoveButton(options = {}) {
  return compactButton({ ...options, kind: 'remove' });
}

export function iconButton(label, { className = '', data = '', aria = label } = {}) {
  return `<button type="button" class="icon-button ${className}" ${data} aria-label="${escapeHtml(aria)}">${label}</button>`;
}

export function smallActionButton({ icon = 'info', className = '', data = '', aria = '' } = {}) {
  return compactButton({ kind: icon === 'copy' ? 'copy' : 'info', className, data, aria });
}

export function copyIconButton({ data = '', aria = 'Скопировать' } = {}) {
  return smallActionButton({ icon: 'copy', data, aria });
}

export function setCopyButtonCopied(button, { timeout = 1400 } = {}) {
  if (!(button instanceof HTMLElement)) return;
  const previousAria = button.getAttribute('aria-label') || 'Скопировать';
  button.classList.add('is-copied');
  button.setAttribute('aria-label', 'Скопировано');
  window.setTimeout(() => {
    button.classList.remove('is-copied');
    button.setAttribute('aria-label', previousAria);
  }, Math.max(300, Number(timeout) || 1400));
}

export async function copyTextToClipboard(value) {
  const text = String(value ?? '');
  if (!text) return false;
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text);
    return true;
  }
  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.setAttribute('readonly', '');
  textarea.style.position = 'fixed';
  textarea.style.opacity = '0';
  document.body.appendChild(textarea);
  textarea.select();
  const copied = document.execCommand('copy');
  textarea.remove();
  return copied;
}

export function sheetIconButton({ data = '', aria = 'Открыть список' } = {}) {
  return iconButton('▤', { className: 'sheet-icon-button', data, aria });
}

export function iconButtonGroup(items = []) {
  return `<div class="icon-button-group">${items.join('')}</div>`;
}
