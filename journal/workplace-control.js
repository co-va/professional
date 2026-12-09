import { ALL_WORKPLACES_ID, button, modal, mountModal, select } from '../ui/ui.js';
import { ADD_ICON } from '../ui/buttons/index.js';
import { compactCheck } from '../ui/selection/check-list.js';
import { escapeHtml } from '../ui/utils/escape-html.js';

const WORKPLACE_FALLBACK_COLOR = '#212529';

function recordCountText(count = 0) {
  return `${Math.max(0, Number(count) || 0)} записей`;
}

function monthStatsText(stats = null) {
  const days = Math.max(0, Number(stats?.days) || 0);
  const totalMinutes = Math.max(0, Number(stats?.totalMinutes) || 0);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = String(totalMinutes % 60).padStart(2, '0');
  const ending = days % 100 >= 11 && days % 100 <= 14
    ? 'дней'
    : days % 10 === 1 ? 'день' : days % 10 >= 2 && days % 10 <= 4 ? 'дня' : 'дней';
  return `${days} ${ending} · ${hours} ч ${minutes} м`;
}

function workplaceMeta(workplace = {}, count = 0) {
  const range = workplace?.from && workplace?.to ? `${workplace.from} - ${workplace.to}` : '';
  return [range, recordCountText(count)].filter(Boolean).join(' · ');
}

/**
 * Journal-owned selector markup; can be mounted directly into an existing X sheet.
 * Shared Select owns the picker, while Journal owns workplace options and counters.
 */
export function journalWorkplaceSelect({
  workplaces = [],
  workplaceId = '',
  recordCounts = {},
  aggregateCount = 0,
  month = false,
  list = false,
  aggregateStats = null,
  workplaceStats = {},
  metaPending = false,
} = {}) {
  const options = [{
    value: ALL_WORKPLACES_ID,
    label: list ? 'Общий список' : month ? 'Общий график' : 'График дня',
    meta: metaPending ? '' : month ? monthStatsText(aggregateStats) : recordCountText(aggregateCount),
    indicatorColor: '',
  }];

  for (const workplace of Array.isArray(workplaces) ? workplaces : []) {
    const key = String(workplace?.key || workplace?.workplaceId || '');
    if (!key) continue;
    options.push({
      value: key,
      label: workplace?.name || 'Без названия',
      meta: metaPending ? '' : month ? monthStatsText(workplaceStats?.[key]) : workplaceMeta(workplace, recordCounts?.[key]),
      indicatorColor: workplace?.indicatorColor || workplace?.color || WORKPLACE_FALLBACK_COLOR,
    });
  }

  return select({
    // Journal X has no visual heading: the mode is clear from the selected value.
    // Keep the explicit aria name below for assistive technology.
    name: 'journalWorkplaceMode',
    value: workplaceId || ALL_WORKPLACES_ID,
    options,
    aria: list ? 'Выбор списка записей' : month ? 'Выбор графика месяца' : 'Режим рабочего поля журнала',
    data: 'data-journal-workplace-select',
  });
}

/**
 * Update only option metadata on an already displayed Journal X.
 * No selector replacement, no new handlers, and no action/button mutations.
 */
export function updateJournalWorkplaceMetas(layer, {
  workplaces = [], recordCounts = {}, aggregateCount = 0,
  month = false, aggregateStats = null, workplaceStats = {},
} = {}) {
  if (!layer?.isConnected) return false;
  const input = layer.querySelector('input[name="journalWorkplaceMode"]');
  const trigger = layer.querySelector('[data-ui-select-trigger][data-journal-workplace-select]');
  if (!input || !trigger) return false;
  let options;
  try {
    options = JSON.parse(trigger.dataset.options || '[]');
  } catch {
    return false;
  }
  if (!Array.isArray(options)) return false;
  const byId = new Map((Array.isArray(workplaces) ? workplaces : [])
    .map((workplace) => [String(workplace?.key || workplace?.workplaceId || ''), workplace]));
  const updated = options.map((option) => {
    const id = String(option?.value || '');
    const meta = id === ALL_WORKPLACES_ID
      ? (month ? monthStatsText(aggregateStats) : recordCountText(aggregateCount))
      : (month
        ? monthStatsText(workplaceStats?.[id])
        : workplaceMeta(byId.get(id) || {}, recordCounts?.[id]));
    return { ...option, meta };
  });
  trigger.dataset.options = JSON.stringify(updated);
  const selected = updated.find((item) => item.value === input.value);
  const meta = trigger.querySelector('.ui-select__meta');
  if (meta && selected) {
    meta.textContent = selected.meta;
    meta.hidden = !selected.meta;
  }
  return true;
}

/** Opens a dedicated X sheet for the Journal Day / Month workplace chooser. */
export function openJournalWorkplaceControl({
  workplaces = [],
  workplaceId = '',
  recordCounts = {},
  aggregateCount = 0,
  month = false,
  list = false,
  aggregateStats = null,
  workplaceStats = {},
  availableWorkplaces = [],
  onSelect = () => {},
  onAdd = () => {},
} = {}) {
  const selectorMarkup = journalWorkplaceSelect({
    workplaces, workplaceId, recordCounts, aggregateCount, month, list, aggregateStats, workplaceStats,
  });
  const main = mountModal(document.body, modal(
    `<div class="compact-form">${selectorMarkup}${availableWorkplaces.length ? button('+ Рабочее пространство', { data: 'data-journal-workplace-add' }) : ''}</div>`,
    { variant: 'x', surface: 'app', title: 'Рабочее пространство', className: 'modal--form-sheet' },
  ));
  const input = main?.querySelector('input[name="journalWorkplaceMode"]');
  input?.addEventListener('change', () => {
    const nextId = String(input.value || '');
    if (!nextId) return;
    main.v2Close?.();
    onSelect(nextId);
  });
  main?.querySelector('[data-journal-workplace-add]')?.addEventListener('click', () => {
    main.v2Close?.();
    onAdd();
  });
  return main;
}


// Mobile Journal uses the same anchored menu presentation as the Stock scope
// picker, not the V settings sheet. Selection and schedule are independent.
export function openJournalWorkplaceDropdown(anchor, {
  workplaces = [], workplaceId = ALL_WORKPLACES_ID, activeIds = new Set(),
  busyIds = new Set(), mode = 'day', aggregateLabel = 'График дня', includeAggregate = true,
  selectedIds = null, onVisibility = () => {}, onSelect = () => {}, onSchedule = () => {}, recordCounts = {}, aggregateCount = 0, workplaceStats = {}, aggregateStats = null,
} = {}) {
  if (!anchor?.isConnected) return null;
  const day = mode === 'day';
  const columns = mode === 'columns';
  const options = workplaces.filter(item => String(item?.key || ''));
  const row = item => {
    const id = String(item.key);
    const scheduled = activeIds.has(id);
    const selected = selectedIds ? selectedIds.has(id) : id === workplaceId;
    const label = item.name || 'Без названия';
    const meta = day || columns ? (scheduled ? workplaceMeta(item,recordCounts[id]) : columns ? 'Выходной' : 'Без расписания') : mode==='month' ? monthStatsText(workplaceStats[id]) : recordCountText(recordCounts[id]);
    const indicator = '<span class="ui-selector__option-indicator" style="--ui-select-indicator:'+escapeHtml(item.indicatorColor||item.color||WORKPLACE_FALLBACK_COLOR)+'" aria-hidden="true"></span>';
    const choice = button(indicator+'<span class="journal-workplace-choice-copy"><span>'+escapeHtml(label)+'</span>'+(meta?'<small>'+escapeHtml(meta)+'</small>':'')+'</span>'+(selected&&!columns?'<span class="inventory-storage-selected" aria-hidden="true">✓</span>':''),{
      variant:'secondary', data:'data-journal-workplace-choice="'+escapeHtml(id)+'" aria-pressed="'+selected+'"', aria:label,
    });
    const check = day ? compactCheck({checked:scheduled,disabled:scheduled&&busyIds.has(id),aria:'Рабочий день: '+label,data:'data-journal-workplace-schedule="'+escapeHtml(id)+'"'}) : columns ? compactCheck({checked:selected,aria:'Показать: '+label,data:'data-journal-workplace-visible="'+escapeHtml(id)+'"'}) : '';
    return '<div class="people-action-menu inventory-storage-choice-row journal-workplace-choice-row">'+choice+check+'</div>';
  };
  const aggregateMeta = mode==='month'?monthStatsText(aggregateStats):recordCountText(aggregateCount);
  const aggregate = '<div class="people-action-menu inventory-storage-choice-row">'+button('<span class="journal-workplace-choice-copy"><span>'+escapeHtml(aggregateLabel)+'</span><small>'+escapeHtml(aggregateMeta)+'</small></span>'+(workplaceId===ALL_WORKPLACES_ID?' <span class="inventory-storage-selected" aria-hidden="true">✓</span>':''),{variant:'secondary',data:'data-journal-workplace-choice="'+ALL_WORKPLACES_ID+'" aria-pressed="'+(workplaceId===ALL_WORKPLACES_ID)+'"',aria:aggregateLabel})+'</div>';
  const scheduled = day ? options.filter(item=>activeIds.has(String(item.key))) : options;
  const available = day ? options.filter(item=>!activeIds.has(String(item.key))) : [];
  const add = available.length ? '<div class="journal-workplace-available-label">'+ADD_ICON+'<span>Рабочее пространство</span></div>'+available.map(row).join('') : '';
  const popup = mountModal(anchor,modal('<div class="inventory-storage-picker journal-workplace-dropdown">'+(includeAggregate?aggregate:'')+scheduled.map(row).join('')+add+'</div>',{
    title:'Рабочее пространство',variant:'x',xRole:'action',surface:'app',className:'people-action-popup inventory-storage-picker-x journal-workplace-popup',
  }));
  if(!popup)return null;
  popup.querySelectorAll('[data-journal-workplace-choice]').forEach(control=>control.addEventListener('click',()=>{
    const id=control.dataset.journalWorkplaceChoice;
    if(id===ALL_WORKPLACES_ID?!includeAggregate:!options.some(item=>String(item.key)===id))return;
    popup.v2Close?.();
    // Selecting a workplace is a view change; only its checkbox edits WorkPlan.
    if(columns)onVisibility(id,!selectedIds?.has(id));
    else if(includeAggregate&&day&&id!==ALL_WORKPLACES_ID&&!activeIds.has(id))onSchedule(id,true);
    else onSelect(id);
  }));
  popup.querySelectorAll('[data-journal-workplace-visible]').forEach(control=>control.addEventListener('change',()=>{
    const id=control.dataset.journalWorkplaceVisible,checked=control.checked;
    popup.v2Close?.();
    onVisibility(id,checked);
  }));
  popup.querySelectorAll('[data-journal-workplace-schedule]').forEach(control=>control.addEventListener('change',()=>{
    const id=control.dataset.journalWorkplaceSchedule,checked=control.checked;
    if(control.disabled||checked===activeIds.has(id))return;
    popup.v2Close?.();
    onSchedule(id,checked);
  }));
  return popup;
}
