import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const inventory = readFileSync('core/inventory/inventory.js', 'utf8');
const start = inventory.indexOf('function movementNoteLabel(');
const end = inventory.indexOf('\n/**\n * Shared material-consumption', start);
assert.ok(start >= 0 && end > start, 'One shared movement editor must exist');
const editorSource = inventory.slice(start, end);
assert.doesNotMatch(inventory, /function openMovementKind\(/, 'No obsolete action-button menu');
assert.match(inventory, /addEventListener\('click', \(\) => openMovementEditor\(root, '', ''\)\)/, 'Plus opens one shared form');
assert.match(editorSource, /name: 'movementKind'/, 'Operation selector in Q1');
assert.match(editorSource, /\[data-v2-q-header-content\]/, 'Header is the operation selector owner');
assert.match(editorSource, /workspaceHeaderContext\(\{/, 'Movement Q1 emits workspace context');
assert.match(editorSource,/compactButton\(\{kind:'filter',data:'data-inventory-movement-filter'/,'Shared compact filter is next to search');
assert.match(editorSource,/header\.append\(query\)/,'Search and filter are moved together into the Q header');
assert.doesNotMatch(editorSource, /button\('V'/, 'No full-width imitation V button');
assert.match(inventory,/compactButton\(\{kind:'filter',data:'data-inventory-audit-filter'/,'Stocktake uses the same compact filter');
assert.match(editorSource, /value: 'ADJUSTMENT', label: 'Инвентаризация'/, 'Stocktake is offered in the selector');
assert.match(editorSource, /openInventoryAuditSelection\(root,/, 'Stocktake selector delegates to the existing stocktake flow');
assert.match(editorSource, /selectionLayer\.v2Close\?\.\(\);[\s\S]*?openInventoryAuditSelection\(root,/, 'Old Q1 closes before stocktake opens');
assert.match(editorSource, /filterValues\[key\]/, 'Q1 filter actually narrows visible items');
assert.match(editorSource, /title: movementTitle\(\{ kind: actualKind \}\)/, 'Q2 inherits the operation title');
assert.match(editorSource, /openInventoryItemFilters\(event.currentTarget, availableFilters, filterValues, renderChoices\)/, 'Movement filter uses the common anchored stock filter');
assert.doesNotMatch(editorSource, /title: 'Количество'/, 'No generic count heading');
assert.doesNotMatch(editorSource, /Убрано пустых тюбиков/, 'Ordinary consumption does not demand empty tube counts');
assert.match(editorSource, /canUseCapability\('inventory.stocktake.access'\)/, 'Stocktake belongs to the capability-gated movement selector');
assert.doesNotMatch(editorSource, /function movementEditorRow\(|searchableSelect\(/, 'No obsolete per-item dropdown forms');
const mobileSource=editorSource.slice(editorSource.indexOf('function openMovementEditor('));
assert.ok(mobileSource.indexOf('data-inventory-movement-selection')>=0&&mobileSource.indexOf('data-inventory-movement-selection') < mobileSource.indexOf('data-inventory-movement-row'), 'Mobile selects items before quantities');
assert.match(mobileSource,/if\(inventoryDesktop\(root\)\)return openDesktopMovementDocument\(/,'Desktop uses one document instead of the two Mobile Qs');
assert.match(editorSource, /class="field-inline-label"/, 'Movement rows use stocktake item heading and balance');
assert.doesNotMatch(editorSource, /<div class="two-column-layout" data-inventory-movement-row/, 'No oversized mosaic layout');

for (const kind of ['RECEIPT', 'CONSUMPTION', 'WRITE_OFF', 'RETURN']) {
  const item = { itemId: 'A', name: 'Краска', manufacturer: 'CHI', balance: 100, unit: 'г', receiptUnit:'шт.', consumeUnit:'г', packageQuantity:100, canConsume: true };
  const nodes = {
    choices: { innerHTML: '' },
    search: { value: '', addEventListener() {} },
    count: { textContent: '' },
    next: { disabled: true, addEventListener(name, fn) { this[name] = fn; } },
  };
  let first;
  let second;
  let created;
  let quantityMarkup = '';
  let selectionMarkup = '';
  let headerMarkup = '';
  let openedFilter = false;
  const filterButton = { addEventListener(name, fn) { this[name] = fn; } };
  const queryRow = { markup:'<search><compact data-inventory-movement-filter>' };
  const header = { innerHTML: '', append(node) { assert.equal(node,queryRow); this.innerHTML+=node.markup; } };
  nodes.search.closest=selector=>{assert.equal(selector,'.ui-header-query');return queryRow;};
  const form = {
    addEventListener(name, fn) { this[name] = fn; },
    querySelectorAll() {
      return [{
        dataset: { itemId: 'A', rowDirection: '', quantityUnit:kind==='RECEIPT'?'шт.':'г' },
        querySelector: selector => selector.includes('quantity') ? { value: '7' }
          : ['CONSUMPTION','RECEIPT'].includes(kind) ? null : { value: '2' },
      }];
    },
  };
  const error = { textContent: '' };
  const save = { disabled: false };
  const deps = {
    inventoryDesktop: () => false,
    getInventoryMovement: () => null,
    select: ({name}) => name==='movementKind'?'<operation-selector>':'<stock-selector>',
    workspaceHeaderContext: ({ v }) => '<shared-context ' + (v?.data || '') + '>',
    canUseCapability: () => true,
    inventoryAuditFilters: () => [],
    inventoryPackPieceCount: () => 1,
    inventoryLocations: () => [{locationId:'primary',name:'Склад',isPrimary:true}],
    storageName: place => place.name,
    STOCK_VIEW: {storageScope:'primary'},
    inventoryToday: () => '2026-11-24',
    inventoryOccurredAt: date => date==='2026-11-24'?'2026-11-24T12:00:00.000Z':null,
    openSharedProfileSettingsMenu: data => data.actions[0].onSelect(),
    openInventoryItemFilters: (anchor,available,values,refresh) => { assert.equal(anchor,filterButton); assert.ok(Array.isArray(available));assert.equal(typeof refresh,'function');openedFilter = true; },
    openInventoryAuditSelection: () => {},
    getInventoryItems: () => [item],
    getInventoryItem: () => item,
    inventoryPositionComparator: (a, b) => String(a.name).localeCompare(String(b.name)),
    movementTitle: value => value.kind,
    stockSearchField: () => '<search>',
    actionBlock: value => value,
    button: (value, options = {}) => '<button ' + (options.data || '') + '>' + value + '</button>',
    modal: (value, options = {}) => `[title=${options.title || ''}]${value}`,
    mountModal: (root, markup) => {
      if (!first) {
        selectionMarkup = markup;
        first = {
          querySelector: selector => selector.includes('q-header-content') ? header
            : selector.includes('movement-filter') ? filterButton
              : selector.includes('choices') ? nodes.choices
            : selector.includes('search') ? nodes.search
              : selector.includes('count') ? nodes.count : nodes.next,
          addEventListener(name, fn) { this[name] = fn; },
          v2Close() { this.closed = true; },
        };
        return first;
      }
      quantityMarkup = markup;
      second = {
        querySelector: selector => selector.includes('movement-form') ? form
          : selector.includes('movement-error') ? error : save,
        v2Close() { this.closed = true; },
      };
      return second;
    },
    compactCheck: () => '<check>',
    compactButton: ({data}) => '<compact '+data+'>' ,
    emptyState: () => '',
    normalizedSearch: text => text || '',
    manufacturerName: value => value.manufacturer,
    itemSearchText: value => value.name,
    numberText: String,
    escapeHtml: value => String(value || ''),
    field: ({ label, placeholder }) => '<field>' + (placeholder || label) + '</field>',
    twoColumnLayout: (first, second) => '<two-columns>' + first + second + '</two-columns>',
    isWeighedInventoryItem: value => value?.unit === 'г',
    createInventoryMovement: async value => { created = value; },
    correctInventoryMovement: async () => {},
    renderMovements: () => {},
    openNotice: () => {},
    notifyContext: () => {},
    FormData: class { get(name) { return ({supplier:'Поставщик',storageLocationId:'primary',occurredDate:'2026-11-24'})[name]||''; } },
  };
  const open = new Function('deps',
    `const { ${Object.keys(deps).join(',')} } = deps; ${editorSource}; return openMovementEditor;`)(deps);

  open({}, '', '');
  headerMarkup = header.innerHTML;
  assert.match(headerMarkup, /<operation-selector>/, `${kind}: selector in Q1 header`);
  assert.doesNotMatch(selectionMarkup, /<operation-selector>/, `${kind}: operation selector never in body`);
  assert.match(selectionMarkup, /<compact data-inventory-movement-filter>/,'The original shared control is rendered');
  assert.match(headerMarkup, /<search><compact data-inventory-movement-filter>/,'Search and filter occupy the actual Q header');
  assert.doesNotMatch(headerMarkup,/data-inventory-movement-v/,'No retired V action');
  filterButton.click({currentTarget:filterButton});
  assert.equal(openedFilter, true, `${kind}: filter available in Q1`);
  assert.equal(nodes.choices.innerHTML, '', `${kind}: no items before selecting operation`);
  assert.equal(nodes.next.disabled, true, `${kind}: disabled without operation`);
  first.change({ target: { matches: selector => selector === '[name="movementKind"]', value: kind } });
  assert.match(nodes.choices.innerHTML, /<check>/, `${kind}: item options after selecting operation`);
  assert.equal(nodes.next.disabled, true, `${kind}: cannot advance without a material`);
  first.change({ target: { closest: () => ({ checked: true, dataset: { inventoryMovementItem: 'A' } }) } });
  assert.equal(nodes.next.disabled, false, `${kind}: selected material allows advancing`);
  nodes.next.click();
  assert.match(quantityMarkup, /class="field-inline-label"/, `${kind}: stocktake layout for material`);
  assert.match(quantityMarkup, /100 г/, `${kind}: balance displayed alongside material name`);
  assert.match(quantityMarkup, /<field>(Поступило|Израсходовано|Списано|Возвращено), (?:г|шт\.)<\/field>/, `${kind}: quantity input with operation and unit`);
  if (kind === 'CONSUMPTION') assert.doesNotMatch(quantityMarkup, /<two-columns>/, 'Expense input is single and compact');
  assert.match(quantityMarkup, new RegExp(`\\[title=${kind}\\]`), `${kind}: Q2 title inherits operation`);
  assert.ok(quantityMarkup.includes('Дата прихода') || kind !== 'RECEIPT');
  assert.ok(quantityMarkup.includes('<stock-selector>'), 'Explicit storage selector');
  assert.ok(quantityMarkup.indexOf('Примечание') >= 0 || kind !== 'CONSUMPTION');
  assert.ok(quantityMarkup.indexOf('<field>') < quantityMarkup.indexOf('Краска'), `${kind}: note is before material list`);
  if (kind === 'CONSUMPTION') assert.doesNotMatch(quantityMarkup, /Тюбиков выбыло/, 'Quick consumption needs grams only');
  assert.doesNotMatch(quantityMarkup, /value="0"/, `${kind}: no invented initial quantity`);
  await form.submit({ preventDefault() {} });
  assert.equal(created?.kind, kind);
  assert.equal(created.lines.length, 1);
  assert.equal(created.lines[0].itemId, 'A');
  assert.equal(created.lines[0].quantity, 7);
  if (kind === 'CONSUMPTION') assert.equal(created.lines[0].containerDelta, undefined,
    'Consumption should not request tube counting');
  else assert.equal(created.lines[0].containerDelta, kind === 'RECEIPT' ? 7 : kind === 'WRITE_OFF' ? -2 : 2);
  assert.equal(created.lines[0].storageLocationId,'primary');
  assert.equal(created.occurredAt,'2026-11-24T12:00:00.000Z');
  assert.ok(created.movementId,'Idempotent request ID');
  if(kind==='RECEIPT') assert.equal(created.lines[0].quantityUnit,'шт.');
  if (kind === 'RECEIPT') assert.equal(created.supplier, 'Поставщик');
  assert.equal(first.closed, true, `${kind}: close selection after save`);
  assert.equal(second.closed, true, `${kind}: close quantities after save`);
}
console.log('PASS: 4 inventory operations select real items, submit quantity/tubes, close both steps');
