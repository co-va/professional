import { stockIdentifierPairs, stockIdentityLabel } from './stock-identity.js';
import {bindDesktopTableEnter,inlineEditorMenuFooter, prepareInlineEditorAnchor,bindInlineEditorEnter,mountInlineSave,syncInlineBulk} from '../../ui/lists/inline-editor.js';
import {inventoryDesktop,inventoryDesktopHeader,inventoryDesktopFilter,inventoryDesktopSort,inventoryTable,inventoryRowButton,applyInventoryTableHierarchy} from './desktop.js';
import {DATA_EXCHANGE_ICON,VIEW_ICON,BULK_ICON,STORAGE_ADD_ICON,desktopExcelActionLabel} from '../../ui/buttons/index.js';
import {bindDesktopRailControls} from '../../ui/v2/horizontal-affordance.js';
import {
  actionBlock, button, compactButton, emptyState, field, textareaField, modal, mountModal, openNotice, datePicker, initDatePickers,
  page, select, list, v2ListEntries, v2ListEntry, v2Section, workspaceHeaderContext,
  repeatedField, initRepeatedFields, collectRepeatedField, links, initLinks, collectLinks,
  mountV2ZLayer, v2ZLayer, v2ZBodySections, setV2ZHeaderRows,
  entityVisualCard, entityCardStack, entityCardRail, openEntityCardAppearanceQ, normalizeEntityCardAppearance,
} from '../../ui/ui.js';
import { escapeHtml } from '../../ui/utils/escape-html.js';
import { compactCheck, checkList, initCheckList } from '../../ui/selection/check-list.js';
import { apiRequest, getAuthToken } from '../auth.js';
import { getProfile } from '../profile/data.js';
import { moveDesktopQTool, bindMobileQTableLayout } from '../../ui/v2/z-layout.js';
import { getInventoryItems, getInventoryOrders, inventoryOrderSuggestions } from './data.js';
import { inventoryPurchaseStockLabels } from './completeness.js';
import { catalogDisclosure } from './catalog-ui.js';
import { applyNestedTableHierarchy } from '../../ui/page/page.js';
import { manualSupplierList, openManualSupplierOffer } from './manual-supplier-offers.js';
import { invalidateInventoryNavigationCache, loadInventory, createInventoryItem, updateInventoryItem, createInventoryPurchaseOrder, archiveInventorySupplierOffer } from './service.js';
import { getCardAppearanceTemplate, saveCardAppearanceTemplate } from '../card-appearance-templates.js';
import { loadAuxiliaryState } from '../runtime/auxiliary-state.js';

const PATH = '/inventory/counterparties';
// Session-bound view caches only. Never persist another account's suppliers
// or their prices to disk, and never keep stale rows after an explicit write.
const COMPANY_CACHE_MS = 15000;
let companyCache = { token: '', rows: null, at: 0, inFlight: null, generation: 0 };
let sharedCatalogCache = new Map();
function currentCompanyCache() {
  const token = getAuthToken();
  if (companyCache.token !== token) {
    companyCache = { token, rows: null, at: 0, inFlight: null, generation: 0 };
    sharedCatalogCache = new Map();
  }
  return companyCache;
}
if (typeof window !== 'undefined') window.addEventListener('professional:auth-logout', () => {
  companyCache = { token: '', rows: null, at: 0, inFlight: null, generation: 0 };
  sharedCatalogCache = new Map();
});
const COUNTERPARTY_CARD_SCOPE = 'inventory-counterparty';
// Same entity card/constructor used for company cards in Stock. This is
// presentation inside Z1, not an F/E navigation card or a new UI primitive.
const COUNTERPARTY_CARD_DEFAULT = {
  lines: [
    {}, {}, {}, {}, {},
    { field: 'name', zone: 'full', align: 'left', size: 'xl', color: 'white', bold: true },
    { field: 'discountPercent', zone: 'full', align: 'left', size: 'm', color: 'white' },
    { field: 'kind', zone: 'full', align: 'left', size: 'm', color: 'white' },
    { field: 'files', zone: 'right', align: 'right', size: 'm', color: 'white' },
  ],
};
const TYPES = [
  { value: 'SUPPLIER', label: 'Поставщик' },
  { value: 'MANUFACTURER', label: 'Производитель' },
  { value: 'DISTRIBUTOR', label: 'Дистрибьютор' },
  { value: 'MARKETPLACE', label: 'Маркетплейс' },
  { value: 'STORE', label: 'Магазин' },
  { value: 'OTHER', label: 'Другое' },
];
const kindLabel = kind => TYPES.find(row => row.value === kind)?.label || 'Другое';
const money = amount => amount == null ? '—'
  : Number(amount).toLocaleString('ru-RU', { maximumFractionDigits: 2 }).replaceAll('\u00a0', ' ') + ' ₽';
const urlId = value => encodeURIComponent(String(value || ''));
const supplierAvailability = value => value === true ? 'Есть у поставщика'
  : value === false ? 'Нет у поставщика' : 'Наличие не указано';
const errText = (error, fallback = 'Не удалось загрузить данные') => error instanceof Error ? error.message : fallback;
function message(payload, status) {
  const server = Array.isArray(payload?.message) ? payload.message.join('; ') : payload?.message;
  return typeof server === 'string' && server.trim() ? server : 'Ошибка сервера (HTTP ' + status + ')';
}

async function json(path = '', { method = 'GET', body } = {}) {
  const token = getAuthToken();
  const response = await apiRequest(PATH + path, {
    method,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const value = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(message(value, response.status));
  if (getAuthToken() !== token) throw new Error('Сеанс изменился. Откройте раздел повторно.');
  if (String(method).toUpperCase() !== 'GET') {
    const state = currentCompanyCache();
    state.rows = null;
    state.at = 0;
    state.generation++;
    sharedCatalogCache.clear();
    invalidateInventoryNavigationCache();
  }
  return value;
}
async function loadCompanies({ force = false } = {}) {
  const state = currentCompanyCache();
  if (!force && Array.isArray(state.rows) && Date.now() - state.at < COMPANY_CACHE_MS)
    return state.rows;
  if (!force && state.inFlight) return state.inFlight;
  const token = state.token;
  const generation = state.generation;
  const promise = json();
  if (!force) state.inFlight = promise;
  try {
    const rows = await promise;
    if (getAuthToken() === token) {
      // A new account or a write may have invalidated the original state.
      if (companyCache === state && state.generation === generation) {
        state.rows = Array.isArray(rows) ? rows : [];
        state.at = Date.now();
      }
    }
    if (getAuthToken() !== token || companyCache !== state) throw new Error('Сеанс изменился.');
    return rows;
  } finally {
    if (state.inFlight === promise) state.inFlight = null;
  }
}
const orderCompanyName=value=>String(value||'').trim().replace(/\s+/g,' ').toLocaleLowerCase('ru-RU');
export async function loadInventoryOrderCompanies(){return loadCompanies({force:true});}
// Create a counterparty only from an explicitly entered supplier name, never
// from a legacy order on read. Verify the persisted company before saving.
export async function ensureInventoryOrderSupplier(value){
  const name=String(value||'').trim();
  if(!name||name.length>160)throw Error('Укажите название контрагента (до 160 символов).');
  const matches=rows=>rows.filter(row=>orderCompanyName(row.name)===orderCompanyName(name));
  let found=matches(await loadCompanies({force:true}));
  if(found.length>1)throw Error('Есть несколько контрагентов с таким названием. Уточните название.');
  if(found.length===1)return found[0];
  const created=await json('',{method:'POST',body:{name,kind:'SUPPLIER'}});
  found=matches(await loadCompanies({force:true}));
  if(found.length!==1||!created?.id||String(found[0].id)!==String(created.id))
    throw Error('Создание контрагента не подтверждено. Проверьте карточку перед повтором.');
  return found[0];
}
// Reuse the authenticated counterparty catalog for purchase order selection.
export async function loadInventoryOrderSupplierNames() {
  const companies=await loadCompanies();
  return [...new Set(companies.map(company=>String(company.name||'').trim()).filter(Boolean))]
    .sort((a,b)=>a.localeCompare(b,'ru'));
}
async function importExcel(action, file, fields = {}) {
  const token = getAuthToken();
  const data = new FormData();
  data.append('file', file);
  Object.entries(fields).forEach(([key, value]) => {
    if (value != null && String(value) !== '') data.append(key, String(value));
  });
  const response = await apiRequest(PATH + '/import' + action, {
    method: 'POST', body: data, timeoutMs: 90000,
  });
  const value = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(message(value, response.status));
  if (getAuthToken() !== token) throw new Error('Сеанс изменился.');
  const state = currentCompanyCache();
  state.rows = null;
  state.at = 0;
  state.generation++;
  sharedCatalogCache.clear();
  invalidateInventoryNavigationCache();
  return value;
}
async function download(path, filename) {
  const response = await apiRequest(PATH + path, { timeoutMs: 35000 });
  if (!response.ok) throw new Error('Не удалось скачать файл (HTTP ' + response.status + ')');
  const blob = await response.blob();
  const address = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = address; anchor.download = filename;
  document.body.appendChild(anchor); anchor.click(); anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(address), 1500);
}

function companyDiscountOptions(value) {
  const options=[{value:'',label:'Без скидки'},...Array.from({length:100},(_,i)=>({value:String(i+1),label:(i+1)+'%'}))];
  if(value!==''&&!options.some(option=>option.value===value)){
    const index=options.findIndex(option=>option.value!==''&&Number(option.value)>Number(value));
    options.splice(index<0?options.length:index,0,{value,label:value.replace('.',',')+'%'});
  }
  return options;
}

const COUNTERPARTY_LINKS='counterparty-links';
const COUNTERPARTY_TELEGRAM_TYPE='Telegram';
const stringList=value=>Array.isArray(value)?value.filter(item=>typeof item==='string'&&item.trim()):[];
const storedLinks=company=>Array.isArray(company.extraLinks)?company.extraLinks.filter(link=>link?.type&&link?.url):[];

function companyContactFields(company,multiple){
  if(!multiple)return field({label:'Телефон',name:'phone',value:company.phone||'',type:'tel'})+
    field({label:'Email',name:'email',value:company.email||'',type:'email'})+
    field({label:'Сайт',name:'website',value:company.website||''});
  const savedLinks=storedLinks(company);
  return repeatedField({ label:'Телефон', name:'companyPhones', values:[company.phone,...stringList(company.extraPhones)].filter(Boolean), type:'tel', addInHeader:true })+
    repeatedField({ label:'Telegram', name:'companyTelegrams', values:savedLinks.filter(link=>link.type===COUNTERPARTY_TELEGRAM_TYPE).map(link=>link.url), addInHeader:true })+
    repeatedField({ label:'Email', name:'companyEmails', values:[company.email,...stringList(company.extraEmails)].filter(Boolean), type:'email', addInHeader:true })+
    links({ links:[...(company.website?[{type:'Сайт',url:company.website}]:[]),...savedLinks.filter(link=>link.type!==COUNTERPARTY_TELEGRAM_TYPE)],
      name:COUNTERPARTY_LINKS, label:'Ссылки', compact:true, addInHeader:true });
}

function collectCompanyForm(form,multiple){
  const data=new FormData(form);
  const input=Object.fromEntries(['name','kind','contactName','note','discountPercent','phone','email','website']
    .map(key=>[key,String(data.get(key)??'').trim()]));
  if(!multiple)return input;
  const [phone='',...extraPhones]=collectRepeatedField(form,'companyPhones');
  const [email='',...extraEmails]=collectRepeatedField(form,'companyEmails');
  const extraLinks=collectLinks(form,COUNTERPARTY_LINKS);
  const primarySite=extraLinks.findIndex(link=>link.type==='Сайт');
  const website=primarySite<0?'':extraLinks.splice(primarySite,1)[0].url;
  extraLinks.push(...collectRepeatedField(form,'companyTelegrams').map(url=>({type:COUNTERPARTY_TELEGRAM_TYPE,url})));
  return {...input,phone,email,website,extraPhones,extraEmails,extraLinks};
}

function companyForm(company = {},multiple=false) {
  company = company || {};
  const discount=company.discountPercent==null?'':String(Number(company.discountPercent));
  const companyData = `<div class="form-grid">
    ${field({ label: 'Наименование', name: 'name', value: company.name || '', required: true })}
    ${select({ label: 'Тип контрагента', name: 'kind', value: company.kind || 'SUPPLIER', options: TYPES })}
    ${select({ label: 'Скидка по договору', name: 'discountPercent', value: discount, options: companyDiscountOptions(discount), searchable: true, placeholder: 'Без скидки' })}
    ${textareaField({ label: 'Примечание', name: 'note', value: company.note || '', rows: 3 })}
  </div>`;
  const contacts = `<div class="form-grid">
    ${field({ label: 'Контактное лицо', name: 'contactName', value: company.contactName || '' })}
    ${companyContactFields(company,multiple)}
  </div>`;
  return `<form class="form-grid" data-counterparty-form>
    <div class="v2-profile-data-grid">
      ${v2Section('Данные компании', companyData)}
      ${v2Section('Контактные данные', contacts)}
    </div>
    <p class="form-error" data-counterparty-error role="alert"></p>
    ${actionBlock(button('Применить', { type: 'submit', data: 'data-counterparty-apply' }))}
  </form>`;
}
// Check all eight fields from the existing editor against a fresh Core GET.
function counterpartyFieldMismatch(input, stored) {
  if (!stored || typeof stored !== 'object') return 'контрагент';
  const fields = [
    ['name', 'Наименование'], ['kind', 'Тип контрагента'], ['contactName', 'Контактное лицо'],
    ['phone', 'Телефон'], ['email', 'Email'], ['website', 'Сайт'],
    ['note', 'Примечание'],
  ];
  for (const [key, label] of fields) {
    if (Object.hasOwn(input,key) && String(input[key] ?? '').trim() !== String(stored[key] ?? '').trim()) return label;
  }
  for(const [key,label] of [['extraPhones','Телефон'],['extraEmails','Email'],['extraLinks','Telegram и ссылки']]){
    if(!Object.hasOwn(input,key))continue;
    const value=stored[key];
    if(!Array.isArray(value)||JSON.stringify(input[key])!==JSON.stringify(key==='extraLinks'
      ? value.map(link=>({type:link?.type,url:link?.url})) : value))return label;
  }
  const expected = input.discountPercent;
  const actual = stored.discountPercent == null ? null : Number(stored.discountPercent);
  if (Object.hasOwn(input,'discountPercent') && expected !== actual) return 'Скидка по договору';
  return '';
}

export function openInventoryCounterpartyCreation(onSaved){return openCompanyEditor(null,onSaved);}

let companyFormSequence=0;
async function openCompanyEditor(company, onSaved) {
  const token=getAuthToken();
  const multiple=Array.isArray(company?.extraPhones)||
    await json('/contact-fields').then(result=>result?.multiple===true,()=>false);
  if(token!==getAuthToken())return null;
  const layer = mountModal(document.body, modal(companyForm(company,multiple), {
    title: 'Контрагент', variant: 'q', surface: 'app',
  }));
  const form = layer?.querySelector('[data-counterparty-form]');
  const save = form?.querySelector('[data-counterparty-apply]');
  if(!form||!save)return layer;
  // Keep the native form associated with the existing Q header action at both widths.
  const actions=save.closest('.modal-actions');
  if(!form.id){do {form.id='counterparty-form-'+(++companyFormSequence);} while(form.ownerDocument.getElementById(form.id)!==form);}
  save.setAttribute('form',form.id);
  moveDesktopQTool(save,{actionBelowTitle:true});
  if(multiple){initRepeatedFields(form);initLinks(form);}
  const snapshot=()=>JSON.stringify(collectCompanyForm(form,multiple));
  const initialInput=collectCompanyForm(form,multiple);
  const initial=JSON.stringify(initialInput);
  let busy=false;
  const syncAction=()=>{
    const changed=snapshot()!==initial;
    save.hidden=!changed;
    if(actions)actions.hidden=!changed;
    save.disabled=busy;
  };
  const scheduleAction=()=>queueMicrotask(syncAction);
  form.addEventListener('input',scheduleAction);
  form.addEventListener('change',scheduleAction);
  syncAction();
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if(busy||snapshot()===initial)return;
    const error = form.querySelector('[data-counterparty-error]');
    const input = collectCompanyForm(form,multiple);
    if (!String(input.name || '').trim()) { error.textContent = 'Укажите название'; return; }
    const rawDiscount = String(input.discountPercent ?? '').trim();
    const discount = rawDiscount === '' ? null : Number(rawDiscount.replace(',', '.'));
    if (discount !== null && (!Number.isFinite(discount) || discount < 0 || discount > 100)) {
      error.textContent = 'Скидка должна быть от 0 до 100%.';
      return;
    }
    input.discountPercent = discount;
    const limits={phone:100,email:254,website:500};
    const exceedsLimit=Object.entries(limits).some(([key,max])=>input[key].length>max)
      || input.extraPhones?.some(value=>value.length>limits.phone)
      || input.extraEmails?.some(value=>value.length>limits.email)
      || input.extraLinks?.some(link=>link.url.length>limits.website);
    if(exceedsLimit){error.textContent='Слишком длинный телефон, email или ссылка.';return;}
    const baseline={...initialInput,discountPercent:company?.discountPercent==null?null:Number(company.discountPercent)};
    const body=company?.id?Object.fromEntries(Object.entries(input).filter(([key,value])=>
      JSON.stringify(value)!==JSON.stringify(baseline[key]))):input;
    busy = true;
    save.disabled = true;
    let created = null;
    try {
      const updated = await json(company?.id ? '/' + urlId(company.id) : '', {
        method: company?.id ? 'PUT' : 'POST', body,
      });
      if (!company?.id) created = updated;
      // Verify the persisted Core row, never fill missing confirmation from the old company.
      const id = String(company?.id || updated?.id || '');
      if (!id || String(updated?.id || '') !== id)
        throw new Error('Core не подтвердил идентификатор контрагента.');
      const stored = (await json()).find(row => String(row.id) === id);
      const mismatch = counterpartyFieldMismatch(body, stored);
      if (mismatch) throw new Error('Core не сохранил поле «' + mismatch + '». Изменения не подтверждены.');
      layer.v2Close?.();
      onSaved?.(stored);
    } catch (cause) {
      if (created?.id) {
        // Creation cannot be safely retried: the entity already exists in Core.
        layer.v2Close?.();
        onSaved?.(created);
        openNotice({ title: 'Сохранение не подтверждено',
          message: 'Контрагент создан, но сохранение всех полей не подтверждено. ' +
            errText(cause) + ' Не создавайте его повторно.' });
      } else {
        error.textContent = errText(cause);
      }
    } finally { busy = false; syncAction(); }
  });
  return layer;
}

// Stock can start with a supplier catalog without first creating a local item.
// Reuses the same supplier catalog/row Q as the existing association flow.
// Intake is not the supplier's full assortment. Core's confirmed status is required.
function stockIntakeBrandMatches(row,manufacturer=''){
  return !manufacturer||(catalogStockManufacturer(row)||'Без производителя')===manufacturer;
}
function stockIntakeAvailableRows(company,rows,statuses,stock,manufacturer=''){
  const norm=supplierMatchKey;
  const linked=new Set(),skus=new Set(),barcodes=new Set();
  for(const item of stock){
    for(const offer of item.supplierOffers||[])if(String(offer.counterpartyId)===String(company.id)&&offer.catalogItemId)linked.add(String(offer.catalogItemId));
    for(const pair of stockIdentifierPairs(item)){
      if(norm(pair.sku))skus.add(norm(pair.sku));
      if(norm(pair.barcode))barcodes.add(norm(pair.barcode));
    }
  }
  return rows.filter(row=>stockIntakeBrandMatches(row,manufacturer)&&statuses.get(String(row.id))?.status==='unlinked'&&
    !linked.has(String(row.id))&&!(norm(row.supplierSku)&&skus.has(norm(row.supplierSku)))&&!(norm(row.barcode)&&barcodes.has(norm(row.barcode))));
}
async function stockIntakeStatuses(company){
  const response=await json('/'+urlId(company.id)+'/catalog/link-status');
  if(!Array.isArray(response?.statuses))throw Error('Связи каталога не подтверждены.');
  return new Map(response.statuses.map(row=>[String(row.catalogItemId),row]));
}
async function requireNewStockIntakeRow(company,row){
  await loadInventory();
  const statuses=await stockIntakeStatuses(company);
  if(!stockIntakeAvailableRows(company,[row],statuses,getInventoryItems()).length)
    throw Error('Позиция уже добавлена или требует сверки связи. Обновите каталог.');
}
export async function openSupplierCatalogCreation(onSaved = () => {}, onManual = null, {manufacturer=''} = {}) {
  let companies;
  try { companies = await loadCompanies(); await loadInventory({preferRecent:true}); }
  catch (error) {
    openNotice({ title: 'Контрагенты', message: errText(error) });
    return;
  }
  const suppliers = Array.isArray(companies)?companies:[];
  const layer = mountModal(document.body, modal(
    '<div data-stock-intake-status>'+emptyState('Ассортимент','Загружаем…')+'</div>'+
    v2ZBodySections(suppliers.map((company,index) =>
      '<section hidden data-stock-supplier-section="'+index+'">' +
      v2ZBodySections([
        entityCardStack([entityVisualCard({
          appearance: counterpartyCardAppearance(), fields: counterpartyCardFields(company),
          interactive: false,
        })]),
        '<div data-stock-supplier-brands></div>',
      ]) + '</section>'
    )) +
    (onManual ? actionBlock(button('Своя позиция', {
      variant: 'secondary', data: 'data-stock-create-manual' })) : ''),
    { title: 'Контрагенты', variant: 'q', surface: 'app' },
  ));
  if (!layer) return;
  layer.querySelector('[data-stock-create-manual]')?.addEventListener('click', () => {
    layer.v2Close?.();
    onManual?.();
  });
  const session=currentCompanyCache(),token=getAuthToken();
  const current=()=>layer.isConnected&&currentCompanyCache()===session&&getAuthToken()===token;
  let found=0,failed=0;
  const loadSection=async (company,index)=>{
    const section=layer.querySelector('[data-stock-supplier-section="'+index+'"]');
    const host=section?.querySelector('[data-stock-supplier-brands]');
    if(!host||!current())return;
    try {
      const entries=(await supplierCatalogRows(company)).filter(row=>stockIntakeBrandMatches(row,manufacturer));
      if(!entries.length||!current())return;
      const statuses=await stockIntakeStatuses(company);
      if(!current())return;
      found++;section.hidden=false;
      const refresh=()=>{
        if(!current())return;
        const available=stockIntakeAvailableRows(company,entries,statuses,getInventoryItems(),manufacturer);
        const brands=catalogBrands(available);
        host.innerHTML=available.length?catalogGroupsMarkup(brands):emptyState('Нет новых позиций','Все позиции добавлены или требуют сверки связи.');
        for(const node of host.querySelectorAll('[data-company-brand]'))node.addEventListener('click',()=>{
          const brand=node.dataset.companyBrand;
          const fresh=stockIntakeAvailableRows(company,entries,statuses,getInventoryItems(),manufacturer);
          const categories=catalogBrands(fresh).get(brand);
          if(categories)openStockSupplierBrand(company,brand,categories,()=>{refresh();onSaved();},{knownStatuses:statuses,intakeOnly:true});
          else refresh();
        });
      };
      refresh();
    } catch(error) {
      if(current())failed++;
    }
  };
  for(let offset=0;offset<suppliers.length&&current();offset+=3)
    await Promise.all(suppliers.slice(offset,offset+3).map((company,i)=>loadSection(company,offset+i)));
  if(current()){
    const status=layer.querySelector('[data-stock-intake-status]');
    status.innerHTML=failed?emptyState('Каталоги проверены не полностью','Не удалось загрузить каталог или связи: '+failed+'. Откройте раздел повторно.'):
      found?'':emptyState('Контрагенты',manufacturer?'Нет каталогов этого производителя.':'Нет загруженных каталогов.');
    status.hidden=Boolean(found&&!failed);
  }
}

// Desktop catalog uses the same native inventory table and disclosure rows as
// Stock. Preserve the supplier price, availability and link status information.
function stockSupplierOrderQuantity(raw) {
  const value=String(raw??'').trim();
  if(!value||value==='0')return 0;
  const n=Number(value);
  return /^\d+$/.test(value)&&Number.isSafeInteger(n)&&n>=1&&n<=100000?n:NaN;
}
function stockSupplierLineTotal(row,company,quantity) {
  const price=supplierEffectivePrice(row,company);
  return quantity>0&&price!=null&&Number.isFinite(price)&&price>=0
    ?Math.round((price*quantity+Number.EPSILON)*100)/100:null;
}
const STOCK_SUPPLIER_COLUMNS = [
  ['shortName','Краткое название',true],
  ['code','Код',true],
  ['name','Название поставщика',false],
  ['sku','Артикул',true],
  ['barcode','Штрихкод',true],
  ['unit','Единица',true],
  ['packageQuantity','Упаковка',true],
  ['availability','Наличие',true],
  ['price','Цена',true],
  ['balance','Остаток',true],
  ['thresholds','Минимальный / Критический',true],
  ['quantity','Заказ',true],
  ['total','Сумма',true],
  ['note','Примечание поставщика',false],
];
function stockSupplierColumnState(saved={}){
  const state=Object.fromEntries(STOCK_SUPPLIER_COLUMNS.map(([key,_label,defaultValue])=>[key,saved[key]??(key==='barcode'?saved.sku:key==='packageQuantity'?saved.unit:undefined)??defaultValue]));
  if(!state.shortName&&!state.name)state.shortName=true;
  return state;
}
const STOCK_SUPPLIER_LINK_INDICATORS={
  linked:{color:'#37B24D',label:'Позиция связана с карточкой склада'},
  matched:{color:'#F6D32D',label:'Найдено совпадение артикула; связь не подтверждена'},
  unlinked:{color:'#A8AAAC',label:'Связь или однозначное совпадение артикула не найдены'},
};
function stockSupplierIndicator(id,linked,matched){
  const state=STOCK_SUPPLIER_LINK_INDICATORS[linked.has(id)?'linked':matched.has(id)?'matched':'unlinked'];
  return '<span class="stock-supplier-link-indicator" title="'+escapeHtml(state.label)+'" aria-label="'+escapeHtml(state.label)+'" style="color:'+state.color+'">●</span>';
}
// Catalog changes are independent of stock creation and supplier links.
function stockSupplierCatalogPatchValue(key,raw){
  if(key==='supplierAvailable')return raw===true||raw==='true';
  if(key==='listPrice'){const v=String(raw??'').trim();if(!v)return null;const n=Number(v.replace(',','.'));if(!Number.isFinite(n)||n<0||n>1e9)throw Error('Проверьте цену.');return Math.round((n+Number.EPSILON)*100)/100;}
  if(key==='packageQuantity'){
    const value=String(raw??'').trim();
    if(!value)return null;
    const n=Number(value.replace(',','.'));
    if(!Number.isFinite(n)||n<=0||n>1e9)throw Error('Проверьте количество в упаковке.');
    return n;
  }
  return String(raw??'').trim();
}
function stockSupplierCatalogPatchMatches(key,actual,expected){
  return key==='supplierAvailable'?actual===expected:['packageQuantity','listPrice'].includes(key)?(actual==null?expected==null:expected!=null&&Number(actual)===Number(expected)):String(actual??'').trim()===String(expected??'').trim();
}
async function saveStockSupplierCatalogEdits(company,catalogEdits,byId){
  const token=getAuthToken();
  const links=[...catalogEdits].filter(([,edit])=>Object.hasOwn(edit,'code')).map(([rowId,edit])=>({rowId,code:String(edit.code||'').trim()}));
  if(links.some(link=>!link.code))throw Error('Выберите существующий код складской позиции.');
  const patches=[...catalogEdits].map(([id,edit])=>[id,Object.fromEntries(Object.entries(edit).filter(([key])=>key!=='code').map(([key,value])=>[key,stockSupplierCatalogPatchValue(key,value)]))]).filter(([,patch])=>Object.keys(patch).length);
  // Persist the latest supplier article first; link the actual edited data.
  for(const [id,patch] of patches){
    if(token!==getAuthToken())throw Error('Сеанс изменился.');
    const saved=await json('/'+urlId(company.id)+'/catalog/'+urlId(id),{method:'PUT',body:patch});
    if(String(saved?.id)!==id||!Object.entries(patch).every(([key,value])=>Object.hasOwn(saved,key)&&stockSupplierCatalogPatchMatches(key,saved[key],value)))throw Error('Сохранение изменений каталога не подтверждено: '+(byId.get(id)?.name||id));
    Object.assign(byId.get(id),saved);
    const edit=catalogEdits.get(id);
    for(const key of Object.keys(patch))delete edit[key];
    if(!Object.keys(edit).length)catalogEdits.delete(id);
  }
  const linkedRows=[];
  for(let offset=0;offset<links.length;offset+=100){
    if(token!==getAuthToken())throw Error('Сеанс изменился.');
    const batch=links.slice(offset,offset+100);
    const response=await json('/'+urlId(company.id)+'/catalog/link-codes',{method:'POST',body:{links:batch}});
    if(response?.links?.length!==batch.length||batch.some(link=>!response.links.some(saved=>saved.rowId===link.rowId&&saved.code===link.code&&saved.offerId)))throw Error('Сервер не подтвердил связи по кодам.');
    for(const saved of response.links){
      linkedRows.push(saved);const edit=catalogEdits.get(saved.rowId);
      delete edit.code;
      if(!Object.keys(edit).length)catalogEdits.delete(saved.rowId);
    }
  }
  return linkedRows;
}
function stockSupplierTable(company,categories,selected,linked,matched,statuses,quantities,columns,catalogEdits=new Map(),readOnly=false,editing=false) {
  const rows=[...categories.values()].flat();
  const stock=new Map(getInventoryItems().map(item=>[String(item.itemId),item]));
  const names=new Map([...stock].map(([id,item])=>[id,item.name]));
  const stockLabels=row=>inventoryPurchaseStockLabels(statuses.get(String(row.id))?.status==='linked'?stock.get(String(statuses.get(String(row.id)).itemId)):null);
  const stockFor=row=>stock.get(String(statuses.get(String(row.id))?.itemId||matched.get(String(row.id))));
  const linkedFor=row=>statuses.get(String(row.id))?.status==='linked'?statuses.get(String(row.id)):null;
  const shortName=row=>linkedFor(row)?stockFor(row)?.name||linkedFor(row).shortName||'—':row.shortName||row.name||'—';
  const codeFor=row=>linkedFor(row)?String(stockFor(row)?.code??linkedFor(row).code??''):'';
  const linkLabel=row=>[stockFor(row)?.manufacturer,codeFor(row),shortName(row)].filter(Boolean).join(' · ');
  const editValue=(row,key,fallback)=>Object.hasOwn(catalogEdits.get(String(row.id))||{},key)?catalogEdits.get(String(row.id))[key]:fallback;
  const isDirty=(row,key)=>Object.hasOwn(catalogEdits.get(String(row.id))||{},key);
  const value=raw=>escapeHtml(raw==null||raw===''?'—':String(raw));
  const codeSelector=row=>{
    const current=String(editValue(row,'code',codeFor(row))??'');
    // Only the current value is embedded in each table cell. The shared picker
    // receives the full existing stock list on opening, not once per row.
    return '<div class="stock-inline-cell">'+select({name:'stockSupplierCode-'+row.id,value:current,options:[{value:current,label:current||'—'}],searchable:true,allowCustom:false,placeholder:'Код или название',pickerTitle:'Код',aria:'Код привязки: '+row.name,data:editorData(row,'code','code')})+'</div>';
  };
  const confirmedName=row=>linkedFor(row)?shortName(row):'—';
  const draftName=row=>isDirty(row,'code')?[...stock.values()].find(item=>String(item.code||'')===String(editValue(row,'code','')))?.name||'—':confirmedName(row);
  const stack=(...lines)=>'<div class="stock-supplier-cell-stack">'+lines.map(line=>'<span>'+line+'</span>').join('')+'</div>';
  const editorData=(row,key,attr)=>'data-stock-supplier-edit="'+escapeHtml(key)+'" data-stock-supplier-row="'+escapeHtml(row.id)+'" data-stock-supplier-'+attr+'="'+escapeHtml(row.id)+'"'+(isDirty(row,key)?' data-stock-supplier-name-dirty':'');
  const input=(row,key,attr,original,extra={})=>'<div class="stock-inline-cell">'+field({name:'stockSupplier-'+key+'-'+row.id,value:editValue(row,key,original)??'',autocomplete:'off',...extra,data:editorData(row,key,attr)})+'</div>';
  const unitInput=row=>{
    const current=String(editValue(row,'unit',row.unit??'')),options=[{value:'',label:'—'},{value:'шт.',label:'шт.'},{value:'уп.',label:'уп.'}];
    if(current&&!options.some(option=>option.value===current))options.push({value:current,label:current});
    return '<div class="stock-inline-cell">'+select({name:'stockSupplierUnit-'+row.id,value:current,options,aria:'Единица: '+row.name,data:editorData(row,'unit','unit')})+'</div>';
  };
  const indicator=row=>linkedFor(row)?.itemId&&!editing&&!readOnly?'<button type="button" class="stock-supplier-linked-indicator" data-company-linked-stock="'+escapeHtml(row.id)+'" title="'+escapeHtml(linkLabel(row))+'" aria-label="'+escapeHtml('Открыть остатки: '+linkLabel(row))+'">'+stockSupplierIndicator(String(row.id),linked,matched)+'</button>':stockSupplierIndicator(String(row.id),linked,matched);
  const nameCell=(row,label,interactive)=>'<div class="stock-supplier-name" title="'+escapeHtml([label,row.supplierNote].filter(Boolean).join(' · '))+'">'+(interactive&&!columns.sku&&!columns.barcode?indicator(row)+' ':'')+(interactive?inventoryRowButton(label,'data-company-product',row.id):value(label))+'</div>';
  const price=row=>value(money(row));
  const selection={key:'select',label:'',narrow:true,header:()=>compactCheck({checked:rows.length>0&&rows.every(row=>selected.has(String(row.id))),aria:'Выбрать все отфильтрованные позиции',data:'data-stock-supplier-select-all'}),render:row=>compactCheck({checked:selected.has(String(row.id)),aria:'Выбрать позицию '+row.name,data:'data-company-product-check="'+escapeHtml(row.id)+'"'})};
  if(editing&&!readOnly)return inventoryTable(rows,[selection,...[
    {key:'code',label:'Код',render:codeSelector},
    {key:'shortName',label:'Краткое название',render:row=>'<span data-stock-supplier-stock-name title="'+escapeHtml(draftName(row))+'">'+value(draftName(row))+'</span>'},
    {key:'name',label:'Название поставщика',render:row=>input(row,'name','supplier-name',row.name)},
    {key:'sku',label:'Артикул',render:row=>input(row,'supplierSku','sku',row.supplierSku)},
    {key:'barcode',label:'Штрихкод',render:row=>input(row,'barcode','barcode',row.barcode)},
    {key:'unit',label:'Единица',render:unitInput},
    {key:'packageQuantity',label:'Упаковка',render:row=>input(row,'packageQuantity','pack',row.packageQuantity,{type:'number',min:'0.001',max:'1000000000',step:'any',inputmode:'decimal'})},
    {key:'availability',label:'Наличие',render:row=>compactCheck({checked:editValue(row,'supplierAvailable',row.supplierAvailable)===true,aria:'Наличие: '+row.name,data:editorData(row,'supplierAvailable','available')})},
    {key:'price',label:'Цена',render:row=>input(row,'listPrice','price',row.listPrice,{type:'number',min:'0',max:'1000000000',step:'0.01',inputmode:'decimal'})},
    {key:'note',label:'Примечание',render:row=>input(row,'supplierNote','note',row.supplierNote)},
  ].filter(column=>columns[column.key])],'Каталог');
  return inventoryTable(rows,[selection,
    ...(columns.code?[{key:'code',label:'Код',render:row=>value(codeFor(row))}]:[]),
    ...(columns.shortName?[{key:'shortName',label:'Краткое\nназвание',render:row=>linkedFor(row)?.itemId&&!readOnly?'<div class="stock-supplier-name" title="'+escapeHtml(linkLabel(row))+'">'+(!columns.sku&&!columns.barcode?indicator(row)+' ':'')+inventoryRowButton(shortName(row),'data-company-linked-stock',row.id)+'</div>':nameCell(row,shortName(row),false)}]:[]),
    ...(columns.name?[{key:'name',label:'Название\nпоставщика',render:row=>nameCell(row,row.name||'—',!columns.shortName)}]:[]),
    ...(columns.sku||columns.barcode?[{key:'sku',label:[columns.sku?'Артикул':'',columns.barcode?'Штрихкод':''].filter(Boolean).join('\n'),render:row=>stack(...[...(columns.sku?[indicator(row)+' '+value(row.supplierSku)]:[]),...(columns.barcode?[(columns.sku?'':indicator(row)+' ')+value(row.barcode)]:[])])}]:[]),
    ...(columns.unit||columns.packageQuantity?[{key:'unit',label:[columns.unit?'Ед.':'',columns.packageQuantity?'Упак.':''].filter(Boolean).join('\n'),render:row=>stack(...[...(columns.unit?[value(row.unit)]:[]),...(columns.packageQuantity?[value(row.packageQuantity)]:[])])}]:[]),
    ...(columns.availability?[{key:'availability',label:'Наличие',render:row=>row.supplierAvailable===true?'Да':row.supplierAvailable===false?'Нет':'—'}]:[]),
    ...(columns.price?[{key:'price',label:'Цена',render:row=>stack(price(row.listPrice),'<span class="stock-supplier-calculated-price">'+price(supplierEffectivePrice(row,company))+'</span>')}]:[]),
    ...(columns.balance?[{key:'balance',label:'Остаток',render:row=>value(stockLabels(row).balance)}]:[]),
    ...(columns.thresholds?[{key:'thresholds',label:'Минимальный / Критический',header:()=>'<span class="inventory-threshold-stack"><strong>Мин.</strong><span>Крит.</span></span>',render:row=>{const labels=stockLabels(row);return '<span class="inventory-threshold-stack"><strong>'+value(labels.target)+'</strong><span>'+value(labels.minimum)+'</span></span>';}}]:[]),
    ...(columns.quantity?[{key:'quantity',label:'Заказ',render:row=>field({name:'stockSupplierQuantity-'+String(row.id),type:'number',min:'0',max:'100000',step:'1',inputmode:'numeric',value:quantities.get(String(row.id))??'',data:'data-stock-supplier-quantity="'+escapeHtml(row.id)+'" aria-label="'+escapeHtml('Количество: '+row.name)+'"'})}]:[]),
    ...(columns.total?[{key:'total',label:'Сумма',render:row=>'<span data-stock-supplier-line-total="'+escapeHtml(row.id)+'">'+price(stockSupplierLineTotal(row,company,stockSupplierOrderQuantity(quantities.get(String(row.id)))))+'</span>'}]:[]),
    ...(columns.note?[{key:'note',label:'Примечание',render:row=>nameCell(row,row.supplierNote||'—',false)}]:[]),
  ],'Каталог');
}
function openStockSupplierInfo(anchor){
  const rows=[['Серый',STOCK_SUPPLIER_LINK_INDICATORS.unlinked],['Жёлтый',STOCK_SUPPLIER_LINK_INDICATORS.matched],['Зелёный',STOCK_SUPPLIER_LINK_INDICATORS.linked]];
  mountModal(anchor,modal(
    '<div class="stock-supplier-info-content"><p><strong>Связь со складом</strong></p>'+
    rows.map(([name,state])=>'<p><span style="color:'+state.color+'">●</span> <strong>'+name+'</strong> — '+escapeHtml(state.label)+'.</p>').join('')+
    '<p>Цвет показывает связь с карточкой склада, а не количество товара в остатках.</p>'+
    '<p><strong>Столбцы</strong></p><p>В редакторе код выбирается из существующих складских позиций. Краткое название отображается из Остатков и не редактируется в каталоге. «Сохранить» применяет изменения реквизитов поставщика и выбранные связи без добавления складских позиций.</p>'+
    '<p><strong>Единицы</strong></p><p>Единица и количество внутри упаковки необязательны. При создании складской карточки без единицы применяется «шт.»; неизвестный номинал не подставляется. Складские операции используют свои проверки.</p>'+
    '<p><strong>Заказ</strong></p><p>Количество можно заполнить заранее. Галочка включает позицию в текущий заказ. При снятии галочки количество остаётся черновиком. После подтверждения заказа очищаются только заказанные позиции. Остальные количества сохраняются в этом браузере.</p></div>',
    {title:'Информация',variant:'x',surface:'app'}));
}

// Drafts contain only catalog row IDs and quantities, never supplier prices,
// names, credentials or selection. Storage is isolated by authenticated profile.
function stockSupplierDraftKey(companyId,brand){
  const profile=getProfile(),id=profile.platformAccountId||profile.id;
  return id?'professional.inventory.supplier-draft.v1:'+JSON.stringify([String(id),String(companyId),String(brand)]):'';
}
function stockSupplierDraft(cache,companyId,brand,rows,storageKey=''){
  const drafts=cache.stockSupplierDrafts ||= new Map();
  const key=JSON.stringify([String(companyId),String(brand)]);
  let draft=drafts.get(key);
  if(!draft){
    draft=new Map();
    if(storageKey)try{
      const stored=JSON.parse(localStorage.getItem(storageKey)||'[]');
      if(Array.isArray(stored))for(const pair of stored){
        if(Array.isArray(pair)&&pair.length===2&&typeof pair[0]==='string'&&stockSupplierOrderQuantity(pair[1])>0)draft.set(pair[0],String(pair[1]));
      }
    }catch{}
    drafts.set(key,draft);
  }
  const valid=new Set(rows.map(row=>String(row.id)));
  for(const id of draft.keys())if(!valid.has(id))draft.delete(id);
  return draft;
}
function stockSupplierPersistDraft(key,quantities){
  if(!key)return;
  try{
    const valid=[...quantities].filter(([,value])=>stockSupplierOrderQuantity(value)>0);
    if(valid.length)localStorage.setItem(key,JSON.stringify(valid));else localStorage.removeItem(key);
  }catch{}
}
function stockSupplierSetQuantity(quantities,selected,id,raw){
  const value=String(raw??'');
  if(value===''||value==='0')quantities.delete(id);
  else{quantities.set(id,value);selected.add(id);}
}
function stockSupplierClearSubmitted(quantities,selected,ids){
  for(const id of ids){selected.delete(id);quantities.delete(id);}
}

// Desktop intake uses confirmed catalog links and the existing purchase-order
// owner. A new card starts with zero physical balance; receipt remains a
// separate operation. Never infer a different supplier or a pack conversion.
function stockSupplierUnit(raw) {
  const unit=String(raw||'').trim().toLocaleLowerCase('ru-RU').replace(/\.$/,'');
  if(['шт','штука','штук','штуки','pcs','pc','piece','pieces'].includes(unit))return 'шт.';
  if(['уп','упак','упаковка','упаковок','pack','package'].includes(unit))return 'уп.';
  if(['г','гр','грамм','граммы','g','gr'].includes(unit))return 'г';
  if(['мл','ml'].includes(unit))return 'мл';
  return '';
}
function catalogStockManufacturer(row){
  // The manufacturer in stock must be the same known name shown in the catalog.
  return String(row.brand??'').trim()||String(row.manufacturer??'').trim();
}
function catalogStockDefaults(row){
  return {name:row.shortName||row.name,catalogName:row.name,manufacturer:catalogStockManufacturer(row),
    sku:row.supplierSku||'',barcode:row.barcode||'',receiptUnit:stockSupplierUnit(row.unit)||'шт.',
    packageQuantity:row.packageQuantity??null};
}
async function applyStockSupplierSelection(company,rows,quantities,pending,onProgress,onOrderAttempt,nameEdits=new Map(),orderOptions={}) {
  const token=getAuthToken();
  const ensureSession=()=>{if(getAuthToken()!==token)throw new Error('Сеанс изменился. Откройте каталог повторно.');};
  await loadInventory();ensureSession();
  const response=await json('/'+urlId(company.id)+'/catalog/link-status');
  if(!Array.isArray(response.statuses))throw new Error('Связи каталога не подтверждены.');
  const statuses=new Map(response.statuses.map(row=>[String(row.catalogItemId),row]));
  const stock=getInventoryItems(),norm=supplierMatchKey;
  if(orderOptions.intakeOnly&&stockIntakeAvailableRows(company,rows,statuses,stock).length!==rows.length)throw Error('Позиция уже добавлена или требует сверки связи. Обновите каталог.');
  const usedNames=new Set();
  const plans=rows.map(row=>{
    const id=String(row.id),status=statuses.get(id),quantity=stockSupplierOrderQuantity(quantities.get(id));
    if(!status||status.status==='conflict')throw new Error('Проверьте связь позиции: '+row.name);
    const sku=norm(row.supplierSku),barcode=norm(row.barcode);
    const matches=stock.filter(item=>stockIdentifierPairs(item).some(pair=>(sku&&norm(pair.sku)===sku)||(barcode&&norm(pair.barcode)===barcode)));
    let item=['linked','matched'].includes(status.status)?stock.find(entry=>String(entry.itemId)===String(status.itemId)):null;
    if(!item&&pending.has(id))item=stock.find(entry=>String(entry.itemId)===pending.get(id));
    if(!item&&(status.status!=='unlinked'||matches.length))throw new Error('Уточните карточку склада для '+row.name);
    const unit=stockSupplierUnit(row.unit),size=Number(row.packageQuantity);
    const hasSize=Number.isFinite(size)&&size>0;
    const edit=nameEdits.get(id);
    if(edit&&String(edit.itemId||'')!==String(item?.itemId||'')&&!(pending.has(id)&&pending.get(id)===String(item?.itemId||'')))
      throw new Error('Связь позиции изменилась. Откройте каталог повторно: '+row.name);
    const name=String(edit?.name??(item?.name||row.shortName||row.name||'')).trim();
    if(!name)throw new Error('Укажите краткое название: '+row.name);
    if(!item||edit){
      const key=norm(name);
      if(usedNames.has(key)||stock.some(entry=>String(entry.itemId)!==String(item?.itemId||'')&&norm(entry.name)===key))throw new Error('Название уже используется: '+name);
      usedNames.add(key);
    }
    const price=orderOptions.prices?.has(id)?orderOptions.prices.get(id):supplierEffectivePrice(row,company);
    if(quantity>0){
      if(price==null||!Number.isFinite(price)||price<0||price>100000000)throw new Error('Укажите цену закупки: '+row.name);
      if(item){
        const offer=item.supplierOffers?.find(entry=>String(entry.counterpartyId)===String(company.id)&&String(entry.catalogItemId)===id);
        const offered=Number(offer?.unitsPerOffer??(hasSize?size:0));
        const stockSize=Number(item.packageQuantity);
        if(offered>0&&stockSize>0&&Math.abs(offered-stockSize)>0.000001)
          throw new Error('Упаковка поставщика отличается от складской: '+row.name);
        if(unit&&stockSupplierUnit(item.unit)!==unit&&!(unit==='уп.'&&stockSupplierUnit(item.unit)==='шт.'&&hasSize&&stockSize===size))
          throw new Error('Уточните единицы заказа: '+row.name);
      }
    }
    return {row,id,item,name,unit,size:hasSize?size:null,quantity,price,linked:status.status==='linked'};
  });
  const lines=[];
  for(const plan of plans){
    ensureSession();
    let item=plan.item;
    if(!item){
      const itemId=pending.get(plan.id)||crypto.randomUUID();
      pending.set(plan.id,itemId);
      const receiptUnit=plan.unit||'шт.',pack=receiptUnit==='уп.';
      await createInventoryItem({...catalogStockDefaults(plan.row),itemId,name:plan.name,unit:pack&&plan.size?'шт.':receiptUnit,receiptUnit,packageQuantity:plan.size,quantity:0});
      ensureSession();
      item=getInventoryItems().find(entry=>String(entry.itemId)===itemId);
      if(!item)throw new Error('Карточка не подтверждена: '+plan.name);
    }
    if(!plan.linked){
      item=await confirmSupplierCatalogLink(company,plan.row,item.itemId,plan.unit==='уп.'?plan.size:null);
      ensureSession();
    }
    if(String(item.name||'')!==plan.name&&nameEdits.has(plan.id)){
      await updateInventoryItem(item.itemId,{name:plan.name});ensureSession();
      item=getInventoryItems().find(entry=>String(entry.itemId)===String(item.itemId));
      if(!item||String(item.name||'')!==plan.name)throw new Error('Краткое название не сохранилось: '+plan.name);
    }
    const offer=item.supplierOffers?.find(entry=>String(entry.counterpartyId)===String(company.id)&&String(entry.catalogItemId)===plan.id);
    if(!offer?.offerId)throw new Error('Связь не подтверждена: '+plan.row.name);
    onProgress(plan.id,item.itemId);
    if(plan.quantity>0)lines.push({itemId:item.itemId,offerId:offer.offerId,packages:plan.quantity,packPrice:plan.price});
  }
  if(lines.length){
    ensureSession();
    const previous=new Set(getInventoryOrders().map(order=>String(order.orderId)));
    onOrderAttempt();
    await createInventoryPurchaseOrder({supplier:company.name,note:orderOptions.note||'',lines});
    ensureSession();
    const created=getInventoryOrders().filter(order=>!previous.has(String(order.orderId)));
    const same=order=>String(order.supplier||'')===String(company.name||'')&&order.lines?.length===lines.length&&lines.every(line=>order.lines.some(saved=>String(saved.itemId)===String(line.itemId)&&String(saved.offerId)===String(line.offerId)&&Number(saved.packages)===line.packages&&Math.abs(Number(saved.packPrice)-line.packPrice)<0.011));
    const verified=created.filter(same);
    if(verified.length!==1)throw new Error('Создание заказа не подтверждено полностью. Проверьте раздел «Заказы» перед повтором.');
    return verified[0].orderId;
  }
}

function groupStockSupplierTable(host,categories,selected,expanded) {
  const body=host.querySelector('tbody');
  if(!body)return;
  const doc=body.ownerDocument, width=host.querySelector('thead tr').cells.length;
  const byId=new Map([...body.querySelectorAll('[data-company-product-check]')].map(input=>[String(input.dataset.companyProductCheck),input.closest('tr')]));
  const fragment=doc.createDocumentFragment(), named=[...categories.keys()].filter(Boolean).length;
  body.classList.add('list-entries');
  for(const [category,rows] of categories){
    const ids=rows.map(row=>String(row.id)), leaves=ids.map(id=>byId.get(id)).filter(Boolean);
    if(category){
      const tr=doc.createElement('tr');tr.dataset.tableGroupLevel='group';
      const check=doc.createElement('td');check.dataset.tableColumn='select';
      check.innerHTML=compactCheck({checked:ids.every(id=>selected.has(id)),aria:'Выбрать все позиции группы '+category,data:'data-company-category-check="'+escapeHtml(category)+'"'});
      const heading=doc.createElement('td');heading.colSpan=Math.max(1,width-2);
      const details=doc.createElement('details');details.className='dds-table-disclosure';
      details.open=expanded.has(category)?expanded.get(category):named===1;
      const summary=doc.createElement('summary');summary.className='inventory-editor-summary';summary.textContent=category;
      details.append(summary);heading.append(details);
      const count=doc.createElement('td');count.dataset.stockGroupCount='';count.textContent=ids.length+' поз.';
      tr.append(check,heading);
      if(width>2)tr.append(count);else summary.textContent=category+' · '+ids.length+' поз.';
      fragment.append(tr);
      const sync=()=>{for(const leaf of leaves)leaf.hidden=!details.open;};
      details.addEventListener('toggle',()=>{expanded.set(category,details.open);sync();});sync();
    }
    for(const leaf of leaves)fragment.append(leaf);
  }
  body.append(fragment);
}

// Company-wide catalog: one table, manufacturer and category disclosure.
function companyCatalogCategories(entries) {
  const result=new Map();
  for(const [brand,categories] of catalogBrands(entries))
    for(const [category,rows] of categories)result.set(JSON.stringify([brand,category]),rows);
  return result;
}
function companyCatalogCategoryLabel(key) {
  if(!key)return '';
  const [brand,category]=JSON.parse(key);
  return [brand,category].filter(Boolean).join(' / ');
}
// Company catalog uses the same semantic hierarchy as Desktop order Q.
const companyCatalogLevels=(category=true,type=true)=>[
  {id:'manufacturer',legacyField:'manufacturer'},
  ...(category?[{id:'category',legacyField:'category'}]:[]),
  ...(type?[{id:'productType',legacyField:'productType'}]:[]),
];
const companyCatalogLevel=criterion=>({manufacturer:'system',category:'group',productType:'value'})[criterion.legacyField];
function groupCompanyCatalogTable(host,rows,selected,expanded,category=true,type=true) {
  const items=rows.map(row=>({...row,itemId:String(row.id),manufacturer:catalogStockManufacturer(row)||'Без производителя',category:String(row.category||'').trim(),productType:String(row.productType||'').trim()}));
  return applyInventoryTableHierarchy(host,items,companyCatalogLevels(category,type),expanded,selected,{
    rowSelector:'[data-company-product-check]',rowId:input=>input.dataset.companyProductCheck,
    groupAttribute:'data-company-hierarchy-check',openAll:true,levelFor:companyCatalogLevel,
  });
}
const STOCK_SUPPLIER_SORT_OPTIONS = [
  {value:'source',label:'По порядку'},
  {value:'name-asc',label:'Название А—Я'},
  {value:'name-desc',label:'Название Я—А'},
  {value:'sku-asc',label:'Артикул А—Я'},
  {value:'sku-desc',label:'Артикул Я—А'},
  {value:'price-asc',label:'Цена: по возрастанию'},
  {value:'price-desc',label:'Цена: по убыванию'},
  {value:'purchase-asc',label:'Закупочная цена: по возрастанию'},
  {value:'purchase-desc',label:'Закупочная цена: по убыванию'},
];
const stockSupplierPresent=value=>value!=null&&String(value).trim()!=='';
function stockSupplierMatchesFilters(row,category,filters,linked,matched,company){
  const id=String(row.id);
  if(filters.category&&category!==filters.category)return false;
  const availability=row.supplierAvailable===true?'yes':row.supplierAvailable===false?'no':'unknown';
  if(filters.availability&&availability!==filters.availability)return false;
  const link=linked.has(id)?'linked':matched.has(id)?'matched':'unlinked';
  if(filters.link&&link!==filters.link)return false;
  const fields={sku:row.supplierSku,barcode:row.barcode,unit:row.unit,packageQuantity:row.packageQuantity,price:row.listPrice,purchase:supplierEffectivePrice(row,company),note:row.supplierNote};
  return Object.entries(fields).every(([key,value])=>!filters[key]||
    (filters[key]==='filled'?stockSupplierPresent(value):!stockSupplierPresent(value)));
}
function stockSupplierSortRows(rows,sort,nameFor,company){
  if(sort==='source')return rows.slice();
  const [key,direction]=sort.split('-'),sign=direction==='desc'?-1:1;
  const value=row=>key==='name'?nameFor(row):key==='sku'?row.supplierSku:key==='price'?row.listPrice:supplierEffectivePrice(row,company);
  const number=key==='price'||key==='purchase';
  return rows.slice().sort((a,b)=>{
    const av=value(a),bv=value(b);
    const ap=stockSupplierPresent(av)&&(!number||Number.isFinite(Number(av)));
    const bp=stockSupplierPresent(bv)&&(!number||Number.isFinite(Number(bv)));
    if(ap!==bp)return ap?-1:1;
    if(!ap)return 0;
    return sign*(number?Number(av)-Number(bv):String(av).localeCompare(String(bv),'ru',{numeric:true,sensitivity:'base'}));
  });
}
function stockSupplierVisibleCategories(categories,{needle='',filters={},sort='source',grouped=true,nameFor,company,linked,matched,neededIds=null,statuses=new Map()}){
  const result=new Map();
  for(const [category,rows] of categories){
    const visible=rows.filter(row=>{
      const searchable=[row.name,row.shortName,nameFor(row),statuses.get(String(row.id))?.code,row.supplierSku,row.barcode,row.brand,row.manufacturer,row.category,row.productType,category];
      if(neededIds&&(statuses.get(String(row.id))?.status!=='linked'||!neededIds.has(String(statuses.get(String(row.id)).itemId))))return false;
      return (!needle||searchable.some(value=>String(value||'').toLocaleLowerCase('ru-RU').includes(needle)))&&stockSupplierMatchesFilters(row,category,filters,linked,matched,company);
    });
    if(visible.length)result.set(category,stockSupplierSortRows(visible,sort,nameFor,company));
  }
  if(grouped)return result;
  const flat=stockSupplierSortRows([...result.values()].flat(),sort,nameFor,company);
  return flat.length?new Map([['',flat]]):new Map();
}
function stockSupplierFilterFields(categories,state,companyWide=false){
  const all={value:'',label:'Все'};
  const presence=[all,{value:'filled',label:'Заполнено'},{value:'empty',label:'Не заполнено'}];
  const fieldFor=(label,name,options)=>select({label,name,value:state[name],options});
  return '<div class="form-grid">'+
    fieldFor('Потребность','demand',[all,{value:'target',label:'К заказу'},{value:'minimum',label:'Критический остаток'}])+
    fieldFor('Наличие','availability',[all,{value:'yes',label:'Да'},{value:'no',label:'Нет'},{value:'unknown',label:'Не указано'}])+
    fieldFor('Группа','category',[all,...[...categories.keys()].filter(Boolean).map(value=>({value,label:companyWide?companyCatalogCategoryLabel(value):value}))])+
    fieldFor('Связь со складом','link',[all,{value:'linked',label:'Связано'},{value:'matched',label:'Совпадение артикула'},{value:'unlinked',label:'Не связано'}])+
    [['Артикул','sku'],['Штрихкод','barcode'],['Единица','unit'],['В упаковке','packageQuantity'],['Цена','price'],['Закупочная цена','purchase'],['Примечание','note']].map(([label,name])=>fieldFor(label,name,presence)).join('')+'</div>';
}

function openStockSupplierBrand(company,brand,categories,onLinked,{zLayer=null,zHost=null,openProfile=null,openHidden=null,openUpload=null,knownStatuses=null,onReload=null,hiddenCatalog=false,intakeOnly=false}={}) {
  const companyWide=Boolean(zLayer||hiddenCatalog);
  const allRows=[...categories.values()].flat();
  const byId=new Map(allRows.map(row=>[String(row.id),row]));
  const selected=new Set(),expanded=new Map(),pending=new Map(),catalogEdits=new Map();
  const cache=currentCompanyCache();
  const columns=hiddenCatalog?{...stockSupplierColumnState(cache.stockSupplierColumns),quantity:false,total:false}:(cache.stockSupplierColumns=stockSupplierColumnState(cache.stockSupplierColumns));
  let quantities=new Map(),editingNames=false,editorColumns=null,editControl=null,saveNamesControl=null;
  const stockItems=getInventoryItems(), matched=findCatalogMatches(allRows,stockItems);
  const linked=new Set(),statuses=new Map();
  for(const item of stockItems)for(const offer of Array.isArray(item.supplierOffers)?item.supplierOffers:[]){
    if(String(offer.counterpartyId||'')!==String(company.id)||!offer.catalogItemId)continue;
    const id=String(offer.catalogItemId);linked.add(id);statuses.set(id,{status:'linked',itemId:item.itemId});
  }
  if(knownStatuses)for(const [id,status] of knownStatuses){statuses.set(id,status);linked.delete(id);matched.delete(id);if(status.status==='linked')linked.add(id);if(status.status==='matched'&&status.itemId)matched.set(id,String(status.itemId));}
  const selectionButton=button(hiddenCatalog?'Восстановить':'Остатки',{variant:companyWide?'secondary':'primary',data:'data-stock-supplier-create-selected'});
  const content='<div data-stock-supplier-products></div>'+
    '<output data-stock-supplier-count aria-label="Количество выбранных позиций" aria-live="polite" hidden>0</output>'+
    '<p class="form-error" data-stock-supplier-error role="alert" hidden></p>'+
    (zLayer?'':actionBlock(selectionButton,{className:'inventory-counterparty-selection-actions'}));
  const layer=zLayer||mountModal(document.body,modal(content,{title:brand,variant:'q',surface:'app',className:'stock-supplier-catalog-q'}));
  if(zLayer&&zHost){zHost.innerHTML=content;layer.classList.add('stock-supplier-catalog-z');}

  if(!layer)return;
  const desktop=inventoryDesktop(layer);
  const draftScope=zLayer?'__company_catalog__':brand;
  const draftKey=desktop?stockSupplierDraftKey(company.id,draftScope):'';
  if(desktop&&!hiddenCatalog)quantities=stockSupplierDraft(cache,company.id,draftScope,allRows,draftKey);
  const host=layer.querySelector('[data-stock-supplier-products]');
  if(desktop)bindDesktopTableEnter(host,{
    enabled:()=>!busy&&!orderUncertain,
    fieldKey:input=>input.dataset.stockSupplierEdit||(input.hasAttribute('data-stock-supplier-quantity')?'quantity':undefined),
  });
  // Capture before the shared document-level selector opener.
  if(desktop)host.addEventListener('click',event=>{
    const trigger=event.target.closest('button[data-stock-supplier-code]');
    if(!trigger||trigger.disabled)return;
    const id=String(trigger.dataset.stockSupplierCode);
    const current=statuses.get(id)?.status==='linked'?String(getInventoryItems().find(item=>String(item.itemId)===String(statuses.get(id)?.itemId))?.code||''):'';
    const options=getInventoryItems().filter(item=>String(item.code??'').trim()).map(item=>({value:String(item.code),label:String(item.code),displayLabel:String(item.code),meta:[item.name,item.manufacturer,item.sku,item.barcode].filter(Boolean).join(' · ')}));
    options.sort((a,b)=>a.label.localeCompare(b.label,'ru',{numeric:true}));
    if(!current)options.unshift({value:'',label:'—',displayLabel:'—',meta:'Без выбора'});
    trigger.dataset.options=JSON.stringify(options);
  },true);
  const actions=zLayer?null:layer.querySelector('.inventory-counterparty-selection-actions');
  let create=zLayer?null:layer.querySelector('[data-stock-supplier-create-selected]');
  const count=layer.querySelector('[data-stock-supplier-count]');
  let search=null,visibleCategories=categories,busy=false,orderUncertain=false,groupMembership=new Map(),groupCategories=true,groupTypes=true;
  let filters={demand:'',availability:'',category:'',link:'',sku:'',barcode:'',unit:'',packageQuantity:'',price:'',purchase:'',note:''},sort='source',grouped=true;
  const errorHost=layer.querySelector('[data-stock-supplier-error]');
  let totalHost=null;
  if(desktop){
    if(zLayer)setV2ZHeaderRows(layer,[],{desktopTitle:company.name});
    const header=layer.querySelector(zLayer?'[data-v2-z-header-content]':'[data-v2-q-header-content]');
    if(header){
      const title=header.querySelector('.v2-q-title');
      if(title&&!companyWide){
        title.insertAdjacentHTML('beforeend',compactButton({kind:'info',data:'data-stock-supplier-info title="Информация" aria-haspopup="dialog"',aria:'Информация'}));
        title.querySelector('[data-stock-supplier-info]')?.addEventListener('click',event=>openStockSupplierInfo(event.currentTarget));
      }
      const toolbar=header.ownerDocument.createElement('div');
      toolbar.className='people-desktop-tools';
      toolbar.setAttribute('data-v2-layer-gesture-ignore','');
      toolbar.innerHTML=(zLayer?'':compactButton({kind:'columns',data:'data-stock-supplier-view title="Столбцы таблицы" aria-haspopup="dialog"',aria:'Столбцы таблицы'}))+
        field({name:'stockSupplierSearch',type:'search',autocomplete:'off',placeholder:'Поиск',data:'aria-label="Поиск по наименованию, артикулу или группе"'})+
        '<div class="people-desktop-actions people-desktop-query-tools">'+
        compactButton({kind:'filter',data:'data-stock-supplier-filter title="Фильтр" aria-haspopup="dialog" aria-pressed="false"',aria:'Фильтр'})+
        compactButton({kind:'sort',data:'data-stock-supplier-sort title="Сортировка" aria-haspopup="dialog" aria-pressed="false"',aria:'Сортировка'})+'</div>';
      toolbar.querySelector('.field > span:empty')?.remove();
      search=toolbar.querySelector('[name="stockSupplierSearch"]');
      const right=header.ownerDocument.createElement('div');
      right.className='people-desktop-actions people-desktop-actions--right';
      if(zLayer){
        right.innerHTML=button(BULK_ICON,{variant:'secondary',className:'people-desktop-icon',data:'data-company-catalog-name-editor title="Редактор" aria-pressed="false"',aria:'Редактор'})+button('Заказ',{data:'data-stock-supplier-create-selected hidden'})+
          button(DATA_EXCHANGE_ICON,{variant:'secondary',className:'people-desktop-icon',data:'data-company-upload title="Обмен данными" aria-haspopup="dialog"',aria:'Обмен данными'})+
          compactButton({kind:'hidden',data:'data-company-hidden title="Скрытые позиции"',aria:'Скрытые позиции'})+
          compactButton({kind:'profile',data:'data-company-profile title="Профиль контрагента"',aria:'Профиль контрагента'});
        editControl=right.querySelector('[data-company-catalog-name-editor]');
        create=right.querySelector('[data-stock-supplier-create-selected]');
        editControl?.addEventListener('click',event=>{if(busy||orderUncertain)return;if(editingNames){if(catalogEdits.size)return;editingNames=false;selected.clear();errorHost.hidden=true;render();return;}openColumns(event.currentTarget,true);});
        right.querySelector('[data-company-profile]')?.addEventListener('click',()=>openProfile?.());
        right.querySelector('[data-company-hidden]')?.addEventListener('click',()=>openHidden?.());
        right.querySelector('[data-company-upload]')?.addEventListener('click',event=>{if(!busy&&!orderUncertain)openUpload?.(event.currentTarget);});

      }
      if(actions){right.prepend(actions);actions.style.margin='0';}
      toolbar.append(right);header.append(toolbar);
      const totals=header.ownerDocument.createElement('div');
      totals.className='ui-table-totals';
      totals.innerHTML='<output data-stock-supplier-total aria-label="Сумма заказа" aria-live="polite"></output>';
      totalHost=totals.querySelector('[data-stock-supplier-total]');
      if(hiddenCatalog)totalHost.hidden=true;
      totals.prepend(count);
      host.before(totals);
      toolbar.querySelector('[data-stock-supplier-filter]')?.addEventListener('click',event=>{
        inventoryDesktopFilter(event.currentTarget,filters,state=>stockSupplierFilterFields(categories,state,companyWide),value=>{filters=value;render();});
      });
      toolbar.querySelector('[data-stock-supplier-sort]')?.addEventListener('click',event=>{
        const anchor=event.currentTarget;
        inventoryDesktopSort(anchor,STOCK_SUPPLIER_SORT_OPTIONS,sort,value=>{sort=value;render();},{
          items:companyWide?[{label:'По группам',checked:groupCategories},{label:'По значениям',checked:groupTypes}]:[{label:'По группам',checked:grouped}],
          onChange:(index,checked)=>{if(companyWide){if(index===0)groupCategories=checked;else groupTypes=checked;}else grouped=checked;render();}
        });
      });
      function openColumns(anchor,canEdit=false){
        const previousView={...columns};
        if(canEdit)prepareInlineEditorAnchor(anchor);
        const popup=mountModal(anchor,modal('<div class="sort-grouping-options">'+STOCK_SUPPLIER_COLUMNS.filter(([key])=>!hiddenCatalog||!['quantity','total'].includes(key)).map(([key,label])=>compactCheck({label,checked:columns[key],data:'data-stock-supplier-column="'+key+'"'})).join('')+'</div>'+(canEdit?inlineEditorMenuFooter():''),{variant:'x',title:canEdit?'Редактор':'Столбцы',surface:'app',className:'people-action-popup people-sort-popup'}));
        popup?.querySelectorAll('[data-stock-supplier-column]').forEach(input=>input.addEventListener('change',()=>{
          const key=input.dataset.stockSupplierColumn;
          if((key==='shortName'||key==='name')&&!input.checked&&!columns[key==='name'?'shortName':'name']){input.checked=true;return;}
          columns[key]=input.checked;render();
        }));
        if(canEdit)bindInlineEditorEnter(popup,layer=>{if(busy||orderUncertain)return;editorColumns={...columns};Object.assign(columns,previousView);editingNames=true;selected.clear();errorHost.hidden=true;layer.v2Close?.();render();});
      }
      toolbar.querySelector('[data-stock-supplier-view]')?.addEventListener('click',event=>openColumns(event.currentTarget));
      if(zLayer){
        host.insertAdjacentHTML('beforeend',button('Сохранить',{data:'data-company-catalog-name-save data-inline-editor-save hidden'}));
        saveNamesControl=mountInlineSave(host,{bulkLabel:'Применить',bulkVariant:'primary',onBulk:anchor=>editingNames?openBulkDraft(anchor):openViewApply(anchor)});
        saveNamesControl?.addEventListener('click',()=>void saveNames());
      }
    }
  }
  const confirmHide=()=>{
    const rows=allRows.filter(row=>selected.has(String(row.id)));
    if(!rows.length||busy||orderUncertain)return;
              const confirm=mountModal(document.body,modal('<p>Скрыть '+rows.length+' позиций? Их можно восстановить через «Скрытые».</p>'+
                '<p class="form-error" data-company-exclude-error role="alert"></p>'+
                actionBlock(button('Скрыть',{data:'data-company-exclude-apply'})),
                {title:'Подтверждение скрытия',variant:'x',xRole:'action',surface:'app'}));
              const submit=confirm?.querySelector('[data-company-exclude-apply]');
              submit?.addEventListener('click',async()=>{
                submit.disabled=true;
                try{
                  await json('/'+urlId(company.id)+'/catalog/selection',{method:'POST',body:{rowIds:rows.map(row=>String(row.id)),excluded:true}});
                  confirm.v2Close?.();selected.clear();onLinked?.();onReload?.();
                }catch(error){confirm.querySelector('[data-company-exclude-error]').textContent=errText(error);submit.disabled=false;}
              });

  };
  const openViewApply=anchor=>{
          if(busy||orderUncertain||editingNames||!selected.size)return;
          const eye=compactButton({kind:'hidden'}).match(/<svg[\s\S]*?<\/svg>/)?.[0]||'';
          const popup=mountModal(anchor,modal('<div class="people-action-menu">'+
            button(STORAGE_ADD_ICON+'<span>Остатки</span>',{variant:'secondary',data:'data-company-catalog-choice="stock"'})+
            button(eye+'<span>Скрыть</span>',{variant:'secondary',data:'data-company-catalog-choice="hide"'})+'</div>',{variant:'x',title:'Применить',surface:'app',xRole:'action',className:'people-action-popup'}));
          popup?.querySelectorAll('[data-company-catalog-choice]').forEach(control=>control.addEventListener('click',()=>{
            popup.v2Close?.();
            if(control.dataset.companyCatalogChoice==='hide')confirmHide();
            else void applySelection(false);
          }));
  };
  const openBulkDraft=anchor=>{
    if(!editingNames||busy||orderUncertain||!selected.size)return;
    const dropdown=(name,label,options)=>'<label class="field"><span>'+label+'</span><select class="ui-select__control" name="'+name+'">'+options.map(([value,text])=>'<option value="'+escapeHtml(value)+'">'+escapeHtml(text)+'</option>').join('')+'</select></label>';
    const popup=mountModal(anchor,modal('<form class="compact-form" data-catalog-bulk-form>'+
      dropdown('catalogBulkField','Характеристика',[['','Выбрать'],['unit','Единица'],['supplierAvailable','Наличие'],['stock','Остатки']])+
      '<div data-catalog-bulk-value hidden></div>'+actionBlock(button('Применить',{type:'submit',disabled:true,data:'data-catalog-bulk-apply'}))+'</form>',{title:'Применить',variant:'x',surface:'app',xRole:'action',className:'people-action-popup catalog-bulk-popup'}));
    if(!popup)return;
    const form=popup.querySelector('[data-catalog-bulk-form]'),kind=form.elements.catalogBulkField,valueHost=form.querySelector('[data-catalog-bulk-value]'),submit=form.querySelector('[data-catalog-bulk-apply]');
    const renderValue=()=>{const key=kind.value;valueHost.hidden=!['unit','supplierAvailable'].includes(key);valueHost.innerHTML=key==='unit'?dropdown('catalogBulkValue','Значение',[['','Выбрать'],['шт.','шт.'],['уп.','уп.']]):key==='supplierAvailable'?dropdown('catalogBulkValue','Значение',[['','Выбрать'],['true','Да'],['false','Нет']]):'';submit.disabled=key!=='stock';};
    form.addEventListener('change',event=>{if(event.target===kind)renderValue();else submit.disabled=!form.elements.catalogBulkValue?.value;});renderValue();
    form.addEventListener('submit',async event=>{
      event.preventDefault();if(submit.disabled||busy||orderUncertain)return;
      const key=kind.value;
      if(key==='stock'){
        popup.v2Close?.();
        await applySelection(false,true);
        return;
      }
      const raw=form.elements.catalogBulkValue?.value;
      if(!['unit','supplierAvailable'].includes(key)||!raw)return;
      const value=key==='supplierAvailable'?raw==='true':raw;
      for(const id of selected){const row=byId.get(id);if(!row)continue;const patch={...(catalogEdits.get(id)||{})};if(stockSupplierCatalogPatchMatches(key,row[key],value))delete patch[key];else patch[key]=value;if(Object.keys(patch).length)catalogEdits.set(id,patch);else catalogEdits.delete(id);}
      selected.clear();popup.v2Close?.();render();
    });
  };
  const sync=()=>{
    if(editControl){editControl.hidden=false;editControl.disabled=busy||orderUncertain;editControl.setAttribute('aria-pressed',String(editingNames));}
    if(saveNamesControl){saveNamesControl.hidden=!editingNames||!catalogEdits.size;saveNamesControl.disabled=busy||orderUncertain;}
    syncInlineBulk(host,{visible:selected.size>0,busy:busy||orderUncertain});
    const all=host.querySelector('[data-stock-supplier-select-all]');
    if(all){
      const visible=[...visibleCategories.values()].flat();
      const chosen=visible.filter(row=>selected.has(String(row.id))).length;
      all.checked=visible.length>0&&chosen===visible.length;
      all.indeterminate=chosen>0&&chosen<visible.length;
      all.disabled=busy||orderUncertain||!visible.length;
    }
    host.querySelectorAll('[data-company-product-check]').forEach(input=>{input.checked=selected.has(String(input.dataset.companyProductCheck));});
    host.querySelectorAll('[data-company-category-check]').forEach(input=>{
      const rows=visibleCategories.get(input.dataset.companyCategoryCheck)||[];
      const count=rows.filter(row=>selected.has(String(row.id))).length;
      input.checked=rows.length>0&&count===rows.length;
      input.indeterminate=count>0&&count<rows.length;
    });
    if(actions){
      if(selected.size&&!editingNames)actions.removeAttribute('data-ui-action-hidden');
      else actions.setAttribute('data-ui-action-hidden','');
      if(desktop)actions.hidden=editingNames||!selected.size;
    }
    if(count){count.hidden=!desktop;count.textContent=companyWide?String([...visibleCategories.values()].flat().length)+' / '+selected.size:String(selected.size);}
    if(companyWide)host.querySelectorAll('[data-company-hierarchy-check]').forEach(input=>{const ids=groupMembership.get(input.dataset.companyHierarchyCheck)||[];const marked=ids.filter(id=>selected.has(id)).length;input.checked=ids.length>0&&marked===ids.length;input.indeterminate=marked>0&&marked<ids.length;input.disabled=busy||orderUncertain;});
    if(!desktop){if(create)create.textContent=hiddenCatalog?'Восстановить':'Остатки';return;}
    const ordering=[...selected].filter(id=>stockSupplierOrderQuantity(quantities.get(id))>0);
    const invalid=[...selected].some(id=>!Number.isFinite(stockSupplierOrderQuantity(quantities.get(id))));
    if(totalHost)totalHost.hidden=hiddenCatalog||editingNames;
    if(totalHost&&!hiddenCatalog&&!editingNames){
      const sums=ordering.map(id=>stockSupplierLineTotal(byId.get(id),company,stockSupplierOrderQuantity(quantities.get(id))));
      totalHost.textContent=sums.some(sum=>sum==null)?'—':money(Math.round(sums.reduce((a,b)=>a+b,0)*100)/100);
    }
    if(create){
      create.textContent=hiddenCatalog?'Восстановить':ordering.length?'Заказ':'Остатки';
      if(zLayer)create.hidden=editingNames||!ordering.length;
      create.disabled=busy||invalid||orderUncertain||!selected.size;
    }
    host.querySelectorAll('[data-stock-supplier-line-total]').forEach(node=>{
      const id=node.dataset.stockSupplierLineTotal;
      node.textContent=money(stockSupplierLineTotal(byId.get(id),company,stockSupplierOrderQuantity(quantities.get(id))));
    });
    host.querySelectorAll('[data-stock-supplier-quantity]').forEach(input=>{input.disabled=busy||orderUncertain||editingNames;});
    host.querySelectorAll('input[data-stock-supplier-edit],button[data-stock-supplier-edit]').forEach(input=>{input.disabled=busy||orderUncertain||!editingNames;});
    host.querySelectorAll('[data-company-product-check],[data-company-category-check],[data-company-hierarchy-check],[data-stock-supplier-select-all]').forEach(input=>{input.disabled=busy||orderUncertain;});
  };
  const render=()=>{
    const needle=String(search?.value||'').trim().toLocaleLowerCase('ru-RU');
    const names=new Map(getInventoryItems().map(item=>[String(item.itemId),item.name]));
    const originalNameFor=row=>names.get(String(statuses.get(String(row.id))?.itemId||matched.get(String(row.id))))||row.shortName||row.name||'';
    const nameFor=row=>catalogEdits.get(String(row.id))?.shortName??originalNameFor(row);
    const neededIds=filters.demand?new Set(inventoryOrderSuggestions(filters.demand).map(item=>String(item.itemId))):null;
    const available=intakeOnly?new Set(stockIntakeAvailableRows(company,allRows,statuses,getInventoryItems()).map(row=>String(row.id))):null;
    if(available)for(const id of selected)if(!available.has(id))selected.delete(id);
    const source=available?new Map([...categories].map(([key,rows])=>[key,rows.filter(row=>available.has(String(row.id)))]).filter(([,rows])=>rows.length)):categories;
    visibleCategories=desktop?stockSupplierVisibleCategories(source,{needle,filters,sort,grouped:companyWide||grouped,nameFor,company,linked,matched,neededIds,statuses}):source;
    const visible=[...visibleCategories.values()].flat();
    if(desktop){
      layer.querySelector('[data-stock-supplier-filter]')?.setAttribute('aria-pressed',String(Object.values(filters).some(Boolean)));
      layer.querySelector('[data-stock-supplier-sort]')?.setAttribute('aria-pressed',String(sort!=='source'||(companyWide?(!groupCategories||!groupTypes):!grouped)));
    }
    host.toggleAttribute('data-stock-supplier-editing',editingNames);
    // Width follows the selected columns, not the full editor schema.
    const activeColumns=editingNames?editorColumns||columns:columns;
    const editorWidths={code:160,shortName:180,name:320,sku:112,barcode:145,unit:100,packageQuantity:96,availability:76,price:84,note:160};
    host.style.setProperty('--catalog-editor-min-width',String(36+Object.entries(editorWidths).reduce((sum,[key,width])=>sum+(activeColumns[key]?width:0),0))+'px');
    host.innerHTML=visible.length?(desktop?stockSupplierTable(company,visibleCategories,selected,linked,matched,statuses,quantities,activeColumns,catalogEdits,hiddenCatalog,editingNames):
      catalogCategoryRowsMarkup(visibleCategories,selected,linked,matched,statuses)):emptyState(intakeOnly&&!source.size?'Нет новых позиций':hiddenCatalog&&!allRows.length?'Скрытых позиций нет':'Товары не найдены',intakeOnly&&!source.size?'Все позиции добавлены или требуют сверки связи.':hiddenCatalog&&!allRows.length?'':'Измените поиск или фильтры.');
    if(desktop){if(companyWide)groupMembership=groupCompanyCatalogTable(host,stockSupplierSortRows(visible,sort,nameFor,company),selected,expanded,groupCategories,groupTypes);else groupStockSupplierTable(host,visibleCategories,selected,expanded);}
    if(companyWide)host.querySelectorAll('[data-company-hierarchy-check]').forEach(input=>input.addEventListener('change',()=>{if(busy||orderUncertain)return;for(const id of groupMembership.get(input.dataset.companyHierarchyCheck)||[]){if(input.checked)selected.add(id);else selected.delete(id);}sync();}));
    host.querySelector('[data-stock-supplier-select-all]')?.addEventListener('change',event=>{
      if(busy||orderUncertain)return;
      const checked=event.currentTarget.checked;
      for(const row of [...visibleCategories.values()].flat()){
        const id=String(row.id);if(checked)selected.add(id);else selected.delete(id);
      }
      sync();
    });
    const recordCatalogEdit=(input,id,key)=>{
      if(busy||orderUncertain||!editingNames)return;
      const row=byId.get(id);if(!row)return;
      const patch={...(catalogEdits.get(id)||{})};
      const raw=key==='supplierAvailable'?input.checked:input.value;
      let value;
      try{value=stockSupplierCatalogPatchValue(key,raw);}
      catch{value=raw;}
      const original=key==='shortName'?originalNameFor(row):key==='code'?(statuses.get(id)?.status==='linked'?getInventoryItems().find(item=>String(item.itemId)===String(statuses.get(id)?.itemId))?.code:''):row[key];
      if(stockSupplierCatalogPatchMatches(key,original,value))delete patch[key];else patch[key]=value;
      if(Object.keys(patch).length)catalogEdits.set(id,patch);else catalogEdits.delete(id);
      input.toggleAttribute('data-stock-supplier-name-dirty',Object.hasOwn(patch,key));
      if(['unit','code'].includes(key))input.closest('.ui-select')?.querySelector('[data-ui-select-trigger]')?.toggleAttribute('data-stock-supplier-name-dirty',Object.hasOwn(patch,key));
       if(key==='code'){
         const nameCell=input.closest('tr')?.querySelector('[data-stock-supplier-stock-name]');
         const item=getInventoryItems().find(item=>value&&String(item.code??'')===value);
         if(nameCell){nameCell.textContent=item?.name||'—';nameCell.title=nameCell.textContent;}
       }
      sync();
    };
    host.querySelectorAll('input[data-stock-supplier-edit]').forEach(input=>{
      const key=input.dataset.stockSupplierEdit;
      input.addEventListener(['unit','code','supplierAvailable'].includes(key)?'change':'input',()=>recordCatalogEdit(input,String(input.dataset.stockSupplierRow),key));
    });
    host.querySelectorAll('[data-company-category-check]').forEach(input=>input.addEventListener('change',()=>{
      if(busy||orderUncertain)return;
      (visibleCategories.get(input.dataset.companyCategoryCheck)||[]).forEach(row=>{
        const id=String(row.id);if(input.checked)selected.add(id);else selected.delete(id);
      });if(desktop)render();else sync();
    }));
    host.querySelectorAll('[data-company-product-check]').forEach(input=>input.addEventListener('change',()=>{
      if(busy||orderUncertain)return;
      const id=String(input.dataset.companyProductCheck);if(input.checked)selected.add(id);else selected.delete(id);sync();
    }));
    if(desktop)host.querySelectorAll('[data-stock-supplier-quantity]').forEach(input=>input.addEventListener('input',()=>{
      if(busy||orderUncertain)return;
      const id=String(input.dataset.stockSupplierQuantity);
      stockSupplierSetQuantity(quantities,selected,id,input.value);
      stockSupplierPersistDraft(draftKey,quantities);sync();
    }));
    if(desktop&&!editingNames&&!hiddenCatalog)host.querySelectorAll('[data-company-linked-stock]').forEach(node=>node.addEventListener('click',async()=>{
      if(busy||orderUncertain)return;
      try{
        const rowId=String(node.dataset.companyLinkedStock);
        const response=await json('/'+urlId(company.id)+'/catalog/link-status');
        const status=response?.statuses?.find(entry=>String(entry.catalogItemId)===rowId);
        if(status?.status!=='linked'||!status.itemId)throw Error('Связь больше не действует. Обновите каталог.');
        invalidateInventoryNavigationCache();
        await loadInventory();
        const item=getInventoryItems().find(item=>String(item.itemId)===String(status?.itemId)&&item.supplierOffers?.some(offer=>String(offer.counterpartyId)===String(company.id)&&String(offer.catalogItemId)===rowId));
        if(!item)throw Error('Действующая складская позиция не найдена. Обновите каталог.');
        const [{openInventoryProductOverview},{openStockItemQEditor}]=await Promise.all([import('./product-overview.js'),import('./stock-item-editor.js')]);
        if(layer.isConnected)openInventoryProductOverview(item.itemId,{edit:(done,scope)=>openStockItemQEditor(item.itemId,{},done,scope),onChanged:()=>{onLinked?.();onReload?.();}});
      }catch(error){errorHost.hidden=false;errorHost.textContent=errText(error);}
    }));
    if(desktop)host.querySelectorAll('[data-company-product-check]').forEach(node=>{
      node.closest('tr')?.addEventListener('click',event=>{
        if(busy||orderUncertain||editingNames||event.target.closest('[data-table-column="select"],[data-table-column="quantity"],input,textarea,label,button'))return;
        const id=String(node.dataset.companyProductCheck);
        if(selected.has(id))selected.delete(id);
        else selected.add(id);sync();
      });
    });
    else host.querySelectorAll('[data-company-product]').forEach(node=>node.addEventListener('click',()=>{
      const row=byId.get(String(node.dataset.companyProduct));if(row)openCatalogRow(company,row,{itemId:statuses.get(String(row.id))?.itemId||'',onLinked:()=>{if(intakeOnly)render();onLinked?.();onReload?.();},intakeOnly});
    }));
    sync();
  };
  const saveNames=async()=>{
    if(!editingNames||!catalogEdits.size||busy||orderUncertain)return;
    busy=true;sync();errorHost.hidden=true;errorHost.textContent='';
    try{
      const savedLinks=await saveStockSupplierCatalogEdits(company,catalogEdits,byId);
      if(savedLinks.length){
        await loadInventory();
        for(const entry of savedLinks){linked.add(String(entry.rowId));statuses.set(String(entry.rowId),{status:'linked',itemId:entry.itemId,code:entry.code});}
      }else await loadInventory({preferRecent:true});
      onLinked?.();
      editingNames=false;selected.clear();
    }catch(error){errorHost.hidden=false;errorHost.textContent=errText(error);}
    finally{busy=false;if(layer.isConnected)render();}
  };
  const applySelection=async(order=true,fromEditor=false)=>{
    if(busy||orderUncertain||(editingNames&&!fromEditor))return;
    let rows=(intakeOnly?stockIntakeAvailableRows(company,allRows,statuses,getInventoryItems()):allRows).filter(row=>selected.has(String(row.id)));
    if(!rows.length)return;
    if(order&&!hiddenCatalog&&desktop&&rows.some(row=>stockSupplierOrderQuantity(quantities.get(String(row.id)))>0))rows=rows.filter(row=>stockSupplierOrderQuantity(quantities.get(String(row.id)))>0);
    if(hiddenCatalog){
      busy=true;sync();errorHost.hidden=true;errorHost.textContent='';
      try{
        await json('/'+urlId(company.id)+'/catalog/selection',{method:'POST',body:{rowIds:rows.map(row=>String(row.id)),excluded:false}});
        layer.v2Close?.();onLinked?.();onReload?.();
      }catch(error){errorHost.hidden=false;errorHost.textContent=errText(error);}
      finally{busy=false;if(layer.isConnected)sync();}
      return;
    }
    if(!desktop){void openSelectedCatalogCards(company,rows,()=>{selected.clear();if(intakeOnly)render();else sync();onLinked();},()=>'',{intakeOnly});return;}
    busy=true;errorHost.textContent='';errorHost.hidden=true;sync();
    let orderAttempt=false;
    try{
      // Commit only selected rows' pending edits before linking them; retain unrelated drafts.
      if(fromEditor){
        const selectedEdits=new Map([...catalogEdits].filter(([id])=>selected.has(id)));
        try{
          const savedLinks=await saveStockSupplierCatalogEdits(company,selectedEdits,byId);
          if(savedLinks.length){await loadInventory();for(const entry of savedLinks){linked.add(String(entry.rowId));statuses.set(String(entry.rowId),{status:'linked',itemId:entry.itemId,code:entry.code});}}
        }finally{for(const row of rows){const id=String(row.id);if(selectedEdits.has(id))catalogEdits.set(id,selectedEdits.get(id));else catalogEdits.delete(id);}}
      }
      await applyStockSupplierSelection(company,rows,order?new Map(quantities):new Map(),pending,(id,itemId)=>{
        linked.add(id);statuses.set(id,{status:'linked',itemId});
      },()=>{orderAttempt=true;},new Map(),{intakeOnly});
      if(order)stockSupplierClearSubmitted(quantities,selected,rows.map(row=>String(row.id)));else selected.clear();stockSupplierPersistDraft(draftKey,quantities);pending.clear();render();
      onLinked?.();
    }catch(error){
      errorHost.hidden=false;
      if(orderAttempt){orderUncertain=true;errorHost.textContent=errText(error)+' Проверьте «Заказы» перед повторным открытием.';}
      else errorHost.textContent=errText(error);
      onLinked?.();
    }finally{busy=false;if(layer.isConnected){if(fromEditor)render();else sync();}}
  };
  create?.addEventListener('click',()=>void applySelection(true));
  search?.addEventListener('input',render);
  render();
}

async function openCatalogRow(company, row, { itemId = '', onLinked = () => {}, intakeOnly=false } = {}) {
  try { await loadInventory({ preferRecent: true }); }
  catch (cause) { return openNotice({ title: 'Остатки', message: errText(cause) }); }
  const items = getInventoryItems().filter(item=>!intakeOnly||String(item.manufacturer||'').trim()===catalogStockManufacturer(row));
  const layer = mountModal(document.body, modal(`<div>
    <p><strong>${escapeHtml(row.name)}</strong></p>
    <p>${escapeHtml([row.manufacturer, row.supplierSku && 'Арт. ' + row.supplierSku].filter(Boolean).join(' · '))}</p>
    <p>Наличие: ${supplierAvailability(row.supplierAvailable)}</p>
    ${row.supplierNote ? '<p>' + escapeHtml(row.supplierNote) + '</p>' : ''}
    <p>Цена: ${money(row.listPrice)}</p>
    <p>Скидка: ${supplierDiscount(row, company)}</p>
    <p>Стоимость: ${money(supplierEffectivePrice(row, company))}</p>
    <p>РРЦ: ${money(row.retailPrice)}</p>
    ${select({ label: 'Код', name: 'itemId', value: itemId,
      options: [{ value: '', label: 'Выбрать складскую единицу' },
        ...items.map(item => ({ value: item.itemId, label: stockIdentityLabel(item) }))],
      searchable: true })}
    <div data-catalog-row-unit-fields hidden>
      ${field({ label: 'Единиц склада в предложении', name: 'unitsPerOffer',
        type: 'number', min: '0.001', step: 'any' })}
    </div>
    <p class="form-error" data-catalog-link-error role="alert"></p>
    ${actionBlock(button('Применить', { data: 'data-catalog-row-link' }) +
      (itemId ? '' : button('Новая карточка', { variant: 'secondary', data: 'data-catalog-new-item' })))}
  </div>`, { title: 'Подключить товар', variant: 'q', surface: 'app' }));
  if (!layer) return;
  const errorHost = layer.querySelector('[data-catalog-link-error]');
  const needsUnits = chosen => {
    const stock = getInventoryItems().find(entry => String(entry.itemId) === String(chosen));
    const unit = value => String(value || '').trim().toLocaleLowerCase('ru-RU').replace(/\.$/, '');
    return Boolean(row.unit && stock?.unit && unit(row.unit) !== unit(stock.unit));
  };
  const unitFields = layer.querySelector('[data-catalog-row-unit-fields]');
  const updateUnits = () => {
    unitFields.hidden = !needsUnits(layer.querySelector('[name="itemId"]')?.value);
  };
  layer.querySelector('[name="itemId"]')?.addEventListener('change', updateUnits);
  updateUnits();
  const link = async chosen => {
    const units = Number(layer.querySelector('[name="unitsPerOffer"]')?.value);
    const item=getInventoryItems().find(value=>String(value.itemId)===String(chosen));
    if(!item)throw Error('Карточка склада не найдена.');
    const response=await json('/' + urlId(company.id) + '/catalog/' + urlId(row.id) + '/link', {
      method: 'POST', body: { itemId: chosen,...(item.code?{code:item.code}:{}),
        ...(needsUnits(chosen)&&Number.isFinite(units)&&units>0 ? {unitsPerOffer:units} : {}) },
    });
    if(String(response?.itemId)!==String(chosen)||!response.offerId)throw Error('Связь не подтверждена сервером.');
    await loadInventory();
    layer.v2Close?.();
    onLinked?.();
    openNotice({ title: 'Поставщик', message: 'Товар связан с рабочей карточкой.' });
  };
  layer.querySelector('[data-catalog-row-link]')?.addEventListener('click', async event => {
    const itemIdValue = layer.querySelector('[name="itemId"]')?.value;
    if (!itemIdValue) { errorHost.textContent = 'Выберите рабочую карточку.'; return; }
    event.currentTarget.disabled = true;
    try { await link(itemIdValue); }
    catch (cause) { errorHost.textContent = errText(cause); event.currentTarget.disabled = false; }
  });
  layer.querySelector('[data-catalog-new-item]')?.addEventListener('click', async () => {
    if(intakeOnly){try{await requireNewStockIntakeRow(company,row);}catch(error){errorHost.textContent=errText(error);return;}}
    const before = new Set(getInventoryItems().map(value => value.itemId));
    const { openItemEditor } = await import('./inventory.js');
    openItemEditor(layer, '', {
      ...catalogStockDefaults(row),
    }, async createdId => {
      const resolved = createdId || getInventoryItems().find(value => !before.has(value.itemId))?.itemId;
      if (!resolved) { errorHost.textContent = 'Карточка создана, но её связь не подтверждена. Выберите её вручную.'; return; }
      try { await link(resolved); }
      catch (cause) { errorHost.textContent = errText(cause); }
    });
  });
}

// One global intake for all supplier files; the OS picker opens on a direct tap.
function openImport(onSaved, fixedCompany=null) {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = '.xlsx,.pdf,application/pdf,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  input.hidden = true;
  document.body.appendChild(input);
  const cleanup = () => input.remove();
  input.addEventListener('change', () => {
    const file = input.files?.[0] || null;
    cleanup();
    if (file) openImportPreview(onSaved, file, fixedCompany);
  }, { once: true });
  input.addEventListener('cancel', cleanup, { once: true });
  input.click();
}

function openImportPreview(onSaved, file, fixedCompany=null) {
  const layer = mountModal(document.body, modal(
    datePicker({label:'Действует с',name:'effectiveFrom',required:true,anchored:true,allowClear:false,max:new Date().toISOString().slice(0,10)}) +
    '<div data-counterparty-preview></div><div data-counterparty-target></div>' +
    '<p class="form-error" data-counterparty-import-error role="alert"></p>' +
    actionBlock(button('Загрузить', { data: 'data-counterparty-import-save', disabled: true })),
    { title: fixedCompany?'Загрузить каталог':'Проверка Excel', variant: 'q', surface: 'app' }));
  if (!layer) return;
  const preview = layer.querySelector('[data-counterparty-preview]');
  const target = layer.querySelector('[data-counterparty-target]');
  const errorHost = layer.querySelector('[data-counterparty-import-error]');
  const save = layer.querySelector('[data-counterparty-import-save]');
  let result = null;
  if(inventoryDesktop(layer))moveDesktopQTool(save);
  const chosenCompany = () => String(fixedCompany?.id||layer.querySelector('[name="counterpartyId"]')?.value || '');
  const proposedName = () => String(layer.querySelector('[name="newCounterpartyName"]')?.value || '').trim();
  const effectiveFrom=()=>String(layer.querySelector('[name="effectiveFrom"]')?.value||'');
  const sync = () => {
    const nameField = layer.querySelector('[name="newCounterpartyName"]')?.closest('.field');
    if (nameField) nameField.hidden = Boolean(chosenCompany());
    save.disabled = !result || result.status !== 'READY' || !effectiveFrom()
      || (!chosenCompany() && (!proposedName() || Boolean(result.ambiguousMatch)));
  };
  initDatePickers(layer);
  layer.querySelector('[name="effectiveFrom"]')?.addEventListener('change',sync);
  const check = async () => {
    preview.textContent = 'Проверяем Excel…';
    try {
      const [parsed, companies] = await Promise.all([importExcel('/preview', file), fixedCompany?Promise.resolve([fixedCompany]):loadCompanies()]);
      if (!layer.isConnected) return;
      result = parsed;
      preview.innerHTML = '<p>' + escapeHtml(file.name) + ' · ' + parsed.count + ' поз.</p>' +
        (parsed.errors || []).map(value => '<p>' + escapeHtml(value) + '</p>').join('') +
        ((parsed.sample || []).length ? v2ListEntries(parsed.sample.map(row => v2ListEntry({
          title: row.name,
          subtitle: [row.supplierSku, supplierAvailability(row.supplierAvailable)].filter(Boolean).join(' · '),
          rightTop: money(row.listPrice), interactive: false,
        }))) : '');
      const known = Array.isArray(companies) ? companies : [];
      target.innerHTML = fixedCompany?'<p>Контрагент: <strong>'+escapeHtml(fixedCompany.name)+'</strong></p>':select({
        label: 'Контрагент', name: 'counterpartyId',
        value: parsed.matchedCounterpartyId || '', searchable: true,
        options: [{ value: '', label: 'Новый контрагент' },
          ...known.map(row => ({ value: row.id, label: row.name }))],
      }) + field({ label: 'Название нового контрагента', name: 'newCounterpartyName',
        value: parsed.supplierName || '' });
      if (!fixedCompany&&parsed.ambiguousMatch) errorHost.textContent =
        'Есть несколько контрагентов с таким названием. Выберите нужного.';
      if (parsed.status !== 'READY') errorHost.textContent =
        'Сначала исправьте файл. Позиции не загружены.';
      target.addEventListener('input', sync);
      target.addEventListener('change', sync);
      sync();
    } catch (cause) {
      result = null;
      preview.textContent = '';
      errorHost.textContent = errText(cause);
      save.disabled = true;
    }
  };
  save.addEventListener('click', async () => {
    if (!result || result.status !== 'READY' || save.disabled) return;
    save.disabled = true;
    const counterpartyId = chosenCompany();
    const name = proposedName();
    let imported;
    try {
      imported = await importExcel('', file, {
        ...(counterpartyId ? { counterpartyId } : { name }),
        effectiveFrom:effectiveFrom(),
        ...(result.format === 'pdf' ? { confirmedPdf: 'true' } : {}),
      });
    } catch (cause) {
      errorHost.textContent = errText(cause);
      save.disabled = false;
      return;
    }
    // The import is already committed in Core. A failed list refresh must never
    // present it as a failed import or encourage repeating the same upload.
    layer.v2Close?.();
    try { await onSaved?.(); }
    catch (cause) {
      openNotice({ title: 'Excel', message: 'Каталог сохранён, но список пока не обновился: ' +
        errText(cause) });
      return;
    }
    openNotice({ title: 'Excel',
      message: (imported.duplicate ? 'Этот файл уже загружен. ' : 'Каталог загружен. ') +
        'Контрагент: ' + imported.counterpartyName + '.' });
  });
  void check();
}

function supplierEffectivePrice(row = {}, company = {}) {
  if (row.effectivePrice != null) return Number(row.effectivePrice);
  if (row.listPrice == null) return null;
  const discount = Number(row.appliedDiscountPercent ?? row.discountPercent ?? company.discountPercent ?? 0);
  return Math.round((Number(row.listPrice) * (1 - discount / 100) + Number.EPSILON) * 100) / 100;
}

function supplierDiscount(row = {}, company = {}) {
  const discount = row.appliedDiscountPercent ?? row.discountPercent ?? company.discountPercent;
  return discount == null ? 'Не задана' : Number(discount).toLocaleString('ru-RU', {
    maximumFractionDigits: 4,
  }) + '%';
}

// Reuse the Inventory "Изменить данные" interaction and its shared UI primitives.
// Core owns both individual and selected edits through one shared validator.
const SUPPLIER_CATALOG_EDIT_FIELDS = [
  { value: 'name', label: 'Наименование поставщика', kind: 'text', required: true },
  { value: 'shortName', label: 'Краткое название', kind: 'text' },
  { value: 'supplierSku', label: 'Артикул', kind: 'text' },
  { value: 'barcode', label: 'Штрихкод', kind: 'text' },
  { value: 'manufacturer', label: 'Производитель', kind: 'text' },
  { value: 'brand', label: 'Бренд', kind: 'text' },
  { value: 'category', label: 'Группа поставщика', kind: 'text' },
  { value: 'listPrice', label: 'Цена, ₽', kind: 'number', min: '0', step: '0.01' },
  { value: 'retailPrice', label: 'РРЦ, ₽', kind: 'number', min: '0', step: '0.01' },
  { value: 'discountPercent', label: 'Скидка по позиции, %', kind: 'number',
    min: '0', max: '100', step: '0.0001' },
  { value: 'unit', label: 'Ед. поставщика', kind: 'text' },
  { value: 'packageQuantity', label: 'В упаковке', kind: 'number', min: '0.001', step: 'any' },
  { value: 'supplierNote', label: 'Примечание поставщика', kind: 'text' },
];

function supplierCatalogDataControl(definition, name, value = '', label = '') {
  if(definition.value==='unit')return select({label,name,value,options:[{value:'',label:'Не указано'},{value:'шт.',label:'шт.'},{value:'уп.',label:'уп.'},...(value&&!['шт.','уп.'].includes(value)?[{value,label:value}]:[])]});
  return field({
    label, name, value,
    ...(definition.kind === 'number'
      ? { type: 'number', min: definition.min, max: definition.max,
        step: definition.step, inputmode: 'decimal' } : {}),
    placeholder: 'Изменить',
    autocomplete: 'off',
  });
}

function supplierCatalogEditValue(definition, raw) {
  const value = String(raw ?? '').trim();
  // As in Inventory data audit, an empty bulk field leaves that position unchanged.
  if (!value) return null;
  if (definition.kind !== 'number') return value;
  const number = Number(value.replace(',', '.').replace(/\s/g, ''));
  if (!Number.isFinite(number) || number < 0
    || (definition.value === 'discountPercent' && number > 100)
    || (definition.value === 'packageQuantity' && number <= 0)
    || (['listPrice', 'retailPrice'].includes(definition.value) && number > 1e9)) {
    throw new Error('Проверьте значение поля «' + definition.label + '».');
  }
  return number;
}

function supplierCatalogValueMatches(actual, expected, definition) {
  return definition.kind === 'number'
    ? actual != null && Number(actual) === expected
    : String(actual ?? '').trim() === String(expected).trim();
}

// The selected supplier list follows Inventory's "Изменить данные" flow:
// one field, one active input, one checkbox per chosen position, one Apply.
function supplierCatalogBulkDisplay(value, definition) {
  if (value == null || String(value).trim() === '') return '—';
  if (definition.kind !== 'number') return String(value);
  const amount = Number(value);
  if (!Number.isFinite(amount)) return String(value);
  if (definition.value === 'listPrice' || definition.value === 'retailPrice') return money(amount);
  return amount.toLocaleString('ru-RU', { maximumFractionDigits: 4 }) +
    (definition.value === 'discountPercent' ? '%' : '');
}

function supplierCatalogBulkRow(row, definition, selected) {
  const id = String(row.id);
  return '<div class="inventory-counterparty-product-row" data-company-bulk-item="' +
    escapeHtml(id) + '">' +
    compactCheck({ checked: selected, aria: 'Выбрать ' + row.name,
      data: 'data-company-bulk-check="' + escapeHtml(id) + '"' }) +
    list({ className: 'ui-list--dense', items: [{
      title: row.name,
      right: [supplierCatalogBulkDisplay(row[definition.value], definition)],
    }] }) +
    '</div>';
}

function openSupplierBulkEditor(company, rows, onSaved = () => {}) {
  if (!rows.length) return;
  const definitions = new Map(SUPPLIER_CATALOG_EDIT_FIELDS.map(item => [item.value, item]));
  const selected = new Set(rows.map(row => String(row.id)));
  const rowsById = new Map(rows.map(row => [String(row.id), row]));
  const layer = mountModal(document.body, modal(
    '<form class="form-grid" data-company-bulk-editor>' +
      select({ label: 'Что изменить', name: 'supplierBulkField', value: 'category',
        options: SUPPLIER_CATALOG_EDIT_FIELDS.map(({ value, label }) => ({ value, label })) }) +
      '<div data-company-bulk-value></div>' +
      '<div class="inventory-counterparty-bulk-selection">' +
        compactCheck({ checked: true, label: 'Выбрать все',
          data: 'data-company-bulk-all', aria: 'Выбрать все позиции' }) +
      '</div>' +
      '<p class="ui-list__secondary" data-company-bulk-count></p>' +
      '<div data-company-bulk-list></div>' +
      '<p class="form-error" role="alert" data-company-bulk-error></p>' +
      '<p class="ui-list__secondary" role="status" data-company-bulk-result></p>' +
      actionBlock(button('Применить', { type: 'submit', data: 'data-company-bulk-save' })) +
    '</form>',
    { title: 'Изменить данные', variant: 'q', surface: 'app' },
  ));
  if (!layer) return;
  const form = layer.querySelector('[data-company-bulk-editor]');
  const fieldInput = form.querySelector('[name="supplierBulkField"]');
  const valueHost = form.querySelector('[data-company-bulk-value]');
  const all = form.querySelector('[data-company-bulk-all]');
  const count = form.querySelector('[data-company-bulk-count]');
  const listHost = form.querySelector('[data-company-bulk-list]');
  const error = form.querySelector('[data-company-bulk-error]');
  const result = form.querySelector('[data-company-bulk-result]');
  const submit = form.querySelector('[data-company-bulk-save]');
  let busy = false;
  let changed = false;
  const definition = () => definitions.get(fieldInput.value);
  const valueInput = () => valueHost.querySelector('[name="supplierBulkValue"]');
  const resetMessages = () => { error.textContent = ''; result.textContent = ''; };

  // On close, update the parent assortment only if data was actually changed.
  // Do not close or clear selection on each Apply: subsequent fields can be edited.
  const originalClose = layer.v2Close;
  layer.v2Close = () => {
    if (!layer.isConnected) return;
    originalClose?.();
    if (changed) onSaved();
  };

  const preview = () => {
    const def = definition();
    if (!def) return;
    let next = null;
    try { next = supplierCatalogEditValue(def, valueInput()?.value); }
    catch { /* Keep the stored value visible until the new input is valid. */ }
    listHost.querySelectorAll('[data-company-bulk-item]').forEach(node => {
      const id = String(node.dataset.companyBulkItem);
      const row = rowsById.get(id);
      const right = node.querySelector('.ui-list__right-secondary span');
      if (row && right) right.textContent = supplierCatalogBulkDisplay(
        selected.has(id) && next !== null ? next : row[def.value], def);
    });
  };
  const sync = () => {
    all.checked = selected.size === rows.length;
    count.textContent = 'Выбрано ' + selected.size + ' из ' + rows.length;
    submit.disabled = busy || !selected.size;
    preview();
  };
  const renderList = () => {
    const def = definition();
    if (!def) return;
    listHost.innerHTML = rows.map(row =>
      supplierCatalogBulkRow(row, def, selected.has(String(row.id)))).join('');
    sync();
  };
  const renderField = () => {
    const def = definition();
    if (!def) return;
    valueHost.innerHTML = supplierCatalogDataControl(def, 'supplierBulkValue',
      '', 'На что изменить');
    resetMessages();
    renderList();
  };
  fieldInput.addEventListener('change', renderField);
  valueHost.addEventListener('input', () => { result.textContent = ''; preview(); });
  listHost.addEventListener('change', event => {
    const checkbox = event.target.closest?.('[data-company-bulk-check]');
    if (!checkbox || busy) return;
    const id = String(checkbox.dataset.companyBulkCheck);
    if (checkbox.checked) selected.add(id);
    else selected.delete(id);
    resetMessages();
    sync();
  });
  all.addEventListener('change', () => {
    if (busy) return;
    if (all.checked) rows.forEach(row => selected.add(String(row.id)));
    else selected.clear();
    resetMessages();
    renderList();
  });

  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (busy || !selected.size) return;
    const def = definition();
    if (!def) { error.textContent = 'Выберите поле для изменения.'; return; }
    let value;
    try {
      value = supplierCatalogEditValue(def, valueInput()?.value);
      if (value === null) throw new Error('Введите новое значение.');
    } catch (cause) { error.textContent = errText(cause); return; }
    const targets = rows.filter(row => selected.has(String(row.id)) &&
      !supplierCatalogValueMatches(row[def.value], value, def));
    if (!targets.length) {
      error.textContent = 'У выбранных позиций уже указано это значение.';
      return;
    }
    busy = true;
    submit.disabled = true;
    error.textContent = '';
    result.textContent = '';
    const failed = new Map();
    try {
      const saved = new Map();
      // Single transaction per 100 selected rows, one compact response with
      // updated rows. Do not re-download the entire price list after Apply.
      for (let offset = 0; offset < targets.length; offset += 100) {
        const batch = targets.slice(offset, offset + 100);
        const ids = batch.map(row => String(row.id));
        try {
          const response = await json('/' + urlId(company.id) + '/catalog/bulk', {
            method: 'POST', body: { rowIds: ids, field: def.value, value },
          });
          const returned = Array.isArray(response?.items) ? response.items : [];
          if (returned.length !== ids.length ||
            ids.some(id => !returned.some(row => String(row.id) === id)))
            throw new Error('Сервер не подтвердил изменения выбранных позиций.');
          returned.forEach(row => saved.set(String(row.id), row));
          changed = true;
        } catch (cause) {
          batch.forEach(row => failed.set(String(row.id), errText(cause)));
        }
        result.textContent = 'Обработано: ' +
          Math.min(offset + 100, targets.length) + ' из ' + targets.length;
      }
      const confirmed = targets.filter(row =>
        supplierCatalogValueMatches(saved.get(String(row.id))?.[def.value], value, def));
      // Keep the original selection for the next field and replace only the
      // edited supplier rows with Core's authoritative returned values.
      rows.forEach(row => {
        const current = saved.get(String(row.id));
        if (current) Object.assign(row, current);
      });
      valueInput().value = '';
      renderList();
      if (confirmed.length !== targets.length || failed.size) {
        error.textContent = 'Сохранено ' + confirmed.length + ' из ' + targets.length +
          '. Не подтверждено: ' + (targets.length - confirmed.length) +
          (failed.size ? '. ' + [...failed.values()][0] : '');
      } else {
        result.textContent = 'Сохранено: ' + confirmed.length + ' из ' +
          targets.length + '. Можно изменить другое поле.';
      }
    } catch (cause) {
      error.textContent = errText(cause);
    } finally {
      busy = false;
      if (submit.isConnected) sync();
    }
  });
  renderField();
}

function openSupplierProductEditor(company, row, onSaved = () => {}) {
  // The single-row and bulk editors use one authoritative field registry.
  const fields = SUPPLIER_CATALOG_EDIT_FIELDS.map(def =>
    def.value==='unit'?supplierCatalogDataControl(def,def.value,row[def.value]??'',def.label):field({ label: def.label, name: def.value,
      value: row[def.value] ?? '',
      ...(def.required ? { required: true } : {}),
      ...(def.kind === 'number' ? { type: 'number', min: def.min, max: def.max,
        step: def.step, inputmode: 'decimal' } : {}),
    }));
  const layer = mountModal(document.body, modal(
    '<form class="form-grid" data-company-catalog-edit-form>' + fields.join('') +
    '<p class="ui-list__secondary">Не указана — скидка по договору; 0% — без скидки.</p>' +
    '<p class="form-error" role="alert" data-company-catalog-edit-error></p>' +
    actionBlock(button('Применить', { type: 'submit' })) + '</form>',
    { title: 'Позиция поставщика', variant: 'q', surface: 'app' },
  ));
  if (!layer) return;
  const form = layer.querySelector('[data-company-catalog-edit-form]');
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const input = Object.fromEntries(new FormData(form).entries());
    const error = form.querySelector('[data-company-catalog-edit-error]');
    const name = String(input.name || '').trim();
    if (!name) { error.textContent = 'Укажите название.'; return; }
    for (const key of ['listPrice', 'retailPrice', 'discountPercent', 'packageQuantity']) {
      const raw = String(input[key] ?? '').trim();
      input[key] = raw === '' ? null : Number(raw.replace(',', '.'));
    }
    const save = form.querySelector('[type="submit"]');
    save.disabled = true;
    try {
      await json('/' + urlId(company.id) + '/catalog/' + urlId(row.id),
        { method: 'PUT', body: input });
      layer.v2Close?.();
      onSaved();
    } catch (cause) {
      error.textContent = errText(cause);
      save.disabled = false;
    }
  });
}

function counterpartyInformation(company = {}) {
  // Header owns the company name; Z2 details show contact information only.
  const representative = String(company.contactName || '').trim();
  const contacts = [company.phone, company.email]
    .map(value => String(value || '').trim()).filter(Boolean);
  return '<div data-counterparty-information>' +
    (representative ? '<strong class="ui-list__title">' +
      escapeHtml(representative) + '</strong>' : '') +
    contacts.map(value => '<span class="ui-list__secondary">' +
      escapeHtml(value) + '</span>').join('') +
    '</div>';
}

// Tapping a supplier product opens its data Q. Selection is exclusively
// the compact checkbox; item details never initiate stock creation or linking.
function openCatalogProductDetails(row, status = null, company = null, onSaved = null) {
  const stockItem = status?.itemId
    ? getInventoryItems().find(item => String(item.itemId) === String(status.itemId)) : null;
  const rows = [
    ['Артикул', row.supplierSku || '—'],
    ['Код',status?.status==='linked'?stockItem?.code:''],
    ['Краткое название', stockItem?.name || row.shortName || '—'],
    ['Наименование поставщика', row.name],
    ['Производитель', row.manufacturer || row.brand],
    ['Штрихкод', row.barcode],
    ['Группа', row.category],
    ['Наличие', supplierAvailability(row.supplierAvailable)],
    ['Цена', money(row.listPrice)],
    ['Скидка', supplierDiscount(row, company)],
    ['Стоимость', money(supplierEffectivePrice(row, company))],
    ['РРЦ', money(row.retailPrice)],
    ...(status?.status==='linked'&&stockItem?Object.entries(inventoryPurchaseStockLabels(stockItem)).filter(([key])=>['balance','minimum','target'].includes(key)).map(([key,value])=>[({balance:'Остаток',minimum:'Критический остаток',target:'Желаемый остаток'})[key],value]):[]),
    ['Карточка склада', status?.status === 'linked' ? stockItem?.name || 'Связана'
      : status?.status === 'matched' ? 'Найдено совпадение'
      : status?.status === 'conflict' ? 'Неоднозначное совпадение' : 'Не связана'],
    ['Примечание', row.supplierNote],
  ].filter(([,value]) => value != null && String(value).trim() !== '');
  const layer = mountModal(document.body, modal(
    list({ className: 'ui-list--dense',
      items: rows.map(([title, value]) => ({ title, right: [String(value)] })),
    }) + (company&&status?.status!=='linked'?actionBlock(button('Связать',{data:'data-company-product-link'})):'')+
    (onSaved ? actionBlock(button('Изменить', { data: 'data-company-product-edit' })) : ''),
    { title: 'Данные товара', variant: 'q', surface: 'app' },
  ));
  layer?.querySelector('[data-company-product-link]')?.addEventListener('click',()=>{
    layer.v2Close?.();openCatalogRow(company,row,{itemId:status?.itemId||'',onLinked:onSaved||(()=>{})});
  });
  layer?.querySelector('[data-company-product-edit]')?.addEventListener('click', () => {
    layer.v2Close?.();
    openSupplierProductEditor(company, row, onSaved);
  });
  return layer;
}

function catalogItemList(items = [], selectedCatalogIds = new Set(), linkedCatalogIds = null, matchedCatalogItems = null, statuses = new Map()) {
  const stockItems=new Map(getInventoryItems().map(item=>[String(item.itemId),item]));
  const stockNames = new Map([...stockItems].map(([id,item])=>[id,item.name]));
  const demandLines=row=>{const status=statuses.get(String(row.id));const item=status?.status==='linked'?stockItems.get(String(status.itemId)):null;if(!item)return [];const values=inventoryPurchaseStockLabels(item);return ['Остаток '+values.balance,'Крит. / Жел. '+values.minimum+' / '+values.target];};
  const shownTitle = row => {
    const id = String(row.id);
    const stockId = statuses.get(id)?.itemId || matchedCatalogItems?.get(id);
    // The local warehouse name is independent from the supplier's raw title.
    return stockNames.get(String(stockId)) || row.shortName || row.name;
  };
  // The link indicator belongs next to the supplier SKU, not before the title.
  // Only a persisted Core supplier offer is a confirmed link.
  return '<div class="inventory-counterparty-product-list">' + items.map(item =>
    '<div class="inventory-counterparty-product-row">' +
      compactCheck({
        checked: selectedCatalogIds.has(String(item.id)),
        aria: 'Выбрать позицию ' + item.name,
        data: 'data-company-product-check="' + escapeHtml(item.id) + '"',
      }) +
      list({
        className: 'ui-list--dense',
        items: [{
          className: item.supplierAvailable === true ? 'is-supplier-available'
            : item.supplierAvailable === false ? 'is-supplier-unavailable' : '',
          title: shownTitle(item),
          secondary: [statuses.get(String(item.id))?.status==='linked'?stockItems.get(String(statuses.get(String(item.id))?.itemId))?.code:'',item.supplierSku].filter(Boolean).join(' · ') || '—',
          secondaryIndicatorColor: linkedCatalogIds === null ? ''
            : linkedCatalogIds.has(String(item.id)) ? '#37B24D'
              : matchedCatalogItems?.has(String(item.id)) ? '#F6D32D' : '#A8AAAC',
          secondaryIndicatorLabel: linkedCatalogIds === null ? ''
            : linkedCatalogIds.has(String(item.id)) ? 'Связан с карточкой склада'
              : matchedCatalogItems?.has(String(item.id))
                ? 'Совпадает артикул; связь не подтверждена'
                : statuses.get(String(item.id))?.status === 'conflict'
                  ? 'Неоднозначная связь: выберите карточку вручную'
                  : 'Не найдено совпадений с карточками склада',
          right: [
            money(item.listPrice) + ' · ' + supplierDiscount(item),
            'Стоимость ' + money(supplierEffectivePrice(item)),
            ...demandLines(item),
          ],
          interactive: true,
          data: 'data-company-product="' + escapeHtml(item.id) + '"',
          aria: 'Данные товара ' + item.name + '. ' + supplierAvailability(item.supplierAvailable),
        }],
      }) +
    '</div>',
  ).join('') + '</div>';
}

// Hidden supplier rows use the same company/category disclosures as the
// assortment, never a flat list. Worksheet labels are import metadata,
// not names of manufacturers or product categories.
function catalogExcludedGroups(entries, companyName) {
  const groupName = value => {
    const name = String(value ?? '').trim();
    return /^(?:лист|sheet)\s*[-_№#]?\s*\d+(?:\s*\(\d+\))?$/iu.test(name) ? '' : name;
  };
  const normalized = entries.map(row => ({
    ...row,
    brand: groupName(row.brand) || groupName(row.manufacturer) || companyName,
    category: groupName(row.category),
  }));
  return catalogBrands(normalized);
}
function catalogBrands(items = []) {
  const brands = new Map();
  for (const item of items) {
    const brand = catalogStockManufacturer(item) || 'Без компании';
    const category = String(item.category || '').trim();
    if (!brands.has(brand)) brands.set(brand, new Map());
    const categories = brands.get(brand);
    if (!categories.has(category)) categories.set(category, []);
    categories.get(category).push(item);
  }
  return brands;
}

// Brand is a V2 List row, not a disclosure. Count catalog items across
// all categories; category headings do not count as products.
function catalogGroupsMarkup(brands) {
  return v2ListEntries([...brands].map(([brand, categories]) => v2ListEntry({
    title: brand,
    rightTop: [...categories.values()].reduce((sum, rows) => sum + rows.length, 0) + ' поз.',
    interactive: true,
    initial: '',
    omitEmptySubtitle: true,
    data: 'data-company-brand="' + escapeHtml(brand) + '"',
    aria: 'Открыть ассортимент ' + brand,
  })));
}

// Shared assortment/hidden category layout: identical native disclosure,
// compact selection and product rows. Only the action footer differs.
function catalogCategoryRowsMarkup(categories, selectedCatalogIds, linkedCatalogIds, matchedCatalogItems, statuses, checkAttribute = 'data-company-category-check') {
  // Use the same visibility rule as the Stock hierarchy. Missing category
  // means a direct product row; exactly one named category starts expanded.
  // Two or more named categories start collapsed but remain user-toggleable.
  const groups = [...categories];
  const namedCount = groups.filter(([category]) => Boolean(category)).length;
  return '<div class="inventory-item-accordion">' +
    groups.map(([category, rows]) => {
      if (!category) return catalogItemList(rows, selectedCatalogIds,
        linkedCatalogIds, matchedCatalogItems, statuses);
      const section = catalogDisclosure(category,
        catalogItemList(rows, selectedCatalogIds, linkedCatalogIds, matchedCatalogItems, statuses),
        false, rows.length,
        compactCheck({
          checked: rows.length > 0 && rows.every(row => selectedCatalogIds.has(String(row.id))),
          aria: 'Выбрать все позиции группы ' + category,
          data: checkAttribute + '="' + escapeHtml(category) + '"',
        }));
      return namedCount === 1 ? section.replace('<details>', '<details open>') : section;
    }).join('') + '</div>';
}

function catalogBrandMarkup(categories, selectedCatalogIds, linkedCatalogIds = null, matchedCatalogItems = null, statuses = new Map()) {
  return '<div class="ui-table-totals" data-table-totals-align="end"><output data-mobile-company-catalog-count></output></div><div data-mobile-company-catalog-table></div>' +
    actionBlock(
      button('Создать карточку', { data: 'data-company-selection-card' }) +
      button('Изменить данные', { variant: 'secondary', data: 'data-company-selection-bulk' }) +
      button('Скрыть', {
        variant: 'delete-outline',
        data: 'data-company-selection-delete',
      }),
      { className: 'inventory-counterparty-selection-actions' },
    );
}

// Matching is only a hint, never a substitute for a persisted Core supplier link.
// The sole automatic match key is the unique supplier article (SKU).
function findCatalogMatches(catalogRows = [], stockItems = []) {
  const normalize = value => String(value || '').trim().toLocaleUpperCase('ru-RU');
  const index = (rows, field) => {
    const ids = new Map();
    for (const row of rows) {
      const value = normalize(row[field]);
      if (!value) continue;
      const group = ids.get(value) || [];
      group.push(row);
      ids.set(value, group);
    }
    return ids;
  };
  const skuStock = index(stockItems, 'sku');
  const skuCatalog = index(catalogRows, 'supplierSku');
  const matches = new Map();
  for (const row of catalogRows) {
    const sku = normalize(row.supplierSku);
    if (sku && skuCatalog.get(sku)?.length === 1 && skuStock.get(sku)?.length === 1)
      matches.set(String(row.id), skuStock.get(sku)[0].itemId);
  }
  return matches;
}

// The existing Core routes already support one-to-one create/link. A selected
// group is processed one product at a time so unit choices and matching cannot
// silently create incorrect stock cards or duplicate supplier offers.
async function openSelectedCatalogCards(company, rows, onLinked = () => {}, suggestedItemId = () => '', {intakeOnly=false}={}) {
  if (!rows.length) return;
  try { await loadInventory({ preferRecent: true }); }
  catch (error) { openNotice({ title: 'Остатки', message: errText(error) }); return; }
  const menu = mountModal(document.body, modal(
    list({
      className: 'ui-list--dense',
      items: [
        { title: 'Создать складскую единицу', interactive: true,
          data: 'data-company-create-new', aria: 'Создать складскую единицу карточку' },
        { title: 'Выбрать из склада', interactive: true,
          data: 'data-company-use-existing', aria: 'Выбрать существующую карточку' },
      ],
    }),
    { title: 'Создать карточку · ' + rows.length + ' поз.', variant: 'q', surface: 'app' },
  ));
  if (!menu) return;

  const link = async (row, itemId) => {
    const item=getInventoryItems().find(entry=>String(entry.itemId)===String(itemId));
    if(!item)throw Error('Складская единица не найдена.');
    if(row.barcode && item.barcode && String(row.barcode).trim()!==String(item.barcode).trim())
      throw Error('Штрихкод отличается. Выберите соответствующую складскую единицу.');
    await json('/' + urlId(company.id) + '/catalog/' + urlId(row.id) + '/link', {
      method:'POST',body:{itemId,...(Number(item.packageQuantity)>0?{unitsPerOffer:Number(item.packageQuantity)}:{})},
    });
    await loadInventory();
    if(!getInventoryItems().find(entry=>String(entry.itemId)===String(itemId))?.supplierOffers?.some(offer=>
      String(offer.counterpartyId)===String(company.id)&&String(offer.catalogItemId)===String(row.id)))
      throw Error('Сервер не подтвердил связь с каталогом.');
    onLinked(row);
  };
  const finishLink = (row,itemId,onDone) => {
    void link(row,itemId).then(onDone).catch(error=>openNotice({title:'Контрагент',message:errText(error)}));
  };
  const progress = index => rows.length === 1 ? '' : (index + 1) + ' из ' + rows.length;
  const next = (mode, index) => {
    if (index < rows.length) void run(mode, index).catch(error =>
      openNotice({ title: 'Создать карточку', message: errText(error) }));
  };
  const run = async (mode, index) => {
    const row = rows[index];
    if (!row) return;
    if(intakeOnly)await requireNewStockIntakeRow(company,row);
    const matchingBarcode=String(row.barcode||'').trim();
    const sameIdentity=getInventoryItems().filter(item=>
      (matchingBarcode && String(item.barcode||'').trim()===matchingBarcode)||
      (item.supplierOffers||[]).some(offer=>String(offer.counterpartyId)===String(company.id)&&String(offer.catalogItemId)===String(row.id)));
    if(mode==='new'&&sameIdentity.length){mode='existing';}
    if (mode === 'new') {
      const { openItemEditor } = await import('./inventory.js');
      openItemEditor(document.body, '', {
        ...catalogStockDefaults(row),
      }, async itemId => {
        finishLink(row, itemId, () => next(mode, index + 1));
      });
      return;
    }
    const inventoryItems = getInventoryItems().filter(item=>!intakeOnly||String(item.manufacturer||'').trim()===catalogStockManufacturer(row));
    const sku = String(row.supplierSku || '').trim().toLocaleLowerCase('ru-RU');
    const linked = inventoryItems.filter(item =>
      Array.isArray(item.supplierOffers) && item.supplierOffers.some(offer =>
        String(offer.counterpartyId || '') === String(company.id)
          && String(offer.catalogItemId || '') === String(row.id)));
    const matches = sku ? inventoryItems.filter(item =>
      String(item.sku || '').trim().toLocaleLowerCase('ru-RU') === sku) : [];
    const suggested = linked.length === 1 ? linked[0].itemId
      : sameIdentity.length===1 ? sameIdentity[0].itemId
      : suggestedItemId(row) || (matches.length === 1 ? matches[0].itemId : '');
    const layer = mountModal(document.body, modal(
      '<p>' + escapeHtml(row.name) + '</p>' +
      (progress(index) ? '<p class="ui-list__secondary">' + progress(index) + '</p>' : '') +
      select({
        label: 'Карточка склада', name: 'itemId', value: suggested,
        options: [{ value: '', label: 'Выберите складскую единицу' },
          ...inventoryItems.map(item => ({ value: item.itemId,
            label: [item.manufacturer, item.name].filter(Boolean).join(' · ') }))],
        searchable: true,
      }) +
      '<p class="form-error" data-company-link-error role="alert"></p>' +
      actionBlock(button('Применить', { data: 'data-company-apply-link' })),
      { title: 'Использовать существующую', variant: 'q', surface: 'app' },
    ));
    const submit = layer?.querySelector('[data-company-apply-link]');
    submit?.addEventListener('click', async () => {
      const itemId = layer.querySelector('[name="itemId"]')?.value;
      const errorHost = layer.querySelector('[data-company-link-error]');
      if (!itemId) { errorHost.textContent = 'Выберите складскую единицу.'; return; }
      submit.disabled = true;
      try {
        await link(row, itemId);
        layer.v2Close?.();
        next(mode, index + 1);
      } catch (error) {
        errorHost.textContent = errText(error);
        submit.disabled = false;
      }
    });
  };
  menu.querySelector('[data-company-create-new]')?.addEventListener('click', () => {
    menu.v2Close?.();
    void run('new', 0).catch(error =>
      openNotice({ title: 'Создать карточку', message: errText(error) }));
  });
  menu.querySelector('[data-company-use-existing]')?.addEventListener('click', () => {
    menu.v2Close?.();
    void run('existing', 0).catch(error =>
      openNotice({ title: 'Карточка склада', message: errText(error) }));
  });
}

// The same compact, anchored Excel menu and canonical pictograms used by
// Contacts and Stock. Only supported actions appear; no artificial export.
function openCounterpartyExcelMenu(anchor,{company=null,getCompanies=()=>[],onSaved=()=>{}}={}){
  const actions=[
    {id:'import',run:()=>openImport(onSaved,company)},
    {id:'template',run:()=>download('/template/xlsx','counterparties-template.xlsx')},
    {id:'history',run:()=>openCounterpartyFiles(company?[company]:getCompanies(),onSaved)},
  ];
  const layer=mountModal(anchor,modal('<div class="people-action-menu">'+actions.map(action=>button(desktopExcelActionLabel(action.id),{variant:'secondary',data:'data-counterparty-excel-action="'+action.id+'"'})).join('')+'</div>',{title:'Excel',variant:'x',surface:'app',xRole:'action',className:'people-action-popup'}));
  for(const action of actions)layer?.querySelector('[data-counterparty-excel-action="'+action.id+'"]')?.addEventListener('click',()=>{
    layer.v2Close?.();
    try{Promise.resolve(action.run()).catch(error=>openNotice({title:'Excel',message:errText(error)}));}
    catch(error){openNotice({title:'Excel',message:errText(error)});}
  });
  return layer;
}

function openCounterpartyFiles(companies = [],onSaved=()=>{}) {
  const entries = companies.flatMap(company =>
    (Array.isArray(company.priceLists) ? company.priceLists : []).map(file => ({ company, file })));
  const content = entries.length
    ? v2ListEntries(entries.map(({ company, file }, index) => v2ListEntry({
      title: company.name,
      subtitle: 'Действует с '+String(file.effectiveFrom||'').slice(0,10).split('-').reverse().join('.'),
      rightTop: file.parserStatus === 'READY' ? (file.historicalOnly?'История':'Действующий')+' · '+String(file._count?.rows || 0)+' поз.' : 'Нужен Excel',
      interactive:true,initial:'',
      data:'data-company-file-index="'+index+'"',aria:'Открыть каталог — '+company.name,
    }))) : '<p>История загрузок пуста.</p>';
  const layer=mountModal(document.body,modal(content,{title:'История каталогов',variant:'q',surface:'app'}));
  layer?.querySelectorAll('[data-company-file-index]').forEach(node=>node.addEventListener('click',()=>{
    const entry=entries[Number(node.dataset.companyFileIndex)];
    if(!entry)return;
    const {company,file}=entry;
    if(file.parserStatus==='READY'){
      void openDatedCatalog(company.id,file.id,{supplierName:company.name,onSaved:async()=>{layer.v2Close?.();await onSaved();}}).catch(error=>openNotice({title:'Каталог',message:errText(error)}));
    }else{
      void download('/'+urlId(company.id)+'/pricelists/'+urlId(file.id)+'/download','catalog-'+file.revision+'.'+file.format).catch(error=>openNotice({title:'Файл',message:errText(error)}));
    }
  }));
}

export async function openDatedCatalog(companyId,catalogId,{supplierName='',onSaved=()=>{}}={}){
  const route='/'+urlId(companyId)+'/pricelists/'+urlId(catalogId);
  let page=await json(route+'?take=100&skip=0');
  const file=page.priceList;
  if(!file?.id)throw Error('Каталог не найден.');
  const layer=mountModal(document.body,modal(
    datePicker({label:'Действует с',name:'effectiveFrom',value:String(file.effectiveFrom||'').slice(0,10),required:true,anchored:true,allowClear:false,max:new Date().toISOString().slice(0,10)})+
    '<p class="ui-list__secondary">Загружен: '+escapeHtml(new Date(file.createdAt).toLocaleDateString('ru-RU'))+'</p>'+
    actionBlock(button('Сохранить дату',{data:'data-dated-catalog-save'}))+
    field({label:'Поиск',name:'datedCatalogSearch'})+
    '<div data-dated-catalog-rows></div>'+
    actionBlock(button('Назад',{variant:'secondary',data:'data-dated-catalog-prev'})+button('Далее',{variant:'secondary',data:'data-dated-catalog-next'})+button('Скачать файл',{variant:'secondary',data:'data-dated-catalog-download'}))+
    '<p class="form-error" data-dated-catalog-error role="alert"></p>',
    {title:supplierName||'Каталог',variant:'q',surface:'app'}));
  if(!layer)return;
  initDatePickers(layer);
  const date=layer.querySelector('[name="effectiveFrom"]'),save=layer.querySelector('[data-dated-catalog-save]'),search=layer.querySelector('[name="datedCatalogSearch"]'),host=layer.querySelector('[data-dated-catalog-rows]'),error=layer.querySelector('[data-dated-catalog-error]'),prev=layer.querySelector('[data-dated-catalog-prev]'),next=layer.querySelector('[data-dated-catalog-next]');
  let skip=0,revision=0;
  const render=()=>{
    host.innerHTML=inventoryTable(page.items||[],[
      {key:'name',label:'Наименование',render:row=>escapeHtml(row.name||'')},
      {key:'sku',label:'Артикул',render:row=>escapeHtml(row.supplierSku||'')},
      {key:'price',label:'Закупка',render:row=>row.effectivePrice==null?'—':money(row.effectivePrice)}
    ],'Каталог');
    prev.disabled=skip===0;next.disabled=skip+100>=Number(page.total||page.count||0);
  };
  const load=async(offset)=>{
    const run=++revision;
    try{const result=await json(route+'?take=100&skip='+offset+'&search='+encodeURIComponent(search.value||''));
      if(run!==revision||!layer.isConnected)return;page=result;skip=offset;error.textContent='';render();
    }catch(cause){if(run===revision)error.textContent=errText(cause);}
  };
  search.addEventListener('input',()=>void load(0));
  prev.addEventListener('click',()=>void load(Math.max(0,skip-100)));
  next.addEventListener('click',()=>void load(skip+100));
  layer.querySelector('[data-dated-catalog-download]').addEventListener('click',()=>void download(route+'/download','catalog-'+file.revision+'.xlsx').catch(cause=>{error.textContent=errText(cause);}));
  save.addEventListener('click',async()=>{
    if(!date.value)return;
    save.disabled=true;error.textContent='';
    try{
      const changed=await json(route,{method:'PUT',body:{effectiveFrom:date.value}});
      if(String(changed?.effectiveFrom||'').slice(0,10)!==date.value)throw Error('Дата не подтверждена сервером.');
    }catch(cause){error.textContent=errText(cause);save.disabled=false;return;}
    layer.v2Close?.();
    try{await loadInventory();await onSaved();}catch(cause){openNotice({title:'Дата сохранена',message:'Не удалось обновить экран: '+errText(cause)});}
  });
  render();
}

async function openCompany(companyId, root, onChanged = () => {}, { initialCompanies = null, catalogCache = null } = {}) {
  // The parent has just loaded the company list. Reuse it instead of GETting it again.
  let companies = initialCompanies;
  if (!Array.isArray(companies)) {
    try { companies = await json(); }
    catch (error) { return openNotice({ title: 'Контрагенты', message: errText(error) }); }
  }
  let company = companies.find(row => row.id === companyId);
  if (!company) return openNotice({ title: 'Контрагент', message: 'Компания не найдена.' });
  const markup = workspaceHeaderContext({
    title: company.name,
  }) + '<div data-counterparty-detail></div>';
  const layer = mountV2ZLayer(root, v2ZLayer(markup), { stack: true });
  if (!layer) return null;
  const host = layer.querySelector('[data-counterparty-detail]');
  let revision = 0;
  // A selected set is actionable. Core owns both saved links and recoverable exclusions.
  const selectedCatalogIds = new Set();
  let linkedCatalogIds = null;
  let matchedCatalogItems = null;
  let catalogLinkStatuses = new Map();
  const readConfirmedLinks = () => new Set(getInventoryItems().flatMap(item =>
    Array.isArray(item.supplierOffers) ? item.supplierOffers : [])
    .filter(offer => String(offer.counterpartyId || '') === String(companyId)
      && offer.catalogItemId)
    .map(offer => String(offer.catalogItemId)));
  const refreshCatalogLinkStatuses = async (run = revision) => {
    const data = await json('/' + urlId(companyId) + '/catalog/link-status');
    if (!Array.isArray(data?.statuses)) throw new Error('Статусы связей недоступны.');
    if (run !== revision) return false;
    catalogLinkStatuses = new Map(data.statuses.map(item => [String(item.catalogItemId), item]));
    linkedCatalogIds = new Set(data.statuses.filter(item => item.status === 'linked')
      .map(item => String(item.catalogItemId)));
    matchedCatalogItems = new Map(data.statuses.filter(item => item.status === 'matched' && item.itemId)
      .map(item => [String(item.catalogItemId), String(item.itemId)]));
    return true;
  };

  const excludedPath = '/'+urlId(companyId)+'/catalog?excluded=true';
  const openExcludedCatalogItems = async () => {
    let entries = [];
    try {
      const first = await json(excludedPath + '&skip=0&take=500');
      entries = Array.isArray(first.items) ? [...first.items] : [];
      const pageSize=Math.max(1,Math.min(500,Number(first.pageSize)||100));
      for (let skip = pageSize; skip < (Number(first.count) || 0); skip += pageSize) {
        const page = await json(excludedPath + '&skip=' + skip+'&take=500');
        entries.push(...(Array.isArray(page.items) ? page.items : []));
      }
    } catch (error) {
      openNotice({ title: 'Скрытые', message: errText(error) });
      return;
    }
    if(desktopCompany){
      openStockSupplierBrand(company,'Скрытые позиции',companyCatalogCategories(entries),()=>{catalogCache?.delete(String(companyId));onChanged();},{hiddenCatalog:true,knownStatuses:catalogLinkStatuses,onReload:()=>showCatalog()});
      return;
    }
    if (!entries.length) {
      openNotice({ title: 'Скрытые', message: 'Скрытых позиций нет.' });
      return;
    }
    // The top-level hidden list uses the exact V2 List entry as the
    // visible assortment. Each brand opens the same category/product Q.
    const brands = catalogExcludedGroups(entries, company.name);
    const selected = new Set();
    const restoreLayer = mountModal(document.body, modal(
      catalogGroupsMarkup(brands),
      { title: 'Скрытые', variant: 'q', surface: 'app' },
    ));
    if (!restoreLayer) return;
    let busy = false;
    const restoreSelected = async (brandLayer) => {
      if (!selected.size || busy) return;
      busy = true;
      const apply = brandLayer.querySelector('[data-company-restore-apply]');
      if (apply) apply.disabled = true;
      const error = brandLayer.querySelector('[data-company-restore-error]');
      if (error) error.textContent = '';
      try {
        await json('/' + urlId(companyId) + '/catalog/selection', {
          method: 'POST', body: { rowIds: [...selected], excluded: false },
        });
        catalogCache?.delete(String(companyId));
        brandLayer.v2Close?.();
        restoreLayer.v2Close?.();
        await showCatalog();
      } catch (cause) {
        if (error) error.textContent = errText(cause);
        if (apply) apply.disabled = !selected.size;
      } finally {
        busy = false;
      }
    };
    restoreLayer.querySelectorAll('[data-company-brand]').forEach(node => {
      node.addEventListener('click', () => {
        const brand = node.dataset.companyBrand;
        const categories = brands.get(brand);
        if (!categories) return;
        const brandLayer = mountModal(document.body, modal(
          catalogCategoryRowsMarkup(categories, selected, linkedCatalogIds,
            matchedCatalogItems, catalogLinkStatuses, 'data-company-restore-category-check') +
          '<p class="form-error" data-company-restore-error role="alert"></p>' +
          actionBlock(button('Восстановить', { data: 'data-company-restore-apply' })),
          { title: brand, variant: 'q', surface: 'app' },
        ));
        if (!brandLayer) return;
        const apply = brandLayer.querySelector('[data-company-restore-apply]');
        const sync = () => {
          brandLayer.querySelectorAll('[data-company-product-check]').forEach(input => {
            input.checked = selected.has(String(input.dataset.companyProductCheck));
          });
          brandLayer.querySelectorAll('[data-company-restore-category-check]').forEach(input => {
            const rows = categories.get(input.dataset.companyRestoreCategoryCheck) || [];
            const marked = rows.filter(row => selected.has(String(row.id))).length;
            input.checked = rows.length > 0 && marked === rows.length;
            input.indeterminate = marked > 0 && marked < rows.length;
          });
          apply.disabled = busy || !selected.size;
        };
        brandLayer.querySelectorAll('[data-company-restore-category-check]').forEach(input => {
          input.addEventListener('change', () => {
            if (busy) return;
            const rows = categories.get(input.dataset.companyRestoreCategoryCheck) || [];
            rows.forEach(row => {
              if (input.checked) selected.add(String(row.id));
              else selected.delete(String(row.id));
            });
            sync();
          });
        });
        brandLayer.querySelectorAll('[data-company-product-check]').forEach(input => {
          input.addEventListener('change', () => {
            if (busy) return;
            const id = String(input.dataset.companyProductCheck);
            if (input.checked) selected.add(id);
            else selected.delete(id);
            sync();
          });
        });
        brandLayer.querySelectorAll('[data-company-product]').forEach(product => {
          product.addEventListener('click', () => {
            const row = [...categories.values()].flat().find(item =>
              String(item.id) === String(product.dataset.companyProduct));
            if (row) openCatalogProductDetails(row, catalogLinkStatuses.get(String(row.id)));
          });
        });
        apply.addEventListener('click', () => void restoreSelected(brandLayer));
        sync();
      });
    });
  };

  // Brand lists reuse confirmed session data. The cache is keyed to the auth
  // session and cleared on logout or any catalog mutation; never localStorage.
  const desktopCompany=inventoryDesktop(layer);
  const renderCatalog = (entries, list) => {
      if(desktopCompany){
        openStockSupplierBrand(company,company.name,companyCatalogCategories(entries),()=>{catalogCache?.delete(String(companyId));onChanged();},{zLayer:layer,zHost:list,knownStatuses:catalogLinkStatuses,openProfile:openCompanyProfile,openHidden:openExcludedCatalogItems,openUpload:anchor=>openCounterpartyExcelMenu(anchor,{company,onSaved:async()=>{catalogCache?.delete(String(companyId));await refresh();await onChanged();}}),onReload:()=>showCatalog()});
        return;
      }
      const brands = catalogBrands(entries);
      list.innerHTML = entries.length
        ? catalogGroupsMarkup(brands)
        : (host.querySelector('[data-company-manual-offers]')?.innerHTML ? '' : emptyState('Ассортимент не загружен'));
      if (!entries.length) return;
      const byId = new Map(entries.map(row => [row.id, row]));
      list.querySelectorAll('[data-company-brand]').forEach(node => {
        node.addEventListener('click', () => {
          const brand = node.dataset.companyBrand;
          const categories = brands.get(brand);
          if (!categories) return;
          const brandLayer = mountModal(document.body, modal(catalogBrandMarkup(categories, selectedCatalogIds, linkedCatalogIds, matchedCatalogItems, catalogLinkStatuses), {
            title: brand, variant: 'q', surface: 'app', className:'mobile-company-catalog-q',
          }));
          if(!brandLayer)return;
          const tableHost=brandLayer.querySelector('[data-mobile-company-catalog-table]');
          const header=brandLayer.querySelector('[data-v2-q-header-content]');
          const tools=header.ownerDocument.createElement('div');
          tools.setAttribute('data-v2-layer-gesture-ignore','');
          tools.innerHTML=field({name:'mobileCompanyCatalogSearch',type:'search',autocomplete:'off',placeholder:'Поиск',data:'aria-label="Поиск по наименованию, артикулу или штрихкоду"'})+
            compactButton({kind:'filter',data:'data-mobile-company-catalog-filter aria-pressed="false"',aria:'Фильтр'})+
            compactButton({kind:'sort',data:'data-mobile-company-catalog-sort aria-pressed="false"',aria:'Сортировка'});
          bindMobileQTableLayout(brandLayer,{query:tools,totals:brandLayer.querySelector('.ui-table-totals'),table:tableHost,actions:brandLayer.querySelector('.inventory-counterparty-selection-actions')});
          const search=tools.querySelector('[name="mobileCompanyCatalogSearch"]');
          let visibleCategories=categories,filters={demand:'',availability:'',category:'',link:'',sku:'',barcode:'',unit:'',packageQuantity:'',price:'',purchase:'',note:''},sort='source',grouped=true;
          const expanded=new Map();
          const renderBrand=()=>{
            const stock=new Map(getInventoryItems().map(item=>[String(item.itemId),item]));
            const nameFor=row=>{
              const status=catalogLinkStatuses.get(String(row.id));
              return stock.get(String(status?.itemId||matchedCatalogItems?.get(String(row.id))))?.name||status?.shortName||row.shortName||row.name||'—';
            };
            const needle=String(search.value||'').trim().toLocaleLowerCase('ru-RU');
            const neededIds=filters.demand?new Set(inventoryOrderSuggestions(filters.demand).map(item=>String(item.itemId))):null;
            visibleCategories=stockSupplierVisibleCategories(categories,{needle,filters,sort,grouped,nameFor,company,linked:linkedCatalogIds||new Set(),matched:matchedCatalogItems||new Map(),neededIds,statuses:catalogLinkStatuses});
            const rows=[...visibleCategories.values()].flat();
            brandLayer.querySelector('[data-mobile-company-catalog-count]').textContent=String(rows.length)+' / '+selectedCatalogIds.size;
            tools.querySelector('[data-mobile-company-catalog-filter]').setAttribute('aria-pressed',String(Object.values(filters).some(Boolean)));
            tools.querySelector('[data-mobile-company-catalog-sort]').setAttribute('aria-pressed',String(sort!=='source'||!grouped));
            if(!rows.length){tableHost.innerHTML=emptyState('Товары не найдены');syncSelections();return;}
            const identity=row=>{
              const id=String(row.id),status=catalogLinkStatuses.get(id);
              const code=stock.get(String(status?.itemId))?.code||status?.code||'';
              const sku=[code,row.supplierSku].filter(Boolean).join(' · ');
              return '<button type="button" class="mobile-company-catalog-identity" data-company-product="'+escapeHtml(id)+'" aria-label="'+escapeHtml(row.name||nameFor(row))+'"><strong>'+escapeHtml(nameFor(row))+'</strong><small>'+escapeHtml(sku||'—')+' '+stockSupplierIndicator(id,linkedCatalogIds||new Set(),matchedCatalogItems||new Map())+'</small></button>';
            };
            tableHost.innerHTML=inventoryTable(rows,[
              {key:'select',label:'',narrow:true,render:row=>compactCheck({checked:selectedCatalogIds.has(String(row.id)),aria:'Выбрать '+row.name,data:'data-company-product-check="'+escapeHtml(row.id)+'"'})},
              {key:'name',label:'Наименование',render:identity},
              {key:'price',label:'Цена',render:row=>'<div class="mobile-company-catalog-price"><span>'+escapeHtml(money(row.listPrice)+' · '+supplierDiscount(row,company))+'</span><strong>'+escapeHtml(money(supplierEffectivePrice(row,company)))+'</strong></div>'},
              {key:'balance',label:'Остаток',render:row=>{
                const status=catalogLinkStatuses.get(String(row.id)),item=status?.status==='linked'?stock.get(String(status.itemId)):null;
                if(!item)return '—';
                const values=inventoryPurchaseStockLabels(item);
                return '<div class="mobile-company-catalog-price" title="'+escapeHtml('Критический / Желаемый: '+values.minimum+' / '+values.target)+'"><strong>'+escapeHtml(values.balance)+'</strong><span>'+escapeHtml(values.minimum+' / '+values.target)+'</span></div>';
              }},
            ],'Каталог',{columnLayout:true});
            const groups=[...visibleCategories].map(([category,items])=>({key:category,name:category,level:'group',rows:items}));
            // Ungrouped results remain ordinary rows; named categories use the shared hierarchy.
            if(groups.some(group=>group.name)){
              const named=groups.filter(group=>group.name).length;
              applyNestedTableHierarchy(tableHost,groups,{
                openGroup:group=>!group.name||Boolean(needle)||Object.values(filters).some(Boolean)||(expanded.has(group.key)?expanded.get(group.key):named===1),
                onToggle:(group,open)=>{if(!needle&&!Object.values(filters).some(Boolean))expanded.set(group.key,open);},
                decorateHeading:({group,tr,heading})=>{
                  if(!group.name){tr.style.display='none';return;}
                  heading.classList.add('mobile-company-catalog-group-heading');
                  heading.insertAdjacentHTML('afterbegin',compactCheck({checked:group.rows.every(row=>selectedCatalogIds.has(String(row.id))),aria:'Выбрать все позиции группы '+group.name,data:'data-company-category-check="'+escapeHtml(group.key)+'"'}));
                },
              });
            }
            syncSelections();
          };
          const syncSelections = () => {
            brandLayer?.querySelectorAll('[data-company-product-check]').forEach(check => {
              check.checked = selectedCatalogIds.has(String(check.dataset.companyProductCheck));
            });
            brandLayer?.querySelectorAll('[data-company-category-check]').forEach(check => {
              const rows = visibleCategories.get(check.dataset.companyCategoryCheck) || [];
              const selected = rows.filter(row => selectedCatalogIds.has(String(row.id))).length;
              check.checked = rows.length > 0 && selected === rows.length;
              check.indeterminate = selected > 0 && selected < rows.length;
            });
            const actions = brandLayer?.querySelector('.inventory-counterparty-selection-actions');
            if (selectedCatalogIds.size) actions?.removeAttribute('data-ui-action-hidden');
            else actions?.setAttribute('data-ui-action-hidden', '');
            if(actions)actions.hidden=!selectedCatalogIds.size;
            const create = brandLayer?.querySelector('[data-company-selection-card]');
            if (create) create.textContent = 'Создать карточку';
            brandLayer.querySelector('[data-mobile-company-catalog-count]').textContent=String([...visibleCategories.values()].flat().length)+' / '+selectedCatalogIds.size;
          };
          const linked = row => {
            catalogCache?.delete(String(companyId));
            linkedCatalogIds = readConfirmedLinks();
            selectedCatalogIds.delete(String(row.id));
            const item = getInventoryItems().find(entry => entry.supplierOffers?.some(offer =>
              String(offer.counterpartyId) === String(companyId)
                && String(offer.catalogItemId) === String(row.id)));
            catalogLinkStatuses.set(String(row.id), { status: 'linked', itemId: item?.itemId || '' });
            renderBrand();
            void refreshCatalogLinkStatuses().then(()=>{if(brandLayer.isConnected)renderBrand();}).catch(() => {});
          };
          tableHost.addEventListener('change',event=>{
            const check=event.target;
            if(check.matches('[data-company-category-check]')){
              for(const row of visibleCategories.get(check.dataset.companyCategoryCheck)||[]){
                if(check.checked)selectedCatalogIds.add(String(row.id));else selectedCatalogIds.delete(String(row.id));
              }
            }else if(check.matches('[data-company-product-check]')){
              const id=String(check.dataset.companyProductCheck);
              if(check.checked)selectedCatalogIds.add(id);else selectedCatalogIds.delete(id);
            }else return;
            syncSelections();
          });
          search.addEventListener('input',renderBrand);
          tools.querySelector('[data-mobile-company-catalog-filter]').addEventListener('click',event=>inventoryDesktopFilter(event.currentTarget,filters,state=>stockSupplierFilterFields(categories,state),value=>{filters=value;renderBrand();}));
          tools.querySelector('[data-mobile-company-catalog-sort]').addEventListener('click',event=>inventoryDesktopSort(event.currentTarget,STOCK_SUPPLIER_SORT_OPTIONS,sort,value=>{sort=value;renderBrand();},{items:[{label:'По группам',checked:grouped}],onChange:(_index,checked)=>{grouped=checked;renderBrand();}}));
          brandLayer?.querySelector('[data-company-selection-card]')?.addEventListener('click', () => {
            const rows = entries.filter(row => selectedCatalogIds.has(String(row.id)));
            if (rows.length) void openSelectedCatalogCards(company, rows, linked,
              row => matchedCatalogItems?.get(String(row.id)) || '');
          });
          brandLayer?.querySelector('[data-company-selection-bulk]')?.addEventListener('click', () => {
            const rows = entries.filter(row => selectedCatalogIds.has(String(row.id)));
            if (rows.length) openSupplierBulkEditor(company, rows, () => {
              selectedCatalogIds.clear();
              brandLayer?.v2Close?.();
              void showCatalog();
            });
          });
          brandLayer?.querySelector('[data-company-selection-delete]')?.addEventListener('click', () => {
            const ids = entries.filter(row => selectedCatalogIds.has(String(row.id)))
              .map(row => String(row.id));
            if (!ids.length) return;
            const confirm = mountModal(document.body, modal(
              '<p>Скрыть ' + ids.length + ' позиций? Их можно восстановить через «Скрытые».</p>' +
              '<p class="form-error" data-company-exclude-error role="alert"></p>' +
              actionBlock(button('Скрыть', { variant: 'delete-outline',
                data: 'data-company-exclude-apply' })),
              { title: 'Подтверждение скрытия', variant: 'x', xRole: 'action', surface: 'app' },
            ));
            const submit = confirm?.querySelector('[data-company-exclude-apply]');
            submit?.addEventListener('click', async () => {
              submit.disabled = true;
              const error = confirm.querySelector('[data-company-exclude-error]');
              try {
                await json('/' + urlId(companyId) + '/catalog/selection', {
                  method: 'POST', body: { rowIds: ids, excluded: true },
                });
                ids.forEach(id => selectedCatalogIds.delete(id));
                confirm.v2Close?.();
                brandLayer?.v2Close?.();
                await showCatalog();
              } catch (cause) {
                error.textContent = errText(cause);
                submit.disabled = false;
              }
            });
          });
          tableHost.addEventListener('click',event=>{
            const product=event.target.closest('[data-company-product]');
            if(!product)return;
            const row=byId.get(String(product.dataset.companyProduct));
            if(row)openCatalogProductDetails(row,catalogLinkStatuses.get(String(row.id)),company,()=>{
              brandLayer.v2Close?.();
              void showCatalog();
            });
          });
          renderBrand();
        });
      });
  };

  const showCatalog = async ({ preferCache = false } = {}) => {
    const currentRun = ++revision;
    const state = currentCompanyCache();
    const generation = state.generation;
    const list = host.querySelector('[data-company-catalog-list]');
    if (!list) return;
    const key = String(companyId);
    const cached = preferCache ? catalogCache?.get(key) : null;
    if (cached && Array.isArray(cached.statuses) && Date.now() - cached.at < 60000) {
      linkedCatalogIds = cached.linked === null ? null : new Set(cached.linked);
      matchedCatalogItems = cached.matched === null ? null : new Map(cached.matched);
      catalogLinkStatuses = new Map(cached.statuses);
      renderCatalog(cached.entries, list);
      return;
    } else {
      catalogCache?.delete(key);
      list.innerHTML = emptyState('Ассортимент', 'Загружаем…');
    }
    try {
      // Independent link classification and catalog pages can load in parallel.
      const statusesPromise = refreshCatalogLinkStatuses(currentRun).catch(() => false);
      const data = await json('/' + urlId(companyId) + '/catalog?skip=0&take=500');
      if (!layer.isConnected || !list.isConnected || currentRun !== revision) return;
      const entries = Array.isArray(data.items) ? [...data.items] : [];
      const count = Math.max(0, Number(data.count) || 0);
      // Older Core returns the original 100-row page and no pageSize.
      const pageSize = Math.max(1, Math.min(500, Number(data.pageSize) || 100));
      // Opening a brand must capture the complete assortment and confirmed
      // status map, not the first page or a partially loaded category.
      // Core supports up to 500 rows in one read. Use its explicit page size
      // instead of issuing ten 100-row requests for a 1000-item supplier.
      const parallel = 4;
      for (let skip = pageSize; skip < count; skip += pageSize * parallel) {
        const offsets = [];
        for (let offset = skip; offset < Math.min(count, skip + pageSize * parallel); offset += pageSize)
          offsets.push(offset);
        const pages = await Promise.all(offsets.map(offset =>
          json('/' + urlId(companyId) + '/catalog?skip=' + offset + '&take=500')));
        if (!layer.isConnected || !list.isConnected || currentRun !== revision) return;
        pages.forEach(page => entries.push(...(Array.isArray(page.items) ? page.items : [])));
        // Do not expose a clickable partial brand snapshot.
      }
      if (!layer.isConnected || !list.isConnected || currentRun !== revision) return;
      // The link-status query runs independently and must not block listing.
      // The stock snapshot is expensive and unnecessary when Core has already
      // classified catalog links. Read it only for a legacy server fallback.
      if (!(await statusesPromise)) {
        try {
          await loadInventory();
          linkedCatalogIds = readConfirmedLinks();
          matchedCatalogItems = findCatalogMatches(entries, getInventoryItems());
          catalogLinkStatuses = new Map(entries.map(row => {
            const id = String(row.id);
            const itemId = matchedCatalogItems.get(id);
            return [id, linkedCatalogIds.has(id)
              ? { status: 'linked', itemId: getInventoryItems().find(item =>
                item.supplierOffers?.some(offer =>
                  String(offer.counterpartyId) === String(companyId)
                    && String(offer.catalogItemId) === id))?.itemId || '' }
              : itemId ? { status: 'matched', itemId } : { status: 'unlinked', itemId: null }];
          }));
        } catch {
          linkedCatalogIds = null;
          matchedCatalogItems = null;
          catalogLinkStatuses = new Map();
        }
      }
      if (!layer.isConnected || !list.isConnected || currentRun !== revision) return;
      if (currentCompanyCache() !== state || state.generation !== generation || getAuthToken() !== state.token) return;
      renderCatalog(entries,list);
      catalogCache?.set(key, {
        at: Date.now(), entries,
        linked: linkedCatalogIds === null ? null : [...linkedCatalogIds],
        matched: matchedCatalogItems === null ? null : [...matchedCatalogItems],
        statuses: [...catalogLinkStatuses],
      });
    } catch (error) {
      if (layer.isConnected && currentRun === revision && list.isConnected)
        list.innerHTML = emptyState('Ассортимент недоступен', errText(error));
    }
  };

  const renderManualOffers = () => {
    const target=host.querySelector('[data-company-manual-offers]');
    if(!target||!layer.isConnected)return;
    target.innerHTML=manualSupplierList(companyId);
    target.hidden=!target.innerHTML;
    target.querySelectorAll('[data-manual-supplier-item]').forEach(control=>control.addEventListener('click',()=>{
      openManualSupplierOffer(control.dataset.manualSupplierItem,control.dataset.manualSupplierOffer,()=>{
        renderManualOffers();onChanged();
      });
    }));
  };
  const displayCompany = (preferCache = false) => {
    const assortment='<div data-company-manual-offers hidden></div><div data-company-catalog-list></div>';
    host.innerHTML = desktopCompany?assortment:v2Section('Представитель', counterpartyInformation(company)) +
      v2Section('Ассортимент', assortment);
    renderManualOffers();
    const stockReady=loadInventory({preferRecent:true}).then(renderManualOffers).catch(error=>{
      if(!layer.isConnected)return;
      const target=host.querySelector('[data-company-manual-offers]');
      if(target){target.hidden=false;target.innerHTML='<p class="form-error">'+escapeHtml(errText(error))+'</p>';}
    });
    void stockReady.then(()=>{if(layer.isConnected)void showCatalog({preferCache});});
  };
  const refresh = async () => {
    try { companies = await json(); }
    catch (error) { return openNotice({ title: 'Контрагенты', message: errText(error) }); }
    if (!layer.isConnected) return;
    company = companies.find(row => row.id === companyId);
    if (!company) { layer.v2Close?.(); onChanged(); return; }
    displayCompany();
  };
  const openCompanyProfile=()=>openCompanyEditor(company,saved=>{
    company={...company,...saved};
    catalogCache?.delete(String(companyId));
    displayCompany();
    onChanged();
  });
  if(!desktopCompany){
    const [tools] = setV2ZHeaderRows(layer,['<div class="ui-header-actions inventory-counterparty-header-actions">'+
      button('Заказ',{data:'data-company-order',aria:'Заказ'})+
      compactButton({kind:'hidden',data:'data-company-hidden',aria:'Скрытые позиции'})+
      compactButton({kind:'profile',data:'data-company-profile',aria:'Профиль контрагента'})+'</div>']);
    tools?.querySelector('[data-company-order]')?.addEventListener('click',async()=>{const {openOrderForCounterparty}=await import('./orders.js');if(layer.isConnected)openOrderForCounterparty(layer,company,()=>{onChanged();});});
    tools?.querySelector('[data-company-profile]')?.addEventListener('click',openCompanyProfile);
    tools?.querySelector('[data-company-hidden]')?.addEventListener('click',()=>void openExcludedCatalogItems());
  }
  // No second GET to open a company already present in the source list.
  if (Array.isArray(initialCompanies)) displayCompany(true);
  else void refresh();
  return layer;
}

// A compact X selects an existing counterparty. Only the article (SKU)
// can suggest a match; Core confirms the catalog-to-stock association.
const supplierMatchKey = value => String(value || '').trim().toLocaleUpperCase('ru-RU');

async function supplierCatalogRows(company) {
  const state = currentCompanyCache();
  const generation = state.generation;
  const cache = sharedCatalogCache;
  const key = String(company.id);
  const cached = cache.get(key);
  if (cached && Array.isArray(cached.entries) && Date.now() - cached.at < 60000)
    return cached.entries;
  const base = '/' + urlId(key) + '/catalog?take=500&skip=';
  const first = await json(base + '0');
  const entries = Array.isArray(first.items) ? [...first.items] : [];
  const count = Math.max(0, Number(first.count) || 0);
  const pageSize = Math.max(1, Math.min(500, Number(first.pageSize) || entries.length || 100));
  for (let skip = pageSize; skip < count; skip += pageSize * 4) {
    const offsets = [];
    for (let at = skip; at < Math.min(count, skip + pageSize * 4); at += pageSize)
      offsets.push(at);
    const pages = await Promise.all(offsets.map(at => json(base + at)));
    pages.forEach(page => entries.push(...(Array.isArray(page.items) ? page.items : [])));
  }
  if (currentCompanyCache() !== state || getAuthToken() !== state.token) throw new Error('Сеанс изменился.');
  if (state.generation === generation) cache.set(key, { at: Date.now(), entries });
  return entries;
}

// The Desktop order reads the same complete, paginated company catalog as Z2.
export async function loadInventoryOrderCatalog(name){
  const normalize=value=>String(value||'').trim().replace(/\s+/g,' ').toLocaleLowerCase('ru-RU');
  const companies=(await loadInventoryOrderCompanies()).filter(company=>normalize(company.name)===normalize(name));
  if(companies.length!==1)throw Error('Контрагент не найден или его название неоднозначно.');
  const company=companies[0],token=getAuthToken();
  const [entries,links]=await Promise.all([supplierCatalogRows(company),json('/'+urlId(company.id)+'/catalog/link-status')]);
  if(getAuthToken()!==token)throw Error('Сеанс изменился.');
  if(!Array.isArray(links?.statuses))throw Error('Связи каталога не подтверждены.');
  const statuses=new Map(links.statuses.map(status=>[String(status.catalogItemId),status]));
  const stock=new Map(getInventoryItems().map(item=>[String(item.itemId),item]));
  return {company,entries:entries.map(row=>{
    const status=statuses.get(String(row.id));
    const item=status?.status==='linked'?stock.get(String(status.itemId)):null;
    return {row,status,stock:item||null,price:supplierEffectivePrice(row,company)};
  })};
}
// Use the existing catalog ordering owner (including its link verification).
export async function createInventoryOrderFromCatalog(company,rows,quantities,prices,note,pending,onOrderAttempt){
  const latest=(await loadInventoryOrderCompanies()).filter(row=>String(row.id)===String(company.id));
  if(latest.length!==1||latest[0].name!==company.name)throw Error('Контрагент изменился. Откройте заказ повторно.');
  return applyStockSupplierSelection(latest[0],rows,quantities,pending,()=>{},onOrderAttempt,new Map(),{prices,note});
}

// Exact persisted catalog link only. Do not guess by SKU/name or overwrite stock data.
export async function loadLinkedSupplierBarcodes(items){
  const token=getAuthToken(),catalogs=new Map(),values=new Map();
  for(const item of items){
    if(String(item.barcode||'').trim())continue;
    const offer=item.supplierOffers?.find(row=>item.primaryOfferId&&String(row.offerId)===String(item.primaryOfferId)&&row.counterpartyId&&row.catalogItemId);
    if(!offer)continue;
    const direct=String(offer.barcode??offer.supplierBarcode??'').trim();
    if(direct){values.set(String(item.itemId),direct);continue;}
    const key=String(offer.counterpartyId);
    if(!catalogs.has(key))catalogs.set(key,supplierCatalogRows({id:key}));
    const matches=(await catalogs.get(key)).filter(row=>String(row.id)===String(offer.catalogItemId));
    if(token!==getAuthToken())throw new Error('Сеанс изменился.');
    if(matches.length!==1)continue;
    const barcode=String(matches[0].barcode??'').trim();
    if(barcode)values.set(String(item.itemId),barcode);
  }
  return values;
}

function uniqueSupplierMatches(item, rows, companyId) {
  const sku = supplierMatchKey(item?.sku);
  if (!item?.itemId || !sku) return [];
  const stockItems = getInventoryItems();
  // A repeated article on either side is ambiguous; barcode and name
  // must never be used as fallback identity.
  if (stockItems.filter(entry => supplierMatchKey(entry.sku) === sku).length !== 1)
    return [];
  const candidates = rows.filter(row => supplierMatchKey(row.supplierSku) === sku);
  if (candidates.length !== 1) return [];
  return candidates.filter(row => !stockItems.some(entry =>
    String(entry.itemId) !== String(item.itemId) && (entry.supplierOffers || []).some(offer =>
      String(offer.counterpartyId) === String(companyId) &&
      String(offer.catalogItemId) === String(row.id))));
}

async function confirmSupplierCatalogLink(company, row, itemId, unitsPerOffer = null) {
  const original = getInventoryItems().find(item => String(item.itemId) === String(itemId));
  if (!original) throw new Error('Складская позиция не найдена.');
  // Repeat the canonical transaction even for an existing association:
  // Core updates supplier price/discount and makes this offer primary.
  const response = await json('/' + urlId(company.id) + '/catalog/' + urlId(row.id) + '/link', {
    method: 'POST', body: { itemId,...(original.code?{code:original.code}:{}), ...(unitsPerOffer>0?{unitsPerOffer}:{}) },
  });
  if (String(response?.itemId || '') !== String(itemId) || !response?.offerId)
    throw new Error('Core не подтвердил привязку складской единицы.');
  invalidateInventoryNavigationCache();
  await loadInventory();
  const saved = getInventoryItems().find(item => String(item.itemId) === String(itemId));
  const offer = (saved?.supplierOffers || []).find(entry =>
    String(entry.counterpartyId) === String(company.id)
    && String(entry.catalogItemId) === String(row.id));
  if (!offer?.offerId || String(offer.offerId)!==String(response.offerId))
    throw new Error('Связь с позицией контрагента не подтверждена. Обновите склад.');
  return saved;
}

// A Q is needed only when the supplier product cannot be matched uniquely.
// It contains the supplier product list, not a second supplier picker or
// controls for creating counterparties.
function openSupplierProductMatchQ(company, itemId, entries, onSaved = () => {}) {
  const layer = mountModal(document.body, modal(
    field({ name: 'supplierProductSearch', type: 'search',
      placeholder: 'Найти товар по названию, артикулу или штрихкоду' }) +
    '<div data-supplier-product-match-results></div>' +
    '<p class="form-error" data-supplier-product-match-error role="alert"></p>',
    { title: 'Товары поставщика', variant: 'q', surface: 'app' },
  ));
  if (!layer) return;
  const search = layer.querySelector('[name="supplierProductSearch"]');
  const results = layer.querySelector('[data-supplier-product-match-results]');
  const error = layer.querySelector('[data-supplier-product-match-error]');
  let linking = false;
  const render = () => {
    const needle = String(search?.value || '').trim().toLocaleLowerCase('ru-RU');
    const visible = needle ? entries.filter(row =>
      [row.name, row.supplierSku, row.barcode, row.brand, row.manufacturer]
        .some(value => String(value || '').toLocaleLowerCase('ru-RU').includes(needle))) : entries;
    results.innerHTML = visible.length
      ? v2ListEntries(visible.slice(0, 100).map(row => v2ListEntry({
          title: row.name || 'Товар',
          subtitle: [row.supplierSku && 'Арт. ' + row.supplierSku,
            row.barcode && 'Штрихкод ' + row.barcode].filter(Boolean).join(' · '),
          rightTop: money(row.effectivePrice ?? row.listPrice),
          interactive: true, data: 'data-supplier-product-match="' + escapeHtml(row.id) + '"',
          aria: 'Связать ' + (row.name || 'Товар'),
        })))
      : emptyState('Товары не найдены', entries.length
        ? 'Измените поиск.' : 'У этого контрагента нет позиций в каталоге.');
    results.querySelectorAll('[data-supplier-product-match]').forEach(control =>
      control.addEventListener('click', async () => {
        if (linking) return;
        const row = visible.find(value => String(value.id) === control.dataset.supplierProductMatch);
        if (!row) return;
        linking = true;
        control.disabled = true;
        error.textContent = '';
        try {
          await confirmSupplierCatalogLink(company, row, itemId);
          layer.v2Close?.(); onSaved();
        } catch (cause) {
          error.textContent = errText(cause);
        } finally {
          linking = false;
          if (control.isConnected) control.disabled = false;
        }
      }));
  };
  search?.addEventListener('input', render);
  render();
  return layer;
}

export async function openSupplierAssociation(itemId, onSaved = () => {}, anchor = null, { companyOnly = false } = {}) {
  const token = getAuthToken();
  const active = () => token === getAuthToken() && (!anchor || anchor.isConnected);
  let companies;
  try { companies = await loadCompanies(); }
  catch (cause) { if(active())return openNotice({ title:'Контрагенты', message:errText(cause) }); return; }
  if (!active()) return;
  if (!getInventoryItems().some(entry=>String(entry.itemId)===String(itemId))) return openNotice({title:'Склад',message:'Товар не найден.'});
  const offersFor = companyId => (getInventoryItems().find(entry=>String(entry.itemId)===String(itemId))?.supplierOffers || [])
    .filter(offer=>offer.isActive!==false && String(offer.counterpartyId)===String(companyId));
  const companyList = companyOnly
    ? checkList(companies.map(company=>({value:String(company.id),label:company.name,checked:offersFor(company.id).length>0,data:'data-associate-membership'})),{className:'ui-check-list--dense'})
    : list({className:'ui-list--dense',items:companies.map(company=>({
      title:company.name, interactive:true,
      data:'data-associate-company="'+escapeHtml(String(company.id))+'"',
      aria:'Выбрать '+company.name,
    }))});
  const layer = mountModal(anchor || document.body, modal(
    '<div class="supplier-association-tools">'+compactButton({kind:'add',data:'data-associate-create title="Добавить контрагента"',aria:'Добавить контрагента'})+'</div>'+
    companyList+'<p class="form-error" data-supplier-association-error role="alert"></p>',
    {title:'Контрагенты',variant:'x',surface:'app',xRole:'picker',className:'desktop-q-action-popup supplier-association-picker'}
  ));
  if (!layer) return;
  const error = layer.querySelector('[data-supplier-association-error]');
  const choices = [...layer.querySelectorAll('[data-associate-company]')];
  const checks = [...layer.querySelectorAll('[data-associate-membership]')];
  if(companyOnly)initCheckList(layer);
  const create = layer.querySelector('[data-associate-create]');
  let linking = false;
  const openCompanyOffer = company => {
    layer.v2Close?.();
    if(active())openManualSupplierOffer(itemId,null,()=>{if(active())onSaved();},{company});
  };
  create?.addEventListener('click',()=>{
    if(linking||!active())return;
    layer.v2Close?.();
    openInventoryCounterpartyCreation(async company=>{
      if(!active()||!company?.id)return;
      try{openCompanyOffer(company);}
      catch(cause){if(active())openNotice({title:'Контрагент создан',message:'Не удалось привязать к товару. '+errText(cause)});}
    });
  });
  // Membership changes are independent of catalogue matching and primary-price selection.
  // Keep the list open; render only Core-confirmed checkbox states.
  const syncChecks = () => {
    checks.forEach(control=>{
      control.checked=offersFor(control.value).length>0;
      control.closest('.ui-check-list__item')?.classList.toggle('is-checked',control.checked);
      control.disabled=linking;
    });
    if(create)create.disabled=linking;
  };
  checks.forEach(control=>control.addEventListener('change',async()=>{
    if(linking||!active()){syncChecks();return;}
    const company=companies.find(row=>String(row.id)===control.value);
    if(!company){syncChecks();return;}
    const checked=control.checked;
    linking=true;error.textContent='';syncChecks();
    try{
      if(checked){openCompanyOffer(company);return;}
      else {
        for(const offer of offersFor(company.id)){
          if(!active())return;
          await archiveInventorySupplierOffer(itemId,offer.offerId);
        }
      }
      if(!active())return;
      if((offersFor(company.id).length>0)!==checked)throw Error('Сервер не подтвердил изменение связи.');
      onSaved();
    }catch(cause){
      if(active()){
        try{await loadInventory();}catch{}
        if(layer.isConnected)error.textContent=errText(cause);
        onSaved();
      }
    }finally{linking=false;if(layer.isConnected)syncChecks();}
  }));
  choices.forEach(control=>control.addEventListener('click',async()=>{
    if(linking||!active())return;
    const company=companies.find(row=>String(row.id)===control.dataset.associateCompany);
    if(!company)return;
    linking=true; choices.forEach(row=>{row.disabled=true;}); if(create)create.disabled=true; error.textContent='';
    try {
      const rows=await supplierCatalogRows(company);
      if(!layer.isConnected||!active())return;
      const fresh=getInventoryItems().find(entry=>String(entry.itemId)===String(itemId));
      if(!fresh)throw Error('Товар не найден.');
      const candidates=uniqueSupplierMatches(fresh,rows,company.id);
      if(!rows.length){openCompanyOffer(company);return;}
      else if(candidates.length===1)await confirmSupplierCatalogLink(company,candidates[0],itemId);
      else {
        layer.v2Close?.();
        if(active())openSupplierProductMatchQ(company,itemId,rows,onSaved);
        return;
      }
      if(layer.isConnected)layer.v2Close?.();
      if(active())onSaved();
    }catch(cause){if(layer.isConnected)error.textContent=errText(cause);}
    finally{linking=false;choices.forEach(row=>{if(row.isConnected)row.disabled=false;});if(create?.isConnected)create.disabled=false;}
  }));
  return layer;
}

function counterpartyCardFields(company = {}) {
  const files = Array.isArray(company.priceLists) ? company.priceLists : [];
  const ready = files.find(file => file.parserStatus === 'READY');
  const positionCount = Number(ready?._count?.rows);
  return [
    { value: 'name', label: 'Название', text: company.name || '' },
    { value: 'kind', label: 'Тип', text: kindLabel(company.kind) },
    { value: 'files', label: 'Файлы', text: String(files.length) + ' файл.' },
    { value: 'positions', label: 'Позиции', text: Number.isFinite(positionCount) && ready?._count?.rows != null
      ? String(positionCount) : '' },
    { value: 'contactName', label: 'Представитель', text: company.contactName || '' },
    { value: 'phone', label: 'Телефон', text: company.phone || '' },
    { value: 'email', label: 'Email', text: company.email || '' },
    { value: 'website', label: 'Сайт', text: company.website || '' },
    { value: 'discountPercent', label: 'Скидка по договору',
      text: company.discountPercent == null ? ''
        : Number(company.discountPercent)
          .toLocaleString('ru-RU', { maximumFractionDigits: 4 }) + '%' },
  ];
}

function counterpartyCardAppearance() {
  const saved = getCardAppearanceTemplate(COUNTERPARTY_CARD_SCOPE)?.appearance;
  if (!saved) return COUNTERPARTY_CARD_DEFAULT;
  // Existing user layouts stay intact: fill only one empty cell for the new
  // supplier discount; never move or replace a configured card field.
  const appearance = normalizeEntityCardAppearance(saved);
  const columns = ['left', 'center', 'right'];
  if (appearance.lines.some(row => columns.some(col => row.cells[col].field === 'discountPercent')))
    return appearance;
  const preferred = [[6, 'left'], [6, 'right'], [6, 'center']];
  for (let i = 8; i >= 0; i--) for (const column of columns)
    if (!preferred.some(([row, col]) => row === i && col === column))
      preferred.push([i, column]);
  const spot = preferred.find(([row, column]) => !appearance.lines[row].cells[column].field);
  if (spot) {
    const [row, column] = spot;
    appearance.lines[row].cells[column] = {
      ...appearance.lines[row].cells[column],
      field: 'discountPercent', size: 'm', color: '#FFFFFF',
    };
  }
  return appearance;
}

function openCounterpartyAppearance(root, sample, onSaved = () => {}) {
  return openEntityCardAppearanceQ(root, {
    title: 'Вид',
    typeOptions: [{ value: COUNTERPARTY_CARD_SCOPE, label: 'Контрагент' }],
    initialType: COUNTERPARTY_CARD_SCOPE,
    resolve: () => ({
      appearance: counterpartyCardAppearance(),
      fields: counterpartyCardFields(sample),
    }),
    save: async ({ appearance }) => {
      saveCardAppearanceTemplate(COUNTERPARTY_CARD_SCOPE, { appearance });
    },
    allowPhoto: false,
    onSaved,
  });
}

export async function renderCounterparties(root) {
  const desktop=inventoryDesktop(root);
  root.innerHTML = page([
    workspaceHeaderContext({
      title: 'Контрагенты',
      v: null,
      c: null,
    }),
    '<div data-counterparties-list></div>',
  ]);
  const host = root.querySelector('[data-counterparties-list]');
  const searchField=field({name:'inventoryCounterpartySearch',type:'search',placeholder:'Название контрагента',data:'data-inventory-counterparty-search aria-label="Поиск по названию контрагента"'});
  const filterAction={kind:'filter',data:'data-counterparty-list-filter',aria:'Фильтр'};
  const sortAction={kind:'sort',data:'data-counterparty-list-sort',aria:'Сортировка'};
  const mobileTools='<div class="ui-header-action-stack"><div class="ui-header-actions">'+button(VIEW_ICON,{variant:'secondary',data:'data-counterparty-desktop-view',aria:'Вид'})+button(DATA_EXCHANGE_ICON,{variant:'secondary',data:'data-counterparty-desktop-excel',aria:'Обмен данными'})+button('+',{data:'data-counterparty-add',aria:'Новый контрагент'})+'</div><div class="ui-header-query"><div class="ui-search-field">'+searchField+'</div>'+
    compactButton({...filterAction,data:filterAction.data+' aria-haspopup="dialog" aria-pressed="false"'})+
    compactButton({...sortAction,data:sortAction.data+' aria-haspopup="dialog"'})+'</div></div>';
  let header=desktop?inventoryDesktopHeader(root,'Контрагенты',searchField,[
    filterAction,sortAction,
    {label:VIEW_ICON,className:'v2-desktop-tool-icon',data:'data-counterparty-desktop-view',aria:'Вид'},
    {label:DATA_EXCHANGE_ICON,className:'v2-desktop-tool-icon',data:'data-counterparty-desktop-excel',aria:'Excel'},
    {label:'+',className:'v2-desktop-tool-primary',data:'data-counterparty-add',aria:'Новый контрагент'},
  ]):setV2ZHeaderRows(root,[mobileTools])[0];
  if(!desktop&&!header){host?.insertAdjacentHTML('beforebegin',mobileTools);header=root;}
  // In-memory supplier cache is bound to the current authenticated session.
  const state = currentCompanyCache();
  const catalogCache = sharedCatalogCache;
  let currentCompanies = [];
  let kindFilter='', sort='original';
  const sortOptions=[
    {value:'original',label:'По умолчанию'},
    {value:'name-asc',label:'По названию: А–Я'},
    {value:'name-desc',label:'По названию: Я–А'},
  ];
  const search=header?.querySelector('[data-inventory-counterparty-search]');
  const renderCards = () => {
    if (!host?.isConnected) return;
    const query=String(search?.value||'').trim().toLocaleLowerCase('ru');
    const makeCard=company=>entityVisualCard({
        appearance: counterpartyCardAppearance(),
        fields: counterpartyCardFields(company),
        interactive: true,
        data: 'data-counterparty-open="' + escapeHtml(company.id) + '"',
        aria: 'Открыть контрагента ' + company.name,
    });
    const visible=currentCompanies.filter(company=>{
      const kind=TYPES.some(type=>type.value===company.kind)?company.kind:'OTHER';
      return (!kindFilter||kind===kindFilter)&&(!query||String(company.name||'').toLocaleLowerCase('ru').includes(query));
    });
    if(sort!=='original')visible.sort((a,b)=>(sort==='name-desc'?-1:1)*String(a.name||'').localeCompare(String(b.name||''),'ru',{sensitivity:'base',numeric:true}));
    host.innerHTML=visible.length
      ?(desktop?cards=>entityCardRail(cards,{className:'inventory-counterparty-rail'}):entityCardStack)(visible.map(makeCard))
      :(query||kindFilter)?emptyState('Контрагенты не найдены'):emptyState('Контрагентов пока нет','Нажмите +, чтобы создать компанию.');
    if(desktop)bindDesktopRailControls(host.querySelector('.inventory-counterparty-rail'),{prefix:'inventory-counterparty-rail',label:'контрагент'});
    host.querySelectorAll('[data-counterparty-open]').forEach(node => {
      node.addEventListener('click', () => {
        void openCompany(node.dataset.counterpartyOpen, root, show,
          { initialCompanies: currentCompanies, catalogCache });
      });
    });
  };
  const show = async (invalidate = true, prepared = null) => {
    // Create/edit/import invalidates the cached list; navigation does not.
    if (invalidate === true) {
      catalogCache.clear();
      const state = currentCompanyCache();
      state.rows = null;
      state.at = 0;
      state.generation++;
    }
    if (!currentCompanies.length) host.innerHTML = emptyState('Контрагенты', 'Загружаем…');
    try {
      const companies = await (prepared || loadCompanies({ force: invalidate === true }));
      if (!root.isConnected || currentCompanyCache() !== state || getAuthToken() !== state.token) return;
      currentCompanies = Array.isArray(companies) ? companies : [];
      renderCards();
    } catch (cause) { host.innerHTML = emptyState('Контрагенты недоступны', errText(cause)); }
  };
  header?.querySelector('[data-counterparty-desktop-view]')?.addEventListener('click',()=>openCounterpartyAppearance(root,currentCompanies[0]||{},renderCards));
  header?.querySelector('[data-counterparty-desktop-excel]')?.addEventListener('click',event=>openCounterpartyExcelMenu(event.currentTarget,{getCompanies:()=>currentCompanies,onSaved:show}));
  const create=()=>openCompanyEditor(null,()=>{void show();});
  (header?.querySelector('[data-counterparty-add]')||root.querySelector('[data-counterparty-add]'))?.addEventListener('click',create);
  search?.addEventListener('input',renderCards);
  header?.querySelector('[data-counterparty-list-filter]')?.addEventListener('click',event=>{
    inventoryDesktopFilter(event.currentTarget,{counterpartyListKind:kindFilter},values=>select({
      label:'Тип контрагента',name:'counterpartyListKind',value:values.counterpartyListKind,
      options:[{value:'',label:'Все типы'},...TYPES],
    }),values=>{kindFilter=values.counterpartyListKind;renderCards();});
  });
  header?.querySelector('[data-counterparty-list-sort]')?.addEventListener('click',event=>{
    inventoryDesktopSort(event.currentTarget,sortOptions,sort,value=>{sort=value;renderCards();});
  });
  // Run independent data requests together. Cards still wait for the
  // appearance template before rendering, without a serial network waterfall.
  const companiesPromise = loadCompanies();
  const appearancePromise = loadAuxiliaryState('service').catch(() => {});
  // Attach handlers to both immediately; even if either fails before the
  // other finishes, no unhandled promise is left behind.
  await Promise.allSettled([companiesPromise, appearancePromise]);
  await show(false, companiesPromise);
  window.dispatchEvent(new CustomEvent('va-tools:v2-context-changed'));
  return () => {};
}
