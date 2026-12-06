import {
  actionBlock, button, entityCardDefaultRows, entityCardRail, entityVisualCard, miniCard, miniCardRail,
  datePicker, initDatePickers, modal, mountModal, openEntityCardAppearanceQ, openNotice,
  page,
  workspaceHeaderContext,
} from '../../ui/ui.js';
import { escapeHtml } from '../../ui/utils/escape-html.js';
import { ADD_ICON, STORAGE_ICON, ANALYTICS_ICON } from '../../ui/buttons/index.js';
import { openManualSupplierOffer, openSupplierOfferCheck } from './manual-supplier-offers.js';
import { openPositionTransferX } from './movement-transfer.js';
import { moveDesktopQTool } from '../../ui/v2/z-layout.js';
import { getCardAppearanceTemplate, saveCardAppearanceTemplate } from '../card-appearance-templates.js';
import { flushBusinessPersistence, isBusinessServerReady } from '../business-persistence.js';
import { loadBusinessState } from '../runtime/business-state.js';
import { getInventoryItem, getInventoryMovements } from './data.js';
import { inventoryTable, inventoryRowButton, bindInventoryTableRows } from './desktop.js';
import { inventoryCriterionGroups } from './classification.js';
import { stockTableReplacementUnitCost, stockTableCurrentPurchasePrice } from './stock-table-values.js';
import { inventoryLocations, storageName,
  inventoryDisplayBalance, inventoryItemBelongsToStorage, INVENTORY_TOTAL_SCOPE } from './stock-targets.js';
import {
  updateInventoryItem, setInventoryPrimarySupplierOffer, loadInventoryStockAnalytics,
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

function supplierListPrice(_item, offer) {
  if (offer?.listPrice == null) return null;
  const price = Number(offer.listPrice);
  // A supplier's quoted price belongs to their catalog item. Its display
  // never depends on known weight/pack conversion; only cost per stock unit does.
  return Number.isFinite(price) && price >= 0 ? price : null;
}

// The configurable card shows current purchase and current cost per expense
// unit, like the stock editor and table. Actual FIFO valuation belongs to
// the inventory movement/stock metrics, not these two current-price fields.
function consumptionUnitCost(item) {
  const cost=stockTableReplacementUnitCost(item);
  return cost?money(cost.value)+'/'+cost.unit:'';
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
    ['basePrice', 'Закупка', money(stockTableCurrentPurchasePrice(item))],
    ['storage', 'Склад', stockScopeName(stockScope)],
    ['balance', 'Остаток', num(inventoryDisplayBalance(item, stockScope)) + ' ' + (item.unit || '')],
    ['consumption', 'Расход', actualInventoryConsumption(item, stockScope)],
    ['baseUnitPrice', 'Себестоимость', consumptionUnitCost(item)],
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

// Analytics displays dated purchase facts. The product card stays independent.
const historyDate = value => String(value || '').slice(0,10).split('-').reverse().join('.');
const historyMoney = value => value == null ? '—' : num(value,2)+' ₽';
const purchaseDay = value => {
  const d=String(value||'').slice(0,10);
  return /^\d{4}-\d{2}-\d{2}$/.test(d)&&Number.isFinite(Date.parse(d+'T00:00:00Z'))&&new Date(d+'T00:00:00Z').toISOString().slice(0,10)===d?d:null;
};
const purchaseValue = value => value==null||value===''||!Number.isFinite(Number(value))||Number(value)<0?null:Number(value);
const purchaseUnit = value => ['уп','уп.','упаковка'].includes(String(value||'').toLowerCase())?'уп': ['шт','шт.','штука'].includes(String(value||'').toLowerCase())?'шт':'';
export function itemHistoryAt(periods, day) {
  return [...periods].reverse().find(p => p.effectiveFrom <= day) || null;
}
// Display the original historical purchase facts, including future prices.
// Never derive history from the card or a historical unit-cost rate.
export function purchaseAnalyticsRows(data) {
  return (Array.isArray(data?.purchaseHistory)?data.purchaseHistory:[]).flatMap(r=>{
    const date=purchaseDay(r.effectiveFrom),price=purchaseValue(r.purchasePrice),unit=purchaseUnit(r.receiptUnit);
    return date&&price!==null&&unit?[{effectiveFrom:date,purchasePrice:price,receiptUnit:unit,
      recordedAt:String(r.recordedAt||''),supplier:String(r.supplier||'—')}]:[];
  }).sort((a,b)=>a.effectiveFrom.localeCompare(b.effectiveFrom)||a.recordedAt.localeCompare(b.recordedAt));
}
function itemPurchaseChart(rows,selectedDay,unit) {
  const values=rows.filter(r=>r.receiptUnit===unit);
  // One price is a fact, not a trend. Keep it in the summary and table.
  if(values.length<2)return '';
  const width=Math.max(284,values.length*66+54),height=158,left=40,right=width-8,top=21,base=128;
  const peak=Math.max(1,...values.map(r=>r.purchasePrice));
  const rough=peak/3,order=10**Math.floor(Math.log10(rough));
  const tick=([1,2,2.5,5,10].find(value=>value*order>=rough)||10)*order;
  const max=tick*3,step=(right-left)/values.length;
  const y=v=>base-(base-top)*v/max;
  const active=itemHistoryAt(values,selectedDay);
  const grid=[0,1,2,3].map(n=>'<path d="M'+left+' '+y(tick*n)+' H'+right+'" stroke="currentColor" opacity=".15"/><text x="35" y="'+(y(tick*n)+4)+'" text-anchor="end">'+escapeHtml(num(tick*n,2))+'</text>').join('');
  const bars=values.map((r,i)=>{
    const x=left+(i+.5)*step,w=Math.min(18,step*.4),h=Math.max(1,base-y(r.purchasePrice));
    const label=historyDate(r.effectiveFrom)+' · '+historyMoney(r.purchasePrice)+' · '+r.supplier;
    return '<g data-history-bar="'+i+'" data-purchase-date="'+r.effectiveFrom+'" data-active="'+String(r===active)+'" role="button" tabindex="0" aria-label="'+escapeHtml(label)+'" aria-pressed="'+String(r===active)+'">'+
      '<rect class="stock-purchase-chart__hit" x="'+(x-step/2)+'" y="0" width="'+step+'" height="'+height+'"/>'+
      '<rect class="stock-purchase-chart__bar" x="'+(x-w/2)+'" y="'+(base-h)+'" width="'+w+'" height="'+h+'" rx="2"/>'+
      '<text x="'+x+'" y="'+Math.max(12,y(r.purchasePrice)-6)+'" text-anchor="middle" font-weight="600">'+escapeHtml(num(r.purchasePrice,2))+'</text>'+
      '<text x="'+x+'" y="146" text-anchor="middle">'+escapeHtml(historyDate(r.effectiveFrom).slice(0,5))+'</text>'+
      '<text x="'+x+'" y="157" text-anchor="middle">'+r.effectiveFrom.slice(0,4)+'</text></g>';
  }).join('');
  return '<div class="stock-purchase-chart" data-item-purchase-chart><svg viewBox="0 0 '+width+' '+height+'" width="'+width+'" height="'+height+'" role="group" aria-label="Динамика закупочной цены, ₽ / '+escapeHtml(unit)+'">'+grid+bars+'</svg></div>';
}
export function itemAnalyticsMarkup(item,data,error,selectedDay) {
  const today=purchaseDay(data?.today)||new Date().toISOString().slice(0,10);
  const rows=purchaseAnalyticsRows(data);
  const day=purchaseDay(selectedDay)||today;
  const current=itemHistoryAt(rows,day);
  const groups=[...new Set(rows.map(r=>r.receiptUnit))];
  const columns=[
    {key:'date',label:'Дата',narrow:true,render:r=>inventoryRowButton(historyDate(r.effectiveFrom),'data-purchase-row-date',r.effectiveFrom)},
    {key:'price',label:'Цена закупки',narrow:true,render:r=>escapeHtml(historyMoney(r.purchasePrice)+' / '+r.receiptUnit)},
    {key:'supplier',label:'Контрагент',render:r=>'<span title="'+escapeHtml(r.supplier)+'">'+escapeHtml(r.supplier)+'</span>'},
  ];
  const charts=groups.map(u=>({unit:u,chart:itemPurchaseChart(rows,day,u)})).filter(({chart})=>chart);
  return '<section class="stock-purchase-analytics" data-item-analytics aria-label="Аналитика товара">'+
    '<section class="settings-overview-panel stock-purchase-analytics__card" aria-label="Закупочная цена и динамика">'+
    '<div class="stock-purchase-analytics__summary"><span>Закупочная цена на выбранную дату</span>'+
    '<strong data-item-history-rate>'+escapeHtml(current?historyMoney(current.purchasePrice)+' / '+current.receiptUnit:'—')+'</strong>'+
    (current?'<span>'+escapeHtml(current.supplier)+'</span>':'')+'</div>'+
    (rows.length?datePicker({name:'analyticsPurchaseDate',label:'Дата',value:day,
      min:[rows[0].effectiveFrom,today].sort()[0],max:[today,rows.at(-1).effectiveFrom].sort().at(-1),
      anchored:true,modalSurface:'app',allowClear:false})+
      charts.map(({unit,chart})=>'<section aria-label="Динамика закупочной цены"><h3>Динамика цены · ₽ / '+escapeHtml(unit)+'</h3>'+chart+'</section>').join('')+
      (!charts.length?'<p>Пока нет двух цен в одной единице для сравнения.</p>':''):
      error?'<p role="status">Не удалось загрузить историю закупочных цен.</p>':!data?'<p role="status">Загрузка истории…</p>':'<p>Нет подтверждённых записей истории закупок.</p>')+
    '</section>'+
    (rows.length?'<section class="stock-purchase-analytics__history" aria-label="История закупочных цен"><h3>История закупочных цен</h3>'+
      inventoryTable([...rows].reverse(),columns,'История закупочных цен',{columnLayout:true})+'</section>':'')+
    '</section>';
}
function bindPurchaseHistorySelection(host,selectDate) {
  initDatePickers(host);
  host.querySelector('[name="analyticsPurchaseDate"]')?.addEventListener('change',event=>selectDate(event.target.value));
  host.querySelectorAll('[data-purchase-date]').forEach(bar=>{
    const choose=()=>selectDate(bar.dataset.purchaseDate);
    bar.addEventListener('click',choose);
    bar.addEventListener('keydown',event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();choose();}});
  });
  bindInventoryTableRows(host,'[data-purchase-row-date]',control=>selectDate(control.dataset.purchaseRowDate));
}
function openInventoryProductAnalytics(itemId,anchor) {
  const item=getInventoryItem(itemId);
  if(!item)return null;
  const layer=mountModal(document.body,modal('<div data-inventory-analytics-host></div>',{
    title:'Аналитика · '+(item.name||'Товар'),variant:'q',surface:'app',className:'inventory-product-analytics-q',
  }));
  const host=layer?.querySelector('[data-inventory-analytics-host]');
  if(!host)return null;
  const close=layer.v2Close?.bind(layer);
  anchor.setAttribute('aria-expanded','true');
  layer.v2Close=()=>{
    if(!layer.isConnected)return;
    close?.();
    anchor.setAttribute('aria-expanded','false');
    if(anchor.isConnected)anchor.focus({preventScroll:true});
  };
  let data=null,error='',day='';
  const render=()=>{
    host.innerHTML=itemAnalyticsMarkup(item,data,error,day);
    bindPurchaseHistorySelection(host,date=>{
      if(!purchaseDay(date)||day===date)return;
      day=date;render();
    });
  };
  render();
  void loadInventoryStockAnalytics(itemId).then(payload=>{
    if(!layer.isConnected)return;
    if(String(payload.itemId)!==String(itemId)||!Array.isArray(payload.purchaseHistory))
      throw Error('Сервер не подтвердил историю товара.');
    data=payload;day=payload.today;render();
  }).catch(()=>{
    if(!layer.isConnected)return;
    error='История недоступна.';render();
  });
  return layer;
}

export function openInventoryProductOverview(itemId, { edit = () => {}, onChanged = () => {}, stockScope = INVENTORY_TOTAL_SCOPE } = {}) {
  const initial = getInventoryItem(itemId);
  if (!initial) return null;
  const layer = mountModal(document.body, modal('<div data-inventory-product-overview></div>'+button(ANALYTICS_ICON,{variant:'secondary',data:'data-inventory-product-analytics aria-haspopup="dialog" aria-expanded="false" title="Аналитика товара"',aria:'Аналитика товара'})+button(STORAGE_ICON,{variant:'secondary',data:'data-inventory-position-transfer title="Распределение и перемещение"',aria:'Распределение и перемещение'})+button(ADD_ICON,{data:'data-inventory-supplier-add data-ui-toolbar-picker title="Добавить контрагента"',aria:'Добавить контрагента'}), {
    title: initial.name || 'Складская единица',
    variant: 'q',
    surface: 'app',
    className: 'inventory-product-overview-q',
  }));
  if (!layer) return null;
  const addSupplier=layer.querySelector('[data-inventory-supplier-add]');
  const transferControl=layer.querySelector('[data-inventory-position-transfer]');
  const analyticsControl=layer.querySelector('[data-inventory-product-analytics]');
  moveDesktopQTool(analyticsControl,{compactHeader:true});
  moveDesktopQTool(transferControl,{compactHeader:true});
  moveDesktopQTool(addSupplier,{compactHeader:true});
  layer.querySelector('.modal-sheet')?.setAttribute('aria-label', 'Карточка складской единицы: ' + (initial.name || 'Складская единица'));

  let selectingPrimary=false;
  let analyticsLayer=null;
  const render = () => {
    const item = getInventoryItem(itemId);
    if (!item) {
      layer.v2Close?.();
      onChanged();
      return;
    }
    const host = layer.querySelector('[data-inventory-product-overview]');
    if (!host) return;
    if(transferControl){
      const available=inventoryDisplayBalance(item,stockScope);
      transferControl.hidden=!(Number.isFinite(available)&&available>0);
      transferControl.style.display=transferControl.hidden?'none':'';
    }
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
        finally{selectingPrimary=false;if(layer.isConnected){render();}}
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

  analyticsControl?.addEventListener('click',()=>{
    if(!analyticsLayer?.isConnected)analyticsLayer=openInventoryProductAnalytics(itemId,analyticsControl);
  });
  transferControl?.addEventListener('click',()=>{
    if(!(inventoryDisplayBalance(getInventoryItem(itemId),stockScope)>0))return;
    openPositionTransferX(itemId,stockScope===INVENTORY_TOTAL_SCOPE?'':stockScope,()=>{render();onChanged();});
  });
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
