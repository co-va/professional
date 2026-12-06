import {
  actionBlock, button, compactButton, dataTable, emptyState, escapeHtml, field,
  modal, mountModal, openNotice, select, initV2ListReorder,
} from '../../../ui/ui.js';
import { setSharedActionVisible } from '../../../ui/page/page.js';
import { moveDesktopQTool } from '../../../ui/v2/z-layout.js';
import { isV2DesktopWorkspace } from '../../../ui/v2/geometry.js';
import { getInventoryItems } from '../../inventory/data.js';
import { inventoryDesktopFilter, inventoryDesktopSort, applyInventoryTableHierarchy } from '../../inventory/desktop.js';
import { inventoryCriterionGroups } from '../../inventory/classification.js';
import { stockRootCriterion, stockNestedCriteria } from '../../inventory/stock-catalog.js';
import { stockGroupValue } from '../../inventory/grouping.js';
import { tableGroupSection as catalogDisclosure } from '../../../ui/page/page.js';
import { stockFilterOptions } from '../../inventory/stock-filters.js';
import { stockTableCatalogQuote, stockTableReceiptStockQuantity } from '../../inventory/stock-table-values.js';
import { loadConsumptionGroups } from '../../inventory/consumption-groups.js';
import { checkControl, compactCheck, checkList, initCheckList } from '../../../ui/selection/check-list.js';
import { loadInventory, loadInventoryCriteria } from '../../inventory/service.js';
import { commitProcedureConsumables, getProcedures } from './data.js';

const number = value => {
  if (value == null || String(value).trim() === '') return null;
  const n = Number(String(value).replace(',', '.'));
  return Number.isFinite(n) ? n : NaN;
};
const money = value => new Intl.NumberFormat('ru-RU', {
  maximumFractionDigits: 2,
}).format(Math.round(value * 100) / 100) + ' ₽';

// Product identity alone is a valid consumable. Quantity is never mandatory.
export function normalizeProcedureConsumables(value = []) {
  const seen = new Set();
  const result = [];
  for (const entry of Array.isArray(value) ? value : []) {
    const itemId = String(entry?.itemId || '').trim();
    if (!itemId || seen.has(itemId)) continue;
    const quantity = number(entry.quantity);
    if (quantity != null && !(quantity > 0))
      throw new Error('Расход должен быть больше нуля либо оставлен пустым.');
    seen.add(itemId);
    result.push({
      itemId,
      quantity,
      unit: String(entry.unit || '').trim(),
    });
  }
  return result;
}

// Same accepted unit aliases as Core inventory-usage. Normalization is
// used for comparisons/display only; existing saved quantities are not migrated.
function canonicalExpenseUnit(value) {
  const unit = String(value ?? '').trim().toLocaleLowerCase('ru-RU');
  const families = [
    ['г','гр','гр.','грамм','граммы'], ['мл','миллилитр','миллилитры'],
    ['шт.','шт','штука','штуки'], ['уп.','уп','упаковка','упаковки','пачка','пачки'],
    ['кг','килограмм','килограммы'], ['л','литр','литры'], ['м','метр','метры'],
    ['см','сантиметр','сантиметры'], ['м²','кв.м','кв. м'], ['пара','пары','пар'],
    ['компл.','комплект','комплекты'],
  ];
  return families.find(values => values.includes(unit))?.[0] || '';
}
function expenseUnitLabel(value) {
  return canonicalExpenseUnit(value) || String(value ?? '').trim();
}
export function procedureConsumableUnit(item = {}) {
  return expenseUnitLabel(item.consumeUnit || item.unit);
}

// Match the existing Core stock conversion contract, independently of price.
// A sale/receipt unit is not automatically a consumption unit.
export function procedureConsumableFactor(item = {}, unit = '') {
  const stock = canonicalExpenseUnit(item.unit);
  const usage = canonicalExpenseUnit(unit);
  if (!stock || !usage) return null;
  if (stock === usage) return 1;
  const metric = { 'кг>г': 0.001, 'г>кг': 1000, 'л>мл': 0.001, 'мл>л': 1000,
    'м>см': 0.01, 'см>м': 100 };
  if (metric[stock + '>' + usage]) return metric[stock + '>' + usage];
  const rule = (Array.isArray(item.conversionRules) ? item.conversionRules : [])
    .find(value => canonicalExpenseUnit(value?.unit) === usage);
  if (rule) {
    const factor = number(rule.stockPerUnit);
    return Number.isFinite(factor) && factor > 0 ? factor : null;
  }
  const nominal = number(item.nominalQuantity), pack = number(item.packageQuantity);
  if (canonicalExpenseUnit(item.nominalUnit) === usage && nominal > 0 && pack > 0)
    return pack / nominal;
  if (usage === 'уп.' || (usage === 'шт.' && ['г','мл'].includes(stock))) {
    const net = number(item.netPackageWeight);
    return pack > 0 ? pack : stock === 'г' && net > 0 ? net : null;
  }
  return null;
}

export function procedureConsumableUnits(item = {}) {
  const candidates = [procedureConsumableUnit(item), item.unit,
    ...(Array.isArray(item.conversionRules) ? item.conversionRules.map(rule => rule?.unit) : []),
    item.nominalUnit, item.receiptUnit];
  // Offer only actual documented options, not every theoretical metric alias.
  return [...new Set(candidates.map(canonicalExpenseUnit).filter(Boolean))]
    .filter(unit => procedureConsumableFactor(item, unit) != null);
}

// One current-price estimate for service norms and Journal. Core's verified
// unit quote wins. Otherwise the existing stock card receipt contents and
// purchase quote provide the explicitly labelled current-package estimate.
// Never infer grams from millilitres or invent missing contents.
export function procedureConsumableCost(item = {}, unit = '') {
  const stock = canonicalExpenseUnit(item.unit);
  const usage = canonicalExpenseUnit(unit || stock);
  if (!stock || !usage) return null;
  const factor = procedureConsumableFactor(item, usage);
  if (factor == null) return null;
  const price = number(item.baseUnitPrice);
  if (price != null && price >= 0) return price * factor;
  const size = stockTableReceiptStockQuantity(item);
  if (!(size > 0)) return null;
  // The card quote already normalizes explicit supplier pack sizes to
  // the receipt size. Discounted purchase cost takes precedence over list.
  const quote = stockTableCatalogQuote(item);
  const purchase = number(quote.discounted ?? quote.full);
  return purchase != null && purchase >= 0 ? purchase / size * factor : null;
}

// A saved stock-unit price equal to a documented multi-unit receipt price
// is a warning, not proof of the correct historical price.
export function procedureConsumablePackPriceConflict(item = {}, line = {}) {
  const size = stockTableReceiptStockQuantity(item);
  if (!(size > 1) || canonicalExpenseUnit(item.unit) !== canonicalExpenseUnit(line.unit)) return false;
  const current = procedureConsumableCost(item,item.unit);
  if (current == null) return false;
  const quote = stockTableCatalogQuote(item);
  const prices = [quote.discounted, quote.full, item.basePrice,
    ...(item.supplierOffers || []).flatMap(offer=>[offer.effectivePrice,offer.actualPrice,offer.listPrice])];
  const qty=number(line.quantity), amount=number(line.amount);
  const saved=number(line.unitCost) ?? (qty>0 && amount!=null?amount/qty:null);
  return saved!=null && saved>current+0.0001 &&
    prices.some(value=>number(value)!=null && Math.abs(number(value)-saved)<=0.00011);
}

export function procedureConsumableSummary(rows = [], items = []) {
  const byId = new Map(items.map(item => [String(item.itemId), item]));
  let total = 0;
  let calculated = 0;
  let missing = 0;
  for (const row of rows) {
    const item = byId.get(String(row.itemId));
    const quantity = number(row.quantity);
    const unitPrice = item && quantity > 0
      ? procedureConsumableCost(item, row.unit || procedureConsumableUnit(item))
      : null;
    if (unitPrice == null) { missing++; continue; }
    total += quantity * unitPrice;
    calculated++;
  }
  return { total, calculated, missing, complete: rows.length > 0 && missing === 0 };
}

// Group norms and concrete stock items have separate identities. A norm is
// never converted into an arbitrary physical item or a stock movement.
export function normalizeProcedureGroupNorms(value = []) {
  const seen = new Set();
  return (Array.isArray(value) ? value : []).map(row => {
    const groupId = String(row?.groupId || '').trim();
    const quantity = number(row?.quantity);
    const unit = String(row?.unit || '').trim();
    if (!groupId || seen.has(groupId) || !unit || !(quantity > 0))
      throw new Error('Укажите количество расхода для каждой группы.');
    seen.add(groupId);
    return { groupId, name: String(row.name || '').trim(), quantity, unit };
  });
}

export function openConsumablePicker(selected, onPick, { anchor = null, multiple = false, groupRows = null, procedurePicker = false, singleChoice = false } = {}) {
  const groupMode = Array.isArray(groupRows);
  const desktop = isV2DesktopWorkspace(anchor?.closest('[data-v2-app]') || document.querySelector('.v2-app--workspace'));
  const stockSelection = multiple && !groupMode;
  const criteria = stockSelection ? inventoryCriterionGroups() : [];
  const levels = stockSelection ? [stockRootCriterion(criteria), ...stockNestedCriteria(criteria)] : [];
  const flatMobile = procedurePicker && !desktop;
  const groupingEnabled = stockSelection && !flatMobile && !singleChoice;
  let grouped = groupingEnabled;
  const expanded = new Map();
  let membership = new Map();
  const title = groupMode ? 'Группы' : 'Позиции';
  const searchField = field({ label: '', name: 'consumableSearch', type: 'search',
    data: 'aria-label="Поиск"', placeholder: 'Поиск', autocomplete: 'off' });
  const panel = '<div class="ui-header-query desktop-table-picker-tools">' + searchField +
    compactButton({ kind: 'filter', data: 'data-consumable-filter aria-pressed="false"', aria: 'Фильтр' }) +
    compactButton({ kind: 'sort', data: 'data-consumable-sort aria-pressed="false"', aria: 'Сортировка' }) +
    '</div><div data-consumable-choices></div>' +
    (multiple ? actionBlock(button('Применить', { data: 'data-consumable-picker-apply' }), { className: 'consumable-picker-apply' }) : '');
  const layer = mountModal(document.body, modal(panel, {
    title, variant: 'x', surface: 'app', xRole: 'picker',
    className: 'desktop-table-popup service-consumable-picker' + (flatMobile ? ' service-consumable-picker--flat' : ''),
  }));
  if (!layer) return null;
  const search = layer.querySelector('[name="consumableSearch"]');
  const host = layer.querySelector('[data-consumable-choices]');
  const apply = layer.querySelector('[data-consumable-picker-apply]');
  const chosen = new Map();
  const sync = () => {
    if (apply) {
      const action = apply.closest('.modal-actions');
      if (action) action.hidden = !chosen.size;
      apply.disabled = !chosen.size;
    }
    host.querySelectorAll('[data-consumable-stock-group]').forEach(control => {
      const ids = membership.get(control.dataset.consumableStockGroup) || [];
      const count = ids.filter(id => chosen.has(id)).length;
      control.checked = ids.length > 0 && count === ids.length;
      control.indeterminate = count > 0 && count < ids.length;
    });
  };
  const choices = () => groupMode ? groupRows.map(group => ({
    id: String(group.groupId), title: group.name, secondary: group.unit,
    payload: { groupId: String(group.groupId), name: group.name, unit: group.unit, quantity: null },
    search: [group.name], source: group,
  })) : getInventoryItems().map(item => ({
    id: String(item.itemId), title: item.name || 'Позиция',
    secondary: [item.manufacturer, item.sku].filter(Boolean).join(' · '),
    payload: { itemId: String(item.itemId), quantity: null, unit: procedureConsumableUnit(item) },
    search: [item.name, item.manufacturer, item.sku, ...levels.map(level => stockGroupValue(item, level))], source: item,
  }));
  const filterDefinitions = (groupMode ? [['unit', 'Единица']] : [
    ['manufacturer', 'Производитель'], ['category', 'Группа'], ['productType', 'Значение'], ['unit', 'Единица'],
  ]).map(([key, label]) => ({
    key, label, options: [{ value: '', label: 'Все' }, ...stockFilterOptions(
      choices().filter(row => !selected.has(row.id)), row => row.source[key]
    ).map(value => ({ value, label: value }))],
  }));
  let filters = Object.fromEntries(filterDefinitions.map(({ key }) => [key, '']));
  let sort = 'manual';
  const sortOptions = [
    { value: 'manual', label: 'По порядку' },
    { value: 'name-asc', label: 'Наименование: А–Я' },
    { value: 'name-desc', label: 'Наименование: Я–А' },
  ];
  const choose = (id, checked = true) => {
    const row = choices().find(item => item.id === id);
    if (!row || selected.has(id)) return;
    if (multiple) {
      if (checked) {
        if (singleChoice) chosen.clear();
        chosen.set(id, row.payload);
      } else chosen.delete(id);
      if (singleChoice) host.querySelectorAll('[data-consumable-check]').forEach(input => {
        input.checked = chosen.has(input.dataset.consumableCheck);
        input.closest('.ui-check-list__item')?.classList.toggle('is-checked', input.checked);
      });
      sync();
    } else {
      layer.v2Close?.();
      onPick(row.payload);
    }
  };
  apply?.addEventListener('click', () => {
    if (!chosen.size) return;
    const result = [...chosen.values()];
    layer.v2Close?.();
    onPick(result);
  });
  const render = () => {
    const needle = String(search?.value || '').trim().toLocaleLowerCase('ru-RU');
    const items = choices().filter(item => !selected.has(item.id) &&
      item.search.some(value => String(value || '').toLocaleLowerCase('ru-RU').includes(needle)) &&
      Object.entries(filters).every(([key, value]) => !value || String(item.source[key] ?? '').trim() === value));
    if (sort !== 'manual') items.sort((a, b) =>
      a.title.localeCompare(b.title, 'ru', { numeric: true, sensitivity: 'base' }) * (sort === 'name-desc' ? -1 : 1));
    const visible = items;
    const rowMarkup = row => {
      const text = '<span class="desktop-table-picker-copy"><strong>' + escapeHtml(row.title) + '</strong>' +
        (row.secondary ? '<small>' + escapeHtml(row.secondary) + '</small>' : '') + '</span>';
      if (multiple) return '<label class="desktop-table-picker-item desktop-table-picker-check">' +
        checkControl({ checked: chosen.has(row.id), data: 'data-consumable-check="' + escapeHtml(row.id) + '"',
          aria: row.title }) + text + '</label>';
      return '<button type="button" class="desktop-table-picker-item" data-consumable-pick="' +
        escapeHtml(row.id) + '" aria-label="Добавить ' + escapeHtml(row.title) + '">' + text + '</button>';
    };
    membership = new Map();
    if (flatMobile && multiple) {
      host.innerHTML = visible.length ? checkList(visible.map(row => ({
        value: row.id, label: row.title, secondary: row.secondary, checked: chosen.has(row.id),
        data: 'data-consumable-check="' + escapeHtml(row.id) + '"',
      })), { className: 'ui-check-list--dense' }) : emptyState(groupMode ? 'Группы не найдены' : 'Позиции не найдены');
      initCheckList(host);
    } else if (stockSelection) {
      host.innerHTML = dataTable({
        compact: true, caption: title,
        columns: [
          { key: 'select', label: '', sortable: false, narrow: true, render: row => row.id
            ? compactCheck({ checked: chosen.has(row.id), aria: row.title,
              data: 'data-consumable-check="' + escapeHtml(row.id) + '" id="consumable-pick-' + escapeHtml(row.id) + '"' }) : '' },
          { key: 'title', label: 'Позиция', sortable: false, render: row => row.id
            ? '<label class="desktop-table-picker-item" for="consumable-pick-' + escapeHtml(row.id) + '">' +
              '<span class="desktop-table-picker-copy"><strong>' + escapeHtml(row.title) + '</strong>' +
              (row.secondary ? '<small>' + escapeHtml(row.secondary) + '</small>' : '') + '</span></label>'
            : escapeHtml(row.title) },
        ],
        rows: visible.length ? visible : [{ title: 'Позиции не найдены' }],
      });
      if (grouped && visible.length) membership = applyInventoryTableHierarchy(
        host, visible.map(row => row.source), levels, expanded, chosen,
        { rowSelector: '[data-consumable-check]', rowId: control => control.dataset.consumableCheck,
          groupAttribute: 'data-consumable-stock-group', openAll: Boolean(needle) });
      host.querySelectorAll('[data-consumable-stock-group]').forEach(control =>
        control.addEventListener('change', () => {
          const ids = membership.get(control.dataset.consumableStockGroup) || [];
          const byId = new Map(visible.map(row => [row.id, row.payload]));
          for (const id of ids) {
            if (control.checked && byId.has(id)) chosen.set(id, byId.get(id));
            else chosen.delete(id);
          }
          host.querySelectorAll('[data-consumable-check]').forEach(input => {
            input.checked = chosen.has(input.dataset.consumableCheck);
          });
          sync();
        }));
    } else if (desktop) host.innerHTML = dataTable({
      compact: true, caption: title,
      columns: [{ key: 'title', label: groupMode ? 'Группа' : 'Позиция', sortable: false,
        render: row => row.id ? rowMarkup(row) : escapeHtml(row.title) }],
      rows: visible.length ? visible : [{ title: groupMode ? 'Группы не найдены' : 'Позиции не найдены' }],
    });
    else host.innerHTML = visible.length
      ? '<div class="ui-list ui-list--dense">' + visible.map(row => rowMarkup(row).replace('desktop-table-picker-item','ui-list__item desktop-table-picker-item')).join('') + '</div>'
      : emptyState(groupMode ? 'Группы не найдены' : 'Позиции не найдены');
    host.querySelectorAll('[data-consumable-pick]').forEach(node =>
      node.addEventListener('click', () => choose(node.dataset.consumablePick)));
    host.querySelectorAll('[data-consumable-check]').forEach(input =>
      input.addEventListener('change', () => choose(input.dataset.consumableCheck, input.checked)));
    sync();
  };
  search?.addEventListener('input', render);
  layer.querySelector('[data-consumable-filter]')?.addEventListener('click', event =>
    inventoryDesktopFilter(event.currentTarget, filters, state => '<div class="form-grid">' +
      filterDefinitions.map(({ key, label, options }) => select({ name: key, label, value: state[key], options })).join('') +
      '</div>', next => { filters = next; render(); }));
  layer.querySelector('[data-consumable-sort]')?.addEventListener('click', event => {
    const trigger = event.currentTarget;
    const syncSort = () => trigger.setAttribute('aria-pressed', String(sort !== 'manual' || (groupingEnabled && !grouped)));
    inventoryDesktopSort(trigger, sortOptions, sort, value => {
      sort = value;
      syncSort();
      render();
    }, groupingEnabled ? {
      items: [{ label: 'По группам', checked: grouped, aria: 'Группировать по группам' }],
      onChange: (_index, checked) => { grouped = checked; syncSort(); render(); },
    } : null);
  });
  render();
  return layer;
}

// Procedure sections are presentation/order metadata over the existing two
// calculation arrays. There is still only one stored value per expense.
function expenseKey(kind, id) { return kind + ':' + String(id || ''); }
function expenseIdentity(row) { return expenseKey(row.kind, row.kind === 'group' ? row.groupId : row.itemId); }

// Replace only the selected expense; never retain an incompatible quantity or identity.
export function replaceProcedureExpense(entries, current, picked, kind) {
  const index = entries.indexOf(current);
  if (index < 0 || !picked || !['group', 'position'].includes(kind)) return false;
  const replacement = { ...picked, kind, quantity: canonicalExpenseUnit(current.unit) && canonicalExpenseUnit(current.unit) === canonicalExpenseUnit(picked.unit) ? current.quantity : null };
  if (entries.some((row, i) => i !== index && expenseIdentity(row) === expenseIdentity(replacement))) return false;
  entries[index] = replacement;
  return true;
}

export function readProcedureConsumableSections(procedure = {}) {
  const available = new Map([
    ...normalizeProcedureConsumables(procedure.consumables).map(row => ({ ...row, kind: 'position' })),
    ...(Array.isArray(procedure.consumableGroupNorms) ? procedure.consumableGroupNorms : [])
      .map(row => ({ ...row, kind: 'group' })),
  ].map(row => [expenseIdentity(row), row]));
  const result = [];
  for (const section of Array.isArray(procedure.consumableSections) ? procedure.consumableSections : []) {
    const entries = [];
    for (const ref of Array.isArray(section?.entries) ? section.entries : []) {
      const key = expenseKey(ref.kind, ref.id);
      if (available.has(key)) { entries.push(available.get(key)); available.delete(key); }
    }
    if (entries.length) result.push({ name: String(section.name || '').trim(), entries });
  }
  if (available.size) result.push({ name: '', entries: [...available.values()] });
  return result;
}

export function serializeProcedureConsumableSections(sections = []) {
  const active = sections.filter(section => section.entries.length);
  const entries = active.flatMap(section => section.entries);
  if (new Set(entries.map(expenseIdentity)).size !== entries.length)
    throw new Error('Расходник уже добавлен в другую группу процедуры.');
  return {
    consumables: normalizeProcedureConsumables(entries.filter(row => row.kind === 'position')),
    groupNorms: normalizeProcedureGroupNorms(entries.filter(row => row.kind === 'group')),
    sections: active.map(section => ({
      name: String(section.name || '').trim(),
      entries: section.entries.map(row => ({ kind: row.kind, id: String(row.kind === 'group' ? row.groupId : row.itemId) })),
    })),
  };
}

export async function openProcedureConsumables(procedureId, onSaved = () => {}) {
  const current = getProcedures().find(item => String(item.id) === String(procedureId));
  if (!current) return openNotice({ title: 'Расходники', message: 'Услуга не найдена.' });
  let nextKey = 0;
  let sections = readProcedureConsumableSections(current).map(section => ({ ...section, key: String(++nextKey) }));
  let stockGroups = [], groupsLoaded = false, inventoryLoaded = false, groupLoadFailed = false, inventoryLoadFailed = false, saving = false, editing = false;
  let disposeReorders = [];
  const allEntries = () => sections.flatMap(section => section.entries);
  const findSection = key => sections.find(section => section.key === key);
  const findEntry = (section, id) => section?.entries.find(row => expenseIdentity(row) === id);
  const signature = () => {
    try { return JSON.stringify(serializeProcedureConsumableSections(sections)); }
    catch { return JSON.stringify(sections.map(({ name, entries }) => ({ name, entries }))); }
  };
  let initial = signature();
  const panel = '<div class="service-consumables-table-tools">' +
      '<span class="v2-header__counter" data-procedure-consumable-count aria-live="polite" aria-label="Количество расходников">0</span>' +
      '<div class="service-consumable-add-section"><span>Добавить группу</span>' +
      compactButton({ kind: 'add', data: 'data-procedure-section-add', aria: 'Добавить группу процедуры' }) + '</div>' +
    '</div><div data-procedure-consumable-table></div>' +
    '<p class="ui-list__secondary" data-procedure-consumable-cost></p>' +
    '<div class="form-error" role="alert" data-procedure-consumable-error></div>' +
    actionBlock(button('Редактировать', { variant: 'outline', data: 'data-procedure-consumable-save' }));
  const layer = mountModal(document.body, modal(panel, {
    title: 'Расходники', variant: 'q', surface: 'app', className: 'service-consumables-q',
  }));
  if (!layer) return null;
  const host = layer.querySelector('[data-procedure-consumable-table]');
  const count = layer.querySelector('[data-procedure-consumable-count]');
  const costNode = layer.querySelector('[data-procedure-consumable-cost]');
  const errorNode = layer.querySelector('[data-procedure-consumable-error]');
  const action = layer.querySelector('[data-procedure-consumable-save]');
  const actions = action.closest('.modal-actions');
  const addSection = layer.querySelector('[data-procedure-section-add]');
  const addSectionWrap = addSection.parentElement;
  const desktop = isV2DesktopWorkspace(layer.closest('[data-v2-app]'));
  moveDesktopQTool(action, { compactHeader: true, titleBelow: true });
  const sync = () => {
    const entries = allEntries();
    count.textContent = String(entries.length);
    costNode.hidden = !entries.length;
    const items = new Map(getInventoryItems().map(item => [String(item.itemId), item]));
    const byGroup = new Map(stockGroups.map(group => [String(group.groupId), group]));
    let total = 0, calculated = 0;
    const reasons = [];
    for (const row of entries) {
      const grouped = row.kind === 'group';
      const source = grouped ? byGroup.get(String(row.groupId)) : items.get(String(row.itemId));
      const title = source?.name || row.name || (grouped ? 'Группа' : 'Позиция');
      const quantity = number(row.quantity);
      const usage = canonicalExpenseUnit(row.unit || (grouped ? source?.unit : procedureConsumableUnit(source || {})));
      let price = null, reason = '';
      if (!(quantity > 0)) reason = 'не указан расход';
      else if (!source) reason = grouped
        ? (groupLoadFailed ? 'не удалось загрузить группы' : !groupsLoaded ? 'загрузка группы' : 'группа не найдена')
        : (inventoryLoadFailed ? 'не удалось загрузить склад' : !inventoryLoaded ? 'загрузка склада' : 'позиция не найдена');
      else if (grouped) {
        if (!usage || canonicalExpenseUnit(source.unit) !== usage) reason = 'не совпадает единица группы';
        else {
          price = number(source.averageUnitCost);
          if (!(price != null && price >= 0)) {
            reason = source.incompatibleItemIds?.length ? 'нет пересчёта единиц у позиций группы'
              : source.physicalBalance === 0 ? 'нулевой остаток группы'
              : 'склад не вернул среднюю стоимость группы';
          }
        }
      } else {
        price = procedureConsumableCost(source, row.unit || procedureConsumableUnit(source));
        if (price == null) reason = procedureConsumableFactor(source, usage) == null
          ? 'нет пересчёта единиц' : 'нет стоимости единицы расхода';
      }
      if (reason || price == null || !(price >= 0)) { reasons.push(title + ': ' + (reason || 'нет стоимости')); continue; }
      total += price * quantity;
      calculated++;
    }
    costNode.textContent = !calculated ? 'Себестоимость: не рассчитана' :
      (reasons.length ? 'Рассчитано: ' : 'Себестоимость: ') + money(total);
    if (reasons.length) costNode.textContent += '\n' + reasons.join('\n');
    action.textContent = editing ? 'Применить' : 'Редактировать';
    action.classList.toggle('ui-button--outline', !editing);
    action.disabled = saving || (editing && signature() === initial);
    setSharedActionVisible(actions, editing || entries.length > 0);
    addSectionWrap.hidden = !editing && entries.length > 0;
    addSection.disabled = saving;
    host.querySelectorAll('button,input').forEach(control => { control.disabled = saving; });
  };
  const dragHandle = (type, title) => '<span class="list-entry__reorder-handle" data-reorder-handle data-procedure-' +
    type + '-drag role="button" tabindex="0" aria-label="' + escapeHtml('Переместить ' + title) + '"><span aria-hidden="true">⋮⋮</span></span>';
  const decorate = row => {
    const item = row.kind === 'position' ? getInventoryItems().find(item => String(item.itemId) === String(row.itemId)) : null;
    const group = row.kind === 'group' ? stockGroups.find(group => String(group.groupId) === String(row.groupId)) : null;
    return { ...row, ref: expenseIdentity(row),
      title: row.kind === 'group' ? group?.name || row.name || 'Группа недоступна' : item?.name || 'Позиция недоступна',
      subtitle: row.kind === 'group' ? (groupsLoaded && !group ? 'Группа недоступна' : 'Группа расхода') : item?.manufacturer || '',
      unit: expenseUnitLabel(row.unit || (item ? procedureConsumableUnit(item) : group?.unit || '')),
    };
  };
  const table = section => {
    if (!section.entries.length) return emptyState('Расходников пока нет');
    const entries = section.entries.map(decorate);
    const attr = row => ' data-procedure-entry="' + escapeHtml(row.ref) + '"';
    const quantity = row => !editing ? escapeHtml(row.quantity ?? '—') :
      '<div class="desktop-inline-capacity">' + field({ name: 'consumableQuantity-' + section.key + '-' + row.ref,
        type: 'number', min: '0.000001', step: 'any', inputmode: 'decimal', placeholder: '—', value: row.quantity ?? '',
        data: 'data-procedure-quantity' + attr(row) + ' aria-label="Расход ' + escapeHtml(row.title) + '"' }) + '</div>';
    const usageCell = row => !editing
      ? '<span class="service-consumable-usage">' + escapeHtml([row.quantity ?? '—', row.unit || ''].filter(value => value !== '').join('\u00a0')) + '</span>'
      : '<div class="inventory-editor-number service-consumable-inline-quantity">' + quantity(row) +
        '<span class="inventory-editor-number__suffix">' + escapeHtml(row.unit || '—') + '</span></div>';
    const unit = row => escapeHtml(row.unit || '—');
    const combinedUsage = !desktop;
    const titleCell = row => {
      const content = '<span class="service-consumable-title">' + escapeHtml(row.title) + '</span>' +
        (row.subtitle ? '<small class="service-consumable-subtitle">' + escapeHtml(row.subtitle) + '</small>' : '');
      return editing ? '<button type="button" class="data-edit-row__name service-consumable-replace" data-procedure-replace' + attr(row) +
        ' aria-label="Заменить ' + escapeHtml(row.title) + '">' + content + '</button>' : content;
    };
    const columns = [
        ...(editing ? [{ key: 'drag', label: '', sortable: false, narrow: true, render: row => dragHandle('row', row.title) }] : []),
        { key: 'title', label: 'Наименование', sortable: false, render: titleCell },
        ...(combinedUsage ? [{ key: 'usage', label: 'Расход', sortable: false, narrow: true,
          render: usageCell }]
          : [{ key: 'quantity', label: 'Расход', sortable: false, narrow: true, render: quantity },
             { key: 'unit', label: 'Ед.', sortable: false, narrow: true, render: unit }]),
        ...(editing ? [{ key: 'remove', label: '', sortable: false, narrow: true, render: row =>
          compactButton({ kind: 'remove', aria: 'Убрать ' + row.title, data: 'data-procedure-remove' + attr(row) }) }] : []),
      ];
    const markup = dataTable({ compact: true, caption: section.name || 'Расходники', columns, rows: entries });
    // Hidden table headers must not own the column geometry on mobile.
    return desktop ? markup : markup.replace('</caption><thead>', '</caption><colgroup>' +
      columns.map(column => '<col data-table-column="' + escapeHtml(column.key) + '">').join('') + '</colgroup><thead>');
  };
  function reorderByKeys(values, keys, id) {
    const byId = new Map(values.map(value => [id(value), value]));
    if (keys.length !== values.length || new Set(keys).size !== values.length || keys.some(key => !byId.has(key))) return null;
    return keys.map(key => byId.get(key));
  }
  const expandedRead = new Set();
  function render() {
    disposeReorders.forEach(dispose => dispose()); disposeReorders = [];
    if (!sections.length) {
      host.innerHTML = emptyState('Расходников пока нет');
      sync(); return;
    }
    if (!editing) {
      host.innerHTML = sections.map(section => catalogDisclosure(section.name || 'Без группы',
        table(section), false, section.entries.length)
        .replace('<details>', '<details data-procedure-section-fold="' + section.key + '"' +
          (expandedRead.has(section.key) ? ' open' : '') + '>')).join('');
      sync(); return;
    }
    host.innerHTML = '<div class="list-entries service-consumable-sections" data-procedure-sections>' +
      sections.map(section => '<section class="service-consumable-section" data-procedure-section="' + section.key +
        '" data-reorder-id="' + section.key + '">' +
        '<div class="service-consumable-section-header">' + dragHandle('section', section.name || 'группу') +
        field({ name: 'consumableSection-' + section.key, value: section.name, placeholder: 'Название группы',
          data: 'data-procedure-section-name aria-label="Название группы"' }) +
        compactButton({ kind: 'add', data: 'data-procedure-section-pick', aria: 'Добавить расходник' }) +
        compactButton({ kind: 'remove', data: 'data-procedure-section-remove', aria: 'Удалить группу' }) +
        '</div>' + table(section) + '</section>').join('') + '</div>';
    const root = host.querySelector('[data-procedure-sections]');
    disposeReorders.push(initV2ListReorder(root, {
      selector: ':scope > [data-procedure-section]', handleSelector: '[data-procedure-section-drag]',
      onReorder: keys => {
        if (saving) return false;
        const result = reorderByKeys(sections, keys, section => section.key);
        if (!result) return false;
        sections = result; sync(); return true;
      },
      onError: error => { errorNode.textContent = error.message; },
    }));
    root.querySelectorAll('[data-procedure-section]').forEach(node => {
      const section = findSection(node.dataset.procedureSection);
      const body = node.querySelector('tbody');
      if (!body) return;
      body.classList.add('list-entries');
      [...body.rows].forEach((tr, i) => { tr.dataset.reorderId = expenseIdentity(section.entries[i]); });
      disposeReorders.push(initV2ListReorder(body, {
        selector: ':scope > tr[data-reorder-id]', handleSelector: '[data-procedure-row-drag]',
        onReorder: keys => {
          if (saving) return false;
          const result = reorderByKeys(section.entries, keys, expenseIdentity);
          if (!result) return false;
          section.entries = result; sync(); return true;
        },
        onError: error => { errorNode.textContent = error.message; },
      }));
    });
    sync();
  }
  const createSection = () => {
    editing = true;
    sections.push({ key: String(++nextKey), name: '', entries: [] });
    errorNode.textContent = ''; render();
  };
  addSection.addEventListener('click', () => { if (!saving) createSection(); });
  const choose = async (section, kind, current = null) => {
    if (saving || !editing) return;
    try {
      if (kind === 'group') await groupLoad;
      else await Promise.all([inventoryLoad, loadInventoryCriteria()]);
    } catch (error) {
      openNotice({ title: 'Расходники', message: error?.message || 'Не удалось загрузить склад.' }); return;
    }
    if (!layer.isConnected || !sections.includes(section)) return;
    const excluded = new Set(allEntries().filter(row => row.kind === kind && row !== current)
      .map(row => String(kind === 'group' ? row.groupId : row.itemId)));
    openConsumablePicker(excluded, picked => {
      if (!layer.isConnected || !editing || saving || !sections.includes(section)) return;
      if (current) {
        if (picked.length !== 1 || !replaceProcedureExpense(section.entries, current, picked[0], kind)) return;
      } else section.entries.push(...picked.map(row => ({ ...row, kind })));
      errorNode.textContent = ''; render();
    }, { multiple: true, singleChoice: Boolean(current), procedurePicker: true, ...(kind === 'group' ? { groupRows: stockGroups } : {}) });
  };
  const openAdd = (section, anchor, current = null) => {
    const menu = mountModal(anchor, modal(
      '<div class="desktop-q-action-menu">' +
        button(desktop ? 'Группа расхода' : 'Групповой расход', { variant: 'secondary', data: 'data-procedure-choice="group"' }) +
        button('Позиция', { variant: 'secondary', data: 'data-procedure-choice="position"' }) + '</div>',
      { title: current ? 'Заменить расходник' : 'Добавить расходник', variant: 'x', surface: 'app', xRole: 'action',
        className: 'desktop-q-action-popup' }));
    menu?.querySelectorAll('[data-procedure-choice]').forEach(control => control.addEventListener('click', () => {
      menu.v2Close?.(); void choose(section, control.dataset.procedureChoice, current);
    }));
  };
  host.addEventListener('toggle', event => {
    const fold = event.target;
    if (!fold.matches?.('[data-procedure-section-fold]')) return;
    if (fold.open) expandedRead.add(fold.dataset.procedureSectionFold);
    else expandedRead.delete(fold.dataset.procedureSectionFold);
  }, true);
  host.addEventListener('click', event => {
    if (!editing || saving) return;
    const control = event.target.closest('button');
    const section = findSection(control?.closest('[data-procedure-section]')?.dataset.procedureSection);
    if (!section) return;
    if (control.hasAttribute('data-procedure-section-pick')) openAdd(section, control);
    else if (control.hasAttribute('data-procedure-replace')) {
      const current = findEntry(section, control.dataset.procedureEntry);
      if (current) openAdd(section, control, current);
    } else if (control.hasAttribute('data-procedure-section-remove')) {
      sections = sections.filter(row => row !== section); render();
    } else if (control.hasAttribute('data-procedure-remove')) {
      section.entries = section.entries.filter(row => expenseIdentity(row) !== control.dataset.procedureEntry); render();
    }
  });
  host.addEventListener('input', event => {
    if (!editing || saving) return;
    const control = event.target;
    const section = findSection(control.closest('[data-procedure-section]')?.dataset.procedureSection);
    if (!section) return;
    if (control.hasAttribute('data-procedure-section-name')) section.name = control.value;
    else if (control.hasAttribute('data-procedure-quantity')) {
      const row = findEntry(section, control.dataset.procedureEntry);
      if (row) row.quantity = control.value;
    } else return;
    errorNode.textContent = ''; sync();
  });
  action.addEventListener('click', async () => {
    if (saving) return;
    if (!editing) {
      editing = true;
      if (!sections.length) createSection(); else render();
      return;
    }
    let value;
    try { value = serializeProcedureConsumableSections(sections); }
    catch (error) { errorNode.textContent = error.message; return; }
    if (signature() === initial) return;
    saving = true; sync();
    try {
      await commitProcedureConsumables(procedureId, value.consumables, value.groupNorms, value.sections);
      sections = sections.filter(section => section.entries.length).map(section => ({ ...section, name: section.name.trim() }));
      initial = signature();
      editing = false; saving = false;
      sections.forEach(section => expandedRead.add(section.key));
      if (layer.isConnected) render();
      onSaved();
    } catch (error) {
      saving = false; sync();
      errorNode.textContent = error?.message || 'Не удалось сохранить расходники.';
    }
  });
  render();
  const groupLoad = loadConsumptionGroups().then(groups => {
    stockGroups = groups; groupsLoaded = true;
    if (layer.isConnected) { if (host.contains(document.activeElement)) sync(); else render(); }
  });
  void groupLoad.catch(() => { groupLoadFailed = true; if (layer.isConnected) sync(); });
  const inventoryLoad = loadInventory({ preferRecent: true }).then(() => {
    inventoryLoaded = true;
    if (layer.isConnected) { if (host.contains(document.activeElement)) sync(); else render(); }
  });
  void inventoryLoad.catch(() => { inventoryLoadFailed = true; if (layer.isConnected) sync(); });
  return layer;
}
