import {
  actionBlock, button, entityCardDefaultRows, entityCardRail, entityVisualCard, miniCard, miniCardRail,
  modal, mountModal, openEntityCardAppearanceQ, openNotice,
  page,
  workspaceHeaderContext,
} from '../../ui/ui.js';
import { escapeHtml } from '../../ui/utils/escape-html.js';
import { ADD_ICON, STORAGE_ICON } from '../../ui/buttons/index.js';
import { openManualSupplierOffer, openSupplierOfferCheck } from './manual-supplier-offers.js';
import { openPositionTransferX } from './movement-transfer.js';
import { moveDesktopQTool } from '../../ui/v2/z-layout.js';
import { getCardAppearanceTemplate, saveCardAppearanceTemplate } from '../card-appearance-templates.js';
import { flushBusinessPersistence, isBusinessServerReady } from '../business-persistence.js';
import { loadBusinessState } from '../runtime/business-state.js';
import { getInventoryItem, getInventoryMovements, getInventorySnapshot } from './data.js';
import { inventoryCriterionGroups } from './classification.js';
import { stockTableReplacementUnitCost, stockTablePackPriceConflict } from './stock-table-values.js';
import { inventoryLocations, storageName,
  inventoryDisplayBalance, inventoryItemBelongsToStorage, INVENTORY_TOTAL_SCOPE } from './stock-targets.js';
import {
  updateInventoryItem, setInventoryPrimarySupplierOffer,
} from './service.js';

const PRODUCT_APPEARANCE_SCOPE = 'inventory-item';
const DEFAULT_PRODUCT_APPEARANCE = {
  lines: entityCardDefaultRows([
    { row: 2, column: 'left', field: 'manufacturer', size: 'm', color: '#FFFFFF' },
    { row: 4, column: 'left', field: 'name', size: 'xl', color: '#FFFFFF', bold: true },
    { row: 6, column: 'left', field: 'category', size: 'm', color: '#FFFFFF' },
    { row: 7, column: 'left', field: 'productType', size: 'm', color: '#FFFFFF' },
    { row: 8, column: 'left', field: 'storage', size: 'm', color: '#FFFFFF' },
    { row: 9, column: 'left', field: 'balance', size: 'm', color: '#FFFFFF' },
    { row: 9, column: 'right', field: 'basePrice', size: 'm', color: '#FFFFFF' },
  ]),
};

const num = (value, digits = 3) => Number(value).toLocaleString('ru-RU', {
  maximumFractionDigits: digits,
}).replaceAll('\u00a0', ' ');
const money = (value) => value == null || value === ''
  ? ''
  : num(Number(value), 2) + ' ₽';
const optionalText = (value) => value == null || value === '' ? '' : String(value);
const candidatePrice = (offer) => {
  if (offer.effectivePrice != null) return Number(offer.effectivePrice);
  if (offer.actualPrice != null) return Number(offer.actualPrice);
  if (offer.listPrice == null) return null;
  return Number(offer.listPrice) * (1 - Number(offer.discountPercent || 0) / 100);
};

// Field order belongs to the stock card's View constructor. Do not expose
// technical inventory data (weight, packaging, barcode, etc.) in its picker.
// Legacy criterion labels are account-editable; read their current names.
const inventoryFieldLabel = (legacyField, fallback) =>
  inventoryCriterionGroups().find(group => group.legacyField === legacyField)?.name || fallback;

const positive = value => {
  const n=Number(value);
  return value != null && value !== '' && Number.isFinite(n) && n > 0 ? n : null;
};

function supplierListPrice(_item, offer) {
  if (offer?.listPrice == null) return null;
  const price = Number(offer.listPrice);
  // A supplier's quoted price belongs to their catalog item. Its display
  // never depends on known weight/pack conversion; only cost per stock unit does.
  return Number.isFinite(price) && price >= 0 ? price : null;
}

// Entity card prices must come from actual inventory costs, never from a
// counterparty's current offer, which belongs exclusively to its mini-card.
function inventoryUnitCost(item, stockScope = INVENTORY_TOTAL_SCOPE, rejectPackPrice = false) {
  const lots = (getInventorySnapshot()?.lots || []).filter(lot =>
    String(lot.itemId) === String(item.itemId) &&
    (stockScope === INVENTORY_TOTAL_SCOPE ||
      String(lot.storageLocationId || 'primary') === String(stockScope)));
  let quantity = 0, totalCost = 0;
  for (const lot of lots) {
    const count = Number(lot.quantityRemaining);
    const cost = lot.unitCost == null ? NaN : Number(lot.unitCost);
    if (!Number.isFinite(count) || count < 0 ||
      (count > 0 && (!Number.isFinite(cost) || cost < 0 || (rejectPackPrice && (lot.costKnown===false || stockTablePackPriceConflict(item,{unit:item.unit,unitCost:cost})))))) return null;
    quantity += count;
    totalCost += count * (count > 0 ? cost : 0);
  }
  if (quantity > 0) return totalCost / quantity;
  // A last recorded actual purchase remains useful once the last lot is sold.
  const last = item.lastPurchasePrice == null ? NaN : Number(item.lastPurchasePrice);
  return Number.isFinite(last) && last >= 0 && (!rejectPackPrice || !stockTablePackPriceConflict(item,{unit:item.unit,unitCost:last})) ? last : null;
}

function inventoryReceiptCost(item, stockScope = INVENTORY_TOTAL_SCOPE) {
  const cost = inventoryUnitCost(item, stockScope);
  if (cost == null) return null;
  const packageSize = Number(item.packageQuantity);
  const nominal = Number(item.nominalQuantity);
  const pack = Number.isFinite(packageSize) && packageSize > 0
    ? packageSize
    : Number.isFinite(nominal) && nominal > 0 &&
      String(item.nominalUnit || '') === String(item.unit || '')
      ? nominal : 1;
  return cost * pack;
}

function consumptionUnitCost(item, stockScope = INVENTORY_TOTAL_SCOPE) {
  // Keep valid actual inventory costs. If there are no valued lots, show
  // the existing card's current purchase/content calculation, labelled ≈.
  const estimate=()=>{const cost=stockTableReplacementUnitCost(item);return cost?'≈ '+money(cost.value)+'/'+cost.unit:'';};
  const base = inventoryUnitCost(item, stockScope, true);
  if (base == null) return estimate();
  const stock = String(item.unit || '').trim();
  const usage = String(item.consumeUnit || stock).trim();
  if (!stock || !usage) return '';
  let factor = stock === usage ? 1 : null;
  const metric = {'кг>г':0.001,'г>кг':1000,'л>мл':0.001,'мл>л':1000};
  if (factor == null) factor = metric[stock+'>'+usage] ?? null;
  if (factor == null) {
    const rule = (item.conversionRules || []).find(row =>
      row.unit === usage && positive(row.stockPerUnit) != null);
    factor = rule ? Number(rule.stockPerUnit) : null;
  }
  return factor == null ? estimate() : money(base * factor) + '/' + usage;
}

function actualInventoryConsumption(item, stockScope = INVENTORY_TOTAL_SCOPE) {
  const movements=getInventoryMovements();
  // Core currently sends at most the latest 600 movements. At the limit the
  // sum may be partial; an empty display is safer than a false lifetime total.
  if (!Array.isArray(movements) || movements.length>=600) return '';
  const originals=new Map(movements.map(m=>[m.movementId,m]));
  let used=0;
  for(const movement of movements) {
    const consumption=movement.kind==='CONSUMPTION' ||
      (movement.kind==='CORRECTION' &&
       originals.get(movement.originalMovementId)?.kind==='CONSUMPTION');
    if (!consumption) continue;
    for(const line of movement.lines || []) {
      if(line.itemId!==item.itemId)continue;
      if(stockScope!==INVENTORY_TOTAL_SCOPE && (line.storageLocationId || 'primary')!==stockScope)continue;
      const amount=Number(line.quantity);
      if(!Number.isFinite(amount)||amount<0)continue;
      used+=line.direction==='OUT'?amount:-amount;
    }
  }
  return num(Math.max(0,Math.round(used*1000)/1000)) + ' ' + (item.unit||'');
}

function stockScopeName(scope) {
  if (scope === INVENTORY_TOTAL_SCOPE) return 'Складские остатки';
  if (scope === 'primary') return 'Не распределено';
  const place = inventoryLocations().find(row=>row.locationId===scope);
  const label = storageName(place).trim();
  if (!label) return 'Склад недоступен';
  return /^склад(?:\s|$)/i.test(label) ? label : 'Склад ' + label;
}

const ENTITY_SUPPLIER_FIELDS = new Set([
  'primarySupplier', 'supplierListPrice', 'supplierDiscount', 'supplierEffectivePrice',
]);

function productCardFields(item, stockScope = INVENTORY_TOTAL_SCOPE) {
  const entries = [
    ['manufacturer', inventoryFieldLabel('manufacturer', 'Производитель'), item.manufacturer],
    ['name', 'Наименование', item.name],
    ['code','Код',item.code],
    ['sku', 'Артикул', item.sku],
    ['basePrice', 'Стоимость', money(inventoryReceiptCost(item, stockScope))],
    ['storage', 'Склад', stockScopeName(stockScope)],
    ['balance', 'Остаток', num(inventoryDisplayBalance(item, stockScope)) + ' ' + (item.unit || '')],
    ['consumption', 'Расход', actualInventoryConsumption(item, stockScope)],
    ['baseUnitPrice', 'Себестоимость', consumptionUnitCost(item, stockScope)],
    ['saleIndicator', 'Продажа', item.canSell === true ? 'Продажа ☑' : 'Продажа ☐'],
    ['salePrice', 'Цена продажи', item.canSell === true ? money(item.salePrice) : ''],
  ];
  return entries.map(([value, label, text]) =>
    ({ value, label, text: optionalText(text) }));
}

function productCardAppearance() {
  const saved = getCardAppearanceTemplate(PRODUCT_APPEARANCE_SCOPE)?.appearance || DEFAULT_PRODUCT_APPEARANCE;
  // Keep every existing cell in its place; only retire supplier-owned fields
  // from older saved "Вид" templates without changing their other styling.
  return { ...saved, lines: (saved.lines || []).map(row => ({
    ...row,
    ...(ENTITY_SUPPLIER_FIELDS.has(row.field) ? { field: '' } : {}),
    ...(row.cells ? { cells: Object.fromEntries(Object.entries(row.cells).map(([column, cell]) =>
      [column, ENTITY_SUPPLIER_FIELDS.has(cell?.field) ? { ...cell, field: '' } : cell])) } : {}),
  })) };
}

function productCard(item, stockScope = INVENTORY_TOTAL_SCOPE) {
  return entityVisualCard({
    appearance: productCardAppearance(),
    fields: productCardFields(item, stockScope),
    interactive: true,
    data: 'data-inventory-product-card data-inventory-card-scope="' + escapeHtml(stockScope) + '"',
    aria: 'Редактировать складскую единицу ' + item.name,
  });
}

function supplierRows(item) {
  const offers = Array.isArray(item.supplierOffers) ? item.supplierOffers : [];
  const cards = offers.map(offer => {
    const primary = item.primaryOfferId === offer.offerId;
    return miniCard({
      detailsLayout: {
        heading: offer.supplier || 'Контрагент',
        selection: {checked:primary,data:'data-inventory-primary-offer="'+escapeHtml(offer.offerId)+'"',aria:'Основной контрагент: '+(offer.supplier || 'Контрагент')},
        leftAction: {icon:'settings',label:'⚙',data:'data-inventory-edit-offer="'+escapeHtml(offer.offerId)+'"',aria:'Условия контрагента: '+(offer.supplier||'Контрагент')},
        subheading: (offer.supplierSku || (!offer.catalogItemId && item.sku)) ? 'Артикул: ' + (offer.supplierSku || item.sku) : '',
        body: offer.catalogName || (offer.catalogItemId && primary ? item.catalogName : '') || item.name || '',
        stats: [
          { label: 'Цена', value: money(supplierListPrice(item, offer)) || '—' },
          { label: 'Скидка', value: offer.discountPercent == null
            ? '—' : num(offer.discountPercent, 2) + '%' },
          { label: 'Стоимость', value: money(candidatePrice(offer)) || '—' },
        ],
      },
      interactive: true,
      data: 'data-inventory-supplier-offer="' + escapeHtml(offer.offerId) + '"',
      aria: 'Открыть предложение ' + (offer.supplier || 'Контрагент'),
    });
  });
  return cards.length ? miniCardRail(cards) : '';
}

function openStockSupplierInfo(itemId, offerId) {
  return openSupplierOfferCheck(itemId, offerId);
}

function stockCardPreviewExamples(item) {
  // Examples communicate the future value's real size and units. They are
  // used only in the View constructor, never on actual cards or in the DB.
  const unit = String(item.unit || 'шт.');
  return {
    manufacturer: 'Бренд',
    name: 'Товар',
    sku: 'А-001',
    basePrice: '900 ₽',
    storage: 'Склад',
    balance: '0 ' + unit,
    consumption: '5 ' + unit,
    baseUnitPrice: '10 ₽/' + unit,
    saleIndicator: 'Продажа ☐',
    salePrice: '1 500 ₽',
  };
}

export function openInventoryProductAppearanceQ(itemId, onSaved = () => {}, stockScope = INVENTORY_TOTAL_SCOPE) {
  const item = getInventoryItem(itemId) || { itemId: '', name: '' };
  return openEntityCardAppearanceQ(document.body, {
    title: 'Вид',
    typeOptions: [{ value: PRODUCT_APPEARANCE_SCOPE, label: 'Складская единица' }],
    initialType: PRODUCT_APPEARANCE_SCOPE,
    targetOptions: () => [],
    allowPhoto: false,
    resolve: () => ({
      appearance: productCardAppearance(),
      fields: (() => {
        const current = getInventoryItem(itemId) || item;
        const examples = stockCardPreviewExamples(current);
        return productCardFields(current, stockScope).map(field => ({
          ...field,
          text: String(field.text || '').trim()
            ? field.text : examples[field.value] || field.label,
        }));
      })(),
    }),
    save: async ({ appearance }) => {
      // The Inventory section can open without loading Journal state.
      // Never report a saved appearance while the persistence queue is offline.
      if (!isBusinessServerReady()) await loadBusinessState();
      if (!isBusinessServerReady()) throw new Error('Нет соединения для сохранения вида карты.');
      saveCardAppearanceTemplate(PRODUCT_APPEARANCE_SCOPE, { appearance });
      await flushBusinessPersistence();
    },
    onSaved,
  });
}

function confirmProductDelete(itemId, overview, onChanged) {
  const item = getInventoryItem(itemId);
  if (!item) return;
  if (Math.abs(Number(item.balance) || 0) > 0.000001) {
    openNotice({ title: 'Есть остаток', message: 'Сначала оформите списание или другое движение, чтобы остаток стал нулевым.' });
    return;
  }
  const confirm = mountModal(document.body, modal(
    `<div class="modal-title"><h2>Удалить складскую единицу?</h2><p>История движений и закупок сохранится.</p></div>
    <div class="form-error" data-inventory-product-delete-error role="alert"></div>
    <div class="modal-actions">
      ${button('Удалить', { variant: 'critical', data: 'data-inventory-product-confirm-delete' })}
      ${button('Отмена', { variant: 'secondary', data: 'data-inventory-product-cancel-delete' })}
    </div>`, { title: 'Удаление складской единицы', variant: 'x', xRole: 'action' },
  ));
  if (!confirm) return;
  confirm.querySelector('[data-inventory-product-cancel-delete]')?.addEventListener('click', () => confirm.v2Close?.());
  confirm.querySelector('[data-inventory-product-confirm-delete]')?.addEventListener('click', async (event) => {
    const control = event.currentTarget;
    control.disabled = true;
    try {
      await updateInventoryItem(itemId, { archived: true });
      confirm.v2Close?.();
      overview.v2Close?.();
      onChanged();
    } catch (error) {
      control.disabled = false;
      const host = confirm.querySelector('[data-inventory-product-delete-error]');
      if (host) host.textContent = error instanceof Error ? error.message
        : 'Не удалось удалить складскую единицу.';
    }
  });
}

// Only actual positive stock creates a warehouse card. A configured or
// historically assigned zero-balance location is not an active stock card.
// The aggregate card always exists; undistributed only while stock remains.
function itemCardScopes(item) {
  const locations = inventoryLocations();
  const primaryId = locations.find(place => place.isPrimary)?.locationId || 'primary';
  const scopes = [primaryId, ...locations.filter(place => !place.isPrimary).map(place => place.locationId)];
  return [INVENTORY_TOTAL_SCOPE, ...[...new Set(scopes.map(String))].filter(scope =>
    scope !== INVENTORY_TOTAL_SCOPE && inventoryItemBelongsToStorage(item, scope))];
}

// Use the existing shared horizontal card rail; no local swipe or snap CSS.
function productCardStrip(item) {
  return entityCardRail(itemCardScopes(item).map(scope => productCard(item, scope)));
}

export function openInventoryProductOverview(itemId, { edit = () => {}, onChanged = () => {}, stockScope = INVENTORY_TOTAL_SCOPE } = {}) {
  const initial = getInventoryItem(itemId);
  if (!initial) return null;
  const layer = mountModal(document.body, modal('<div data-inventory-product-overview></div>'+button(STORAGE_ICON,{variant:'secondary',data:'data-inventory-position-transfer title="Распределение и перемещение"',aria:'Распределение и перемещение'})+button(ADD_ICON,{data:'data-inventory-supplier-add data-ui-toolbar-picker title="Добавить контрагента"',aria:'Добавить контрагента'}), {
    title: initial.name || 'Складская единица',
    variant: 'q',
    surface: 'app',
    className: 'inventory-product-overview-q',
  }));
  if (!layer) return null;
  const addSupplier=layer.querySelector('[data-inventory-supplier-add]');
  const transferControl=layer.querySelector('[data-inventory-position-transfer]');
  moveDesktopQTool(transferControl,{compactHeader:true});
  moveDesktopQTool(addSupplier,{compactHeader:true});
  layer.querySelector('.modal-sheet')?.setAttribute('aria-label', 'Карточка складской единицы: ' + (initial.name || 'Складская единица'));

  let selectingPrimary=false;
  const render = () => {
    const item = getInventoryItem(itemId);
    if (!item) {
      layer.v2Close?.();
      onChanged();
      return;
    }
    const host = layer.querySelector('[data-inventory-product-overview]');
    if (!host) return;
    host.innerHTML = page([
      workspaceHeaderContext({
        title: item.name,
      }),
      productCardStrip(item),
      supplierRows(item),
      actionBlock(button('Удалить', {variant:'danger',data:'data-inventory-product-delete data-ui-keyboard-action="auxiliary"'}), {className:'people-overview-footer'}),
    ]);
    host.querySelectorAll('[data-inventory-product-card]').forEach(card => card.addEventListener('click', () => {
      const scope = card.dataset.inventoryCardScope || INVENTORY_TOTAL_SCOPE;
      edit(() => {
        render();
        onChanged();
      }, scope);
    }));
    host.querySelectorAll('[data-inventory-primary-offer]').forEach(control=>{
      control.disabled=selectingPrimary;
      control.addEventListener('change',async()=>{
        const latest=getInventoryItem(itemId);
        if(!latest||selectingPrimary){render();return;}
        const offerId=control.dataset.inventoryPrimaryOffer;
        // A selected primary is not toggled off accidentally: choose another.
        if(latest.primaryOfferId===offerId){control.checked=true;return;}
        if(!control.checked)return;
        selectingPrimary=true;
        host.querySelectorAll('[data-inventory-primary-offer]').forEach(node=>{node.disabled=true;node.checked=node.dataset.inventoryPrimaryOffer===latest.primaryOfferId;});
        try{
          await setInventoryPrimarySupplierOffer(itemId,offerId);
          if(getInventoryItem(itemId)?.primaryOfferId!==offerId)throw Error('Сервер не подтвердил выбор контрагента.');
          onChanged();
        }catch(error){openNotice({title:'Контрагенты',message:error?.message||'Не удалось выбрать основного контрагента.'});}
        finally{selectingPrimary=false;if(layer.isConnected)render();}
      });
    });
    host.querySelectorAll('[data-inventory-supplier-offer]').forEach((row) => row.addEventListener('click', () => {
      openStockSupplierInfo(itemId, row.dataset.inventorySupplierOffer);
    }));
    host.querySelectorAll('[data-inventory-edit-offer]').forEach(control=>control.addEventListener('click',event=>{
      event.stopPropagation();
      openManualSupplierOffer(itemId,control.dataset.inventoryEditOffer,()=>{render();onChanged();});
    }));
    host.querySelector('[data-inventory-product-delete]')?.addEventListener('click', () =>
      confirmProductDelete(itemId, layer, onChanged));
    window.dispatchEvent(new CustomEvent('va-tools:v2-context-changed'));
  };

  transferControl?.addEventListener('click',()=>openPositionTransferX(itemId,stockScope===INVENTORY_TOTAL_SCOPE?'':stockScope,()=>{render();onChanged();}));
  addSupplier?.addEventListener('click', async () => {
    if(addSupplier.disabled)return;
    addSupplier.disabled=true;
    try{
      const {openSupplierAssociation}=await import('./counterparties.js');
      if(layer.isConnected)await openSupplierAssociation(itemId,()=>{render();onChanged();},addSupplier,{companyOnly:true});
    }catch(error){openNotice({title:'Контрагенты',message:error?.message||'Не удалось открыть выбор.'});}
    finally{addSupplier.disabled=false;}
  });
  render();
  return layer;
}
