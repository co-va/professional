import { button, compactButton, datePicker, field, initDatePickers, modal, mountModal, select } from '../ui/ui.js';
import { actionLabels, visitLabels, paymentLabels, journalClientKey } from './record-criteria.js';
import { getRecords } from '../core/record/index.js';
import { recordPersonDisplay } from '../core/people/presentation.js';
import { getWorkplaces } from '../core/profile/workplaces/data.js';

const sortOptions = [
  ['flow', 'Поток'],
  ['time', 'По времени: сначала ранние'],
  ['time-desc', 'По времени: сначала поздние'],
  ['name-asc','Клиент / событие: А–Я'],['name-desc','Клиент / событие: Я–А'],['code-asc','Код: по возрастанию'],['code-desc','Код: по убыванию'],['service-asc','Услуга: А–Я'],['service-desc','Услуга: Я–А'],['amount-asc','Сумма: по возрастанию'],['amount-desc','Сумма: по убыванию'],
];

const emptyFilters = () => ({ kind: '', action: '', visit: '', payment: '', client:'', procedure:'', product:'', workplace:'',amountMin:'',amountMax:'', period: '', from: '', to: '' });
export const newJournalListView = () => ({ query: '', filters: emptyFilters(), sort: 'flow', combined: false });

export function journalListQuery(view, { desktop = false } = {}) {
  if (desktop) return `<div class="people-desktop-tools" data-journal-list-query data-v2-layer-gesture-ignore>
    ${field({ name: 'journalListSearch', type: 'search', value: view.query, placeholder: 'Поиск', autocomplete: 'off', data: 'data-journal-list-search aria-label="Поиск по записям и событиям"' })}
    <div class="people-desktop-actions people-desktop-query-tools">
      ${compactButton({ kind: 'filter', data: 'data-journal-list-filter data-v2-anchor-width="340" title="Фильтр" aria-haspopup="dialog" aria-pressed="false"' })}
      ${compactButton({ kind: 'sort', data: 'data-journal-list-sort data-v2-anchor-width="270" title="Сортировка" aria-haspopup="dialog" aria-pressed="false"' })}
    </div>
  </div>`;
  return `<div class="ui-header-query" data-journal-list-query data-v2-layer-gesture-ignore>
    <div class="ui-search-field">${field({ name: 'journalListSearch', type: 'search', value: view.query, placeholder: 'Поиск', autocomplete: 'off', data: 'data-journal-list-search aria-label="Поиск по записям и событиям"' })}</div>
    ${compactButton({ kind: 'filter', data: 'data-journal-list-filter data-v2-anchor-width="340" title="Фильтр" aria-haspopup="dialog" aria-pressed="false"' })}
    ${compactButton({ kind: 'sort', data: 'data-journal-list-sort data-v2-anchor-width="270" title="Сортировка" aria-haspopup="dialog" aria-pressed="false"' })}
  </div>`;
}

function filterOptions(entries) {
  return [{ value: '', label: 'Все' }, ...entries.map(([value, label]) => ({ value, label }))];
}

function filterFields({ kind, action, visit, payment, client, procedure, product, workplace, amountMin, amountMax, period, from, to }) {
  const clients=new Map(),procedures=new Map(),products=new Map();
  for(const record of getRecords()){
    const key=journalClientKey(record),display=recordPersonDisplay(record);
    if(key&&!clients.has(key))clients.set(key,display.title);
    for(const [rows,map] of [[record.procedures,procedures],[record.products,products]])for(const item of rows||[]){const id=String(item.id||item.productId||''),label=String(item.name||item.title||'');if(id&&label)map.set(id,label);}
  }
  const choices=map=>filterOptions([...map].sort((a,b)=>a[1].localeCompare(b[1],'ru',{numeric:true})));
  return '<div class="form-grid">'
    + select({ label: 'Тип', name: 'kind', value: kind, options: filterOptions([['record', 'Записи'], ['event', 'События']]) })
    + '<div class="form-grid" data-journal-record-only-filters' + (kind === 'event' ? ' hidden' : '') + '>'
    + select({ label: 'Запись', name: 'action', value: action, options: filterOptions(Object.entries(actionLabels)) })
    + select({ label: 'Посещение', name: 'visit', value: visit, options: filterOptions(Object.entries(visitLabels)) })
    + select({ label: 'Оплата', name: 'payment', value: payment, options: filterOptions(paymentLabels.map(value => [value, value])) })
    + select({label:'Клиент',name:'client',value:client,options:choices(clients),searchable:true,placeholder:'Имя или код'})
    + select({label:'Услуга',name:'procedure',value:procedure,options:choices(procedures),searchable:true})
    + select({label:'Товар',name:'product',value:product,options:choices(products),searchable:true})
    + '<div class="form-grid form-grid--two">'+field({name:'amountMin',value:amountMin,label:'Сумма от',type:'number',min:0})+field({name:'amountMax',value:amountMax,label:'Сумма до',type:'number',min:0})+'</div>'
    + '</div>'
    + select({label:'Рабочее пространство',name:'workplace',value:workplace,options:filterOptions(getWorkplaces().map(w=>[String(w.key||w.id),String(w.name||'')])),searchable:true})
    + select({ label:'Период', name:'period', value:period, options:[
      {value:'',label:'Последние 30 дней и будущие'},
      {value:'range',label:'Выбрать даты'},
      {value:'all',label:'За всё время'},
    ] })
    + '<div class="form-grid form-grid--two" data-journal-list-date-range' + (period==='range'?'':' hidden') + '>'
    + datePicker({ name: 'from', value: from, placeholder: 'С даты', anchored: true, allowClear: true, modalSurface: 'app' })
    + datePicker({ name: 'to', value: to, placeholder: 'По дату', anchored: true, allowClear: true, modalSurface: 'app' })
    + '</div></div>';
}

function openFilters(anchor, view, update) {
  const draft = { ...view.filters };
  const popup = mountModal(anchor, modal(
    '<div data-journal-list-filter-fields>' + filterFields(draft) + '</div>'
    + '<p class="form-error" data-journal-list-period-error hidden></p>'
    + '<div class="modal-actions" data-people-filter-actions' + (Object.values(draft).some(Boolean) ? '' : ' hidden') + '>'
    + button('Сбросить', { variant: 'secondary', data: 'data-people-filter-action data-journal-list-filter-reset' }) + '</div>',
    { title: 'Фильтр', variant: 'x', surface: 'app', className: 'people-action-popup people-filter-popup' },
  ));
  if (!popup) return;
  const host = popup.querySelector('[data-journal-list-filter-fields]');
  const error = popup.querySelector('[data-journal-list-period-error]');
  const actions = popup.querySelector('[data-people-filter-actions]');
  initDatePickers(host);
  popup.addEventListener('change', event => {
    const key = event.target?.name;
    if (!Object.hasOwn(draft, key)) return;
    draft[key] = String(event.target.value || '');
    if (key === 'kind') {
      if (draft.kind === 'event') {
        draft.action = draft.visit = draft.payment = draft.client = draft.procedure = draft.product = draft.amountMin = draft.amountMax = '';
        host.innerHTML = filterFields(draft);
        initDatePickers(host);
      } else {
        host.querySelector('[data-journal-record-only-filters]').hidden = false;
      }
    }
    if (key === 'period') {
      if (draft.period !== 'range') draft.from = draft.to = '';
      host.innerHTML = filterFields(draft);
      initDatePickers(host);
    }
    actions.hidden = !Object.values(draft).some(Boolean);
    const invalidPeriod=Boolean(draft.from&&draft.to&&draft.from>draft.to);
    const invalidAmount=Boolean(draft.amountMin!==''&&draft.amountMax!==''&&Number(draft.amountMin)>Number(draft.amountMax));
    const invalid=invalidPeriod||invalidAmount;
    error.hidden=!invalid;
    error.textContent=invalidPeriod?'Начальная дата позже конечной.':invalidAmount?'Минимальная сумма больше максимальной.':'';
    if (invalid) return;
    view.filters = { ...draft };
    update();
  });
  popup.querySelector('[data-journal-list-filter-reset]')?.addEventListener('click', () => {
    view.filters = emptyFilters();
    Object.assign(draft, view.filters);
    host.innerHTML = filterFields(draft);
    initDatePickers(host);
    error.hidden = true;
    error.textContent = '';
    actions.hidden = true;
    update();
  });
}

function openSort(anchor, view, update, desktop) {
  const options = sortOptions.map(([value, label]) => button(label, {
    variant: 'secondary', data: `data-journal-list-sort-choice="${value}" aria-pressed="${value === view.sort}"`,
  })).join('');
  const listMode = desktop ? '<div class="people-action-menu">'+button('Общий список', {
    variant:'secondary', data:`role="switch" aria-checked="${view.combined}" data-journal-list-combined`,
  })+'</div>' : '';
  const popup = mountModal(anchor, modal(`${listMode}<div class="people-action-menu" role="group" aria-label="Варианты сортировки">${options}</div>`, {
    title: 'Сортировка', variant: 'x', surface: 'app', xRole: 'action', className: 'people-action-popup people-sort-popup',
  }));
  popup?.querySelector('[data-journal-list-combined]')?.addEventListener('click', () => {
    view.combined = !view.combined;
    popup.v2Close?.();
    update();
  });
  popup?.querySelectorAll('[data-journal-list-sort-choice]').forEach(control => control.addEventListener('click', () => {
    view.sort = control.dataset.journalListSortChoice;
    popup.v2Close?.();
    update();
  }));
}

export function bindJournalListQuery(root, view, onChange, { desktop = false } = {}) {
  const search = root?.querySelector('[data-journal-list-search]');
  const filter = root?.querySelector('[data-journal-list-filter]');
  const sort = root?.querySelector('[data-journal-list-sort]');
  const syncButtons = () => {
    filter?.setAttribute('aria-pressed', String(Object.values(view.filters).some(Boolean)));
    sort?.setAttribute('aria-pressed', String(view.sort !== 'flow' || (desktop && view.combined)));
  };
  const update = () => { syncButtons(); onChange(); };
  syncButtons();
  search?.addEventListener('input', () => { view.query = search.value; onChange(); });
  filter?.addEventListener('click', () => openFilters(filter, view, update));
  sort?.addEventListener('click', () => openSort(sort, view, update, desktop));
}
