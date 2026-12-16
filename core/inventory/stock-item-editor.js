import {
  actionBlock, button, compactButton, field, modal, mountModal, openNotice, select,
} from '../../ui/ui.js';
import { compactCheck } from '../../ui/selection/check-list.js';
import { moveDesktopQTool } from '../../ui/v2/z-layout.js';
import { escapeHtml } from '../../ui/utils/escape-html.js';
import { getInventoryItem, getInventoryItems, getInventorySnapshot } from './data.js';
import { stockItemMetrics } from './stock-metrics.js';
import { inventoryCardReceiptUnit } from './stock-movement-quantity.js';
import { currentWarehouseQuote } from './warehouse-pricing.js';
import { createInventoryItem, updateInventoryItem } from './service.js';
import { inventoryCriterionGroups, criterionOptions } from './classification.js';
import { stockNestedCriteria, stockRootCriterion } from './stock-catalog.js';
import { stockIdentifierPairs } from './stock-identity.js';
import {
  inventoryStockThresholdInput, inventoryStockThresholdStored, inventoryStockThresholdUnit,
} from './completeness.js';

// One stock item owns identity and stock. Supplier offers remain separate records.
const normalized = value => String(value ?? '').trim().replace(/\s+/g, ' ').toLocaleLowerCase('ru-RU');
const textValue = value => String(value ?? '').trim();
const numberValue = value => value == null || value === '' ? '' : String(value);
const optionalAmount = (raw, label, { integer = false, positive = false, signed = false } = {}) => {
  const value = textValue(raw).replace(',', '.');
  if (!value) return null;
  const n = Number(value);
  if (!Number.isFinite(n) || !signed && n < 0 || positive && n <= 0 || integer && !Number.isSafeInteger(n))
    throw new Error('Проверьте поле «' + label + '».');
  return n;
};
const hasOwn = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);
const same = (left, right) => JSON.stringify(left ?? null) === JSON.stringify(right ?? null);

function exclusiveReceipt(form, unit) {
  for (const box of form.querySelectorAll('[data-stock-receipt]'))
    box.checked = box.dataset.stockReceipt === unit;
  const hidden = form.querySelector('[name="receiptUnit"]');
  if (hidden) hidden.value = unit;
  const quantity = form.querySelector('[name="packPieces"]');
  if (quantity) quantity.disabled = unit !== 'уп.';
}

function receiptMarkup(unit) {
  return '<div class="stock-position-receipt">' +
    '<span class="inventory-editor-label">Приход</span>' +
    '<div class="inventory-editor-extra-toggles">' +
      compactCheck({ label: 'Шт.', checked: unit !== 'уп.', data: 'data-stock-receipt="шт."' }) +
      compactCheck({ label: 'Уп.', checked: unit === 'уп.', data: 'data-stock-receipt="уп."' }) +
    '</div><input name="receiptUnit" type="hidden" value="' + escapeHtml(unit || 'шт.') + '"></div>';
}

function quantityPriceMarkup({ receipt = 'шт.', count = '', price = '', locked = false } = {}) {
  return '<div class="stock-position-two-fields">' +
    field({ label: 'Шт. в упаковке', name: 'packPieces', value: count, type: 'number',
      inputmode: 'numeric', min: '1', step: '1', disabled: receipt !== 'уп.' }) +
    field({ label: 'Закупка, ₽', name: 'purchasePrice', value: price, type: 'number',
      inputmode: 'decimal', min: '0', step: 'any', disabled: locked }) +
    '</div>';
}

function checkUniqueName(name, currentId = '') {
  if (!name) throw new Error('Укажите короткое название.');
  if (getInventoryItems().some(item => item.itemId !== currentId
      && normalized(item.name) === normalized(name)))
    throw new Error('Такое название уже есть. Укажите другое, например добавьте номер 002.');
}

function showFailure(layer, error) {
  const message = error instanceof Error ? error.message : 'Не удалось сохранить позицию.';
  const notice = layer?.querySelector('[data-stock-position-error]');
  if (notice) { notice.hidden = false; notice.textContent = message; }
  openNotice({ title: 'Не удалось сохранить', message });
}

function registerReceiptToggle(form, onChange = () => {}) {
  form.addEventListener('change', event => {
    const control = event.target?.closest?.('[data-stock-receipt]');
    if (!control) return;
    exclusiveReceipt(form, control.dataset.stockReceipt);
    onChange();
  });
}

function savedItemId(before) {
  return getInventoryItems().find(row => !before.has(row.itemId))?.itemId || '';
}

export function openQuickStockItemX(defaults = {}, onSaved = () => {}) {
  const content = '<form data-quick-stock-position class="stock-position-form">' +
    field({ label: 'Короткое название', name: 'name', value: defaults.name || '',
      required: true, autocomplete: 'off' }) +
    receiptMarkup('шт.') +
    quantityPriceMarkup() +
    actionBlock(button('Применить', { data: 'data-quick-stock-apply', type: 'submit' })) +
    '<p class="form-error" data-stock-position-error hidden role="alert"></p></form>';
  const layer = mountModal(document.body, modal(content, {
    title: 'Складская единица', variant: 'x', surface: 'app', xRole: 'editor',
  }));
  if (!layer) return null;
  const form = layer.querySelector('[data-quick-stock-position]');
  registerReceiptToggle(form);
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const apply = form.querySelector('[data-quick-stock-apply]');
    if (apply.disabled) return;
    try {
      const data = new FormData(form);
      const name = textValue(data.get('name'));
      checkUniqueName(name);
      const receipt = textValue(data.get('receiptUnit'));
      const pack = receipt === 'уп.' ? optionalAmount(data.get('packPieces'),
        'Шт. в упаковке', { integer: true, positive: true }) : 1;
      if (receipt === 'уп.' && pack == null)
        throw new Error('Укажите количество штук в упаковке.');
      const price = optionalAmount(data.get('purchasePrice'), 'Закупка');
      const before = new Set(getInventoryItems().map(row => row.itemId));
      apply.disabled = true;
      await createInventoryItem({
        name, receiptUnit: receipt, unit: 'шт.', packageQuantity: pack,
        thresholdUnit: 'шт.', canConsume: false, canSell: false,
        ...(price == null ? {} : { referencePrice: price }),
        ...(defaults.manufacturer ? { manufacturer: defaults.manufacturer } : {}),
      });
      const itemId = savedItemId(before);
      layer.v2Close?.();
      onSaved(itemId);
    } catch (error) {
      apply.disabled = false;
      showFailure(layer, error);
    }
  });
  return layer;
}

function stockInfoButton(key, title) {
  return compactButton({ kind: 'info', data: 'data-stock-info="' + key + '"',
    aria: 'Информация: ' + title });
}

function panel(title, key, contents, { checked = null, opened = false, info = false } = {}) {
  // Controls are siblings of details: the checkbox and info never toggle disclosure.
  const controls = (checked === null ? '' :
    compactCheck({ checked, aria: title + ': включить', data: 'data-stock-option="' + key + '"' })) +
    (info ? stockInfoButton(key, title) : '');
  const actions = controls ? '<div class="inventory-editor-heading__controls">' +
    controls + '</div>' : '';
  return '<section class="inventory-editor-panel" data-stock-panel="' + key + '">' +
    '<details' + (opened ? ' open' : '') + '><summary class="inventory-editor-summary">' +
    escapeHtml(title) + '</summary><div class="inventory-editor-panel__body">' +
    contents + '</div></details>' + actions + '</section>';
}

const STOCK_EDITOR_HELP = {
  groups: {
    title: 'Группы',
    paragraphs: [
      'Группы нужны для упорядочивания складских позиций. Например: группа «Уход», внутри неё значение «Шампунь».',
      'В первой строке выберите группу и её значение. Нажатие «+» добавляет следующий уровень. Уровней может быть несколько — заполняйте только необходимые.',
      'Пустые строки не создают группировку. Производитель и номер позиции заполняются отдельно.',
    ],
  },
  consume: {
    title: 'Расход',
    paragraphs: [
      'Включите расход галочкой, только если складская позиция используется в работе и её нужно списывать. Для позиции, которая просто хранится, заполнять раздел необязательно.',
      'В первом поле укажите вес, объём или количество. Справа выберите единицу: г, мл или шт. Для упаковки количество штук подставляется автоматически.',
      'Если выбраны граммы, «Масса брутто» — вес продукта вместе с тарой. Укажите вес пустой тары, если он известен. «Масса нетто» рассчитается автоматически; без указанной тары она равна брутто.',
      'При выборе мл или шт. поле тары недоступно, нетто совпадает с введённым количеством.',
      'Укажите количество расхода. Изначально стоит 1. Себестоимость рассчитывается автоматически из закупочной цены и количества, доступного для расхода.',
    ],
  },
  sale: {
    title: 'Продажа',
    paragraphs: [
      'Включите продажу галочкой, если позиция продаётся. Если она не продаётся, раздел можно оставить выключенным.',
      'Продаётся одна приходная единица целиком: штука или упаковка. Дополнительное количество выбирать не нужно.',
      'Укажите наценку и её тип: в процентах (%) или фиксированной суммой в рублях (₽). Цена продажи автоматически рассчитывается от текущей закупочной цены.',
      'Если закупочная цена пока неизвестна, рассчитать цену продажи автоматически нельзя.',
    ],
  },
  stock: {
    title: 'Запас и контроль',
    paragraphs: [
      'Критический остаток — нижний уровень запаса. Он помогает понять, когда позицию пора пополнить.',
      'Желаемый остаток — количество, которое вы хотите поддерживать на складе.',
      'Укажите нужные значения в двух полях. Можно заполнить одно, оба или оставить их пустыми. Единица учёта показывается рядом с количеством.',
    ],
  },
};

function openStockEditorTechnicalInfo(key) {
  const info = STOCK_EDITOR_HELP[key];
  if (!info) return null;
  const html = '<div class="modal-title"><h2>' + escapeHtml(info.title) + '</h2>' +
    info.paragraphs.map(paragraph => '<p>' + escapeHtml(paragraph) + '</p>').join('') +
    '</div>';
  return mountModal(document.body, modal(html, {
    title: info.title, variant: 'technical', surface: 'app',
  }));
}

function numberField(label, name, value, unit = '', disabled = false) {
  return '<div class="stock-position-number">' +
    field({ label, name, value: numberValue(value), type: 'number', min: '0',
      inputmode: 'decimal', step: 'any', disabled }) +
    (unit ? '<span class="stock-position-unit">' + escapeHtml(unit) + '</span>' : '') +
    '</div>';
}

function stockMetricField(label, name, value, unit) {
  return '<div class="stock-position-number">' +
    field({ label, name, value: value == null ? '—' :
      Number(value).toLocaleString('ru-RU', { maximumFractionDigits: 3 }),
      type: 'text', disabled: true }) +
    '<span class="stock-position-unit">' + escapeHtml(unit) + '</span></div>';
}

// An operation owns the quantity and money; the position card only reads it.
function stockMetricRow(key, label, metric, unit, moneyLabel = 'Стоимость') {
  return '<div class="inventory-editor-row">' +
    stockMetricField(label, key + 'Quantity', metric.quantity, unit) +
    stockMetricField(moneyLabel, key + 'Amount', metric.amount, '₽') +
    '</div>';
}

export function supplierPurchase(item) {
  const linked = Boolean(item?.primaryOfferId);
  const priced = item?.basePriceSource === 'primary-offer' && item?.basePrice != null;
  return { locked: linked, value: linked ? priced ? item.basePrice : ''
    : item?.referencePrice ?? '' };
}

export function stockPackPieces(item) {
  if (item?.receiptUnit !== 'уп.') return '';
  if (item.unit === 'шт.' && Number.isSafeInteger(Number(item.packageQuantity))
      && Number(item.packageQuantity) > 0) return item.packageQuantity;
  const factor = Number(item.conversionRules?.find(row => row.unit === 'шт.')?.stockPerUnit);
  if (factor > 0 && Number(item.packageQuantity) > 0) {
    const count = Number(item.packageQuantity) / factor;
    if (Number.isSafeInteger(count) && count > 0) return count;
  }
  return '';
}

function consumptionContents(item) {
  if (item?.receiptUnit === 'уп.') return { quantity: stockPackPieces(item), unit: 'шт.', tare: '' };
  const unit = ['г', 'мл', 'шт.'].includes(item?.nominalUnit) ? item.nominalUnit
    : ['г', 'мл', 'шт.'].includes(item?.consumeUnit) ? item.consumeUnit
    : item?.grossWeight != null ? 'г' : 'г';
  const quantity = unit === 'г' && item?.grossWeight != null
    ? item.grossWeight : item?.nominalQuantity ?? '';
  return { quantity, unit, tare: unit === 'г' ? item?.tareWeight ?? '' : '' };
}

function netContents(gross, tare, unit) {
  if (gross == null) return null;
  if (unit !== 'г' || tare == null) return gross;
  if (tare > gross) return null;
  return Math.round((gross - tare) * 1000) / 1000;
}

// Shared arithmetic for the open card, saved stock table and service estimate.
export function stockConsumptionAmount(price,quantity,contents){
  if([price,quantity,contents].some(value=>value==null||value===''))return null;
  const [p,q,c]=[price,quantity,contents].map(Number);
  return [p,q,c].every(Number.isFinite)&&p>=0&&q>=0&&c>0?p*q/c:null;
}

// One Professional domain calculation for the card, table and service.
export function stockCardCurrentExpense(item,requestedUnit='',quantity=1){
  const quote=currentWarehouseQuote(item,quantity,requestedUnit);
  return {value:quote.amount,unit:quote.unit};
}

// One owner for coupled content quantities, physical weights and conversions.
export function stockContentPatch(item,gross,tare,unit){
  if(!['г','мл','шт.'].includes(unit))throw new Error('Выберите единицу содержимого.');
  if(gross!=null&&(!Number.isFinite(gross)||gross<=0))throw new Error('Проверьте количество содержимого.');
  if(tare!=null&&(!Number.isFinite(tare)||tare<0))throw new Error('Проверьте массу тары.');
  if(unit==='г'&&gross!=null&&tare!=null&&tare>=gross)throw new Error('Масса тары должна быть меньше массы брутто.');
  const net=netContents(gross,tare,unit);
  const patch={nominalQuantity:net,nominalUnit:net==null?null:unit};
  if(unit==='г'){patch.grossWeight=gross;patch.tareWeight=gross==null?null:tare??0;}
  if(item.unit==='шт.'){
    const prev=Array.isArray(item.conversionRules)?item.conversionRules:[];
    patch.conversionRules=[...prev.filter(rule=>!['г','мл'].includes(rule.unit)),
      ...(net!=null&&net>0&&unit!=='шт.'?[{unit,stockPerUnit:1/net}]:[])];
  }
  return patch;
}

function supplierLinkedText(item) {
  return item?.primaryOfferId ? '<p class="stock-position-note">Цена определяется выбранным контрагентом.</p>' : '';
}

function stockUnit(item) {
  return item?.thresholdUnit || inventoryStockThresholdUnit(item) || 'шт.';
}

function groupChoices(item, groups) {
  const rows = groups.map(group => ({
    id: group.id,
    value: textValue(group.legacyField
      ? item?.[group.legacyField] : item?.criteriaValues?.[group.id]),
  })).filter(row => row.value);
  return rows.length ? rows : [{ id: '', value: '' }];
}

export function openStockItemQEditor(itemId = '', defaults = {}, onSaved = () => {}, stockScope = 'total') {
  const current = itemId ? getInventoryItem(itemId) : null;
  const creating = !current;
  const suppliedFacts=creating?Object.fromEntries(
    ['grossWeight','tareWeight','nominalQuantity','nominalUnit','consumeUnit']
      .filter(key=>defaults[key]!=null).map(key=>[key,defaults[key]]),
  ):{};
  const item = current || {
    ...suppliedFacts,
    name: defaults.name || '', manufacturer: defaults.manufacturer || '',
    sku: defaults.sku || '', barcode: defaults.barcode || '',
    receiptUnit: defaults.receiptUnit === 'уп.' ? 'уп.' : 'шт.', unit: 'шт.',
    packageQuantity: defaults.packageQuantity ?? null, canConsume: false,
    // The same stock form is opened from Inventory or from Service → Товары.
    // Only a new item created from Service starts with «Продажа» enabled.
    canSell: defaults.usage === 'sale',
  };
  const receipt = inventoryCardReceiptUnit(item);
  const purchase = supplierPurchase(item);
  const count = stockPackPieces(item);
  const contents = consumptionContents(item);
  const accounting = stockItemMetrics(item, getInventorySnapshot(), stockScope);
  const allGroups = inventoryCriterionGroups();
  const root = stockRootCriterion(allGroups);
  const groups = stockNestedCriteria(allGroups);
  let slots = groupChoices(item, groups);
  const originalSlots = JSON.stringify(slots);
  const originalReceipt = receipt;
  const missingLegacyPackCount = !creating && receipt === 'уп.' && !count;
  const originalCount = count;
  const originalPrice = purchase.value;
  const original = {
    name: item.name || '', manufacturer: item.manufacturer || '',
    code: textValue(item.code),
    sku: item.sku || '', barcode: item.barcode || '',
    consumeOn: item.canConsume === true,
    consumeQuantity: numberValue(item.consumeQuantity ?? 1),
    grossQuantity: numberValue(contents.quantity),
    grossUnit: contents.unit,
    tareQuantity: numberValue(contents.tare),
    saleOn: item.canSell === true,
    markup: numberValue(item.saleMarkupValue),
    markupMode: item.saleMarkupMode || 'percent',
    minStock: numberValue(creating ? '' : inventoryStockThresholdInput(item, item.minStock)),
    targetStock: numberValue(creating ? '' : inventoryStockThresholdInput(item, item.targetStock)),
  };
  const classification = '<div class="inventory-editor-group">' +
    '<div class="inventory-editor-row">' +
      select({ label: 'Производитель', name: 'manufacturer', value: original.manufacturer,
        options: criterionOptions(root, original.manufacturer) }) +
      field({label:'Код',name:'code',value:original.code,autocomplete:'off'}) +
    '</div>' +
    '<div class="stock-position-group-heading"><span>Группы</span>' +
      '<div class="inventory-editor-extra-toggles">' +
        compactButton({ kind: 'add', data: 'data-stock-group-add',
          aria: 'Добавить группу' }) +
        stockInfoButton('groups', 'Группы') + '</div></div>' +
    '<div data-stock-groups></div>' +
    '<div class="inventory-editor-row" data-stock-identifier-fields></div></div>';
  const consumption = '<div class="inventory-editor-group">' +
    '<div data-stock-content-fields></div>' +
    '<div class="inventory-editor-row">' +
      numberField('Количество расхода', 'consumeQuantity', original.consumeQuantity, original.grossUnit) +
      numberField('Себестоимость', 'consumeCost', '', '₽', true) +
    '</div></div>';
  const sale = '<div class="inventory-editor-group">' +
    '<div class="inventory-editor-row">' +
      field({ label: 'Наценка', name: 'markup', value: original.markup,
        type: 'number', step: 'any', inputmode: 'decimal' }) +
      select({ label: 'Тип наценки', name: 'markupMode', value: original.markupMode,
        options: [{ value: 'percent', label: '%' }, { value: 'amount', label: '₽' }] }) +
    '</div>' +
    numberField('Цена продажи', 'salePriceCalculated', item.salePrice ?? '', '₽', true) +
    '</div>';
  const stock = '<div class="inventory-editor-group">' +
    '<div class="inventory-editor-row">' +
      numberField('Критический остаток', 'minStock', original.minStock, stockUnit(item)) +
      numberField('Желаемый остаток', 'targetStock', original.targetStock, stockUnit(item)) +
    '</div></div>';
  const accountingInfo = '<div class="inventory-editor-group">' +
    stockMetricRow('receipt', 'Поступление', accounting.receipt, accounting.unit) +
    stockMetricRow('consumption', 'Расход', accounting.consumption, accounting.unit) +
    stockMetricRow('balance', 'Остаток', accounting.balance, accounting.unit) +
    stockMetricRow('sale', 'Продажа', accounting.sale, accounting.unit, 'Выручка') +
    '</div>';
  const position = '<div class="inventory-editor-group">' +
    field({ label: 'Короткое название', name: 'name', value: original.name,
      required: true, autocomplete: 'off' }) +
    receiptMarkup(receipt) +
    quantityPriceMarkup({ receipt, count, price: purchase.value, locked: purchase.locked }) +
    supplierLinkedText(item) + '</div>';
  const html = '<form data-stock-full-position class="stock-position-form">' +
    '<div class="inventory-item-accordion">' +
      panel('Позиция', 'position', position, { opened: true }) +
      panel('Классификация', 'classification', classification) +
      panel('Расход', 'consume', consumption, { checked: original.consumeOn, info: true }) +
      panel('Продажа', 'sale', sale, { checked: original.saleOn, info: true }) +
      panel('Запас и контроль', 'stock', stock, { info: true }) +
      panel('Учёт', 'accounting', accountingInfo) +
    '</div>' + actionBlock(button(creating ? 'Применить' : 'Сохранить',
      { data: 'data-stock-full-apply', type: 'submit' })) +
    '<p class="form-error" data-stock-position-error hidden role="alert"></p></form>';
  const layer = mountModal(document.body, modal(html, {
    title: creating ? 'Складская единица' : item.name, variant: 'q', surface: 'app',
  }));
  if (!layer) return null;
  const form = layer.querySelector('[data-stock-full-position]');
  const saveAction=form.querySelector('[data-stock-full-apply]');
  form.id='stock-position-'+(globalThis.crypto?.randomUUID?.()||String(Date.now()));
  saveAction.setAttribute('form',form.id);
  moveDesktopQTool(saveAction,{compactHeader:true});
  const input = name => form.elements.namedItem(name);
  const pairs=stockIdentifierPairs(item);
  let selectedPair=pairs.findIndex(pair=>pair.sku===original.sku&&pair.barcode===original.barcode);
  let addingPair=creating||selectedPair<0;
  const identityHost=form.querySelector('[data-stock-identifier-fields]');
  const drawIdentifiers=()=>{
    if(addingPair){
      identityHost.innerHTML=field({label:'Артикул',name:'sku',value:selectedPair>=0?pairs[selectedPair].sku:''})+
        field({label:'Штрихкод',name:'barcode',value:selectedPair>=0?pairs[selectedPair].barcode:''});
      return;
    }
    const options=key=>[...pairs.map((pair,index)=>({value:String(index),label:pair[key]||'—',meta:pair[key==='sku'?'barcode':'sku']})),{value:'add',label:'Добавить'}];
    identityHost.innerHTML=select({label:'Артикул',name:'skuPair',value:String(selectedPair),options:options('sku')})+
      select({label:'Штрихкод',name:'barcodePair',value:String(selectedPair),options:options('barcode')});
  };
  const read = name => (!addingPair&&['sku','barcode'].includes(name))?textValue(pairs[selectedPair]?.[name]):textValue(input(name)?.value);
  drawIdentifiers();
  identityHost.addEventListener('change',event=>{
    if(!['skuPair','barcodePair'].includes(event.target?.name))return;
    if(event.target.value==='add'){addingPair=true;if(original.sku&&original.barcode)selectedPair=-1;}
    else {const index=Number(event.target.value);if(!pairs[index])return;selectedPair=index;}
    drawIdentifiers();
  });
  const enabled = type => Boolean(form.querySelector('[data-stock-option="' + type + '"]')?.checked);
  const initialChecks = { consume: original.consumeOn, sale: original.saleOn };
  form.querySelectorAll('[data-stock-info]').forEach(control => {
    control.addEventListener('click', () => {
      openStockEditorTechnicalInfo(control.dataset.stockInfo);
    });
  });
  registerReceiptToggle(form, () => { drawContent(); updatePrices(); });
  const drawGroups = () => {
    const host = form.querySelector('[data-stock-groups]');
    const used = new Set(slots.map(row => row.id).filter(Boolean));
    host.innerHTML = slots.map((slot, index) => {
      const group = groups.find(row => row.id === slot.id);
      const options = [{ value: '', label: 'Выберите группу' },
        ...groups.filter(row => row.id === slot.id || !used.has(row.id))
          .map(row => ({ value: row.id, label: row.name }))];
      return '<div class="stock-position-group-row stock-position-group-row--removable" data-stock-group-row="' + index + '">' +
        select({ name: 'groupKind' + index, aria: 'Группа ' + (index + 1),
          value: slot.id, options }) +
        select({ name: 'groupValue' + index, aria: 'Значение группы ' + (index + 1),
          value: slot.value, options: group ? criterionOptions(group, slot.value)
            : [{ value: '', label: 'Не указано' }] }) +
        compactButton({ kind: 'remove', data: 'data-stock-group-remove="' + index + '"',
          aria: 'Снять группу', disabled: !slot.id }) +
        '</div>';
    }).join('');
    const plus = form.querySelector('[data-stock-group-add]');
    if (plus) plus.disabled = slots.length >= groups.length ||
      !slots.every(row => row.id);
  };
  form.querySelector('[data-stock-group-add]')?.addEventListener('click', () => {
    if (slots.length >= groups.length || !slots.every(row => row.id)) return;
    slots.push({ id: '', value: '' });
    drawGroups();
  });
  form.addEventListener('click', event => {
    const remove = event.target.closest?.('[data-stock-group-remove]');
    if (!remove) return;
    const index = Number(remove.dataset.stockGroupRemove);
    if (!Number.isSafeInteger(index) || index < 0 || index >= slots.length) return;
    if (slots.length === 1) slots = [{ id: '', value: '' }];
    else slots.splice(index, 1);
    drawGroups();
  });
  form.addEventListener('change', event => {
    const target = event.target;
    const kind = String(target?.name || '').match(/^groupKind(\d+)$/);
    const val = String(target?.name || '').match(/^groupValue(\d+)$/);
    if (kind && slots[Number(kind[1])]) {
      slots[Number(kind[1])] = { id: textValue(target.value), value: '' };
      drawGroups();
    } else if (val && slots[Number(val[1])]) {
      slots[Number(val[1])].value = textValue(target.value);
      drawGroups();
    }
  });
  let pieceGross = original.grossQuantity;
  let pieceUnit = original.grossUnit;
  let pieceTare = original.tareQuantity;
  const drawContent = () => {
    const host = form.querySelector('[data-stock-content-fields]');
    if (!host) return;
    const isPack = read('receiptUnit') === 'уп.';
    host.innerHTML = '<div class="inventory-editor-row">' +
      numberField('Масса брутто', 'grossQuantity',
        isPack ? read('packPieces') : pieceGross, '', isPack) +
      (isPack
        ? field({ label: 'Единица', name: 'grossUnitLocked', value: 'шт.', disabled: true }) +
          '<input type="hidden" name="grossUnit" value="шт.">'
        : select({ label: 'Единица', name: 'grossUnit', value: pieceUnit,
          options: [{ value: 'г', label: 'г' }, { value: 'мл', label: 'мл' },
            { value: 'шт.', label: 'шт.' }] })) +
      '</div>' +
      '<div class="inventory-editor-row">' +
        numberField('Масса тары', 'tareQuantity', isPack ? '' : pieceTare, '',
          isPack || pieceUnit !== 'г') +
        numberField('Масса нетто', 'netQuantity', '', isPack ? 'шт.' : pieceUnit, true) +
      '</div>';
    updatePrices();
  };
  const updatePrices = () => {
    const isPack = read('receiptUnit') === 'уп.';
    const unit = isPack ? 'шт.' : read('grossUnit');
    const grossInput = input('grossQuantity');
    if (isPack && grossInput) grossInput.value = read('packPieces');
    const gross = optionalFinite(isPack ? read('packPieces') : read('grossQuantity'));
    const tareInput = input('tareQuantity');
    if (tareInput) tareInput.disabled = isPack || unit !== 'г';
    // An unknown tare counts as zero only for the visible net/cost calculation.
    const tare = unit === 'г' && !isPack ? optionalFinite(read('tareQuantity')) : null;
    const price = optionalFinite(read('purchasePrice'));
    const net = netContents(gross,tare,unit);
    if (input('netQuantity')) input('netQuantity').value = net == null ? '' : formatPrice(net);
    for (const name of ['netQuantity', 'consumeQuantity']) {
      const suffix = input(name)?.closest('.stock-position-number')?.querySelector('.stock-position-unit');
      if (suffix) suffix.textContent = unit;
    }
    // Do not invent a rate for unsaved price or content changes.
    const unchanged=!creating&&read('receiptUnit')===originalReceipt&&
      price===optionalFinite(originalPrice)&&unit===original.grossUnit&&
      gross===optionalFinite(original.grossQuantity)&&
      tare===(unit==='г'&&!isPack?optionalFinite(original.tareQuantity):null);
    const expense=unchanged?stockCardCurrentExpense(item).value:null;
    if (input('consumeCost')) input('consumeCost').value=expense==null?'':formatPrice(expense);
    const markup = optionalFinite(read('markup'),true);
    const salePrice = price == null || markup == null ? null
      : read('markupMode') === 'amount' ? price + markup : price * (1 + markup / 100);
    if (input('salePriceCalculated')) input('salePriceCalculated').value =
      salePrice == null ? '' : formatPrice(salePrice);
  };
  function formatPrice(value) { return String(Math.round((value + Number.EPSILON) * 100) / 100); }
  function optionalFinite(value, signed=false) {
    if (value == null || value === '') return null;
    const n = Number(String(value).replace(',', '.'));
    return Number.isFinite(n) && (signed || n >= 0) ? n : null;
  }
  const syncModes = () => {
    for (const kind of ['consume', 'sale']) {
      const body = form.querySelector('[data-stock-panel="' + kind + '"] .inventory-editor-panel__body');
      body?.classList.toggle('is-inactive', !enabled(kind));
    }
  };
  form.addEventListener('input', event => {
    if (read('receiptUnit') !== 'уп.' && event.target?.name === 'grossQuantity')
      pieceGross = event.target.value;
    if (read('receiptUnit') !== 'уп.' && event.target?.name === 'tareQuantity')
      pieceTare = event.target.value;
    updatePrices();
  });
  form.addEventListener('change', event => {
    if (event.target?.name === 'grossUnit' && read('receiptUnit') !== 'уп.') {
      pieceUnit = event.target.value;
      const tare = input('tareQuantity');
      if (tare) tare.value = pieceUnit === 'г' ? pieceTare : '';
    }
    syncModes();
    updatePrices();
  });
  drawGroups();
  drawContent();
  syncModes();
  const commit = async event => {
    event.preventDefault();
    const apply = saveAction;
    if (apply.disabled) return;
    try {
      const name = read('name');
      checkUniqueName(name, item.itemId);
      const barcode=read('barcode');
      if(barcode&&(creating||barcode!==original.barcode)&&getInventoryItems().some(row=>row.itemId!==item.itemId&&stockIdentifierPairs(row).some(pair=>pair.barcode===barcode)))
        throw Error('Складская единица с этим штрихкодом уже существует. Выберите её в остатках.');
      const receiptNow = read('receiptUnit');
      const packNow = receiptNow === 'уп.'
        ? optionalAmount(read('packPieces'), 'Шт. в упаковке', { integer: true, positive: true }) : 1;
      if (receiptNow === 'уп.' && packNow == null && !missingLegacyPackCount)
        throw new Error('Укажите количество штук в упаковке.');
      const priceNow = purchase.locked ? null : optionalAmount(read('purchasePrice'), 'Закупка');
      // Copy declared supplier facts only when creating the stock item.
      // No link or edit of an existing card replaces its own measurements.
      const patch = {...suppliedFacts};
      if (name !== original.name) patch.name = name;
      if(read('code')!==original.code)patch.code=read('code');
      if (receiptNow !== originalReceipt || !item.receiptUnit) patch.receiptUnit = receiptNow;
      if (receiptNow !== originalReceipt || !item.receiptUnit || receiptNow === 'уп.' && packNow != null
          && String(packNow) !== String(originalCount))
        patch.packageQuantity = packNow;
      if (!purchase.locked && !same(priceNow, optionalFinite(originalPrice)))
        patch.referencePrice = priceNow;
      if(creating||read('manufacturer')!==original.manufacturer)patch.manufacturer=read('manufacturer');
      if(creating||read('sku')!==original.sku||read('barcode')!==original.barcode){
        patch.sku=read('sku');patch.barcode=read('barcode');
      }
      if (JSON.stringify(slots) !== originalSlots) {
        const mapped = new Map(slots.filter(row => row.id && row.value).map(row => [row.id, row.value]));
        for (const group of groups.filter(row => row.legacyField)) {
          const next = mapped.get(group.id) || '';
          if (next !== textValue(item[group.legacyField])) patch[group.legacyField] = next;
        }
        const custom = groups.filter(row => !row.legacyField);
        if (custom.length) patch.criteriaValues = Object.fromEntries(custom.map(group =>
          [group.id, mapped.get(group.id) || '']));
      }
      const consumeNow = enabled('consume');
      if (consumeNow !== initialChecks.consume) patch.canConsume = consumeNow;
      if (consumeNow) {
        const qty = optionalAmount(read('consumeQuantity'), 'Количество расхода', { positive: true });
        if (qty == null) throw new Error('Укажите количество расхода.');
        if (qty !== Number(original.consumeQuantity) || consumeNow !== initialChecks.consume)
          patch.consumeQuantity = qty;
        const isPack = receiptNow === 'уп.';
        const unit = isPack ? 'шт.' : read('grossUnit');
        if (unit !== item.consumeUnit) patch.consumeUnit = unit;
        if (!isPack) {
          const gross = optionalAmount(read('grossQuantity'), 'Масса брутто', { positive: true });
          const tare = unit === 'г'
            ? optionalAmount(read('tareQuantity'), 'Масса тары') : null;
          if (unit === 'г' && gross != null && tare != null && tare >= gross)
            throw new Error('Масса тары должна быть меньше массы брутто.');
          const grossEdited = read('grossQuantity') !== original.grossQuantity;
          const unitEdited = unit !== original.grossUnit;
          const tareEdited = unit === 'г' && read('tareQuantity') !== original.tareQuantity;
          if (grossEdited || unitEdited || tareEdited) {
            // Gross/tare are physical gram weights. For ml/pieces only the
            // nominal amount/unit is recorded; never store millilitres as grams.
            Object.assign(patch,stockContentPatch(item,gross,tare,unit));
          }
        }
      }
      const saleNow = enabled('sale');
      if (saleNow !== initialChecks.sale) patch.canSell = saleNow;
      if (saleNow) {
        const markup = optionalAmount(read('markup'), 'Наценка', {signed:true});
        const finalPrice=optionalFinite(input('salePriceCalculated')?.value,true);
        if(finalPrice!=null&&finalPrice<0)throw Error('Цена продажи не может быть отрицательной.');
        const mode = read('markupMode');
        if (markup !== optionalFinite(original.markup,true) || mode !== original.markupMode
            || saleNow !== initialChecks.sale || receiptNow !== originalReceipt
            || hasOwn(patch, 'referencePrice')) {
          patch.saleMarkupMode = mode;
          patch.saleMarkupValue = markup;
          patch.salePrice = optionalFinite(input('salePriceCalculated')?.value);
        }
        const saleEdited = markup !== optionalFinite(original.markup,true) || mode !== original.markupMode
          || saleNow !== initialChecks.sale || receiptNow !== originalReceipt
          || hasOwn(patch, 'referencePrice');
        if (saleEdited && (item.saleUnit !== receiptNow || Number(item.saleQuantity) !== 1
            || saleNow !== initialChecks.sale)) {
          patch.saleUnit = receiptNow;
          patch.saleQuantity = 1;
        }
      }
      for (const [key, label] of [['minStock', 'Критический остаток'], ['targetStock', 'Желаемый остаток']]) {
        const now = read(key);
        if (now !== original[key]) {
          const amount = optionalAmount(now, label);
          patch[key] = amount == null ? null : inventoryStockThresholdStored(item, amount);
        }
      }
      if (!Object.keys(patch).length) {
        openNotice({ title: 'Сохранение', message: 'Нет изменений.' });
        return;
      }
      apply.disabled = true;
      if (creating) {
        const before = new Set(getInventoryItems().map(row => row.itemId));
        await createInventoryItem({ ...patch, name, ...(defaults.catalogName ? {catalogName:defaults.catalogName} : {}), receiptUnit: receiptNow,
          unit: 'шт.', packageQuantity: packNow, thresholdUnit: 'шт.',
          canConsume: consumeNow, canSell: saleNow });
        const savedId = savedItemId(before);
        layer.v2Close?.();
        onSaved(savedId);
      } else {
        await updateInventoryItem(item.itemId, patch);
        layer.v2Close?.();
        onSaved(item.itemId);
      }
    } catch (error) {
      apply.disabled = false;
      showFailure(layer, error);
    }
  };
  form.addEventListener('submit', commit);
  return layer;
}
