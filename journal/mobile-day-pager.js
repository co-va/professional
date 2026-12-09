import { compactButton } from '../ui/buttons/index.js';
import { escapeHtml } from '../ui/utils/escape-html.js';

export function mobileDayWorkplacePages(catalog, activeIds, shownIds) {
  return catalog.filter(item => item?.key && shownIds.has(String(item.key)))
    .sort((left, right) => Number(activeIds.has(String(right.key))) - Number(activeIds.has(String(left.key))));
}

export function mobileDayPager(pages, index) {
  const page = pages[index];
  if (!page) return '';
  const count = pages.length;
  const name = escapeHtml(page.name || 'Рабочее пространство');
  const arrows = count > 1;
  const arrow = delta => compactButton({
    kind: delta < 0 ? 'previous' : 'next',
    aria: delta < 0 ? 'Предыдущее рабочее пространство' : 'Следующее рабочее пространство',
    data: 'data-journal-workplace-step="' + delta + '"',
    disabled: index + delta < 0 || index + delta >= count,
  });
  const position = arrows ? '<span aria-label="Пространство ' + (index + 1) + ' из ' + count + '">' + (index + 1) + '/' + count + '</span>' : '';
  return '<nav class="journal-mobile-day-pager" aria-label="Рабочие пространства дня" data-journal-mobile-day-pager>'
    + (arrows ? arrow(-1) : '')
    + '<output tabindex="-1" aria-live="polite" data-journal-mobile-day-current="' + escapeHtml(String(page.key)) + '"><strong title="' + name + '">' + name + '</strong>' + position + '</output>'
    + (arrows ? arrow(1) : '') + '</nav>';
}

export function bindMobileDaySwipe(surface, step) {
  let drag = null;
  let suppressClick = false;
  surface.setAttribute('data-journal-mobile-day-swipe', '');
  surface.setAttribute('data-v2-layer-gesture-ignore', '');

  const down = event => {
    if (event.pointerType === 'mouse') return;
    if (event.isPrimary === false || surface.closest('[data-v2-app]')?.classList.contains('has-v2-modal')) {
      drag = null;
      return;
    }
    suppressClick = false;
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY, horizontal: false };
  };
  const move = event => {
    if (drag?.id !== event.pointerId) return;
    const dx = Math.abs(event.clientX - drag.x);
    const dy = Math.abs(event.clientY - drag.y);
    if (!drag.horizontal && Math.max(dx, dy) >= 10) {
      if (dx < dy * 1.4) { drag = null; return; }
      drag.horizontal = true;
      suppressClick = true;
      try { surface.setPointerCapture?.(event.pointerId); } catch { /* No capture for synthetic events. */ }
    }
  };
  const up = event => {
    if (drag?.id !== event.pointerId) return;
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    const horizontal = drag.horizontal && Math.abs(dx) >= 48 && Math.abs(dx) > Math.abs(dy) * 1.4;
    drag = null;
    if (horizontal) step(dx < 0 ? 1 : -1);
  };
  const cancel = () => { drag = null; suppressClick = false; };
  const click = event => {
    if (!suppressClick || event.detail === 0) return;
    suppressClick = false;
    event.preventDefault();
    event.stopPropagation();
  };
  const listeners = [['pointerdown', down], ['pointermove', move], ['pointerup', up], ['pointercancel', cancel], ['click', click, true]];
  listeners.forEach(([type, handler, capture]) => surface.addEventListener(type, handler, capture));
  return () => {
    listeners.forEach(([type, handler, capture]) => surface.removeEventListener(type, handler, capture));
    surface.removeAttribute('data-journal-mobile-day-swipe');
    surface.removeAttribute('data-v2-layer-gesture-ignore');
  };
}
