import { escapeHtml } from './escape-html.js';

export function statusMarkMarkup(mark) {
  if (!mark) return '';
  const label = escapeHtml(mark.label || '');
  const expiry = Number.isFinite(mark.expiresAt) ? ` data-status-expires-at="${mark.expiresAt}" role="img"` : '';
  return `<span class="list-entry__status-mark"${expiry} title="${label}" aria-label="${label}">${escapeHtml(mark.symbol || '')}</span>`;
}
