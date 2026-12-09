import { compactButton, WORKPLACES_ICON } from '../ui/buttons/index.js';
import { escapeHtml } from '../ui/utils/escape-html.js';

export function mobileDayWorkplacePages(catalog, activeIds, shownIds) {
  return catalog.filter(item => item?.key && shownIds.has(String(item.key)))
    .sort((left, right) => Number(activeIds.has(String(right.key))) - Number(activeIds.has(String(left.key))));
}

export function mobileDayPager(pages, index, { graph = false, month = false, list = false, mobileList = false } = {}) {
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
  const mode=list||mobileList?'списка':graph?'графика':month?'месяца':'дня';
  const marker=mobileList?'data-journal-mobile-list-pager':list?'data-journal-list-pager':graph?'data-journal-graph-pager':month?'data-journal-month-pager':'data-journal-mobile-day-pager';
  const home=list?'<span class="journal-list-workplace-icon" aria-hidden="true">'+WORKPLACES_ICON+'</span>':'';
  return '<nav class="journal-mobile-day-pager" aria-label="Рабочие пространства '+mode+'" '+marker+(arrows||graph||list||mobileList?'':' hidden')+'>'
    + (arrows ? arrow(-1) : '')
    + '<output tabindex="-1" aria-live="polite" data-journal-mobile-day-current="' + escapeHtml(String(page.key)) + '">' + home + '<strong title="' + name + '">' + name + '</strong>' + position + '</output>'
    + (arrows ? arrow(1) : '') + '</nav>';
}

export function renderCalendarWorkplacePager(holder, pages, selectedId, onSelect, { graph = false } = {}) {
  if (!holder) return;
  const index = pages.findIndex(place=>String(place.key)===String(selectedId));
  holder.innerHTML = mobileDayPager(pages,index,{graph,month:!graph});
  bindWorkplacePager(holder,pages,index,onSelect);
}

export function bindWorkplacePager(holder,pages,index,onSelect) {
  holder.querySelectorAll('[data-journal-workplace-step]').forEach(control=>{
    control.addEventListener('click',()=>{
      const next = pages[index + Number(control.dataset.journalWorkplaceStep)];
      if (next) onSelect(String(next.key));
      holder.querySelector('[data-journal-mobile-day-current]')?.focus({preventScroll:true});
    });
  });
}
