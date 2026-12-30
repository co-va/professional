import {applyNestedTableHierarchy} from '../../ui/page/page.js';
import { stockIdentitySearchValues } from './stock-identity.js';
import { canonicalInventoryUnit, movementDocumentUnit, receiptDocumentQuantity, writeOffDocumentUnits, writeOffDocumentLine, effectiveMovementFromFacts } from './stock-movement-quantity.js';
import { stocktakeUnits, stocktakeMeasure, stocktakeCountTotals, stocktakeBalanceLabel } from './stocktake-units.js';
import {inventoryDesktop,inventoryDesktopHeader,inventoryDesktopFilter,inventoryDesktopSort,inventoryTable,inventoryRowButton,bindInventoryTableRows,applyInventoryTableHierarchy} from './desktop.js';
import {DATA_EXCHANGE_ICON,GROUP_ICON,VIEW_ICON,STORAGE_ICON,BULK_ICON,ADD_ICON,OPERATIONS_MENU_ICON} from '../../ui/buttons/index.js';
import {
  actionBlock,
  button,
  compactButton,
  details,
  datePicker,
  initDatePickers,
  emptyState,
  field,
  textareaField,
  modal,
  mountModal,
  mountV2ZLayer,
  openNotice,
  page,
  list,
  select,
  setV2ZHeaderRows,
  shortDateTimeParts,
  twoColumnLayout,
  v2ListEntries,
  v2ListEntry,
  initV2ListReorder,
  v2ZLayer,
  workspaceHeaderContext,
} from '../../ui/ui.js';
import { escapeHtml } from '../../ui/utils/escape-html.js';
import { compactCheck } from '../../ui/selection/check-list.js';
import { bindDesktopQStickyCatalog, moveDesktopQTool } from '../../ui/v2/z-layout.js';
import { canUseCapability } from '../access.js';
import { bindDesktopTableEnter, syncInlineDirtyCells, inlineEditorActionMarkup, syncInlineEditorAction, inlineEditorMenuFooter, prepareInlineEditorAnchor, bindInlineEditorEnter, mobileInlineTableMarkup, syncMobileInlineTableScroll } from '../../ui/lists/inline-editor.js';
import {
  inventoryItemCompletion, isWeighedInventoryItem, netStocktakeGrams,
  inventoryStockThresholdInput, inventoryStockThresholdStored,
} from './completeness.js';
import { openInventoryProductAppearanceQ, openInventoryProductOverview } from './product-overview.js';
import {stockTablePrimaryOffer,stockTableReceiptUnit,stockTableExpenseUnit,stockTableContent,stockTableCatalogQuote,stockTableReplacementUnitCost,stockTableBalanceValues,stockTableMatch} from './stock-table-values.js';
import { openQuickStockItemX, openStockItemQEditor, supplierPurchase, stockPackPieces, stockContentPatch } from './stock-item-editor.js';
import {
  openInventoryBulkSupplierLink, prepareInventorySupplierLinks, applyInventorySupplierLinks,
} from './supplier-bulk-link.js';
import { getAuthToken as getInventorySupplierAuthToken } from '../auth.js';
import { renderInventoryOrders, openInventoryOrderFromStock, orderNumber } from './orders.js';
import { classificationOptions, openInventoryClassificationGroups,
  inventoryCriterionGroups, criterionOptions } from './classification.js';
import { openInventoryStoragePicker, inventoryStorageChoices } from './storage.js';
import { openInventoryTransfer } from './movement-transfer.js';
import { renderStockBrandList, buildStockCatalogGroups, stockRootCriterion, stockNestedCriteria, stockOperationItems, stockOperationLevels } from './stock-catalog.js';
import { stockGroupTree, sortedStockChildren, stockGroupValue, stockGroupPath, stockCriterionLevel, stockCriterionColor, stockColorStyle } from './grouping.js';
import { getProfile } from '../profile/data.js';
import { getAllPeople, getIdentityMemberKeys } from '../people/data.js';
import { getRecordRows, getRecordRow } from '../record/data.js';
import { getRecords } from '../record/index.js';
import { unmeasuredUsageCounts } from './unmeasured-usage.js';
import { getProcedures } from '../service/procedures/data.js';
import { planInventoryPositionReorder, planInventoryMoveToEnd } from './position-reorder-plan.js';
import { catalogDisclosure, groupMobileCatalogRows, mobileCatalogTable, mobileCatalogRow, mountStockDocumentQuery, stockDocumentMeasureHeading } from './catalog-ui.js';
import { INVENTORY_TOTAL_SCOPE, inventoryDisplayBalance,
  inventoryItemBelongsToStorage, itemLocationBalance, inventoryLocations, storageName } from './stock-targets.js';
import {
  emptyStockFilters, hasStockFilters, matchesStockFilters,
  stockFilterOptions, stockSupplierNames, STOCK_FILLED, STOCK_EMPTY,
} from './stock-filters.js';
import {
  getInventoryItem,
  getInventoryItems,
  getInventoryClassificationGroups,
  getInventoryStorageLocations,
  getInventoryMovement,
  getInventoryMovements,
  getInventoryOrders,
} from './data.js';
import {
  archiveSelectedInventoryItems,
  updateInventoryItemsBatch,
  correctInventoryMovement, loadInventoryCorrectionFacts,
  createInventoryMovement,
  reconcileInventoryStocktakeHistory,
  loadInventory,
  updateInventoryItem,
  loadInventoryCriteria,
  reorderInventoryCriterionValues,
  reorderInventoryItemsBatch,
  repairInventoryPositions,
} from './service.js';

const UNIT_OPTIONS = [
  { value: 'г', label: 'г' },
  { value: 'мл', label: 'мл' },
  { value: 'шт.', label: 'шт.' },
  { value: 'уп.', label: 'уп.' },
];
const EMPTY_MANUFACTURER = 'Без производителя';
const INVENTORY_SORT_KEY = 'professional.inventory.sort';
const INVENTORY_SORT_MODES = {
  manufacturersSort: ['name-asc', 'name-desc', 'count-desc', 'count-asc'],
  itemsSort: ['position-asc', 'name-asc', 'name-desc', 'balance-desc', 'balance-asc',...['sku','barcode','category','type','unit','price','minStock','targetStock','packageQuantity','grossWeight','tareWeight'].flatMap(key=>[key+'-asc',key+'-desc'])],
};

// Reuse the Contacts convention for persistent local sort preferences.
function readInventorySortModes() {
  try {
    const stored = JSON.parse(localStorage.getItem(INVENTORY_SORT_KEY) || '{}');
    const firstPositionSort = stored?.positionSortVersion !== 2;
    const itemsSort = firstPositionSort ? 'position-asc'
      : INVENTORY_SORT_MODES.itemsSort.includes(stored?.itemsSort) ? stored.itemsSort : 'position-asc';
    if (firstPositionSort) localStorage.setItem(INVENTORY_SORT_KEY, JSON.stringify({
      ...stored, itemsSort, positionSortVersion: 2,
    }));
    return {
      manufacturersSort: INVENTORY_SORT_MODES.manufacturersSort.includes(stored?.manufacturersSort)
        ? stored.manufacturersSort : 'name-asc',
      itemsSort,
    };
  } catch {
    return { manufacturersSort: 'name-asc', itemsSort: 'position-asc' };
  }
}

const STOCK_VIEW = {
  ...readInventorySortModes(),
  manufacturersType: '',
  itemsType: '',
  itemsFilters: emptyStockFilters(),
  storageScope: INVENTORY_TOTAL_SCOPE,
};

function saveInventorySortMode(key, value) {
  if (!INVENTORY_SORT_MODES[key]?.includes(value)) return;
  STOCK_VIEW[key] = value;
  try {
    localStorage.setItem(INVENTORY_SORT_KEY, JSON.stringify({
      manufacturersSort: STOCK_VIEW.manufacturersSort,
      itemsSort: STOCK_VIEW.itemsSort,
      positionSortVersion: 2,
    }));
  } catch {
    // Storage disabled: keep the selected order active for this session.
  }
}
function numberText(value, maximum = 3) {
  const number = Number(value) || 0;
  return number.toLocaleString('ru-RU', { maximumFractionDigits: maximum }).replaceAll('\u00a0', ' ');
}

function moneyText(value) {
  const number = Number(value) || 0;
  return `${number.toLocaleString('ru-RU', { maximumFractionDigits: 2 }).replaceAll('\u00a0', ' ')} ₽`;
}

function normalizedSearch(value = '') {
  return String(value || '').trim().toLocaleLowerCase('ru-RU');
}

function itemSearchText(item = {}) {
  return [
    item.manufacturer,
    item.name,
    item.productType,
    item.category,
    ...stockIdentitySearchValues(item),
    ...stockNestedCriteria(inventoryCriterionGroups()).map(group=>stockGroupValue(item,group)),
  ].filter(Boolean).join(' ').toLocaleLowerCase('ru-RU');
}

function manufacturerName(item = {}) {
  return String(item.manufacturer || '').trim() || EMPTY_MANUFACTURER;
}

function productTypeText(item = {}, exact = false) {
  return String(item.productType || (exact?'':item.category) || '').trim();
}

export function inventoryPositionComparator(left, right) {
  // The manual position is independent for each manufacturer. Together, companies
  // remain grouped by name, with numbered items before unnumbered items inside.
  const company = manufacturerName(left).localeCompare(manufacturerName(right), 'ru', { numeric: true, sensitivity: 'base' });
  if (company) return company;
  const rank = item => Number.isSafeInteger(Number(item.position)) && Number(item.position) > 0
    ? Number(item.position) : Number.MAX_SAFE_INTEGER;
  return rank(left) - rank(right)
    || String(left.name || '').localeCompare(String(right.name || ''), 'ru', { numeric: true, sensitivity: 'base' })
    || String(left.itemId || '').localeCompare(String(right.itemId || ''));
}

function sortItems(items = [], mode = STOCK_VIEW.itemsSort, exactType = false) {
  const rows = [...items];
  const byName = (left, right) => String(left.name || '').localeCompare(String(right.name || ''), 'ru', { numeric: true, sensitivity: 'base' });
  if (mode === 'position-asc') return rows.sort(inventoryPositionComparator);
  if (mode === 'name-desc') return rows.sort((left, right) => byName(right, left));
  if (mode === 'balance-asc') return rows.sort((left, right) => (Number(left.balance) || 0) - (Number(right.balance) || 0) || byName(left, right));
  if (mode === 'balance-desc') return rows.sort((left, right) => (Number(right.balance) || 0) - (Number(left.balance) || 0) || byName(left, right));
  if(mode.includes('-')&&!['name-asc'].includes(mode)) {const [key,dir]=mode.split('-');const value=item=>key==='type'?productTypeText(item,exactType):key==='price'?stockTableCatalogQuote(item).full:item[key];return rows.sort((left,right)=>{const a=value(left),b=value(right);if(a==null||a===''||b==null||b==='')return (Number(a==null||a==='')-Number(b==null||b===''))||byName(left,right);return (['price','minStock','targetStock','packageQuantity','grossWeight','tareWeight'].includes(key)?Number(a)-Number(b):String(a).localeCompare(String(b),'ru',{numeric:true,sensitivity:'base'}))*(dir==='desc'?-1:1)||byName(left,right);});}
  return rows.sort(byName);
}

function matchesType(item, type = '', exactType = false) {
  return !type || productTypeText(item,exactType) === type;
}

function stockTypeOptions(manufacturer = '', exactType = false) {
  const values = [...new Set(getInventoryItems()
    .filter((item) => !manufacturer || manufacturerName(item) === manufacturer)
    .map(item=>productTypeText(item,exactType))
    .filter(Boolean))]
    .sort((left, right) => left.localeCompare(right, 'ru', { numeric: true, sensitivity: 'base' }));
  return [{ value: '', label: 'Все значения' }, ...values.map((value) => ({ value, label: value }))];
}

function movementTitle(movement = {}) {
  if (movement.personUei) return String(movement.personUei);
  if (movement.kind === 'RECEIPT') return 'Приход';
  if (movement.kind === 'CONSUMPTION') return 'Расход';
  if (movement.kind === 'WRITE_OFF') return 'Списание';
  if (movement.kind === 'TRANSFER') return 'Перемещение';
  if (movement.kind === 'SALE') return 'Продажа';
  if (movement.kind === 'RETURN') return 'Возврат на склад';
  if (movement.kind === 'SUPPLIER_RETURN') return 'Возврат поставщику';
  if (movement.kind === 'ADJUSTMENT') return 'Инвентаризация';
  if (movement.kind === 'CORRECTION') return 'Корректировка';
  return 'Движение';
}

function movementLocationLabel(id) {
  const place=getInventoryStorageLocations().find(row=>String(row.locationId)===String(id));
  return storageName(place)||(id==='primary'?'Не распределено':'');
}
// Operation is the physical stock effect; status explains its origin.
// The persisted Core movement kind and document cardinality are unchanged.
// Stocktake is one document regardless of the signs of its ledger entries.
function movementAuditContainerDelta(line) {
  if(line.expectedContainerCount!=null&&line.actualContainerCount!=null)
    return Number(line.actualContainerCount)-Number(line.expectedContainerCount);
  if(line.containerDelta!=null)return Number(line.containerDelta);
  return null;
}
function movementAuditGroups(lines) {
  const groups=[
    {name:'Излишки',rows:[],children:[]},
    {name:'Недостача',rows:[],children:[]},
    {name:'Уточнение количества штук',rows:[],children:[]},
  ];
  for(const line of lines){
    const quantity=Number(line.quantity);
    const delta=line.direction==='OUT'?-quantity:quantity;
    const containers=movementAuditContainerDelta(line);
    if(Number.isFinite(delta)&&delta>0.000001)groups[0].rows.push(line);
    else if(Number.isFinite(delta)&&delta< -0.000001)groups[1].rows.push(line);
    else if(containers>0)groups[0].rows.push(line);
    else if(containers<0)groups[1].rows.push(line);
    else if(line.actualContainerCount!=null&&line.expectedContainerCount==null&&containers==null)groups[2].rows.push(line);
  }
  return groups.filter(group=>group.rows.length);
}
// Convert the historical ledger quantity, never the number of containers
// weighed. This leaves Core's recorded measurements intact.
function movementAuditStockBalance(line,key){
  const item=getInventoryItem(line.itemId);
  if(!item||line[key]==null||movementUnitLabel(item.unit)!==movementUnitLabel(line.unit||item.unit))return null;
  const balance=stockTableBalanceValues({...item,balance:Number(line[key]),containerCount:null});
  return ['г','мл'].includes(balance.unit)&&balance.count!=null?balance:null;
}
function movementAuditValues(line,key) {
  const balance=movementAuditStockBalance(line,key);
  if(balance)return [numberText(balance.quantity)+' '+balance.unit,numberText(balance.count)+' шт.'];
  const values=[];
  if(line[key]!=null)values.push(numberText(line[key])+' '+(line.unit||getInventoryItem(line.itemId)?.unit||''));
  const containers=line[key==='expectedQuantity'?'expectedContainerCount':'actualContainerCount'];
  if(containers!=null)values.push(numberText(containers)+' шт.');
  else if(key==='expectedQuantity'&&line.expectedQuantity!=null){
    const item=getInventoryItem(line.itemId);
    // Historical mass, never today's balance or physical container count.
    // The existing Stock conversion uses current configured nominal capacity.
    // Its result is an estimate, not a historically observed count.
    if(item&&movementUnitLabel(item.unit)===movementUnitLabel(line.unit||item.unit)){
      const converted=stockTableBalanceValues({...item,unit:movementUnitLabel(item.unit),
        balance:Number(line.expectedQuantity),containerCount:null});
      if(converted.count!=null&&converted.countUnit==='шт.')
        values.push((converted.estimated?'≈ ':'')+numberText(converted.count)+' шт.');
    }
  }
  return values;
}
function movementAuditValue(line,key) {return movementAuditValueLines(movementAuditValues(line,key));}
function movementAuditDifferenceValues(line) {
  const quantity=Number(line.quantity),containers=movementAuditContainerDelta(line),values=[];
  const before=movementAuditStockBalance(line,'expectedQuantity'),after=movementAuditStockBalance(line,'actualQuantity');
  if(before&&after&&before.unit===after.unit){
    const difference=Math.round((after.quantity-before.quantity)*1000)/1000;
    const countDifference=after.count-before.count;
    const signed=n=>(n>0?'+':'−')+numberText(Math.abs(n));
    if(difference)values.push(signed(difference)+' '+after.unit);
    if(countDifference)values.push(signed(countDifference)+' шт.');
    // A tare-only observation remains visible as such, never as product loss.
    if(!difference&&!countDifference&&containers)values.push(signed(containers)+' шт. тары');
    return values;
  }
  if(quantity!==0)values.push(movementSign(line)+numberText(quantity)+' '+(line.unit||getInventoryItem(line.itemId)?.unit||''));
  if(containers)values.push((containers>0?'+':'−')+numberText(Math.abs(containers))+' шт.');
  return values;
}
function movementAuditDifference(line) {return movementAuditValueLines(movementAuditDifferenceValues(line));}
function movementAuditValueLines(values) {
  return values.map(value=>'<span class="inventory-audit-value-line">'+escapeHtml(value)+'</span>').join('');
}
function movementDesktopOperation(movement={}) {
  if(movement.kind==='ADJUSTMENT')return 'Корректировка';
  if(['RECEIPT','RETURN'].includes(movement.kind))return 'Приход';
  if(['CONSUMPTION','SALE','WRITE_OFF','SUPPLIER_RETURN'].includes(movement.kind))return 'Списание';
  if(movement.kind==='TRANSFER')return 'Перемещение';
  if(movement.kind==='CORRECTION'){
    const directions=new Set((movement.lines||[]).filter(line=>Number(line.quantity)>0).map(line=>line.direction));
    if(directions.size===1&&directions.has('IN'))return 'Приход';
    if(directions.size===1&&directions.has('OUT'))return 'Списание';
    return 'Корректировка';
  }
  return movementTitle({...movement,personUei:''});
}
function movementDesktopStatus(movement) {
  if(movement.kind==='SALE')return 'Продажа';
  if(movement.kind==='WRITE_OFF')return '';
  if(movement.kind==='ADJUSTMENT')return 'Инвентаризация';
  if(movement.kind==='RETURN')return 'Возврат';
  if(movement.kind==='SUPPLIER_RETURN')return 'Возврат поставщику';
  if(movement.kind==='CONSUMPTION'&&(['record','record-consumption'].includes(movement.sourceType)||movement.recordId||String(movement.note||'').trim()==='Расход по записи'))return 'Запись';
  if(movement.kind==='CONSUMPTION')return '';
  if(movement.kind==='RECEIPT'&&movement.sourceType==='inventory-purchase-order')return 'Заказ';
  return '';
}
function movementTransferRoute(movement) {
  if(movement.kind!=='TRANSFER')return '';
  const names=direction=>[...new Set((movement.lines||[]).filter(line=>line.direction===direction)
    .map(line=>movementLocationLabel(line.storageLocationId||'primary')).filter(Boolean))].join(', ');
  const from=names('OUT'),to=names('IN');
  return from&&to?from+' → '+to:from||to;
}
function movementDesktopNote(movement) {
  let note=String(movement.note||'').trim();
  if((movement.kind==='CONSUMPTION'&&/^Расход по записи$/i.test(note))||
    (movement.kind==='ADJUSTMENT'&&/^Инвентаризация фактических остатков$/i.test(note))||
    (movement.kind==='TRANSFER'&&(/^(Перемещение(?: из карточки товаров?)?|Из карточки товаров?)$/i.test(note)||/^Восстановление исходного склада «[^»]+» из карточек товаров$/i.test(note))))note='';
  const route=movementTransferRoute(movement);
  if(movement.kind==='TRANSFER'){
    // Legacy notes can repeat the title and the derived warehouse route.
    note=note.replace(/^Перемещение\s*(?:[:·–—-]\s*)+/i,'');
    if(route&&note.startsWith(route+' · '))note=note.slice(route.length+3);
  }
  return [route,note===route?'':note].filter(Boolean).join(' · ');
}
const movementDesktopSortOptions=[
  {value:'position',label:'По порядку'},
  {value:'name-asc',label:'Наименование: А–Я'},
  {value:'name-desc',label:'Наименование: Я–А'},
  {value:'balance-asc',label:'Остаток: по возрастанию'},
  {value:'balance-desc',label:'Остаток: по убыванию'},
];
function movementDesktopItemSort(a,b,mode) {
  if(mode==='name-asc'||mode==='name-desc')return String(a.name||'').localeCompare(String(b.name||''),'ru',{numeric:true})*(mode==='name-asc'?1:-1);
  if(mode==='balance-asc'||mode==='balance-desc')return (Number(a.balance||0)-Number(b.balance||0))*(mode==='balance-asc'?1:-1);
  return inventoryPositionComparator(a,b);
}
function movementDesktopQAction(layer,action,form) {
  if(!action)return;
  if(form){form.id='inventory-movement-form-'+(globalThis.crypto?.randomUUID?.()||String(Date.now()));action.setAttribute('form',form.id);}
  if(moveDesktopQTool(action))action.classList.add('inventory-movement-primary');
}

// Resolve human-readable identity from the existing record and catalog owners.
function movementDisplayContext(movement,people,procedures,record=null,orders=[]){
  const orderSource=['inventory-purchase-order','inventory-supplier-return'].includes(movement.sourceType);
  const order=orders.find(o=>(orderSource&&movement.sourceId&&String(o.orderId)===String(movement.sourceId))||
    (movement.movementId&&o.receiptMovementId===movement.movementId));
  if(order||orderSource){
    const id=order?.orderId||movement.sourceId||'';
    return {code:id?'№ '+orderNumber(id):'',name:String(order?.supplier||movement.supplier||''),procedure:'',supplier:true};
  }
  // Manual receipts have no order. Only display an explicitly returned supplier,
  // never infer historical counterparties from today's item supplier or a similar lot.
  if(movement.kind==='RECEIPT'&&movement.supplier)
    return {code:'',name:String(movement.supplier),procedure:'',supplier:true};
  const key=String(movement.personKey||record?.person?.key||record?.person?.id||'');
  const code=String(movement.personUei||record?.person?.uei||'');
  const person=people.find(p=>key&&String(p.key)===key)||people.find(p=>code&&String(p.uei)===code);
  const nameOf=p=>[p?.name,p?.surname].filter(Boolean).join(' ').trim();
  const procedureKey=String(movement.procedureKey||'');
  const procedure=procedureKey?(record?.procedures||[]).find(p=>String(p.id)===procedureKey):null;
  const catalog=procedureKey?procedures.find(p=>String(p.id)===procedureKey):null;
  return {code:code||String(person?.uei||''),name:nameOf(record?.person)||nameOf(person),personKey:getIdentityMemberKeys(key||String(person?.key||''))[0]||key||String(person?.key||''),
    procedure:String(procedure?.name||catalog?.name||'')};
}
function movementDisplayRecordId(movement){
  return String(movement.recordId||(['record-consumption','record-sale','record'].includes(movement.sourceType)?movement.sourceId:'')||'');
}
function movementTwoLine(top,bottom){
  return [top,bottom].map((value,index)=>'<span class="inventory-movement-cell-line'+(index?' inventory-movement-cell-secondary':'')+'" title="'+escapeHtml(value||'')+'">'+escapeHtml(value||'')+'</span>').join('');
}

function movementMoment(value) {
  const parts = shortDateTimeParts(value || '');
  return [parts.date, parts.time].filter(Boolean).join(' · ');
}

function movementSign(line = {}) {
  return line.direction === 'OUT' ? '−' : '+';
}

function notifyContext() {
  window.dispatchEvent(new CustomEvent('va-tools:v2-context-changed'));
}

function context(title, { a = null, v = null, c = null } = {}) {
  return workspaceHeaderContext({ title, a, v, c });
}

function itemUsageMode(item = {}) {
  if (item.canConsume !== false && item.canSell === true) return 'both';
  if (item.canConsume !== false) return 'consume';
  if (item.canSell === true) return 'sale';
  return 'track';
}


// The stock view still needs a lossless count of pieces per purchased pack.
function inventoryPackPieceCount(item = {}) {
  if (item.receiptUnit !== 'уп.') return '';
  const total = Number(item.packageQuantity);
  if (!(total > 0)) return '';
  let perPiece = item.unit === 'шт.' ? 1
    : Number(item.conversionRules?.find(row => row.unit === 'шт.')?.stockPerUnit);
  if (!(perPiece > 0)) return '';
  const pieces = total / perPiece;
  return Number.isSafeInteger(pieces) && pieces >= 2 ? String(pieces) : '';
}

function inventoryToday() {
  const now = new Date();
  return [String(now.getFullYear()), String(now.getMonth() + 1).padStart(2, '0'),
    String(now.getDate()).padStart(2, '0')].join('-');
}
function inventoryOccurredAt(value) {
  const raw = String(value || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return null;
  const date = new Date(raw + 'T12:00:00');
  return !Number.isNaN(date.getTime()) && inventoryTodayForDate(date) === raw ? date.toISOString() : null;
}
function inventoryTodayForDate(date) {
  return [String(date.getFullYear()), String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0')].join('-');
}


export function openItemEditor(root, itemId = '', defaults = {}, onSaved = () => {}, stockScope = INVENTORY_TOTAL_SCOPE) {
  return openStockItemQEditor(itemId, defaults, onSaved, stockScope);
}

function openInventoryItemFilters(root, availableFilters, values, onApplied) {
  if (!availableFilters.length) {
    openNotice({ title: 'Фильтр', message: 'Для этих позиций пока нет доступных фильтров.' });
    return;
  }
  let applied = { ...values };
  let draft = { ...applied };
  const hasFilters = state => Object.values(state).some(Boolean);
  const changed = () => availableFilters.some(({ key }) => draft[key] !== applied[key]);
  const fieldsMarkup = state => `<div class="form-grid" data-inventory-filter-fields>
    ${availableFilters.map(({ key, label, options }) => select({
      label, name: `inventoryFilter-${key}`, value: state[key], options,
    })).join('')}
  </div>`;
  const filterLayer = mountModal(root, modal(`
    <div data-inventory-filter-form>${fieldsMarkup(draft)}</div>
    <div class="modal-actions" data-inventory-filter-actions hidden>
      ${button('Применить', { data: 'data-inventory-filter-action' })}
    </div>`, { title: 'Фильтр', variant: 'x', surface: 'app', className: 'people-action-popup people-filter-popup' }));
  if (!filterLayer) return;
  const action = filterLayer.querySelector('[data-inventory-filter-action]');
  const actions = filterLayer.querySelector('[data-inventory-filter-actions]');
  const syncAction = () => {
    const isChanged = changed();
    const reset = !isChanged && hasFilters(applied);
    actions.hidden = !isChanged && !reset;
    action.textContent = isChanged ? 'Применить' : 'Сбросить';
    action.classList.toggle('ui-button--secondary', reset);
  };
  filterLayer.addEventListener('change', event => {
    const option = availableFilters.find(({ key }) => event.target?.name === `inventoryFilter-${key}`);
    if (!option) return;
    draft[option.key] = String(event.target.value || '');
    syncAction();
  });
  action.addEventListener('click', () => {
    if (changed()) {
      applied = { ...draft };
      Object.assign(values, applied);
      onApplied();
      filterLayer.v2Close?.();
      return;
    }
    if (!hasFilters(applied)) return;
    availableFilters.forEach(({ key }) => { values[key] = ''; });
    applied = { ...values };
    draft = { ...applied };
    filterLayer.querySelector('[data-inventory-filter-form]').innerHTML = fieldsMarkup(draft);
    onApplied();
    syncAction();
  });
  syncAction();
}

function bindMovementSubmit({form,saveButton,errorHost,root,movement,record,movementRequestId,getKind,close,onSaved,setBusy=()=>{}}) {
  const correcting=Boolean(movement);
  form.addEventListener('submit', async event => {
      event.preventDefault();
      if (saveButton.disabled) return;
      const actualKind=getKind();
      errorHost.textContent = '';
      if(!actualKind){errorHost.textContent='Выберите операцию.';return;}
      const lines = [];
      for (const element of form.querySelectorAll('[data-inventory-movement-row]')) {
        const itemId = element.dataset.itemId;
        const item = getInventoryItem(itemId);
        if (!item) { errorHost.textContent = 'Один из материалов больше не доступен.'; return; }
        if(actualKind==='CONSUMPTION'&&!correcting&&item.canConsume===false){errorHost.textContent='Позиция не предназначена для расхода: '+item.name;return;}
        if(actualKind==='WRITE_OFF'&&!correcting){
          try{
            const line=writeOffDocumentLine(item,{
              receipt:element.querySelector('[data-writeoff-receipt]')?.value,
              expense:element.querySelector('[data-writeoff-expense]')?.value,
            },{piecesPerPackage:Number(inventoryPackPieceCount(item))||0});
            lines.push({itemId,...line});
          }catch(error){errorHost.textContent=item.name+': '+error.message;return;}
          continue;
        }
        const quantityRaw = element.querySelector('[name^="quantity-"]')?.value.trim() || '';
        const quantity = Number(quantityRaw.replace(',', '.'));
        const tubeRaw = element.querySelector('[name^="containers-"]')?.value.trim() || '';
        const tubeCount = tubeRaw ? Number(tubeRaw.replace(',', '.')) : null;
        if (!quantityRaw || !Number.isFinite(quantity) || quantity < 0
            || (quantity === 0 && (!tubeCount || tubeCount <= 0))) {
          errorHost.textContent = `Проверьте количество: ${item.name}`;
          return;
        }
        if (tubeCount != null && (!Number.isSafeInteger(tubeCount) || tubeCount < 0)) {
          errorHost.textContent = `Проверьте количество тюбиков: ${item.name}`;
          return;
        }
        const direction = element.dataset.rowDirection;
        const outgoing = direction ? direction === 'OUT'
          : ['CONSUMPTION', 'SALE', 'WRITE_OFF'].includes(actualKind);
        const consume = actualKind === 'CONSUMPTION' && !correcting;
        const receipt = actualKind === 'RECEIPT' && !correcting;
        const inputUnit = consume || receipt ? movementDocumentUnit(item,actualKind) : element.dataset.quantityUnit || item.unit;
        if(!inputUnit){
          errorHost.textContent=(receipt?'Укажите единицу приёмки в карточке: ':'Укажите единицу расхода в карточке: ')+item.name;
          return;
        }
        const wholeContainer = consume && ['шт.', 'уп.'].includes(inputUnit) && ['г', 'мл'].includes(movementUnitLabel(item.unit));
        if ((receipt || consume && (inputUnit === 'уп.' || wholeContainer))
            && ['шт.', 'уп.'].includes(inputUnit) && !Number.isSafeInteger(quantity)) {
          errorHost.textContent = 'Укажите целое количество упаковок или штук: ' + item.name;
          return;
        }
        // Auto-count physical tubes/ampoules for a full receipt when known.
        // Bulk powder/sugar has no tube count, and must not invent one.
        const knownPieces = receipt && inputUnit === 'уп.'
          ? Number(inventoryPackPieceCount(item)) : receipt && inputUnit === 'шт.' ? 1 : 0;
        const receivedContainers = receipt && isWeighedInventoryItem(item) && knownPieces > 0
          ? quantity * knownPieces : null;
        let quantityLine={quantity,...((consume || receipt) && inputUnit !== item.unit ? { quantityUnit: inputUnit } : {})};
        if(receipt&&canonicalInventoryUnit(item.receiptUnit)!==inputUnit){
          try{quantityLine=receiptDocumentQuantity(item,quantity);}
          catch(error){errorHost.textContent=item.name+': '+error.message+'.';return;}
        }
        lines.push({
          itemId,...quantityLine,
          ...(tubeCount != null ? { containerDelta: outgoing ? -tubeCount : tubeCount }
            : receivedContainers != null ? { containerDelta: receivedContainers }
            : wholeContainer ? { containerDelta: -quantity } : {}),
          ...(direction ? { direction } : {}),
        });
      }
      if (!lines.length) { errorHost.textContent = 'Выберите материалы.'; return; }
      const values = new FormData(form);
      const note = String(values.get('note') || '').trim();
      const selectedPlace = String(values.get('storageLocationId') || '').trim();
      if (!correcting && !inventoryLocations().some(place => place.locationId === selectedPlace)) {
        errorHost.textContent = 'Выберите склад, на котором выполняется операция.';
        return;
      }
      const occurredAt = !correcting ? inventoryOccurredAt(values.get('occurredDate')) : null;
      if (!correcting && !occurredAt) {
        errorHost.textContent = 'Укажите корректную дату операции.';
        return;
      }
      if (!correcting && !movementRequestId) {
        errorHost.textContent = 'Не удалось подготовить идентификатор движения.';
        return;
      }
      saveButton.disabled = true;
      setBusy(true);
      try {
        if (!correcting) lines.forEach(line => { line.storageLocationId = selectedPlace; });
        if (correcting) {
          await correctInventoryMovement(movement.movementId, { lines, note, expectedCorrectionRevision:movement.revision });
        } else {
          await createInventoryMovement({
            movementId: movementRequestId,
            kind: actualKind,
            occurredAt,
            sourceType: record?.recordId ? 'record' : 'manual',
            ...(record?.recordId ? { recordId: String(record.recordId) } : {}),
            ...(record?.personKey ? { personKey: String(record.personKey) } : {}),
            ...(record?.personUei ? { personUei: String(record.personUei) } : {}),
            ...(record?.procedureKey ? { procedureKey: String(record.procedureKey) } : {}),
            ...(record?.workplaceKey ? { workplaceKey: String(record.workplaceKey) } : {}),
            ...(actualKind === 'RECEIPT' ? { supplier: String(values.get('supplier') || '').trim() } : {}),
            note, lines,
          });
        }
        close();
        if (typeof onSaved === 'function') onSaved();
        else renderMovements(root);
      } catch (error) {
        errorHost.textContent = error instanceof Error ? error.message : 'Не удалось сохранить движение.';
        saveButton.disabled = false;
        setBusy(false);
      }
  });
}

// One desktop movement document. The X picker only changes its local draft.
const movementUnitLabel=value=>{
  const raw=String(value||'').trim();
  if(/^(г|гр\.?|грамм(?:ы|ов)?|gr)$/i.test(raw))return 'г';
  if(/^(мл\.?|ml)$/i.test(raw))return 'мл';
  if(/^(шт\.?|pcs)$/i.test(raw))return 'шт.';
  if(/^уп\.?$/i.test(raw))return 'уп.';
  return raw;
};
function movementItemName(item){
  return '<span class="inventory-movement-name" title="'+escapeHtml(item.name||'')+'">'+escapeHtml(item.name||'')+'</span>';
}
function openMovementItemPicker(layer,{kind,existing,warehouse,onApply}){
  const items=getInventoryItems().filter(item=>!existing.has(item.itemId)&&
    (kind!=='CONSUMPTION'||item.canConsume!==false));
  const selected=new Set();
  const availableFilters=inventoryAuditFilters(items);
  let filters=Object.fromEntries(availableFilters.map(({key})=>[key,''])),sort='name-asc',visible=[];
  const balance=item=>warehouse?itemLocationBalance(item,warehouse):Number(item.balance||0);
  const markup='<div class="form-grid" data-movement-picker>'+
    '<div class="people-desktop-tools inventory-movement-picker-tools">'+
    field({name:'movementPickerSearch',type:'search',placeholder:'Поиск',autocomplete:'off',data:'aria-label="Поиск товаров"'})+
    compactButton({kind:'filter',data:'data-movement-picker-filter aria-pressed="false"',aria:'Фильтр'})+
    compactButton({kind:'sort',data:'data-movement-picker-sort aria-pressed="false"',aria:'Сортировка'})+'</div>'+
    '<div class="inventory-movement-count" data-movement-picker-count></div>'+
    '<div data-movement-picker-table></div>'+
    actionBlock(button('Применить',{data:'data-movement-picker-apply',disabled:true})+
      button('Отмена',{variant:'secondary',data:'data-movement-picker-cancel'}))+'</div>';
  const popup=mountModal(layer,modal(markup,{title:'Выбор позиций',variant:'x',xRole:'editor',surface:'app',className:'desktop-table-popup inventory-movement-picker-x'}));
  if(!popup){openNotice({title:'Позиции',message:'Не удалось открыть список позиций. Закройте открытое окно выбора и повторите.'});return;}
  const host=popup.querySelector('[data-movement-picker-table]'),search=popup.querySelector('[name="movementPickerSearch"]');
  const apply=popup.querySelector('[data-movement-picker-apply]'),count=popup.querySelector('[data-movement-picker-count]');
  const sync=()=>{
    count.textContent=items.length+' / '+selected.size;apply.disabled=!selected.size;
    const all=host.querySelector('[data-movement-picker-all]');
    if(all){const n=visible.filter(item=>selected.has(item.itemId)).length;all.checked=visible.length>0&&n===visible.length;all.indeterminate=n>0&&n<visible.length;all.disabled=!visible.length;}
  };
  const render=()=>{
    const needle=normalizedSearch(search.value);
    visible=items.filter(item=>availableFilters.every(({key})=>!filters[key]||String(item[key]??'').trim()===filters[key]))
      .filter(item=>!needle||itemSearchText(item).includes(needle))
      .sort((a,b)=>sort==='balance-asc'?balance(a)-balance(b):sort==='balance-desc'?balance(b)-balance(a):movementDesktopItemSort(a,b,sort));
    const scroll=host.querySelector('.ui-data-table')?.scrollTop||0;
    host.innerHTML=inventoryTable(visible,[
      {key:'select',label:'',narrow:true,header:()=>compactCheck({data:'data-movement-picker-all',aria:'Выбрать все показанные позиции'}),render:item=>compactCheck({checked:selected.has(item.itemId),data:'data-movement-picker-item="'+escapeHtml(item.itemId)+'"',aria:'Выбрать '+item.name})},
      {key:'name',label:'Наименование',render:movementItemName},
      {key:'balance',label:'Остаток',narrow:true,render:item=>escapeHtml(numberText(balance(item))+' '+movementUnitLabel(item.unit))}
    ],'Выбор позиций');
    const table=host.querySelector('.ui-data-table');if(table)table.scrollTop=scroll;
    sync();
  };
  host.addEventListener('change',event=>{
    if(event.target.matches('[data-movement-picker-all]')){
      visible.forEach(item=>event.target.checked?selected.add(item.itemId):selected.delete(item.itemId));
      render();return;
    }
    const check=event.target.closest('[data-movement-picker-item]');if(!check)return;
    if(check.checked)selected.add(check.dataset.movementPickerItem);else selected.delete(check.dataset.movementPickerItem);
    sync();
  });
  search.addEventListener('input',render);
  popup.querySelector('[data-movement-picker-filter]').addEventListener('click',event=>inventoryDesktopFilter(event.currentTarget,filters,state=>'<div class="form-grid">'+availableFilters.map(({key,label,options})=>select({name:key,label,value:state[key],options})).join('')+'</div>',next=>{filters=next;render();}));
  popup.querySelector('[data-movement-picker-sort]').addEventListener('click',event=>{const anchor=event.currentTarget;inventoryDesktopSort(anchor,movementDesktopSortOptions,sort,value=>{sort=value;anchor.setAttribute('aria-pressed',String(sort!=='name-asc'));render();});});
  popup.querySelector('[data-movement-picker-cancel]').addEventListener('click',()=>popup.v2Close?.());
  apply.addEventListener('click',()=>{if(!selected.size||!layer.isConnected)return;onApply([...selected]);popup.v2Close?.();});
  render();
}
function openMovementDocument(root,{movement,kind,record,onSaved,movementRequestId}){
  const desktop=inventoryDesktop(root),correcting=Boolean(movement);
  const actualKind=kind,sharedCatalog=!correcting&&!record&&['RECEIPT','CONSUMPTION','WRITE_OFF'].includes(actualKind);
  const inlineCatalog=!desktop||sharedCatalog;
  let busy=false;
  // A single operation owns one local draft. Selected rows survive filtering.
  const initialRows=new Map();
  for(const line of movement?.lines||[])initialRows.set(line.itemId,{quantity:String(line.quantity??''),unit:getInventoryItem(line.itemId)?.unit||line.unit||'',containers:line.containerDelta==null?'':String(Math.abs(Number(line.containerDelta))),direction:line.direction||''});
  const activeRows=()=>initialRows;
  const places=inventoryLocations();
  const recordedPlace=places.find(place=>String(place.locationId)===String(record?.workplaceKey||'')||
    (!place.isPrimary&&normalizedSearch(storageName(place))===normalizedSearch(record?.workplaceKey)));
  const scopedPlace=places.find(place=>place.locationId===STOCK_VIEW.storageScope);
  const initialPlace=recordedPlace?.locationId||(record?'':scopedPlace?.locationId||'');
  const recordLabel=[record?.personUei,record?.personName].filter(Boolean).join(' · ');
  const markup='<form class="form-grid inventory-movement-document-form" data-inventory-movement-form>'+
    (recordLabel?'<p>'+escapeHtml(recordLabel)+'</p>':'')+
    (!correcting?select({label:'Склад',name:'storageLocationId',value:initialPlace,options:[{value:'',label:'Не выбрано'},...places.map(place=>({value:place.locationId,label:storageName(place)}))]}):'')+
    '<div data-movement-supplier-host hidden></div>'+
    (!correcting?datePicker({label:'Дата операции',name:'occurredDate',value:inventoryToday(),allowClear:false,showYear:true,modalVariant:'bottom',modalSurface:'app',modalClassName:'modal--form-sheet'}):'')+
    field({label:'Примечание',name:'note',value:movement?.note||'',data:'data-q-catalog-note'})+
    '<div class="ui-table-totals stock-selection-totals inventory-movement-positions-tools" data-movement-document-summary><output class="stock-table-selection-count" data-movement-document-count></output>'+
    (!inlineCatalog?compactButton({kind:'add',data:'data-movement-document-add title="Добавить позиции"',aria:'Добавить позиции'}):'')+'</div>'+
    '<div data-movement-document-table></div>'+
    '<p class="form-error" data-inventory-movement-error role="alert"></p>'+
    actionBlock(button(correcting?'Исправить':'Сохранить',{type:'submit',data:'data-inventory-movement-save',disabled:!actualKind||!initialRows.size}))+'</form>';
  const layer=mountModal(root,modal(markup,{title:kind?movementTitle({kind}):'Движение',variant:'q',surface:'app',className:(desktop?'inventory-movement-desktop-q ':'')+'inventory-movement-document-q'+(sharedCatalog?' inventory-inline-movement-catalog-q':'')+(actualKind==='WRITE_OFF'&&!correcting?' inventory-writeoff-q':'')}));
  if(!layer)return;
  const form=layer.querySelector('[data-inventory-movement-form]'),host=form.querySelector('[data-movement-document-table]');
  bindDesktopQStickyCatalog(form,form.querySelector('[data-movement-document-summary]'));
  const add=form.querySelector('[data-movement-document-add]'),save=form.querySelector('[data-inventory-movement-save]'),errorHost=form.querySelector('[data-inventory-movement-error]');
  const count=form.querySelector('[data-movement-document-count]'),supplierHost=form.querySelector('[data-movement-supplier-host]');
  if(desktop)movementDesktopQAction(layer,save,form);
  else{form.id='inventory-movement-form-'+(movementRequestId||String(Date.now()));save.setAttribute('form',form.id);moveDesktopQTool(save,{compactHeader:true});}
  initDatePickers(layer);
  let supplierNames=[],supplierValue='',supplierLoading=false,supplierError='';
  const warehouse=()=>String(form.elements.namedItem('storageLocationId')?.value||'');
  const renderSupplier=()=>{
    supplierHost.hidden=actualKind!=='RECEIPT'||correcting;
    if(supplierHost.hidden)return;
    supplierHost.innerHTML='<div class="inventory-movement-counterparty-heading"><span>Контрагент</span>'+
      (canUseCapability('inventory.counterparties.access')?compactButton({kind:'add',data:'data-movement-create-supplier',aria:'Создать контрагента',disabled:supplierLoading||busy}):'')+'</div>'+
      select({name:'supplier',aria:'Контрагент',value:supplierValue,
      options:[{value:'',label:supplierLoading?'Загрузка…':'Не выбрано'},...supplierNames.map(name=>({value:name,label:name}))],searchable:true})+
      (supplierError?'<p class="form-error">'+escapeHtml(supplierError)+'</p>':'');
  };
  const loadSuppliers=async preferred=>{
    if(supplierLoading)return;
    supplierLoading=true;supplierError='';renderSupplier();
    try{
      const {loadInventoryOrderSupplierNames}=await import('./counterparties.js');
      const names=await loadInventoryOrderSupplierNames();
      if(!layer.isConnected)return;
      supplierNames=names;
      if(preferred&&names.includes(preferred))supplierValue=preferred;
      else if(!names.includes(supplierValue))supplierValue='';
    }catch(error){supplierError=error?.message||'Не удалось загрузить поставщиков.';}
    finally{supplierLoading=false;if(layer.isConnected)renderSupplier();}
  };
  let mobileItems=[],mobileMembership=new Map(),mobileVisible=[],mobileSort='position-asc';
  const mobileExpanded=new Map(),mobileCriteria=inventoryCriterionGroups();
  const mobileFilters=inventoryAuditFilters(getInventoryItems()),mobileValues=Object.fromEntries(mobileFilters.map(({key})=>[key,'']));
  const mobileGrouping=readStockDesktopGrouping();
  let mobileSearch=null;
  const sync=()=>{
    if(add)add.disabled=busy;
    save.disabled=busy||!actualKind||!activeRows().size;
    count.textContent=inlineCatalog?mobileItems.length+' / '+activeRows().size:String(activeRows().size);
    if(inlineCatalog){
      for(const row of host.querySelectorAll('[data-movement-catalog-item]')){
        const chosen=activeRows().has(row.dataset.movementCatalogItem);
        row.toggleAttribute('data-inventory-movement-row',chosen);
        const check=row.querySelector('[data-movement-mobile-check]');if(check){check.checked=chosen;check.disabled=busy;}
      }
      for(const check of host.querySelectorAll('[data-movement-mobile-group]')){
        const ids=mobileMembership.get(check.dataset.movementMobileGroup)||[];
        const n=ids.filter(id=>activeRows().has(id)).length;check.checked=ids.length>0&&n===ids.length;check.indeterminate=n>0&&n<ids.length;check.disabled=busy;
      }
    }
  };
  const writeOffEditor=actualKind==='WRITE_OFF'&&!correcting;
  const usageRecords=writeOffEditor?getRecords():[];
  const usageLabel=(count)=>count?numberText(count,0)+' проц. без количества':'';
  const showContainers=(item,draft)=>!writeOffEditor&&isWeighedInventoryItem(item)&&(item.receiptUnit==='шт.'||Boolean(inventoryPackPieceCount(item)))&&
    draft.containers!=='';
  const quantityField=(item,draft)=>field({name:'quantity-'+item.itemId,label:'',value:draft.quantity,type:'number',min:'0',step:'0.001',inputmode:'decimal',placeholder:!inlineCatalog?'—':movementUnitLabel(draft.unit),data:'data-movement-quantity'});
  const unitField=(_item,draft)=>'<span data-movement-input-unit>'+escapeHtml(movementUnitLabel(draft.unit)||'Не задана')+'</span>';
  const writeOffField=(item,draft,kind)=>{
    const configured=writeOffDocumentUnits(item),unit=configured[kind];
    if(!unit)return '<span>—</span>';
    return field({name:'writeoff-'+kind+'-'+item.itemId,label:'',value:draft[kind]||'',type:'number',min:'0',
      step:kind==='receipt'||['шт.','уп.'].includes(unit)?'1':'0.001',
      inputmode:kind==='receipt'?'numeric':'decimal',placeholder:movementUnitLabel(unit),
      data:'data-writeoff-'+kind+' aria-label="'+escapeHtml((kind==='receipt'?'Приёмка':'Расход')+': '+item.name+', '+unit)+'"'});
  };
  const containerField=(item,draft)=>field({name:'containers-'+item.itemId,label:'',value:draft.containers,type:'number',min:'0',step:'1',inputmode:'numeric',placeholder:!inlineCatalog?'—':'шт',data:'data-movement-containers'});
  const newDraft=(item,selected=false)=>{
    const unit=movementDocumentUnit(item,actualKind,correcting);
    return {quantity:String(selected&&actualKind==='CONSUMPTION'&&unit===item.consumeUnit?item.consumeQuantity??'':''),unit,containers:'',direction:''};
  };
  const selectMobile=(id,checked,prefill=true)=>{
    const item=getInventoryItem(id);if(!item)return;
    if(checked){if(!activeRows().has(id))activeRows().set(id,newDraft(item,prefill));}
    else activeRows().delete(id);
  };
  const renderMobile=()=>{
    const usage=writeOffEditor?unmeasuredUsageCounts(usageRecords,getInventoryMovements(),{untilDay:form.elements.namedItem('occurredDate')?.value}):new Map();
    const itemHint=(item,scope)=>[stocktakeBalanceLabel(item,stockTableBalanceValues(item,scope)),usageLabel(usage.get(String(item.itemId)))].filter(Boolean).join(' · ');
    mobileItems=getInventoryItems().filter(item=>(actualKind!=='CONSUMPTION'||item.canConsume!==false)||activeRows().has(String(item.itemId)));
    const needle=normalizedSearch(mobileSearch?.value);
    mobileVisible=sortItems(mobileItems.filter(item=>(!needle||itemSearchText(item).includes(needle))&&mobileFilters.every(({key})=>!mobileValues[key]||String(item[key]??'').trim()===mobileValues[key])),mobileSort,true);
    const visibleIds=new Set(mobileVisible.map(item=>String(item.itemId)));
    const rendered=sortItems(mobileItems.filter(item=>visibleIds.has(String(item.itemId))||activeRows().has(String(item.itemId))),mobileSort,true);
    const levels=stockOperationLevels(mobileCriteria,'',stockDisplayLevels(stockNestedCriteria(mobileCriteria),mobileGrouping));
    if(desktop){
      const ids=new Set(activeRows().keys());
      const cell=(item,render)=>render(item,activeRows().get(String(item.itemId))||newDraft(item));
      const quantityColumn={key:'quantity',label:'Кол-во',narrow:true,render:item=>cell(item,quantityField)};
      const unitColumn={key:'unit',label:'Ед.',narrow:true,render:item=>cell(item,unitField)};
      host.innerHTML=inventoryTable(rendered,[
        {key:'select',label:'',narrow:true,render:item=>compactCheck({checked:ids.has(String(item.itemId)),aria:'Выбрать '+item.name,data:'data-movement-mobile-check="'+escapeHtml(item.itemId)+'"'})},
        {key:'name',label:'Наименование',render:item=>movementItemName(item)+'<small class="ui-list__secondary">'+escapeHtml(itemHint(item,warehouse()||INVENTORY_TOTAL_SCOPE))+'</small>'},
        ...(writeOffEditor?[
          {key:'unit',label:'Приёмка',narrow:true,render:item=>cell(item,(product,draft)=>writeOffField(product,draft,'receipt'))},
          {key:'quantity',label:'Расход',narrow:true,render:item=>cell(item,(product,draft)=>writeOffField(product,draft,'expense'))},
        ]:[quantityColumn,unitColumn]),
      ],'Позиции движения');
      host.querySelectorAll('tbody tr').forEach((row,index)=>{
        const item=rendered[index],id=String(item.itemId),draft=activeRows().get(id)||newDraft(item);
        Object.assign(row.dataset,{movementCatalogItem:id,itemId:id,quantityUnit:draft.unit,rowDirection:draft.direction||''});
      });
      mobileMembership=applyInventoryTableHierarchy(host,rendered,levels,mobileExpanded,ids,{
        rowSelector:'[data-movement-mobile-check]',rowId:control=>control.dataset.movementMobileCheck,
        groupAttribute:'data-movement-mobile-group',openAll:true,fullWidthGroup:true,
      });
      sync();
      return;
    }
    host.innerHTML=mobileCatalogTable(rendered,'data-movement-mobile-list',item=>{
      const id=String(item.itemId),draft=activeRows().get(id)||newDraft(item);
      const scope=warehouse()||INVENTORY_TOTAL_SCOPE;
      const identity=list({className:'ui-list--dense',items:[{title:item.name,secondary:itemHint(item,scope)}]});
      const amount='<div class="inventory-order-mobile-quantity">'+quantityField(item,draft)+'</div>';
      const units='<div class="inventory-order-mobile-quantity">'+(showContainers(item,draft)?containerField(item,draft):unitField(item,draft))+'</div>';
      return mobileCatalogRow({attribute:'data-movement-mobile-item="'+escapeHtml(id)+'" data-movement-catalog-item="'+escapeHtml(id)+'" data-item-id="'+escapeHtml(id)+'" data-quantity-unit="'+escapeHtml(draft.unit)+'" data-row-direction="'+escapeHtml(draft.direction||'')+'"',
        check:compactCheck({checked:activeRows().has(id),aria:'Выбрать '+item.name,data:'data-movement-mobile-check="'+escapeHtml(id)+'"'}),identity,
        cells:writeOffEditor?['receipt','expense'].map(kind=>'<div class="inventory-order-mobile-quantity">'+writeOffField(item,draft,kind)+'</div>').join(''):amount+units});
    });
    const container=host.querySelector('[data-movement-mobile-list]');
    const nodes=new Map([...host.querySelectorAll('[data-movement-mobile-item]')].map(node=>[node.dataset.movementMobileItem,node]));
    mobileMembership=groupMobileCatalogRows(container,mobileVisible,levels,{nodes,selected:new Set(activeRows().keys()),expanded:mobileExpanded,criteria:mobileCriteria,visibleIds,groupAttribute:'data-movement-mobile-group'});
    sync();
  };
  const render=()=>{
    if(inlineCatalog)return renderMobile();
    const rows=[...activeRows()].map(([id,draft])=>({item:getInventoryItem(id),draft})).filter(row=>row.item);
    const hasContainers=rows.some(({item,draft})=>showContainers(item,draft));
    host.innerHTML=inventoryTable(rows,[
      {key:'name',label:'Наименование',render:row=>movementItemName(row.item)},
      {key:'quantity',label:'Кол-во',narrow:true,render:({item,draft})=>quantityField(item,draft)},
      {key:'unit',label:'Ед.',narrow:true,render:({item,draft})=>unitField(item,draft)},
      ...(hasContainers?[{key:'containers',label:'Тара, шт.',narrow:true,render:({item,draft})=>showContainers(item,draft)?containerField(item,draft):''}]:[]),
      {key:'remove',label:'',narrow:true,render:({item})=>compactButton({kind:'remove',data:'data-movement-remove="'+escapeHtml(item.itemId)+'"',aria:'Убрать '+item.name})}
    ],'Позиции движения');
    const trs=host.querySelectorAll('tbody tr');
    rows.forEach(({item,draft},i)=>{const tr=trs[i];tr.setAttribute('data-inventory-movement-row','');tr.dataset.itemId=item.itemId;tr.dataset.quantityUnit=draft.unit;tr.dataset.rowDirection=draft.direction||'';});
    sync();
  };
  add?.addEventListener('click',()=>{
    if(busy)return;
    openMovementItemPicker(layer,{kind:actualKind,existing:activeRows(),warehouse:warehouse(),onApply:ids=>{
      for(const id of ids){const item=getInventoryItem(id);if(!item||activeRows().has(id))continue;
        activeRows().set(id,newDraft(item,true));
      }
      render();
    }});
  });
  host.addEventListener('click',event=>{
    const remove=event.target.closest('[data-movement-remove]');
    if(!remove||busy)return;activeRows().delete(remove.dataset.movementRemove);render();
  });
  const capture=event=>{
    const target=event.target,tr=target.closest('[data-inventory-movement-row],[data-movement-catalog-item]');
    if(!tr||busy||!target.matches('[data-movement-quantity],[data-movement-containers],[data-writeoff-receipt],[data-writeoff-expense]'))return;
    if(inlineCatalog&&!activeRows().has(tr.dataset.itemId))selectMobile(tr.dataset.itemId,true,false);
    const draft=activeRows().get(tr.dataset.itemId);
    if(!draft)return;
    if(target.matches('[data-movement-quantity]'))draft.quantity=target.value;
    if(target.matches('[data-movement-containers]'))draft.containers=target.value;
    if(target.matches('[data-writeoff-receipt]'))draft.receipt=target.value;
    if(target.matches('[data-writeoff-expense]'))draft.expense=target.value;
    if(inlineCatalog)sync();
  };
  host.addEventListener('input',capture);host.addEventListener('change',capture);
  if(inlineCatalog){
    host.addEventListener('change',event=>{
      const check=event.target;
      if(busy||!check.matches('[data-movement-mobile-check],[data-movement-mobile-group]'))return;
      const ids=check.matches('[data-movement-mobile-group]')?mobileMembership.get(check.dataset.movementMobileGroup)||[]:[check.dataset.movementMobileCheck];
      ids.forEach(id=>selectMobile(id,check.checked));render();
    });
    const tools=mountStockDocumentQuery(layer,{desktop,searchData:'data-movement-document-search',filterData:'data-movement-document-filter',sortData:'data-movement-document-sort'});
    mobileSearch=tools.querySelector('[data-movement-document-search]');mobileSearch?.addEventListener('input',render);
    tools.querySelector('[data-movement-document-filter]')?.addEventListener('click',event=>{const anchor=event.currentTarget;openInventoryItemFilters(anchor,mobileFilters,mobileValues,()=>{anchor.setAttribute('aria-pressed',String(Object.values(mobileValues).some(Boolean)));render();});});
    tools.querySelector('[data-movement-document-sort]')?.addEventListener('click',event=>inventoryDesktopSort(event.currentTarget,stockSortOptions('items'),mobileSort,value=>{mobileSort=value;render();},{items:[{label:'По группам',checked:mobileGrouping.groupGroups},{label:'По значениям',checked:mobileGrouping.groupValues}],onChange:(index,checked)=>{mobileGrouping[index===0?'groupGroups':'groupValues']=checked;render();}}));
  }
  const onSelection=event=>{
    if(event.target.name==='supplier')supplierValue=event.target.value;
    if(inlineCatalog&&event.type==='change'&&(event.target.name==='storageLocationId'||writeOffEditor&&event.target.name==='occurredDate'))render();
  };
  form.addEventListener('input',onSelection);
  form.addEventListener('change',onSelection);
  supplierHost.addEventListener('click',async event=>{
    if(!event.target.closest('[data-movement-create-supplier]')||busy)return;
    const {openInventoryCounterpartyCreation}=await import('./counterparties.js');
    if(layer.isConnected)openInventoryCounterpartyCreation(company=>void loadSuppliers(company?.name));
  });
  bindMovementSubmit({form,saveButton:save,errorHost,root,movement,record,movementRequestId,getKind:()=>actualKind,
    close:()=>layer.v2Close?.(),onSaved,setBusy:value=>{busy=value;for(const control of layer.querySelectorAll('input,button,textarea'))control.disabled=value;sync();}});
  renderSupplier();render();if(actualKind==='RECEIPT'&&!correcting)void loadSuppliers();
  notifyContext();return layer;
}

function openMovementEditor(root, movementId = '', kind = 'CONSUMPTION', { record = null, onSaved = null, resolvedMovement=null } = {}) {
  const movement=resolvedMovement?effectiveMovementFromFacts(resolvedMovement,resolvedMovement.facts):null;
  if(movementId&&!movement){openNotice({title:'Движения',message:'Исходное движение не найдено. Откройте его в журнале.'});return;}
  const correcting = Boolean(movement);
  if(!correcting&&!['RECEIPT','CONSUMPTION','WRITE_OFF'].includes(kind))return;
  // Canonical movement retries must never create a second stock fact.
  const movementRequestId = correcting ? '' : (() => {
    const crypto = globalThis.crypto;
    if (crypto?.randomUUID) return crypto.randomUUID();
    // Secure random bytes remain available to the local HTTP preview.
    if (!crypto?.getRandomValues) return '';
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    bytes[6] = (bytes[6] & 15) | 64;
    bytes[8] = (bytes[8] & 63) | 128;
    const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
    return [hex.slice(0,8),hex.slice(8,12),hex.slice(12,16),hex.slice(16,20),hex.slice(20)].join('-');
  })();
  if (correcting && movement.kind === 'ADJUSTMENT'
      && movement.lines?.some(line => line.actualContainerCount != null)) {
    openNotice({ title: 'Инвентаризация', message: 'Для исправления физического пересчёта проведите новую инвентаризацию.' });
    return;
  }
  let actualKind = movement?.kind || kind;
  if (correcting && movement.lines?.some(line =>
    (line.storageLocationId || 'primary') !== 'primary')) {
    openNotice({ title: 'Движения', message: 'Операция по конкретному складу исправляется новым компенсирующим движением.' });
    return;
  }
  return openMovementDocument(root,{movement,kind:actualKind,record,onSaved,movementRequestId});
}

/**
 * Shared material-consumption entry point.
 * A future Record action passes its existing record context; it must not
 * introduce a second editor or create a new Record.
 */
export async function openInventoryConsumption(root, { record = null, onSaved = null } = {}) {
  if (!canUseCapability('inventory.movements.access')) {
    openNotice({ title: 'Расход', message: 'Нет доступа к складским движениям.' });
    return;
  }
  try {
    await loadInventory();
  } catch (error) {
    openNotice({ title: 'Расход', message: error instanceof Error ? error.message : 'Не удалось загрузить склад.' });
    return;
  }
  openMovementEditor(root, '', 'CONSUMPTION', { record, onSaved });
}

function stockSearchField(value = '', data = 'data-inventory-stock-search', placeholder = 'Название, значение, артикул…') {
  return `<div class="ui-search-field">${field({
    name: 'inventorySearch',
    value,
    type: 'search',
    autocomplete: 'off',
    placeholder,
    data,
  })}</div>`;
}

// Column definitions are based on the actual stock card and configured
// criterion IDs, never on a row's contents or the name of an imported header.
function stockTableClassificationGroups(criteria=inventoryCriterionGroups()){
  return ['category','productType'].map(key=>criteria.find(group=>(group.legacyField||group.id)===key)).filter(Boolean);
}
// A wrapped heading retains its typography; mute only independent secondary data labels.
function stockTableHeader(first,second='',secondary=false){
  return '<span class="stock-table-header"><span>'+escapeHtml(first)+'</span>'+(second?'<span'+(secondary?' class="stock-table-header-secondary"':'')+'>'+escapeHtml(second)+'</span>':'')+'</span>';
}
function stockDesktopColumns(criteria=inventoryCriterionGroups()){
  const raw=value=>String(value??'');
  const numeric=value=>value==null||value===''||!Number.isFinite(Number(value))?'':numberText(value);
  const price=value=>value==null||value===''||!Number.isFinite(Number(value))?'':moneyText(value);
  const withUnit=(value,unit)=>{const n=numeric(value);return n===''?'':[n,unit].filter(Boolean).join(' ');};
  const classification=stockTableClassificationGroups(criteria);
  // Legacy place is covered by the real warehouse column. Custom criteria
  // remain untouched in Core and in the grouping editor.
  const groups=criteria.filter(group=>!['manufacturer','category','productType'].includes(group.legacyField||group.id)&&!['место','склад','склады','место хранения'].includes(String(group.name).trim().toLowerCase()))
    .map(group=>({key:'criterion:'+group.id,label:group.name,value:item=>stockGroupValue(item,group)}));
  const definitions=[
    {key:'position',label:'№',narrow:true,default:true,value:item=>Number(item.position)>0?String(item.position):''},
    {key:'code',label:'Код',default:true,value:item=>raw(item.code)},
    {key:'sku',label:'Артикул / Штрихкод',header:()=>stockTableHeader('Артикул /','Штрихкод',true),default:true,value:item=>[raw(item.sku),raw(item.barcode)].filter(Boolean).join(' / ')},
    {key:'name',label:'Наименование',default:true,value:item=>raw(item.name)},
    {key:'completion',label:'Карточка',narrow:true,default:true,value:item=>inventoryItemCompletion(item).percentage+'%'},
    {key:'catalogName',label:'Наименование поставщика',value:item=>raw(item.catalogName)},
    ...(classification.length?[{key:'classification',label:'Группа / Значение',header:()=>stockTableHeader('Группа /','Значение',true),default:true,value:item=>classification.map(group=>stockGroupValue(item,group)).filter(Boolean).join(' / ')}]:[]),
    ...groups,
    {key:'storageLocations',label:'Склад',header:()=>'<span title="Склад" aria-label="Склад">'+STORAGE_ICON+'</span>',narrow:true,value:item=>inventoryLocations().filter(place=>inventoryItemBelongsToStorage(item,place.locationId)).map(storageName).filter(Boolean).join(', ')},
    {key:'receiptUnit',label:'Ед.',narrow:true,value:item=>({ 'шт.':'Шт.','уп.':'Уп.' }[stockTableReceiptUnit(item)]||'')},
    {key:'packageQuantity',label:'Кол-во',narrow:true,value:item=>item.receiptUnit==='уп.'?numeric(stockPackPieces(item)):''},
    {key:'grossWeight',label:'Масса брутто / нетто',header:()=>'<span class="stock-table-header"><span>Масса</span><span>Брутто / <span class="stock-table-header-secondary">Нетто</span></span></span>',value:item=>withUnit(stockTableContent(item).gross,stockTableContent(item).unit)},
    {key:'tareWeight',label:'Масса тары',narrow:true,value:item=>withUnit(stockTableContent(item).tare,'г')},
    {key:'unit',label:'Ед. учёта',narrow:true,value:item=>stockTableExpenseUnit(item)},
    {key:'consumeQuantity',label:'Кол-во расхода',narrow:true,header:()=>stockTableHeader('Кол-во','расхода'),value:item=>withUnit(item.consumeQuantity??1,stockTableExpenseUnit(item))},
    {key:'canConsume',label:'Расход / Продажа',narrow:true,header:()=>stockTableHeader('Расход /','Продажа'),value:item=>''},
    {key:'supplierNames',label:'Контрагент',default:true,value:item=>[...new Set(stockSupplierNames(item))].join(', ')},
    {key:'price',label:'Цена',narrow:true,default:true,value:item=>price(stockTableCatalogQuote(item).full)},
    {key:'basePrice',label:'Себестоимость',narrow:true,value:item=>{const cost=stockTableReplacementUnitCost(item);return cost?price(cost.value)+'/'+cost.unit:'';}},
    {key:'salePrice',label:'Цена продажи',narrow:true,header:()=>stockTableHeader('Цена','Продажа'),value:item=>item.canSell===true?price(item.salePrice):''},
    {key:'targetStock',label:'Желаемый остаток',value:item=>withUnit(inventoryStockThresholdInput(item,item.targetStock),item.thresholdUnit||item.receiptUnit||item.unit)},
    {key:'minStock',label:'Критический остаток',value:item=>withUnit(inventoryStockThresholdInput(item,item.minStock),item.thresholdUnit||item.receiptUnit||item.unit)},
    {key:'balance',label:'Остаток',narrow:true,default:true,value:item=>{const b=stockTableBalanceValues(item,STOCK_VIEW.storageScope);return withUnit(b.quantity,b.unit);}},
  ];
  const order=['position','code','name','catalogName','sku','completion','classification',...groups.map(group=>group.key),'storageLocations','supplierNames','receiptUnit','packageQuantity','unit','grossWeight','tareWeight','canConsume','consumeQuantity','price','basePrice','salePrice','minStock','targetStock','balance'];
  const rank=key=>{const index=order.indexOf(key);return index<0?order.length:index;};
  return definitions.sort((a,b)=>rank(a.key)-rank(b.key));
}
function stockDesktopColumnKey(){
  const profile=getProfile(),id=profile.platformAccountId||profile.id;
  return id?'professional.inventory.columns.v1:'+id:'';
}
function readStockDesktopColumns(){
  try{const key=stockDesktopColumnKey(),value=key?JSON.parse(localStorage.getItem(key)||'null'):null;if(value&&typeof value==='object'&&!Array.isArray(value))return Object.fromEntries(Object.entries(value).filter(([,v])=>typeof v==='boolean'));}catch{}
  return {};
}
function stockColumnEnabled(column,state){
  const aliases={sku:['barcode'],grossWeight:['nominalQuantity','nominalUnit'],canConsume:['canSell'],supplierNames:['supplier'],salePrice:['saleMarkup']};
  if(column.key==='classification'&&state.classification===undefined){
    const keys=stockTableClassificationGroups().map(group=>'criterion:'+group.id);
    if(keys.some(key=>state[key]!==undefined))return keys.some(key=>state[key]===true);
  }
  if(aliases[column.key]?.some(key=>state[key]===true))return true;
  return state[column.key]??Boolean(column.default);
}
function stockVisibleColumns(definitions,state){
  const visible=definitions.filter(column=>stockColumnEnabled(column,state));
  return visible.length?visible:definitions.filter(column=>column.key==='name');
}
function openStockDesktopColumns(anchor,state,onChange,edit=null,onEdit=()=>{}){
  prepareInlineEditorAnchor(anchor);
  const definitions=stockDesktopColumns();
  const shown=new Set(stockVisibleColumns(definitions,state).map(column=>column.key));
  const popup=mountModal(anchor,modal('<div class="sort-grouping-options">'+definitions.map(column=>compactCheck({label:column.label,checked:shown.has(column.key),data:'data-stock-column="'+escapeHtml(column.key)+'"'})).join('')+(edit?compactCheck({label:'Инвентаризация',checked:edit.audit,disabled:edit.auditDrafts.size>0||STOCK_VIEW.storageScope!==INVENTORY_TOTAL_SCOPE,data:'data-stock-audit-columns'}):'')+'</div>'+inlineEditorMenuFooter(),{variant:'x',title:'Редактор',surface:'app',className:'people-action-popup people-sort-popup'}));
  bindInlineEditorEnter(popup,layer=>{if(edit?.busy)return;layer.v2Close?.();onEdit();});
  popup?.querySelector('[data-stock-audit-columns]')?.addEventListener('change',event=>{edit.audit=event.target.checked;onChange();});
  popup?.querySelectorAll('[data-stock-column]').forEach(control=>control.addEventListener('change',()=>{
    const key=control.dataset.stockColumn;
    if(!control.checked&&shown.size===1&&shown.has(key)){control.checked=true;return;}
    if(control.checked)shown.add(key);else shown.delete(key);
    // Store all current choices explicitly; new criteria are still offered.
    for(const key of ['barcode','nominalQuantity','nominalUnit','canSell','supplier','saleMarkup'])delete state[key];
    for(const column of definitions)state[column.key]=shown.has(column.key);
    try{const storage=stockDesktopColumnKey();if(storage)localStorage.setItem(storage,JSON.stringify(state));}catch{}
    onChange();
  }));
}
// Mobile view is a fixed compact presentation, not a configurable table.
function stockSupplierState(item){
  const linked=Boolean(item.primaryOfferId||(Array.isArray(item.supplierOffers)&&item.supplierOffers.some(offer=>offer.counterpartyId&&offer.catalogItemId)));
  const label=linked?'Контрагент привязан':'Контрагент не привязан';
  const match=linked?stockTableMatch(item):'';
  return {linked,color:linked?'#39805F':'#989898',label,description:label+(match?'. '+match:'')};
}
function stockSupplierIndicator(item){
  const state=stockSupplierState(item);
  return '<span class="ui-list__indicator" style="--ui-list-indicator:'+state.color+'" role="img" aria-label="'+escapeHtml(state.label)+'" title="'+escapeHtml(state.description)+'"></span>';
}
function stockCompletionMarkup(item){
  const audit=inventoryItemCompletion(item);
  const percent=audit.percentage;
  const tone=percent===100?'#39805F':percent<40?'#B84B4B':'#C48637';
  const label='Карточка заполнена на '+percent+'%'+(audit.missing.length?'. Не заполнено: '+audit.missing.join(', '):'');
  return '<span class="stock-card-completion" role="progressbar" aria-label="Заполненность карточки" aria-valuemin="0" aria-valuemax="100" aria-valuenow="'+percent+'" aria-valuetext="'+escapeHtml(label)+'" title="'+escapeHtml(label)+'" style="--stock-completion-color:'+tone+'"><span class="stock-card-completion-value">'+percent+'%</span></span>';
}
function stockIndicatorsInfo(){
  const content='<div class="stock-indicators-info"><p><strong>Контрагент</strong></p><p><span class="ui-list__indicator" style="--ui-list-indicator:#39805F" aria-hidden="true"></span> Привязан</p><p><span class="ui-list__indicator" style="--ui-list-indicator:#989898" aria-hidden="true"></span> Не привязан</p><p><strong>Заполненность карточки</strong></p><p>Цветной процент показывает долю заполненных обязательных данных. Менее 40% — красный, от 40% до 99% — янтарный, 100% — зелёный.</p><p>Проверяются наименование, производитель, единица складского учёта, категория или тип, артикул или штрихкод. Для весовых товаров дополнительно проверяются количество в упаковке, масса брутто и тара, если она предусмотрена.</p><p>Цена, привязка контрагента и пороги остатка не влияют на процент. 100% не означает, что каждая складская операция автоматически доступна.</p></div>';
  return mountModal(document.body,modal(`<div class="modal-title"><h2>Индикаторы</h2></div>${content}`,{title:'Индикаторы',variant:'technical',surface:'app'}));
}
function stockMobileViewValues(item){
  return [numberText(inventoryDisplayBalance(item,STOCK_VIEW.storageScope))+' '+(item.unit||''),item.lastPurchasePrice==null?'':moneyText(item.lastPurchasePrice)].filter(Boolean);
}
function stockMobileEditFields(items,edit){
  const criteria=inventoryCriterionGroups();
  const columns=[...stockDesktopColumns().filter(c=>!['classification','sku','unit','grossWeight','salePrice','canConsume'].includes(c.key)),
    ...criteria.map(group=>({key:'criterion:'+group.id,label:group.name})),
    {key:'sku',label:'Артикул'},{key:'barcode',label:'Штрихкод'},{key:'consumeUnit',label:'Ед. учёта'},
    {key:'contentAmount',label:'Масса брутто'},{key:'canConsume',label:'Расход'},{key:'canSell',label:'Продажа'},
    {key:'saleMarkup',label:'Наценка'},{key:'saleMarkupMode',label:'Ед. наценки'}];
  const available=new Map([...new Map(columns.map(column=>[column.key,column])).values()].filter(column=>column.key==='price'||column.key==='supplierNames'||items.some(item=>stockTableField(item,column.key,criteria,stockTableDraftContext(item,edit.changes.get(String(item.itemId)))))).map(column=>[column.key,column]));
  const isManufacturer=group=>group.legacyField==='manufacturer'||group.id==='manufacturer';
  const criterionKeys=[...criteria.filter(isManufacturer),...criteria.filter(group=>!isManufacturer(group))].map(group=>'criterion:'+group.id);
  // Owner-approved row-major order. Keep conditional fields and custom criteria.
  const sections=[
    ['position','code','name','catalogName','sku','barcode'],
    [...criterionKeys,'supplierNames'],
    ['receiptUnit','packageQuantity','consumeUnit','contentAmount','canConsume','consumeQuantity','tareWeight'],
    ['price','canSell','saleMarkup','saleMarkupMode'],
    ['minStock','targetStock'],
  ];
  const fields=sections.flatMap((keys,section)=>keys.flatMap(key=>{
    const column=available.get(key);if(!column)return [];
    available.delete(key);return [{...column,section}];
  }));
  return [...fields,...[...available.values()].map(column=>({...column,section:sections.length}))];
}
function openStockMobileEditor(anchor,items,edit,onChange){
  prepareInlineEditorAnchor(anchor);
  const fields=stockMobileEditFields(items,edit);
  if(!fields.length)return openNotice({title:'Редактор',message:'Нет доступных полей.'});
  const groups=[...new Set(fields.map(field=>field.section))].map(section=>fields.filter(field=>field.section===section));
  const popup=mountModal(anchor,modal('<div class="sort-grouping-options stock-mobile-edit-fields">'+groups.map(group=>'<div class="stock-mobile-edit-group">'+group.map(column=>compactCheck({label:column.label,checked:false,data:'data-stock-mobile-edit-field="'+escapeHtml(column.key)+'"'})).join('')+'</div>').join('')+'</div>'+
    inlineEditorMenuFooter({disabled:true}),
    {variant:'x',title:'Редактор',surface:'app',className:'people-action-popup people-sort-popup'}));
  if(!popup)return;
  const checks=[...popup.querySelectorAll('[data-stock-mobile-edit-field]')];
  const apply=popup.querySelector('[data-inline-editor-enter]');
  const selected=()=>fields.filter(field=>checks.some(check=>check.checked&&check.dataset.stockMobileEditField===field.key));
  checks.forEach(check=>check.addEventListener('change',()=>{apply.disabled=!selected().length;}));
  apply.addEventListener('click',()=>{
    const chosen=selected();if(edit.busy||edit.active||!chosen.length)return;
    edit.mobileFields=chosen;edit.active=true;popup.v2Close?.();onChange();
  });
}
// Mobile table is an adapter of the same inventoryTable and stockTableCellEditor.
// Immutable identity is a compact two-line column; selected fields alone scroll.
// Editing always exposes individual fields; combined cells belong to read mode.
function stockEditorColumnWidth(key){
  return ({select:36,identity:110,position:56,code:92,name:164,catalogName:180,sku:116,barcode:148,
    receiptUnit:76,packageQuantity:76,consumeUnit:76,contentAmount:96,tareWeight:84,consumeQuantity:84,
    canConsume:72,canSell:72,supplierNames:144,price:100,saleMarkup:88,saleMarkupMode:72,
    minStock:96,targetStock:96,completion:80,storageLocations:120,basePrice:110,balance:100,netWeight:96})[key]||124;
}
function stockEditorColumnHeader(column){
  const words={catalogName:['Наименование','поставщика'],packageQuantity:['Кол-во','в уп.'],consumeUnit:['Ед.','учёта'],
    contentAmount:['Масса','брутто'],tareWeight:['Масса','тары'],consumeQuantity:['Кол-во','расхода'],
    saleMarkupMode:['Ед.','наценки'],minStock:['Критический','остаток'],targetStock:['Желаемый','остаток'],
    netWeight:['Масса','нетто']};
  const pair=words[column.key];return pair?stockTableHeader(...pair):escapeHtml(column.label);
}
function stockMobileItemTable(rows,selected,edit){
  const fields=edit.mobileFields||[];
  const columns=[
    {key:'select',label:'',header:()=>compactCheck({checked:rows.length>0&&rows.every(item=>selected.has(String(item.itemId))),aria:'Выбрать все позиции таблицы',data:'data-stock-select-all'}),render:item=>compactCheck({checked:selected.has(String(item.itemId)),aria:'Выбрать '+item.name,data:'data-stock-item-check="'+escapeHtml(item.itemId)+'"'})},
    {key:'identity',label:'Позиция',render:item=>'<div class="stock-mobile-identity"><strong>'+escapeHtml((Number(item.position)>0?item.position+' · ':'')+String(item.name||''))+'</strong><span>'+escapeHtml(item.sku||'')+'</span></div>'},
    ...fields.map(column=>({key:column.key,label:column.label,header:()=>stockEditorColumnHeader(column),render:item=>stockTableCellEditor(item,column,edit)??(['price','supplierNames'].includes(column.key)?stockTableSpecialCell(item,column,edit):null)??'<span class="stock-inline-readonly">—</span>'})),
  ];
  const widths=columns.map(column=>stockEditorColumnWidth(column.key));
  const colgroup='<colgroup>'+widths.map(width=>'<col style="width:'+width+'px">').join('')+'</colgroup>';
  const table=inventoryTable(rows,columns,'Складские позиции').replace('<table>','<table class="stock-field-editor-table" style="width:'+widths.reduce((sum,width)=>sum+width,0)+'px;table-layout:fixed">'+colgroup);
  return mobileInlineTableMarkup(table);
}
// Inline editing is a presentation of the existing stock item owner.
// Changes are drafts, keyed by immutable item and criterion IDs.
function stockTableEditState(){
  return {active:false,busy:false,changes:new Map(),originalOrder:null,drag:false,audit:false,auditDrafts:new Map(),catalogBarcodes:new Map()};
}
function stockTableDirty(edit){return Boolean(edit.changes.size);}
function stockTableActionState(edit,selectedCount){
  const dirty=stockTableDirty(edit)||stockTableAuditDirty(edit);
  const selected=selectedCount>0;
  return {dirty,selectionLocked:dirty||edit.busy,showSave:dirty,showApply:selected&&!dirty};
}
function stockTableAuditDirty(edit){return Boolean(edit.auditDrafts.size);}
function stockTableDraftContext(item,changes){
  const context={...item,receiptUnit:stockTableReceiptUnit(item)};
  for(const key of ['receiptUnit','consumeUnit','packageQuantity','canConsume','canSell']){
    const entry=changes?.get(key);if(!entry)continue;
    context[key]=['canConsume','canSell'].includes(key)?entry.value==='true':key==='packageQuantity'?Number(entry.value):entry.value;
  }
  if(context.receiptUnit==='уп.')context.consumeUnit='шт.';
  return context;
}
function stockTableField(item,key,criteria=inventoryCriterionGroups(),context=item){
  if(key.startsWith('criterion:')){
    const group=criteria.find(g=>'criterion:'+g.id===key);
    if(!group)return null;
    const value=String((group.legacyField?item[group.legacyField]:item.criteriaValues?.[group.id])??'');
    return {value,group,options:criterionOptions(group,value),kind:'criterion'};
  }
  if(['name','code','sku','barcode'].includes(key))return {value:String(item[key]??''),kind:'text',field:key};
  if(key==='catalogName'&&!stockTablePrimaryOffer(item)?.catalogItemId)return {value:String(item.catalogName??''),kind:'text',field:key};
  if(['position','minStock','targetStock'].includes(key)){
    const definition=inventoryAuditFieldDefinition(key);
    return {value:String(inventoryAuditCurrentValue(item,definition)??''),kind:definition.kind,field:key,definition,commonUnit:key==='position'?'':item.thresholdUnit||item.receiptUnit||item.unit};
  }
  if(key==='receiptUnit')return {value:String(item.receiptUnit??''),kind:'choice',field:key,options:[{value:'',label:'Не указано'},{value:'шт.',label:'Шт.'},{value:'уп.',label:'Уп.'}]};
  if(key==='consumeUnit'){
    if(context.receiptUnit==='уп.')return null;
    const stockUnit=canonicalInventoryUnit(item.unit);
    const options=['г','мл','шт.'].filter(unit=>stockUnit==='шт.'||unit===stockUnit||unit===stockTableExpenseUnit(item));
    return {value:canonicalInventoryUnit(item.consumeUnit)||'',kind:'choice',field:key,options:[{value:'',label:'Не указано'},...options.map(unit=>({value:unit,label:unit}))]};
  }
  const stockMeasure=canonicalInventoryUnit(context.unit);
  const unit=stockTableExpenseUnit(context)||(['г','мл','шт.'].includes(stockMeasure)?stockMeasure:'');
  if(key==='grossMass'){
    const stockUnit=canonicalInventoryUnit(item.unit);
    const measure=canonicalInventoryUnit(context.consumeUnit)||canonicalInventoryUnit(context.nominalUnit)||stockUnit;
    if(canonicalInventoryUnit(item.receiptUnit||context.receiptUnit)==='уп.'||!['г','шт.'].includes(stockUnit)||!['г','шт.'].includes(measure))return null;
    return {value:measure==='г'?String(item.grossWeight??''):'',kind:'decimal',field:'grossWeight',commonUnit:'г'};
  }
  if(key==='packageQuantity'&&context.receiptUnit==='уп.')
    return {value:String(item.receiptUnit==='уп.'?stockPackPieces(item)??'':''),kind:'integer',field:key,commonUnit:'шт.'};
  if(key==='contentAmount'&&context.receiptUnit!=='уп.'&&unit)
    return {value:String(stockTableExpenseUnit(item)===unit&&item.receiptUnit!=='уп.'?stockTableContent(item).gross??'':''),kind:'decimal',field:key,commonUnit:unit};
  if(key==='tareWeight'&&context.receiptUnit!=='уп.'&&unit==='г')
    return {value:String(item.tareWeight??''),kind:'decimal',field:key,commonUnit:'г'};
  if(key==='consumeQuantity'&&unit)
    return {value:String(item.consumeQuantity??1),kind:'decimal',field:key,commonUnit:unit};
  if(key==='canConsume'||key==='canSell')
    return {value:String(item[key]===true),kind:'boolean',field:key,options:[{value:'true',label:'Да'},{value:'false',label:'Нет'}]};
  if(key==='price'){
    const purchase=supplierPurchase(item);
    if(purchase.locked)return null;
    const definition=inventoryAuditFieldDefinition('referencePrice');
    return {value:String(purchase.value??''),kind:'decimal',field:'referencePrice',definition,commonUnit:'₽'};
  }
  if(key==='saleMarkup'&&context.canSell===true)
    return {value:String(item.saleMarkupValue??''),kind:'decimal',field:'saleMarkupValue',commonUnit:item.saleMarkupMode==='amount'?'₽':'%'};
  if(key==='saleMarkupMode'&&context.canSell===true)
    return {value:String(item.saleMarkupMode||'percent'),kind:'choice',field:'saleMarkupMode',options:[{value:'percent',label:'%'},{value:'amount',label:'₽'}]};
  return null;
}
function stockTableSetEdit(edit,id,key,initial,value){
  let row=edit.changes.get(id);
  const old=row?.get(key)?.initial??String(initial??'');
  const next=String(value??'');
  if(next.trim()===old.trim()){
    row?.delete(key);if(row&&!row.size)edit.changes.delete(id);
  }else{
    if(!row){row=new Map();edit.changes.set(id,row);}
    row.set(key,{initial:old,value:next});
  }
}
function stockTableReadDraft(edit,item,key,field){
  return edit.changes.get(String(item.itemId))?.get(key)?.value??field.value;
}
// Use the approved Contacts anchored selector presentation, not Safari's native menu.
function stockDesktopSelect({name,label='',value='',options=[],aria=''}){
  return select({name,label,value,options,aria:aria||label,className:'stock-desktop-select'});
}
function stockTableCellEditor(item,column,edit){
  const key=column.key,context=stockTableDraftContext(item,edit.changes.get(String(item.itemId))),meta=stockTableField(item,key,inventoryCriterionGroups(),context);
  if(!meta)return null;
  const id=String(item.itemId);
  let value=stockTableReadDraft(edit,item,key,meta);
  if(key==='contentAmount'&&(stockTableExpenseUnit(context)!==stockTableExpenseUnit(item)||item.receiptUnit==='уп.')&&!edit.changes.get(id)?.has(key))value='';
  if(key==='consumeUnit'&&!value)value=stockTableExpenseUnit(context);
  if(key==='receiptUnit'&&!value)value=stockTableReceiptUnit(context);
  const aria=column.label+': '+item.name;
  const name='stock-inline-'+id+'-'+key;
  const control=meta.kind==='boolean'?compactCheck({checked:value==='true',aria})
    :['criterion','choice'].includes(meta.kind)
    ?stockDesktopSelect({name,value,options:meta.options,aria})
    :field({name,value,type:meta.kind==='text'?'text':'number',autocomplete:'off',
        ...(meta.kind==='integer'?{min:'1',step:'1',inputmode:'numeric'}:meta.kind==='decimal'?{...(key==='saleMarkup'?{}:{min:'0'}),step:'any',inputmode:'decimal'}:{}),
        ...(key==='barcode'&&!value?{placeholder:stockTableLinkedBarcode(item,edit)}:{}),
        data:'aria-label="'+escapeHtml(aria)+'"'});
  return '<div class="stock-inline-cell" data-stock-inline-key="'+escapeHtml(key)+'" data-stock-inline-id="'+escapeHtml(id)+'"'+(edit.changes.get(id)?.has(key)?' data-stock-mobile-dirty':'')+'>'+control+'</div>';
}
function stockTableOrder(items,manufacturer){
  return items.filter(item=>String(item.manufacturer||'')===manufacturer)
    .sort(inventoryPositionComparator).map(item=>String(item.itemId));
}
function stockTableInsertOrder(full,visible,original,groupKey,{movedId,targetId,before}={}){
  const wanted=new Set(visible);
  const oldVisible=new Set(original);
  if(wanted.size!==visible.length||oldVisible.size!==original.length||visible.length!==original.length||
    visible.some(id=>!oldVisible.has(id)||!full.includes(id))||
    !wanted.has(movedId)||!wanted.has(targetId)||movedId===targetId||typeof before!=='boolean')
    throw new Error('Состав списка изменился.');
  if(groupKey&&groupKey(movedId)!==groupKey(targetId))
    throw new Error('Для переноса в другую группу измените её значение в таблице.');
  const next=full.filter(id=>id!==movedId);
  const anchor=next.indexOf(targetId);
  if(anchor<0)throw new Error('Позиция перемещения больше недоступна.');
  next.splice(anchor+(before?0:1),0,movedId);
  return next;
}
function stockTablePatch(item,changes,criteria,{partial=false}={}){
  const patch={},positions=[],content={};
  const context=stockTableDraftContext(item,changes);
  const has=key=>changes.has(key);
  for(const [key,draft] of changes){
    const meta=stockTableField(item,key,criteria,context);
    if(!meta)throw new Error('Поле больше недоступно: '+item.name);
    const value=String(draft.value).trim();
    if(String(meta.value).trim()!==String(draft.initial).trim()&&String(meta.value).trim()!==value)
      throw new Error('Данные изменились в другом окне: '+item.name+'. Проверьте карточку.');
    if(meta.kind==='criterion'){
      if(value&&!meta.group.values?.some(entry=>String(meta.group.legacyField?entry.name:entry.id)===value))
        throw new Error('Выберите существующее значение «'+meta.group.name+'».');
      if(meta.group.legacyField)patch[meta.group.legacyField]=value;
      else (patch.criteriaValues??={...(item.criteriaValues||{})})[meta.group.id]=value;
    }else if(key==='position'){
      const rank=inventoryAuditParseDataValue(meta.definition,value);
      if(rank==null)throw new Error('Укажите положительный порядковый номер.');
      positions.push({itemId:String(item.itemId),manufacturer:String(item.manufacturer||''),value:rank});
    }else if(meta.kind==='choice'||meta.kind==='boolean'){
      if(!value||!meta.options.some(option=>option.value===value))throw new Error('Выберите допустимое значение.');
      patch[meta.field]=meta.kind==='boolean'?value==='true':value;
    }else if(key==='grossMass'){
      // An explicit physical mass edit does not reclassify the stock balance.
      const gross=stockTableQuantityValue(meta,key,value);
      if(gross==null)throw new Error('Укажите массу брутто.');
      const stockUnit=canonicalInventoryUnit(item.unit);
      Object.assign(patch,stockContentPatch({...item,unit:stockUnit},gross,item.tareWeight??null,'г'));
      patch.consumeUnit='г';
      if(stockUnit==='г')patch.packageQuantity=patch.nominalQuantity;
    }else if(['contentAmount','tareWeight','packageQuantity','consumeQuantity','saleMarkup'].includes(key)){
      const parsed=stockTableQuantityValue(meta,key,value);
      if(key==='contentAmount'||key==='tareWeight')content[key]=parsed;
      else patch[meta.field]=parsed;
    }else if(meta.kind==='decimal'){
      const parsed=value===''?null:inventoryAuditParseDataValue(meta.definition,value);
      Object.assign(patch,inventoryAuditDataPayload(meta.definition,parsed,item));
    }else{
      if(key==='name'&&!value)throw new Error('Укажите наименование.');
      patch[meta.field]=value;
    }
  }
  const receipt=context.receiptUnit,unit=stockTableExpenseUnit(context);
  if(!item.receiptUnit&&['шт.','уп.'].includes(receipt)&&(has('canSell')&&context.canSell||has('canConsume')&&context.canConsume))patch.receiptUnit=receipt;
  if(has('receiptUnit')||has('packageQuantity')){
    if(!['шт.','уп.'].includes(receipt)){if(!partial)throw new Error('Укажите единицу прихода.');}
    else if(receipt==='шт.'){
      if(item.unit==='шт.')patch.packageQuantity=1;
    }else{
      const count=has('packageQuantity')?patch.packageQuantity:item.receiptUnit==='уп.'?Number(stockPackPieces(item)):null;
      if(!(Number.isSafeInteger(count)&&count>0)){if(!partial)throw new Error('Укажите число штук в упаковке.');}
      else if(item.unit==='шт.')patch.packageQuantity=count;
      else{
        const factor=Number(item.conversionRules?.find(rule=>rule.unit==='шт.')?.stockPerUnit);
        if(!(factor>0)){if(!partial)throw new Error('Для упаковки нужна подтверждённая конверсия штуки в единицу складского учёта: '+item.name);delete patch.packageQuantity;}
        else patch.packageQuantity=count*factor;
      }
    }
  }
  if(receipt==='уп.'&&has('receiptUnit')){
    patch.consumeUnit='шт.';
    // The receipt unit is a package, the stock and expense unit are pieces.
    // Do not retain piece-volume conversions from the preceding receipt mode.
    if(item.unit==='шт.'&&item.receiptUnit!=='уп.'){
      patch.nominalQuantity=null;patch.nominalUnit=null;patch.grossWeight=null;patch.tareWeight=null;
      patch.conversionRules=(item.conversionRules||[]).filter(rule=>!['г','мл'].includes(rule.unit));
      if(!has('consumeQuantity'))patch.consumeQuantity=1;
    }else if(context.canConsume&&item.consumeQuantity==null)patch.consumeQuantity=1;
  }
  if(receipt!=='уп.'&&(has('contentAmount')||has('tareWeight')||has('consumeUnit')||has('receiptUnit')&&item.receiptUnit==='уп.')){
    const changedUnit=unit!==stockTableExpenseUnit(item)||item.receiptUnit==='уп.';
    const gross=has('contentAmount')?content.contentAmount:changedUnit?(unit==='шт.'?1:null):stockTableContent(item).gross;
    const tare=unit==='г'?(has('tareWeight')?content.tareWeight:item.tareWeight??null):null;
    if(!unit){
      if(!partial)throw new Error('Укажите единицу расхода.');
    }else if(gross==null&&!has('contentAmount')&&!has('tareWeight')){
      // Choosing a unit is independent of supplying a measured mass later.
      if(has('consumeUnit'))patch.consumeUnit=unit;
    }else if(gross==null&&has('tareWeight')&&!has('contentAmount')){
      // The physical measures are independent too. Retain the tare for the
      // next gross entry, without creating nominal weight or conversions.
      patch.tareWeight=tare;
    }else{
      Object.assign(patch,stockContentPatch(item,gross,tare,unit));
      patch.consumeUnit=unit;
      if(unit!=='г'&&changedUnit){patch.grossWeight=null;patch.tareWeight=null;}
      // For existing gram-accounted products the package capacity is net grams,
      // not a fabricated piece count. Preserve the authoritative stock unit.
      if(item.unit==='г'&&unit==='г'&&receipt==='шт.'&&patch.nominalQuantity!=null)patch.packageQuantity=patch.nominalQuantity;
    }
  }
  if(context.canConsume&&(has('canConsume')||has('consumeUnit')||has('receiptUnit'))){
    if(!unit){if(!partial)throw new Error('Укажите единицу расхода.');}
    else patch.consumeUnit=unit;
    if(!has('consumeQuantity')&&item.consumeQuantity==null)patch.consumeQuantity=1;
  }
  if(context.canSell&&['canSell','receiptUnit','price','saleMarkup','saleMarkupMode','packageQuantity'].some(has)){
    if(!['шт.','уп.'].includes(receipt)){if(!partial)throw new Error('Укажите единицу прихода.');}
    else{
      patch.saleUnit=receipt;patch.saleQuantity=1;
      const updated={...context,...patch};
      const markup=updated.saleMarkupValue==null?null:Number(updated.saleMarkupValue);
      const quote=stockTableCatalogQuote(updated),purchase=quote.discounted??quote.full;
      patch.salePrice=markup==null||purchase==null?null:Math.round(((updated.saleMarkupMode==='amount'?purchase+markup:purchase*(1+markup/100))+Number.EPSILON)*100)/100;
      if(patch.salePrice!=null&&patch.salePrice<0)throw Error('Цена продажи не может быть отрицательной.');
    }
  }
  return {patch,positions};
}
function stockTableQuantityValue(meta,key,raw){
  const value=String(raw??'').trim();
  const required=['packageQuantity','consumeQuantity'].includes(key);
  if(!value){if(required)throw new Error('Укажите количество.');return null;}
  const number=Number(value.replace(',','.'));
  if(!Number.isFinite(number)||(key!=='saleMarkup'&&number<0)||(!['tareWeight','saleMarkup'].includes(key)&&number===0)
    ||(meta.kind==='integer'&&!Number.isSafeInteger(number)))throw new Error('Проверьте количество.');
  return number;
}
function stockTablePrepareSave(edit,items,criteria,manufacturer){
  const byId=new Map(items.map(item=>[String(item.itemId),item]));
  const updates=[],positions=[];
  for(const [id,changes] of edit.changes){
    const item=byId.get(id);
    if(!item||String(item.manufacturer||'')!==manufacturer)throw new Error('Состав производителя изменился. Откройте список заново.');
    const result=stockTablePatch(item,changes,criteria);
    positions.push(...result.positions);
    if(Object.keys(result.patch).length)updates.push({itemId:id,patch:result.patch});
  }
  // Never create duplicates; check final names before any write.
  const norm=value=>String(value??'').trim().toLocaleLowerCase('ru-RU');
  const renamed=new Map(updates.filter(row=>Object.prototype.hasOwnProperty.call(row.patch,'name')).map(row=>[row.itemId,row.patch.name]));
  for(const [id,name] of renamed){
    if(items.some(item=>String(item.itemId)!==id&&norm(renamed.get(String(item.itemId))??item.name)===norm(name)))
      throw new Error('Название уже используется: '+name);
    // The existing one-card API may reject a name still held by another row.
    if(items.some(item=>String(item.itemId)!==id&&norm(item.name)===norm(name)))
      throw new Error('Название занято другой карточкой: '+name+'. Сначала сохраните её новое название.');
  }
  let order=null;
  if(positions.length){
    if(updates.some(row=>Object.prototype.hasOwnProperty.call(row.patch,'manufacturer')))
      throw new Error('Смену производителя и перестановку сохраните отдельно.');
    const current=stockTableOrder(items,manufacturer);
    if(edit.originalOrder&&JSON.stringify(current)!==JSON.stringify(edit.originalOrder))
      throw new Error('Порядок позиций изменился. Откройте список заново.');
    order=planInventoryPositionReorder(items,positions);
    if(!order)throw new Error('Проверьте порядковые номера: они должны быть уникальными и в пределах списка.');
  }
  return {updates,order};
}
function stockTablePatchMismatch(saved,patch){
  if(!saved)return 'Сохранение карточки не подтверждено.';
  for(const [key,value] of Object.entries(patch)){
    if(key==='criteriaValues'){
      if(Object.entries(value).some(([id,v])=>String(saved.criteriaValues?.[id]??'')!==String(v??'')))
        return 'Сохранение группы не подтверждено.';
    }else if(key==='conversionRules'){
      const actual=(saved.conversionRules||[]).map(r=>[r.unit,Number(r.stockPerUnit)]);
      if(value.length!==actual.length||value.some(r=>!actual.some(([u,n])=>u===r.unit&&Math.abs(n-Number(r.stockPerUnit))<1e-8)))return 'Пересчёт единиц не подтверждён.';
    }else if(String(saved[key]??'')!==String(value??''))return 'Сохранение поля не подтверждено: '+key;
  }
  return '';
}
async function stockTableSave(edit,manufacturer,{plan=null,token=getInventorySupplierAuthToken()}={}){
  const ensure=()=>{if(token!==getInventorySupplierAuthToken())throw new Error('Сеанс изменился.');};
  if(!plan){await loadInventory();ensure();plan=stockTablePrepareSave(edit,getInventoryItems(),inventoryCriterionGroups(),manufacturer);}
  // One owner for stock metadata and one transaction for physical ordering.
  // Remove only confirmed drafts; preserve the remaining ones on failure.
  for(const {itemId,patch} of plan.updates){
    ensure();
    await updateInventoryItem(itemId,patch);ensure();
    const saved=getInventoryItem(itemId);
    const problem=stockTablePatchMismatch(saved,patch);
    if(problem)throw new Error(problem);
    const audit=edit.auditDrafts.get(itemId);
    if(audit)audit.item={...audit.item,...patch};
    const row=edit.changes.get(itemId);
    for(const key of [...(row?.keys()||[])])if(key!=='position')row.delete(key);
    if(row&&!row.size)edit.changes.delete(itemId);
  }
  if(plan.order){
    ensure();await reorderInventoryItemsBatch([plan.order]);ensure();
    for(const [id,row] of edit.changes){row.delete('position');if(!row.size)edit.changes.delete(id);}
    edit.originalOrder=null;
  }
}

function stockTableCatalogLinkKey(item){
  const offer=stockTablePrimaryOffer(item);
  return offer?.counterpartyId&&offer?.catalogItemId?JSON.stringify([String(item.itemId),String(offer.offerId),String(offer.counterpartyId),String(offer.catalogItemId)]):'';
}
function stockTableLinkedBarcode(item,edit){
  const key=stockTableCatalogLinkKey(item);
  if(!key)return '';
  return String(stockTablePrimaryOffer(item)?.barcode||stockTablePrimaryOffer(item)?.supplierBarcode||edit?.catalogBarcodes.get(key)||'').trim();
}
function stockTableIdentifiers(item,column,edit,open){
  if(edit?.active)return stockTableCellEditor(item,{key:'sku',label:'Артикул'},edit)||'';
  const own=String(item.barcode??'').trim(),key=stockTableCatalogLinkKey(item),barcode=own||stockTableLinkedBarcode(item,edit);
  const content='<div class="stock-item-identifiers">'+
    (item.sku?'<span class="stock-identifier-sku">'+escapeHtml(item.sku)+'</span>':'')+
    (barcode||key?'<span class="stock-identifier-barcode"'+(!own&&key?' data-stock-catalog-barcode="'+escapeHtml(key)+'" title="Штрихкод из каталога"':'')+'>'+escapeHtml(barcode)+'</span>':'')+'</div>';
  return open?'<button type="button" data-inventory-item="'+escapeHtml(item.itemId)+'" aria-label="'+escapeHtml(item.name)+'">'+content+'</button>':content;
}
function stockTableClassification(item,edit){
  const groups=stockTableClassificationGroups();
  if(edit?.active)return '<div class="stock-item-identifiers stock-table-classification">'+groups.map(group=>stockTableCellEditor(item,{key:'criterion:'+group.id,label:group.name},edit)||'').join('')+'</div>';
  const category=groups.find(group=>(group.legacyField||group.id)==='category');
  const type=groups.find(group=>(group.legacyField||group.id)==='productType');
  return stockTableStack(category?stockGroupValue(item,category):'',type?stockGroupValue(item,type):'');
}
function stockTableStack(first='',second='',title=''){
  return '<span class="stock-table-stack"'+(title?' title="'+escapeHtml(title)+'"':'')+'>'+(first?'<span>'+escapeHtml(first)+'</span>':'')+(second?'<small>'+escapeHtml(second)+'</small>':'')+'</span>';
}
function stockTableMeasureText(value,unit){return value==null||value===''||!Number.isFinite(Number(value))?'':numberText(value)+' '+unit;}
function stockTableMoney(value){return value==null||value===''||!Number.isFinite(Number(value))?'':moneyText(value);}
function stockTablePreview(item,edit){
  if(!edit?.active)return item;
  const changes=edit.changes.get(String(item.itemId));
  if(!changes?.size)return item;
  const context=stockTableDraftContext(item,changes);
  // Core's cached unit price belongs to the saved card, not a local price/content draft.
  const pricingChanged=['price','contentAmount','tareWeight','consumeUnit','receiptUnit','packageQuantity'].some(key=>changes.has(key));
  const preview=pricingChanged?{...context,baseUnitPrice:null}:context;
  try{return {...preview,...stockTablePatch(item,changes,inventoryCriterionGroups(),{partial:true}).patch};}
  catch{return preview;}
}
function stockTableUsage(item,edit){
  const indicator=(key,label)=>'<span class="stock-table-usage-mark" aria-label="'+label+': '+(item[key]===true?'Да':'Нет')+'">'+(item[key]===true?'✓':'')+'</span>';
  return '<span class="stock-table-usage">'+(edit?.active?stockTableCellEditor(item,{key:'canConsume',label:'Расход'},edit):indicator('canConsume','Расход'))+'<span aria-hidden="true">/</span>'+(edit?.active?stockTableCellEditor(item,{key:'canSell',label:'Продажа'},edit):indicator('canSell','Продажа'))+'</span>';
}
function stockTableSpecialCell(item,column,edit){
  const key=column.key;
  if(!['storageLocations','unit','grossWeight','tareWeight','canConsume','supplierNames','price','basePrice','salePrice','balance','completion'].includes(key))return null;
  if(key==='completion')return stockCompletionMarkup(item);
  const preview=stockTablePreview(item,edit),content=stockTableContent(preview);
  if(key==='storageLocations'){
    const value=String(column.value(item)||'');
    return '<span class="stock-table-storage-names" title="'+escapeHtml(value)+'">'+escapeHtml(value)+'</span>';
  }
  if(key==='unit')return edit?.active?stockTableCellEditor(item,{key:'consumeUnit',label:'Ед. учёта'},edit)??escapeHtml(content.unit):escapeHtml(content.unit);
  if(key==='grossWeight'){
    if(preview.receiptUnit==='уп.')return '<span data-stock-calculated="pack">'+escapeHtml(stockTableMeasureText(content.net,'шт.'))+'</span>';
    if(edit?.active){
      return '<div class="stock-table-stack">'+(stockTableCellEditor(item,{key:'contentAmount',label:'Масса брутто'},edit)||'')+
        '<small data-stock-calculated="net">'+escapeHtml(stockTableMeasureText(content.net,content.unit))+'</small></div>';
    }
    return stockTableStack(stockTableMeasureText(content.gross,content.unit),stockTableMeasureText(content.net,content.unit));
  }
  if(key==='tareWeight'&&content.unit!=='г')return '';
  if(key==='canConsume')return stockTableUsage(item,edit);
  if(key==='supplierNames'){
    const names=column.value(item);
    if(edit?.active)return '<button type="button" class="stock-counterparty-picker" data-stock-associate="'+escapeHtml(item.itemId)+'" title="Выбрать контрагента"><span>'+escapeHtml(names||'Выбрать')+'</span><span aria-hidden="true">⌄</span></button>';
    return '<span class="stock-counterparty-cell">'+stockSupplierIndicator(item)+escapeHtml(names)+'</span>';
  }
  if(key==='price'){
    const quote=stockTableCatalogQuote(preview);
    if(edit?.active&&!supplierPurchase(item).locked)return stockTableCellEditor(item,{key:'price',label:'Цена'},edit)||'';
    return stockTableStack(stockTableMoney(quote.full),stockTableMoney(quote.discounted));
  }
  if(key==='basePrice'){
    const cost=stockTableReplacementUnitCost(preview);
    return '<span data-stock-calculated="cost">'+escapeHtml(cost?stockTableMoney(cost.value)+'/'+cost.unit:'')+'</span>';
  }
  if(key==='salePrice'){
    if(edit?.active&&preview.canSell===true)return '<div class="stock-table-markup">'+
      (stockTableCellEditor(item,{key:'saleMarkup',label:'Наценка'},edit)||'')+
      (stockTableCellEditor(item,{key:'saleMarkupMode',label:'Ед. наценки'},edit)||'')+'</div>';
    return preview.canSell===true?stockTableMoney(preview.salePrice):'';
  }
  if(key==='balance'){
    const b=stockTableBalanceValues(item,STOCK_VIEW.storageScope);
    return stockTableStack(stockTableMeasureText(b.quantity,b.unit),stockTableMeasureText(b.count,b.countUnit),
      b.estimated?'Расчётное количество, округлено вверх. Фактическое количество уточняется инвентаризацией.':'');
  }
  return null;
}
function stockDesktopEditColumns(visible,criteria=inventoryCriterionGroups()){
  const field=(key,label)=>({key,label,narrow:true,value:()=>''});
  const expanded=visible.flatMap(column=>{
    if(column.key==='sku')return [field('sku','Артикул'),field('barcode','Штрихкод')];
    if(column.key==='classification')return stockTableClassificationGroups(criteria).map(group=>field('criterion:'+group.id,group.name));
    if(column.key==='unit')return [field('consumeUnit','Ед. учёта')];
    if(column.key==='grossWeight')return [field('contentAmount','Масса брутто'),field('netWeight','Масса нетто')];
    if(column.key==='canConsume')return [field('canConsume','Расход'),field('canSell','Продажа')];
    if(column.key==='salePrice')return [field('saleMarkup','Наценка'),field('saleMarkupMode','Ед. наценки')];
    return [column];
  });
  const criterionKeys=criteria.map(group=>'criterion:'+group.id);
  const order=['position','code','name','catalogName','sku','barcode','completion',...criterionKeys,'storageLocations','supplierNames','receiptUnit','packageQuantity','consumeUnit','contentAmount','netWeight','tareWeight','canConsume','consumeQuantity','price','canSell','saleMarkup','saleMarkupMode','basePrice','minStock','targetStock','balance'];
  const rank=key=>{const index=order.indexOf(key);return index<0?order.length:index;};
  return [...new Map(expanded.map(column=>[column.key,column])).values()].sort((a,b)=>rank(a.key)-rank(b.key));
}
function stockDesktopItemTable(rows,selected,columns,edit=null){
  const definitions=stockDesktopColumns().filter(column=>!edit?.grouped||column.key!=='classification'&&!column.key.startsWith('criterion:'));
  const visible=edit?.active?definitions.filter(column=>column.key==='position'||stockColumnEnabled(column,columns)):stockVisibleColumns(definitions,columns);
  const individual=edit?.active?stockDesktopEditColumns(visible):visible;
  const tableColumns=edit?.auditOnly?[
    {key:'select',label:'',narrow:true,header:()=>compactCheck({checked:rows.length>0&&rows.every(item=>selected.has(String(item.itemId))),aria:'Выбрать все позиции таблицы',data:'data-stock-select-all'}),render:item=>compactCheck({checked:selected.has(String(item.itemId)),aria:'Выбрать '+item.name,data:'data-stock-item-check="'+escapeHtml(item.itemId)+'"'})},
    {key:'name',label:'Наименование',render:item=>'<span class="stocktake-identity-name">'+escapeHtml(item.name)+'</span><small class="ui-list__secondary" data-stock-audit-balance>'+escapeHtml(stockAuditCurrentBalance(item,edit.auditScope))+'</small>'},
    {key:'auditDifference',label:'Расхождение',render:item=>'<span data-stock-audit-difference>'+escapeHtml(stockAuditDifference(item))+'</span><small class="ui-list__secondary">'+escapeHtml(stockAuditBookBalance(item))+'</small>'},
    ...stockAuditTableColumns(edit),
  ]:[
    ...(!edit?.active&&STOCK_VIEW.itemsSort==='position-asc'?[{key:'drag',label:'',narrow:true,render:item=>edit?.drag
      ?'<span class="list-entry__reorder-handle" data-reorder-handle data-stock-edit-drag="'+escapeHtml(item.itemId)+'" role="button" tabindex="0" aria-label="Переместить '+escapeHtml(item.name)+'"><span aria-hidden="true">⋮⋮</span></span>'
      :''}]:[]),
    {key:'select',label:'',narrow:true,
      header:()=>compactCheck({checked:rows.length>0&&rows.every(item=>selected.has(String(item.itemId))),aria:'Выбрать все позиции таблицы',data:'data-stock-select-all'}),
      render:item=>compactCheck({checked:selected.has(String(item.itemId)),aria:'Выбрать '+item.name,data:'data-stock-item-check="'+escapeHtml(item.itemId)+'"'})},
    ...individual.map(column=>({key:column.key,label:column.label,header:edit?.active?()=>stockEditorColumnHeader(column):column.header,narrow:column.narrow,render:item=>{
      if(edit?.active){
        if(column.key==='netWeight'){
          const content=stockTableContent(stockTablePreview(item,edit));
          return '<span data-stock-calculated="net">'+escapeHtml(stockTableMeasureText(content.net,content.unit))+'</span>';
        }
        // Special purchase/stock read-only cells keep their existing locks.
        if(!['sku','barcode','canConsume','canSell','saleMarkup','saleMarkupMode','contentAmount','consumeUnit'].includes(column.key)){
          const special=stockTableSpecialCell(item,column,edit);if(special!==null)return special;
        }
        return stockTableCellEditor(item,column,edit)??'<span class="stock-inline-readonly">'+escapeHtml(String(column.value(item)??''))+'</span>';
      }
      if(column.key==='sku')return stockTableIdentifiers(item,column,edit,false);
      if(column.key==='classification')return stockTableClassification(item,edit);
      const special=stockTableSpecialCell(item,column,edit);if(special!==null)return special;
      return escapeHtml(String(column.value(item)??''));
    }})),
    ...(edit?.audit?[
      {key:'auditCount',label:'Шт./Уп.',narrow:true,render:item=>stockTableAuditCell(item,'count',edit)},
      {key:'auditWeight',label:'Вес/шт.',narrow:true,render:item=>stockTableAuditCell(item,'amount',edit)},
    ]:[]),
    ...(!edit?.active&&!edit?.audit?[{key:'edit',label:'',narrow:true,render:item=>compactButton({kind:'edit',className:'people-table-edit',data:'data-inventory-item="'+escapeHtml(item.itemId)+'"',aria:'Редактировать '+item.name})}]:[]),
  ];
  const widths={drag:36,select:44,edit:36,position:62,sku:142,name:180,catalogName:240,classification:154,storageLocations:136,receiptUnit:88,packageQuantity:76,grossWeight:118,tareWeight:98,unit:76,consumeQuantity:76,canConsume:84,supplierNames:200,price:108,basePrice:110,salePrice:118,targetStock:120,minStock:120,balance:100,completion:80,auditCount:92,auditWeight:92,auditDifference:144};
  const auditWidths={select:44,name:78,auditDifference:102,auditCount:92,auditWeight:92};
  const width=c=>edit?.auditOnly?(auditWidths[c.key]||widths[c.key]||144):edit?.active?stockEditorColumnWidth(c.key):(widths[c.key]||144);
  const total=tableColumns.reduce((sum,c)=>sum+width(c),0);
  const flexible=edit?.active&&!edit.auditOnly?null:['name','catalogName','supplierNames'].find(key=>tableColumns.some(c=>c.key===key));
  const colgroup='<colgroup>'+tableColumns.map(c=>'<col'+(c.key===flexible?'':' style="width:'+width(c)+'px"')+'>').join('')+'</colgroup>';
  return inventoryTable(rows,tableColumns,'Складские позиции').replace('<table>','<table class="stock-table-fixed'+(edit?.active&&!edit.auditOnly?' stock-field-editor-table':'')+'" style="width:'+(flexible?'max(100%, '+total+'px)':total+'px')+';table-layout:fixed">'+colgroup);
}

// Inventory counting is a mode of the existing stock DataTable, not a
// separate selection form. Both form factors share cells, IDs and validation.
function stockAuditTableColumns(edit){
  return [
    {key:'auditCount',label:'Количество',narrow:true,render:item=>stockTableAuditCell(item,'count',edit)},
    {key:'auditWeight',label:'Масса / объём',header:stockDocumentMeasureHeading,narrow:true,render:item=>stockTableAuditCell(item,'amount',edit)},
  ];
}
function stockAuditDifference(item){
  const facts=item.stocktakeTotals;if(!facts?.observations)return 'Не проверено';
  const surplus=Number(facts.surplus)||0,shortage=Number(facts.shortage)||0,delta=Math.round((surplus-shortage)*1000)/1000;
  const unit=item.unit||'';
  const signed=n=>(n>0?'+':n<0?'−':'')+numberText(Math.abs(n))+' '+unit;
  const quantity=surplus&&shortage?signed(delta)+' ('+signed(surplus)+' / '+signed(-shortage)+')':signed(delta);
  const tubes=Number(facts.containerDiscrepancy)||0;
  return facts.containerObservations>0&&isWeighedInventoryItem(item)?quantity+' · '+(tubes>0?'+':tubes<0?'−':'')+numberText(Math.abs(tubes))+' шт.':quantity;
}
function stockAuditBookBalance(item){
  const facts=item.stocktakeTotals;if(!facts?.observations)return '';
  const booked=Math.round((Number(item.balance)-(Number(facts.surplus)||0)+(Number(facts.shortage)||0))*1000)/1000;
  const quantity=numberText(booked)+' '+(item.unit||'');
  const tubes=facts.containerObservations>0&&isWeighedInventoryItem(item)&&item.containerCount!=null
    ?numberText(Number(item.containerCount)-(Number(facts.containerDiscrepancy)||0))+' шт. · ':'';
  return 'Учёт: '+tubes+quantity;
}
function stockAuditCurrentBalance(item,scope=STOCK_VIEW.storageScope){
  return stocktakeBalanceLabel(item,stockTableBalanceValues(item,scope));
}
function stockAuditMobileRows(rows,selected,edit){
  return mobileCatalogTable(rows,'data-stock-audit-mobile-list',item=>'<div data-stock-audit-row="'+escapeHtml(item.itemId)+'">'+mobileCatalogRow({
    attribute:'data-stock-audit-count-row',
    check:compactCheck({checked:selected.has(String(item.itemId)),aria:'Выбрать '+item.name,data:'data-stock-item-check="'+escapeHtml(item.itemId)+'"'}),
    identity:list({className:'ui-list--dense',items:[{title:item.name,secondary:stockAuditCurrentBalance(item,edit.auditScope)}]}),
    cells:'<div class="inventory-order-mobile-quantity">'+stockTableAuditCell(item,'count',edit)+'</div>'+
      '<div class="inventory-order-mobile-quantity">'+stockTableAuditCell(item,'amount',edit)+'</div>',
  })+(item.stocktakeTotals?.observations?'<div class="stocktake-reconciliation-summary"><span>'+escapeHtml(stockAuditBookBalance(item))+'</span><span data-stock-audit-difference>Расхождение: '+escapeHtml(stockAuditDifference(item))+'</span></div>':'<div class="stocktake-reconciliation-summary"><span data-stock-audit-difference>Не проверено</span></div>')+'</div>');
}
function openStockTableAudit(root,{ids=[],manufacturer='',scope=STOCK_VIEW.storageScope,onSaved=()=>{}}={}){
  // The existing stocktake API adjusts the aggregate warehouse only.
  if(scope!==INVENTORY_TOTAL_SCOPE)return openNotice({title:'Инвентаризация',message:'Инвентаризация доступна для общего склада.'});
  const items=stockOperationItems(inventoryAuditItems(ids.length?[...new Set(ids.map(String))]:inventoryAuditScope({manufacturer})),manufacturer);
  if(!items.length)return openNotice({title:'Инвентаризация',message:'В текущей выборке нет позиций.'});
  const desktop=inventoryDesktop(root),edit=stockTableEditState();
  edit.audit=true;edit.auditOnly=true;edit.auditScope=scope;
  const criteria=inventoryCriterionGroups();
  const grouping=readStockDesktopGrouping(),expanded=new Map();
  const selected=new Set(ids.map(String).filter(id=>items.some(item=>String(item.itemId)===id)));
  const byId=new Map(items.map(item=>[String(item.itemId),item]));
  let sort='position-asc',visible=[],membership=new Map(),reconciling=true,reconcileFailed=false;
  const availableFilters=inventoryAuditFilters(items,manufacturer);
  for(const criterion of stockNestedCriteria(criteria)){
    if(criterion.legacyField)continue;
    const values=[...new Set(items.map(item=>stockGroupValue(item,criterion)).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'ru'));
    if(values.length)availableFilters.push({key:'criterion:'+criterion.id,label:criterion.name,options:[{value:'',label:'Все'},...values.map(value=>({value,label:value}))]});
  }
  const filters=Object.fromEntries(availableFilters.map(({key})=>[key,'']));
  const layer=mountModal(root,modal(
    '<div class="form-grid inventory-stocktake-form"><div class="inventory-order-catalog-controls">'+field({label:'Примечание',name:'stockAuditNote',value:'',data:'data-q-catalog-note'})+'</div>'+
    '<div class="ui-table-totals stock-selection-totals" data-stock-audit-summary><output class="stock-table-selection-count" data-stock-audit-count aria-live="polite"></output><output data-stock-audit-recount aria-live="polite" aria-label="Пересчитанное количество"></output></div>'+
    '<div data-stock-audit-table data-v2-layer-gesture-ignore></div><p class="form-error" role="status" data-stock-audit-status></p></div>'+
    button('Сохранить',{data:'data-stock-audit-save hidden'}),
    {title:'Инвентаризация',variant:'q',surface:'app',className:'inventory-stocktake-q'}));
  if(!layer)return null;
  bindDesktopQStickyCatalog(layer.querySelector('.inventory-stocktake-form'),layer.querySelector('[data-stock-audit-summary]'),{wide:true});
  const host=layer.querySelector('[data-stock-audit-table]'),count=layer.querySelector('[data-stock-audit-count]'),
    status=layer.querySelector('[data-stock-audit-status]'),save=layer.querySelector('[data-stock-audit-save]');
  moveDesktopQTool(save,{compactHeader:true});
  const tools=mountStockDocumentQuery(layer,{desktop,searchData:'data-stock-audit-search',filterData:'data-stock-audit-filter',sortData:'data-stock-audit-sort'});
  const search=tools.querySelector('[data-stock-audit-search]');
  const note=layer.querySelector('[name="stockAuditNote"]');
  const hasDraft=()=>[...edit.auditDrafts.keys()].some(id=>selected.has(id));
  const recount=layer.querySelector('[data-stock-audit-recount]');
  const recountText=ids=>stocktakeCountTotals(ids,selected,edit.auditDrafts).map(([unit,n])=>numberText(n)+' '+unit).join(' · ')||'0';
  const setText=(node,value)=>{if(node&&node.textContent!==value)node.textContent=value;};
  function sync(){
    setText(count,items.length+' / '+selected.size);
    count.setAttribute('aria-label','Всего позиций: '+items.length+'; выбрано: '+selected.size);
    setText(recount,recountText([...byId.keys()]));
    save.hidden=!hasDraft();save.disabled=edit.busy||reconciling||reconcileFailed||!hasDraft();
    setText(save,edit.busy?'Сохранение…':'Сохранить');
    save.setAttribute('aria-busy',String(edit.busy));
    tools.querySelectorAll('input,button').forEach(node=>node.disabled=edit.busy);
    note.disabled=edit.busy||reconciling||reconcileFailed;
    host.querySelectorAll('input,button').forEach(node=>node.disabled=edit.busy||reconciling||reconcileFailed);
    for(const check of host.querySelectorAll('[data-stock-item-check]'))check.checked=selected.has(check.dataset.stockItemCheck);
    for(const check of host.querySelectorAll('[data-stock-group-check],[data-stock-select-all]')){
      const ids=check.matches('[data-stock-select-all]')?visible.map(item=>String(item.itemId)):membership.get(check.dataset.stockGroupCheck)||[];
      const n=ids.filter(id=>selected.has(id)).length;
      check.checked=ids.length>0&&n===ids.length;check.indeterminate=n>0&&n<ids.length;
      if(check.matches('[data-stock-group-check]')){
        const group=check.closest('[data-table-group-level]');
        const counter=group?.querySelector('[data-stock-group-count],:scope > .inventory-editor-heading__controls > .ui-list__secondary');
        const label=ids.length+' поз. / '+recountText(ids);
        setText(counter,label);
        if(counter)counter.title=label;
      }
    }
  }
  const criterionValue=(item,key)=>key.startsWith('criterion:')?stockGroupValue(item,criteria.find(c=>c.id===key.slice(10))):String(item[key]??'').trim();
  function render(){
    const needle=normalizedSearch(search?.value);
    visible=sortItems(items.filter(item=>(!needle||itemSearchText(item).includes(needle))&&availableFilters.every(({key})=>!filters[key]||criterionValue(item,key)===filters[key])),sort,true);
    const rail=host.querySelector('[data-stock-mobile-table-scroll],.ui-data-table'),left=rail?.scrollLeft||0,top=rail?.scrollTop||0;
    host.innerHTML=visible.length?(desktop?stockDesktopItemTable(visible,selected,{},edit):stockAuditMobileRows(visible,selected,edit)):emptyState('Ничего не найдено','Измените поиск или фильтр.');
    // The manufacturer is already the parent Z2; repeat it only from Z1.
    const levels=stockOperationLevels(criteria,manufacturer,stockDisplayLevels(stockNestedCriteria(criteria),grouping));
    const groupItems=visible.map(item=>({...item,manufacturer:manufacturerName(item)}));
    if(desktop){
      membership=applyInventoryTableHierarchy(host,groupItems,levels,expanded,selected,{openAll:true,fullWidthGroup:true});
      const table=host.querySelector('.ui-data-table');if(table){table.scrollLeft=left;table.scrollTop=top;}
    }else{
      const container=host.querySelector('[data-stock-audit-mobile-list]');
      const nodes=new Map([...host.querySelectorAll('[data-stock-audit-row]')].map(node=>[node.dataset.stockAuditRow,node]));
      membership=groupMobileCatalogRows(container,groupItems,levels,{nodes,selected,expanded,criteria,visibleIds:new Set(groupItems.map(item=>item.itemId)),groupAttribute:'data-stock-group-check'});
    }
    sync();
  }
  search?.addEventListener('input',render);
  tools.querySelector('[data-stock-audit-filter]')?.addEventListener('click',event=>openInventoryItemFilters(event.currentTarget,availableFilters,filters,()=>{
    tools.querySelector('[data-stock-audit-filter]').setAttribute('aria-pressed',String(Object.values(filters).some(Boolean)));render();
  }));
  tools.querySelector('[data-stock-audit-sort]')?.addEventListener('click',event=>inventoryDesktopSort(event.currentTarget,stockSortOptions('items'),sort,value=>{sort=value;render();},{
    items:[{label:'По группам',checked:grouping.groupGroups},{label:'По значениям',checked:grouping.groupValues}],
    onChange:(index,checked)=>{grouping[index===0?'groupGroups':'groupValues']=checked;render();},
  }));
  host.addEventListener('change',event=>{
    if(edit.busy)return;
    const check=event.target;
    if(!check.matches('[data-stock-item-check],[data-stock-group-check],[data-stock-select-all]'))return;
    const ids=check.matches('[data-stock-select-all]')?visible.map(item=>String(item.itemId)):
      check.matches('[data-stock-group-check]')?membership.get(check.dataset.stockGroupCheck)||[]:[check.dataset.stockItemCheck];
    ids.forEach(id=>check.checked?selected.add(id):selected.delete(id));sync();
  });
  host.addEventListener('input',event=>{
    if(edit.busy)return;
    const cell=event.target.closest?.('[data-stock-audit-id]'),item=cell&&byId.get(cell.dataset.stockAuditId);
    if(!item||!event.target.matches('input[type="number"]'))return;
    const id=String(item.itemId),kind=cell.dataset.stockAuditKind,row=stockTableAuditSet(edit,item,kind,event.target.value),partner=kind==='count'?'amount':'count';
    const other=[...host.querySelectorAll('[data-stock-audit-id]')].find(node=>node.dataset.stockAuditId===id&&node.dataset.stockAuditKind===partner)?.querySelector('input');
    if(other&&other.value!==row[partner])other.value=row[partner];
    if(edit.auditDrafts.has(id))selected.add(id);
    status.textContent='';sync();
  });
  if(desktop)bindDesktopTableEnter(host,{enabled:()=>!edit.busy,fieldKey:input=>input.closest('[data-stock-audit-kind]')?.dataset.stockAuditKind});
  save.addEventListener('click',async()=>{
    if(edit.busy||reconciling||reconcileFailed||!hasDraft())return;
    const draft={...edit,auditDrafts:new Map([...edit.auditDrafts].filter(([id])=>selected.has(id)))};
    edit.busy=true;status.textContent='';sync();
    try{
      const saved=await stockTableSaveAudit(draft,String(note.value||'').trim());
      if(!saved){
        openNotice({title:'Инвентаризация',message:'Фактические остатки совпадают с учётными. Изменений нет.'});
        return;
      }
      edit.auditDrafts.clear();edit.busy=false;layer.v2Close?.();onSaved();
    }catch(error){
      openNotice({title:error?.name==='InventoryAcknowledgementError'?'Сохранение не подтверждено':'Инвентаризация не сохранена',message:error?.message||'Не удалось сохранить остатки.'});
    }finally{
      edit.busy=false;
      if(layer.isConnected)sync();
    }
  });
  const close=layer.v2Close?.bind(layer);if(close)layer.v2Close=()=>{if(!edit.busy)close();};
  render();notifyContext();
  status.textContent='Сверяем фактические остатки…';
  void reconcileInventoryStocktakeHistory().then(()=>{
    if(!layer.isConnected)return;
    const updated=items.map(item=>getInventoryItem(item.itemId)||item);
    items.splice(0,items.length,...updated);
    byId.clear();for(const item of items)byId.set(String(item.itemId),item);
    reconciling=false;status.textContent='';render();
  }).catch(error=>{
    if(!layer.isConnected)return;
    reconciling=false;reconcileFailed=true;
    status.textContent=error?.message||'Не удалось выполнить сверку. Откройте инвентаризацию повторно.';
    sync();
  });
  return layer;
}

// Drafts are keyed by item ID, not visible row number.
function stockTableAuditCell(item,kind,edit){
  const weighed=isWeighedInventoryItem(item),pieces=['шт.','шт','уп.','уп'].includes(String(item.unit||'').toLocaleLowerCase('ru-RU'));
  const units=stocktakeUnits(item),hint=units[kind];
  if(edit.auditOnly?!hint:(kind==='count'&&!weighed&&!pieces||kind==='amount'&&!weighed&&pieces))return '';
  const id=String(item.itemId),value=edit.auditDrafts.get(id)?.[kind]??'';
  const label=edit.auditOnly?(kind==='amount'&&hint==='г'?'Общий вес, г':'Фактически, '+hint):weighed?(kind==='count'?'Тюбиков, шт.':'Общий вес, г'):'Фактически, '+(item.unit||'');
  const integer=edit.auditOnly?kind==='count'||['шт','уп'].includes(hint):weighed&&kind==='count';
  return '<div class="stock-inline-cell" data-stock-audit-id="'+escapeHtml(id)+'" data-stock-audit-kind="'+kind+'">'+field({
    name:'stock-audit-'+kind+'-'+id,value,type:'number',min:'0',step:integer?'1':'0.001',placeholder:edit.auditOnly?hint:'',
    inputmode:integer?'numeric':'decimal',data:'aria-label="'+escapeHtml(label+': '+item.name)+'"'
  })+'</div>';
}
function stockTableAuditSet(edit,item,kind,value){
  const id=String(item.itemId),row=edit.auditDrafts.get(id)||{item:{...item},count:'',amount:''};
  row[kind]=String(value??'');
  // Dedicated stocktake never fabricates a companion value. Clearing the
  // only entered zero must leave a genuinely blank observation.
  if(!edit.auditOnly&&isWeighedInventoryItem(item)){
    const partner=kind==='count'?'amount':'count';
    if(row[kind].trim()&&Number(row[kind])===0)row[partner]='0';
    else if(row[partner]==='0'&&Number(row[kind])>0)row[partner]='';
  }
  if(row.count.trim()||row.amount.trim())edit.auditDrafts.set(id,row);else edit.auditDrafts.delete(id);
  return row;
}
function inventoryStocktakeLine(item,measurement,expected,beforeTubes){
  const diff=Math.round((measurement.actual-expected)*1000)/1000;
  const hasPhysicalCount=measurement.containers!==undefined;
  // Even an exact match is an observed checkpoint for later backdated facts.
  return {itemId:item.itemId,quantity:diff,expectedQuantity:expected,actualQuantity:measurement.actual,
    ...(hasPhysicalCount?{expectedContainerCount:beforeTubes,actualContainerCount:measurement.containers}:{}),
    ...(measurement.note?{note:measurement.note}:{})};
}
function stockTablePlanAudit(edit,items,updates=[]){
  if(!edit.auditDrafts.size)return [];
  if((edit.auditScope??STOCK_VIEW.storageScope)!==INVENTORY_TOTAL_SCOPE)throw new Error('Инвентаризация доступна для общего склада.');
  const current=new Map(items.map(item=>[String(item.itemId),item]));
  const patches=new Map(updates.map(row=>[String(row.itemId),row.patch])),lines=[];
  for(const [id,draft] of edit.auditDrafts){
    const item=draft.item,fresh=current.get(id);
    const expected=Number(item.balance)||0,before=item.containerCount==null?null:Number(item.containerCount);
    const weighed=isWeighedInventoryItem(item);
    const physicalAudit=weighed||(edit.auditOnly&&(stocktakeUnits(item).amount==='г'||item.containerCount!=null));
    if(!fresh||Number(fresh.balance||0)!==expected||String(fresh.unit??'')!==String(item.unit??'')
      ||isWeighedInventoryItem(fresh)!==weighed||(edit.auditOnly&&JSON.stringify([fresh.receiptUnit,fresh.consumeUnit,fresh.conversionRules,fresh.nominalQuantity,fresh.packageQuantity,fresh.tareWeight])!==JSON.stringify([item.receiptUnit,item.consumeUnit,item.conversionRules,item.nominalQuantity,item.packageQuantity,item.tareWeight]))||(physicalAudit&&(!Object.prototype.hasOwnProperty.call(fresh,'containerCount')
      ||String(fresh.tareWeight??'')!==String(item.tareWeight??'')||String(fresh.packageQuantity??'')!==String(item.packageQuantity??'')
      ||(fresh.containerCount==null?null:Number(fresh.containerCount))!==before)))
      throw new Error('Остаток или параметры изменились: '+item.name+'. Проверьте данные заново.');
    const data=new Map([['auditTubes-0',draft.count],['auditGross-0',draft.amount],['auditActual-0',draft.count||draft.amount]]);
    let measurement;
    try{measurement=edit.auditOnly?stocktakeMeasure({...fresh,...patches.get(id)},draft):inventoryAuditMeasure({...fresh,...patches.get(id)},0,data);}catch(error){throw new Error(item.name+': '+error.message);}
    if(!measurement)continue;
    const line=inventoryStocktakeLine(item,measurement,expected,before);
    if(line)lines.push(line);
  }
  return lines;
}
async function stockTableSaveAudit(edit,note='Инвентаризация фактических остатков'){
  if(!edit.auditDrafts.size)return false;
  const token=getInventorySupplierAuthToken();await loadInventory();
  if(token!==getInventorySupplierAuthToken())throw new Error('Сеанс изменился.');
  const lines=stockTablePlanAudit(edit,getInventoryItems());
  if(lines.length)await createInventoryMovement({kind:'ADJUSTMENT',sourceType:'inventory-count',note,lines});
  if(token!==getInventorySupplierAuthToken())throw new Error('Сеанс изменился.');
  edit.auditDrafts.clear();
  return lines.length>0;
}
function stockTableCommonFields(items,edit){
  const available=[...stockTableClassificationGroups().map(group=>({key:'criterion:'+group.id,label:group.name})),...stockDesktopColumns().filter(column=>column.key.startsWith('criterion:')||['receiptUnit','packageQuantity','tareWeight','consumeQuantity','price','minStock','targetStock'].includes(column.key)),
    {key:'grossMass',label:'Масса брутто'},{key:'consumeUnit',label:'Ед. расхода'},{key:'canConsume',label:'Расход'},{key:'canSell',label:'Продажа'},{key:'saleMarkup',label:'Наценка'},{key:'saleMarkupMode',label:'Ед. наценки'}];
  return available.filter(column=>{
    const metas=items.map(item=>stockTableField(item,column.key,inventoryCriterionGroups(),stockTableDraftContext(item,edit.changes.get(String(item.itemId)))));
    return metas.every(Boolean)&&new Set(metas.map(meta=>meta.commonUnit||'')).size===1;
  });
}
function openStockSelectionDropdown(anchor){
  const sheet=document.createElement('div'), scoped=new AbortController();
  sheet.className='ui-selector stock-selection-menu';
  sheet.dataset.stockSelectionMenu='';
  const deleteColor=getComputedStyle(anchor).getPropertyValue('--ui-delete-foreground').trim();
  if(deleteColor)sheet.style.setProperty('--ui-delete-foreground',deleteColor);
  sheet.setAttribute('role','group');
  sheet.setAttribute('aria-label','Действия с выбранными позициями');
  const native=typeof sheet.showPopover==='function';
  if(native)sheet.setAttribute('popover','manual');
  document.body.append(sheet);
  if(native)sheet.showPopover();
  anchor.setAttribute('aria-expanded','true');
  const close=({focus=true,force=false}={})=>{
    if(!sheet.isConnected||!force&&sheet.getAttribute('aria-busy')==='true')return;
    scoped.abort();
    sheet.remove();
    anchor.setAttribute('aria-expanded','false');
    if(focus&&anchor.isConnected&&!anchor.hidden)anchor.focus({preventScroll:true});
  };
  const fit=()=>{
    if(!anchor.isConnected||anchor.hidden){close({focus:false});return;}
    const r=anchor.getBoundingClientRect(),viewport=window.visualViewport;
    const minX=(viewport?.offsetLeft||0)+8,minY=(viewport?.offsetTop||0)+8;
    const maxX=(viewport?.offsetLeft||0)+(viewport?.width||window.innerWidth)-8;
    const maxY=(viewport?.offsetTop||0)+(viewport?.height||window.innerHeight)-8;
    const width=Math.min(300,maxX-minX);
    const below=maxY-r.bottom-6,above=r.top-minY-6;
    const useTop=below<160&&above>below;
    sheet.style.width=width+'px';
    sheet.style.left=Math.max(minX,Math.min(r.right-width,maxX-width))+'px';
    sheet.style.maxHeight=Math.max(0,useTop?above:below)+'px';
    sheet.style.top=(useTop?Math.max(minY,r.top-6-sheet.offsetHeight):Math.max(minY,r.bottom+6))+'px';
  };
  document.addEventListener('pointerdown',event=>{
    if(!sheet.contains(event.target)&&!anchor.contains(event.target))close({focus:false});
  },{capture:true,signal:scoped.signal});
  document.addEventListener('keydown',event=>{
    if(event.key==='Escape'){event.preventDefault();event.stopPropagation();close();}
  },{capture:true,signal:scoped.signal});
  window.addEventListener('resize',fit,{signal:scoped.signal});
  window.visualViewport?.addEventListener('resize',fit,{signal:scoped.signal});
  window.visualViewport?.addEventListener('scroll',fit,{signal:scoped.signal});
  const show=(inner,{focus=true}={})=>{
    sheet.innerHTML=inner+'<p class="form-error" data-stock-selection-error role="alert"></p>';
    fit();
    if(focus)sheet.querySelector('button')?.focus({preventScroll:true});
  };
  const error=message=>{const target=sheet.querySelector('[data-stock-selection-error]');if(target)target.textContent=message;fit();};
  return {sheet,show,error,close};
}

function isStockSelectionConnectionError(error){
  return error?.name==='AbortError'||error?.name==='TimeoutError'||
    /^(?:Load failed|Failed to fetch|NetworkError\b)/i.test(String(error?.message??''));
}
function stockSelectionChoice(label,data,{critical=false}={}){
  return '<button type="button" class="ui-selector__option'+(critical?' stock-selection-delete':'')+'" '+data+'>'+
    '<span class="ui-selector__option-main"><span class="ui-selector__option-label">'+escapeHtml(label)+'</span></span></button>';
}

function stockSelectionCommonFields(items,edit){
  const fields=stockTableCommonFields(items,edit);
  const unique=[...new Map(fields.map(field=>[field.key,field])).values()];
  if(items.some(item=>!String(item.barcode||'').trim()&&item.supplierOffers?.some(offer=>String(offer.offerId)===String(item.primaryOfferId)&&offer.catalogItemId)))
    unique.push({key:'linkedBarcode',label:'Штрихкод из каталога'});
  return unique;
}

function stockListMarkup(manufacturer, query = '', rowsProvider = null, expanded = new Map(), selected = new Set(), desktop = false, columns = {}, edit = null, grouping = {groupGroups:true,groupValues:true}) {
  const needle = normalizedSearch(query);
  // Z2 always belongs to its manufacturer. Filtering/searching removes only
  // the nested disclosure presentation, never the manufacturer boundary.
  const flat = !grouping.groupGroups&&!grouping.groupValues || Boolean(needle) || hasStockFilters(STOCK_VIEW.itemsFilters);
  const group = typeof rowsProvider === 'function'
    ? rowsProvider() : getInventoryItems().filter(item => manufacturerName(item) === manufacturer);
  const classificationGroups = getInventoryClassificationGroups();
  const storageLocations = getInventoryStorageLocations();
  const items = sortItems(group.filter(item => {
    if (!matchesType(item, STOCK_VIEW.itemsType, desktop)
      || !matchesStockFilters(item, STOCK_VIEW.itemsFilters, classificationGroups, storageLocations,{exactType:desktop})) return false;
    return !needle || itemSearchText(item).includes(needle);
  }), STOCK_VIEW.itemsSort, desktop);
  if (!items.length) return emptyState('Ничего не найдено', 'Измените поиск или фильтр.');
  if(!desktop&&edit?.active)return stockMobileItemTable(items,selected,edit);

  const itemRow = item => {
    const supplier=stockSupplierState(item);
    const completion=inventoryItemCompletion(item);
    return {
      indicatorColor:supplier.color,
      indicatorLabel:supplier.description,
      secondaryAccessory:stockCompletionMarkup(item),
      title: `${Number(item.position) > 0 ? `${item.position} · ` : ''}${item.name}`,
      secondary: [item.sku, ...(flat ? [productTypeText(item)] : [])].filter(Boolean).join(' · '),
      right: stockMobileViewValues(item),
      interactive: !edit?.active,
      data: `data-inventory-item="${escapeHtml(item.itemId)}"`,
      aria: `Открыть ${item.name}. ${supplier.label}. ${completion.complete ? 'Карточка заполнена' : 'Карточка заполнена на ' + completion.percentage + ' процентов'}`,
    };
  };
  // The compact selector is a sibling of the clickable stock row, never a
  // child of its button. Checking an item does not open its Q overview.
  const itemList = rows => desktop && rows.length ? stockDesktopItemTable(rows,selected,columns,edit) : rows.map(item =>
    '<div class="inventory-counterparty-product-row"'+(edit?.drag?' data-reorder-id="'+escapeHtml(item.itemId)+'"':'')+'>' +
      compactCheck({
        checked:selected.has(String(item.itemId)),
        aria:'Выбрать складскую единицу ' + item.name,
        data:'data-stock-item-check="' + escapeHtml(item.itemId) + '"',
      }) +
      list({className:'ui-list--dense',items:[itemRow(item)]}) +
      (edit?.drag?'<span class="list-entry__reorder-handle" data-reorder-handle role="button" tabindex="0" aria-label="Переместить '+escapeHtml(item.name)+'"><span aria-hidden="true">⋮⋮</span></span>':'')+
    '</div>'
  ).join('');
  if (desktop) return itemList(items);
  const mobileRows=rows=>rows.length?'<div class="list-entries" data-stock-mobile-position-list>'+itemList(rows)+'</div>':'';
  if (flat) return '<div class="list-entries inventory-stock-category-sequence">' +
    mobileRows(items) + '</div>';
  const nestedCriteria = stockDisplayLevels(stockNestedCriteria(inventoryCriterionGroups()),grouping);
  const tree = stockGroupTree(items, nestedCriteria);
  // The shared disclosure owns the appearance; only a named value becomes
  // a folder. An empty assignment skips that level altogether.
  const disclosure = (label, content, key, nested = false, reorderId = '', rows = [], autoOpen = false, level = '', color = '') =>
    catalogDisclosure(label, content, nested, rows.length,
      compactCheck({
        checked: rows.length > 0 && rows.every(item => selected.has(String(item.itemId))),
        aria: 'Выбрать все позиции группы ' + label,
        data: 'data-stock-group-check="' + escapeHtml(key) + '"',
      }), reorderId, level, color).replace('<details>',
      '<details data-stock-disclosure="' + escapeHtml(key) + '"' +
      (needle || (expanded.has(key) ? expanded.get(key) : autoOpen) ? ' open' : '') + '>');
  const render = (node, depth = 0) => {
    const children = sortedStockChildren(node, nestedCriteria);
    // Direct products count as a visible sibling. A group with an ungrouped
    // product beside it starts collapsed, while the direct product stays open.
    const sole = children.length === 1 && node.direct.length === 0;
    const folders = children.map(child => {
      return disclosure(child.value, render(child, depth + 1),child.key,
        depth > 0, '', child.items, sole, stockCriterionLevel(child.group,nestedCriteria),stockCriterionColor(child.group));
    }).join('');
    return folders + mobileRows(node.direct);
  };
  return '<div class="list-entries inventory-stock-category-sequence">' +
    render(tree) + '</div>';
}

// Desktop shares the DDS native table disclosure presentation. The existing
// stock criteria tree still owns membership, configured order and item identity.
function stockDesktopGroupingKey(){
  const profile=getProfile(),id=profile.platformAccountId||profile.id;
  return id?'professional.inventory.grouping.v1:'+id:'';
}
function readStockDesktopGrouping(){
  try{
    const key=stockDesktopGroupingKey(),value=key?JSON.parse(localStorage.getItem(key)||'null'):null;
    if(typeof value?.groupGroups==='boolean'&&typeof value.groupValues==='boolean')return {groupGroups:value.groupGroups,groupValues:value.groupValues};
    if(typeof value?.grouped==='boolean')return {groupGroups:value.grouped,groupValues:value.grouped};
  }catch{}
  return {groupGroups:true,groupValues:true};
}
function saveStockDesktopGrouping(state){
  try{const key=stockDesktopGroupingKey();if(key)localStorage.setItem(key,JSON.stringify(state));}catch{}
}
function stockDisplayLevels(levels,grouping){
  return levels.filter((_level,index)=>index===0?grouping.groupGroups:grouping.groupValues);
}
function applyStockTableHierarchy(host,items,levels,expanded,selected){
  return applyInventoryTableHierarchy(host,items,levels,expanded,selected);
}

function stockSortOptions(level) {
  if (level === 'manufacturers') {
    return [
      { value: 'name-asc', label: 'Название А—Я' },
      { value: 'name-desc', label: 'Название Я—А' },
      { value: 'count-desc', label: 'Больше позиций сначала' },
      { value: 'count-asc', label: 'Меньше позиций сначала' },
    ];
  }
  return [
    { value: 'position-asc', label: 'По порядку' },
    { value: 'name-asc', label: 'Название А—Я' },
    { value: 'name-desc', label: 'Название Я—А' },
    { value: 'balance-desc', label: 'Остаток: больше сначала' },
    { value: 'balance-asc', label: 'Остаток: меньше сначала' },
    ...['sku','barcode','category','type','unit','price','minStock','targetStock','packageQuantity','grossWeight','tareWeight'].flatMap((key,i)=>['asc','desc'].map(dir=>({value:key+'-'+dir,label:['Артикул','Штрихкод','Группа','Значение','Единица','Цена','Критический остаток','Желаемый остаток','Упаковка','Брутто','Тара'][i]+(dir==='asc'?': по возрастанию':': по убыванию')}))),
  ];
}

function openStockControls(trigger, level, manufacturer, onChange, mode = 'sort', rowsProvider = null, grouping = null, view = STOCK_VIEW) {
  const desktop=inventoryDesktop(trigger);
  const sortKey = level === 'manufacturers' ? 'manufacturersSort' : 'itemsSort';
  const isFilter = level === 'items' && mode === 'filter';
  const currentItems = typeof rowsProvider === 'function' ? rowsProvider()
    : getInventoryItems().filter(item =>
      !manufacturer || manufacturerName(item) === manufacturer);
  const presence = [
    { value: STOCK_FILLED, label: 'Заполнено' },
    { value: STOCK_EMPTY, label: 'Не заполнено' },
  ];
  const presenceOptions = [{ value: '', label: 'Все' }, ...presence];
  const options = (label, extract) => [
    { value: '', label },
    ...presence,
    ...stockFilterOptions(currentItems, extract).map(value => ({ value, label: value })),
  ];
  const supplierValues = item => stockSupplierNames(item);
  let applied = { ...view.itemsFilters };
  let draft = { ...applied };
  const fields = isFilter ? [
    select({label:'Значение', name:'inventoryType', value:draft.type,
      options:[...stockTypeOptions(manufacturer,desktop).slice(0, 1), ...presence,
        ...stockTypeOptions(manufacturer,desktop).slice(1)]}),
    select({label:'Группа', name:'inventoryFilterCategory', value:draft.category,
      options:options('Все группы', item=>item.category)}),
    select({label:'Группа', name:'inventoryFilterGroup', value:draft.group,
      options: [{ value: '', label: 'Все группы' }, ...classificationOptions().slice(1)] }),
    select({label:'Место хранения', name:'inventoryFilterLocation', value:draft.location,
      options:[{value:'',label:'Без ограничения'}, ...presence,
        ...getInventoryStorageLocations().filter(place => !place.archivedAt)
          .map(place => ({ value: place.locationId, label: place.name })),
        ...stockFilterOptions(currentItems, item => item.location)
          .filter(value => !getInventoryStorageLocations().some(place =>
            place.name === value || place.locationId === value))
          .map(value => ({ value, label: value }))]}),
    select({label:'Единица', name:'inventoryFilterUnit', value:draft.unit,
      options:options('Все единицы', item=>item.unit)}),
    select({label:'Использование', name:'inventoryFilterUsage', value:draft.usage, options:[
      {value:'',label:'Любое'}, {value:'consume',label:'Расход'},
      {value:'sale',label:'Продажа'}, {value:'both',label:'Расход и продажа'},
      {value:'track',label:'Только учёт'},
    ]}),
    select({label:'Поставщик', name:'inventoryFilterSupplier', value:draft.supplier,
      options:options('Все поставщики', supplierValues)}),
    select({label:'Наличие', name:'inventoryFilterAvailability', value:draft.availability, options:[
      {value:'',label:'Любое'}, {value:'zero',label:'Нет на складе'},
      {value:'positive',label:'Есть на складе'},
      {value:'minimum',label:'На минимуме / ниже'},
      {value:'target',label:'На цели / ниже'},
    ]}),
    select({label:'Цена', name:'inventoryFilterPrice', value:draft.price, options:[
      {value:'',label:'Все'}, {value:'known',label:'Заполнено'},
      {value:'missing',label:'Не заполнено'},
    ]}),
    select({label:'Тара', name:'inventoryFilterTare', value:draft.tare, options:[
      {value:'',label:'Все'}, {value:'known',label:'Заполнено'},
      {value:'missing',label:'Не заполнено'},
    ]}),
    select({label:'Наименование', name:'inventoryFilterName', value:draft.name, options:presenceOptions}),
    select({label:'Артикул', name:'inventoryFilterSku', value:draft.sku, options:presenceOptions}),
    select({label:'Штрихкод', name:'inventoryFilterBarcode', value:draft.barcode, options:presenceOptions}),
    select({label:'Порядковый №', name:'inventoryFilterPosition', value:draft.position, options:presenceOptions}),
    select({label:'Минимум', name:'inventoryFilterMinStock', value:draft.minStock, options:presenceOptions}),
    select({label:'Цель', name:'inventoryFilterTargetStock', value:draft.targetStock, options:presenceOptions}),
    select({label:'Упаковка', name:'inventoryFilterPackageQuantity', value:draft.packageQuantity, options:presenceOptions}),
    select({label:'Брутто, г', name:'inventoryFilterGrossWeight', value:draft.grossWeight, options:presenceOptions}),
  ].join('') : '';
  if(mode==='sort'){
    inventoryDesktopSort(trigger,stockSortOptions(level),view[sortKey],value=>{if(view===STOCK_VIEW)saveInventorySortMode(sortKey,value);else view[sortKey]=value;onChange?.();},grouping?{
      items:[{label:'По группам',checked:grouping.groupGroups,data:'data-stock-group-groups',aria:'Группировать по группам'},
        {label:'По значениям',checked:grouping.groupValues,data:'data-stock-group-values',aria:'Группировать по значениям'}],
      onChange:(index,checked)=>{grouping[index===0?'groupGroups':'groupValues']=checked;if(view===STOCK_VIEW)saveStockDesktopGrouping(grouping);onChange?.();}
    }:null);
    return;
  }
  if (!isFilter) return;
  const content = '<div data-inventory-stock-controls><div class="form-grid">' + fields
    + '<div class="modal-actions" data-inventory-stock-filter-actions hidden>'
    + button('Применить', {data:'data-inventory-stock-filter-action'})
    + '</div></div></div>';
  const modalRoot = mountModal(trigger, modal(content, {
    title:'Фильтр', variant:'x', surface:'app', className:'people-action-popup people-filter-popup',
  }));
  if (!modalRoot) return;
  const action = modalRoot.querySelector('[data-inventory-stock-filter-action]');
  const actions = modalRoot.querySelector('[data-inventory-stock-filter-actions]');
  const formKeys = Object.keys(emptyStockFilters());
  const inputName = key => key === 'type' ? 'inventoryType'
    : 'inventoryFilter' + key.charAt(0).toUpperCase() + key.slice(1);
  const readDraft = () => Object.fromEntries(formKeys.map(key => [
    key, String(modalRoot.querySelector('[name="' + inputName(key) + '"]')?.value ?? ''),
  ]));
  const syncAction = () => {
    const dirty = JSON.stringify(draft) !== JSON.stringify(applied);
    const reset = !dirty && hasStockFilters(applied);
    actions.hidden = !dirty && !reset;
    action.textContent = dirty ? 'Применить' : 'Сбросить';
    action.classList.toggle('ui-button--secondary', reset);
  };
  const onInput = event => {
    if (!formKeys.some(key => event.target?.name === inputName(key))) return;
    draft = readDraft();
    syncAction();
  };
  modalRoot.addEventListener('change',onInput);
  modalRoot.addEventListener('input',onInput);
  action.addEventListener('click',() => {
    const dirty = JSON.stringify(draft) !== JSON.stringify(applied);
    applied = dirty ? { ...draft } : emptyStockFilters();
    view.itemsFilters = { ...applied };
    view.itemsType = applied.type;
    onChange?.();
    modalRoot.v2Close?.();
  });
  syncAction();
}
// Read-only stock selection shares Stock search, filters, order and grouping.
export function createStockSelectionControls({root,manufacturer,items,levels,onChange}){
  const view={itemsFilters:emptyStockFilters(),itemsType:'',itemsSort:STOCK_VIEW.itemsSort};
  const grouping=readStockDesktopGrouping();
  const desktop=inventoryDesktop(root);
  return {
    visible(query){
      const needle=normalizedSearch(query);
      return sortItems(items.filter(item=>
        matchesType(item,view.itemsType,desktop)&&
        matchesStockFilters(item,view.itemsFilters,getInventoryClassificationGroups(),getInventoryStorageLocations(),{exactType:desktop})&&
        (!needle||itemSearchText(item).includes(needle))
      ),view.itemsSort,desktop);
    },
    levels:()=>stockDisplayLevels(levels,grouping),
    filtered:()=>hasStockFilters(view.itemsFilters),
    filter:anchor=>openStockControls(anchor,'items',manufacturer,onChange,'filter',()=>items,grouping,view),
    sort:anchor=>openStockControls(anchor,'items',manufacturer,onChange,'sort',()=>items,grouping,view),
  };
}
function openManufacturerStock(root, manufacturer, groupContext = null) {
  // Each visit to a physical shelf opens in the explicit numerical order.
  // A remembered name/price filter must not silently replace shelf sequence.
  saveInventorySortMode('itemsSort', 'position-asc');
  STOCK_VIEW.itemsType = '';
  STOCK_VIEW.itemsFilters = emptyStockFilters();
  const rowsProvider = groupContext
    ? () => buildStockCatalogGroups(
      groupContext.itemsForView?.() || getInventoryItems(),groupContext.criteria)
      .find(entry => entry.name === manufacturer)?.items || []
    : null;
  const expandedStockGroups = new Map();
  const desktopGrouping=readStockDesktopGrouping();
  const desktopColumns=readStockDesktopColumns();
  const tableEdit=stockTableEditState();
  const actualManufacturer=manufacturer===EMPTY_MANUFACTURER?'':manufacturer;
  // One selection drives both actions; no separate stock mutation owner.
  const selectedStockItems = new Set();
  const desktop=inventoryDesktop(root);
  const markup = `
    ${context(manufacturer)}
    <div class="ui-table-totals stock-selection-totals"><output class="stock-table-selection-count" data-stock-selected-count aria-label="Всего позиций: 0; выбрано: 0" aria-live="polite">0 / 0</output></div>
    <div data-inventory-company-list${desktop?' data-inventory-desktop-table':''}>${stockListMarkup(manufacturer, '', rowsProvider, expandedStockGroups, selectedStockItems, desktop, desktopColumns, null, desktopGrouping)}</div>`;
  const layer = mountV2ZLayer(root, v2ZLayer(markup, { className: 'inventory-manufacturer-z' }), { stack: true });
  if (!layer) return;
  const infoMarkup=compactButton({kind:'info',data:'data-stock-indicators-info title="Индикаторы" aria-haspopup="dialog"',aria:'Информация об индикаторах'});
  const editorMarkup=inlineEditorActionMarkup('data-stock-selected-action');
  const searchRow = desktop?inventoryDesktopHeader(layer,manufacturer,stockSearchField('', 'data-inventory-company-search'),[
    {kind:'filter',data:'data-inventory-company-filter',aria:'Фильтр'},
    {kind:'sort',data:'data-inventory-company-sort',aria:'Сортировка'},
    {markup:editorMarkup},
    ...(stockOperationChoices().length?[{label:OPERATIONS_MENU_ICON,className:'v2-desktop-tool-icon',data:'data-stock-operations',aria:'Действия',popup:true}]:[]),
    {label:ADD_ICON,variant:'primary',className:'v2-desktop-tool-primary',data:'data-inventory-add-item',aria:'Добавить позицию'},
  ]):setV2ZHeaderRows(layer, ['<div class="ui-header-action-stack stock-selection-toolbar"><div class="ui-header-actions stock-selection-square-row">'+infoMarkup+editorMarkup+
      (stockOperationChoices().length?button(OPERATIONS_MENU_ICON,{variant:'secondary',data:'data-stock-operations aria-haspopup="dialog"',aria:'Действия'}):'')+
      button(ADD_ICON,{data:'data-inventory-add-item',aria:'Добавить позицию'})+'</div><div class="ui-header-query">'+
      stockSearchField('', 'data-inventory-company-search')+
      compactButton({kind:'filter',data:'data-inventory-company-filter',aria:'Фильтр'})+
      compactButton({kind:'sort',data:'data-inventory-company-sort',aria:'Сортировка'})+'</div></div>'])[0];
  if(desktop){
    const accessory=layer.querySelector(':scope > [data-v2-z-header] > [data-h-title-row] > [data-h-accessory]');
    if(accessory)accessory.innerHTML=infoMarkup;
  }
  layer.querySelector('[data-stock-indicators-info]')?.addEventListener('click',stockIndicatorsInfo);
  const searchInput = searchRow?.querySelector('[data-inventory-company-search]') || null;

  const listHost = layer.querySelector('[data-inventory-company-list]');
  const selectedCount = ()=>layer.querySelector('[data-stock-selected-count]');
  const bulkButton=searchRow?.querySelector('[data-stock-selected-action]');
  let selectionMenu=null;
  const addButton=searchRow?.querySelector('[data-inventory-add-item]');
  const operationsButton=searchRow?.querySelector('[data-stock-operations]');
  const syncStockActions=()=>{
    const state=stockTableActionState(tableEdit,selectedStockItems.size);
    syncInlineEditorAction(bulkButton,{active:tableEdit.active,dirty:state.showSave,selected:state.showApply,busy:tableEdit.busy,actionAttribute:'data-stock-table-save'});
    listHost?.querySelectorAll('[data-stock-item-check],[data-stock-group-check],[data-stock-select-all]').forEach(check=>{check.disabled=state.selectionLocked;});
  };
  const syncTableEdit=()=>{
    {syncInlineDirtyCells(listHost,tableEdit.changes,{selector:'[data-stock-inline-key]',identity:cell=>({id:cell.dataset.stockInlineId,field:cell.dataset.stockInlineKey}),dirtyAttribute:'data-stock-mobile-dirty'});}
    syncStockActions();
    if(addButton)addButton.disabled=tableEdit.active||tableEdit.busy||stockTableAuditDirty(tableEdit);
    if(operationsButton)operationsButton.disabled=tableEdit.active||tableEdit.busy||stockTableDirty(tableEdit)||stockTableAuditDirty(tableEdit);

    if(searchInput)searchInput.disabled=tableEdit.busy;
    searchRow?.querySelectorAll('[data-inventory-company-columns],[data-inventory-company-filter],[data-inventory-company-sort]').forEach(control=>control.disabled=tableEdit.busy);
    if(listHost)listHost.inert=tableEdit.busy;
    listHost?.querySelectorAll('[data-stock-edit-drag]').forEach(handle=>{handle.hidden=stockTableAuditDirty(tableEdit);});
    listHost?.querySelectorAll('.stock-inline-cell input,.stock-inline-cell button,.stock-inline-cell select').forEach(control=>control.disabled=tableEdit.busy);
  };
  let desktopMembership=new Map();
  const groupRows=check=>(desktop||tableEdit.active)
    ? [...(listHost?.querySelectorAll('[data-stock-item-check]')||[])].filter(row=>(desktopMembership.get(check.dataset.stockGroupCheck)||[]).includes(String(row.dataset.stockItemCheck)))
    : [...(check.closest('.inventory-editor-panel')?.querySelectorAll('[data-stock-item-check]')||[])];
  const syncGroupChecks = () => {
    // Parent categories include all nested types. Partial selections
    // remain distinct from fully selected groups.
    listHost?.querySelectorAll('[data-stock-group-check]').forEach(check => {
      const rows = groupRows(check);
      const chosen = rows.filter(row => selectedStockItems.has(String(row.dataset.stockItemCheck))).length;
      check.checked = rows.length > 0 && chosen === rows.length;
      check.indeterminate = chosen > 0 && chosen < rows.length;
    });
    const all=listHost?.querySelector('[data-stock-select-all]');
    if(all){
      const rows=[...listHost.querySelectorAll('[data-stock-item-check]')];
      const chosen=rows.filter(row=>selectedStockItems.has(String(row.dataset.stockItemCheck))).length;
      all.checked=rows.length>0&&chosen===rows.length;
      all.indeterminate=chosen>0&&chosen<rows.length;
    }
  };
  const syncSelected = () => {
    for (const id of selectedStockItems) if (!getInventoryItem(id)) selectedStockItems.delete(id);
    const counter=selectedCount();
    if(counter){
      const all=rowsProvider?.()||getInventoryItems().filter(item=>manufacturerName(item)===manufacturer);
      const total=new Set(all.map(item=>String(item.itemId))).size;
      counter.textContent=total+' / '+selectedStockItems.size;
      counter.setAttribute('aria-label','Всего позиций: '+total+'; выбрано: '+selectedStockItems.size);
    }
    syncStockActions();
  };
  const openSelection=anchor=>{
    if(selectionMenu?.sheet.isConnected){selectionMenu.close();return;}
    const state=stockTableActionState(tableEdit,selectedStockItems.size);
    if(state.selectionLocked||!state.showApply)return;
    const ids=[...selectedStockItems],items=ids.map(getInventoryItem);
    if(items.some(item=>!item))return;
    const menu=selectionMenu=openStockSelectionDropdown(anchor);
    const commonFields=stockSelectionCommonFields(items,tableEdit);
    const back=stockSelectionChoice('Назад','data-stock-selection-back');
    const backToFields=stockSelectionChoice('Назад','data-stock-selection-back-fields');
    const chosenAtOpen=()=>ids.length===selectedStockItems.size&&ids.every(id=>selectedStockItems.has(id));
    const setBusy=value=>{
      tableEdit.busy=value;
      menu.sheet.setAttribute('aria-busy',String(value));
      menu.sheet.querySelectorAll('button,input').forEach(control=>control.disabled=value);
      syncTableEdit();
    };
    const persist=async(key,value)=>{
      if(tableEdit.busy||!chosenAtOpen())return;
      setBusy(true);menu.error('');
      try{
        const token=getInventorySupplierAuthToken(),criteria=inventoryCriterionGroups();
        const draft=stockTableEditState();
        if(key==='linkedBarcode'){
          const {loadLinkedSupplierBarcodes}=await import('./counterparties.js');
          const linked=await loadLinkedSupplierBarcodes(items);
          for(const [id,barcode] of linked){
            if(ids.includes(id)&&!String(items.find(item=>String(item.itemId)===id)?.barcode||'').trim()&&barcode)
              stockTableSetEdit(draft,id,'barcode','',barcode);
          }
          if(!stockTableDirty(draft))throw Error('Для выбранных позиций нет новых штрихкодов.');
        }else for(const item of items){
          const meta=stockTableField(item,key,criteria,stockTableDraftContext(item));
          if(!meta)throw Error('Характеристика больше недоступна.');
          if(meta.options&&!meta.options.some(option=>option.value===value))throw Error('Значение недоступно для одной из позиций.');
          stockTableSetEdit(draft,String(item.itemId),key,meta.value,value);
        }
        await loadInventory();
        if(token!==getInventorySupplierAuthToken())throw Error('Сеанс изменился.');
        const plan=stockTablePrepareSave(draft,getInventoryItems(),inventoryCriterionGroups(),actualManufacturer);
        // Group classification on the same existing Core transaction.
        // Custom criteria and dependent stock fields use the stock card owner.
        if(plan.updates.length&&!plan.order&&plan.updates.length<=100&&plan.updates.every(({patch})=>
          Object.keys(patch).every(field=>['category','productType','barcode','canConsume','canSell'].includes(field)))){
          await updateInventoryItemsBatch(plan.updates);
          await loadInventory();
          if(token!==getInventorySupplierAuthToken())throw Error('Сеанс изменился.');
          if(plan.updates.some(({itemId,patch})=>!getInventoryItem(itemId)||Object.entries(patch).some(([field,val])=>
            String(getInventoryItem(itemId)?.[field]??'')!==String(val??''))))
            throw Error('Не удалось подтвердить изменения выбранных позиций.');
        }else if(stockTableDirty(draft)){
          try{await stockTableSave(draft,actualManufacturer,{plan,token});}
          catch(error){
            if(!isStockSelectionConnectionError(error)||token!==getInventorySupplierAuthToken())throw error;
            // A lost response does not imply a failed write. Reload the cards
            // and plan only the changes still missing before retrying once.
            await loadInventory();
            if(token!==getInventorySupplierAuthToken())throw Error('Сеанс изменился.');
            for(const {itemId,patch} of plan.updates)
              if(!stockTablePatchMismatch(getInventoryItem(itemId),patch))draft.changes.delete(itemId);
            if(stockTableDirty(draft))await stockTableSave(draft,actualManufacturer,{token});
          }
        }
        menu.close({focus:false,force:true});
      }catch(error){menu.error(isStockSelectionConnectionError(error)?'Связь прервалась. Проверьте значения и повторите.':error?.message||'Не удалось изменить позиции.');}
      finally{if(layer.isConnected){setBusy(false);renderList();}}
    };
    const actions=()=>menu.show(
      stockSelectionChoice('Изменить характеристику','data-stock-selection-edit')+
      stockSelectionChoice('Удалить','data-stock-selection-delete',{critical:true}));
    const fields=()=>menu.show(back+(commonFields.length?commonFields.map((field,index)=>
      stockSelectionChoice(field.label,'data-stock-selection-field="'+index+'"')).join(''):'<p>Нет общей характеристики.</p>'));
    const optionsFor=({key,label})=>{
      const metas=items.map(item=>stockTableField(item,key,inventoryCriterionGroups(),stockTableDraftContext(item)));
      const meta=metas[0];
      if(meta?.options){
        const values=meta.options.filter(option=>option.value&&metas.every(row=>row?.options?.some(entry=>entry.value===option.value)));
        menu.show(backToFields+(values.length?values.map((entry,index)=>stockSelectionChoice(entry.label,'data-stock-selection-value="'+index+'"')).join(''):'<p>Нет общего значения.</p>'));
        menu.sheet.querySelectorAll('[data-stock-selection-value]').forEach(control=>control.addEventListener('click',()=>
          void persist(key,values[Number(control.dataset.stockSelectionValue)].value)));
      }else if(meta){
        menu.show(backToFields+'<form class="input-action-row" data-stock-selection-number>'+field({label:meta.commonUnit?label+', '+meta.commonUnit:label,
          name:'stockSelectionValue',type:'number',step:meta.kind==='integer'?'1':'any',
          inputmode:meta.kind==='integer'?'numeric':'decimal',required:true})+
          button('Применить',{type:'submit',className:'ui-button--content-width'})+'</form>');
        menu.sheet.querySelector('form')?.addEventListener('submit',event=>{
          event.preventDefault();
          void persist(key,String(new FormData(event.currentTarget).get('stockSelectionValue')??''));
        });
      }
    };
    menu.sheet.addEventListener('click',async event=>{
      const control=event.target.closest('button');
      if(!control||tableEdit.busy)return;
      if(control.hasAttribute('data-stock-selection-back'))return actions();
      if(control.hasAttribute('data-stock-selection-edit')||control.hasAttribute('data-stock-selection-back-fields'))return fields();
      if(control.hasAttribute('data-stock-selection-field')){
        const selectedField=commonFields[Number(control.dataset.stockSelectionField)];
        if(selectedField?.key==='linkedBarcode')return void persist(selectedField.key,'');
        if(selectedField)return optionsFor(selectedField);
      }
      if(control.hasAttribute('data-stock-selection-delete')){
        const safe=items.filter(item=>Math.abs(Number(item.balance)||0)<0.000001&&
          !(item.locationBalances||[]).some(row=>Math.abs(Number(row.balance)||0)>0.000001)&&
          !((Number(item.containerCount)||0)>0)&&
          !(item.locationContainerCounts||[]).some(row=>Number(row.containers)!==0));
        if(!safe.length)return menu.error('У этих позиций есть остатки. Сначала спишите или переместите их.');
        menu.sheet.stockDeleteIds=safe.map(item=>String(item.itemId));
        menu.show(back+'<p>Удалить '+safe.length+' поз.?'+
          (ids.length>safe.length?' Позиции с остатками останутся.':'')+' История сохранится.</p>'+
          stockSelectionChoice('Удалить','data-stock-selection-confirm-delete',{critical:true}));
      }
      if(control.hasAttribute('data-stock-selection-confirm-delete')&&chosenAtOpen()){
        setBusy(true);menu.error('');
        try{
          await archiveSelectedInventoryItems(menu.sheet.stockDeleteIds);
          menu.sheet.stockDeleteIds.forEach(id=>selectedStockItems.delete(id));
          menu.close({focus:false,force:true});
        }catch(error){menu.error(error?.message||'Не удалось удалить выбранные позиции.');}
        finally{if(layer.isConnected){setBusy(false);renderList();}}
      }
    });
    actions();
  };
  const openStockEditor=anchor=>{
    if(tableEdit.busy||(!tableEdit.active&&stockTableAuditDirty(tableEdit)))return;
    if(tableEdit.active){
      if(!stockTableDirty(tableEdit)&&!stockTableAuditDirty(tableEdit)){tableEdit.active=false;delete tableEdit.mobileFields;renderList();}
      else if(desktop)openStockDesktopColumns(anchor,desktopColumns,renderList,tableEdit,renderList);
      return;
    }
    if(desktop)openStockDesktopColumns(anchor,desktopColumns,renderList,tableEdit,()=>{tableEdit.active=true;renderList();});
    else openStockMobileEditor(anchor,rowsProvider?.()||getInventoryItems().filter(item=>manufacturerName(item)===manufacturer),tableEdit,renderList);
  };
  operationsButton?.addEventListener('click',event=>{
    if(tableEdit.active||tableEdit.busy||stockTableDirty(tableEdit)||stockTableAuditDirty(tableEdit))return;
    openStockOperations(event.currentTarget,layer,renderList,{ids:[...selectedStockItems],manufacturer});
  });


  let disposeTableReorder=()=>{};
  // Resolve only exact persisted catalog links, without writing stock data or
  // rebuilding the table when the read completes. One request per counterparty.
  const pendingCatalogBarcodes=new Set();
  const refreshCatalogBarcodes=items=>{
    const token=getInventorySupplierAuthToken();
    const pending=items.filter(item=>{
      const key=stockTableCatalogLinkKey(item);
      return key&&!String(item.barcode??'').trim()&&!stockTableLinkedBarcode(item,tableEdit)&&!tableEdit.catalogBarcodes.has(key)&&!pendingCatalogBarcodes.has(key);
    });
    if(!pending.length)return;
    const keys=new Map(pending.map(item=>[String(item.itemId),stockTableCatalogLinkKey(item)]));
    for(const key of keys.values())pendingCatalogBarcodes.add(key);
    void import('./counterparties.js').then(({loadLinkedSupplierBarcodes})=>loadLinkedSupplierBarcodes(pending)).then(values=>{
      if(!layer.isConnected||token!==getInventorySupplierAuthToken())return;
      for(const [id,key] of keys){
        const item=getInventoryItem(id);if(!item||stockTableCatalogLinkKey(item)!==key)continue;
        tableEdit.catalogBarcodes.set(key,values.get(id)||'');
      }
      listHost?.querySelectorAll('[data-stock-catalog-barcode]').forEach(node=>{
        const value=tableEdit.catalogBarcodes.get(node.dataset.stockCatalogBarcode);
        if(value)node.textContent=value;
      });
    }).catch(error=>console.warn('Inventory catalog barcode read failed',error)).finally(()=>{
      for(const key of keys.values())pendingCatalogBarcodes.delete(key);
    });
  };
  const renderList = () => {
    disposeTableReorder();
    tableEdit.drag=!tableEdit.active&&!tableEdit.busy&&!stockTableAuditDirty(tableEdit)&&STOCK_VIEW.itemsSort==='position-asc';
    tableEdit.grouped=(desktop||tableEdit.active)&&(desktopGrouping.groupGroups||desktopGrouping.groupValues);
    syncSelected();
    const query = searchInput?.value || '';
    const criteria = inventoryCriterionGroups();
    const nestedCriteria = stockDisplayLevels(stockNestedCriteria(criteria),desktopGrouping);
    const allRows = rowsProvider?.() || getInventoryItems().filter(item=>manufacturerName(item)===manufacturer);
    const previousRail=listHost?.querySelector('[data-stock-mobile-table-scroll]');
    const previousLeft=previousRail?.scrollLeft||0,previousTop=previousRail?.scrollTop||0;
    if (listHost) listHost.innerHTML = stockListMarkup(
      manufacturer, query, rowsProvider, expandedStockGroups, selectedStockItems,
      desktop, desktopColumns,tableEdit,desktopGrouping);
    if(desktop||tableEdit.active){
      // Group actual values; filtering still limits membership to table rows.
      desktopMembership=(desktopGrouping.groupGroups||desktopGrouping.groupValues)&&(desktop||(!query.trim()&&!hasStockFilters(STOCK_VIEW.itemsFilters)))
        ? applyStockTableHierarchy(listHost,sortItems(allRows,STOCK_VIEW.itemsSort,true),nestedCriteria,expandedStockGroups,selectedStockItems)
        : new Map();
      if(desktop&&!tableEdit.active&&stockColumnEnabled({key:'sku',default:true},desktopColumns))refreshCatalogBarcodes(allRows);
    }
    if(tableEdit.active){
      if(!desktop)syncMobileInlineTableScroll(listHost,previousLeft,previousTop);
      syncGroupChecks();syncTableEdit();return;
    }
    if(tableEdit.drag){
      const bindOrder=(body,selector)=>{
        const original=[...body.querySelectorAll(selector)].map(row=>row.dataset.reorderId);
        const initialOrder=stockTableOrder(getInventoryItems(),actualManufacturer);
        const groupKey=id=>JSON.stringify(stockGroupPath(getInventoryItem(id),nestedCriteria).map(({group,valueId})=>[group.id,valueId]));
        return initV2ListReorder(body,{selector,onReorder:async (ids,move)=>{
          if(tableEdit.busy||tableEdit.active||stockTableAuditDirty(tableEdit))throw new Error('Сначала сохраните введённые данные.');
          const token=getInventorySupplierAuthToken();
          tableEdit.busy=true;syncTableEdit();
          try{
            await loadInventory();
            if(token!==getInventorySupplierAuthToken())throw new Error('Сеанс изменился.');
            const current=stockTableOrder(getInventoryItems(),actualManufacturer);
            if(JSON.stringify(current)!==JSON.stringify(initialOrder))throw new Error('Порядок позиций изменился. Повторите перестановку.');
            const next=stockTableInsertOrder(current,ids,original,(desktopGrouping.groupGroups||desktopGrouping.groupValues)?groupKey:null,move);
            if(JSON.stringify(next)!==JSON.stringify(current))
              await reorderInventoryItemsBatch([{manufacturer:actualManufacturer,itemIds:next}]);
            if(token!==getInventorySupplierAuthToken())throw new Error('Сеанс изменился.');
          }finally{tableEdit.busy=false;if(layer.isConnected)renderList();}
        },onError:error=>{if(layer.isConnected)renderList();openNotice({title:'Порядок позиций',message:error?.message||'Не удалось переместить строку.'});}});
      };
      if(desktop){
        const body=listHost?.querySelector('tbody');
        if(body){
          body.classList.add('list-entries');
          body.querySelectorAll('[data-stock-edit-drag]').forEach(handle=>{handle.closest('tr').dataset.reorderId=handle.dataset.stockEditDrag;});
          disposeTableReorder=bindOrder(body,'tr[data-reorder-id]:not([hidden])');
        }
      }else{
        const disposers=[...(listHost?.querySelectorAll('[data-stock-mobile-position-list]')||[])].map(body=>bindOrder(body,'[data-reorder-id]'));
        disposeTableReorder=()=>disposers.forEach(dispose=>dispose());
      }
    }
    syncTableEdit();
    if(!desktop){
      listHost?.querySelectorAll('[data-stock-item-check]').forEach(check=>
        check.addEventListener('change',()=>{
          const id=String(check.dataset.stockItemCheck);
          if(check.checked)selectedStockItems.add(id);
          else selectedStockItems.delete(id);
          syncSelected();
          syncGroupChecks();
        }));
      listHost?.querySelectorAll('[data-stock-group-check]').forEach(check =>
        check.addEventListener('change', () => {
          const rows = groupRows(check);
          rows.forEach(row => {
            const id = String(row.dataset.stockItemCheck);
            if (check.checked) selectedStockItems.add(id);
            else selectedStockItems.delete(id);
            row.checked = check.checked;
          });
          syncSelected();
          syncGroupChecks();
        }));
    }
    syncGroupChecks();
    if(!tableEdit.active)bindInventoryTableRows(listHost,'[data-inventory-item]',control=>{
      const itemId=control.dataset.inventoryItem;
      openInventoryProductOverview(itemId,{
        stockScope:STOCK_VIEW.storageScope,
        edit:(onSaved,scope)=>openItemEditor(root,itemId,{},onSaved,scope),
        onChanged:renderList,
      });
    });
    // Only an intentional summary click changes the remembered state.
    // Native initial <details open> toggle events must not override the
    // default rule when a formerly single group later gains siblings.
    listHost?.querySelectorAll('[data-stock-disclosure]').forEach(details =>
      details.querySelector(':scope > summary')?.addEventListener('click', () => {
        if (!details.isConnected || (searchInput?.value || '').trim()) return;
        expandedStockGroups.set(details.dataset.stockDisclosure, !details.open);
      }));
  };

  // One delegated selection handler survives all table redraws, including
  // grouping, column changes and search. Selection does not redraw the table.
  listHost?.addEventListener('change',event=>{
    if(stockTableActionState(tableEdit,selectedStockItems.size).selectionLocked||(!desktop&&!tableEdit.active))return;
    const check=event.target;
    if(!check?.matches?.('input[type="checkbox"]')||check.disabled)return;
    if(check.hasAttribute('data-stock-item-check')){
      const id=String(check.dataset.stockItemCheck);
      if(check.checked)selectedStockItems.add(id);else selectedStockItems.delete(id);
    }else if(check.hasAttribute('data-stock-group-check')||check.hasAttribute('data-stock-select-all')){
      const rows=check.hasAttribute('data-stock-select-all')?[...listHost.querySelectorAll('[data-stock-item-check]')]:groupRows(check);
      for(const row of rows){
        const id=String(row.dataset.stockItemCheck);
        if(check.checked)selectedStockItems.add(id);else selectedStockItems.delete(id);
        row.checked=check.checked;
      }
    }else return;
    syncSelected();syncGroupChecks();
  },true);
  const onTableInput=event=>{
    if(tableEdit.busy)return;
    const auditCell=event.target?.closest?.('[data-stock-audit-id]');
    if(auditCell&&tableEdit.audit&&event.target.matches('input[type="number"]')){
      const item=getInventoryItem(auditCell.dataset.stockAuditId);if(!item)return;
      const kind=auditCell.dataset.stockAuditKind,row=stockTableAuditSet(tableEdit,item,kind,event.target.value);
      const partner=kind==='count'?'amount':'count';
      const other=[...listHost.querySelectorAll('[data-stock-audit-id]')].find(cell=>cell.dataset.stockAuditId===String(item.itemId)&&cell.dataset.stockAuditKind===partner)?.querySelector('input');
      if(other&&other.value!==row[partner])other.value=row[partner];
      syncTableEdit();return;
    }
    if(!tableEdit.active)return;
    const control=event.target;
    if(!control?.matches?.('input,textarea,select'))return;
    const cell=control.closest('[data-stock-inline-key]');if(!cell)return;
    const id=cell.dataset.stockInlineId,key=cell.dataset.stockInlineKey,item=getInventoryItem(id);
    const meta=item&&stockTableField(item,key,inventoryCriterionGroups(),stockTableDraftContext(item,tableEdit.changes.get(id)));if(!meta)return;
    const value=meta.kind==='boolean'?String(control.checked):control.value;
    stockTableSetEdit(tableEdit,id,key,meta.value,value);
    if(key==='position'&&stockTableDirty(tableEdit))tableEdit.originalOrder??=stockTableOrder(getInventoryItems(),actualManufacturer);
    if(!stockTableDirty(tableEdit))tableEdit.originalOrder=null;
    if(event.type==='change'&&['receiptUnit','consumeUnit','canSell','canConsume','saleMarkupMode'].includes(key)){
      // A quantity expressed in the previous unit must never be reused as a
      // quantity in the new unit. Keep other independent draft values.
      const draft=tableEdit.changes.get(id),context=stockTableDraftContext(item,draft);
      if(key==='consumeUnit'||key==='receiptUnit'){
        draft?.delete('contentAmount');draft?.delete('tareWeight');
      }
      for(const field of ['packageQuantity','contentAmount','tareWeight','consumeUnit','saleMarkup','saleMarkupMode'])if(draft?.has(field)&&!stockTableField(item,field,inventoryCriterionGroups(),context))draft.delete(field);
      if(draft&&!draft.size)tableEdit.changes.delete(id);
      renderList();return;
    }
    const preview=stockTablePreview(item,tableEdit),row=cell.closest('tr,.inventory-counterparty-product-row');
    const net=row?.querySelector('[data-stock-calculated="net"]'),cost=row?.querySelector('[data-stock-calculated="cost"]'),pack=row?.querySelector('[data-stock-calculated="pack"]');
    const content=stockTableContent(preview),replacement=stockTableReplacementUnitCost(preview);
    if(net)net.textContent=stockTableMeasureText(content.net,content.unit);
    if(pack)pack.textContent=stockTableMeasureText(content.net,'шт.');
    if(cost)cost.textContent=replacement?stockTableMoney(replacement.value)+'/'+replacement.unit:'';
    syncTableEdit();
  };
  listHost?.addEventListener('input',onTableInput);listHost?.addEventListener('change',onTableInput);
  if(desktop)bindDesktopTableEnter(listHost,{
    enabled:()=>!tableEdit.busy&&(tableEdit.active||tableEdit.audit),
    fieldKey:input=>input.closest('[data-stock-inline-key]')?.dataset.stockInlineKey
      ??input.closest('[data-stock-audit-kind]')?.dataset.stockAuditKind,
  });
  listHost?.addEventListener('click',async event=>{
    const control=event.target.closest?.('[data-stock-associate]');
    if(!control||!tableEdit.active||tableEdit.busy)return;
    const id=String(control.dataset.stockAssociate),draft=tableEdit.changes.get(id);
    if(['sku','catalogName','price','receiptUnit','packageQuantity','consumeUnit','contentAmount','tareWeight','saleMarkup','saleMarkupMode','canSell'].some(key=>draft?.has(key)))return openNotice({title:'Контрагент',message:'Сохраните изменения этой позиции перед привязкой контрагента.'});
    const token=getInventorySupplierAuthToken();
    try{
      const {openSupplierAssociation}=await import('./counterparties.js');
      if(!layer.isConnected||token!==getInventorySupplierAuthToken())return;
      await openSupplierAssociation(id,()=>{if(layer.isConnected&&token===getInventorySupplierAuthToken()){tableEdit.catalogBarcodes.clear();renderList();}},control);
    }catch(error){openNotice({title:'Контрагент',message:error?.message||'Не удалось открыть выбор.'});}
  });
  bulkButton?.addEventListener('click',async event=>{
    if(tableEdit.busy)return;
    const mode=bulkButton.dataset.inlineEditorMode;
    if(mode==='edit'){openStockEditor(event.currentTarget);return;}
    if(mode==='apply'){openSelection(event.currentTarget);return;}
    tableEdit.busy=true;syncTableEdit();
    try{
      if(stockTableDirty(tableEdit)){
        const token=getInventorySupplierAuthToken();await loadInventory();
        if(token!==getInventorySupplierAuthToken())throw new Error('Сеанс изменился.');
        const items=getInventoryItems(),plan=stockTablePrepareSave(tableEdit,items,inventoryCriterionGroups(),actualManufacturer);
        stockTablePlanAudit(tableEdit,items,plan.updates);
        await stockTableSave(tableEdit,actualManufacturer,{plan,token});
      }
      if(stockTableAuditDirty(tableEdit))await stockTableSaveAudit(tableEdit);
      tableEdit.active=false;delete tableEdit.mobileFields;tableEdit.originalOrder=null;
    }
    catch(error){openNotice({title:'Не удалось сохранить',message:error?.message||'Проверьте изменения.'});}
    finally{tableEdit.busy=false;if(layer.isConnected)renderList();}
  });
  searchInput?.addEventListener('input', renderList);
  searchRow?.querySelector('[data-inventory-company-filter]')?.addEventListener('click',event=>openStockControls(event.currentTarget,'items',manufacturer,renderList,'filter',rowsProvider));
  searchRow?.querySelector('[data-inventory-company-sort]')?.addEventListener('click',event=>openStockControls(event.currentTarget,'items',manufacturer,renderList,'sort',rowsProvider,desktopGrouping));
  (searchRow?.querySelector('[data-inventory-add-item]')||layer.querySelector('[data-inventory-add-item]'))?.addEventListener('click', event => {
    if(tableEdit.active||tableEdit.busy||stockTableAuditDirty(tableEdit))return;
    const first=groupContext?.criteria?.[0];
    const value=first?.values?.find(entry=>entry.name===manufacturer);
    const defaults=first?.legacyField
      ? { [first.legacyField]:value?.name || '' }
      : first && value ? { criteriaValues:{[first.id]:value.id} }
      : { manufacturer:manufacturer===EMPTY_MANUFACTURER?'':manufacturer };
    openStockCreateOptions(root,renderList,defaults,event.currentTarget,manufacturer);
  });
  const closeManufacturer=layer.v2Close?.bind(layer);
  if(closeManufacturer)layer.v2Close=()=>{if(tableEdit.busy)return;selectionMenu?.close({focus:false});closeManufacturer();};
  renderList();
  notifyContext();
}

function movementDocumentCheck(movement,selected){
  return compactCheck({checked:selected.has(movement.movementId),
    data:'data-movement-document-check="'+escapeHtml(movement.movementId)+'"',
    aria:'Выбрать документ: '+movementDesktopOperation(movement)+' '+movementMoment(movement.occurredAt)});
}
function movementJournalMarkup(documents,filtered,selected) {
  if (!documents.length) return filtered?emptyState('Движений не найдено','Измените поиск или фильтр.'):emptyState('Движений пока нет', 'Добавьте операцию через +.');
  return v2ListEntries(documents.map(movement => {
    const operation=movementDesktopOperation(movement),status=movementDesktopStatus(movement);
    const {date,time}=shortDateTimeParts(movement.occurredAt||'');
    return v2ListEntry({
      title: [operation,status].filter(Boolean).join(' · '),
      subtitle: [[movement.display.code,movement.display.name].filter(Boolean).join(' · '),
        movement.notes,`${movement.lines.length} поз.`].filter(Boolean).join(' · '),
      rightTop: date,
      rightBottom: time,
      initial: '',
      interactive: false,
      mainAction: {data:`data-inventory-movement="${escapeHtml(movement.movementId)}"`,aria:`Открыть движение ${operation}`},
      selectionControl: movementDocumentCheck(movement,selected),
    });
  }));
}

// Show the saved recipe only when its whole quantity vector agrees with
// the net ledger consumption for this procedure. Never use service templates.
function movementRecipeGroups(movement, record) {
  if (movement.kind !== 'CONSUMPTION' || movement.sourceType !== 'record-consumption' || record?.consumablesPosted !== true) return null;
  const recordId = movementDisplayRecordId(movement);
  const procedureId = String(movement.procedureKey || '');
  if (!recordId || !procedureId || String(record.id) !== recordId) return null;
  const templates = (Array.isArray(record.consumableTemplates) ? record.consumableTemplates : []).filter(row => String(row.procedureId) === procedureId);
  if (templates.length !== 1 || !Array.isArray(templates[0].groups)) return null;
  // Only unit aliases and intrinsic metric conversions are safe historically.
  // Packaging / density / current inventory conversion rules may have changed.
  const unit = value => {
    const raw = String(value || '').trim().toLocaleLowerCase('ru-RU');
    const aliases = [['г','гр','гр.','грамм','граммы'],['мл','миллилитр','миллилитры'],
      ['шт.','шт','штука','штуки'],['уп.','уп','упаковка','упаковки','пачка','пачки'],
      ['кг','килограмм','килограммы'],['л','литр','литры'],['м','метр','метры'],
      ['см','сантиметр','сантиметры'],['м²','кв.м','кв. м'],['пара','пары','пар'],
      ['компл.','комплект','комплекты']];
    return aliases.find(values => values.includes(raw))?.[0] || '';
  };
  const metric = {'кг>г':1000,'г>кг':0.001,'л>мл':1000,'мл>л':0.001,'м>см':100,'см>м':0.01};
  const source = new Map(), expected = new Map();
  for (const line of movement.lines || []) {
    const id = String(line.itemId || ''), qty = Number(line.quantity);
    if (!id || source.has(id) || line.direction !== 'OUT' || !(qty > 0) || !Number.isFinite(qty) || !unit(line.unit)) return null;
    source.set(id, line);
  }
  const groups = [];
  for (const group of templates[0].groups) {
    if (!Array.isArray(group.items)) return null;
    const rows = [];
    for (const entry of group.items) {
      const id = String(entry.itemId || ''), line = source.get(id);
      const from = unit(entry.unit), to = unit(line?.unit);
      const factor = from && to ? (from === to ? 1 : metric[from + '>' + to]) : null;
      const qty = Math.round(Number(entry.quantity) * factor * 1000) / 1000;
      if (!line || !factor || !(qty > 0) || !Number.isFinite(qty)) return null;
      expected.set(id, (expected.get(id) || 0) + qty);
      rows.push({...line, quantity: qty});
    }
    if (rows.length) groups.push({name:String(group.name || '').trim(),level:'group',rows});
  }
  if (!groups.some(group => group.name) || source.size !== expected.size ||
      [...source].some(([id,line]) => !expected.has(id) || Math.abs(Number(line.quantity) - expected.get(id)) > 0.000001)) return null;
  return groups;
}

// Only the view is grouped: independent movements and all ledger writes remain intact.
function isRecordConsumptionMovement(movement) {
  return ['CONSUMPTION','CORRECTION'].includes(movement.kind)&&movement.sourceType==='record-consumption'&&Boolean(movementDisplayRecordId(movement));
}
function isRecordConsumptionDocument(movement) {
  return movement.kind==='CONSUMPTION'&&isRecordConsumptionMovement(movement);
}
function netRecordConsumptionLines(members) {
  const net=new Map();
  for(const movement of members)for(const line of movement.lines||[]){
    const id=String(line.itemId??''),qty=Number(line.quantity);
    if(!id||!(qty>0)||!Number.isFinite(qty)||!['OUT','IN'].includes(line.direction))continue;
    const rawUnit=line.unit||getInventoryItem(id)?.unit||'';
    const unit=canonicalInventoryUnit(rawUnit)||String(rawUnit).trim();
    const key=JSON.stringify([id,unit]);
    const entry=net.get(key)||{quantity:0,line:null,unit};
    entry.quantity+=(line.direction==='OUT'?1:-1)*Math.round(qty*1000);
    if(!entry.line&&line.direction==='OUT')entry.line=line;
    net.set(key,entry);
  }
  return [...net.values()].filter(entry=>entry.line&&entry.quantity>0)
    .map(({line,quantity,unit})=>({...line,quantity:quantity/1000,direction:'OUT',unit}));
}
function movementDocumentGroups(members,record,people,procedures,orders) {
  if(!members.length||!isRecordConsumptionMovement(members[0]))return null;
  const byProcedure=new Map();
  for(const movement of members){
    const key=String(movement.procedureKey||'');
    if(!byProcedure.has(key))byProcedure.set(key,[]);
    byProcedure.get(key).push(movement);
  }
  const result=[];
  // Prefer the visit's procedure order; retain unknown/deleted procedures.
  const order=(record?.procedures||[]).map(row=>String(row.id));
  const keys=[...new Set([...order,...byProcedure.keys()])].filter(key=>byProcedure.has(key));
  for(const key of keys){
    const group=byProcedure.get(key);
    const lines=netRecordConsumptionLines(group);
    if(!lines.length)continue;
    const original=group.find(isRecordConsumptionDocument);
    const recipe=original?movementRecipeGroups({...original,lines},record):null;
    const name=movementDisplayContext(original||group[0],people,procedures,record,orders).procedure||'Без процедуры';
    result.push({name,level:'system',rows:recipe?recipe.filter(section=>!section.name).flatMap(section=>section.rows):lines,children:recipe?recipe.filter(section=>section.name):[]});
  }
  return result;
}
function movementGroupRows(group) {
  return [...(group.rows||[]),...(group.children||[]).flatMap(movementGroupRows)];
}
// A warehouse transfer has two ledger legs, but one visible product position.
// Collapse only exact matching pairs; incomplete/irregular history stays intact.
function movementTransferPositions(movement) {
  if(movement.kind!=='TRANSFER')return null;
  const byItem=new Map();
  for(const line of movement.lines||[]){
    const id=String(line.itemId||'');
    if(!id||!['OUT','IN'].includes(line.direction)||!(Number(line.quantity)>0)||!Number.isFinite(Number(line.quantity)))return null;
    if(!byItem.has(id))byItem.set(id,[]);
    byItem.get(id).push(line);
  }
  if(!byItem.size)return null;
  const rows=[];let route='';
  for(const pair of byItem.values()){
    const out=pair.find(row=>row.direction==='OUT'),incoming=pair.find(row=>row.direction==='IN');
    if(pair.length!==2||!out||!incoming||Number(out.quantity)!==Number(incoming.quantity)||String(out.unit||'')!==String(incoming.unit||''))return null;
    const from=String(out.storageLocationId||'primary'),to=String(incoming.storageLocationId||'primary');
    const key=JSON.stringify([from,to]);
    if(from===to||route&&route!==key)return null;
    route=key;rows.push(out);
  }
  return {rows,route};
}
// Old automatic restoration emitted one document per technical batch without
// a common operation ID. The owner confirmed same-run grouping for this history.
// Only its exact machine note, same route/minute and disjoint items qualify.
// Ordinary transfers never use the time heuristic.
function legacyTransferBatchKey(movement,positions) {
  const note=String(movement.note||'').trim();
  if(!positions||movement.sourceType!=='inventory-storage-transfer'||
     !/^Восстановление исходного склада «[^»]+» из карточек товаров$/.test(note))return '';
  const stamp=Date.parse(movement.occurredAt);
  return Number.isFinite(stamp)?JSON.stringify([note,positions.route,Math.floor(stamp/60000)]):'';
}
function movementStockGroups(lines,items,criteria) {
  const byId=new Map(items.map(item=>[String(item.itemId),item]));
  const levels=[stockRootCriterion(criteria),...stockNestedCriteria(criteria)];
  const decorated=lines.map(line=>({...byId.get(String(line.itemId)),movementLine:line}));
  const tree=stockGroupTree(decorated,levels);
  const children=node=>sortedStockChildren(node,levels).map(child=>({
    name:child.value,level:stockCriterionLevel(child.group,levels),color:stockCriterionColor(child.group),rows:child.direct.map(item=>item.movementLine),children:children(child),
  }));
  const groups=children(tree);
  if(!groups.length)return null;
  if(tree.direct.length)groups.push({name:'Без группы',rows:tree.direct.map(item=>item.movementLine),children:[]});
  return groups;
}
// Reuse the stock hierarchy only when a discrepancy group actually branches.
// A shared manufacturer/category/type path is not a useful extra folder.
function movementAuditStockGroups(lines,items,criteria) {
  return movementAuditGroups(lines).map(group=>{
    let children=movementStockGroups(group.rows,items,criteria);
    if(!children)return group;
    while(children.length===1&&!children[0].rows.length&&children[0].children.length)
      children=children[0].children;
    if(children.length<2)return group;
    return {...group,rows:[],children};
  });
}
function movementGroupNames(group) {
  return [group.name,...(group.children||[]).flatMap(movementGroupNames)];
}
function desktopMovementDocuments(movements,records,people,procedures,orders,items=getInventoryItems(),criteria=inventoryCriterionGroups()) {
  const documents=[],byRecord=new Map(),legacy=new Map();
  for(const m of movements){
    const id=movementDisplayRecordId(m);
    if(isRecordConsumptionMovement(m)){
      if(!byRecord.has(id)){
        const document={base:null,members:[]};byRecord.set(id,document);documents.push(document);
      }
      const document=byRecord.get(id);
      document.members.push(m);
      if(!document.base&&isRecordConsumptionDocument(m))document.base=m;
      continue;
    }
    const positions=movementTransferPositions(m),key=legacyTransferBatchKey(m,positions);
    if(key){
      if(!legacy.has(key))legacy.set(key,[]);
      legacy.get(key).push({movement:m,positions});
    }else documents.push({...m,members:[m]});
  }
  for(const batch of legacy.values()){
    const ids=batch.flatMap(entry=>entry.positions.rows.map(line=>String(line.itemId)));
    if(new Set(ids).size!==ids.length){
      for(const entry of batch)documents.push({...entry.movement,members:[entry.movement]});
    }else{
      const members=batch.map(entry=>entry.movement);
      documents.push({...members[0],members});
    }
  }
  return documents.flatMap(entry=>{
    if(entry.base===null)return [];
    const m=entry.base?{...entry.base,members:entry.members}:entry;
    const record=records.get(movementDisplayRecordId(m));
    const transfers=m.kind==='TRANSFER'?m.members.map(movementTransferPositions):[];
    const paired=transfers.length>0&&transfers.every(Boolean);
    const raw=paired?transfers.flatMap(entry=>entry.rows):m.members.flatMap(member=>member.lines||[]);
    const recipe=movementDocumentGroups(m.members,record,people,procedures,orders);
    if(recipe&&!recipe.length)return [];
    const classified=!recipe&&(['RECEIPT','TRANSFER'].includes(m.kind))&&raw.length>1;
    const groups=recipe||(m.kind==='ADJUSTMENT'?movementAuditStockGroups(raw,items,criteria):(classified?movementStockGroups(raw,items,criteria):null));
    const display=movementDisplayContext(m,people,procedures,record,orders);
    const lines=groups?groups.flatMap(movementGroupRows):raw;
    const notes=[...new Set(m.members.filter(member=>!recipe||isRecordConsumptionDocument(member)).map(movementDesktopNote).filter(Boolean))].join(' · ');
    return [{...m,display,groups,lines,notes,pairedTransfer:paired,stockGrouped:Boolean(!recipe&&groups)}];
  });
}

function currentMovementDocuments(){
  const records=new Map(getRecordRows().map(record=>[String(record.id),record]));
  return desktopMovementDocuments(getInventoryMovements(),records,getAllPeople(),getProcedures(),getInventoryOrders());
}
function workingMovementDocuments(){
  // Internal allocations still change location balances and are included in
  // the period export. They are not business documents in the working journal.
  return currentMovementDocuments().filter(document=>document.kind!=='TRANSFER');
}
function movementCanCorrect(movement){
  const physicalAudit=movement.kind==='ADJUSTMENT'&&movement.lines?.some(line=>line.actualContainerCount!=null||line.expectedQuantity!=null&&line.actualQuantity!=null);
  return !isRecordConsumptionMovement(movement)&&!physicalAudit&&!['TRANSFER','SUPPLIER_RETURN'].includes(movement.kind)&&movement.sourceType!=='inventory-purchase-order'&&!(movement.lines||[]).some(line=>(line.storageLocationId||'primary')!=='primary');
}

// One shared table, nested disclosure rows, one count per heading.
// Keep the existing Stock/DDS triangle and group/value palette.
function applyMovementRecipeHierarchy(host, groups, {stockGrouped=false}={}) {
  return applyNestedTableHierarchy(host,groups,{
    openGroup:(_group,ancestors)=>!stockGrouped&&ancestors.length===0,
    groupStyle:group=>group.color?stockColorStyle(group.color):'',
    countAttribute:'data-movement-group-count',
  });
}

export function openMovementDetails(root, movementId) {
  const movement = getInventoryMovement(movementId);
  if (!movement) return;
  const document=currentMovementDocuments().find(row=>row.members.some(member=>member.movementId===movementId));
  if(!document)return;
  const desktop=inventoryDesktop(root),canCorrect=movementCanCorrect(document);
  const status=movementDesktopStatus(document),note=document.notes;
  const display=document.display,lines=document.lines;
  const usage=movement.kind==='WRITE_OFF'&&!/supplier.return|purchase.order/i.test(String(movement.sourceType||''))?
    unmeasuredUsageCounts(getRecords(),getInventoryMovements(),{untilDay:movement.occurredAt,throughMovementId:movement.movementId}):new Map();
  const columns=[
    {key:'name',label:'Наименование',render:line=>escapeHtml(line.name||getInventoryItem(line.itemId)?.name||'Позиция')+
      (usage.get(String(line.itemId))?'<small class="ui-list__secondary">'+escapeHtml(numberText(usage.get(String(line.itemId)),0)+' проц. без количества')+'</small>':'')},
    ...(movement.kind==='ADJUSTMENT'?[{key:'expected',label:'Остаток до',render:line=>movementAuditValue(line,'expectedQuantity')},{key:'actual',label:'Остаток после',render:line=>movementAuditValue(line,'actualQuantity')}]:[]),
    ...(['TRANSFER','SUPPLIER_RETURN'].includes(movement.kind)&&!document.pairedTransfer?[{key:'storage',label:'Склад',render:line=>escapeHtml(movementLocationLabel(line.storageLocationId||'primary'))}]:[]),
    {key:'quantity',label:movement.kind==='ADJUSTMENT'?'Разница':'Кол-во',narrow:movement.kind!=='ADJUSTMENT',render:line=>movement.kind==='ADJUSTMENT'?movementAuditDifference(line):escapeHtml((document.pairedTransfer?'':movementSign(line))+numberText(line.quantity)+' '+(line.unit||getInventoryItem(line.itemId)?.unit||''))}
  ];
  const recipe=document.groups;
  // A read-only document uses the same native table and hierarchy on both screens.
  const table=inventoryTable(lines,columns,'Движение');
  const metadata='<div data-movement-detail-meta>'+
    '<div data-movement-detail-date>'+escapeHtml(movementMoment(document.occurredAt))+'</div>'+
    (display.code||display.name?'<div data-movement-detail-person>'+escapeHtml([display.code,display.name].filter(Boolean).join(' · '))+'</div>':'')+
    (!recipe&&display.procedure?'<div>'+escapeHtml(display.procedure)+'</div>':'')+
    (note?'<div data-movement-detail-note>Примечание: '+escapeHtml(note)+'</div>':'')+'</div>';
  const markup='<div data-movement-detail-document>'+metadata+
    '<div class="ui-table-totals" data-table-totals-align="end" data-movement-detail-summary><output data-movement-detail-count aria-label="Количество позиций">'+lines.length+'&nbsp;поз.</output></div>'+
    '<div'+(recipe?' data-movement-recipe-groups':'')+(desktop?'':' data-movement-mobile-detail')+' data-movement-detail-table>'+table+'</div>'+
    (canCorrect?actionBlock(button('Исправить',{data:'data-inventory-movement-correct'})):'')+'</div>';
  const title=[movementDesktopOperation(document),status].filter(Boolean).join(' · ');
  const layer=mountModal(root,modal(markup,{title,variant:'q',surface:'app',className:'inventory-movement-detail-q'+(desktop?' inventory-movement-desktop-q':'')+(movement.kind==='ADJUSTMENT'?' inventory-movement-audit-detail-q':'')}));
  if(!layer)return;
  if(recipe)applyMovementRecipeHierarchy(layer.querySelector('[data-movement-recipe-groups]'),recipe,{stockGrouped:document.stockGrouped});
  const action=layer.querySelector('[data-inventory-movement-correct]');
  if(desktop)movementDesktopQAction(layer,action);
  else if(action)moveDesktopQTool(action,{compactHeader:true});
  else {
    // Same compact Q title row as stocktake, without inventing a dummy action.
    const heading=layer.querySelector('[data-v2-q-header-content] > .v2-q-title');
    const sheet=heading?.closest('.v2-layer--standard');
    if(heading&&sheet){
      const row=heading.ownerDocument.createElement('div');row.className='desktop-q-toolbar ui-header-actions';
      sheet.setAttribute('data-q-compact-header','');heading.replaceWith(row);row.append(heading);
    }
  }
  action?.addEventListener('click',async()=>{
    if(action.disabled)return;
    action.disabled=true;
    try{
      const resolvedMovement=await loadInventoryCorrectionFacts(movementId);
      if(!layer.isConnected)return;
      layer.v2Close?.();
      openMovementEditor(root,movementId,'CONSUMPTION',{resolvedMovement});
    }catch(error){openNotice({title:'Движения',message:String(error?.message||'Не удалось загрузить исходное движение.')});}
    finally{if(action.isConnected)action.disabled=false;}
  });
}

function inventoryAuditScope({ manufacturer = '' } = {}) {
  // Z2 search and filters never restrict the independent Q1 stocktake list.
  return getInventoryItems().filter(item =>
    !manufacturer || manufacturerName(item) === manufacturer
  ).sort(inventoryPositionComparator).map(item => item.itemId);
}

function inventoryAuditItems(ids) {
  const byId = new Map(getInventoryItems().map(item => [item.itemId, item]));
  return ids.map(id => byId.get(id)).filter(Boolean).sort(inventoryPositionComparator);
}

function inventoryAuditItemLabel(item, includeManufacturer = false) {
  // Numbering is editable data, never part of a product's displayed name.
  return includeManufacturer
    ? `${manufacturerName(item)} · ${item.name}`
    : String(item.name || 'Позиция');
}

function inventoryAuditFilters(items, manufacturer = '') {
  const definitions = [
    ['manufacturer', 'Производитель'],
    ['productType', 'Значение'],
    ['category', 'Группа'],
    ['supplier', 'Поставщик'],
    ['unit', 'Единица'],
  ];
  return definitions.filter(([key]) => key !== 'manufacturer' || !manufacturer).map(([key, label]) => {
    const options = [...new Set(items.map(item => String(item[key] ?? '').trim()).filter(Boolean))]
      .sort((a, b) => a.localeCompare(b, 'ru', { numeric: true, sensitivity: 'base' }));
    return { key, label, options: [{ value: '', label: 'Все' }, ...options.map(value => ({ value, label: value }))] };
  }).filter(filter => filter.options.length > 2);
}

function inventoryAuditInput(item, index) {
  const previous = isWeighedInventoryItem(item)
    ? `${item.containerCount == null ? '— тюб.' : `${numberText(item.containerCount)} тюб.`} · ${numberText(item.balance)} ${item.unit}`
    : `${numberText(item.balance)} ${item.unit}`;
  // One existing Shared compactCheck in the title line; no new button variant.
  const heading = `<div class="field-inline-label" data-inventory-audit-heading="${index}">
    ${compactCheck({ label: '', checked: true, data: `data-inventory-audit-include="${index}"`,
      aria: `Учитывать при инвентаризации: ${inventoryAuditItemLabel(item)}` })}
    <strong title="${escapeHtml(inventoryAuditItemLabel(item))}">${escapeHtml(inventoryAuditItemLabel(item))}</strong>
    <span data-inventory-audit-result="${index}" data-inventory-audit-previous="${escapeHtml(previous)}">${escapeHtml(previous)}</span>
  </div>`;
  if (isWeighedInventoryItem(item)) {
    return `<section data-inventory-audit-row="${index}">
      ${heading}
      <div data-inventory-audit-fields>
      ${twoColumnLayout(
        field({ label: '', placeholder: 'Тюбиков, шт.', name: `auditTubes-${index}`, type: 'number', min: '0',
          step: '1', inputmode: 'numeric' }),
        field({ label: '', placeholder: 'Общий вес, г', name: `auditGross-${index}`, type: 'number', min: '0',
          step: '0.001', inputmode: 'decimal' }),
        { ariaLabel: `Количество и вес: ${item.name}` },
      )}
      </div>
    </section>`;
  }
  return `<section data-inventory-audit-row="${index}">
    ${heading}
    <div data-inventory-audit-fields>
    ${field({ label: '', placeholder: `Фактически, ${item.unit}`, name: `auditActual-${index}`,
      type: 'number', min: '0', step: '0.001', inputmode: 'decimal' })}
    </div>
  </section>`;
}
function inventoryAuditMeasure(item, index, data) {
  if (isWeighedInventoryItem(item)) {
    const tubeText = String(data.get(`auditTubes-${index}`) ?? '').trim();
    const grossText = String(data.get(`auditGross-${index}`) ?? '').trim();
    if (!tubeText && !grossText) return null;
    const tubes = tubeText ? Number(tubeText.replace(',', '.')) : NaN;
    const gross = grossText ? Number(grossText.replace(',', '.')) : NaN;
    // Either zero field means an empty shelf: zero tubes and zero gross grams.
    // A nonzero companion is a conflict, never a silent stock adjustment.
    if ((tubeText && tubes === 0) || (grossText && gross === 0)) {
      if ((tubeText && tubes !== 0) || (grossText && gross !== 0))
        throw new Error('Ноль тюбиков и ненулевой вес несовместимы.');
      return { actual: 0, containers: 0, note: 'Тюбиков: 0; общий вес: 0 г' };
    }
    if (!tubeText || !grossText) throw new Error('Укажите тюбики и общий вес.');
    const actual = netStocktakeGrams({ gross, containers: tubes, tareWeight: item.tareWeight });
    const capacity = Number(item.packageQuantity);
    if (Number.isFinite(capacity) && capacity > 0 && actual > tubes * capacity + 0.001)
      throw new Error('Масса красителя превышает вместимость выбранных тюбиков.');
    return {
      actual,
      containers: tubes,
      note: `Тюбиков: ${tubes}; общий вес: ${numberText(gross)} г; тара/шт.: ${numberText(item.tareWeight)} г`,
    };
  }
  const raw = String(data.get(`auditActual-${index}`) ?? '').trim();
  if (!raw) return null;
  const actual = Number(raw.replace(',', '.'));
  if (!Number.isFinite(actual) || actual < 0) throw new Error('Проверьте фактическое количество.');
  return { actual, note: '' };
}


const INVENTORY_AUDIT_EDIT_FIELDS = [
  { value: 'category', label: 'Группа', kind: 'criterion' },
  { value: 'productType', label: 'Значение', kind: 'criterion' },
  { value: 'name', label: 'Наименование', kind: 'text' },
  { value: 'manufacturer', label: 'Производитель', kind: 'criterion' },
  { value: 'position', label: 'Порядковый номер', kind: 'integer' },
  { value: 'sku', label: 'Артикул', kind: 'text' },
  { value: 'supplier', label: 'Поставщик', kind: 'association' },
  { value: 'referencePrice', label: 'Цена', kind: 'decimal' },
  { value: 'unit', label: 'Единица', kind: 'unit' },
  { value: 'packageQuantity', label: 'Упаковка', kind: 'decimal' },
  { value: 'grossWeight', label: 'Брутто, г', kind: 'decimal' },
  { value: 'tareWeight', label: 'Тара, г', kind: 'decimal' },
  { value: 'minStock', label: 'Срочно при (тюб./шт.)', kind: 'decimal' },
  { value: 'targetStock', label: 'Цель (тюб./шт.)', kind: 'decimal' },
  { value: 'usage', label: 'Использование', kind: 'usage' },
];
const INVENTORY_AUDIT_USAGE = [
  { value: 'consume', label: 'Расход' },
  { value: 'sale', label: 'Продажа' },
  { value: 'both', label: 'Расход и продажа' },
  { value: 'track', label: 'Только учёт' },
];

function inventoryAuditFieldDefinition(key) {
  return INVENTORY_AUDIT_EDIT_FIELDS.find(option => option.value === key) || null;
}

function inventoryAuditCurrentValue(item, definition) {
  if (definition.value === 'usage') return itemUsageMode(item);
  if (definition.value === 'referencePrice') return supplierPurchase(item).value;
  if (definition.value === 'minStock' || definition.value === 'targetStock')
    return inventoryStockThresholdInput(item, item[definition.value]);
  return item[definition.value];
}

function inventoryAuditCanClear(definition) { return !['name', 'unit', 'usage'].includes(definition.value); }

function inventoryAuditDataControl(definition, name, { shared = false, locked = false, value = '', placeholder = '' } = {}) {
  const label = shared
    ? definition.value === 'position' ? 'Начальный номер (дальше по порядку)' : 'Новое значение'
    : '';
  if (locked) return field({ label, name, value: String(value ?? ''), placeholder: 'Цена от поставщика', disabled: true });
  if (definition.kind === 'criterion') {
    // Same existing dropdown as the product card: choose a catalogued value,
    // never create a new category/manufacturer by typing in bulk editor.
    const group = inventoryCriterionGroups().find(row => row.legacyField === definition.value);
    const current = String(value ?? '');
    return select({
      label, name, value: current, aria: definition.label,
      options: group ? criterionOptions(group, current) : [{ value: '', label: 'Не указано' }],
    });
  }
  if (!shared && definition.kind === 'text') return textareaField({
    label, name, value: String(value ?? ''), rows: 1, placeholder: 'Не указано',
  });
  if (definition.kind === 'unit' || definition.kind === 'usage') return select({
    label, name, value: String(value ?? ''),
    options: [{ value: '', label: shared ? 'Выберите значение' : 'Не указано' },
      ...(definition.kind === 'unit' ? UNIT_OPTIONS : INVENTORY_AUDIT_USAGE)],
  });
  const integer = definition.kind === 'integer';
  const decimal = definition.kind === 'decimal';
  return field({
    label, name, value: String(value ?? ''),
    placeholder: placeholder || (shared ? 'Введите значение' : 'Не указано'),
    type: integer || decimal ? 'number' : 'text',
    ...(integer ? { min: '1', max: '2147483647', step: '1', inputmode: 'numeric' } : {}),
    ...(decimal ? { min: '0', step: 'any', inputmode: 'decimal' } : {}),
    autocomplete: 'off',
  });
}

function inventoryAuditDataRow(item, index, definition, includeManufacturer = false, selected = false) {
  const name = String(item.name || 'Позиция');
  const current = inventoryAuditCurrentValue(item, definition);
  const locked = definition.value === 'referencePrice' && supplierPurchase(item).locked;
  return `<div class="data-edit-row inventory-audit-data-row" role="group" aria-label="${escapeHtml(definition.label + ': ' + name)}">
    ${compactCheck({ checked: selected, disabled: locked,
      data: `data-inventory-audit-selected="${index}"`,
      aria: `Выбрать ${definition.label}: ${name}` })}
    <span class="data-edit-row__name" title="${escapeHtml(name)}"><strong>${escapeHtml(name)}</strong></span>
    ${inventoryAuditDataControl(definition, `auditItem-${index}`, {
      locked, value: definition.value === 'position' && Number(current) === 0 ? '' : current ?? '',
    })}
  </div>`;
}

function inventoryAuditParseDataValue(definition, raw) {
  const value = String(raw ?? '').trim();
  if (!value) return null; // Empty input means leave that item unchanged.
  if (definition.kind === 'criterion') {
    const group = inventoryCriterionGroups().find(row => row.legacyField === definition.value);
    if (!group?.values?.some(entry => entry.name === value))
      throw new Error('Выберите существующее значение из списка «' + definition.label + '».');
    return value;
  }
  if (definition.kind === 'unit') {
    if (!UNIT_OPTIONS.some(option => option.value === value)) throw new Error('Выберите допустимую единицу.');
    return value;
  }
  if (definition.kind === 'usage') {
    if (!INVENTORY_AUDIT_USAGE.some(option => option.value === value)) throw new Error('Выберите способ использования.');
    return value;
  }
  if (definition.kind === 'integer' || definition.kind === 'decimal') {
    // Native number inputs already validate; Number additionally accepts 19, 20,
    // 21, 22 without the broken regex from the previous narrow implementation.
    const number = Number(value.replace(',', '.').replace(/\s/g, ''));
    if (!Number.isFinite(number) || number < 0
      || (definition.kind === 'integer' && (!Number.isSafeInteger(number) || number < 1 || number > 2147483647))) {
      throw new Error(definition.kind === 'integer'
        ? 'Укажите целый положительный порядковый номер от 1.'
        : 'Укажите корректное неотрицательное число.');
    }
    return number;
  }
  return value;
}

function inventoryAuditDataPayload(definition, value, item = {}) {
  if (definition.value === 'usage') return {
    canConsume: value === 'consume' || value === 'both',
    canSell: value === 'sale' || value === 'both',
  };
  if (definition.value === 'minStock' || definition.value === 'targetStock')
    return { [definition.value]: inventoryStockThresholdStored(item, value) };
  return { [definition.value]: value };
}

function inventoryAuditValueMatches(item, definition, expected) {
  if (!item) return false;
  const actual = inventoryAuditCurrentValue(item, definition);
  if (definition.kind === 'decimal' || definition.kind === 'integer') {
    if (expected == null) return actual == null || actual === '';
    return actual != null && Math.abs(Number(actual) - Number(expected)) < 0.00000001;
  }
  return String(actual ?? '') === String(expected);
}

async function applyInventoryAuditDataChanges(layer, { items, definition, perItem, data, status, submit, onSaved, clearAll = false, clearItems = new Set(), selectedIndices = null, keepOpen = false,
  afterApplied = () => {}, onProgress = () => {} }) {
  if (!definition) {
    status.textContent = 'Выберите характеристику.';
    return false;
  }
    if (!perItem && definition.value === 'referencePrice') {
      const locked = items.filter(item => supplierPurchase(item).locked);
      if (locked.length) {
        status.textContent = `У ${locked.length} позиций цена определяется основным поставщиком. Исключите их из выбора или измените цену у поставщика.`;
        return;
      }
    }
    const targets = [];
    const uniqueNumbers = new Set();
    let startingValue;
    try {
      if (!perItem) {
        if (clearAll) {
          if (!inventoryAuditCanClear(definition)) throw new Error('Эту характеристику нельзя очистить.');
          startingValue = definition.value === 'position' ? 'end'
            : definition.kind === 'decimal' ? null : '';
        } else {
          startingValue = inventoryAuditParseDataValue(definition, data.get('auditValue'));
          if (startingValue === null) throw new Error('Укажите новое значение.');
        }
        if (definition.value === 'position' && !clearAll
          && startingValue + items.length - 1 > 2147483647)
          throw new Error('Диапазон порядковых номеров слишком велик.');
      }
      for (const [index, item] of items.entries()) {
        if (perItem && selectedIndices && !selectedIndices.has(index)) continue;
        if (perItem && definition.value === 'referencePrice' && supplierPurchase(item).locked) continue;
        const raw = perItem ? String(data.get(`auditItem-${index}`) ?? '').trim() : '';
        const shouldClear = perItem && clearItems.has(index);
        if (perItem && !shouldClear &&
          (!raw || raw === String(inventoryAuditCurrentValue(item, definition) ?? '').trim())) continue;
        let value;
        if (!perItem) {
          value = definition.value === 'position' && !clearAll ? startingValue + index : startingValue;
        } else if (shouldClear) {
          if (!inventoryAuditCanClear(definition))
            throw new Error('Нельзя очистить «' + definition.label + '»: ' + item.name);
          value = definition.value === 'position' ? 'end'
            : definition.kind === 'decimal' ? null : '';
        } else {
          value = inventoryAuditParseDataValue(definition, raw);
        }
        if (definition.value === 'position' && value > 0) {
          const numberKey = `${String(item.manufacturer || '')}::${value}`;
          if (uniqueNumbers.has(numberKey))
            throw new Error(`Номер ${value} повторяется у производителя «${manufacturerName(item)}».`);
          uniqueNumbers.add(numberKey);
        }
        if (definition.value === 'minStock' || definition.value === 'targetStock') {
          inventoryStockThresholdStored(item, value); // fail before any writes if tube size is absent
        }
        // Use the persisted manufacturer ID/value, not its display fallback
        // ("Без производителя"), when planning manufacturer-local order.
        targets.push({ itemId: item.itemId, manufacturer: String(item.manufacturer || ''),
          name: item.name, value });
      }
    } catch (error) {
      status.textContent = error instanceof Error ? error.message : 'Проверьте данные.';
      return;
    }
    if (!targets.length) {
      status.textContent = 'Введите значения хотя бы для одной позиции.';
      return;
    }
    // A blank number means moving the item to the tail, never writing zero.
    const clearingPositions = definition.value === 'position'
      && (clearAll || clearItems.size > 0);
    const changes = targets.filter(entry =>
      clearingPositions
        || !inventoryAuditValueMatches(getInventoryItem(entry.itemId), definition, entry.value));
    if (!changes.length) {
      if (clearAll || clearItems.size) {
        // An explicit clear is complete even when those fields were empty already.
        if (keepOpen) afterApplied();
        else layer.v2Close?.();
        status.textContent = clearingPositions ? 'Позиции уже в конце списка.' : 'Значения уже очищены.';
        return true;
      }
      status.textContent = 'У выбранных позиций уже указаны эти значения.';
      return;
    }
    submit.disabled = true;
    const failed = new Map();
    onProgress(0, changes.length);
    try {
      if (definition.value === 'position') {
        // Compute all final manufacturer orders BEFORE saving anything.
        // One Core transaction commits the entire multi-selection, including
        // selected rows from several manufacturers; no partial writes.
        const groups=new Map();
        for (const entry of changes) {
          if (!groups.has(entry.manufacturer)) groups.set(entry.manufacturer, []);
          groups.get(entry.manufacturer).push(entry);
        }
        const plans=[...groups].map(([manufacturer,entries])=>({
          entries,
          plan:clearingPositions
            ? planInventoryMoveToEnd(getInventoryItems(),manufacturer,
              entries.map(entry=>entry.itemId))
            : planInventoryPositionReorder(getInventoryItems(),entries.map(entry=>({
              itemId:entry.itemId,manufacturer,value:entry.value,
            }))),
        }));
        if (plans.some(({plan})=>!plan))
          throw new Error('Невозможно определить порядковые номера. Обновите склад ' +
            'и укажите номера в пределах списка каждого производителя.');
        await reorderInventoryItemsBatch(plans.map(({plan})=>plan));
        onProgress(changes.length,changes.length);
        if (clearingPositions) {
          for (const {entries,plan} of plans) {
            const current=getInventoryItems()
              .filter(item=>String(item.manufacturer||'')===plan.manufacturer)
              .sort(inventoryPositionComparator);
            const actual=current.slice(-entries.length).map(item=>String(item.itemId));
            const expected=plan.itemIds.slice(-entries.length);
            if (actual.length!==expected.length ||
              actual.some((id,index)=>id!==expected[index]))
              throw new Error('Перемещение в конец не подтверждено сервером.');
          }
        }
      } else {
        // Canonical Core batch update keeps every selected item in one
        // transaction per 100 entries. Only one inventory read verifies the
        // resulting values, not one entire snapshot per product.
        for (let index = 0; index < changes.length; index += 100) {
          const batch = changes.slice(index, index + 100);
          try {
            await updateInventoryItemsBatch(batch.map(entry => ({
              itemId: entry.itemId,
              patch: inventoryAuditDataPayload(definition, entry.value, getInventoryItem(entry.itemId)),
            })));
          } catch (error) {
            const reason = error instanceof Error ? error.message : 'Ошибка сохранения';
            batch.forEach(entry => failed.set(entry.itemId, reason));
          }
          onProgress(Math.min(index + 100, changes.length), changes.length);
        }
        if (failed.size < changes.length) await loadInventory();
      }
      const unresolved = changes.filter(entry => clearingPositions
        ? !(Number(getInventoryItem(entry.itemId)?.position) > 0)
        : !inventoryAuditValueMatches(getInventoryItem(entry.itemId), definition, entry.value));
      if (unresolved.length || failed.size) {
        const examples = unresolved.slice(0, 2).map(entry => entry.name).join(', ');
        const detail = [...failed.values()][0];
        status.textContent = `Изменено ${changes.length - unresolved.length} из ${changes.length}. Не подтверждено: ${unresolved.length}.`
          + (examples ? ` ${examples}.` : '') + (detail ? ` ${detail}` : '');
        return;
      }
      if (keepOpen) {
        onSaved();
        afterApplied();
        status.textContent = `Изменено ${changes.length} позиций.`;
      } else {
        layer.v2Close?.();
        onSaved();
        openNotice({ title: 'Изменить данные', message: `Изменено ${changes.length} позиций.` });
      }
      return true;
    } catch (error) {
      status.textContent = error instanceof Error ? error.message : 'Не удалось сохранить данные.';
    } finally {
      if (submit.isConnected) submit.disabled = false;
    }
  return false;
}

function openInventoryAuditCriteria(root, {
  mode, ids = [], fieldName = 'category', onSaved = () => {},
  keepOpen = false, initialCommon = false, initialCommonValue = '',
  existingLayer = null,
} = {}) {
  const items = inventoryAuditItems(ids);
  if (!items.length) return openNotice({ title: 'Инвентаризация', message: 'Позиции не найдены.' });
  const isData = mode === 'data';
  const includesDifferentManufacturers = new Set(items.map(manufacturerName)).size > 1;
  let definition = inventoryAuditFieldDefinition(fieldName);
  if (isData && !definition) return openNotice({ title: 'Данные', message: 'Выберите характеристику.' });
  const fields = isData
    ? '<div class="form-grid" data-inventory-audit-data-editor>' +
      compactCheck({ label: 'Одно значение для всех',
        data: 'data-inventory-data-common', checked: initialCommon }) +
      '<div data-inventory-audit-data-common hidden></div>' +
      '<div data-inventory-audit-data-individual></div></div>'
    : `<details data-inventory-audit-excluded hidden>
         <summary data-inventory-audit-excluded-count>Исключено: 0</summary>
         <div class="form-grid" data-inventory-audit-excluded-list></div>
       </details>
       <div class="form-grid" data-inventory-audit-active>${items.map(inventoryAuditInput).join('')}</div>`;
  const markup = `<form class="form-grid" data-inventory-audit-criteria>
    ${isData && existingLayer ? select({
      label: 'Что изменить', name: 'auditEditField', value: definition.value,
      options: INVENTORY_AUDIT_EDIT_FIELDS.map(({ value, label }) => ({ value, label })),
    }) : ''}
    <p data-inventory-audit-included-count>${isData ? 'Выбрано' : 'В инвентаризации'}: ${items.length} позиций</p>
    ${fields}
    <p class="form-error" role="status" data-inventory-audit-status></p>
    <div data-inventory-audit-actions>
      ${actionBlock(button('Применить', { type:'submit', data:'data-inventory-audit-apply' }))}
    </div>
  </form>`;
  const layer = existingLayer?.isConnected ? existingLayer : mountModal(root, modal(markup, {
    title: isData ? 'Изменить данные' : 'Инвентаризация остатков',
    variant: 'q',
  }));
  if (!layer) return null;
  if (existingLayer) {
    const body = layer.querySelector('[data-v2-q-body]');
    if (!body) return null;
    body.innerHTML = markup;
  }
  const form = layer.querySelector('[data-inventory-audit-criteria]');
  const submit = layer.querySelector('[data-inventory-audit-apply]');
  const status = layer.querySelector('[data-inventory-audit-status]');
  const balances = new Map(items.map(item => [item.itemId, Number(item.balance) || 0]));
  const knownContainers = new Map(items.map(item => [item.itemId, item.containerCount == null ? null : Number(item.containerCount)]));
  let saving = false;
  const includedIds = new Set(items.map(item => item.itemId));
  const activeList = form.querySelector('[data-inventory-audit-active]');
  const excludedGroup = form.querySelector('[data-inventory-audit-excluded]');
  const excludedList = form.querySelector('[data-inventory-audit-excluded-list]');
  const excludedCount = form.querySelector('[data-inventory-audit-excluded-count]');
  const includedCount = form.querySelector('[data-inventory-audit-included-count]');
  const dataMode = form.querySelector('[data-inventory-data-common]');
  const commonHost = form.querySelector('[data-inventory-audit-data-common]');
  const individualHost = form.querySelector('[data-inventory-audit-data-individual]');
  const dataActions = form.querySelector('[data-inventory-audit-actions]');
  let dataCommonTouched = false;
  let dataInitial = '';
  let dataUniform = true;
  const selectedDataIds = new Set();
  let dataActionMode = '';
  let supplierPreview = null;
  let supplierCompanyId = '';
  let supplierRequestVersion = 0;
  let supplierApplied = false;
  let pendingInitialCommonValue = initialCommon && String(initialCommonValue).trim()
    ? String(initialCommonValue).trim() : null;

  function checkedDataIndices() {
    return new Set([...individualHost?.querySelectorAll('[data-inventory-audit-selected]:checked') || []]
      .map(check => Number(check.dataset.inventoryAuditSelected)));
  }

  function resizeDataText(control) {
    if (control?.tagName !== 'TEXTAREA') return;
    control.style.height = 'auto';
    control.style.height = Math.min(control.scrollHeight, 78) + 'px';
  }

  function syncDataActions() {
    if (!isData) return;
    if (definition.value === 'supplier') {
      if (commonHost) commonHost.hidden = false;
      if (individualHost) individualHost.hidden = false;
      if (dataActions) dataActions.hidden = false;
      if (submit) {
        submit.hidden = false;
        submit.textContent = 'Применить';
        submit.disabled = saving || supplierApplied || !supplierPreview?.some(entry => entry.row);
      }
      return;
    }
    const common = Boolean(dataMode?.checked);
    if (commonHost) commonHost.hidden = !common;
    if (individualHost) individualHost.hidden = common;
    const value = String(commonHost?.querySelector('[name="auditValue"]')?.value ?? '').trim();
    const commonApply = dataCommonTouched && value !== '' && (!dataUniform || value !== dataInitial);
    const commonClear = inventoryAuditCanClear(definition) && items.length > 0;

    const selected = checkedDataIndices();
    const individualApply = items.some((item, index) => {
      if (!selected.has(index)) return false;
      const control = individualHost?.querySelector('[name="auditItem-' + index + '"]');
      const entered = String(control?.value ?? '').trim();
      return entered !== '' &&
        entered !== String(inventoryAuditCurrentValue(item, definition) ?? '').trim();
    });
    const individualClear = inventoryAuditCanClear(definition) && selected.size > 0;

    const canApply = common ? commonApply : individualApply;
    const canClear = common ? commonClear : individualClear;
    // These are mutually exclusive operations: edited values take priority.
    // Checking unchanged rows exposes Clear; typing exposes Apply instead.
    dataActionMode = canApply ? 'apply' : canClear ? 'clear' : '';
    if (dataActions) dataActions.hidden = false;
    if (submit) {
      submit.hidden = false;
      submit.disabled = saving || !dataActionMode;
      if (!saving) submit.textContent = dataActionMode === 'clear'
        ? definition.value === 'position' ? 'В конец' : 'Очистить' : 'Применить';
      submit.classList.toggle('ui-button--secondary', dataActionMode === 'clear');
    }
  }

  function renderDataFields() {
    if (!isData || !definition || !commonHost || !individualHost) return;
    const commonToggle = dataMode?.closest('.ui-compact-check');
    if (commonToggle) commonToggle.style.display = '';
    if (dataMode) {
      dataMode.disabled = definition.value === 'supplier';
      if (definition.value === 'supplier') dataMode.checked = true;
    }
    if (definition.value === 'supplier') {
      supplierRequestVersion++;
      supplierPreview = null;
      supplierCompanyId = '';
      supplierApplied = false;
      commonHost.hidden = false;
      individualHost.hidden = false;
      // These are the same compact data-edit rows as for every other field.
      // The right-hand editor is frozen; the supplier's actual catalog name
      // appears on a single secondary line without changing row identity.
      individualHost.innerHTML = '<div class="inventory-audit-data-list">' +
        items.map((item, index) => {
          const name = String(item.name || 'Позиция');
          return '<div class="data-edit-row inventory-audit-data-row inventory-audit-data-row--supplier" ' +
            'data-inventory-supplier-item="' + index + '">' +
            compactCheck({ checked: true, disabled: true,
              aria: 'Выбрано: ' + name }) +
            '<span class="data-edit-row__name" title="' + escapeHtml(name) + '">' +
              '<strong>' + escapeHtml(name) + '</strong></span>' +
            field({ label: '', name: 'auditSupplier-' + index,
              value: String(item.supplier || ''), disabled: true }) +
            '<span class="inventory-audit-supplier-caption">' +
              '<span data-inventory-supplier-name="' + index + '"></span>' +
              '<span data-inventory-supplier-result="' + index + '"></span>' +
            '</span></div>';
        }).join('') + '</div>';
      commonHost.innerHTML = actionBlock(button('Выбрать поставщика', {
        data: 'data-inventory-bulk-supplier-open',
      })) + '<p data-inventory-supplier-company class="ui-list__secondary"></p>';
      const companyHost = commonHost.querySelector('[data-inventory-supplier-company]');
      commonHost.querySelector('[data-inventory-bulk-supplier-open]')?.addEventListener('click', () => {
        if (saving) return;
        // X selects a company; the same Q rows remain mounted throughout
        // preview and confirmed writes. No Q is opened or replaced.
        openInventoryBulkSupplierLink(items, onSaved, '', '', null, (companyId, companyName) => {
          const version = ++supplierRequestVersion;
          const startingToken = getInventorySupplierAuthToken();
          supplierPreview = null;
          supplierCompanyId = companyId;
          supplierApplied = false;
          companyHost.textContent = companyName;
          const usable = () => form.isConnected && definition.value === 'supplier'
            && version === supplierRequestVersion
            && startingToken === getInventorySupplierAuthToken();
          items.forEach((item, index) => {
            const caption = individualHost.querySelector('[data-inventory-supplier-name="' + index + '"]');
            const result = individualHost.querySelector('[data-inventory-supplier-result="' + index + '"]');
            if (caption) caption.textContent = '';
            if (result) { result.textContent = ''; result.removeAttribute('title'); }
          });
          status.textContent = 'Сопоставление…';
          syncDataActions();
          void prepareInventorySupplierLinks(items.map(item => item.itemId), companyId, usable)
            .then(matches => {
              if (!usable() || !matches) return;
              supplierPreview = matches;
              matches.forEach((entry, index) => {
                const caption = individualHost.querySelector('[data-inventory-supplier-name="' + index + '"]');
                if (caption) caption.textContent = entry.row?.name || '';
                const row = individualHost.querySelector('[data-inventory-supplier-item="' + index + '"]');
                if (row && entry.reason) row.title = entry.reason;
              });
              status.textContent = 'Найдено: ' +
                matches.filter(entry => entry.row).length + ' из ' + matches.length;
              syncDataActions();
            }).catch(error => {
              if (!usable()) return;
              status.textContent = error instanceof Error ? error.message : 'Не удалось сопоставить позиции.';
              syncDataActions();
            });
        });
      });
      status.textContent = '';
      syncDataActions();
      return;
    }
    supplierRequestVersion++;
    supplierPreview = null;
    supplierCompanyId = '';
    supplierApplied = false;
    const values = items.map(item => String(inventoryAuditCurrentValue(item, definition) ?? '').trim());
    dataUniform = new Set(values).size === 1;
    dataInitial = dataUniform ? values[0] || '' : '';
    dataCommonTouched = false;
    commonHost.innerHTML = inventoryAuditDataControl(definition, 'auditValue', {
      shared: true, value: dataInitial,
      placeholder: dataUniform ? '' : 'Разные значения',
    }) + (!dataUniform
      ? '<p class="ui-list__secondary">У выбранных товаров разные значения.</p>'
      : '');
    individualHost.innerHTML = '<div class="inventory-audit-data-list">' + items.map((item, index) =>
      inventoryAuditDataRow(item, index, definition, includesDifferentManufacturers,
        selectedDataIds.has(item.itemId))).join('') + '</div>';
    individualHost.querySelectorAll('textarea').forEach(resizeDataText);
    if (pendingInitialCommonValue !== null) {
      const control = commonHost.querySelector('[name="auditValue"]');
      if (control) {
        control.value = pendingInitialCommonValue;
        dataCommonTouched = true;
      }
      pendingInitialCommonValue = null;
    }
    status.textContent = '';
    syncDataActions();
  }

  if (isData) {
    const fieldHost = existingLayer ? form : layer.querySelector('[data-v2-q-header-content]');
    if (fieldHost) {
      if (!existingLayer) fieldHost.innerHTML = select({
        label: 'Изменить данные', name: 'auditEditField', value: definition.value,
        options: INVENTORY_AUDIT_EDIT_FIELDS.map(({ value, label }) => ({ value, label })),
      });
      fieldHost.querySelector('[name="auditEditField"]')?.addEventListener('change', event => {
        const next = inventoryAuditFieldDefinition(event.target.value);
        if (!next || saving) return;
        definition = next;
        renderDataFields();
        if (definition.value === 'supplier')
          commonHost.querySelector('[data-inventory-bulk-supplier-open]')?.click();
      });
    }
    dataMode?.addEventListener('change', syncDataActions);
    commonHost?.addEventListener('input', event => {
      if (event.target?.name === 'auditValue') dataCommonTouched = true;
      syncDataActions();
    });
    commonHost?.addEventListener('change', event => {
      if (event.target?.name === 'auditValue') dataCommonTouched = true;
      syncDataActions();
    });
    const onIndividualEdit = event => {
      const control = event.target;
      resizeDataText(control);
      const match = /^auditItem-(\d+)$/.exec(control?.name || '');
      if (match && !saving) {
        const index = Number(match[1]);
        const item = items[index];
        const previous = String(inventoryAuditCurrentValue(item, definition) ?? '').trim();
        if (String(control.value ?? '').trim() !== previous) {
          const check = individualHost.querySelector('[data-inventory-audit-selected="' + index + '"]');
          if (check && !check.disabled) {
            check.checked = true;
            selectedDataIds.add(item.itemId);
          }
        }
      }
      if (control?.matches?.('[data-inventory-audit-selected]')) {
        const item = items[Number(control.dataset.inventoryAuditSelected)];
        if (item) {
          if (control.checked) selectedDataIds.add(item.itemId);
          else selectedDataIds.delete(item.itemId);
        }
      }
      syncDataActions();
    };
    individualHost?.addEventListener('input', onIndividualEdit);
    individualHost?.addEventListener('change', onIndividualEdit);
    renderDataFields();
  }

  // Move existing nodes, not re-rendered fields. Typed measurements survive
  // exclude/restore, and excluded rows never participate in saving.
  function setStocktakeIncluded(index, included) {
    const row = form.querySelector(`[data-inventory-audit-row="${index}"]`);
    const item = items[index];
    if (!row || !item || !activeList || !excludedList || saving) return;
    if (included) includedIds.add(item.itemId);
    else includedIds.delete(item.itemId);
    const fields = row.querySelector('[data-inventory-audit-fields]');
    if (fields) {
      fields.hidden = !included;
      fields.querySelectorAll('input, select, textarea').forEach(control => {
        control.disabled = !included;
      });
    }
    (included ? activeList : excludedList).append(row);
    for (const host of [activeList, excludedList]) {
      [...host.children].sort((a, b) =>
        Number(a.dataset.inventoryAuditRow) - Number(b.dataset.inventoryAuditRow))
        .forEach(node => host.append(node));
    }
    const excluded = items.length - includedIds.size;
    excludedGroup.hidden = excluded === 0;
    if (!excluded) excludedGroup.open = false;
    excludedCount.textContent = `Исключено: ${excluded}`;
    includedCount.textContent = `В инвентаризации: ${includedIds.size} из ${items.length}`;
    const preview = calculate();
    status.textContent = preview.invalid ? 'Проверьте введённые значения.' : '';
  }

  if (!isData) {
    form.addEventListener('change', event => {
      const check = event.target.closest?.('[data-inventory-audit-include]');
      if (!check || saving) return;
      setStocktakeIncluded(Number(check.dataset.inventoryAuditInclude), check.checked);
    });
  }

  function calculate() {
    const data = new FormData(form);
    const lines = [];
    let measured = 0;
    let invalid = 0;
    for (const [index, item] of items.entries()) {
      const result = form.querySelector(`[data-inventory-audit-result="${index}"]`);
      if (result) {
        result.textContent = result.dataset.inventoryAuditPrevious || '';
        result.classList.remove('form-error');
        result.removeAttribute('title');
      }
      if (!isData && !includedIds.has(item.itemId)) continue;
      try {
        const measurement = inventoryAuditMeasure(item, index, data);
        if (!measurement) continue;
        measured++;
        const expected = balances.get(item.itemId);
        const beforeTubes = knownContainers.get(item.itemId);
        if (result) result.textContent = `Остаток: ${numberText(measurement.actual)} ${item.unit}`;
        const line=inventoryStocktakeLine(item,measurement,expected,beforeTubes);
        if(line)lines.push(line);
      } catch (error) {
        invalid++;
        if (result) {
          result.textContent = 'Ошибка';
          result.classList.add('form-error');
          result.title = error instanceof Error ? error.message : 'Проверьте измерения.';
        }
      }
    }
    return { lines, measured, invalid };
  }

  if (!isData) {
    // The form is never rebuilt while iOS keyboard is open.
    form.addEventListener('input', event => {
      if (saving) return;
      const input = event.target;
      const match = /^(auditTubes|auditGross)-(\d+)$/.exec(String(input?.name || ''));
      if (match) {
        const partnerName = `${match[1] === 'auditTubes' ? 'auditGross' : 'auditTubes'}-${match[2]}`;
        const partner = form.elements.namedItem(partnerName);
        const raw = String(input.value || '').trim();
        const value = raw ? Number(raw.replace(',', '.')) : NaN;
        if (value === 0) {
          // A zero in either field explicitly counts zero tubes and zero grams.
          if (partner && partner.value !== '0') {
            partner.value = '0';
            partner.dataset.inventoryAuditAutoZero = 'true';
          }
        } else if (partner && (partner.dataset.inventoryAuditAutoZero === 'true'
          || Number.isFinite(value) && value > 0 && partner.value === '0')) {
          partner.value = '';
          delete partner.dataset.inventoryAuditAutoZero;
        }
        delete input.dataset.inventoryAuditAutoZero;
      }
      const result = calculate();
      status.textContent = result.invalid ? 'Проверьте введённые значения.' : '';
    });
  }

  async function saveDataChange() {
    if (!isData || saving) return;
    syncDataActions();
    if (!dataActionMode || submit.hidden) return;
    const clear = dataActionMode === 'clear';
    const common = Boolean(dataMode?.checked);
    const selectedIndices = common ? null : checkedDataIndices();
    const clearAll = clear && common;
    const clearItems = clear && !common ? selectedIndices : new Set();
    const data = new FormData(form);
    const action = submit;
    const initialLabel = action?.textContent || 'Применить';
    saving = true;
    syncDataActions();
    if (action) action.textContent = clear
      ? definition.value === 'position' ? 'Перемещаю…' : 'Очищаю…' : 'Применяю…';
    try {
      const saved = await applyInventoryAuditDataChanges(layer, {
        items, definition, perItem: !common, data, status, submit, onSaved,
        clearAll, clearItems, selectedIndices,
        keepOpen: isData && keepOpen,
        onProgress: (completed, total) => {
          const progress = (clear
            ? definition.value === 'position' ? 'Перемещение' : 'Очистка' : 'Применение') +
            ` · ${completed} из ${total}`;
          if (action?.isConnected) action.textContent = progress;
          if (status?.isConnected) status.textContent = progress;
        },
        afterApplied: () => {
          // The same rows remain in the editor in their existing order,
          // refreshed from confirmed server values; clear every checkmark.
          selectedDataIds.clear();
          if (dataMode) dataMode.checked = false;
          items.splice(0, items.length, ...items.map(item =>
            getInventoryItem(item.itemId)).filter(Boolean));
          renderDataFields();
        },
      });
      if (!saved && status?.textContent && layer.isConnected) {
        openNotice({
          title: clear ? definition.value === 'position'
            ? 'Перестановка не завершена' : 'Очистка не завершена' : 'Изменения не сохранены',
          message: status.textContent,
        });
      }
    } finally {
      if (action?.isConnected) action.textContent = initialLabel;
      saving = false;
      syncDataActions();
    }
  }

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (saving) return;
    if (isData && definition.value === 'supplier') {
      if (saving || supplierApplied || !supplierCompanyId || !supplierPreview?.some(entry => entry.row)) return;
      saving = true;
      syncDataActions();
      const version = supplierRequestVersion;
      const startingToken = getInventorySupplierAuthToken();
      const usable = () => form.isConnected && version === supplierRequestVersion
        && definition.value === 'supplier'
        && startingToken === getInventorySupplierAuthToken();
      try {
        const result = await applyInventorySupplierLinks(supplierPreview, supplierCompanyId, {
          usable,
          onProgress: (completed, total) => {
            if (usable()) status.textContent = 'Применение · ' + completed + ' из ' + total;
          },
        });
        if (!usable() || !result) return;
        supplierApplied = true;
        supplierPreview.forEach((entry, index) => {
          const outcome = individualHost.querySelector('[data-inventory-supplier-result="' + index + '"]');
          if (!outcome) return;
          const success = result.confirmedIds.has(String(entry.itemId));
          outcome.textContent = success ? 'Применено' : 'Не применено';
          const failure = result.failuresById.get(String(entry.itemId)) || entry.reason;
          if (!success && failure) outcome.title = failure;
        });
        status.textContent = 'Применено: ' + result.confirmedIds.size + ' из ' + supplierPreview.length;
        if (result.confirmedIds.size) onSaved();
      } catch (error) {
        if (usable()) status.textContent = 'Сохранение не подтверждено: ' +
          (error instanceof Error ? error.message : 'Ошибка сервера');
      } finally {
        saving = false;
        if (usable()) syncDataActions();
      }
      return;
    }
    if (!isData) {
      const review = calculate();
      if (review.invalid) {
        status.textContent = `Проверьте ошибки измерений: ${review.invalid}.`;
        return;
      }
      if (!includedIds.size) {
        status.textContent = 'Верните хотя бы одну позицию в инвентаризацию.';
        return;
      }
      if (!review.measured) {
        status.textContent = 'Введите данные хотя бы по одной позиции.';
        return;
      }
      if (!review.lines.length) {
        if (!keepOpen) layer.v2Close?.();
        else status.textContent = 'Изменений остатков нет.';
        onSaved();
        return;
      }
      // Prevent silently losing counts if an older Core instance is still live.
      if (items.some(item => includedIds.has(item.itemId) && isWeighedInventoryItem(item)
        && !Object.prototype.hasOwnProperty.call(getInventoryItem(item.itemId) || {}, 'containerCount'))) {
        status.textContent = 'Сервер склада ещё не поддерживает учёт тюбиков. Сохранение отменено.';
        return;
      }
      saving = true;
      submit.disabled = true;
      status.textContent = 'Проверка актуальных остатков…';
      try {
        await loadInventory();
        if (items.some(item => {
          if (!includedIds.has(item.itemId)) return false;
          const actualItem = getInventoryItem(item.itemId);
          return !actualItem
            || Math.abs((Number(actualItem.balance) || 0) - balances.get(item.itemId)) > 0.000001
            || (isWeighedInventoryItem(item) && (
              String(actualItem.tareWeight ?? '') !== String(item.tareWeight ?? '')
              || (actualItem.containerCount == null ? null : Number(actualItem.containerCount)) !== knownContainers.get(item.itemId)
            ));
        })) {
          throw new Error('Учётные остатки или тара изменились. Закройте форму и проведите инвентаризацию заново.');
        }
        status.textContent = 'Сохранение…';
        await createInventoryMovement({
          kind: 'ADJUSTMENT', sourceType: 'inventory-count',
          note: 'Инвентаризация фактических остатков', lines: review.lines,
        });
        if (keepOpen && existingLayer) {
          onSaved();
          openInventoryAuditCriteria(root, {
            mode: 'stock', ids, onSaved, keepOpen: true, existingLayer: layer,
          });
          const resultStatus = layer.querySelector('[data-inventory-audit-status]');
          if (resultStatus) resultStatus.textContent = 'Остатки сохранены.';
        } else {
          layer.v2Close?.();
          onSaved();
          openNotice({ title: 'Инвентаризация', message: 'Остатки сохранены.' });
        }
      } catch(error) {
        status.textContent = error instanceof Error ? error.message : 'Не удалось сохранить остатки.';
      } finally {
        saving = false;
        if (submit.isConnected) submit.disabled = false;
      }
      return;
    }

    await saveDataChange();
  });
  return layer;
}


function openStockCreateOptions(root, onChanged, defaults = {}, anchor = null, manufacturer = '') {
  const content = '<div class="people-action-menu">' +
    button('Позиция', { variant: 'secondary', data: 'data-stock-create-manual' }) +
    button('Каталог', { variant: 'secondary', data: 'data-stock-create-supplier' }) +
    '</div>';
  const layer = mountModal(anchor || document.body, modal(content,
    { title: 'Добавить', variant: 'x', xRole: 'action', surface: 'app', className: 'people-action-popup' },
  ));
  if (!layer) return;
  layer.querySelector('[data-stock-create-manual]')?.addEventListener('click', () => {
    layer.v2Close?.();
    openQuickStockItemX(defaults, onChanged);
  });
  layer.querySelector('[data-stock-create-supplier]')?.addEventListener('click', async () => {
    layer.v2Close?.();
    try {
      const { openSupplierCatalogCreation } = await import('./counterparties.js');
      await openSupplierCatalogCreation(onChanged,null,{manufacturer});
    } catch (error) {
      openNotice({ title: 'Контрагенты',
        message: error instanceof Error ? error.message : 'Не удалось открыть контрагентов.' });
    }
  });
}

// One anchored operation menu for both stock levels and both form factors.
function stockOperationChoices(){
  return [
    ...(canUseCapability('inventory.order.access')?[{id:'order',label:'Заказ'}]:[]),
    ...(canUseCapability('inventory.stocktake.access')?[{id:'audit',label:'Инвентаризация'}]:[]),
    ...(canUseCapability('inventory.movements.access')?[{id:'transfer',label:'Перемещение'}]:[]),
  ];
}
function openStockOperations(anchor,root,onSaved,{ids=[],manufacturer=''}={}){
  const options=stockOperationChoices();
  if(!options.length)return;
  const selected=stockOperationItems([...new Set(ids.map(String))].map(getInventoryItem).filter(Boolean),manufacturer).map(item=>String(item.itemId));
  if(ids.length&&!selected.length)return openNotice({title:'Действия',message:'Выбранные позиции больше недоступны.'});
  const menu=mountModal(anchor,modal('<div class="people-action-menu">'+options.map(option=>
    button(option.label,{variant:'secondary',data:'data-stock-operation="'+option.id+'"'})).join('')+'</div>',
    {title:'Действия',variant:'x',xRole:'action',surface:'app',className:'people-action-popup'}));
  if(!menu)return;
  menu.querySelectorAll('[data-stock-operation]').forEach(control=>control.addEventListener('click',()=>{
    const action=control.dataset.stockOperation;
    menu.v2Close?.();
    if(!stockOperationChoices().some(option=>option.id===action))return;
    if(action==='order')void openInventoryOrderFromStock(root,selected,onSaved,{manufacturer});
    else if(action==='audit'){
      openStockTableAudit(root,{ids:selected,manufacturer,onSaved});
    }else if(action==='transfer')openInventoryTransfer(onSaved,{selectedItemIds:selected,
      fromLocationId:STOCK_VIEW.storageScope===INVENTORY_TOTAL_SCOPE?'':STOCK_VIEW.storageScope,manufacturer});
  }));
}

let inventoryRankRepairPending = false;
if (typeof window !== 'undefined') window.addEventListener('professional:auth-logout',
  () => { inventoryRankRepairPending = false; });

function inventoryNeedsPositionRepair(rows = []) {
  const groups = new Map();
  for (const item of rows) {
    const manufacturer = String(item.manufacturer || '');
    if (!groups.has(manufacturer)) groups.set(manufacturer, []);
    groups.get(manufacturer).push(Number(item.position));
  }
  return [...groups.values()].some(numbers => numbers.sort((a,b)=>a-b)
    .some((position,index)=>!Number.isSafeInteger(position) || position!==index+1));
}

function renderStock(root) {
  STOCK_VIEW.manufacturersType = '';
  // Root stock catalog must never inherit an invisible legacy filter.
  STOCK_VIEW.itemsFilters = emptyStockFilters();
  const desktop=inventoryDesktop(root);
  if (!inventoryStorageChoices().some(entry=>entry.value===STOCK_VIEW.storageScope))
    STOCK_VIEW.storageScope=INVENTORY_TOTAL_SCOPE;
  root.innerHTML = page([
    context('Остатки',{
      v:null,
      c:null,
    }),
    '<section class="ui-table-stack"><div class="ui-table-totals" data-table-totals-align="edges"><output data-inventory-brand-count aria-label="Количество производителей" aria-live="polite">0</output></div>'+
    '<div data-inventory-stock-group-list'+(desktop?' data-inventory-desktop-table':' data-v2-body-scrollport')+'></div></section>',
  ]);
  // One action order and one storage picker for both viewport sizes.
  const actions=[
    {kind:'filter',data:'data-inventory-root-filter',aria:'Фильтр'},
    {kind:'sort',data:'data-inventory-root-sort',aria:'Сортировка'},
    {label:VIEW_ICON,className:'v2-desktop-tool-icon',data:'data-inventory-desktop-view',aria:'Вид'},
    {label:GROUP_ICON,className:'v2-desktop-tool-icon',data:'data-inventory-desktop-groups',aria:'Группы'},
    {label:DATA_EXCHANGE_ICON,className:'v2-desktop-tool-icon',data:'data-inventory-desktop-excel',aria:'Excel склада'},
    ...(stockOperationChoices().length?[{label:OPERATIONS_MENU_ICON,className:'v2-desktop-tool-icon',data:'data-stock-operations',aria:'Действия',popup:true}]:[]),
    {label:ADD_ICON,variant:'primary',className:'v2-desktop-tool-primary',data:'data-inventory-add-item',aria:'Добавить позицию'},
  ];
  const leading=compactButton({kind:'storage',data:'data-inventory-storage-picker title="Выбрать склад" aria-haspopup="dialog"',aria:'Выбрать склад'});
  const searchMarkup=field({name:'inventoryRootSearch',type:'search',placeholder:'Поиск',autocomplete:'off',data:'data-inventory-root-search'});
  const mobileTools='<div class="ui-header-action-stack"><div class="ui-header-actions">'+
    actions.filter(action=>!action.kind).map(action=>button(action.label,{variant:action.data==='data-inventory-add-item'?'primary':'secondary',data:action.data,aria:action.aria})).join('')+
    '</div><div class="ui-header-query">'+leading+'<div class="ui-search-field">'+searchMarkup+'</div>'+
    actions.filter(action=>action.kind).map(action=>compactButton({kind:action.kind,data:action.data,aria:action.aria})).join('')+'</div></div>';
  const headerRows=desktop?[inventoryDesktopHeader(root,'Остатки',searchMarkup,actions,{leading})].filter(Boolean):setV2ZHeaderRows(root,[mobileTools]);
  const listHost=root.querySelector('[data-inventory-stock-group-list]');
  const brandCount=root.querySelector('[data-inventory-brand-count]');
  if (!desktop&&!headerRows.length) listHost?.parentElement?.insertAdjacentHTML('beforebegin',mobileTools);
  const scopeRows=()=>getInventoryItems().filter(item=>inventoryItemBelongsToStorage(item,STOCK_VIEW.storageScope));
  const search=(headerRows[0]||root)?.querySelector('[data-inventory-root-search]');
  let filters={availability:'',supplier:'',usage:'',category:'',type:'',unit:'',price:''},sort='manual';
  const visibleRows=()=>scopeRows().filter(item=>
    (!normalizedSearch(search?.value)||itemSearchText(item).includes(normalizedSearch(search?.value)))&&matchesStockFilters(item,filters,getInventoryClassificationGroups(),getInventoryStorageLocations()));
  let disposeBrandReorder=()=>{};
  const refresh=()=>{
    disposeBrandReorder();
    const locationId=STOCK_VIEW.storageScope;
    const criteria=inventoryCriterionGroups();
    const first=stockRootCriterion(criteria);
    disposeBrandReorder=renderStockBrandList(listHost,visibleRows(),{
      scope:locationId,
      desktop,
      itemsForView:visibleRows,
      onCount:count=>{if(brandCount.textContent!==String(count))brandCount.textContent=String(count);},
      criteria,
      brandValues:first?.values||[],
      sort,
      onReorder:first&&sort==='manual'&&!normalizedSearch(search?.value)&&!Object.values(filters).some(Boolean) ? async ids=>{
        await reorderInventoryCriterionValues(first.id,ids);
      } : null,
      onReorderError:error=>{
        if(!listHost?.isConnected)return;
        const message=document.createElement('div');
        message.className='form-error';
        message.textContent=error instanceof Error?error.message:'Порядок компаний не сохранился.';
        listHost.prepend(message);
      },
      // Z1 company → native Z2, never a Q with forced item selection.
      onBrandOpen:brand=>openManufacturerStock(root,brand.name,{criteria,itemsForView:scopeRows}),
    });
  };
  const h=headerRows[0]||root;
  search?.addEventListener('input',refresh);
  h?.querySelector('[data-inventory-root-sort]')?.addEventListener('click',event=>inventoryDesktopSort(event.currentTarget,[{value:'manual',label:'По порядку'},...stockSortOptions('manufacturers')],sort,value=>{sort=value;refresh();}));
  h?.querySelector('[data-inventory-root-filter]')?.addEventListener('click',event=>inventoryDesktopFilter(event.currentTarget,filters,state=>'<div class="form-grid">'+
    select({label:'Наличие',name:'availability',value:state.availability,options:[{value:'',label:'Все'},{value:'positive',label:'Есть на складе'},{value:'zero',label:'Нет на складе'},{value:'minimum',label:'На минимуме / ниже'},{value:'target',label:'На цели / ниже'}]})+
    select({label:'Поставщик',name:'supplier',value:state.supplier,options:[{value:'',label:'Все'},...stockFilterOptions(scopeRows(),stockSupplierNames).map(value=>({value,label:value}))]})+
    select({label:'Использование',name:'usage',value:state.usage,options:[{value:'',label:'Любое'},{value:'consume',label:'Расход'},{value:'sale',label:'Продажа'},{value:'both',label:'Расход и продажа'},{value:'track',label:'Только учёт'}]})+
    [['category','Группа',item=>item.category],['type','Значение',item=>productTypeText(item)],['unit','Единица',item=>item.unit]].map(([key,label,read])=>select({label,name:key,value:state[key],options:[{value:'',label:'Все'},...stockFilterOptions(scopeRows(),read).map(value=>({value,label:value}))],searchable:true})).join('')+select({label:'Цена',name:'price',value:state.price,options:[{value:'',label:'Все'},{value:'known',label:'Указана'},{value:'missing',label:'Не указана'}]})+'</div>',value=>{filters=value;refresh();}));
  h?.querySelector('[data-inventory-desktop-view]')?.addEventListener('click',()=>openInventoryProductAppearanceQ(getInventoryItems()[0]?.itemId||'',()=>renderStock(root),STOCK_VIEW.storageScope));
  h?.querySelector('[data-inventory-desktop-groups]')?.addEventListener('click',()=>openInventoryClassificationGroups(refresh,{desktop}));
  const storagePicker=h?.querySelector('[data-inventory-storage-picker]');
  const syncStoragePicker=()=>{
    if(!storagePicker)return;
    const choices=inventoryStorageChoices();
    if(!choices.some(choice=>choice.value===STOCK_VIEW.storageScope))STOCK_VIEW.storageScope=INVENTORY_TOTAL_SCOPE;
    const selected=choices.find(choice=>choice.value===STOCK_VIEW.storageScope);
    const label='Склад: '+selected.label;
    storagePicker.title=label;storagePicker.setAttribute('aria-label',label);
  };
  syncStoragePicker();
  storagePicker?.addEventListener('click',()=>openInventoryStoragePicker(storagePicker,{
    scope:()=>STOCK_VIEW.storageScope,
    onSelect:value=>{STOCK_VIEW.storageScope=value;syncStoragePicker();refresh();},
    onChanged:()=>{syncStoragePicker();refresh();}
  }));
  h?.querySelector('[data-inventory-desktop-excel]')?.addEventListener('click',event=>{const anchor=event.currentTarget;void import('./excel-v2.js').then(m=>m.openInventoryStockExcel(anchor));});
  (h?.querySelector('[data-inventory-add-item]')||root.querySelector('[data-inventory-add-item]'))?.addEventListener('click',event=>
    openStockCreateOptions(root,()=>renderStock(root),{},event.currentTarget));
  h?.querySelector('[data-stock-operations]')?.addEventListener('click',event=>openStockOperations(event.currentTarget,root,refresh));
  refresh();
  // Historical gaps and missing ranks are repaired once through a dedicated
  // capability. Never call old Core's "clear" endpoint: it wrote actual 0s.
  // The server changes ONLY manufacturer-local position values atomically.
  if (!inventoryRankRepairPending && inventoryNeedsPositionRepair(getInventoryItems())) {
    inventoryRankRepairPending = true;
    void repairInventoryPositions().then(() => {
      if (inventoryNeedsPositionRepair(getInventoryItems()))
        throw new Error('Некоторые порядковые номера не восстановлены.');
      if (root.isConnected) renderStock(root);
    }).catch(error => {
      if (root.isConnected) openNotice({
        title:'Нумерация склада',
        message:error instanceof Error ? error.message : 'Не удалось восстановить номера.',
      });
    }).finally(() => { inventoryRankRepairPending = false; });
  }
  notifyContext();
}

function movementOperationChoices(){
  return ['RECEIPT','CONSUMPTION','TRANSFER','WRITE_OFF',...(canUseCapability('inventory.stocktake.access')?['ADJUSTMENT']:[])].map(kind=>({kind,label:movementTitle({kind})}));
}
function openMovementOperations(anchor,root,refresh){
  const menu=mountModal(anchor,modal('<div class="people-action-menu">'+movementOperationChoices().map(({kind,label})=>button(label,{variant:'secondary',data:'data-movement-operation="'+kind+'"'})).join('')+'</div>',{title:'Операция',variant:'x',xRole:'action',surface:'app',className:'people-action-popup'}));
  menu?.querySelectorAll('[data-movement-operation]').forEach(control=>control.addEventListener('click',()=>{
    const kind=control.dataset.movementOperation;
    if(!movementOperationChoices().some(option=>option.kind===kind))return;
    menu.v2Close?.();
    if(kind==='TRANSFER')return openInventoryTransfer(refresh);
    if(kind==='ADJUSTMENT')return openStockTableAudit(root,{scope:INVENTORY_TOTAL_SCOPE,onSaved:refresh});
    return openMovementEditor(root,'',kind,{onSaved:refresh});
  }));
}
// The same document facts drive choices, search, filters and both renderers.
function movementQueryRow(m,itemsById){
  const {code='',name='',personKey='',supplier=false}=m.display;
  const person= supplier ? (name?'supplier:'+name:'') : personKey?'person:'+personKey:code?'code:'+code:name?'name:'+name:'';
  const clientLabel=supplier?name:[code,name].filter(Boolean).join(' · ');
  const procedures=isRecordConsumptionMovement(m)?(m.groups||[]).map(g=>g.name):[m.display.procedure].filter(Boolean);
  const items=(m.lines||[]).map(line=>{
    const item=itemsById.get(String(line.itemId))||{};
    return {value:String(line.itemId||''),label:[line.name||item.name,item.sku].filter(Boolean).join(' · '),text:[item.name,item.manufacturer,item.category,item.productType,...stockIdentitySearchValues(item)].filter(Boolean).join(' ')};
  });
  const stores=[...new Set((m.lines||[]).map(line=>movementLocationLabel(line.storageLocationId||'primary')).filter(Boolean))];
  return {m,person,clientLabel,code,name,procedures,items,stores,kind:movementDesktopOperation(m),
    status:movementDesktopStatus(m)||'__none__',date:String(m.occurredAt||'').slice(0,10),count:(m.lines||[]).length,
    notes:m.notes||'',search:[movementDesktopOperation(m),code,name,...procedures,...(m.groups||[]).flatMap(movementGroupNames),movementDesktopStatus(m),m.notes,movementMoment(m.occurredAt),m.occurredAt,...items.flatMap(item=>[item.label,item.text]),...stores].join(' ')};
}
function movementQueryRows(){const items=new Map(getInventoryItems().map(item=>[String(item.itemId),item]));return workingMovementDocuments().map(m=>movementQueryRow(m,items));}
function movementQueryChoices(rows,read) {
  const values=new Map();
  for(const row of rows)for(const option of read(row)){
    if(!option.value||!option.label)continue;
    if(!values.has(option.value))values.set(option.value,option);
    else if(values.get(option.value).label!==option.label){const current=values.get(option.value);current.meta=[...new Set([current.meta,option.label].filter(Boolean))].join(' · ');}
  }
  return [{value:'',label:'Все'},...[...values.values()].sort((a,b)=>a.label.localeCompare(b.label,'ru',{numeric:true}))];
}
const movementChoices=(rows,read)=>movementQueryChoices(rows,row=>read(row).map(value=>({value,label:value})));
const movementSortChoices=[
  ['recent','Сначала новые'],['oldest','Сначала старые'],['person-asc','Клиент / контрагент: А–Я'],['person-desc','Клиент / контрагент: Я–А'],
  ['code-asc','Код: по возрастанию'],['code-desc','Код: по убыванию'],['kind-asc','Операция: А–Я'],['kind-desc','Операция: Я–А'],
  ['status-asc','Статус: А–Я'],['status-desc','Статус: Я–А'],['count','Больше позиций сначала'],['count-asc','Меньше позиций сначала'],
  ['note-asc','Примечание: А–Я'],['note-desc','Примечание: Я–А']
].map(([value,label])=>({value,label}));
function compareMovementQuery(a,b,mode){
  const delta=(Date.parse(b.m.occurredAt)||0)-(Date.parse(a.m.occurredAt)||0);
  if(mode==='recent'||mode==='oldest')return mode==='recent'?delta:-delta;
  if(mode==='count'||mode==='count-asc')return (a.count-b.count)*(mode==='count'? -1:1)||delta;
  const [key,direction]=mode.split('-');
  const field={person:'name',code:'code',kind:'kind',status:'status',note:'notes'}[key];
  return (field?String(a[field]||'').localeCompare(String(b[field]||''),'ru',{numeric:true})*(direction==='desc'?-1:1):0)||delta;
}
function renderMovements(root) {
  const desktop=inventoryDesktop(root);
  root.innerHTML = `${context('Движения', {
    c: null,
  })}<div class="ui-table-totals" data-table-totals-align="start"><output data-movement-selection-total aria-live="polite">0 / 0</output></div><div data-inventory-movement-register${desktop?' data-inventory-desktop-table':''}></div>`;
  const movementExcel={label:DATA_EXCHANGE_ICON,className:'v2-desktop-tool-icon',data:'data-inventory-movement-excel',aria:'Excel движений'};
  const mobileMovementTools='<div class="ui-header-action-stack"><div class="ui-header-actions">'+button(movementExcel.label,{variant:'secondary',data:movementExcel.data,aria:movementExcel.aria})+button(ADD_ICON,{variant:'primary',data:'data-inventory-add-movement',aria:'Добавить движение'})+'</div><div class="ui-header-query">'+stockSearchField('','data-inventory-movement-search','Клиент, код, позиция…')+compactButton({kind:'filter',data:'data-inventory-movement-filter aria-pressed="false"',aria:'Фильтр'})+compactButton({kind:'sort',data:'data-inventory-movement-sort',aria:'Сортировка'})+'</div></div>';
  const header=desktop?inventoryDesktopHeader(root,'Движения',field({name:'inventoryMovementSearch',type:'search',placeholder:'Поиск',autocomplete:'off',data:'data-inventory-movement-search'}),[
    {kind:'filter',data:'data-inventory-movement-filter',aria:'Фильтр'},
    {kind:'sort',data:'data-inventory-movement-sort',aria:'Сортировка'},
    movementExcel,
    {label:ADD_ICON,variant:'primary',className:'v2-desktop-tool-primary',data:'data-inventory-add-movement',aria:'Добавить движение'},
  ]):setV2ZHeaderRows(root,[mobileMovementTools])[0];
  if(!desktop&&!header)root.insertAdjacentHTML('afterbegin',mobileMovementTools);
  const host=root.querySelector('[data-inventory-movement-register]');
  const tools=header||root;
  const selected=new Set();
  let visibleRows=[];
  function syncSelection(){
    const shown=visibleRows.filter(row=>selected.has(row.movementId)).length;
    const total=root.querySelector('[data-movement-selection-total]');
    total.textContent=visibleRows.length+' / '+shown;
    total.setAttribute('aria-label','Всего документов: '+visibleRows.length+'; выбрано: '+shown);
    const all=host?.querySelector('[data-movement-document-all]');
    if(all){all.checked=shown>0&&shown===visibleRows.length;all.indeterminate=shown>0&&shown<visibleRows.length;}
  }
  host?.addEventListener('change',event=>{
    const check=event.target;
    if(check.matches('[data-movement-document-all]')){
      for(const row of visibleRows){if(check.checked)selected.add(row.movementId);else selected.delete(row.movementId);}
      host.querySelectorAll('[data-movement-document-check]').forEach(rowCheck=>{rowCheck.checked=check.checked;});
    }else if(check.matches('[data-movement-document-check]')){
      if(check.checked)selected.add(check.dataset.movementDocumentCheck);else selected.delete(check.dataset.movementDocumentCheck);
    }else return;
    syncSelection();
  });
  if(host){
    const search=tools.querySelector('[data-inventory-movement-search]');
    let filters={kind:'',status:'',client:'',procedure:'',item:'',store:'',count:'',note:'',from:'',to:''},sort='recent';
    const refresh=()=>{
      const words=normalizedSearch(search?.value||'').replaceAll('ё','е').split(/\s+/).filter(Boolean);
      const term=words.join(' ');
      const rows=movementQueryRows()
        .filter(row=>(!filters.kind||row.kind===filters.kind)&&(!filters.status||row.status===filters.status)
          &&(!filters.client||row.person===filters.client)&&(!filters.procedure||row.procedures.includes(filters.procedure))
          &&(!filters.item||row.items.some(item=>item.value===filters.item))&&(!filters.store||row.stores.includes(filters.store))
          &&(!filters.count||String(row.count)===filters.count)&&(!filters.note||(filters.note==='yes'?Boolean(row.notes):!row.notes))
          &&(!filters.from||row.date>=filters.from)&&(!filters.to||row.date<=filters.to)
          &&words.every(word=>normalizedSearch(row.search).replaceAll('ё','е').includes(word)))
        .sort((a,b)=>compareMovementQuery(a,b,sort)).map(row=>row.m);
      visibleRows=rows;
      host.innerHTML=desktop?(rows.length?inventoryTable(rows,[
        {key:'select',label:'',narrow:true,header:()=>compactCheck({data:'data-movement-document-all',aria:'Выбрать все показанные документы'}),render:m=>movementDocumentCheck(m,selected)},
        {key:'date',label:'Дата / время',render:m=>{const parts=shortDateTimeParts(m.occurredAt||'');return movementTwoLine(parts.date,parts.time);}},
        {key:'person',label:'Клиент / контрагент',render:m=>movementTwoLine(m.display.code,m.display.name)},
        {key:'movement',label:'Операция',render:m=>inventoryRowButton(movementDesktopOperation(m),'data-inventory-movement',m.movementId)},
        {key:'status',label:'Статус',render:m=>escapeHtml(movementDesktopStatus(m))},
        {key:'count',label:'Позиций',narrow:true,render:m=>String((m.lines||[]).length)},
        {key:'note',label:'Примечание',render:m=>escapeHtml(m.notes)},
      ],'Движения'):emptyState('Движений не найдено')):movementJournalMarkup(rows,Boolean(term||Object.values(filters).some(Boolean)),selected);
      syncSelection();
      if(desktop)bindInventoryTableRows(host,'[data-inventory-movement]',control=>openMovementDetails(root,control.dataset.inventoryMovement));
      else host.querySelectorAll('[data-inventory-movement]').forEach(control=>control.addEventListener('click',()=>openMovementDetails(root,control.dataset.inventoryMovement)));
    };
    search?.addEventListener('input',refresh);
    tools.querySelector('[data-inventory-movement-sort]')?.addEventListener('click',event=>inventoryDesktopSort(event.currentTarget,movementSortChoices,sort,value=>{sort=value;refresh();}));
    tools.querySelector('[data-inventory-movement-filter]')?.addEventListener('click',event=>{
      const rows=movementQueryRows();
      inventoryDesktopFilter(event.currentTarget,filters,state=>'<div class="form-grid">'+
        select({label:'Операция',name:'kind',value:state.kind,options:movementChoices(rows,r=>[r.kind])})+
        select({label:'Статус',name:'status',value:state.status,options:movementQueryChoices(rows,r=>[{value:r.status,label:r.status==='__none__'?'Не указан':r.status}])})+
        select({label:'Клиент / контрагент',name:'client',value:state.client,options:movementQueryChoices(rows,r=>[{value:r.person,label:r.clientLabel}]),searchable:true,placeholder:'Имя или код'})+
        select({label:'Услуга',name:'procedure',value:state.procedure,options:movementChoices(rows,r=>r.procedures),searchable:true})+
        select({label:'Позиция',name:'item',value:state.item,options:movementQueryChoices(rows,r=>r.items),searchable:true,placeholder:'Название или артикул'})+
        select({label:'Склад',name:'store',value:state.store,options:movementChoices(rows,r=>r.stores)})+
        select({label:'Количество позиций',name:'count',value:state.count,options:movementChoices(rows,r=>[String(r.count)])})+
        select({label:'Примечание',name:'note',value:state.note,options:[{value:'',label:'Все'},{value:'yes',label:'Есть'},{value:'no',label:'Нет'}]})+
        '<div class="form-grid form-grid--two">'+datePicker({name:'from',value:state.from,placeholder:'С даты',anchored:true,allowClear:true,modalSurface:'app'})+
        datePicker({name:'to',value:state.to,placeholder:'По дату',anchored:true,allowClear:true,modalSurface:'app'})+'</div></div>',value=>{filters=value;refresh();});
    });
    tools.querySelector('[data-inventory-add-movement]')?.addEventListener('click',event=>openMovementOperations(event.currentTarget,root,refresh));
    refresh();
  }
  tools.querySelector('[data-inventory-movement-excel]')?.addEventListener('click',event=>{const anchor=event.currentTarget;void import('./excel-v2.js').then(m=>m.openInventoryMovementExcel(anchor,visibleRows.filter(row=>selected.has(row.movementId)).map(row=>({...row,operation:[movementDesktopOperation(row),movementDesktopStatus(row)].filter(Boolean).join(' · ')}))));});
  notifyContext();
}

async function renderOrders(root) {
  await renderInventoryOrders(root);
  notifyContext();
}

export async function renderInventory(root, section = 'stock') {
  root.innerHTML = emptyState('Склад', 'Загружаем данные…');
  try {
    await Promise.all([
      // Reuse a confirmed stock read when navigating rapidly among its tabs.
      // Explicit stocktake and correction still force a fresh read.
      loadInventory({ preferRecent: true }),
      // A direct Mobile entry into Movements must not depend on first opening
      // Journal (Desktop's calendar already requests the same cached state).
      ...(section==='movements'&&(canUseCapability('journal.day.access')||canUseCapability('journal.month.access')||canUseCapability('people.access'))?[
        import('../runtime/business-state.js').then(({loadBusinessState})=>loadBusinessState())
          .catch(error=>console.warn('Movement identity context unavailable',error)),
      ]:[]),
      ...(section === 'stock' || section === 'movements' ? [
        // Older Core builds may not yet have deployed the criteria migration.
        // Never make the entire stock catalog disappear in that case.
        loadInventoryCriteria().catch(error=>{
          console.error('Inventory criteria unavailable',error);
        }),
      ] : []),
    ]);
  } catch (error) {
    root.innerHTML = emptyState('Склад недоступен', error instanceof Error ? error.message : 'Не удалось загрузить данные.');
    return () => {};
  }

  if (section === 'movements') renderMovements(root);
  else if (section === 'orders') await renderOrders(root);
  else renderStock(root);
  return () => {};
}
