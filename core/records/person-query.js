import { button, compactButton, field, modal, mountModal } from '../../ui/ui.js';
import { personDisplay } from '../people/presentation.js';

const filters = [['all', 'Все клиенты'], ['code', 'С кодом'], ['no-code', 'Без кода'], ['phone', 'С телефоном'], ['no-phone', 'Без телефона']];
const sorts = [['default', 'Исходный порядок'], ['name', 'По имени: А–Я'], ['name-desc', 'По имени: Я–А'], ['code', 'По коду']];
const compare = new Intl.Collator('ru', { numeric: true, sensitivity: 'base' }).compare;
const lower = value => String(value || '').toLocaleLowerCase('ru').replace(/ё/g,'е');

export const newPersonQuery = () => ({ text: '', filter: 'all', sort: 'default' });

export function queryPeople(people, { text, filter, sort }) {
  const query = lower(String(text||'').trim());
  const words=query.split(/\s+/).filter(Boolean);
  const rows = people.map(person => ({ person, ...personDisplay(person) })).filter(({name, uei, phone}) => {
    if ((filter === 'code' && !uei) || (filter === 'no-code' && uei)
      || (filter === 'phone' && !phone) || (filter === 'no-phone' && phone)) return false;
    const haystack=lower([name,phone,uei].join(' '));
    return words.every(word=>haystack.includes(word)||(/^[+\d().-]+$/.test(word)&&word.replace(/\D/g,'')&&phone.replace(/\D/g,'').includes(word.replace(/\D/g,''))));
  });
  if (sort === 'name' || sort === 'name-desc') {
    rows.sort((a, b) => (sort === 'name' ? 1 : -1) * compare(a.name, b.name));
  } else if (sort === 'code') {
    rows.sort((a, b) => Number(!a.uei) - Number(!b.uei) || compare(a.uei, b.uei));
  }
  return rows.map(({person}) => person);
}

export function personQuery(view) {
  return `<div class="ui-header-query" data-records-person-query data-v2-layer-gesture-ignore>
    <div class="ui-search-field">${field({ name: 'recordsPersonSearch', type: 'search', value: view.text, placeholder: 'Поиск по имени или коду', autocomplete: 'off', data: 'data-records-person-search aria-label="Поиск по имени или коду"' })}</div>
    ${compactButton({ kind: 'filter', data: 'data-records-person-filter data-v2-anchor-width="255" aria-haspopup="dialog"' })}
    ${compactButton({ kind: 'sort', data: 'data-records-person-sort data-v2-anchor-width="255" aria-haspopup="dialog"' })}
  </div>`;
}

export function bindPersonQuery(root, view, onChange) {
  const search = root?.querySelector('[data-records-person-search]');
  const filter = root?.querySelector('[data-records-person-filter]');
  const sort = root?.querySelector('[data-records-person-sort]');
  const sync = () => {
    filter?.setAttribute('aria-pressed', String(view.filter !== 'all'));
    sort?.setAttribute('aria-pressed', String(view.sort !== 'default'));
  };
  const bindMenu = (anchor, key, title, entries) => anchor?.addEventListener('click', () => {
    const choices = entries.map(([value, label]) => button(label, {
      variant: 'secondary',
      data: `data-records-person-query-choice="${value}" aria-pressed="${value === view[key]}"`,
    })).join('');
    const popup = mountModal(anchor, modal(`<div class="people-action-menu">${choices}</div>`, {
      variant: 'x', xRole: 'action', title, className: 'people-action-popup people-sort-popup', surface: 'app',
    }));
    popup?.querySelectorAll('[data-records-person-query-choice]').forEach(control => control.addEventListener('click', () => {
      view[key] = control.dataset.recordsPersonQueryChoice;
      popup.v2Close?.();
      sync();
      onChange();
    }));
  });
  sync();
  search?.addEventListener('input', () => { view.text = search.value; onChange(); });
  bindMenu(filter, 'filter', 'Фильтр', filters);
  bindMenu(sort, 'sort', 'Сортировка', sorts);
}
