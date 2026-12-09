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
  return '<nav class="journal-mobile-day-pager" aria-label="Рабочие пространства дня" data-journal-mobile-day-pager'+(arrows?'':' hidden')+'>'
    + (arrows ? arrow(-1) : '')
    + '<output tabindex="-1" aria-live="polite" data-journal-mobile-day-current="' + escapeHtml(String(page.key)) + '"><strong title="' + name + '">' + name + '</strong>' + position + '</output>'
    + (arrows ? arrow(1) : '') + '</nav>';
}
