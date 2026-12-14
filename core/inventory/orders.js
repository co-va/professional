import { stockIdentitySearchValues } from './stock-identity.js';
import {inventoryDesktop,inventoryDesktopHeader,inventoryDesktopFilter,inventoryDesktopSort,inventoryTable,inventoryRowButton,bindInventoryTableRows,applyInventoryTableHierarchy} from './desktop.js';
import {
  actionBlock, button, compactButton, datePicker, emptyState, field, textareaField, initDatePickers,
  modal, mountModal, mountV2ZLayer, openNotice, setV2ZHeaderRows,
  select, list, initCalendar, paymentMethods, initPaymentMethods, v2ListEntries, v2ListEntry, v2ZLayer,
  workspaceHeaderContext, v2Section,
} from '../../ui/ui.js';
import { canUseCapability } from '../access.js';
import { DATA_EXCHANGE_ICON, COUNTERPARTY_ICON } from '../../ui/buttons/index.js';
import { compactCheck } from '../../ui/selection/check-list.js';
import { inventoryStockBalanceInThresholdUnits, inventoryPurchaseStockLabels } from './completeness.js';
import { inventoryCriterionGroups } from './classification.js';
import { getProfile } from '../profile/data.js';
import { localDateKey } from '../time/index.js';
import { orderDraftStorageKey,readOrderDraft,writeOrderDraft,remainingOrderDraft } from './order-drafts.js';
import { stockRootCriterion, stockNestedCriteria, stockOperationItems, stockOperationLevels, stockOperationCompanies } from './stock-catalog.js';
import { getAuthToken } from '../auth.js';
import { moveDesktopQTool } from '../../ui/v2/z-layout.js';
import { groupMobileCatalogRows, mobileCatalogTable, mobileCatalogRow } from './catalog-ui.js';
import { stockTableCatalogQuote } from './stock-table-values.js';
import { escapeHtml } from '../../ui/utils/escape-html.js';
import {
  getInventoryItem, getInventoryItems, getInventoryOrder, getInventoryOrders,
  getInventorySupplierClaims,
  inventoryOrderSuggestions,
} from './data.js';
import {
  createInventoryPurchaseOrder, updateInventoryPurchaseOrder, updateInventoryPurchaseOrderNote, correctInventoryPurchaseOrder,
  deleteInventoryPurchaseOrder, payInventoryPurchaseOrder, cancelInventoryPurchaseOrderPayment, cancelReceivedInventoryPurchaseOrder,
  receiveInventoryPurchaseOrder, receiveReconciledInventoryOrder, deferInventoryOrderPositions, undoDeferredInventoryOrderPosition, loadInventory,
  previewPurchaseOrderReplacementRecovery,recoverPurchaseOrderReplacement,
} from './service.js';
import { loadWalletCatalog } from '../runtime/auxiliary-state.js';
import { openInventoryOrderExportMenu, ORDER_SHARE_ICON } from './order-export.js';
import { availableWarehouses, openReturnToSupplierQ, openSupplierRefundQ } from './movement-supplier-return.js';

// Only existing SHAD UI: shared Q, Z2, header, form fields, V and V2 list.
const amount = n => Number(n || 0).toLocaleString('ru-RU', { maximumFractionDigits: 2 }).replaceAll('\u00a0', ' ');
const rubles = n => `${amount(n)} ₽`;
const manufacturer = row => String(row.manufacturer || '').trim() || 'Без производителя';
const searchText = row => [row.name,row.catalogName, manufacturer(row), ...stockIdentitySearchValues(row), row.productType, row.category].join(' ').toLocaleLowerCase('ru-RU');
const packSize = row => {
  const size = Number(row.packageSize ?? row.packageQuantity);
  return Number.isFinite(size) && size > 0 ? size : 1;
};
const isTube = row => ['г', 'гр', 'гр.', 'грамм', 'граммы'].includes(String(row.unit || '').toLocaleLowerCase('ru-RU'));
const ORDER_RETURN_ICON='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 5 4 10l5 5M4 10h10a5 5 0 0 1 5 5v4"/></svg>';
const ORDER_MODES = [
  { value: 'target', label: 'К заказу' },
  { value: 'minimum', label: 'Минимум' },
  { value: 'all', label: 'Весь каталог' },
];
const DESKTOP_ORDER_MODES = [
  {value:'all',label:'Каталог'},
  {value:'target',label:'Минимальный остаток'},
  {value:'minimum',label:'Критический остаток'},
];

const orderThresholdMatches=(item,mode)=>{
  if(mode==='all')return true;
  if(item.orderCatalogRow){item=item.orderStock;if(!item)return false;}
  const raw=mode==='minimum'?item.minStock:item.targetStock;
  const balance=inventoryStockBalanceInThresholdUnits(item);
  if(raw==null||raw===''||balance==null||!Number.isFinite(balance)||balance<0)return false;
  const threshold=Number(raw);
  if(!Number.isFinite(threshold)||threshold<0)return false;
  if(mode==='minimum'&&threshold===0&&item.targetStock!==null&&item.targetStock!==undefined&&item.targetStock!==''&&Number(item.targetStock)===0)return false;
  return mode==='minimum'?balance<=threshold+1e-9:threshold>0&&balance<threshold-1e-9;
};
const orderReceiptUnit=item=>{
  const unit=String(item.receiptUnit||item.unit||'').trim().toLocaleLowerCase('ru-RU').replace(/\.$/,'');
  return ['уп','упак','упаковка','упаковки','упаковок','pack','package'].includes(unit)?'уп.':'шт.';
};
// Match Stocktake's numbered title and actual balance, not the recommendation.
const orderItemLabel = item => {
  const number = Number(item.position);
  const prefix = Number.isSafeInteger(number) && number > 0 ? `№ ${number}` : 'Без №';
  return `${prefix} · ${item.name}`;
};
const stockQuantity = value => (Number(value) || 0).toLocaleString('ru-RU', {
  maximumFractionDigits: 3,
}).replaceAll('\u00a0', ' ');
const orderDemandLabels=item=>inventoryPurchaseStockLabels(item.orderCatalogRow?item.orderStock:item);
const orderDemandLabel=item=>{const values=orderDemandLabels(item);return values.target+' / '+values.minimum;};
const orderDemandStack=item=>{const values=orderDemandLabels(item);return '<span class="inventory-threshold-stack"><strong>'+escapeHtml(values.target)+'</strong><span>'+escapeHtml(values.minimum)+'</span></span>';};
const orderItemBalance = item => {
  if(item.orderCatalogRow&&!item.orderStock)return 'Остаток не связан';
  const stock=item.orderStock||item;
  return isTube(stock)
    ? `${stock.containerCount == null ? '— тюб.' : `${stockQuantity(stock.containerCount)} тюб.`} · ${stockQuantity(stock.balance)} ${stock.unit}`
    : `${stockQuantity(stock.balance)} ${stock.unit}`;
};
const dateLabel = value => value ? new Date(value).toLocaleDateString('ru-RU') : '';
const statusLabel = status => ({ formed: 'Сформирован', paid: 'Оплачен', received: 'Получен' }[status] || status);
export const orderNumber = id => {
  const number=String(getInventoryOrder(id)?.displayNumber||'');
  return number?number.replace(/^\d+(?=-|$)/,part=>part.padStart(6,'0')):
    String(id || '').replaceAll('-', '').slice(0,12).toUpperCase();
};
// Order lines retain their name in Core. Use available catalog article/barcode
// only as secondary supplier information: never show internal warehouse rank.
// Canonical dense List rows for a supplier document, not V2 entity cards.
const orderLineArticle=(line,stock=getInventoryItem(line.itemId))=>{
  const offer=line.offerId?stock?.supplierOffers?.find(row=>String(row.offerId)===String(line.offerId)):null;
  return {sku:String(line.sku??offer?.supplierSku??(line.offerId?'':stock?.sku)??'').trim(),
    barcode:String(line.barcode??offer?.barcode??(line.offerId?'':stock?.barcode)??'').trim()};
};
const supplierOrderLine = line => {
  const catalog = getInventoryItem(line.itemId);
  const name = String(line.name || catalog?.name || '').trim();
  const {sku,barcode}=orderLineArticle(line,catalog);
  const article = sku ? 'Арт. ' + sku : barcode ? 'Штрихкод ' + barcode : '';
  return {
    title: article || name || 'Без названия',
    secondary: article && name ? name : '',
    right: Number(line.packPrice) > 0
      ? [String(line.packages) + ' шт. × ' + rubles(line.packPrice),
        rubles(Number(line.packages) * Number(line.packPrice))]
      : [String(line.packages) + ' шт.'],
    interactive: false,
  };
};
// Supplier catalog prices are current offers, not confirmed invoice prices.
// Never use another supplier's primary offer for a named order.
const orderSupplierQuote = (item, supplier = '', requestedOfferId = '', identity = item) => {
  const offers = Array.isArray(item?.supplierOffers) ? item.supplierOffers : [];
  const normalized = value => String(value || '').trim().replace(/\s+/g, ' ').toLocaleLowerCase('ru-RU');
  const name = normalized(supplier);
  const matching = name ? offers.filter(offer => normalized(offer.supplier) === name) : offers;
  if (!matching.length) return null;
  const sku=normalized(identity?.sku),barcode=normalized(identity?.barcode);
  const exact=matching.filter(row=>(sku||barcode)&&(!sku||normalized(row.supplierSku)===sku)&&(!barcode||normalized(row.barcode)===barcode));
  const offer = requestedOfferId ? matching.find(row=>String(row.offerId)===String(requestedOfferId))
    : exact.length===1 ? exact[0] : matching.length===1 ? matching[0]
      : !name ? matching.find(row=>row.offerId&&row.offerId===item.primaryOfferId) : null;
  if (!offer) return null;
  const stockUnit = String(item.unit || '').trim().toLocaleLowerCase('ru-RU');
  const receiptUnit = String(item.receiptUnit || item.unit || '').trim().toLocaleLowerCase('ru-RU');
  const rawSize = Number(item.packageQuantity ?? item.netPackageWeight);
  const stockPerPack = Number.isFinite(rawSize) && rawSize > 0 ? rawSize
    : stockUnit === 'шт.' && receiptUnit === 'шт.' ? 1 : null;
  const offeredSize = Number(offer.unitsPerOffer);
  const pricePerPack = sourcePrice => {
    const amount = sourcePrice == null ? null : Number(sourcePrice);
    if (amount == null || !Number.isFinite(amount) || amount < 0) return null;
    // Normalize only when the supplier pack and stock pack are both known.
    if (stockPerPack != null && Number.isFinite(offeredSize) && offeredSize > 0)
      return Math.round((amount / offeredSize * stockPerPack + Number.EPSILON) * 100) / 100;
    // The exact SKU quote is still available for an order. Show that quoted
    // amount unchanged, never divide or multiply by an invented quantity.
    return amount;
  };
  // Base price and previously negotiated purchase price are different facts.
  // Invoice edits never update the supplier's base price.
  const price = pricePerPack(offer.listPrice);
  const offeredPrice = offer.effectivePrice ?? offer.actualPrice
    ?? (offer.listPrice == null ? null
      : Number(offer.listPrice) * (1 - Number(offer.discountPercent || 0) / 100));
  const expectedPrice = pricePerPack(offeredPrice);
  return { offerId: offer.offerId || '', price, expectedPrice,sku:offer.supplierSku||'',barcode:offer.barcode||'' };
};
// Only a formed order may receive a missing price. An existing stored or
// handwritten price is never replaced by a later supplier catalogue.
function orderLineWithSupplierPrice(line,supplier){
  if(!String(supplier||'').trim())return line;
  const item=getInventoryItem(line.itemId);
  const quote=orderSupplierQuote(item,supplier,line.offerId||'',line)||orderSupplierQuote(item,supplier,'',line);
  if(!quote?.offerId)return line;
  const price=Number(quote.expectedPrice??quote.price);
  const sku=quote.sku||line.sku,barcode=quote.barcode||line.barcode;
  const packPrice=!(Number(line.packPrice)>0)&&price>0?price:line.packPrice;
  if(quote.offerId===line.offerId&&sku===line.sku&&barcode===line.barcode&&packPrice===line.packPrice)return line;
  return {...line,offerId:quote.offerId,sku,barcode,packPrice};
}
const orderLineWrite=line=>({itemId:line.itemId,packages:Number(line.packages),packPrice:Number(line.packPrice)||0,
  ...(line.offerId?{offerId:line.offerId}:{}),...(line.sku!=null?{sku:line.sku}:{}),...(line.barcode!=null?{barcode:line.barcode}:{})});
const orderPriceInput = (raw) => {
  const text = String(raw ?? '').trim().replace(',', '.');
  if (!text) return null;
  const value = Number(text);
  return Number.isFinite(value) && value >= 0 && value <= 100000000
    ? Math.round(value * 100) / 100 : NaN;
};
const headSearch = data => `<div class="ui-search-field">${field({
  name: 'inventoryOrderSearch', type: 'search', autocomplete: 'off',
  placeholder: 'Название, производитель, артикул…', data,
})}</div>`;

function sortedItems(items, mode = 'position') {
  return [...items].sort((a, b) => {
    const aCompany = manufacturer(a), bCompany = manufacturer(b);
    const company = aCompany.localeCompare(bCompany, 'ru', { numeric: true });
    if (company) return company;
    if (mode === 'name') return String(a.name).localeCompare(String(b.name), 'ru', { numeric: true });
    if (mode === 'quantity') return Number(b.packages || b.suggestedQuantity || 0) - Number(a.packages || a.suggestedQuantity || 0);
    const rank = row => Number(row.position) > 0 ? Number(row.position) : Number.MAX_SAFE_INTEGER;
    return rank(a) - rank(b)
      || String(a.name).localeCompare(String(b.name), 'ru', { numeric: true });
  });
}

// Desktop catalog sorting follows the same position/name directions as Stock.
const ORDER_CATALOG_SORT_OPTIONS=[
  {value:'position-asc',label:'По порядку'},
  {value:'position-desc',label:'В обратном порядке'},
  {value:'name-asc',label:'Название А—Я'},
  {value:'name-desc',label:'Название Я—А'},
];
function sortOrderCatalogRows(items,mode){
  const byName=(a,b)=>String(a.name||'').localeCompare(String(b.name||''),'ru',{numeric:true,sensitivity:'base'});
  const rank=item=>Number(item.position)>0?Number(item.position):Number.MAX_SAFE_INTEGER;
  return [...items].sort((a,b)=>{
    if(mode==='name-asc')return byName(a,b);
    if(mode==='name-desc')return byName(b,a);
    const difference=rank(a)-rank(b);
    return (mode==='position-desc'?-difference:difference)||byName(a,b);
  });
}

function orderListMarkup(root, desktop = false) {
  const status = String(root.dataset.inventoryOrdersStatus || '');
  const supplier = String(root.dataset.inventoryOrdersSupplier || '');
  const sorting = String(root.dataset.inventoryOrdersSort || 'recent');
  const query=String(root.dataset.inventoryOrdersQuery||'').trim().toLocaleLowerCase('ru');
  const orders = getInventoryOrders().filter(order =>
    (!status || order.status === status) && (!supplier || order.supplier === supplier)
    &&(!query||[orderNumber(order.orderId),order.supplier,order.note,statusLabel(order.status)].join(' ').toLocaleLowerCase('ru').includes(query)));
  if (!orders.length) return emptyState(
    getInventoryOrders().length ? 'Заказы не найдены' : 'Заказов пока нет',
    getInventoryOrders().length ? 'Измените фильтр.' : 'Нажмите +, чтобы сформировать заказ.',
  );
  const stamp=order=>Date.parse(order.createdAt)||0;
  if (sorting === 'oldest') orders.sort((a, b) => stamp(a) - stamp(b));
  else if (sorting === 'price') orders.sort((a, b) => Number(b.total) - Number(a.total));
  else orders.sort((a, b) => stamp(b) - stamp(a));
  if(desktop)return inventoryTable(orders,[
    {key:'date',label:'Дата',render:order=>escapeHtml(dateLabel(order.createdAt))},
    {key:'order',label:'Заказ',render:order=>inventoryRowButton('№ '+orderNumber(order.orderId),'data-inventory-order',order.orderId)},
    {key:'supplier',label:'Поставщик'},
    {key:'status',label:'Статус',render:order=>escapeHtml(statusLabel(order.status))},
    {key:'count',label:'Позиций',narrow:true,render:order=>String((order.lines||[]).length)},
    {key:'total',label:'Сумма',narrow:true,render:order=>escapeHtml(order.total==null?'':rubles(order.total))},
    {key:'note',label:'Примечание'},
  ],'Заказы');
  return v2ListEntries(orders.map(order => v2ListEntry({
    title: 'Заказ № ' + orderNumber(order.orderId),
    subtitle: [dateLabel(order.createdAt), order.supplier,
      order.note ? String(order.note).slice(0, 90) : ''].filter(Boolean).join(' · '),
    rightTop: statusLabel(order.status),
    rightBottom: (order.lines || []).length + ' поз.',
    interactive: true,
    data: `data-inventory-order="${escapeHtml(order.orderId)}"`,
    aria: 'Открыть заказ',
    initial: '',
  })));
}

function refreshOrderList(root) {
  const host = root.querySelector('[data-inventory-orders-list]');
  if (!host) return;
  host.innerHTML = orderListMarkup(root, inventoryDesktop(root));
  bindInventoryTableRows(host,'[data-inventory-order]',node=>openInventoryOrderZ(root,node.dataset.inventoryOrder));
}

function suggestedPacks(row) {
  const needed = Math.max(0, Number(row.suggestedQuantity) || 0);
  return Math.max(1, Math.ceil(needed / packSize(row)));
}

// Q1 owns selection criteria; Q2 owns the ready-to-fill order. The second Q
// uses the same shared compactCheck and included/excluded row pattern as
// Stocktake. A purchase order is persisted only on the Q2 confirmation.
function initialOrderLines(catalog, recommendations, manufacturerFilter = '', existing = null, seedItemIds = []) {
  const suggestionById = new Map(recommendations.map(row => [row.itemId, row]));
  const selected = new Map();
  if (existing) {
    for (const line of existing.lines || []) {
      selected.set(line.itemId, Number(line.packages) || 1);
    }
  } else if (seedItemIds.length) {
    const seed = new Set(seedItemIds.map(String));
    for (const item of catalog) {
      if (seed.has(String(item.itemId))) selected.set(item.itemId, 1);
    }
  } else {
    for (const item of catalog) {
      const suggestion = suggestionById.get(item.itemId);
      if (suggestion && (!manufacturerFilter || manufacturer(item) === manufacturerFilter)) {
        selected.set(item.itemId, suggestedPacks(suggestion));
      }
    }
  }
  return { suggestionById, selected };
}

function openInventoryOrderReview(root, { mode = 'target', supplier = '', manufacturerFilter = '', sorting = 'position', directSuppliers = null, fullCatalog = false, stockOnly = false, manufacturerScope = '', combined = false } = {}, existing = null, onSaved = () => {}, seedItemIds = []) {
  const direct=Array.isArray(directSuppliers)&&(fullCatalog||seedItemIds.length>0)&&!existing;
  const mobileTable=direct&&fullCatalog&&!inventoryDesktop(root);
  const nativeCombined=direct&&fullCatalog&&combined;
  const desktopCombined=nativeCombined&&!mobileTable;
  const legacyMobile=mobileTable&&!nativeCombined;
  const seed=new Set(seedItemIds.map(String));
  const catalog = combined?[]:stockOperationItems(getInventoryItems(),manufacturerScope).filter(item=>stockOnly&&seed.size?seed.has(String(item.itemId)):!direct||fullCatalog||seed.has(String(item.itemId)));
  const quoteFor=item=>combined&&item.stockOrderQuote?item.stockOrderQuote:fullCatalog&&item.orderCatalogRow?{price:item.orderCatalogPrice,expectedPrice:item.orderCatalogPrice}:stockOnly?(item.stockOrderQuote||null):direct&&!supplier?null:orderSupplierQuote(item,supplier);
  const preliminaryPrice=item=>{
    const quote=stockTableCatalogQuote(item);
    const price=orderPriceInput(quote.discounted??quote.full??item.referencePrice??(item.basePriceSource==='primary-offer'?item.basePrice:null));
    return Number.isFinite(price)?price:null;
  };
  const displayPrice=item=>{
    if(fullCatalog&&!supplier&&!combined)return preliminaryPrice(item);
    const quote=quoteFor(item);
    const price=orderPriceInput(quote?.expectedPrice??quote?.price);
    return Number.isFinite(price)?price:null;
  };
  let currentMode = mode;
  const recommendations = currentMode === 'all' ? [] : inventoryOrderSuggestions(currentMode);
  const { suggestionById, selected } = initialOrderLines(catalog, recommendations, manufacturerFilter, existing, seedItemIds);
  // Outstanding rows and next supplier selection are independent.
  const chosen=new Set();
  if(fullCatalog)for(const item of catalog)if(!selected.has(item.itemId))selected.set(item.itemId,1);
  let visibleIds=new Set(selected.keys());
  const orderIncludes=item=>selected.has(item.itemId)&&(!direct||chosen.has(item.itemId));
  const manuallyChanged = new Set((existing?.lines || []).map(line => line.itemId));
  const rows = sortedItems(catalog.map(item => ({
    ...item,
    suggestedQuantity: suggestionById.get(item.itemId)?.suggestedQuantity || 0,
    urgency: suggestionById.get(item.itemId)?.urgency || '',
  })), sorting);
  const indexByItem = new Map(rows.map((item, index) => [item.itemId, index]));
  const warehouseRows=fullCatalog?[...rows]:[];
  const existingByItem = new Map((existing?.lines || []).map(line => [line.itemId, line]));
  const rowMarkup = (item, index) => {
    const included = selected.has(item.itemId);
    const quantity = selected.get(item.itemId) || (item.suggestedQuantity > 0 ? suggestedPacks(item) : 1);
    const label = orderItemLabel(item);
    const oldLine = existingByItem.get(item.itemId);
    const quote = quoteFor(item);
    const oldPrice = oldLine?.packPrice == null ? null : Number(oldLine.packPrice);
    // When revisiting a formed order, never silently replace its saved
    // invoice price with a newly imported supplier price. The explicit
    // "Подставить цены прайса" action is the only way to do that.
    const suggestedPrice = oldLine
      ? (oldPrice != null && Number.isFinite(oldPrice) && oldPrice > 0 ? oldPrice : quote?.expectedPrice??quote?.price)
      : quote?.expectedPrice ?? quote?.price;
    // The shared data-edit-row already places a compact numeric field beside
    // the product, not under a separate full-width input.
    const quantityField = field({
      label: '', placeholder: '', name: 'orderPackages-' + index,
      type: 'number', min: '1', step: '1', inputmode: 'numeric',
      value: String(quantity), disabled: !included,
    }).replace('<label class="field">',
      '<label class="field" data-inventory-order-fields' + (included ? '' : ' hidden') + '>');
    return '<section data-inventory-order-row="' + index + '">' +
      '<div class="data-edit-row">' +
        '<div class="field-inline-label">' +
          compactCheck({
            label: '', checked: included, data: 'data-inventory-order-include="' + index + '"',
            aria: 'Включить в заказ ' + label,
          }) +
          '<span class="data-edit-row__name">' +
            '<strong title="' + escapeHtml(label) + '">' + escapeHtml(label) + '</strong>' +
            '<small data-inventory-order-balance>' + escapeHtml(orderItemBalance(item)) + '</small>' +
          '<small>Мин. / Крит. '+escapeHtml(orderDemandLabel(item))+'</small>' +
          '</span>' +
        '</div>' +
        quantityField +
      '</div>' +
      '<div data-inventory-order-price-row' + (included ? '' : ' hidden') + '>' +
        '<div class="inventory-editor-row">' +
          field({ label: 'Прайс, ₽', value: quote?.price == null ? '' : String(quote.price),
            name: 'orderQuote-' + index, readonly: true }) +
          field({ label: 'Цена в заказе, ₽', name: 'orderPrice-' + index, type: 'number',
            min: '0', max: '100000000', step: '0.01', inputmode: 'decimal',
            value: suggestedPrice == null ? '' : String(suggestedPrice), disabled: !included }) +
        '</div>' +
        '<small data-inventory-order-price-difference></small>' +
      '</div>' +
      '</section>';
  };
  const includedRows = direct?'':rows.map((item, index) => selected.has(item.itemId) ? rowMarkup(item, index) : '').join('');
  const excludedRows = direct?'':rows.map((item, index) => !selected.has(item.itemId) ? rowMarkup(item, index) : '').join('');
  const mobileOrderRows=()=>{
    return mobileCatalogTable(rows,'data-order-mobile-list',(item,index)=>{
      const price=displayPrice(item);
      const demand=orderDemandLabels(item);
      return mobileCatalogRow({attribute:'data-inventory-order-row="'+index+'"',
        check:compactCheck({data:'data-order-seed-check="'+index+'"',aria:'Включить в заказ '+item.name}),
        identity:list({className:'ui-list--dense',items:[{title:item.name,secondary:demand.balance}]}),
        cells:'<div class="inventory-order-mobile-thresholds" title="'+escapeHtml('Критический: '+demand.minimum+'; Минимальный: '+demand.target)+'" aria-label="'+escapeHtml('Критический: '+demand.minimum+'; Минимальный: '+demand.target)+'"><span class="inventory-threshold-stack"><strong>'+escapeHtml(demand.minimum)+'</strong><span>'+escapeHtml(demand.target)+'</span></span></div>'+
        '<div class="inventory-order-mobile-quantity">'+field({label:'',name:'orderPackages-'+index,type:'number',min:'1',max:'100000',step:'1',inputmode:'numeric',value:'',placeholder:'',aria:'Заказ: '+item.name+', '+orderReceiptUnit(item)})+'</div>'+
        '<input type="hidden" name="orderPrice-'+index+'" value="'+escapeHtml(price==null?'':String(price))+'">'+
        '<div class="inventory-order-mobile-money"><span data-order-unit-price title="Цена за единицу">'+(price==null?'—':escapeHtml(amount(price)))+'</span><strong data-inventory-order-line-total="'+index+'" title="Итоговая сумма">—</strong></div>'});
    });
  };
  const groupMobileOrderRows=(host,ordered,levels)=>{
    const container=host.querySelector('[data-order-mobile-list]');
    const nodes=new Map([...container.querySelectorAll('[data-inventory-order-row]')].map(node=>[rows[Number(node.dataset.inventoryOrderRow)]?.itemId,node]));
    return groupMobileCatalogRows(container,ordered,levels,{nodes,selected:chosen,expanded:expandedGroups,criteria:inventoryCriterionGroups(),visibleIds,groupAttribute:'data-order-group-check'});
  };
  const combinedCheck=(item,index)=>compactCheck({disabled:!item.orderCompany,data:'data-order-seed-check="'+index+'"',aria:'Включить в заказ '+item.name});
  const combinedName=(item,index)=>'<span class="inventory-order-seed-name" data-inventory-order-row="'+index+'" title="'+escapeHtml(item.name)+'">'+escapeHtml(item.name)+'</span>';
  const combinedField=(item,index)=>field({label:'',name:'orderPackages-'+index,type:'number',min:'1',max:'100000',step:'1',inputmode:'numeric',value:'',disabled:!item.orderCompany,placeholder:orderReceiptUnit(item),aria:'Количество: '+item.name+', '+orderReceiptUnit(item)});
  const desktopThresholds=(item)=>{
    const {target,minimum}=orderDemandLabels(item);
    return '<span class="inventory-threshold-stack"><span data-order-threshold="target" title="Минимальный">'+escapeHtml(target)+'</span>'+
      '<span data-order-threshold="minimum" title="Критический">'+escapeHtml(minimum)+'</span></span>';
  };
  const combinedPrice=(item,index)=>{
    const price=displayPrice(item);
    return '<input type="hidden" name="orderPrice-'+index+'" value="'+escapeHtml(price==null?'':String(price))+'">'+
      '<span data-order-unit-price title="'+escapeHtml(item.orderCompany?('Цена за единицу: '+item.orderCompany.name):'Поставщик не выбран')+'">'+(price==null?'—':escapeHtml(amount(price)))+'</span>';
  };
  const directTable=()=>{
    if(legacyMobile)return mobileOrderRows();
    if(desktopCombined)return inventoryTable(rows.map((item,index)=>({item,index})),[
      {key:'select',label:'',narrow:true,render:({item,index})=>combinedCheck(item,index)},
      {key:'name',label:'Наименование',render:({item,index})=>combinedName(item,index)},
      {key:'balance',label:'Остаток',render:({item})=>escapeHtml(orderDemandLabels(item).balance)},
      {key:'thresholds',label:'Мин. / Крит.',header:()=>'<span class="inventory-threshold-stack"><span data-order-threshold="target" title="Минимальный">Мин.</span><span data-order-threshold="minimum" title="Критический">Крит.</span></span>',render:({item})=>desktopThresholds(item)},
      {key:'quantity',label:'Кол-во',render:({item,index})=>combinedField(item,index)},
      {key:'price',label:'Цена, ₽',render:({item,index})=>combinedPrice(item,index)},
      {key:'total',label:'Сумма, ₽',render:({index})=>'<strong data-inventory-order-line-total="'+index+'">—</strong>'}
    ],'Заказ').replace('data-inventory-table','data-inventory-table data-v2-body-scrollport');
    if(nativeCombined)return inventoryTable(rows.map((item,index)=>({item,index})),[
      {key:'identity',label:'Товар',render:({item,index})=>
        '<div class="combined-order-identity">'+
        combinedCheck(item,index)+
        '<div class="combined-order-name">'+combinedName(item,index)+
        '<small class="ui-list__secondary" data-order-row-balance>'+escapeHtml(orderDemandLabels(item).balance)+'</small></div></div>'},
      {key:'order-quantity',label:'Кол-во',width:76,render:({item,index})=>'<div class="inventory-order-mobile-quantity">'+
        combinedField(item,index)+'</div>'},
      {key:'total',label:'Цена',width:100,render:({item,index})=>'<div class="inventory-order-mobile-money">'+combinedPrice(item,index)+
        '<strong data-inventory-order-line-total="'+index+'" title="Сумма за выбранное количество">—</strong></div>'}
    ],'Заказ',{columnLayout:true,headerless:true}).replace('<div ','<div data-order-mobile-list ');
    const table=inventoryTable(rows.map((item,index)=>({item,index})),[
    {key:'select',label:'',narrow:true,header:()=>compactCheck({data:'data-order-seed-all',aria:'Выбрать все оставшиеся позиции'}),render:({item,index})=>compactCheck({data:'data-order-seed-check="'+index+'"',aria:'Включить в заказ '+item.name})},
    {key:'name',label:'Наименование',render:({item,index})=>'<span class="inventory-order-seed-name" data-inventory-order-row="'+index+'" title="'+escapeHtml(item.name)+'">'+escapeHtml(item.name)+'</span>'+
      '<small class="ui-list__secondary" data-inventory-order-balance>'+escapeHtml(orderItemBalance(item))+'</small>'},
    {key:'thresholds',label:'Минимальный / Критический',header:()=>'<span class="inventory-threshold-stack"><strong>Мин.</strong><span>Крит.</span></span>',render:({item})=>orderDemandStack(item)},
    {key:'quantity',label:'Кол-во',narrow:true,render:({item,index})=>field({label:'',name:'orderPackages-'+index,type:'number',min:'1',max:'100000',step:'1',inputmode:'numeric',value:fullCatalog?'':String(selected.get(item.itemId)||1),placeholder:stockOnly&&item.suggestedQuantity>0?String(suggestedPacks(item)):'',aria:'Количество '+item.name+(fullCatalog?', '+orderReceiptUnit(item):'')})+(fullCatalog?'<small class="ui-list__secondary">'+orderReceiptUnit(item)+'</small>':'')},
    {key:'price',label:'Цена',narrow:true,render:({item,index})=>field({label:'',name:'orderPrice-'+index,type:'number',min:'0',max:'100000000',step:'0.01',inputmode:'decimal',value:fullCatalog&&displayPrice(item)!=null?String(displayPrice(item)):'',placeholder:'—',aria:'Цена '+item.name})},
    {key:'total',label:'Сумма',narrow:true,render:({index})=>'<span data-inventory-order-line-total="'+index+'">—</span>'}
    ],'Заказ');
    return table;
  };
  const markup = direct?'<div class="form-grid inventory-order-seed-form" data-inventory-order-review>'+
    (fullCatalog?'<div class="inventory-order-catalog-controls">':'')+
    (fullCatalog&&!mobileTable&&!combined?'<div class="inventory-movement-counterparty-heading"><span>Контрагент</span>'+
      (!manufacturerScope&&canUseCapability('inventory.counterparties.access')?compactButton({kind:'add',data:'data-order-new-counterparty',aria:'Создать контрагента'}):'')+'</div>':'')+
    (mobileTable||combined?'':'<div data-order-supplier-select-host>'+select({label:fullCatalog?'':'Контрагент',aria:'Контрагент',name:'orderSeedSupplier',value:supplier,searchable:true,
      options:[{value:'',label:'Выберите контрагента'},...directSuppliers.map(value=>({value,label:value}))]})+'</div>')+
    (!fullCatalog&&canUseCapability('inventory.counterparties.access')?button('Контрагент',{variant:'secondary',aria:'Контрагент',data:'data-order-new-counterparty'}):'')+
    (fullCatalog?(!combined?'<div class="inventory-order-catalog-selectors">'+
      select({label:'',aria:'Режим каталога',name:'orderCatalogMode',value:currentMode,options:DESKTOP_ORDER_MODES})+
      (manufacturerScope?'':'<div data-order-manufacturer-host>'+select({label:'',aria:'Производитель',name:'orderCatalogManufacturer',value:'',options:[{value:'',label:'Производитель не выбран'}]})+'</div>')+
      '</div>':'')+field({label:'Примечание',name:'orderCatalogNote',value:''})+'</div>':'')+
    '<div class="inventory-order-seed-summary ui-table-totals" data-inventory-order-seed-summary aria-live="polite">'+
      '<div class="inventory-order-seed-counts"><output data-inventory-order-selection-count></output><output data-inventory-order-quantity-total'+(combined?' hidden':'')+'></output></div>'+
      '<div class="inventory-order-seed-money"><output data-inventory-order-total></output><small data-inventory-order-unpriced hidden></small></div>'+
    '</div>'+
    '<div data-inventory-order-seed-table'+(mobileTable?' data-v2-layer-gesture-ignore':'')+'>'+directTable()+'</div>'+
    '<p data-inventory-order-empty hidden>Позиций нет.</p>'+
    '<p class="form-error" role="status" data-inventory-order-selection-error></p>'+
    '<p class="ui-list__secondary" role="status" data-order-seed-result hidden></p>'+
    actionBlock(button(combined?'Заказать':'Сформировать',{data:'data-inventory-order-create'+(combined?' hidden':'')}))+
    '</div>':'<div class="form-grid" data-inventory-order-review>' +
    '<p data-inventory-order-selection-count></p>' +
    '<p data-inventory-order-empty' + (selected.size ? ' hidden' : '') + '>Позиций нет. Добавьте из каталога.</p>' +
    '<details data-inventory-order-excluded' + (currentMode === 'all' ? ' open' : '') + '>' +
      '<summary data-inventory-order-excluded-count></summary>' +
      headSearch('data-inventory-order-catalog-search') +
      '<div data-inventory-order-excluded-list>' + excludedRows + '</div>' +
    '</details>' +
    '<div data-inventory-order-active>' + includedRows + '</div>' +
    '<p data-inventory-order-total></p>' +
    actionBlock(button('Подставить цены прайса', {
      variant: 'secondary', data: 'data-inventory-order-refresh-prices',
    })) +
    '<p class="form-error" role="status" data-inventory-order-selection-error></p>' +
    actionBlock(button(existing ? 'Сохранить заказ' : 'Сформировать', {
      data: 'data-inventory-order-create',
    })) +
    '</div>';
  const layer = mountModal(root, modal(markup, direct?{variant:'q',title:'Заказ',surface:'app'}:{variant:'q'}));
  if (!layer) return null;
  // Q header owns one existing shared Select: switch category in place,
  // without closing or reopening Q2 or discarding typed quantities.
  const header = layer.querySelector('[data-v2-q-header-content]');
  if (header&&!direct) header.innerHTML = select({
    label: '', name: 'orderReviewMode', value: currentMode, options: ORDER_MODES,
  });
  const activeList = layer.querySelector('[data-inventory-order-active]');
  const excludedList = layer.querySelector('[data-inventory-order-excluded-list]');
  const excludedGroup = layer.querySelector('[data-inventory-order-excluded]');
  const excludedCount = layer.querySelector('[data-inventory-order-excluded-count]');
  const includedCount = layer.querySelector('[data-inventory-order-selection-count]');
  const totalHost = layer.querySelector('[data-inventory-order-total]');
  const quantityTotalHost=layer.querySelector('[data-inventory-order-quantity-total]');
  const unpricedHost=layer.querySelector('[data-inventory-order-unpriced]');
  const empty = layer.querySelector('[data-inventory-order-empty]');
  const search = layer.querySelector('[data-inventory-order-catalog-search]');
  const submit = layer.querySelector('[data-inventory-order-create]');
  let desktopActionSlot=null;
  const errorHost = layer.querySelector('[data-inventory-order-selection-error]');
  let saving = false;
  let unconfirmed=false;
  let sourceLoading=combined,sourceRevision=0,sourceCompany=null;
  let combinedCompanies=[],companyFilter='',combinedManufacturer='';
  const combinedModeSuggestions=new Map();
  const combinedToken=combined?getAuthToken():null;
  const suggestedFor=(item,view=currentMode)=>{
    if(!item.orderCompany||!item.orderStock||view==='all')return '';
    const suggestion=combinedModeSuggestions.get(view)?.get(String(item.orderStock.itemId));
    if(!suggestion)return '';
    const size=Number(item.orderStock.packageQuantity??item.orderStock.netPackageWeight);
    if(isTube(item.orderStock)&&!(size>0))return '';
    return String(suggestedPacks({...suggestion,packageQuantity:size}));
  };
  const sourceDrafts=new Map(),pendingCatalogLinks=new Map();
  const accountId=fullCatalog?String(getProfile().platformAccountId||getProfile().id||''):'';
  const draftKey=()=>orderDraftStorageKey(accountId,combined?'all-suppliers':stockOnly?'stock-only:'+String(sourceCompany?.id||''):sourceCompany?.id);
  const draftAccountCurrent=()=>accountId===String(getProfile().platformAccountId||getProfile().id||'');
  const persistedDraft=()=>draftAccountCurrent()?readOrderDraft(draftKey()):new Map();
  const saveDraft=draft=>{
    sourceDrafts.set(supplier,draft);
    return draftAccountCurrent()&&writeOrderDraft(draftKey(),draft);
  };
  const directResult=layer.querySelector('[data-order-seed-result]');
  const supplierSelectHost=layer.querySelector('[data-order-supplier-select-host]');
  if(direct){
    const sheet=layer.querySelector('.v2-layer--standard');
    sheet?.classList.add('inventory-order-seed-q');
    if(combined)sheet?.setAttribute('data-combined-order',desktopCombined?'desktop':'');
    // Same Desktop Q owner and two tool rows as the accepted transfer Q.
    if(moveDesktopQTool(submit,{compactHeader:mobileTable})){
      submit.classList.add('inventory-order-seed-save');
      if(desktopCombined)desktopActionSlot=submit.parentElement.closest('.desktop-q-action-slot');
      if(fullCatalog){
        const header=layer.querySelector('[data-v2-q-header-content]');
        const tools=document.createElement('div');
        tools.className='inventory-transfer-query people-desktop-tools';
        tools.setAttribute('data-desktop-q-secondary-tools','');
        tools.setAttribute('data-v2-layer-gesture-ignore','');
        tools.innerHTML=(combined?compactButton({kind:'settings',data:'data-order-catalog-settings title="Подбор заказа" aria-haspopup="dialog" aria-pressed="false"',aria:'Подбор заказа'}):'')+field({name:'orderCatalogSearch',type:'search',placeholder:'Поиск',aria:'Поиск',autocomplete:'off',data:'data-order-catalog-search'})+
          compactButton({kind:'filter',data:'data-order-catalog-filter title="Фильтр" aria-pressed="false"',aria:'Фильтр'})+
          compactButton({kind:'sort',data:'data-order-catalog-sort title="Сортировка" aria-pressed="false"',aria:'Сортировка'});
        if(mobileTable){
          tools.className='inventory-order-mobile-query ui-header-query';
          tools.removeAttribute('data-desktop-q-secondary-tools');
          header.append(tools);
          const action=submit.closest('.desktop-q-action-slot')||submit;
          if(!combined)action.insertAdjacentHTML('beforebegin',button(COUNTERPARTY_ICON,{variant:'secondary',className:'inventory-order-counterparty-button',data:'data-order-counterparty-menu aria-pressed="false" aria-haspopup="dialog"',aria:'Контрагент'}));
        }else header.append(tools);
      }
    }
  }

  // Q body is the sole vertical scroll owner. The summary becomes sticky
  // only after the form controls scroll out. Keep the active quantity clear
  // of that sticky band when the shared keyboard resizes the body.
  if(mobileTable){
    const body=layer.querySelector('[data-v2-q-body]');
    const summary=layer.querySelector('[data-inventory-order-seed-summary]');
    const doc=layer.ownerDocument;
    if(body&&summary){
      let frame=0,observer=null;
      const revealQuantity=()=>{
        frame=0;
        if(!body.isConnected||!doc.documentElement.classList.contains('keyboard-open'))return;
        const field=doc.activeElement;
        if(!field?.matches('input[name^="orderPackages-"]')||!body.contains(field))return;
        const b=body.getBoundingClientRect(),s=summary.getBoundingClientRect(),f=field.getBoundingClientRect();
        // Scrolling an offscreen field up also carries the form away; account
        // for the summary's eventual sticky height, not its original offset.
        const viewport=doc.defaultView?.visualViewport;
        const top=b.top+s.height+4,bottom=Math.min(b.bottom,viewport?viewport.offsetTop+viewport.height:b.bottom)-4;
        if(bottom-top<f.height)return;
        if(f.bottom>bottom)body.scrollTop+=f.bottom-bottom;
        else if(f.top<top)body.scrollTop+=f.top-top;
      };
      const schedule=()=>{if(!frame)frame=requestAnimationFrame(revealQuantity);};
      const viewport=doc.defaultView?.visualViewport;
      const stop=()=>{observer?.disconnect();observer=null;viewport?.removeEventListener('resize',schedule);if(frame){cancelAnimationFrame(frame);frame=0;}};
      body.addEventListener('focusin',event=>{
        if(!event.target.matches?.('input[name^="orderPackages-"]'))return;
        stop();
        if(typeof ResizeObserver==='function'){observer=new ResizeObserver(()=>{if(!body.isConnected){stop();return;}schedule();});observer.observe(body);}
        if(nativeCombined)viewport?.addEventListener('resize',schedule);
        schedule();
      });
      body.addEventListener('focusout',stop);
    }
  }

  const catalogMode=layer.querySelector('[name="orderCatalogMode"]');
  const manufacturerHost=layer.querySelector('[data-order-manufacturer-host]');
  let catalogSorting=sorting==='name'?'name-asc':'position-asc';
  let groupGroups=true,groupValues=true,groupMembership=new Map();
  const expandedGroups=new Map();
  const orderGroupLevel=criterion=>{const key=criterion.legacyField||criterion.id;return key==='manufacturer'?'system':key==='category'?'group':'value';};
  const groupingLevels=selectedManufacturer=>{
    const criteria=supplier||combined?[{id:'manufacturer',legacyField:'manufacturer'},{id:'category',legacyField:'category'},{id:'productType',legacyField:'productType'}]:inventoryCriterionGroups();
    const nested=stockNestedCriteria(criteria);
    const category=nested.filter(group=>(group.legacyField||group.id)==='category');
    const values=nested.filter(group=>(group.legacyField||group.id)==='productType');
    return stockOperationLevels(criteria,manufacturerScope||selectedManufacturer,[
      ...(groupGroups?category:[]),
      ...(groupValues?values:[]),
    ]);
  };
  let catalogFilters={category:'',productType:''};
  const supplierCatalog=()=>rows;
  const refreshManufacturer=()=>{
    if(!manufacturerHost)return;
    const names=[...new Set(supplierCatalog().map(manufacturer))].sort((a,b)=>a.localeCompare(b,'ru',{numeric:true,sensitivity:'base'}));
    manufacturerHost.innerHTML=select({label:'',aria:'Производитель',name:'orderCatalogManufacturer',value:'',disabled:sourceLoading||Boolean(supplier&&!sourceCompany),
      options:[{value:'',label:'Производитель не выбран'},...names.map(value=>({value,label:value}))]});
  };
  const catalogSearch=layer.querySelector('[data-order-catalog-search]');
  const nativeRows=new Map();
  const catalogRow=index=>{
    if(nativeCombined)return nativeRows.get(index);
    const node=layer.querySelector('[data-inventory-order-row="'+index+'"]');
    return legacyMobile?node:node?.closest('tr');
  };
  const filterCatalog=()=>{
    if(!fullCatalog)return;
    const term=String(catalogSearch?.value||'').trim().toLocaleLowerCase('ru-RU');
    const company=manufacturerScope||combinedManufacturer||String(manufacturerHost?.querySelector('[name="orderCatalogManufacturer"]')?.value||'');
    const tableHost=layer.querySelector('[data-inventory-order-seed-table]');
    tableHost?.querySelectorAll('tbody tr[data-table-group-level]').forEach(row=>row.remove());
    visibleIds=new Set();
    if(combined)layer.querySelector('[data-order-catalog-settings]')?.setAttribute('aria-pressed',String(currentMode!=='target'||Boolean(companyFilter)||Boolean(combinedManufacturer)));
    if(desktopCombined)tableHost.dataset.orderThresholdMode=currentMode;
    const displayed=new Map();
    if(combined){
      const rank=item=>chosen.has(item.itemId)?4:item.orderIsPrimary?3:companyFilter?2:!item.orderCompany?1:0;
      for(const item of rows){
        if(companyFilter&&String(item.orderCompany?.id)!==companyFilter)continue;
        const id=String(item.orderStock.itemId),value=rank(item);
        if(value&&value>(displayed.get(id)?.rank||0))displayed.set(id,{item,rank:value});
      }
    }
    for(const [index,item] of rows.entries()){
      const visible=orderThresholdMatches(item,currentMode)
        &&(!combined||displayed.get(String(item.orderStock.itemId))?.item===item)
        &&(!company||manufacturer(item)===company)&&(!term||searchText(item).includes(term)||String(item.orderCompany?.name||'').toLocaleLowerCase('ru-RU').includes(term))
        &&Object.entries(catalogFilters).every(([key,value])=>!value||String(item[key]||'')===value);
      const row=catalogRow(index);
      if(row)row.hidden=!visible;
      if(nativeCombined){
        const quantity=row?.querySelector('[name="orderPackages-'+index+'"]');
        if(quantity)quantity.placeholder=suggestedFor(item)||orderReceiptUnit(item);
      }
      if(visible)visibleIds.add(item.itemId);
    }
    const ordered=sortOrderCatalogRows(rows,catalogSorting);
    const levels=groupingLevels(company);
    if(legacyMobile){groupMembership=groupMobileOrderRows(tableHost,ordered,levels);return;}
    for(const item of ordered){const row=catalogRow(indexByItem.get(item.itemId));if(row)row.parentElement.append(row);}
    groupMembership=levels.length?applyInventoryTableHierarchy(tableHost,ordered.filter(item=>visibleIds.has(item.itemId)),levels,expandedGroups,chosen,{
      rowSelector:nativeCombined?'[data-inventory-order-row]':'[data-order-seed-check]',
      rowId:control=>rows[Number(nativeCombined?control.dataset.inventoryOrderRow:control.dataset.orderSeedCheck)]?.itemId,
      selectGroups:!nativeCombined,groupAttribute:'data-order-group-check',openAll:true,levelFor:orderGroupLevel
    }):new Map();
  };
  const syncDirect=()=>{
    const all={count:0,quantity:0,money:0,priced:0,invalid:0};
    const checked={count:0,quantity:0,money:0,priced:0,invalid:0};
    const groupQuantities=combined?new Map():null;
    const accumulate=(totals,quantity,price,validQuantity,validPrice)=>{
      totals.count++;
      if(validQuantity)totals.quantity+=quantity;else totals.invalid++;
      if(validQuantity&&validPrice){totals.money+=Math.round(price*100)*quantity;totals.priced++;}
    };
    for(const [index,item] of rows.entries()){
      if(!selected.has(item.itemId))continue;
      const row=catalogRow(index);
      const quantity=Number(row?.querySelector('[name="orderPackages-'+index+'"]')?.value);
      const price=orderPriceInput(row?.querySelector('[name="orderPrice-'+index+'"]')?.value);
      const q=Number.isSafeInteger(quantity)&&quantity>=1&&quantity<=100000;
      const p=price!=null&&Number.isFinite(price);
      if(!fullCatalog||quantity>0||chosen.has(item.itemId))accumulate(all,quantity,price,q,p&&q);
      if(chosen.has(item.itemId)){
        accumulate(checked,quantity,price,q,p);
        if(q)groupQuantities?.set(item.itemId,quantity);
      }
      const lineTotal=row?.querySelector('[data-inventory-order-line-total]');
      const renderMoney=(node,value)=>{
        if(!node)return;
        node.textContent=value;
        if(combined)node.dataset.orderMoneyFit=value.length>14?'wide':value.length>11?'long':'';
      };
      renderMoney(lineTotal,q&&p?amount(Math.round(price*100)*quantity/100):'—');
      const unitPrice=row?.querySelector('[data-order-unit-price]');
      renderMoney(unitPrice,p?amount(price):'—');
    }
    if(groupQuantities){
      for(const counter of layer.querySelectorAll('[data-stock-order-group-key]')){
        const ids=groupMembership.get(counter.dataset.stockOrderGroupKey)||[];
        const quantity=ids.reduce((sum,id)=>sum+(groupQuantities.get(id)||0),0);
        const label=amount(ids.length)+' / '+amount(quantity);
        if(counter.textContent!==label)counter.textContent=label;
        counter.setAttribute('aria-label','Позиций в группе: '+amount(ids.length)+'. Единиц к заказу: '+amount(quantity)+'.');
      }
    }
    const units=t=>t.invalid?'—':amount(t.quantity);
    // Unknown prices never masquerade as zero. A known partial sum is a
    // lower bound, so retain the numerical fraction without extra headings.
    const money=t=>!t.count?'0':!t.priced?'—':(t.priced<t.count?'≥':'')+amount(t.money/100);
    includedCount.textContent=amount(combined?visibleIds.size:all.count)+' / '+amount(checked.count);
    quantityTotalHost.textContent=units(all)+' / '+units(checked);
    const missingTotal=desktopCombined&&checked.priced<checked.count;
    totalHost.textContent=combined?units(checked)+' / '+(missingTotal?'—':money(checked)+' ₽'):money(all)+' / '+money(checked);
    if(desktopCombined)totalHost.title=missingTotal?'Не у всех выбранных позиций есть цена':'';
    includedCount.setAttribute('aria-label',(combined?'Видимые позиции / в заказе: ':'Позиции с количеством / в заказе: ')+includedCount.textContent);
    quantityTotalHost.setAttribute('aria-label','Количество, всего / выбрано: '+quantityTotalHost.textContent);
    totalHost.setAttribute('aria-label',combined?'Единиц к заказу: '+units(checked)+'. '+(missingTotal?'Не у всех выбранных позиций есть цена.':'Сумма: '+money(checked)+' ₽.'):'Сумма, всего / выбрано: '+totalHost.textContent+' ₽. Знак ≥ означает известную часть суммы.');
    unpricedHost.hidden=true;
    empty.hidden=fullCatalog?visibleIds.size!==0:all.count!==0;
    if(fullCatalog)empty.textContent=sourceLoading?'Загрузка…':stockOnly&&supplier?'Нет связанных позиций по выбранным условиям.':'Нет позиций по выбранным условиям.';
    if(combined){
      submit.hidden=checked.count===0;
      if(desktopActionSlot){
        desktopActionSlot.hidden=submit.hidden;
        desktopActionSlot.toggleAttribute('data-ui-action-hidden',submit.hidden);
      }
    }
    submit.disabled=saving||unconfirmed||sourceLoading||(!combined&&(!supplier||(fullCatalog&&!sourceCompany)))||!checked.count||(!combined&&checked.count>500)||checked.invalid>0;
    for(const control of layer.querySelectorAll('[data-inventory-order-review] input,[data-inventory-order-review] .ui-select__control'))control.disabled=saving||unconfirmed;
    if(fullCatalog&&(sourceLoading||Boolean(supplier&&!sourceCompany)))for(const control of manufacturerHost?.querySelectorAll('input,button,select')||[])control.disabled=true;
    if(fullCatalog){for(const control of layer.querySelectorAll('[data-order-new-counterparty],[data-order-counterparty-menu],[data-order-catalog-search],[data-order-catalog-filter],[data-order-catalog-sort],[data-order-catalog-settings]'))control.disabled=saving||unconfirmed;}
    const supplierButton=layer.querySelector('[data-order-counterparty-menu]');
    if(supplierButton){supplierButton.setAttribute('aria-pressed',String(Boolean(supplier)));supplierButton.title=supplier||'Контрагент';supplierButton.setAttribute('aria-label',supplier?'Контрагент: '+supplier:'Контрагент');const title=header?.querySelector('.v2-q-title');if(title)title.textContent=supplier?'Заказ · '+supplier:'Заказ';}
    const selectAll=layer.querySelector('[data-order-seed-all]');
    if(selectAll){const scope=fullCatalog?[...visibleIds]:[...selected.keys()];const count=scope.filter(id=>chosen.has(id)).length;selectAll.checked=scope.length>0&&count===scope.length;selectAll.indeterminate=count>0&&count<scope.length;selectAll.disabled=saving||unconfirmed||!scope.length;}
    for(const check of layer.querySelectorAll('[data-order-seed-check]')){
      const index=Number(check.dataset.orderSeedCheck),item=rows[index];
      check.checked=chosen.has(item?.itemId);
      if(nativeCombined){
        check.disabled=saving||unconfirmed||!item?.orderCompany;
        const quantity=catalogRow(index)?.querySelector('[name="orderPackages-'+index+'"]');
        if(quantity)quantity.disabled=check.disabled;
      }
    }
    for(const check of layer.querySelectorAll('[data-order-group-check]')){const ids=groupMembership.get(check.dataset.orderGroupCheck)||[];const count=ids.filter(id=>chosen.has(id)).length;check.checked=ids.length>0&&count===ids.length;check.indeterminate=count>0&&count<ids.length;check.disabled=saving||unconfirmed||!ids.length;}
  };
  // Moving existing nodes preserves any edited quantities and iOS focus.
  const sync = () => {
    if(direct){syncDirect();return;}
    const total = selected.size;
    includedCount.textContent = 'В заказе: ' + total;
    let priced = 0;
    let amountTotal = 0;
     for (const item of rows) {
      const index = indexByItem.get(item.itemId);
      const priceHost=layer.querySelector('[data-inventory-order-row="' + index + '"]');
      const difference = priceHost?.querySelector('[data-inventory-order-price-difference]');
      const value = orderPriceInput(priceHost?.querySelector('[name="orderPrice-' + index + '"]')?.value);
      const quote = quoteFor(item);
      if (difference) {
        const delta = value == null || !Number.isFinite(value) || quote?.price == null
          ? null : Math.round((value - quote.price) * 100) / 100;
        const discount = delta == null || !(quote.price > 0) ? null
          : Math.round((1 - value / quote.price) * 10000) / 100;
        difference.textContent = delta == null ? 'Нет цены для сравнения'
          : delta === 0 ? 'Совпадает с прайсом'
          : delta < 0
            ? 'Скидка к прайсу: ' + (discount == null ? '—' : discount.toLocaleString('ru-RU') + '%')
              + ' (' + rubles(-delta) + ')'
            : 'Дороже прайса: +' + rubles(delta);
      }
      if (!selected.has(item.itemId)) continue;
      const inputQty = priceHost?.querySelector('[name="orderPackages-' + index + '"]');
      const quantity = Number(inputQty?.value);
      const valid= value!=null&&Number.isFinite(value)&&Number.isSafeInteger(quantity)&&quantity>=1&&quantity<=100000;
      if (!valid) continue;
      priced += 1;
      amountTotal += value * quantity;
    }
    const missing = total - priced;
    totalHost.textContent = missing
      ? 'Известная сумма: ' + rubles(amountTotal) + ' · без цены: ' + missing + ' поз.'
      : 'Итого: ' + rubles(amountTotal);
    if(excludedCount)excludedCount.textContent = 'Исключено: ' + (rows.length - total);
    empty.hidden = total !== 0;
    submit.disabled = saving || !supplier.trim() || total === 0 || total>500;
  };
  const updateSearch = () => {
    const term = String(search?.value || '').trim().toLocaleLowerCase('ru-RU');
    for (const node of excludedList.children) {
      const item = rows[Number(node.dataset.inventoryOrderRow)];
      node.hidden = !!term && (!item || !searchText(item).includes(term));
    }
  };
  const keepOrder = (list) => {
    for (const node of [...list.children].sort((a, b) =>
      Number(a.dataset.inventoryOrderRow) - Number(b.dataset.inventoryOrderRow))) {
      list.append(node);
    }
  };
  const combinedQuantityInput=index=>catalogRow(index)?.querySelector('[name="orderPackages-'+index+'"]');
  const chosenCombinedQuantity=item=>{
    const stockId=item.orderStock?.itemId;
    if(!stockId)return '';
    for(const id of chosen){
      if(id===item.itemId)continue;
      const index=indexByItem.get(id);
      if(rows[index]?.orderStock?.itemId===stockId)return combinedQuantityInput(index)?.value||'';
    }
    return '';
  };
  const chooseCombinedOffer=item=>{
    if(!item.orderCompany)return;
    chosen.add(item.itemId);
    if(!item.orderStock?.itemId)return;
    for(const id of [...chosen]){
      if(id===item.itemId)continue;
      const index=indexByItem.get(id),other=rows[index];
      if(other?.orderStock?.itemId!==item.orderStock.itemId)continue;
      chosen.delete(id);
      const input=combinedQuantityInput(index);
      if(input)input.value='';
    }
  };
  layer.querySelector('[data-inventory-order-review]')?.addEventListener('change', event => {
    if(nativeCombined&&event.target.matches('[data-order-seed-check]')){
      if(saving||unconfirmed)return;
      const check=event.target,index=Number(check.dataset.orderSeedCheck),item=rows[index];
      if(!item?.orderCompany)return;
      const input=combinedQuantityInput(index);
      if(check.checked&&input){
        // Checking another supplier switches the quote, not the chosen count.
        if(!input.value)input.value=chosenCombinedQuantity(item)||suggestedFor(item);
        if(Number(input.value)>0)chooseCombinedOffer(item);else input.focus();
      }else if(input){input.value='';chosen.delete(item.itemId);}
      rememberSource();sync();return;
    }
    if(direct&&event.target.matches('[data-order-seed-check],[data-order-seed-all],[data-order-group-check]')){
      if(saving||unconfirmed)return;
      const check=event.target;
      const ids=check.matches('[data-order-group-check]')?(groupMembership.get(check.dataset.orderGroupCheck)||[]):check.matches('[data-order-seed-all]')?(fullCatalog?[...visibleIds]:[...selected.keys()]):[rows[Number(check.dataset.orderSeedCheck)]?.itemId];
      for(const id of ids){if(!selected.has(id))continue;const index=indexByItem.get(id);const source=nativeCombined?catalogRow(index):layer;const input=source?.querySelector('[name="orderPackages-'+index+'"]');if(check.checked){if(!fullCatalog||Number(input?.value)>0)chosen.add(id);}else chosen.delete(id);}
      if(!combined&&chosen.size>500)errorHost.textContent='В одном заказе не более 500 позиций.';
      else errorHost.textContent='';
      if(fullCatalog)rememberSource();
      sync();return;
    }
    const check = event.target.closest?.('[data-inventory-order-include]');
    if (!check || saving) return;
    const index = Number(check.dataset.inventoryOrderInclude);
    const item = rows[index];
    const node = layer.querySelector('[data-inventory-order-row="' + index + '"]');
    if (!item || !node) return;
    const quantity = node.querySelector('[name="orderPackages-' + index + '"]');
    if (check.checked) {
      selected.set(item.itemId, Number(quantity?.value) || 1);
    } else {
      selected.delete(item.itemId);
    }
    const fields = node.querySelector('[data-inventory-order-fields]');
    if (fields) {
      fields.hidden = !check.checked;
      fields.querySelectorAll('input').forEach(input => { input.disabled = !check.checked; });
    }
    const priceRow = node.querySelector('[data-inventory-order-price-row]');
    if (priceRow) {
      priceRow.hidden = !check.checked;
      const input = priceRow.querySelector('[name="orderPrice-' + index + '"]');
      if (input) input.disabled = !check.checked;
    }
    manuallyChanged.add(item.itemId);
    const destination = check.checked ? activeList : excludedList;
    destination.append(node);
    keepOrder(destination);
    if (check.checked) {
      node.hidden = false;
    } else {
      updateSearch();
    }
    if (!excludedList.children.length) excludedGroup.open = false;
    sync();
  });
  // Quantity, invoice price and the live total are edited without re-creating the rows.
  layer.querySelector('[data-inventory-order-review]')?.addEventListener('input', event => {
    const match = /^orderPackages-(\d+)$/.exec(String(event.target?.name || ''));
    if (match && rows[Number(match[1])]) {
      const item=rows[Number(match[1])];manuallyChanged.add(item.itemId);
      if(fullCatalog){if(Number(event.target.value)>0){if(nativeCombined)chooseCombinedOffer(item);else chosen.add(item.itemId);}else chosen.delete(item.itemId);}
    }
    if (/^order(?:Packages|Price)-\d+$/.test(String(event.target?.name || ''))) {if(fullCatalog)rememberSource();sync();}
  });
  layer.querySelector('[data-inventory-order-refresh-prices]')?.addEventListener('click', () => {
    if (saving) return;
    for (const item of rows) {
      if (!selected.has(item.itemId)) continue;
      const index = indexByItem.get(item.itemId);
      const quote = quoteFor(item);
      const price = layer.querySelector('[name="orderPrice-' + index + '"]');
      if (price && quote?.price != null) price.value = String(quote.price);
    }
    sync();
  });
  layer.querySelector('[name="orderReviewMode"]')?.addEventListener('change', event => {
    if (saving) return;
    const requested = String(event.target.value || 'target');
    if (!ORDER_MODES.some(option => option.value === requested)) return;
    currentMode = requested;
    const recommended = new Map((requested === 'all' ? [] : inventoryOrderSuggestions(requested))
      .map(item => [item.itemId, item]));
    // A mode selector is a VIEW of the current order, not permission to
    // delete checked lines or overwrite package counts already shown to the
    // professional. It may add new recommendations, but never removes
    // existing selections or modifies a previously entered number.
    for (const [index, item] of rows.entries()) {
      if (selected.has(item.itemId) || manuallyChanged.has(item.itemId)) continue;
      const entry = recommended.get(item.itemId);
      if (!entry || (manufacturerFilter && manufacturer(item) !== manufacturerFilter)) continue;
      const node = layer.querySelector('[data-inventory-order-row="' + index + '"]');
      if (!node) continue;
      const packages = suggestedPacks(entry);
      selected.set(item.itemId, packages);
      const check = node.querySelector('[data-inventory-order-include]');
      if (check) check.checked = true;
      const fields = node.querySelector('[data-inventory-order-fields]');
      if (fields) {
        fields.hidden = false;
        fields.querySelectorAll('input').forEach(input => { input.disabled = false; });
        const input = fields.querySelector('input');
        if (input) input.value = String(packages);
      }
      const priceRow = node.querySelector('[data-inventory-order-price-row]');
      if (priceRow) {
        priceRow.hidden = false;
        const input = priceRow.querySelector('[name="orderPrice-' + index + '"]');
        if (input) input.disabled = false;
      }
      activeList.append(node);
      node.hidden = false;
    }
    keepOrder(activeList);
    keepOrder(excludedList);
    excludedGroup.open = requested === 'all';
    updateSearch();
    sync();
  });
  search?.addEventListener('input', updateSearch);
  if(fullCatalog){
    catalogMode?.addEventListener('change',()=>{
      if(saving||unconfirmed)return;
      currentMode=catalogMode.value;
      filterCatalog();sync();
    });
    manufacturerHost?.addEventListener('change',event=>{if(event.target.name==='orderCatalogManufacturer'){filterCatalog();sync();}});
    catalogSearch?.addEventListener('input',()=>{filterCatalog();sync();});
    layer.querySelector('[data-order-catalog-filter]')?.addEventListener('click',event=>inventoryDesktopFilter(event.currentTarget,catalogFilters,state=>'<div class="form-grid">'+
      [['category','Группа'],['productType','Значение']].map(([key,label])=>select({name:key,label,value:state[key],options:[{value:'',label:'Все'},...[...new Set(supplierCatalog().map(item=>String(item[key]||'')).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'ru')).map(value=>({value,label:value}))]})).join('')+'</div>',next=>{catalogFilters=next;filterCatalog();sync();}));
    layer.querySelector('[data-order-catalog-settings]')?.addEventListener('click',event=>{
      if(saving||unconfirmed)return;
      const manufacturers=[...new Set(rows.map(manufacturer))].sort((a,b)=>a.localeCompare(b,'ru'));
      const nested='data-v2-nested-picker';
      const fields=select({label:'Остаток',name:'combinedStockMode',value:currentMode,data:nested,pickerTitle:'Остаток',options:[{value:'target',label:'Минимальный'},{value:'minimum',label:'Критический'},{value:'all',label:'Каталог'}]})+
        select({label:'Производитель',name:'combinedManufacturer',value:combinedManufacturer,data:nested,pickerTitle:'Производитель',searchable:true,placeholder:'Все производители',options:[{value:'',label:'Все производители'},...manufacturers.map(value=>({value,label:value}))]})+
        select({label:'Поставщик',name:'combinedSupplier',value:companyFilter,data:nested,pickerTitle:'Поставщик',searchable:true,placeholder:'Все поставщики',options:[{value:'',label:'Все поставщики'},...combinedCompanies.map(company=>({value:String(company.id),label:company.name}))]});
      const popup=mountModal(event.currentTarget,modal('<div class="form-grid" data-order-catalog-settings-menu>'+fields+'</div>',{variant:'x',title:'Подбор заказа',surface:'app',xRole:'action',className:'people-action-popup people-filter-popup'}));
      popup?.addEventListener('change',change=>{
        const {name,value}=change.target;
        if(name==='combinedStockMode')currentMode=value;
        else if(name==='combinedSupplier')companyFilter=value;
        else if(name==='combinedManufacturer')combinedManufacturer=value;
        else return;
        filterCatalog();sync();
      });
    });
    layer.querySelector('[data-order-catalog-sort]')?.addEventListener('click',event=>{
      const anchor=event.currentTarget;
      const update=()=>{anchor.setAttribute('aria-pressed',String(catalogSorting!=='position-asc'||!groupGroups||!groupValues));filterCatalog();sync();};
      inventoryDesktopSort(anchor,ORDER_CATALOG_SORT_OPTIONS,catalogSorting,value=>{catalogSorting=value;update();},{
        items:[
          {label:'По группам',checked:groupGroups,data:'data-order-grouping-groups',aria:'Группировать по группам'},
          {label:'По типам',checked:groupValues,data:'data-order-grouping-values',aria:'Группировать по типам'}
        ],
        onChange:(index,checked)=>{if(index===0)groupGroups=checked;else if(index===1)groupValues=checked;update();}
      });
    });
  }
  const rememberSource=()=>{
    if(sourceLoading||saving||unconfirmed||(supplier&&!sourceCompany))return null;
    const draft=new Map(persistedDraft());
    for(const [index,item] of rows.entries()){
      const source=nativeCombined?catalogRow(index):layer;
      const quantity=source?.querySelector('[name="orderPackages-'+index+'"]')?.value||'';
      const price=source?.querySelector('[name="orderPrice-'+index+'"]')?.value||'';
      if(quantity||chosen.has(item.itemId))draft.set(item.itemId,{quantity,price,checked:chosen.has(item.itemId)});
      else draft.delete(item.itemId);
    }
    saveDraft(draft);
    return draft;
  };
  const replaceSource=(items,draft=new Map())=>{
    rows.splice(0,rows.length,...sortOrderCatalogRows(items,catalogSorting));
    indexByItem.clear();selected.clear();chosen.clear();manuallyChanged.clear();
    rows.forEach((item,index)=>{indexByItem.set(item.itemId,index);selected.set(item.itemId,1);});
    const tableHost=layer.querySelector('[data-inventory-order-seed-table]');
    tableHost.innerHTML=directTable();
    if(nativeCombined){
      nativeRows.clear();
      for(const identity of tableHost.querySelectorAll('[data-inventory-order-row]'))nativeRows.set(Number(identity.dataset.inventoryOrderRow),identity.closest('tr'));
    }
    for(const [index,item] of rows.entries()){
      const saved=draft.get(item.itemId);
      if(!saved)continue;
      layer.querySelector('[name="orderPackages-'+index+'"]').value=saved.quantity;
      if(!mobileTable&&!combined&&saved.price!=='')layer.querySelector('[name="orderPrice-'+index+'"]').value=saved.price;
      if(saved.checked)chosen.add(item.itemId);
    }
    refreshManufacturer();filterCatalog();sync();
  };
  const setSupplier=async next=>{
    if(saving||unconfirmed)return;
    next=String(next||'').trim();
    if(manufacturerScope&&next&&!directSuppliers.includes(next))return;
    if(next===supplier&&!fullCatalog)return;
    if(fullCatalog){
      if(next===supplier&&sourceCompany)return;
      const previousDraft=rememberSource()||new Map();
      const withPreviousQuantities=draft=>{
        if(!stockOnly)return draft||new Map();
        const merged=new Map(draft||[]);
        for(const [id,entry] of previousDraft)if(!merged.has(id))merged.set(id,{...entry,price:''});
        return merged;
      };
      const request=++sourceRevision;
      supplier=next;sourceCompany=null;sourceLoading=Boolean(next);
      catalogFilters={category:'',productType:''};
      layer.querySelector('[data-order-catalog-filter]')?.setAttribute('aria-pressed','false');
      errorHost.textContent='';
      if(!next){replaceSource(warehouseRows,withPreviousQuantities(accountId?persistedDraft():sourceDrafts.get('')));rememberSource();return;}
      replaceSource([]);
      try{
        if(stockOnly){
          const {loadInventoryOrderCompanies}=await import('./counterparties.js');
          const companies=stockOperationCompanies(await loadInventoryOrderCompanies(),getInventoryItems(),manufacturerScope);
          if(request!==sourceRevision||!layer.isConnected)return;
          const matches=companies.filter(company=>String(company.name||'').trim()===next);
          if(matches.length!==1)throw Error('Уточните контрагента.');
          sourceCompany=matches[0];sourceLoading=false;
          const current=new Map(getInventoryItems().map(item=>[String(item.itemId),item]));
          const suggestions=new Map(inventoryOrderSuggestions('target').map(item=>[String(item.itemId),item]));
          const items=warehouseRows.flatMap(row=>{
            const item=current.get(String(row.itemId));if(!item||!stockOperationItems([item],manufacturerScope).length)return [];
            const offers=(item.supplierOffers||[]).filter(offer=>offer.isActive!==false&&String(offer.counterpartyId||'')===String(sourceCompany.id));
            const quote=orderSupplierQuote({...item,supplierOffers:offers},'');
            if(!quote?.offerId)return [];
            return [{...item,stockOrderQuote:quote,suggestedQuantity:suggestions.get(String(item.itemId))?.suggestedQuantity||0}];
          });
          replaceSource(items,withPreviousQuantities(accountId?persistedDraft():sourceDrafts.get(next)));rememberSource();
          return;
        }
        const {loadInventoryOrderCatalog}=await import('./counterparties.js');
        const result=await loadInventoryOrderCatalog(next);
        if(request!==sourceRevision||!layer.isConnected)return;
        sourceCompany=result.company;sourceLoading=false;
        const items=result.entries.map(({row,stock,price,status},index)=>({
          itemId:'catalog:'+String(row.id),orderCatalogRow:row,orderCatalogPrice:price,orderStock:stock,orderLinkStatus:status,
          name:row.shortName||stock?.name||row.name||'Без названия',catalogName:row.name,
          manufacturer:row.brand||row.manufacturer||'',sku:row.supplierSku,barcode:row.barcode,category:row.category||row.productCategory,productType:row.productType,
          receiptUnit:row.unit||stock?.receiptUnit,unit:row.unit||stock?.unit,position:index+1
        }));
        replaceSource(items,accountId?persistedDraft():sourceDrafts.get(next));
      }catch(error){
        if(request!==sourceRevision||!layer.isConnected)return;
        sourceLoading=false;sourceCompany=null;errorHost.textContent=error?.message||'Не удалось загрузить каталог контрагента.';sync();
      }
      return;
    }
    supplier=next;
    for(const item of rows){
      const price=layer.querySelector('[name="orderPrice-'+indexByItem.get(item.itemId)+'"]');
      const quote=quoteFor(item);
      if(price)price.value=quote?.price==null&&quote?.expectedPrice==null?'':String(quote.price??quote.expectedPrice);
    }
    sync();
  };
  supplierSelectHost?.addEventListener('change',event=>{
    if(event.target?.name==='orderSeedSupplier')setSupplier(event.target.value);
  });
  const createCounterparty=async()=>{
    if(saving||unconfirmed||manufacturerScope)return;
    const {openInventoryCounterpartyCreation}=await import('./counterparties.js');
    if(!layer.isConnected)return;
    openInventoryCounterpartyCreation(company=>{
      if(!layer.isConnected||!company?.name)return;
      const name=String(company.name).trim();
      if(!directSuppliers.includes(name))directSuppliers.push(name);
      directSuppliers.sort((a,b)=>a.localeCompare(b,'ru'));
      if(supplierSelectHost)supplierSelectHost.innerHTML=select({label:fullCatalog?'':'Контрагент',aria:'Контрагент',name:'orderSeedSupplier',value:name,searchable:true,
        options:[{value:'',label:'Выберите контрагента'},...directSuppliers.map(value=>({value,label:value}))]});
      setSupplier(name);
    });
  };
  layer.querySelector('[data-order-new-counterparty]')?.addEventListener('click',createCounterparty);
  layer.querySelector('[data-order-counterparty-menu]')?.addEventListener('click',event=>{
    if(saving||unconfirmed)return;
    const names=['',...directSuppliers];
    const menu=mountModal(event.currentTarget,modal('<div class="people-action-menu inventory-order-counterparty-menu">'+
      names.map((name,index)=>button(escapeHtml(name||'Без контрагента'),{variant:'secondary',data:'data-order-company-choice="'+index+'" aria-pressed="'+String(name===supplier)+'"'})).join('')+
      (!manufacturerScope&&canUseCapability('inventory.counterparties.access')?button('Добавить контрагента',{variant:'secondary',data:'data-order-company-add'}):'')+'</div>',{variant:'x',title:'Контрагент',surface:'app',xRole:'action',className:'people-action-popup'}));
    menu?.querySelectorAll('[data-order-company-choice]').forEach(control=>control.addEventListener('click',()=>{menu.v2Close?.();void setSupplier(names[Number(control.dataset.orderCompanyChoice)]);}));
    menu?.querySelector('[data-order-company-add]')?.addEventListener('click',()=>{menu.v2Close?.();void createCounterparty();});
  });
  const loadCombined=async()=>{
    try{
      const {loadInventoryOrderCompanies}=await import('./counterparties.js');
      await loadInventory();
      if(!layer.isConnected||getAuthToken()!==combinedToken)return;
      const companies=await loadInventoryOrderCompanies();
      if(!layer.isConnected||getAuthToken()!==combinedToken)return;
      combinedCompanies=[...companies].sort((a,b)=>String(a.name).localeCompare(String(b.name),'ru'));
      const companiesById=new Map(combinedCompanies.map(company=>[String(company.id),company]));
      for(const mode of ['target','minimum'])combinedModeSuggestions.set(mode,
        new Map(inventoryOrderSuggestions(mode,{toSelectedThreshold:true}).map(item=>[String(item.itemId),item])));
      const stockRows=getInventoryItems().flatMap(stock=>{
        const offers=(stock.supplierOffers||[]).flatMap(offer=>{
          const company=companiesById.get(String(offer.counterpartyId||''));
          if(!company||!offer.offerId||offer.isActive===false)return [];
          const quote=orderSupplierQuote(stock,company.name,offer.offerId);
          if(!quote)return [];
          return [{...stock,name:stock.shortName||stock.name,itemId:'offer:'+company.id+':'+offer.offerId,orderStock:stock,orderCompany:company,
            orderIsPrimary:String(stock.primaryOfferId||'')===String(offer.offerId),stockOrderQuote:quote,orderOfferCatalogId:offer.catalogItemId||''}];
        });
        if(offers.length===1)offers[0].orderIsPrimary=true;
        return [...offers,{...stock,name:stock.shortName||stock.name,itemId:'stock:'+stock.itemId,orderStock:stock,orderCompany:null}];
      });
      sourceLoading=false;
      replaceSource(stockRows,persistedDraft());
    }catch(error){
      if(!layer.isConnected)return;
      sourceLoading=false;errorHost.textContent=error?.message||'Не удалось загрузить каталоги поставщиков.';sync();
    }
  };
  const saveCombinedOrders=async()=>{
    if(saving||unconfirmed||sourceLoading||!chosen.size||getAuthToken()!==combinedToken)return;
    const groups=new Map();
    errorHost.textContent='';
    for(const [index,item] of rows.entries()){
      if(!chosen.has(item.itemId))continue;
      const packages=Number(layer.querySelector('[name="orderPackages-'+index+'"]')?.value);
      const packPrice=orderPriceInput(layer.querySelector('[name="orderPrice-'+index+'"]')?.value);
      if(!Number.isSafeInteger(packages)||packages<1||packages>100000||!Number.isFinite(packPrice)){
        errorHost.textContent='Проверьте количество и цену: '+item.name;return;
      }
      if(!item.orderCompany){errorHost.textContent='Не указан поставщик: '+item.name;return;}
      const companyId=String(item.orderCompany.id);
      if(!groups.has(companyId))groups.set(companyId,{company:item.orderCompany,entries:[]});
      groups.get(companyId).entries.push({item,index,packages,packPrice});
    }
    for(const group of groups.values()){
      if(group.entries.length>500){errorHost.textContent='Не более 500 позиций на заказ: '+group.company.name;return;}
      const ids=new Set();
      for(const {item} of group.entries){
        const id=item.orderStock?.itemId;
        if(!id)continue;
        if(ids.has(id)){errorHost.textContent='Выберите одно предложение товара у поставщика: '+item.name;return;}
        ids.add(id);
      }
    }
    const note=String(layer.querySelector('[name="orderCatalogNote"]')?.value||'').trim();
    let draft=rememberSource()||new Map();
    const confirmed=[];
    let active=null,attempted=false;
    saving=true;sync();
    try{
      await loadInventory();
      if(!layer.isConnected||getAuthToken()!==combinedToken)throw Error('Сеанс изменился или форма закрыта.');
      const currentItems=new Map(getInventoryItems().map(item=>[String(item.itemId),item]));
      for(const group of groups.values()){
        group.lines=group.entries.map(({item,packages,packPrice})=>{
          const stock=currentItems.get(String(item.orderStock?.itemId));
          const offer=stock?.supplierOffers?.find(offer=>offer.isActive!==false&&String(offer.offerId)===String(item.stockOrderQuote?.offerId)&&String(offer.counterpartyId)===String(group.company.id)&&String(offer.catalogItemId||'')===String(item.orderOfferCatalogId||''));
          const currentQuote=offer?orderSupplierQuote(stock,group.company.name,offer.offerId):null;
          if(!currentQuote||orderPriceInput(currentQuote.expectedPrice??currentQuote.price)!==packPrice)throw Error('Предложение изменилось: '+item.name+'. Откройте список заново.');
          return {itemId:stock.itemId,offerId:offer.offerId,packages,packPrice,
            ...(currentQuote.sku?{sku:currentQuote.sku}:{}),...(currentQuote.barcode?{barcode:currentQuote.barcode}:{})};
        });
      }
      for(const group of groups.values()){
        if(!layer.isConnected||getAuthToken()!==combinedToken)throw Error('Сеанс изменился или форма закрыта.');
        active=group;attempted=true;
        const previous=new Set(getInventoryOrders().map(order=>String(order.orderId)));
        const guarded=new Map(draft);
        for(const {item} of group.entries){
          const entry=guarded.get(item.itemId);
          if(entry)guarded.set(item.itemId,{...entry,checked:false});
        }
        if(draftAccountCurrent())writeOrderDraft(draftKey(),guarded);
        await createInventoryPurchaseOrder({supplier:group.company.name,note,lines:group.lines});
        if(getAuthToken()!==combinedToken)throw Error('Сеанс изменился.');
        const created=getInventoryOrders().filter(order=>!previous.has(String(order.orderId))&&order.status==='formed'&&order.supplier===group.company.name);
        if(created.length!==1)throw Error('Создание заказа не подтверждено.');
        const id=created[0].orderId;
        confirmed.push({id,name:group.company.name});
        draft=remainingOrderDraft(draft,new Set(group.entries.map(({item})=>item.itemId)));
        if(draftAccountCurrent())saveDraft(draft);
        for(const {item,index} of group.entries){
          chosen.delete(item.itemId);
          const input=layer.querySelector('[name="orderPackages-'+index+'"]');
          if(input)input.value='';
        }
      }
      layer.v2Close?.();
      onSaved(confirmed.length===1?confirmed[0].id:'');
    }catch(error){
      unconfirmed=attempted;
      if(confirmed.length){
        onSaved('');
        directResult.hidden=false;directResult.textContent='Сформированы заказы: '+confirmed.map(order=>order.name+' № '+orderNumber(order.id)).join(', ')+'.';
      }
      errorHost.textContent=(active?active.company.name+': ':'')+(error?.message||'Не удалось сформировать заказ.')+(attempted?' Проверьте раздел «Заказы» перед повтором.':'');
    }finally{saving=false;if(layer.isConnected)sync();}
  };
  submit?.addEventListener('click', async () => {
    if(combined){await saveCombinedOrders();return;}
    if (saving || unconfirmed || sourceLoading || !supplier.trim() || (direct?(!chosen.size||chosen.size>500):(!selected.size||selected.size>500))) return;
    if(fullCatalog&&!stockOnly){
      if(!sourceCompany)return;
      const orderRows=[],quantities=new Map(),prices=new Map();
      errorHost.textContent='';
      for(const [index,item] of rows.entries()){
        if(!chosen.has(item.itemId))continue;
        const quantity=Number(layer.querySelector('[name="orderPackages-'+index+'"]')?.value);
        const price=orderPriceInput(layer.querySelector('[name="orderPrice-'+index+'"]')?.value);
        if(!Number.isSafeInteger(quantity)||quantity<1||quantity>100000){errorHost.textContent='Укажите количество: '+item.name;return;}
        if(price==null||!Number.isFinite(price)){errorHost.textContent='Укажите цену: '+item.name;return;}
        const id=String(item.orderCatalogRow.id);
        orderRows.push(item.orderCatalogRow);quantities.set(id,String(quantity));prices.set(id,price);
      }
      const draft=rememberSource()||new Map();
      const submitted=new Set(rows.filter(item=>chosen.has(item.itemId)).map(item=>item.itemId));
      const key=draftKey();
      saving=true;sync();let attempted=false;
      try{
        const {createInventoryOrderFromCatalog}=await import('./counterparties.js');
        const note=String(layer.querySelector('[name="orderCatalogNote"]')?.value||'').trim();
        if(!pendingCatalogLinks.has(sourceCompany.id))pendingCatalogLinks.set(sourceCompany.id,new Map());
        const id=await createInventoryOrderFromCatalog(sourceCompany,orderRows,quantities,prices,note,pendingCatalogLinks.get(sourceCompany.id),()=>{
          attempted=true;
          // If the request outcome is unknown, never automatically re-check the same lines.
          const pending=new Map(draft);
          for(const itemId of submitted){const entry=pending.get(itemId);if(entry)pending.set(itemId,{...entry,checked:false});}
          if(draftAccountCurrent())writeOrderDraft(key,pending);
        });
        if(!id)throw Error('Создание заказа не подтверждено.');
        const remaining=remainingOrderDraft(draft,submitted);
        sourceDrafts.set(supplier,remaining);
        const stored=draftAccountCurrent()&&writeOrderDraft(key,remaining);
        if(remaining.size&&!stored){
          // Keep the remaining draft visible if durable browser storage is unavailable.
          for(const itemId of submitted){
            chosen.delete(itemId);
            const index=indexByItem.get(itemId);
            const input=layer.querySelector('[name="orderPackages-'+index+'"]');
            if(input)input.value='';
          }
          directResult.hidden=false;
          directResult.textContent='Заказ № '+orderNumber(id)+' сформирован. Черновик остался в текущем окне: сохранение в браузере недоступно.';
          return;
        }
        layer.v2Close?.();onSaved(id);
      }catch(error){unconfirmed=attempted;errorHost.textContent=(error?.message||'Не удалось сохранить заказ.')+(attempted?' Проверьте раздел «Заказы» перед повтором.':'');}
      finally{saving=false;if(layer.isConnected)sync();}
      return;
    }
    if(stockOnly&&!sourceCompany)return;
    const lines = [];
    errorHost.textContent = '';
    for (const item of rows) {
      if (!orderIncludes(item)) continue;
      const index = indexByItem.get(item.itemId);
      const input = layer.querySelector('[name="orderPackages-' + index + '"]');
      const quantity = Number(String(input?.value || '').replace(',', '.'));
      if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > 100000) {
        errorHost.textContent = 'Укажите целое число упаковок: ' + item.name;
        return;
      }
      // Orders are counted in whole packages; no tare/net weight at order time.
      const priceInput = layer.querySelector('[name="orderPrice-' + index + '"]');
      const price = orderPriceInput(priceInput?.value);
      if (price !== null && !Number.isFinite(price)) {
        errorHost.textContent = 'Проверьте цену позиции: ' + item.name;
        return;
      }
      const quote = quoteFor(item);
      if(stockOnly&&(!quote?.offerId||price==null)){errorHost.textContent='Укажите цену и проверьте связь: '+item.name;return;}
      const old = existingByItem.get(item.itemId);
      // An unknown price is explicitly zero until the invoice arrives. Never
      // substitute an offer from another supplier via the server primary offer.
      lines.push({
        itemId: item.itemId, packages: quantity, packPrice: price ?? 0,
        ...(quote?.offerId ? { offerId: quote.offerId }
          : old?.offerId ? { offerId: old.offerId } : {}),
      });
    }
    saving = true;
    sync();
    try {
      const payload = { supplier, note: stockOnly?String(layer.querySelector('[name="orderCatalogNote"]')?.value||'').trim():existing?.note || '', lines };
      const previousIds = new Set(getInventoryOrders().map(order => order.orderId));
      if (existing) await updateInventoryPurchaseOrder(existing.orderId, payload);
      else await createInventoryPurchaseOrder(payload);
      const created = existing ? null
        : getInventoryOrders().find(order => !previousIds.has(order.orderId));
      if(direct){
        const matches=getInventoryOrders().filter(order=>!previousIds.has(order.orderId)&&order.status==='formed'&&String(order.supplier||'').trim().replace(/\s+/g,' ').toLocaleLowerCase('ru-RU')===supplier.trim().replace(/\s+/g,' ').toLocaleLowerCase('ru-RU')&&order.lines?.length===lines.length&&lines.every(line=>order.lines.some(saved=>String(saved.itemId)===String(line.itemId)&&Number(saved.packages)===line.packages&&Math.abs(Number(saved.packPrice)-line.packPrice)<0.011&&(!line.offerId||String(saved.offerId)===String(line.offerId)))));
        if(matches.length!==1)throw new Error('Создание заказа не подтверждено полностью.');
        if(stockOnly){const submitted=new Set(lines.map(line=>line.itemId));const remaining=remainingOrderDraft(persistedDraft(),submitted);saveDraft(remaining);const baseKey=orderDraftStorageKey(accountId,'stock-only:');if(draftAccountCurrent())writeOrderDraft(baseKey,remainingOrderDraft(readOrderDraft(baseKey),submitted));layer.v2Close?.();onSaved(matches[0].orderId);return;}
        for(const line of lines){
          selected.delete(line.itemId);chosen.delete(line.itemId);
          catalogRow(indexByItem.get(line.itemId))?.remove();
        }
        directResult.hidden=false;
        directResult.textContent='Заказ № '+orderNumber(matches[0].orderId)+' сформирован · '+lines.length+' поз.';
        onSaved(matches[0].orderId);
        if(!selected.size)layer.v2Close?.();
      }else{
        layer.v2Close?.();
        onSaved(created?.orderId || '');
      }
    } catch (error) {
      if(direct)unconfirmed=true;
      errorHost.textContent = (error instanceof Error ? error.message : 'Не удалось сохранить заказ.')+(direct?' Проверьте раздел «Заказы» перед повторным оформлением.':'');
    } finally {
      saving = false;
      if (layer.isConnected) sync();
    }
  });
  if(combined)void loadCombined();
  else if(fullCatalog){if(supplier)void setSupplier(supplier);else replaceSource(warehouseRows,accountId?persistedDraft():sourceDrafts.get(''));}
  filterCatalog();
  sync();
  if(direct&&!fullCatalog&&selected.size>500)errorHost.textContent='Выбирайте не более 500 позиций на один заказ.';
  return layer;
}

export async function openInventoryOrderFromStock(root, selectedItemIds=[], onSaved=()=>{}, {manufacturer:manufacturerScope=''}={}) {
  const stock=getInventoryItems();
  const ids=stockOperationItems(stock,manufacturerScope,selectedItemIds).filter(()=>selectedItemIds.length>0).map(item=>String(item.itemId));
  if(selectedItemIds.length&&!ids.length)return openNotice({title:'Заказ',message:'Выбранные позиции больше недоступны.'});
  try {
    const {loadInventoryOrderCompanies}=await import('./counterparties.js');
    const companies=await loadInventoryOrderCompanies();
    if(!root.isConnected)return null;
    const names=[...new Set(stockOperationCompanies(companies,stock,manufacturerScope).map(company=>String(company.name||'').trim()).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'ru'));
    return openInventoryOrderReview(root,{mode:ids.length?'all':'target',directSuppliers:names,fullCatalog:true,stockOnly:true,manufacturerScope},null,onSaved,ids);
  }catch(error){if(root.isConnected)openNotice({title:'Контрагенты',message:error?.message||'Не удалось загрузить контрагентов.'});}
}

export function openOrderForCounterparty(root,company,onSaved=()=>{}) {
  return openInventoryOrderReview(root,{mode:'target',supplier:company.name,directSuppliers:[company.name],fullCatalog:true},null,onSaved);
}

function openInventoryOrderSelection(root, existing = null, onSaved = () => {}, seedItemIds = []) {
  const catalog = getInventoryItems();
  const manufacturers = [...new Set(catalog.map(manufacturer))].sort((a, b) => a.localeCompare(b, 'ru'));
  const markup = '<div class="form-grid" data-inventory-order-criteria>' +
    select({
      label: 'Расчёт', name: 'orderThreshold', value: seedItemIds.length ? 'all' : 'target', options: [
        ...ORDER_MODES,
      ],
    }) +
    field({
      label: 'Поставщик / место покупки', name: 'orderSupplier',
      value: existing?.supplier || '', autocomplete: 'off',
    }) +
    select({
      label: 'Производитель', name: 'orderManufacturer', value: '', options: [
        { value: '', label: 'Все производители' },
        ...manufacturers.map(value => ({ value, label: value })),
      ],
    }) +
    select({
      label: 'Сортировка', name: 'orderSort', value: 'position', options: [
        { value: 'position', label: 'По порядку' },
        { value: 'name', label: 'По названию' },
        { value: 'quantity', label: 'По количеству' },
      ],
    }) +
    actionBlock(button('Продолжить', { data: 'data-inventory-order-next' })) +
    '</div>';
  const criteria = mountModal(root, modal(markup, { variant: 'q', title: 'Параметры заказа' }));
  if (!criteria) return null;
  const next=criteria.querySelector('[data-inventory-order-next]');
  const supplierField=criteria.querySelector('[name="orderSupplier"]');
  const syncSupplier=()=>{if(next)next.disabled=!String(supplierField?.value||'').trim();};
  supplierField?.addEventListener('input',syncSupplier);syncSupplier();
  next?.addEventListener('click', () => {
    const read = name => String(criteria.querySelector('[name="' + name + '"]')?.value || '');
    if(!read('orderSupplier').trim())return;
    openInventoryOrderReview(criteria, {
      mode: read('orderThreshold'),
      supplier: read('orderSupplier').trim(),
      manufacturerFilter: read('orderManufacturer'),
      sorting: read('orderSort'),
    }, existing, createdOrderId => {
      criteria.v2Close?.();
      onSaved(createdOrderId);
    }, seedItemIds);
  });
  return criteria;
}

// Already selected Desktop stock positions go directly to the existing order
// review/save owner. Criteria are only for a new selection from the catalog.
export async function openInventoryOrderFromSelection(root, selectedItemIds = [], onSaved = () => {}) {
  const ids = [...new Set(selectedItemIds.map(String))].filter(id => Boolean(getInventoryItem(id)));
  if (!ids.length) return openNotice({ title: 'Заказ', message: 'Выберите позиции для заказа.' });
  if(!inventoryDesktop(root))return openInventoryOrderSelection(root,null,onSaved,ids);
   // Known counterparties are the same catalog as Orders; current offer names
  // are a fallback if the counterparty read is temporarily unavailable.
  const fallback=getInventoryItems().flatMap(item=>[item.supplier,...(item.supplierOffers||[]).map(offer=>offer.supplier)]);
  let companies=[];
  try{const {loadInventoryOrderSupplierNames}=await import('./counterparties.js');companies=await loadInventoryOrderSupplierNames();}catch{}
  if(!root.isConnected)return null;
  const directSuppliers=[...new Set([...companies,...fallback].map(value=>String(value||'').trim()).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'ru'));
  return openInventoryOrderReview(root,{mode:'all',directSuppliers},null,onSaved,ids);
}

// A supplier invoice arrives after a purchase order was already formed.
// Keep this editor limited to the persisted order's exact lines: prices are
// facts of this order, not writes to warehouse cards or supplier price lists.
// Transfer only unfulfilled positions to a saved next order. We use the
// existing persisted PurchaseOrder API; there is no browser-only waiting list.
// New order first, then source correction, with compensation on failure.
async function transferMissingOrderLines(sourceOrder, selectedIndexes, onAttempt) {
  const current = getInventoryOrder(sourceOrder.orderId);
  if (!current || current.status !== 'formed') throw new Error('Исходный заказ уже нельзя изменять.');
  const original = Array.isArray(sourceOrder.lines) ? sourceOrder.lines : [];
  const currentLines = Array.isArray(current.lines) ? current.lines : [];
  if (current.supplier!==sourceOrder.supplier||current.note!==sourceOrder.note||JSON.stringify(currentLines)!==JSON.stringify(original))
    throw new Error('Заказ изменился. Откройте его заново перед переносом.');
  const selected = new Set(selectedIndexes);
  const missing = original.filter((_,index) => selected.has(index));
  const remaining = original.filter((_,index) => !selected.has(index));
  if (!missing.length) throw new Error('Отметьте позиции, которых нет у поставщика.');
  if (!remaining.length) throw new Error('В заказе должна остаться хотя бы одна позиция. Полный перенос пока не поддерживается.');
  const allItems = getInventoryItems();
  if (missing.some(line => !allItems.some(item => item.itemId === line.itemId))) {
    throw new Error('Один из товаров недоступен в складе. Перенос не выполнен.');
  }
  const prepared = lines => lines.map(line => ({
    itemId: line.itemId, packages: Number(line.packages),
    packPrice: Number(line.packPrice) || 0,
    ...(line.offerId ? { offerId: line.offerId } : {}),
    ...(line.sku!=null?{sku:line.sku}:{}),...(line.barcode!=null?{barcode:line.barcode}:{})
  }));
  const oldIds = new Set(getInventoryOrders().map(order => order.orderId));
  const destinationPayload = {
    supplier: current.supplier || '',
    note: 'В следующий заказ · перенос из № ' + orderNumber(current.orderId),
    // A new supplier invoice will have its own prices; never copy the
    // previous invoice as the confirmed price of goods not supplied.
    lines: prepared(missing).map(line=>({...line,packPrice:0})),
  };
  onAttempt();
  await createInventoryPurchaseOrder(destinationPayload);
  const next = getInventoryOrders().filter(order => !oldIds.has(order.orderId));
  if (next.length !== 1) {
    throw new Error('Новый заказ создан, но его номер не подтверждён. Обновите список заказов перед повтором.');
  }
  const nextId = next[0].orderId;
  try {
    await updateInventoryPurchaseOrder(current.orderId, {
      supplier: current.supplier || '',
      note: [current.note, 'Не поставлено · перенесено в заказ № ' + orderNumber(nextId)]
        .filter(Boolean).join('\n'),
      lines: prepared(remaining),
    });
  } catch (cause) {
    // Network failure after a successful server write is possible. Do not
    // delete the new order until the original has been re-read and proven
    // unchanged, otherwise the missing lines could be lost from both orders.
    let verified = null;
    try {
      await loadInventory();
      verified = getInventoryOrder(current.orderId);
    } catch { /* Unknown remote state: preserve the new order. */ }
    const lineKeys = orderLines => (orderLines || []).map(line =>
      JSON.stringify([line.itemId,line.offerId||'',line.sku||'',line.barcode||'',Number(line.packages),Number(line.packPrice)])).sort();
    const sameLines = (a, b) => {
      const left = lineKeys(a), right = lineKeys(b);
      return left.length === right.length && left.every((v, i) => v === right[i]);
    };
    if (verified?.status === 'formed' && sameLines(verified.lines, remaining)) {
      return nextId; // The source did save, only its response was lost.
    }
    if (!verified || verified.status !== 'formed' || !sameLines(verified.lines, original)) {
      throw new Error('Новый заказ № ' + orderNumber(nextId) +
        ' сохранён. Состояние исходного не подтверждено. Проверьте оба заказа перед повтором.');
    }
    try {
      await deleteInventoryPurchaseOrder(nextId);
    } catch {
      throw new Error('Новый заказ № ' + orderNumber(nextId) +
        ' сохранён, исходный не изменён. Не повторяйте перенос: проверьте оба заказа.');
    }
    throw cause;
  }
  return nextId;
}

function openInventoryOrderCarryOver(root, order, selectedIndexes, onSaved, onUnconfirmed) {
  if(order?.status!=='formed'||!selectedIndexes.size)return;
  if(selectedIndexes.size>=order.lines.length)return openNotice({title:'Перенести',message:'Оставьте в текущем заказе хотя бы одну позицию.'});
  const popup=mountModal(root,modal('<p>Выбранные позиции перейдут в новый неоплаченный заказ. Остальные останутся здесь.</p>'+
    '<p class="form-error" data-inventory-carryover-error role="status"></p>'+
    actionBlock(button('Отмена',{variant:'secondary',data:'data-inventory-carryover-cancel'})+
      button('Перенести',{data:'data-inventory-carryover-save'})),{title:'Перенести',variant:'x',surface:'app'}));
  const save=popup?.querySelector('[data-inventory-carryover-save]');
  popup?.querySelector('[data-inventory-carryover-cancel]')?.addEventListener('click',()=>popup.v2Close?.());
  save?.addEventListener('click',async()=>{
    if(save.disabled)return;
    save.disabled=true;
    let attempted=false;
    try{
      await loadInventory();
      if(!root.isConnected||!popup.isConnected)return;
      const nextOrderId=await transferMissingOrderLines(order,selectedIndexes,()=>{attempted=true;});
      popup.v2Close?.();onSaved(nextOrderId);
    }catch(error){
      popup.querySelector('[data-inventory-carryover-error]').textContent=String(error?.message||'Перенос не выполнен.')+
        (attempted?' Проверьте раздел «Заказы» перед повтором.':'');
      if(attempted)onUnconfirmed();else save.disabled=false;
    }
  });
  return popup;
}

function openOrderStockTable({desktop,lines,replaceIndex=null,onChoose}) {
  const replacing=replaceIndex==null?null:lines[replaceIndex];
  const occupied=new Set(lines.filter((_,index)=>index!==replaceIndex).map(line=>String(line.itemId)));
  const candidates=getInventoryItems().filter(item=>!occupied.has(String(item.itemId))&&String(item.itemId)!==String(replacing?.itemId||''));
  const companies=[...new Set(candidates.map(manufacturer))].sort((a,b)=>a.localeCompare(b,'ru'));
  let sort='position-asc',brand='';
  const title=replacing?'Заменить '+replacing.name:'Добавить позицию';
  const popup=mountModal(document.body,modal('<div data-order-stock-picker>'+
    '<div class="ui-header-query">'+headSearch('data-order-stock-search')+
    compactButton({kind:'filter',aria:'Фильтр',data:'data-order-stock-filter'})+
    compactButton({kind:'sort',aria:'Сортировка',data:'data-order-stock-sort'})+
    '</div><div data-order-stock-options></div></div>',
    {variant:'x',xRole:'editor',title,surface:'app',className:'modal--form-sheet'}));
  if(!popup)return;
  const search=popup.querySelector('[data-order-stock-search]'),host=popup.querySelector('[data-order-stock-options]');
  const draw=()=>{
    const term=String(search.value||'').trim().toLocaleLowerCase('ru-RU');
    const visible=sortOrderCatalogRows(candidates.filter(item=>(!brand||manufacturer(item)===brand)&&
      (!term||searchText(item).includes(term)||String(item.shortName||'').toLocaleLowerCase('ru-RU').includes(term))),sort);
    host.innerHTML=visible.length?inventoryTable(visible,[
      {key:'name',label:'Наименование',render:item=>inventoryRowButton(item.shortName||item.name,'data-order-stock-choice',item.itemId)},
      ...(desktop?[{key:'manufacturer',label:'Производитель',render:item=>escapeHtml(manufacturer(item))}]:[]),
    ],'Остатки',{columnLayout:!desktop,headerless:!desktop}):'<p>Нет позиций</p>';
    bindInventoryTableRows(host,'[data-order-stock-choice]',control=>{
      const chosen=candidates.find(item=>String(item.itemId)===control.dataset.orderStockChoice);
      if(!chosen)return;
      popup.v2Close?.();onChoose(chosen);
    });
  };
  search.addEventListener('input',draw);
  popup.querySelector('[data-order-stock-sort]').addEventListener('click',event=>
    inventoryDesktopSort(event.currentTarget,ORDER_CATALOG_SORT_OPTIONS,sort,value=>{sort=value;draw();}));
  popup.querySelector('[data-order-stock-filter]').addEventListener('click',event=>
    inventoryDesktopFilter(event.currentTarget,{manufacturer:brand},value=>select({label:'Производитель',name:'manufacturer',
      value:value.manufacturer,options:[{label:'Все',value:''},...companies.map(label=>({label,value:label}))]}),
    value=>{brand=value.manufacturer;draw();}));
  draw();
}

function openInventoryOrderInvoice(root, orderId, onSaved = () => {}, companies = null, mobile = false, onReceiptReplacement = null) {
  const order=getInventoryOrder(orderId);
  if(!order||!['formed','paid'].includes(order.status))
    return openNotice({title:'Цены по счёту',message:'Полученный заказ нельзя исправлять этим редактором.'});
  const paid=order.status==='paid';
  if(paid&&!companies)return import('./counterparties.js').then(async module=>{
    await loadInventory();
    return openInventoryOrderInvoice(root,orderId,onSaved,await module.loadInventoryOrderCompanies(),mobile,onReceiptReplacement);
  }).catch(error=>openNotice({title:'Контрагент',message:String(error.message||error)}));
  if(!order.lines?.length)return openNotice({title:'Цены по счёту',message:'В заказе нет позиций.'});
  let supplier=String(order.supplier||'');
  let companyId=(companies||[]).find(company=>company.name===supplier)?.id||'';
  const normalize=value=>String(value||'').trim().replace(/\s+/g,' ').toLocaleLowerCase('ru-RU');
  const offersFor=line=>(getInventoryItem(line.itemId)?.supplierOffers||[]).filter(offer=>supplier&&normalize(offer.supplier)===normalize(supplier)&&offer.offerId);
  const lines=order.lines.map(line=>({...line}));
  const quoteFor=line=>orderSupplierQuote(getInventoryItem(line.itemId),supplier,line.offerId||'',line);
  const assignQuote=(line,preferred='',replacePrice=false)=>{
    const item=getInventoryItem(line.itemId);
    let quote=orderSupplierQuote(item,supplier,preferred,line);
    if(!quote&&!preferred)quote=orderSupplierQuote(item,supplier);
    line.offerId=quote?.offerId||'';
    if(quote){
      line.sku=quote.sku;line.barcode=quote.barcode;
      if(replacePrice||!(Number(line.packPrice)>0))line.packPrice=quote.expectedPrice??quote.price??'';
    }else if(replacePrice)line.packPrice='';
  };
  for(const line of mobile?[]:lines){
    const preferred=offersFor(line).some(offer=>offer.offerId===line.offerId)?line.offerId:'';
    assignQuote(line,preferred);
  }
  const optionsFor=line=>offersFor(line).filter(offer=>!mobile||offer.isActive!==false).map(offer=>{
    const quote=mobile?orderSupplierQuote(getInventoryItem(line.itemId),supplier,offer.offerId):null;
    const price=mobile?(quote?.expectedPrice??quote?.price):offer.effectivePrice;
    return {value:String(offer.offerId),label:offer.supplierSku||offer.barcode||'Предложение',
      meta:[price!=null?rubles(price):'',offer.barcode].filter(Boolean).join(' · ')};
  });
  const desktopTable=()=>inventoryTable(lines.map((line,index)=>({line,index})),[
    {key:'name',label:'Наименование',render:({line})=>escapeHtml(line.name||getInventoryItem(line.itemId)?.name||'Позиция')},
    {key:'sku',label:'Артикул',render:({line,index})=>{
      const options=optionsFor(line);
      const canSplit=options.some(option=>!lines.some(value=>value.itemId===line.itemId&&value.offerId===option.value));
      return (options.length?select({name:'invoiceOffer-'+index,aria:'Артикул: '+line.name,
        value:line.offerId||'',options:[{value:'',label:'Выберите предложение'},...options]}):escapeHtml(line.sku||line.barcode||'—'))+
        (canSplit?button('Разделить',{variant:'secondary',data:'data-invoice-split="'+index+'"'}):'');
    }},
    {key:'quantity',label:'Кол-во',render:({line,index})=>field({name:'invoicePackages-'+index,type:'number',
      min:'1',max:'100000',step:'1',inputmode:'numeric',value:line.packages,aria:'Количество: '+line.name})},
    {key:'price',label:'Цена',render:({line,index})=>field({name:'invoicePrice-'+index,type:'number',min:'0',
      max:'100000000',step:'0.01',inputmode:'decimal',value:Number(line.packPrice)>0?line.packPrice:'',aria:'Цена: '+line.name})+
      '<small data-inventory-invoice-difference="'+index+'"></small>'},
    {key:'total',label:'Сумма',render:({index})=>'<strong data-inventory-invoice-line-total="'+index+'"></strong>'},
    ...(lines.length>1?[{key:'remove',label:'',narrow:true,render:({line,index})=>
      compactButton({kind:'remove',data:'data-invoice-remove="'+index+'"',aria:'Убрать '+line.name})}]:[]),
  ],'Заказ');
  const mobileTable=()=>{
    const withArticles=lines.some(line=>optionsFor(line).length>1);
    const input=(line,index,price)=>'<div class="inventory-order-mobile-quantity">'+field({label:'',
      name:(price?'invoicePrice-':'invoicePackages-')+index,type:'number',min:price?'0':'1',
      max:price?'100000000':'100000',step:price?'0.01':'1',inputmode:price?'decimal':'numeric',
      placeholder:price?'₽':'шт.',value:price?(Number(line.packPrice)>0?line.packPrice:''):line.packages,
      data:'aria-label="'+escapeHtml((price?'Цена, ₽: ':'Количество, шт.: ')+(line.name||getInventoryItem(line.itemId)?.name||''))+'"'})+'</div>';
    return inventoryTable(lines.map((line,index)=>({line,index})),[
      {key:'identity',label:'Наименование',render:({line,index})=>{
        const title=getInventoryItem(line.itemId)?.shortName||line.name||getInventoryItem(line.itemId)?.name||'Позиция';
        const article=line.sku||line.barcode||optionsFor(line).find(option=>option.value===line.offerId)?.label||'';
        return '<div class="combined-order-identity">'+(lines.length>1?compactButton({kind:'remove',data:'data-invoice-remove="'+index+'"',aria:'Убрать '+title}):'')+
          '<div class="combined-order-name">'+inventoryRowButton(title,'class="inventory-order-seed-name" data-order-editor-name data-invoice-replace',index)+
          (article?'<small class="ui-list__secondary" data-order-row-balance title="'+escapeHtml(article)+'">'+escapeHtml(article)+'</small>':'')+'</div></div>';
      }},
      {key:'order-quantity',label:'Количество',width:76,render:({line,index})=>input(line,index,false)},
      {key:'order-price',label:'Цена',width:76,render:({line,index})=>input(line,index,true)},
      ...(withArticles?[{key:'order-article',label:'Артикул',width:36,render:({line,index})=>{
        const options=optionsFor(line);
        if(options.length<=1)return '';
        const name=getInventoryItem(line.itemId)?.shortName||line.name||getInventoryItem(line.itemId)?.name||'Позиция';
        return select({name:'invoiceOffer-'+index,aria:'Выбрать артикул: '+name,pickerTitle:'Артикул · '+name,triggerKind:'group',
          data:'data-order-editor-article title="Выбрать артикул"',value:line.offerId||'',options});
      }}]:[]),
    ],'Заказ',{columnLayout:true,headerless:true}).replace('<div ','<div data-order-mobile-list ');
  };
  const stockChoices=()=>button('+',{aria:'Добавить позицию',data:'data-order-editor-add-open'});
  const markup='<div class="form-grid" data-inventory-order-invoice'+(mobile?' data-order-editor-mobile':'')+'>'+
    (paid?select({label:'Контрагент',name:'invoiceCompany',value:String(companyId),options:[{value:'',label:'Выберите контрагента'},...companies.map(company=>({value:String(company.id),label:company.name}))]}):'')+
    (mobile?'<div data-order-editor-add>'+stockChoices()+'</div>':'')+
    (typeof order.supplierInvoiceNumber==='string'&&order.updatedAt
      ?textareaField({label:'Примечание',name:'inventoryOrderEditNote',value:order.note||'',rows:1,maxlength:'4096'}):'')+
    '<div data-inventory-invoice-rows>'+(mobile?mobileTable():desktopTable())+'</div>'+
    (paid?field({label:'Фактически оплачено, ₽',name:'invoicePaidTotal',type:'number',min:'0',step:'0.01',inputmode:'decimal',value:order.total}):'')+
    (mobile?'<div class="ui-table-totals" data-table-totals-align="end"><output data-inventory-invoice-total></output></div>':'<p data-inventory-invoice-total></p>')+
    '<p class="form-error" data-inventory-invoice-error role="status"></p>'+
    actionBlock(button(mobile?'Сохранить':'Сохранить цены',{className:mobile?'ui-button--content-width':'',data:'data-inventory-invoice-save'}))+'</div>';
  const layer=mountModal(root,modal(markup,{variant:'q',title:mobile?'Редактор':paid?'Корректировать заказ':'Цены по счёту'}));
  if(!layer)return null;
  const totalHost=layer.querySelector('[data-inventory-invoice-total]'),errorHost=layer.querySelector('[data-inventory-invoice-error]');
  const save=layer.querySelector('[data-inventory-invoice-save]'),form=layer.querySelector('[data-inventory-order-invoice]');
  const host=layer.querySelector('[data-inventory-invoice-rows]');
  const addHost=form.querySelector('[data-order-editor-add]');
  const noteInput=form.querySelector('[name="inventoryOrderEditNote"]');
  if(noteInput) {
    // Match the resting height of the shared single-line field; grow on actual text.
    noteInput.style.minHeight='var(--ui-field-height)';
    noteInput.style.resize='none';
    const fitNote=()=>{
      noteInput.style.height='auto';
      const style=getComputedStyle(noteInput);
      noteInput.style.height=Math.ceil(noteInput.scrollHeight+parseFloat(style.borderTopWidth)+parseFloat(style.borderBottomWidth))+'px';
    };
    noteInput.addEventListener('input',fitNote);
    fitNote();
  }
  const currentNote=()=>String(noteInput?noteInput.value:order.note||'').trim();
  if(mobile){
    moveDesktopQTool(save,{compactHeader:true,titleBelow:true});
    const saveSlot=save.closest('.desktop-q-action-slot');
    if(addHost&&saveSlot)saveSlot.before(addHost);
  }else if(inventoryDesktop(layer))moveDesktopQTool(save);
  const initial=JSON.stringify(lines.map(line=>[line.itemId,Number(line.packages),orderPriceInput(line.packPrice)??0,line.offerId||'']));
  let saving=false,lastRequest='',correctionId='';
  const get=(name,index)=>layer.querySelector('[name="'+name+'-'+index+'"]');
  const collect=()=>lines.forEach((line,index)=>{
    if(get('invoicePackages',index))line.packages=get('invoicePackages',index).value;
    if(get('invoicePrice',index))line.packPrice=get('invoicePrice',index).value;
  });
  const sync=()=>{
    collect();let knownTotal=0,unknown=0,invalid=false;
    const seen=new Set();
    lines.forEach((line,index)=>{
      const packages=Number(line.packages),price=orderPriceInput(line.packPrice),quote=quoteFor(line);
      const amountHost=layer.querySelector('[data-inventory-invoice-line-total="'+index+'"]');
      const difference=layer.querySelector('[data-inventory-invoice-difference="'+index+'"]');
      const key=JSON.stringify([line.itemId,line.offerId||'']);
      if(seen.has(key)||!Number.isSafeInteger(packages)||packages<1||packages>100000||price!=null&&!Number.isFinite(price))invalid=true;
      seen.add(key);
      if(!(price>0)){unknown++;if(amountHost)amountHost.textContent='—';}
      else{const total=Math.round(price*packages*100)/100;knownTotal+=total;if(amountHost)amountHost.textContent=rubles(total);}
      if(difference)difference.textContent=quote?.price>0
        ? price>0 ? (Math.abs(price-quote.price)<0.005?'Цена совпадает с прайсом':(price<quote.price?'Скидка относительно прайса: ':'Выше прайса на ')+Math.abs(Math.round((1-price/quote.price)*10000)/100).toLocaleString('ru-RU')+'%') : 'Прайс: '+rubles(quote.price)
        : 'Нет цены прайса для сравнения';
    });
    const total=Math.round(knownTotal*100)/100;
    totalHost.textContent=unknown?'Известная сумма: '+rubles(total)+' · без цены: '+unknown+' поз.':'Итого: '+rubles(total);
    const actual=orderPriceInput(layer.querySelector('[name="invoicePaidTotal"]')?.value);
    const orderChanged=JSON.stringify(lines.map(line=>[line.itemId,Number(line.packages),Number(line.packPrice||0),line.offerId||'']))!==initial
      ||paid&&(String(supplier)!==String(order.supplier||'')||actual!==Number(order.total));
    const noteChanged=Boolean(noteInput&&currentNote()!==String(order.note||'').trim());
    const noteOnly=noteChanged&&!orderChanged;
    const changed=orderChanged||noteChanged;
    if(mobile){
      save.hidden=!changed;
      const add=addHost?.querySelector('[data-order-editor-add-open]');
      if(add){
        // The main action is Add in the untouched editor and Save once dirty.
        add.classList.remove('ui-button--secondary');
        add.classList.toggle('ui-button--pearl',changed);
        add.disabled=saving||lines.length>=500;
      }
    }
    save.disabled=saving||!noteOnly&&(invalid||!supplier||(paid&&unknown>0))||Boolean(noteInput&&noteInput.value.length>4096);
    return {total,unknown,invalid,noteOnly};
  };
  const redraw=()=>{
    host.innerHTML=mobile?mobileTable():desktopTable();
    if(addHost)addHost.innerHTML=stockChoices();
    sync();
  };
  form?.addEventListener('input',event=>{if(event.target===noteInput||/^invoice(?:Price|Packages)-\d+$/.test(event.target?.name||'')||event.target?.name==='invoicePaidTotal')sync();});
  const pickMobilePosition=(replaceIndex=null)=>{
    if(saving||replaceIndex==null&&lines.length>=500)return;
    if(paid&&replaceIndex!=null){
      sync();
      if(!save.hidden){errorHost.textContent='Сначала сохраните правки счёта, затем укажите замену.';return;}
      if(!onReceiptReplacement||!lines[replaceIndex]?.lineId){
        errorHost.textContent='Замену в оплаченном заказе укажите при приёмке.';return;
      }
    }
    collect();
    openOrderStockTable({desktop:false,lines,replaceIndex,onChoose:stock=>{
      const previous=replaceIndex==null?null:lines[replaceIndex];
      if(replaceIndex!=null&&!previous)return;
      if(paid&&previous){
        if(onReceiptReplacement(previous.lineId,String(stock.itemId)))layer.v2Close?.();
        else errorHost.textContent='Приёмка изменилась. Откройте заказ заново.';
        return;
      }
      const line={itemId:stock.itemId,name:stock.shortName||stock.name,packages:previous?.packages||1,packPrice:''};
      assignQuote(line,'',true);
      if(previous)lines[replaceIndex]=line;
      else lines.push(line);
      redraw();
    }});
  };
  addHost?.addEventListener('click',event=>{if(event.target.closest('[data-order-editor-add-open]'))pickMobilePosition();});
  form?.addEventListener('change',event=>{
    if(saving)return;collect();
    if(event.target?.name==='invoiceCompany'){
      companyId=event.target.value;supplier=companies.find(company=>String(company.id)===String(companyId))?.name||'';
      lines.forEach(line=>assignQuote(line,'',true));redraw();return;
    }
    const match=/^invoiceOffer-(\d+)$/.exec(event.target?.name||'');
    if(match&&lines[Number(match[1])]){
      const line=lines[Number(match[1])];
      if(mobile&&String(line.offerId||'')===event.target.value)return;
      if(!event.target.value){line.offerId='';line.packPrice='';}
      else assignQuote(line,event.target.value,true);
      redraw();
    }
  });
  form?.addEventListener('click',event=>{
    if(saving)return;
    const split=event.target.closest?.('[data-invoice-split]'),remove=event.target.closest?.('[data-invoice-remove]');
    const replacement=event.target.closest?.('[data-invoice-replace]');
    if(replacement){pickMobilePosition(Number(replacement.dataset.invoiceReplace));return;}
    if(!split&&!remove)return;
    collect();
    if(remove&&lines.length>1){lines.splice(Number(remove.dataset.invoiceRemove),1);redraw();return;}
    if(split){
      const index=Number(split.dataset.invoiceSplit),line=lines[index];
      const offer=optionsFor(line).find(option=>!lines.some(value=>value.itemId===line.itemId&&value.offerId===option.value));
      if(!offer)return;
      if(Number(line.packages)<2){errorHost.textContent='Для разделения нужно не менее двух упаковок.';return;}
      const next={...line,packages:1};line.packages=Number(line.packages)-1;
      assignQuote(next,offer.value,true);lines.splice(index+1,0,next);redraw();
    }
  });
  save?.addEventListener('click',async()=>{
    if(saving||save.hidden)return;
    const {total,unknown,invalid,noteOnly}=sync();
    if(noteInput&&noteInput.value.length>4096||!noteOnly&&(invalid||!supplier||(paid&&unknown)))return;
    const payload={supplier,note:noteInput?currentNote():(order.note||''),lines:lines.map(line=>({
      itemId:line.itemId,packages:Number(line.packages),packPrice:orderPriceInput(line.packPrice)??0,
      ...(line.offerId?{offerId:line.offerId}:{}),
      ...(line.sku!=null?{sku:line.sku}:{}),...(line.barcode!=null?{barcode:line.barcode}:{})
    }))};
    if(paid&&!noteOnly){
      const actual=orderPriceInput(layer.querySelector('[name="invoicePaidTotal"]')?.value);
      if(actual!==total){errorHost.textContent='Сумма позиций должна совпадать с фактически оплаченной суммой.';return;}
      Object.assign(payload,{counterpartyId:companyId,expectedUpdatedAt:order.updatedAt,actualPaidTotal:actual});
      const signature=JSON.stringify(payload);if(signature!==lastRequest){lastRequest=signature;correctionId=globalThis.crypto.randomUUID();}
      payload.correctionId=correctionId;
    }
    saving=true;errorHost.textContent='';sync();
    try{
      if(noteOnly)await updateInventoryPurchaseOrderNote(orderId,{note:payload.note,expectedUpdatedAt:order.updatedAt});
      else if(paid)await correctInventoryPurchaseOrder(orderId,payload,order.financeOperationId);
      else {
        if(mobile){
          await loadInventory();
          const fresh=getInventoryOrder(orderId);
          if(fresh?.status!=='formed'||fresh.supplier!==order.supplier||fresh.note!==order.note||JSON.stringify(fresh.lines)!==JSON.stringify(order.lines))
            throw Error('Заказ изменился. Откройте редактор заново.');
        }
        await updateInventoryPurchaseOrder(orderId,payload);
      }
      layer.v2Close?.();onSaved();
    }catch(error){errorHost.textContent=String(error?.message||'Не удалось сохранить заказ.');}
    finally{saving=false;if(layer.isConnected)sync();}
  });
  sync();return layer;
}

function openInventoryOrderZ(root, orderId, onLinkedChange=null) {
  let order = getInventoryOrder(orderId);
  if (!order) return;
  const desktop=inventoryDesktop(root);
  const documentTitle=value=>String(value.supplier||'').trim()||'Контрагент не указан';
  const footerClass='inventory-order-footer-actions '+(desktop
    ?'v2-desktop-danger-footer stock-selection-danger-footer':'people-overview-footer');
  const markup = workspaceHeaderContext({
    title:documentTitle(order),
  })+'<div data-inventory-order-z-summary></div><div data-inventory-order-z-lines'+(desktop?' data-inventory-desktop-table':'')+'></div>'+
    (desktop?'<p class="form-error" data-order-z-edit-error role="alert" hidden></p>':'')+
    actionBlock('',{className:footerClass});
  const layer = mountV2ZLayer(root, v2ZLayer(markup), { stack: true });
  if (!layer) return;
  if(desktop)layer.setAttribute('data-order-document-desktop','');
  const summary = layer.querySelector('[data-inventory-order-z-summary]');
  const itemsList = layer.querySelector('[data-inventory-order-z-lines]');
  const current = () => getInventoryOrder(orderId);
  let draft=null,draftNote='',baseline=null,busy=false,transferBlocked=false,pending=null,totalsObserver=null;
  const selectedLines=new Set(),receiptReplacements=new Map(),receivingEdits=new Map();
  const isDraftOrder=value=>value?.status==='formed'&&Boolean(value.lines?.length);
  const usesLinkedTransfer=value=>!value?.parentOrderId&&Boolean(value?.reconciliationSupported||value?.displayNumber);
  const canTransfer=value=>isDraftOrder(value)&&Boolean(String(value.supplier||'').trim())&&
    (usesLinkedTransfer(value)||value.lines.length>1)&&!transferBlocked;
  const errorHost=layer.querySelector('[data-order-z-edit-error]');
  const footer=layer.querySelector('.inventory-order-footer-actions');
  const lineSignature=value=>JSON.stringify([value?.status,value?.supplier,value?.note,value?.lines]);
  const startEdit=()=>{
    if(draft||!['formed','paid'].includes(current()?.status)||!String(current()?.supplier||'').trim())return;
    baseline=lineSignature(current());
    draftNote=String(current().note||'');
    const saved=current();
    draft=saved.lines.map(line=>saved.status==='formed'?orderLineWithSupplierPrice(line,saved.supplier):line)
      .map(line=>({...line,packages:String(line.packages),packPrice:Number(line.packPrice)>0?String(line.packPrice):''}));
  };
  const saveAndRefresh = () => { draft=null;baseline=null;selectedLines.clear();receiptReplacements.clear();receivingEdits.clear();order = current(); refreshOrderList(root); render(); };
  const showError=message=>{if(errorHost){errorHost.hidden=!message;errorHost.textContent=message||'';}};
  const dirtyLines=()=>!!draft&&JSON.stringify(draft.map(line=>[line.itemId,String(line.packages),Number(line.packPrice||0),line.offerId||'',line.sku||'',line.barcode||'']))!==JSON.stringify((current()?.lines||[]).map(line=>[line.itemId,String(line.packages),Number(line.packPrice||0),line.offerId||'',line.sku||'',line.barcode||'']));
  const dirty=()=>!!draft&&(dirtyLines()||draftNote.trim()!==String(current()?.note||'').trim());
  const lineTotal=line=>Math.round(Number(line.packages)*Number(line.packPrice||0)*100)/100;
  const syncDesktopTotals=()=>{
    const lines=draft||order.lines, values={
      name:amount(lines.length)+' поз.',
      quantity:amount(lines.reduce((sum,line)=>sum+(Number(line.packages)||0),0))+' шт.',
      total:lines.some(line=>Number(line.packPrice)>0)?rubles(lines.reduce((sum,line)=>sum+lineTotal(line),0)):'—',
    };
    for(const node of summary.querySelectorAll('[data-order-column-total]'))node.textContent=values[node.dataset.orderColumnTotal];
  };
  const saveInline=async({correctPayment=false}={})=>{
    if(pending){if(!await pending)return false;return saveInline({correctPayment});}
    if(receivingEdits.size)return true;
    if(!dirty()){showError('');return true;}
    const saved=current(), signature=baseline;
    if(lineSignature(saved)!==signature){showError('Заказ изменился. Откройте его заново.');return false;}
    if(!draft.length||draft.length>500){showError('В заказе должно быть от 1 до 500 позиций.');return false;}
    const lines=[];
    for(const line of draft){
      const packages=Number(line.packages),price=orderPriceInput(line.packPrice);
      if(!Number.isSafeInteger(packages)||packages<1||packages>100000||price!==null&&!Number.isFinite(price)){
        showError('Проверьте количество и цену: '+line.name);return false;
      }
      lines.push({itemId:line.itemId,packages,packPrice:price??0,...(line.offerId?{offerId:line.offerId}:{}),...(line.sku!=null?{sku:line.sku}:{}),...(line.barcode!=null?{barcode:line.barcode}:{})});
    }
    const note=draftNote.trim(),hasLineChanges=dirtyLines(),paid=saved.status==='paid';
    const total=lines.reduce((sum,line)=>sum+Math.round(lineTotal(line)*100),0)/100;
    if(paid&&hasLineChanges&&!lines.every(line=>line.packPrice>0)){showError('Укажите цену каждой позиции.');return false;}
    if(paid&&hasLineChanges&&!correctPayment&&Math.round(total*100)!==Math.round(Number(saved.total)*100)){
      showError('Сумма изменилась. Перед получением подтвердите исправление оплаты.');return false;
    }
    showError('');
    pending=(async()=>{
      try{
        await loadInventory();
        if(lineSignature(current())!==signature)throw Error('Заказ изменился. Откройте его заново.');
        if(!hasLineChanges)await updateInventoryPurchaseOrderNote(orderId,{note,expectedUpdatedAt:saved.updatedAt});
        else if(paid){
          const {loadInventoryOrderCompanies}=await import('./counterparties.js');
          const company=(await loadInventoryOrderCompanies()).find(row=>row.name===saved.supplier);
          await correctInventoryPurchaseOrder(orderId,{supplier:saved.supplier,note,lines,counterpartyId:company?.id||'',
            expectedUpdatedAt:saved.updatedAt,actualPaidTotal:total,correctionId:globalThis.crypto.randomUUID(),
            reason:draft.map(line=>receiptReplacements.get(String(line.itemId))).filter(Boolean).map(row=>'Вместо '+row.from+' получен '+row.to).join('; ')},saved.financeOperationId);
        }else await updateInventoryPurchaseOrder(orderId,{supplier:saved.supplier,note,lines,expectedUpdatedAt:saved.updatedAt});
        order=current();baseline=lineSignature(order);refreshOrderList(root);
        return true;
      }catch(error){showError(String(error.message||error));return false;}
    })();
    try{return await pending;}finally{pending=null;}
  };
  const desktopLineOffers=line=>{
    const item=getInventoryItem(line.itemId);
    const occupied=new Set((draft||[]).filter(row=>row!==line&&row.itemId===line.itemId).map(row=>row.offerId));
    return (item?.supplierOffers||[]).filter(offer=>offer.isActive!==false)
      .map(offer=>orderSupplierQuote(item,current()?.supplier,offer.offerId,line))
      .filter((quote,index,all)=>quote?.offerId&&!occupied.has(quote.offerId)&&all.findIndex(option=>option?.offerId===quote.offerId)===index);
  };
  const editableReceiving=()=>current()?.status==='paid'&&current()?.reconciliationSupported&&!current()?.parentOrderId;
  const receiptEdit=(index,replacementItemId='')=>{
    const line=current()?.lines[index];
    if(!editableReceiving()||!line?.lineId)return;
    const existing=receivingEdits.get(line.lineId);
    if(!replacementItemId&&existing){
      receivingEdits.delete(line.lineId);
      if(draft?.[index])draft[index].packages=String(line.packages);
    }
    else receivingEdits.set(line.lineId,{lineId:line.lineId,packages:Number(line.packages),
      ...(replacementItemId?{replacementItemId}:{}),
    });
    render();
  };
  const receiptHint=line=>{
    const saved=current(), id=line.lineId;
    const edit=receivingEdits.get(id)||saved?.receiptDetails?.differences?.find(row=>row.lineId===id);
    if(edit?.replacementItemId)return 'Вместо '+line.name+' — '+(getInventoryItem(edit.replacementItemId)?.name||edit.replacementName||'замена');
    if(edit)return 'Недовоз · '+amount(edit.packages)+' шт.';
    return (saved?.deferredDetails||[]).filter(row=>row.itemId===line.itemId)
      .map(row=>(row.kind==='unavailable'?'Нет':'Недовоз')+' · '+amount(row.packages)+' шт.').join(' / ');
  };

  const pickPosition=(replaceIndex=null)=>{
    if(busy||!draft||replaceIndex==null&&draft.length>=500)return;
    openOrderStockTable({desktop,lines:draft,replaceIndex,onChoose:item=>{
      if(!draft||busy)return;
      if(replaceIndex!=null&&editableReceiving()){receiptEdit(replaceIndex,String(item.itemId));return;}
      const previous=replaceIndex==null?null:draft[replaceIndex];
      if(replaceIndex!=null&&!previous)return;
      const quote=orderSupplierQuote(item,current()?.supplier),price=quote?.expectedPrice??quote?.price;
      const paid=current()?.status==='paid';
      const next={itemId:item.itemId,name:item.shortName||item.name,packages:previous?.packages||'1',
        packPrice:previous&&paid?previous.packPrice:price==null?'':String(price),offerId:quote?.offerId||'',sku:quote?.sku,barcode:quote?.barcode};
      if(previous){
        if(paid)receiptReplacements.set(String(next.itemId),{from:receiptReplacements.get(String(previous.itemId))?.from||previous.name,to:next.name});
        draft[replaceIndex]=next;
      }else draft.push(next);
      selectedLines.clear();render();void saveInline();
    }});
  };

  // Legacy orders can be repaired through the existing formed-order API only
  // when its recreation of line snapshots is demonstrably lossless.
  const openSupplierQ=async(afterLinked=null,anchor=null)=>{
    const saved=current();if(!saved||saved.status!=='formed')return;
    let companies;
    try{const module=await import('./counterparties.js');companies=await module.loadInventoryOrderCompanies();}
    catch(error){return openNotice({title:'Контрагент',message:String(error.message||error)});}
    if(!layer.isConnected)return;
    const selectedCompany=companies.find(company=>String(company.name||'').trim()===String(saved.supplier||'').trim());
    if(anchor&&!anchor.isConnected)return;
    const popup=anchor?mountModal(anchor,modal('<div class="people-action-menu">'+
      companies.map((company,index)=>button(escapeHtml(company.name),{variant:'secondary',data:'data-order-supplier-option="'+index+'" aria-pressed="'+String(company===selectedCompany)+'"'})).join('')+
      (!companies.length?'<p>Нет поставщиков</p>':'')+'<p class="form-error" data-order-link-error role="status"></p></div>',
      {variant:'x',xRole:'action',title:'Поставщик',surface:'app',className:'people-action-popup'}))
      :mountModal(layer,modal('<div class="form-grid">'+
      select({label:'Контрагент',name:'orderLinkCompany',value:selectedCompany?String(selectedCompany.id):companies.length===1?String(companies[0].id):'',options:[{value:'',label:'Выберите контрагента'},...companies.map(company=>({value:String(company.id),label:company.name}))]})+
      '<p class="form-error" data-order-link-error role="alert"></p>'+
      actionBlock(button('Сохранить',{data:'data-order-link-save'}))+'</div>',{variant:'q',title:'Контрагент'}));
    const submit=popup?.querySelector('[data-order-link-save]');
    if(desktop)moveDesktopQTool(submit);
    const options=[...popup?.querySelectorAll('[data-order-supplier-option]')||[]];
    let savingSupplier=false;
    const saveSupplier=async company=>{
      if(savingSupplier)return;
      savingSupplier=true;
      const errorHost=popup.querySelector('[data-order-link-error]');
      if(!company){errorHost.textContent='Выберите контрагента.';savingSupplier=false;return;}
      errorHost.textContent='';
      if(submit)submit.disabled=true;
      options.forEach(control=>control.disabled=true);
      try{
        await loadInventory();
        const fresh=current();
        if(!fresh||fresh.status!=='formed')throw Error('Заказ изменился. Откройте его заново.');
        if(String(fresh.supplier||'').trim()!==String(company.name||'').trim()){
          const {verifyLegacyOrderAssociation}=await import('./service.js');
          await verifyLegacyOrderAssociation(fresh,company);
        }
        const associated=current();
        const priced=associated.lines.map(line=>orderLineWithSupplierPrice(line,company.name));
        const lines=priced.map(orderLineWrite);
        if(priced.some((line,index)=>line!==associated.lines[index]))
          await updateInventoryPurchaseOrder(orderId,{supplier:company.name,note:associated.note||'',lines,expectedUpdatedAt:associated.updatedAt});
        const noPrice=lines.filter(line=>!(line.packPrice>0)).length;
        popup.v2Close?.();
        saveAndRefresh();
        if(noPrice){
          const message='Для '+amount(noPrice)+' поз. нет однозначной цены у этого поставщика. Выберите артикул или укажите цену.';
          if(desktop)showError(message);else openNotice({title:'Цены',message});
        }
      }catch(error){
        errorHost.textContent=String(error.message||error);savingSupplier=false;
        if(submit)submit.disabled=false;
        options.forEach(control=>control.disabled=false);return;
      }
      // Resume only after the existing Core ACK and refreshed order confirm the link.
      if(desktop&&layer.isConnected&&String(current()?.supplier||'').trim()===String(company.name||'').trim()&&typeof afterLinked==='function'){
        try{await afterLinked();}catch(error){openNotice({title:'Заказ',message:String(error.message||error)});}
      }
    };
    submit?.addEventListener('click',()=>saveSupplier(companies.find(row=>String(row.id)===popup.querySelector('[name="orderLinkCompany"]')?.value)));
    options.forEach(control=>control.addEventListener('click',()=>saveSupplier(companies[Number(control.dataset.orderSupplierOption)])));
  };
  let paymentOpening=false, paymentPopup=null, paymentSaving=false;
  const openPay = async () => {
    if(paymentOpening||paymentPopup?.isConnected||paymentSaving)return;
    let wallets = [];
    paymentOpening=true;
    try {
      if(!desktop&&current()?.status==='formed'){
        const before=current();
        const suggested=before.lines.map(line=>orderLineWithSupplierPrice(line,before.supplier));
        if(suggested.some((line,index)=>line!==before.lines[index])){
          await loadInventory();
          const fresh=current();
          if(lineSignature(fresh)!==lineSignature(before))throw Error('Заказ изменился. Откройте оплату заново.');
          const priced=fresh.lines.map(line=>orderLineWithSupplierPrice(line,fresh.supplier));
          if(priced.some((line,index)=>line!==fresh.lines[index])){
            await updateInventoryPurchaseOrder(orderId,{supplier:fresh.supplier,note:fresh.note||'',lines:priced.map(orderLineWrite),
              expectedUpdatedAt:fresh.updatedAt});
            saveAndRefresh();
          }
        }
      }
      wallets=await loadWalletCatalog();
    }
    catch (error) { openNotice({ message: String(error?.message || 'Кошельки недоступны') }); return; }
    finally { paymentOpening=false; }
    if (!wallets.length) return openNotice({ message: 'В кассе нет кошельков для оплаты.' });
    const order=current();
    if(!layer.isConnected||order?.status!=='formed')return;
    const total=Number(order.total);
    const cents=value=>Math.round(Number(value)*100);
    if(!Number.isFinite(total)||cents(total)<=0)return openNotice({message:'Для оплаты укажите цены в заказе.'});
    const invoiceSupported=typeof order.supplierInvoiceNumber==='string';
    const today=localDateKey(new Date());
    const splitSupported=order.paymentAllocationsSupported===true;
    const popup = mountModal(document.body, modal(`<div class="compact-form record-payment-entry-x" data-inventory-order-payment>
      ${invoiceSupported?field({label:'Счёт №',name:'inventoryOrderSupplierInvoiceNumber',maxlength:'128',autocomplete:'off'}):''}
      ${datePicker({label:'Дата оплаты',name:'inventoryOrderPaidDate',value:today,max:today,
        allowClear:false,showYear:true,anchored:true,modalSurface:'app'})}
      ${paymentMethods({wallets,total,showAction:false})}
      <p class="form-error" role="status" data-inventory-order-pay-error hidden></p>
      ${actionBlock(button('Оплатить',{data:'data-inventory-order-pay-save',disabled:true}))}
    </div>`,{variant:'x',surface:'app',title:'Оплата заказа',className:'modal--form-sheet'}));
    if(!popup)return;
    paymentPopup=popup;
    initDatePickers(popup);
    const submit=popup.querySelector('[data-inventory-order-pay-save]');
    const errorHost=popup.querySelector('[data-inventory-order-pay-error]');
    const methods=popup.querySelector('[data-payment-methods]');
    const invoice=popup.querySelector('[name="inventoryOrderSupplierInvoiceNumber"]');
    let selection=null;
    const errorMessage=msg=>{errorHost.textContent=msg;errorHost.hidden=!msg;};
    const byWallet=rows=>{
      const result=new Map();
      for(const row of rows||[]){
        const first=result.get(row.walletId);
        result.set(row.walletId,{walletId:row.walletId,walletName:row.walletName,amount:((first?cents(first.amount):0)+cents(row.amount))/100});
      }
      return [...result.values()];
    };
    const exact=()=>selection?.valid&&selection.allocations.every(row=>cents(row.amount)>0)
      &&selection.allocations.reduce((sum,row)=>sum+cents(row.amount),0)===cents(total);
    const allocation=initPaymentMethods(methods,{showTips:false,onChange(value){
      selection=value;
      if(paymentSaving)return;
      const split=byWallet(value.allocations).length>1;
      submit.disabled=!exact()||(split&&!splitSupported);
      errorMessage(value.tips>0.009?'Сумма превышает итог заказа.':split&&!splitSupported?'Разделение оплаты пока недоступно.':'');
    }});
    submit.addEventListener('click',async()=>{
      if(paymentSaving||!popup.isConnected||!exact())return;
      const chosen=byWallet(selection.allocations);
      if(!chosen.length||(chosen.length>1&&!splitSupported))return;
      const latest=current();
      if(latest?.status!=='formed'||latest.updatedAt!==order.updatedAt||cents(latest.total)!==cents(total)){
        errorMessage('Заказ изменился. Откройте оплату заново.');return;
      }
      const chosenDate=popup.querySelector('[name="inventoryOrderPaidDate"]')?.value||'';
      const now=new Date();
      const occurredAt=chosenDate===localDateKey(now)?now:new Date(chosenDate+'T12:00:00');
      if(!/^\d{4}-\d{2}-\d{2}$/.test(chosenDate)||!Number.isFinite(occurredAt.getTime())||
        localDateKey(occurredAt)!==chosenDate||chosenDate>localDateKey(now)){
        errorMessage('Укажи фактическую дату оплаты, не позже сегодня.');return;
      }
      paymentSaving=true;
      submit.disabled=true;
      methods.inert=true;
      if(invoice)invoice.disabled=true;
      const supplierInvoiceNumber=String(invoice?.value||'').trim();
      try{
        await payInventoryPurchaseOrder(orderId,{
          walletId:chosen[0].walletId,walletName:chosen[0].walletName,paidAt:occurredAt.toISOString(),
          ...(splitSupported?{paymentAllocations:chosen,expectedUpdatedAt:order.updatedAt}:{}),
          ...(invoiceSupported&&supplierInvoiceNumber?{supplierInvoiceNumber}:{}),
        });
        popup.v2Close?.();
        saveAndRefresh();
      }catch(error){
        paymentSaving=false;
        if(popup.isConnected){
          methods.inert=false;
          if(invoice)invoice.disabled=false;
          allocation?.sync();
          errorMessage(String(error?.message||'Не удалось оплатить.'));
        }
      }finally{paymentSaving=false;}
    });
  };



  let receiptPopup=null,receiptSaving=false;
  const openReceive=()=>{
    const saved=current();
    if(saved?.status!=='paid'||!saved.financeOperationId||!saved.lines.length||busy||receiptSaving||receiptPopup?.isConnected)return;
    const discrepancies=[...receivingEdits.values()];
    const today=localDateKey(new Date());
    let selectedDate=today;
    const popup=mountModal(document.body,modal('<div class="compact-form" data-order-receive-date>'+
      '<div class="modal-title"><h2>Дата получения</h2></div>'+
      '<p class="form-error" role="alert" data-inventory-order-receive-error hidden></p>'+
      '<div data-order-receive-calendar></div>'+
      actionBlock(button('Получен',{data:'data-inventory-order-receive-save'}))+'</div>',
      {variant:'x',surface:'app',title:'Дата получения',className:'modal--form-sheet'}));
    if(!popup)return;
    receiptPopup=popup;
    const calendarHost=popup.querySelector('[data-order-receive-calendar]');
    const error=popup.querySelector('[data-inventory-order-receive-error]');
    const submit=popup.querySelector('[data-inventory-order-receive-save]');
    const showError=message=>{error.textContent=message;error.hidden=!message;};
    initCalendar(calendarHost,{compact:true,selectedValue:today,isDateDisabled:value=>value>today,
      onDateSelect(value){
        if(receiptSaving)return;
        selectedDate=value;
        for(const day of calendarHost.querySelectorAll('[data-calendar-date]')){
          const selected=day.dataset.calendarDate===value;
          day.classList.toggle('is-selected',selected);
          day.setAttribute('aria-pressed',String(selected));
        }
      },
    });
    submit.addEventListener('click',async()=>{
      if(receiptSaving||busy||!popup.isConnected)return;
      const latest=current();
      if(latest?.status!=='paid'||latest.financeOperationId!==saved.financeOperationId||latest.updatedAt!==saved.updatedAt){
        showError('Заказ изменился. Откройте приёмку заново.');return;
      }
      const receivedAt=new Date(selectedDate+'T12:00:00');
      if(!Number.isFinite(receivedAt.getTime())||localDateKey(receivedAt)!==selectedDate||selectedDate>today){
        showError('Проверьте фактическую дату получения.');return;
      }
      // General stock is the existing unassigned (primary) location. The
      // receipt API still receives explicit line allocations, not a bulk guess.
      const storageLocationId=availableWarehouses().find(place=>place.isPrimary)?.locationId||'primary';
      const allocations=latest.lines.map(line=>({itemId:line.itemId,lineId:line.lineId,storageLocationId,packages:line.packages}));
      receiptSaving=true;
      submit.disabled=true;calendarHost.inert=true;showError('');
      try{
        if(discrepancies.length)await receiveReconciledInventoryOrder(orderId,{receivedAt:receivedAt.toISOString(),
          storageLocationId,discrepancies,expectedUpdatedAt:latest.updatedAt});
        else await receiveInventoryPurchaseOrder(orderId,receivedAt.toISOString(),allocations);
        popup.v2Close?.();
        saveAndRefresh();
      }catch(cause){
        if(!popup.isConnected)return;
        const message=String(cause?.message||'Не удалось принять заказ.');
        showError(message==='Professional не подтвердил недовоз. Приёмка не сохранена.'
          ? 'Приёмка не сохранена. Заказ остаётся оплаченным.' : message);
        submit.disabled=false;calendarHost.inert=false;
      }finally{receiptSaving=false;}
    });
  };

  // The purchase order invokes the canonical Movements actions.
  const returnSupplierAction = () => openReturnToSupplierQ({
    current, orderId, layer, onSaved: saveAndRefresh,
  });
  const supplierRefundAction = () => openSupplierRefundQ({
    current, orderId, layer, onSaved: saveAndRefresh, rubles,
  });

  const canCancelPayment=value=>value?.status==='paid'&&value.paymentCancellationSupported===true&&
    !!value.financeOperationId&&!value.receivedAt&&!value.receiptMovementId;
  const canCancelReceipt=value=>value?.status==='received'&&value.receivedOrderCancellationSupported===true&&
    !!value.financeOperationId&&(!!value.receiptMovementId||value.receiptDetails?.actual?.length===0)&&
    getInventorySupplierClaims(orderId).every(claim=>value.receiptDetails&&claim.sourceKind==='receipt-shortage'&&Number(claim.settledAmount)===0);
  const openCancelPayment = (undoReceipt=false) => {
    const saved=current(),allowed=undoReceipt?canCancelReceipt:canCancelPayment;
    if(busy||!allowed(saved))return;
    const title=undoReceipt?'Отменить получение и оплату?':'Отменить оплату?';
    const explanation=undoReceipt?'Приход и оплата будут отменены. Заказ и позиции останутся. Реальный расход не изменится.'
      :'Заказ и позиции останутся. Заказ можно будет оплатить заново.';
    const popup=mountModal(document.body,modal(`<div class="compact-form">
      <div class="modal-title"><h2>${title}</h2><p>${explanation}</p></div>
      <p class="form-error" role="status" data-cancel-payment-error hidden></p>
      ${actionBlock(button('Подтвердить',{variant:'danger',data:'data-cancel-payment-confirm'})+
        button('Отмена',{variant:'secondary',data:'data-cancel-payment-back'}))}
    </div>`,{variant:'x',surface:'app',title}));
    if(!popup)return;
    const back=popup.querySelector('[data-cancel-payment-back]');
    const confirm=popup.querySelector('[data-cancel-payment-confirm]');
    back?.addEventListener('click',()=>popup.v2Close?.());
    confirm?.addEventListener('click',async()=>{
      const latest=current();
      if(busy||!allowed(latest)||latest.financeOperationId!==saved.financeOperationId||
        (undoReceipt&&latest.receiptMovementId!==saved.receiptMovementId))return;
      busy=true;confirm.disabled=true;back.disabled=true;
      try{
        if(undoReceipt)await cancelReceivedInventoryPurchaseOrder(orderId,saved.financeOperationId,saved.receiptMovementId);
        else await cancelInventoryPurchaseOrderPayment(orderId,saved.financeOperationId);
        popup.v2Close?.();
        busy=false;
        saveAndRefresh();
      }catch(error){
        busy=false;
        if(!popup.isConnected)return;
        const host=popup.querySelector('[data-cancel-payment-error]');
        host.hidden=false;host.textContent=String(error?.message||'Не удалось отменить операцию.');
        confirm.disabled=false;back.disabled=false;
      }
    });
  };

  const openDeleteQ = () => {
    if(busy||draft||current()?.status!=='formed')return;
    const popup = mountModal(layer, modal(`<div class="form-grid">
      <p>Удалить сформированный заказ? Позиции исчезнут из заказов, складские остатки не изменятся.</p>
      <p class="form-error" role="status" data-inventory-order-delete-error></p>
      ${actionBlock(button('Удалить', { variant: 'danger', data: 'data-inventory-order-delete-confirm' }))}
    </div>`, { variant: 'q', title: 'Удаление заказа' }));
    const submit = popup?.querySelector('[data-inventory-order-delete-confirm]');
    submit?.addEventListener('click', async () => {
      submit.disabled = true;
      try {
        await deleteInventoryPurchaseOrder(orderId);
        popup.v2Close?.();
        layer.v2Close?.();
        refreshOrderList(root);
      } catch (error) {
        popup.querySelector('[data-inventory-order-delete-error]').textContent = String(error?.message || 'Не удалось удалить.');
        submit.disabled = false;
      }
    });
  };

  const undoLabel=(saved)=>saved.undoTransferMode==='remove'?'Убрать из допзаказа':'Отменить перенос';
  const undoControl=(saved,line,index)=>compactButton({kind:'remove',
    data:'data-order-undo-line="'+index+'" title="'+undoLabel(saved)+'"',aria:undoLabel(saved)+': '+line.name,disabled:busy});
  const undoTransfer=(index)=>{
    const saved=current(),line=saved?.lines?.[index];
    if(busy||!saved?.parentOrderId||!saved.undoTransferLineIds?.includes(line?.lineId))return;
    const removing=saved.undoTransferMode==='remove';
    const verb=removing?'Убрать позицию':'Отменить перенос';
    const tip=removing?'Позиция исчезнет из допзаказа. Если отменить оплату исходного заказа, позиция вернётся в него.':'Позиция вернётся в исходный заказ.';
    const popup=mountModal(document.body,modal(
      '<p>'+tip+' Если допзаказ опустеет, он исчезнет.</p>'+
      '<p class="form-error" data-order-undo-error role="alert" hidden></p>'+
      actionBlock(button(verb,{variant:'delete-outline',data:'data-order-undo-confirm'})+
        button('Не отменять',{variant:'secondary',data:'data-order-undo-dismiss'})),
      {title:verb+'?',variant:'x',surface:'app'}));
    const submit=popup?.querySelector('[data-order-undo-confirm]');
    popup?.querySelector('[data-order-undo-dismiss]')?.addEventListener('click',()=>popup.v2Close?.());
    submit?.addEventListener('click',async()=>{
      if(busy)return;
      busy=true;submit.disabled=true;
      try{
        await undoDeferredInventoryOrderPosition(orderId,saved.parentOrderId,line.lineId,saved.updatedAt);
        busy=false;popup.v2Close?.();
        if(current()){saveAndRefresh();onLinkedChange?.();}
        else{
          layer.v2Close?.();
          if(onLinkedChange)onLinkedChange();
          else{refreshOrderList(root);if(getInventoryOrder(saved.parentOrderId))openInventoryOrderZ(root,saved.parentOrderId);}
        }
      }catch(error){
        busy=false;submit.disabled=false;
        const message=popup.querySelector('[data-order-undo-error]');
        message.textContent=String(error.message||error);message.hidden=false;
      }
    });
  };

  const render = () => {
    order = current();
    if (!order) return;
    // An order document includes ALL saved lines in canonical purchase order.
    // Filtering them would make a supplier screenshot incomplete.

    if(desktop)startEdit();
    const footerAction=order.status==='formed'?'delete':canCancelPayment(order)?'cancel-payment':
      canCancelReceipt(order)?'cancel-receipt':'';
    if(footer){
      // Render one actual button, not two controls whose visibility depends on CSS.
      footer.style.display=footerAction?'':'none';
      footer.innerHTML=footerAction?button(footerAction==='delete'?'Удалить':'Отменить',{
        variant:'danger',disabled:busy,
        data:'data-order-z-'+footerAction+(desktop?'':' data-ui-keyboard-action="auxiliary"'),
        aria:footerAction==='cancel-payment'?'Отменить оплату заказа':footerAction==='cancel-receipt'?'Отменить получение и оплату':'',
      }):'';
    }
    const invoiceNumber=String(order.supplierInvoiceNumber||'').trim();
    const paidDate=dateLabel(order.paidAt);
    const paymentMeta=invoiceNumber||paidDate?'<p data-order-document-meta data-order-document-payment>'+
      (invoiceNumber?'<span data-order-document-invoice>Счёт № '+escapeHtml(invoiceNumber)+'</span>':'<span></span>')+
      (paidDate?'<time data-order-document-paid-date aria-label="Дата оплаты">'+escapeHtml(paidDate)+'</time>':'')+'</p>':'';
    const claims=getInventorySupplierClaims(orderId);
    const outstanding=claims.reduce((sum,claim)=>sum+Number(claim.outstanding||0),0);
    const claimSummary=claims.length ? '<p>Поставщик должен: <strong>' +
      escapeHtml(rubles(outstanding)) + '</strong> · Претензий: ' +
      escapeHtml(String(claims.length)) + '</p>' : '';
    const displayLines=!desktop&&order.status==='formed'?order.lines.map(line=>orderLineWithSupplierPrice(line,order.supplier)):order.lines;
    const units = displayLines.reduce((total, line) => total + Number(line.packages || 0), 0);
    const missing = displayLines.filter(line => !(Number(line.packPrice) > 0)).length;
    const displayTotal=displayLines.some((line,index)=>line!==order.lines[index])
      ?displayLines.reduce((sum,line)=>sum+lineTotal(line),0):order.total;
    const price=displayTotal==null||!Number.isFinite(Number(displayTotal))?'—'
      :missing&&missing===displayLines.length?'—':(missing?'≥ ':'')+rubles(displayTotal);
    const totals=amount(order.lines.length)+' поз. / '+amount(units)+' шт. / '+price;
    const totalsLabel='Позиций: '+amount(order.lines.length)+'. Штук: '+amount(units)+'. Сумма: '+price+(missing?'. Без цены: '+amount(missing)+' поз.':'');
    const note=String(order.note||'').trim();
    const orderLinks=[
      order.parentOrderId?{id:order.parentOrderId,kind:'order',title:'Исходный № '+orderNumber(order.parentOrderId)}:null,
      order.followUpOrderId?{id:order.followUpOrderId,kind:'order',title:'Допзаказ № '+orderNumber(order.followUpOrderId)}:null,
      ...(order.returnDocuments||[]).map(doc=>({id:doc.movementId,kind:'return',title:'Возврат № '+doc.displayNumber})),
    ].filter(Boolean);
    const related=orderLinks.length?'<div class="ui-header-actions" data-order-related>'+orderLinks.map((ref,index)=>
      button(escapeHtml(ref.title),{variant:'secondary',className:'ui-button--content-width',data:'data-order-related-link="'+index+'"'})).join('')+'</div>':'';

    const metadata=(column,label,content)=>'<div data-order-desktop-meta-cell="'+column+'"><span>'+label+'</span>'+content+'</div>';
    const value=(key,content)=>'<span '+key+'>'+escapeHtml(content||'—')+'</span>';
    summary.innerHTML=desktop?
      (draft?'<div data-order-desktop-note>'+field({label:'Примечание',name:'orderDesktopNote',value:draftNote,maxlength:'4096'})+'</div>'
        :note?'<div data-order-desktop-note><span>Примечание</span>'+value('data-order-document-note',note)+'</div>':'')+
      '<div data-order-desktop-meta>'+
      metadata('order','Заказ',value('data-order-document-number',orderNumber(orderId)))+
      metadata('created','Оформлен',value('data-order-document-date',dateLabel(order.createdAt)))+
      (order.status!=='formed'&&(paidDate||invoiceNumber)?metadata('paid','Оплачен',
        '<div data-order-desktop-paid>'+ (paidDate?value('data-order-document-paid-date',paidDate):'')+
        (invoiceNumber?value('data-order-document-invoice','Счёт № '+invoiceNumber):'')+'</div>'):'')+
      (order.status==='received'&&order.receivedAt?metadata('received','Получен',value('data-order-document-received-date',dateLabel(order.receivedAt))):'')+

      '</div>'+related+claimSummary+'<div class="ui-table-totals" data-order-column-totals>'+
      ['name','quantity','total'].map(key=>'<output data-order-column-total="'+key+'"></output>').join('')+'</div>':
      '<p data-order-document-meta><span data-order-document-number>№ '+escapeHtml(orderNumber(orderId))+'</span>'+
      '<span data-order-document-date>'+escapeHtml(dateLabel(order.createdAt))+'</span></p>'+
      paymentMeta+
      (note?'<p data-order-document-note>'+escapeHtml(note)+'</p>':'')+related+claimSummary+
      '<div class="ui-table-totals"'+(desktop?'':' data-table-totals-align="end"')+'><strong data-order-document-totals-label>Итоги</strong>'+
      '<output data-order-document-totals aria-label="'+escapeHtml(totalsLabel)+'">'+escapeHtml(totals)+'</output></div>';

    summary.querySelectorAll('[data-order-related-link]').forEach(control=>control.addEventListener('click',async()=>{
      const ref=orderLinks[Number(control.dataset.orderRelatedLink)];
      if(!ref||busy)return;
      if(ref.kind==='order')openInventoryOrderZ(layer,ref.id,()=>{if(layer.isConnected)saveAndRefresh();});
      else {
        const {openMovementDetails}=await import('./inventory.js');
        if(layer.isConnected)openMovementDetails(layer,ref.id);
      }
    }));
    layer.querySelector('[data-workspace-header-context]').dataset.workspaceTitle=documentTitle(order);
    if(desktop){
      const formed=order.status==='formed',linked=!!String(order.supplier||'').trim();
      const selecting=isDraftOrder(order), transferring=canTransfer(order)&&selectedLines.size>0;
      const plain=(kind,aria,data)=>compactButton({kind,aria,data:data+' title="'+aria+'"'});
      const icon=(glyph,aria,data)=>button(glyph,{variant:'secondary',aria,data:data+' title="'+aria+'"'});
      const secondary=(label,data)=>button(label,{variant:'secondary',className:'ui-button--content-width',data});
      let left='',right='';
      const add=()=>icon('+','Добавить','data-order-z-add');
      if(formed){
        left=plain('profile','Поставщик','data-order-link-open');
        right=(linked&&order.lines.length?secondary(transferring?'Перенести':'Оплатить',transferring?'data-order-z-transfer':'data-order-z-pay'):'')+
          icon(ORDER_SHARE_ICON,'Поделиться','data-order-z-export')+(linked?add():'');
      }else if(order.status==='paid'){
        right=secondary('Получен','data-order-z-receive')+(draft?add():'');
      }else if(order.status==='received'){
        right=icon(ORDER_RETURN_ICON,'Вернуть поставщику','data-order-z-return');
        if(outstanding>0.009)left=plain('payment','Возврат денег','data-order-z-refund');
      }
      const headerRows=mountOrderDocumentTools('',left,right);
      const find=selector=>headerRows.map(row=>row.querySelector(selector)).find(Boolean);
      const bind=(selector,action)=>{
        const node=find(selector);if(!node)return;
        node.disabled=busy;node.addEventListener('click',action);
      };
      bind('[data-order-link-open]',async event=>{const anchor=event.currentTarget;if(await saveInline()&&anchor.isConnected)openSupplierQ(null,anchor);});
      bind('[data-order-z-add]',()=>pickPosition());
      bind('[data-order-z-pay]',async()=>{if(await saveInline())return openPay();});
      bind('[data-order-z-transfer]',transferSelection);
      bind('[data-order-z-export]',async event=>{const anchor=event.currentTarget;if(await saveInline()&&anchor.isConnected)openInventoryOrderExportMenu(anchor,orderId,orderNumber(orderId));});
      bind('[data-order-z-receive]',async()=>{
        if(await saveInline())return openReceive();
        if(!errorHost?.textContent.startsWith('Сумма изменилась.'))return;
        const lines=draft||[],total=lines.reduce((sum,line)=>sum+lineTotal(line),0);
        if(!dirtyLines()||!lines.every(line=>Number(line.packPrice)>0)||Math.round(total*100)===Math.round(Number(current()?.total)*100))return;
        const popup=mountModal(document.body,modal('<p>Сумма оплаты изменится с '+escapeHtml(rubles(current().total))+' на '+
          escapeHtml(rubles(total))+'.</p>'+actionBlock(button('Подтвердить',{data:'data-order-confirm-correction'})+
          button('Отмена',{variant:'secondary',data:'data-order-back-correction'})),{title:'Исправить оплату?',variant:'x',surface:'app'}));
        popup?.querySelector('[data-order-back-correction]')?.addEventListener('click',()=>popup.v2Close?.());
        popup?.querySelector('[data-order-confirm-correction]')?.addEventListener('click',async event=>{
          const control=event.currentTarget;control.disabled=true;
          if(await saveInline({correctPayment:true})){popup.v2Close?.();openReceive();}
          else {popup.v2Close?.();}
        });
      });
      bind('[data-order-z-return]',returnSupplierAction);
      bind('[data-order-z-refund]',supplierRefundAction);
      const noteInput=summary.querySelector('[name="orderDesktopNote"]');
      noteInput?.addEventListener('input',()=>{draftNote=noteInput.value;});
      noteInput?.addEventListener('change',()=>{void saveInline();});
      const numeric=(line,index,key)=>'<div class="stock-inline-cell">'+field({label:'',name:'orderZ-'+key+'-'+index,type:'number',min:key==='packages'?'1':'0',max:key==='packages'?'100000':'100000000',step:key==='packages'?'1':'0.01',inputmode:key==='packages'?'numeric':'decimal',value:String(line[key]??''),aria:(key==='packages'?'Количество ':'Цена ')+line.name,disabled:busy})+'</div>';
      const total=line=>Number(line.packPrice)>0&&Number(line.packages)>0?rubles(lineTotal(line)):'';
      const deferHere=isDraftOrder(order)&&!order.parentOrderId;
      const removeColumn={key:'remove',label:'',narrow:true,render:({line,index})=>compactButton({
        kind:'remove',data:'data-order-z-remove="'+index+'"',
        aria:editableReceiving()?(receivingEdits.has(line.lineId)?'Снять отметку недовоза: ':'Не привезли: ')+line.name:'Убрать '+line.name,
        disabled:busy||!editableReceiving()&&draft.length<=1})};
      itemsList.innerHTML=inventoryTable((draft||order.lines).map((line,index)=>({line,index})),[
        ...(!formed&&draft&&!editableReceiving()?[removeColumn]:[]),
        ...(selecting?[{key:'select',label:'',narrow:true,render:({line,index})=>compactCheck({checked:selectedLines.has(index),
          data:'data-order-document-select="'+index+'"',aria:'Выбрать '+(line.name||'позицию'),disabled:!canTransfer(order)})}]:[]),
        {key:'name',label:'Наименование',render:({line,index})=>{
          const name=line.name||getInventoryItem(line.itemId)?.name||'Позиция';
          const hint=receiptHint(line);
          return (draft?inventoryRowButton(name,'data-order-z-replace',index):escapeHtml(name))+
            (hint?'<small data-order-line-result>'+escapeHtml(hint)+'</small>':'');
        }},
        {key:'sku',label:'Артикул',render:({line,index})=>{
          const article=orderLineArticle(line),label=article.sku||article.barcode||'—';
          const options=draft?desktopLineOffers(line):[];
          return options.length>1?select({name:'orderZOffer-'+index,aria:'Артикул: '+line.name,pickerTitle:'Артикул · '+line.name,
            value:line.offerId||'',data:'data-order-z-offer',options:[
              ...(!line.offerId?[{value:'',label}]:[]),
              ...options.map(offer=>({value:offer.offerId,label:offer.sku||offer.barcode||'—',
                meta:offer.expectedPrice!=null||offer.price!=null?rubles(offer.expectedPrice??offer.price):''})),
            ]}):escapeHtml(label);
        }},
        {key:'quantity',label:'Кол-во',render:({line,index})=>draft?numeric(line,index,'packages'):escapeHtml(String(line.packages))},
        {key:'price',label:'Цена',render:({line,index})=>draft?numeric(line,index,'packPrice'):escapeHtml(Number(line.packPrice)>0?rubles(line.packPrice):'')},
        {key:'total',label:'Сумма',render:({line,index})=>{
          const value='<span data-order-z-total="'+index+'">'+escapeHtml(total(line))+'</span>';
          const undo=order.undoTransferLineIds?.includes(line.lineId);
          if(!deferHere&&!undo)return value;
          const control=undo?undoControl(order,line,index):
            compactButton({kind:'order-defer',data:'data-order-z-defer="'+index+'"',aria:'Перенести '+line.name,disabled:busy||!canTransfer(order)});
          return '<div data-order-total-with-transfer>'+value+control+'</div>';
        }},
        ...(draft&&(editableReceiving()||formed&&!order.parentOrderId&&!usesLinkedTransfer(order))?[removeColumn]:[]),
      ],'Заказ').replace('data-inventory-table','data-inventory-table data-v2-body-scrollport');
      syncDesktopTotals();
      const band=summary.querySelector('[data-order-column-totals]');
      const align=()=>{
        if(!band.isConnected)return;
        const left=band.getBoundingClientRect().left;
        for(const node of band.children){
          const cell=itemsList.querySelector('thead [data-table-column="'+node.dataset.orderColumnTotal+'"]');
          if(!cell)continue;
          const rect=cell.getBoundingClientRect();
          const positions=node.dataset.orderColumnTotal==='name';
          node.style.left=(positions?0:rect.left-left)+'px';node.style.width=rect.width+'px';
          node.style.textAlign=positions?'left':getComputedStyle(cell).textAlign;
        }
      };
      totalsObserver?.disconnect();
      const container=itemsList.querySelector('table');
      if(container){
        totalsObserver=new ResizeObserver(()=>{if(!band.isConnected)totalsObserver.disconnect();else align();});
        totalsObserver.observe(container);
        for(const cell of itemsList.querySelectorAll('thead th'))totalsObserver.observe(cell);
      }
      align();
      itemsList.inert=busy;
      itemsList.oninput=event=>{
        if(!draft||busy)return;
        const match=/^orderZ-(packages|packPrice)-(\d+)$/.exec(event.target?.name||'');
        if(!match||!draft[Number(match[2])])return;
        if(editableReceiving()&&match[1]==='packages'){
          const original=current().lines[Number(match[2])];
          if(original&&event.target.value!==''&&Number.isInteger(Number(event.target.value))){
            const missing=original.packages-Number(event.target.value);
            if(missing>0)receivingEdits.set(original.lineId,{lineId:original.lineId,packages:missing});
            else if(missing===0)receivingEdits.delete(original.lineId);
          }
        }
        const line=draft[Number(match[2])];line[match[1]]=event.target.value;
        const node=itemsList.querySelector('[data-order-z-total="'+match[2]+'"]');if(node)node.textContent=total(line);
        syncDesktopTotals();
      };
      itemsList.onchange=event=>{if(/^orderZ-/.test(event.target?.name||''))void saveInline();};
      itemsList.onkeydown=event=>{
        if(event.key==='Enter'&&/^orderZ-/.test(event.target?.name||'')){event.preventDefault();event.target.blur();}
      };
      itemsList.onclick=event=>{
        const undo=event.target.closest?.('[data-order-undo-line]');
        if(undo){undoTransfer(Number(undo.dataset.orderUndoLine));return;}
        const defer=event.target.closest?.('[data-order-z-defer]');
        if(defer){if(!dirty()||!desktop)void transferLinked(new Set([Number(defer.dataset.orderZDefer)]));
          else void saveInline().then(ok=>{if(ok)return transferLinked(new Set([Number(defer.dataset.orderZDefer)]));});
          return;}
        const replacement=event.target.closest?.('[data-order-z-replace]');
        if(replacement&&draft){pickPosition(Number(replacement.dataset.orderZReplace));return;}
        const control=event.target.closest?.('[data-order-z-remove]');
        if(!control||!draft||busy)return;
        if(editableReceiving()){receiptEdit(Number(control.dataset.orderZRemove));return;}
        if(draft.length<=1)return;
        draft.splice(Number(control.dataset.orderZRemove),1);selectedLines.clear();render();void saveInline();
      };
    }else{
      itemsList.innerHTML=list({className:'ui-list--dense',items:displayLines.map(supplierOrderLine)});
      itemsList.querySelectorAll('.ui-list__item').forEach((row,index)=>{
        const line=order.lines[index],name=line.name||'Позиция',hint=receiptHint(line);
        if(isDraftOrder(order))row.insertAdjacentHTML('afterbegin',compactCheck({checked:selectedLines.has(index),
          data:'data-order-document-select="'+index+'"',aria:'Выбрать '+name,disabled:!canTransfer(order)}));
        if(hint){
          const label=row.querySelector('.ui-list__secondary')||row.querySelector('.ui-list__title');
          label?.insertAdjacentHTML('afterend','<small data-order-line-result>'+escapeHtml(hint)+'</small>');
        }
        if(isDraftOrder(order)&&!order.parentOrderId)row.insertAdjacentHTML('beforeend',compactButton({kind:'order-defer',
          data:'data-order-mobile-defer="'+index+'"',aria:'Перенести '+name,disabled:busy||!canTransfer(order)}));
        if(order.undoTransferLineIds?.includes(line.lineId))row.insertAdjacentHTML('beforeend',undoControl(order,line,index));
        if(editableReceiving()){
          row.dataset.orderReceiptRow=String(index);
          const label=row.querySelector('.ui-list__secondary')||row.querySelector('.ui-list__title');
          if(label)label.innerHTML=inventoryRowButton(name,'data-order-mobile-replace',index);
          row.insertAdjacentHTML('beforeend',compactButton({kind:'remove',data:'data-order-mobile-shortage="'+index+'"',
            aria:receivingEdits.has(line.lineId)?'Снять отметку недовоза':'Не привезли: '+name}));
        }
      });
      itemsList.onclick=event=>{
        const undo=event.target.closest?.('[data-order-undo-line]');
        if(undo){undoTransfer(Number(undo.dataset.orderUndoLine));return;}
        const defer=event.target.closest?.('[data-order-mobile-defer]');
        if(defer){void transferLinked(new Set([Number(defer.dataset.orderMobileDefer)]));return;}
        const shortage=event.target.closest?.('[data-order-mobile-shortage]');
        if(shortage){receiptEdit(Number(shortage.dataset.orderMobileShortage));return;}
        if(!editableReceiving())return;
        const replacement=event.target.closest?.('[data-order-mobile-replace]');
        const row=event.target.closest?.('[data-order-receipt-row]');
        if(!replacement&&(!row||event.target.closest?.('button,input,select,a,textarea')))return;
        const i=Number(replacement?.dataset.orderMobileReplace??row.dataset.orderReceiptRow);
        if(!current().lines[i])return;
        openOrderStockTable({desktop:false,lines:current().lines,replaceIndex:i,
          onChoose:item=>receiptEdit(i,String(item.itemId))});
      };
      renderMobileOrderTools();
    }
  };

  const mountOrderDocumentTools=(upper,left,right)=>setV2ZHeaderRows(layer,[
    upper?'<div class="ui-header-actions" data-order-document-share>'+upper+'</div>':'',
    left||right?'<div class="ui-header-actions" data-surface-actions-split data-surface-actions-below data-order-document-tools>'+
      '<div class="ui-header-actions" data-order-document-tools-left>'+left+'</div>'+
      '<div class="ui-header-actions" data-order-document-tools-right>'+right+'</div></div>':'',
  ],desktop?{desktopTitle:documentTitle(current())}:{});

  const renderMobileOrderTools=()=>{
    const fresh=current();if(!fresh)return;
    const exportAction={id:'export',label:'Поделиться',onSelect:anchor=>openInventoryOrderExportMenu(anchor,orderId,orderNumber(orderId))};
    const editAction={id:'edit',label:'Редактор',onSelect:()=>openInventoryOrderInvoice(layer,orderId,saveAndRefresh,null,true,(lineId,itemId)=>{
      if(!editableReceiving())return false;
      const index=current().lines.findIndex(line=>line.lineId===lineId);
      if(index<0||current().lines[index].itemId===itemId)return false;
      receiptEdit(index,itemId);
      return true;
    })};
    const transferAction={id:'transfer',label:'Перенести',onSelect:transferSelection};
    const actions=fresh.status==='formed'?[
      {id:'supplier',label:'Поставщик',onSelect:anchor=>openSupplierQ(null,anchor)},
      ...(String(fresh.supplier||'').trim()?[editAction,...(fresh.lines.length?[canTransfer(fresh)&&selectedLines.size
        ?transferAction:{id:'pay',label:'Оплатить',onSelect:openPay}]:[])]:[]),
      exportAction,
    ]:fresh.status==='paid'?[editAction,{id:'receive',label:'Получен',onSelect:openReceive}]
      :fresh.status==='received'?[
        {id:'supplier-return',label:'Вернуть поставщику',onSelect:returnSupplierAction},
        ...(getInventorySupplierClaims(orderId).some(claim=>Number(claim.outstanding)>0.009)
          ?[{id:'supplier-refund',label:'Возврат денег',onSelect:supplierRefundAction}]:[]),
      ]:[];
    const plainIcons={supplier:'profile',edit:'bulk','supplier-refund':'payment'};
    const controls={share:'',left:'',right:'',primary:''};
    for(const action of actions){
      const popover=['supplier','export'].includes(action.id)?' aria-haspopup="dialog"':'';
      const attrs={data:'data-order-action="'+action.id+'"'+popover,aria:action.label};
      if(action.id==='export')controls.share=button(ORDER_SHARE_ICON,{variant:'secondary',...attrs});
      else if(plainIcons[action.id])controls.left+=compactButton({kind:plainIcons[action.id],...attrs});
      else if(action.id==='supplier-return')controls.share=button(ORDER_RETURN_ICON,{variant:'secondary',...attrs});
      else controls.primary=button(action.label,{className:'ui-button--content-width',...attrs});
    }
    const headers=mountOrderDocumentTools(controls.share,controls.left,controls.right+controls.primary);
    for(const row of headers)for(const action of actions)
      row.querySelector('[data-order-action="'+action.id+'"]')?.addEventListener('click',event=>action.onSelect(event.currentTarget));
  };
  const transferLinked=async indexes=>{
    const saved=current();
    if(busy||!canTransfer(saved)||saved.parentOrderId||!indexes.size)return;
    if(!usesLinkedTransfer(saved))return openLegacyTransfer(indexes);
    busy=true;
    try{
      const entries=saved.lines.filter((_,index)=>indexes.has(index)).map(line=>({lineId:line.lineId,packages:line.packages}));
      await deferInventoryOrderPositions(orderId,entries,saved.updatedAt);
      busy=false;saveAndRefresh();
    }catch(error){busy=false;if(desktop)showError(String(error.message||error));else openNotice({message:String(error.message||error)});}
  };
  const openLegacyTransfer=indexes=>openInventoryOrderCarryOver(layer,current(),indexes,nextId=>{
      saveAndRefresh();
      openNotice({title:'Позиции перенесены',message:'Новый заказ № '+orderNumber(nextId)+'.'});
    },()=>{transferBlocked=true;selectedLines.clear();render();});
  const transferSelection=async()=>{
    if(busy||!canTransfer(current())||!selectedLines.size||desktop&&!await saveInline())return;
    if(usesLinkedTransfer(current()))return transferLinked(new Set(selectedLines));
    return openLegacyTransfer(new Set(selectedLines));
  };
  itemsList.addEventListener('change',event=>{
    const article=/^orderZOffer-(\d+)$/.exec(event.target?.name||'');
    if(article&&draft){
      const line=draft[Number(article[1])];
      const offer=line&&desktopLineOffers(line).find(option=>option.offerId===event.target.value);
      if(offer&&offer.offerId!==line.offerId){
        Object.assign(line,{offerId:offer.offerId,sku:offer.sku,barcode:offer.barcode,packPrice:String(offer.expectedPrice??offer.price??'')});
        render();void saveInline();
      }
      return;
    }
    const check=event.target.closest?.('[data-order-document-select]');if(!check||!canTransfer(current()))return;
    const index=Number(check.dataset.orderDocumentSelect);
    if(check.checked)selectedLines.add(index);else selectedLines.delete(index);
    if(desktop){
      const focus=event.target===document.activeElement;
      render();
      if(focus)itemsList.querySelector('[data-order-document-select="'+index+'"]')?.focus({preventScroll:true});
    }else renderMobileOrderTools();
  });
  // A new exact supplier link can reach this open view via the shared stock snapshot.
  const syncLinkedPrices=()=>{
    if(!layer.isConnected){window.removeEventListener('professional:inventory-changed',syncLinkedPrices);return;}
    const saved=current();
    if(saved?.status!=='formed'||!String(saved.supplier||'').trim()||busy||pending||
      layer.querySelector('input:focus,textarea:focus')||desktop&&lineSignature(saved)!==baseline)return;
    const rows=(draft||saved.lines),priced=rows.map(line=>orderLineWithSupplierPrice(line,saved.supplier));
    if(desktop&&priced.some((line,index)=>line!==rows[index])){
      draft=priced.map(line=>({...line,packages:String(line.packages),packPrice:Number(line.packPrice)>0?String(line.packPrice):''}));
      render();
    }else if(!desktop&&priced.some((line,index)=>line!==rows[index]))render();
  };
  window.addEventListener('professional:inventory-changed',syncLinkedPrices);
  footer?.addEventListener('click',event=>{
    if(event.target.closest('[data-order-z-delete]'))openDeleteQ();
    else if(event.target.closest('[data-order-z-cancel-payment]'))openCancelPayment();
    else if(event.target.closest('[data-order-z-cancel-receipt]'))openCancelPayment(true);
  });
  render();
}

// Only a deliberately prepared recovery link opens this one-time flow.
async function openHistoricalOrderRecovery(root,number) {
  try {
    await loadInventory();
    if(!root.isConnected)return;
    const matches=getInventoryOrders().filter(row=>orderNumber(row.orderId)===number&&row.status==='received'&&!row.parentOrderId);
    if(matches.length!==1)throw Error('Полученный заказ №'+number+' не найден.');
    const order=matches[0];
    const plan=await previewPurchaseOrderReplacementRecovery(order.orderId);
    if(!root.isConnected)return;
    const layer=mountModal(document.body,modal(
      '<p><strong>'+escapeHtml(plan.missingName)+'</strong> появится в №'+escapeHtml(number)+'-01 как «Недовоз». '+
      escapeHtml(plan.receivedName)+' останется в уже проведённом приходе. Оплата и остатки не изменятся.</p>'+
      '<p class="form-error" data-order-recovery-error role="alert"></p>'+
      actionBlock(button('Восстановить',{data:'data-order-recover-confirm'})),
      {variant:'x',surface:'app',title:'Восстановить недовоз'}));
    const submit=layer?.querySelector('[data-order-recover-confirm]');
    submit?.addEventListener('click',async()=>{
      if(submit.disabled)return;
      submit.disabled=true;
      try{
        await recoverPurchaseOrderReplacement(order.orderId,plan.revision);
        layer.v2Close?.();
        if(root.isConnected){refreshOrderList(root);root.querySelector('[data-inventory-orders-search]')?.focus();}
      }catch(error){
        if(!layer.isConnected)return;
        layer.querySelector('[data-order-recovery-error]').textContent=String(error?.message||error);
        submit.disabled=false;
      }
    });
  }catch(error){
    if(root.isConnected)openNotice({title:'Восстановление заказа',message:String(error?.message||error)});
  }
}

export async function renderInventoryOrders(root) {
  const desktop=inventoryDesktop(root);
  const title='Заказы';
  root.innerHTML = `${workspaceHeaderContext({title})}<div data-inventory-orders-list${desktop?' data-inventory-desktop-table':''}></div>`;
  const header=desktop?inventoryDesktopHeader(root,title,field({name:'inventoryOrdersSearch',type:'search',placeholder:'Поиск',value:root.dataset.inventoryOrdersQuery||'',data:'data-inventory-orders-search'}),[
    {kind:'filter',data:'data-inventory-orders-filter',aria:'Фильтр'},
    {kind:'sort',data:'data-inventory-orders-sort',aria:'Сортировка'},
    {label:'+',className:'v2-desktop-tool-primary',data:'data-inventory-add-order',aria:'Сформировать заказ'},
  ]):setV2ZHeaderRows(root,['<div class="ui-header-action-stack"><div class="ui-header-actions">'+button('+',{data:'data-inventory-add-order',aria:'Сформировать заказ'})+'</div><div class="ui-header-query">'+
    '<div class="ui-search-field">'+field({name:'inventoryOrdersSearch',type:'search',placeholder:'Поиск',value:root.dataset.inventoryOrdersQuery||'',data:'data-inventory-orders-search'})+'</div>'+
    compactButton({kind:'filter',data:'data-inventory-orders-filter',aria:'Фильтр'})+compactButton({kind:'sort',data:'data-inventory-orders-sort',aria:'Сортировка'})+'</div></div>'])[0];
  const openControls = (kind,anchor=root) => {
    const suppliers = [...new Set(getInventoryOrders().map(order => order.supplier).filter(Boolean))]
      .sort((a, b) => a.localeCompare(b, 'ru'));
    if(kind==='filter'){
      inventoryDesktopFilter(anchor,{ordersZ1Status:root.dataset.inventoryOrdersStatus||'',ordersZ1Supplier:root.dataset.inventoryOrdersSupplier||''},state=>'<div class="form-grid">'+
        select({label:'Статус',name:'ordersZ1Status',value:state.ordersZ1Status,options:[{value:'',label:'Все'},{value:'formed',label:'Сформирован'},{value:'paid',label:'Оплачен'},{value:'received',label:'Получен'}]})+
        select({label:'Поставщик',name:'ordersZ1Supplier',value:state.ordersZ1Supplier,options:[{value:'',label:'Все'},...suppliers.map(value=>({value,label:value}))]})+'</div>',state=>{
        root.dataset.inventoryOrdersStatus=state.ordersZ1Status;root.dataset.inventoryOrdersSupplier=state.ordersZ1Supplier;refreshOrderList(root);
      });return;
    }
    if(kind==='sort'){
      inventoryDesktopSort(anchor,[{value:'recent',label:'Сначала новые'},{value:'oldest',label:'Сначала старые'},{value:'price',label:'По сумме'}],root.dataset.inventoryOrdersSort||'recent',value=>{root.dataset.inventoryOrdersSort=value;refreshOrderList(root);});return;
    }

  };
  header?.querySelector('[data-inventory-orders-search]')?.addEventListener('input',event=>{root.dataset.inventoryOrdersQuery=event.target.value;refreshOrderList(root);});
  header?.querySelector('[data-inventory-orders-filter]')?.addEventListener('click',event=>openControls('filter',event.currentTarget));
  header?.querySelector('[data-inventory-orders-sort]')?.addEventListener('click',event=>openControls('sort',event.currentTarget));
  const createOrder=()=>openInventoryOrderReview(root,{mode:'target',directSuppliers:[],fullCatalog:true,combined:true},null,createdOrderId=>{
    refreshOrderList(root);if(createdOrderId)openInventoryOrderZ(root,createdOrderId);
  });
  (header?.querySelector('[data-inventory-add-order]')||root.querySelector('[data-inventory-add-order]'))?.addEventListener('click',createOrder);
  header?.querySelector('[data-inventory-orders-filter]')?.setAttribute('aria-pressed',String(Boolean(root.dataset.inventoryOrdersStatus||root.dataset.inventoryOrdersSupplier)));
  refreshOrderList(root);
  const link=new URL(location.href), recovery=link.searchParams.get('recover-receipt');
  if(/^\d{6}$/.test(recovery||'')){
    link.searchParams.delete('recover-receipt');
    history.replaceState(history.state,'',link);
    void openHistoricalOrderRecovery(root,recovery);
  }
}
