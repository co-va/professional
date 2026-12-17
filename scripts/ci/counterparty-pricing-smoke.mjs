import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { desktopExcelActionLabel } from '../../ui/buttons/index.js';
import { normalizeEntityCardAppearance, entityVisualCard } from '../../ui/cards/entity-card-constructor.js';

const source = readFileSync('core/inventory/counterparties.js', 'utf8');
const part = source.slice(source.indexOf('function supplierEffectivePrice('),
  source.indexOf('const SUPPLIER_CATALOG_EDIT_FIELDS ='));
assert.ok(part.startsWith('function supplierEffectivePrice('), 'Supplier price calculation exists');
const { supplierEffectivePrice, supplierDiscount } = new Function(part +
  '\nreturn {supplierEffectivePrice,supplierDiscount};')();
assert.equal(supplierEffectivePrice({listPrice:1500}, {discountPercent:10}), 1350);
assert.equal(supplierEffectivePrice({listPrice:1500,discountPercent:0}, {discountPercent:10}), 1500,
  'Explicit product exception overrides general contract discount');
assert.equal(supplierEffectivePrice({listPrice:1500,appliedDiscountPercent:12.5},
  {discountPercent:10}), 1312.5);
assert.equal(supplierEffectivePrice({listPrice:1500}, {}),1500);
assert.equal(supplierEffectivePrice({listPrice:null},{}),null);
assert.equal(supplierDiscount({discountPercent:0}, {discountPercent:10}), '0%');
assert.match(source, /label: 'Скидка по договору', name: 'discountPercent'/,
  'Agreement percentage is edited as part of the counterparty');
assert.match(source, /options: companyDiscountOptions\(discount\)/,'Use the approved percentage selector');
const discountOptionsSource=source.slice(source.indexOf('function companyDiscountOptions('),source.indexOf('const COUNTERPARTY_LINKS'));
const discountOptions=new Function(discountOptionsSource+';return companyDiscountOptions;')();
const percentages=discountOptions('');
assert.equal(percentages.length,101);
assert.deepEqual(percentages[0],{value:'',label:'Без скидки'});
assert.deepEqual(percentages.slice(1).map(row=>row.label),Array.from({length:100},(_,i)=>(i+1)+'%'));
assert.ok(discountOptions('12.5').some(row=>row.value==='12.5'&&row.label==='12,5%'),'Do not silently change a saved fractional agreement');
assert.match(source, /input\.discountPercent = discount;/,
  'Counterparty edit sends the validated percentage to Core');
const mismatchSource = source.slice(source.indexOf('function counterpartyFieldMismatch('),
  source.indexOf('export function openInventoryCounterpartyCreation('));
const counterpartyFieldMismatch = new Function(mismatchSource +
  '\nreturn counterpartyFieldMismatch;')();
const savedCompany = {
  name: 'Supplier', kind: 'SUPPLIER', contactName: 'Representative',
  phone: '+7', email: 'test@example.com', website: 'site.test', note: 'Agreement',
  discountPercent: '12.5000',
};
assert.equal(counterpartyFieldMismatch({ ...savedCompany, discountPercent: 12.5 }, savedCompany), '',
  'Core decimals serialized as strings must compare numerically');
assert.equal(counterpartyFieldMismatch({ ...savedCompany, discountPercent: 13 }, savedCompany),
  'Скидка по договору', 'An ignored Core discount must be detected');
assert.equal(counterpartyFieldMismatch({ ...savedCompany, website: 'other.example', discountPercent: 12.5 },
  savedCompany), 'Сайт', 'Every other form field must also be verified');
assert.equal(counterpartyFieldMismatch({ ...savedCompany, discountPercent: null },
  { ...savedCompany, discountPercent: null }), '', 'Unset discount is valid');
assert.match(source, /const stored = \(await json\(\)\)\.find/,
  'Editor must re-read persisted Core data after a successful HTTP request');
assert.match(source, /if \(mismatch\) throw new Error/,
  'Missing server-side fields must not be silently accepted');
assert.doesNotMatch(source, /Скидка по договору: не указана/,
  'Missing optional agreement must not appear as technical text');
const profileAction = source.slice(source.indexOf('const openCompanyProfile='),source.indexOf('// No second GET'));
assert.match(profileAction,/openCompanyEditor\(company,saved=>/,'The profile action opens the contact editor');
assert.match(source,/openProfile:openCompanyProfile/,'The assortment links to the profile without duplicating its contacts');
assert.match(source,/title: company\.name,/,'Catalogue keeps the actual supplier name');
assert.match(source,/field\(\{ label: 'Контактное лицо', name: 'contactName', value: company\.contactName/);
for (const name of ['companyPhones','companyTelegrams','companyEmails']) {
  assert.match(source,new RegExp("repeatedField\\(\\{[^\\n]*name:'"+name+"'"),'The profile preserves repeated contacts: '+name);
}

// Agreement must be available both as a selectable field and on the face of
// supplier cards, even when an older custom layout has unused slots.
const defaultSource = source.slice(source.indexOf('const COUNTERPARTY_CARD_SCOPE ='),
  source.indexOf('const TYPES ='));
const supplierCardSource = source.slice(source.indexOf('function counterpartyCardFields('),
  source.indexOf('function openCounterpartyAppearance('));
const buildCard = new Function('getCardAppearanceTemplate', 'normalizeEntityCardAppearance',
  'kindLabel', defaultSource + supplierCardSource +
  '\nreturn { counterpartyCardFields, counterpartyCardAppearance };');
const companyWithDiscount = { name: 'Тест поставщик', discountPercent: 15 };
const base = buildCard(() => null, normalizeEntityCardAppearance, kind => kind);
assert.equal(base.counterpartyCardFields(companyWithDiscount)
  .find(item => item.value === 'discountPercent')?.text, '15%',
  'Agreement field must be available to the shared card constructor');
assert.equal(base.counterpartyCardFields({ discountPercent: 0 })
  .find(item => item.value === 'discountPercent')?.text, '0%',
  'Explicit zero discount is displayed, not hidden');
assert.equal(base.counterpartyCardFields({})
  .find(item => item.value === 'discountPercent')?.text, '',
  'No agreement must leave the supplier card field empty');
assert.equal(normalizeEntityCardAppearance(base.counterpartyCardAppearance())
  .lines[6].cells.left.field, 'discountPercent', 'Default card shows the discount immediately');
const rendered = entityVisualCard({
  appearance: base.counterpartyCardAppearance(),
  fields: base.counterpartyCardFields(companyWithDiscount),
});
assert.match(rendered, />15%<\/span>/, 'Actual supplier card HTML must show 15% without clipping-prone prose');
assert.doesNotMatch(rendered, /Скидка по договору: 15%/,
  'Card field is compact; the field selector retains its full label');
const savedLayout = normalizeEntityCardAppearance({ lines: [
  { cells: { left: { field: 'name' }, right: { field: 'files' } } },
  {}, {}, {}, {}, {}, { cells: { left: { field: 'contactName' } } }, {}, {},
] });
const savedCopy = JSON.stringify(savedLayout);
const custom = buildCard(() => ({ appearance: savedLayout }),
  normalizeEntityCardAppearance, kind => kind);
const customAppearance = custom.counterpartyCardAppearance();
assert.equal(customAppearance.lines[0].cells.left.field, 'name');
assert.equal(customAppearance.lines[0].cells.right.field, 'files');
assert.equal(customAppearance.lines[6].cells.left.field, 'contactName',
  'Existing custom card fields must not be moved or replaced');
assert.ok(customAppearance.lines.some(row =>
  Object.values(row.cells).some(cell => cell.field === 'discountPercent')),
  'Legacy custom cards must show the agreement in an unused cell');
assert.equal(JSON.stringify(savedLayout), savedCopy,
  'The stored custom card cannot be mutated when rendering');

assert.doesNotMatch(source, /purchasePriceSample|listPriceSample|openSupplierAgreement/,
  'Obsolete sample-price calculator and its separate Q must not return');
assert.doesNotMatch(source, /id: 'discount'/,
  'Agreement discount is in the company editor rather than a separate menu');
assert.match(source,/compactButton\(\{kind:'hidden',data:'data-company-hidden title="Скрытые позиции"/);
assert.match(source,/hiddenControl\?\.addEventListener\('click',[\s\S]*?openHidden\?\.\(!hiddenCatalog\)/);
assert.match(source,/openHidden:hidden=>void showCatalog\(\{hidden\}\)/);
assert.match(source,/hidden\?'excluded=true&':''/,'Hidden positions query only the selected supplier and dataset');
assert.match(source,/rowIds:rows.map\(row=>String\(row.id\)\),excluded:true/);
assert.match(source,/setRowsHidden\(\[\.\.\.selected\],false\)/);
assert.match(source,/openCounterpartyFiles\(company\?\[company\]:getCompanies\(\),onSaved\)/);
assert.match(source,/const openCompanyProfile=\(\)=>openCompanyEditor\(company,saved=>/);
assert.match(source,/data-company-profile title="Профиль контрагента"/);
assert.match(source,/querySelector\('\[data-company-profile\]'\)\?\.addEventListener\('click',\(\)=>openProfile\?\.\(\)\)/);
assert.match(source,/openCounterpartyExcelMenu\(anchor,\{company,/);
// Root and Z2 use the same anchored menu. Test the actual action callbacks,
// rather than the removed root V and its obsolete string labels.
const rootTools = source.slice(source.indexOf('export async function renderCounterparties('));
assert.match(rootTools,/data-counterparty-desktop-view[^]*?aria:'Вид'/,
  'Global toolbar retains View');
assert.match(rootTools,/querySelector\('\[data-counterparty-desktop-view\]'\)\?\.addEventListener\('click',\(\)=>openCounterpartyAppearance/,
  'View invokes the existing appearance editor');
assert.match(rootTools,/querySelector\('\[data-counterparty-desktop-excel\]'\)\?\.addEventListener\('click',event=>openCounterpartyExcelMenu\(event.currentTarget,\{getCompanies:\(\)=>currentCompanies,onSaved:show\}\)/,
  'Global Excel uses the common menu and the current loaded company list');
const excelSource=source.slice(source.indexOf('function openCounterpartyExcelMenu('),source.indexOf('function openCounterpartyFiles('));
const buildExcelMenu=new Function('openImport','download','openCounterpartyFiles','mountModal','modal','button','desktopExcelActionLabel','openNotice','errText',
  excelSource+'\nreturn openCounterpartyExcelMenu;');
const excelCompanies=[{id:'supplier-a',name:'A'},{id:'supplier-b',name:'B'}];
const excelOnSaved=()=>{};
for(const company of [null,excelCompanies[1]]) {
  for(const action of ['import','template','history']) {
    const calls=[],tools=[],handlers=new Map(),anchor={};let closes=0;
    const layer={
      querySelector(selector){return {addEventListener(event,callback){assert.equal(event,'click');handlers.set(selector,callback);}};},
      v2Close(){closes++;}
    };
    const open=buildExcelMenu(
      (onSaved,fixedCompany)=>calls.push(['import',onSaved,fixedCompany]),
      (path,name)=>calls.push(['template',path,name]),
      (companies,onSaved)=>calls.push(['history',companies,onSaved]),
      (target,markup)=>{assert.equal(target,anchor);return layer;},
      (markup,options)=>{assert.equal(options.variant,'x');assert.equal(options.xRole,'action');return markup;},
      (label,options)=>{tools.push({label,...options});return '<button>'+label+'</button>';},
      desktopExcelActionLabel,
      error=>assert.fail(JSON.stringify(error)), error=>String(error));
    assert.equal(open(anchor,{company,getCompanies:()=>excelCompanies,onSaved:excelOnSaved}),layer);
    assert.deepEqual(tools.map(tool=>tool.data),['import','template','history'].map(id=>'data-counterparty-excel-action="'+id+'"'),
      'Exactly Upload, Template, History in that order; no export or duplicate menu');
    for(let i=0;i<tools.length;i++){
      assert.equal(tools[i].label,desktopExcelActionLabel(['import','template','history'][i]),'Canonical label and pictogram');
      assert.equal(tools[i].variant,'secondary','Approved shared action-row appearance');
    }
    const callback=handlers.get('[data-counterparty-excel-action="'+action+'"]');
    assert.equal(typeof callback,'function','Each action must be wired');
    callback();
    assert.equal(closes,1,'Menu closes once before the action runs');
    const expected=action==='import'?['import',excelOnSaved,company]:action==='template'?['template','/template/xlsx','counterparties-template.xlsx']:['history',company?[company]:excelCompanies,excelOnSaved];
    assert.deepEqual(calls,[expected],'Correct operation and global/selected supplier scope');
  }
}
assert.match(desktopExcelActionLabel('template'),/Скачать шаблон/);
assert.match(desktopExcelActionLabel('history'),/История загрузок/);
assert.match(source, /importExcel\('\/preview', file\)/,
  'Preview is sent to Core before choosing a supplier');
assert.match(source, /counterpartyId = chosenCompany\(\)/,
  'User must choose an existing supplier or enter a name');
assert.match(source, /importExcel\('', file,/,
  'Global import must use the Core global upload endpoint');
assert.doesNotMatch(source, /openImportGuidance|data-counterparty-pick-file|openImport\(company\s*,/,
  'Old supplier-scoped upload flow must be absent');
assert.doesNotMatch(source, /data-company-excluded-open|removedCount/,
  'No duplicate restore action in the supplier catalog surface');
assert.match(source, /function openSupplierProductEditor\(/,
  'The single-position editor is retained');
assert.match(source,/data-company-catalog-bulk/,'Bulk action is available in the shared catalog editor');
assert.match(source,/if\(!editingNames\|\|busy\|\|orderUncertain\|\|!selected.size\)return/);
assert.match(source,/data-company-catalog-choice="stock"[\s\S]*?data-company-catalog-choice="hide"/);
const hideAction=source.slice(source.indexOf('const confirmHide='),source.indexOf('const openViewApply='));
assert.match(hideAction,/Их можно восстановить через «Скрытые»/);
assert.match(hideAction,/variant:'x',xRole:'action',surface:'app'/);
assert.doesNotMatch(hideAction,/variant:'q'|<h[1-6]|v2-q-title|modal-title/);
assert.match(hideAction,/data-company-exclude-apply/);
assert.match(hideAction,/catalog\/selection/);
assert.doesNotMatch(source,/openSupplierBatchPrices|data-company-selection-prices/);
const massSource = source.slice(source.indexOf('const SUPPLIER_CATALOG_EDIT_FIELDS ='),
  source.indexOf('function openSupplierProductEditor('));
const editor = new Function(massSource +
  '\nreturn {SUPPLIER_CATALOG_EDIT_FIELDS, supplierCatalogEditValue, supplierCatalogValueMatches};')();
assert.equal(editor.SUPPLIER_CATALOG_EDIT_FIELDS.length, 13,
  'The canonical fields include independent shortName without replacing the supplier name');
assert.deepEqual(editor.SUPPLIER_CATALOG_EDIT_FIELDS.map(item => item.value), [
  'name', 'shortName', 'supplierSku', 'barcode', 'manufacturer', 'brand', 'category',
  'listPrice', 'retailPrice', 'discountPercent', 'unit', 'packageQuantity', 'supplierNote',
]);
const discountField = editor.SUPPLIER_CATALOG_EDIT_FIELDS.find(item => item.value === 'discountPercent');
const priceField = editor.SUPPLIER_CATALOG_EDIT_FIELDS.find(item => item.value === 'listPrice');
const packageField = editor.SUPPLIER_CATALOG_EDIT_FIELDS.find(item => item.value === 'packageQuantity');
assert.equal(editor.supplierCatalogEditValue(discountField, '12,5'), 12.5);
assert.equal(editor.supplierCatalogEditValue(discountField, '0'), 0);
assert.equal(editor.supplierCatalogEditValue(discountField, ''), null,
  'Empty individual bulk field must leave its record untouched');
assert.throws(() => editor.supplierCatalogEditValue(discountField, '120'), /Проверьте значение/);
assert.throws(() => editor.supplierCatalogEditValue(priceField, '-3'), /Проверьте значение/);
assert.throws(() => editor.supplierCatalogEditValue(packageField, '0'), /Проверьте значение/);
assert.equal(editor.supplierCatalogValueMatches('12.5000', 12.5, discountField), true);
assert.doesNotMatch(massSource,
  /twoColumnLayout\(|inventory-audit-value-heading|inventory-audit-value-line|data-edit-row|v2Section\(row\.name/,
  'Do not recreate stocktake geometry or per-item selector forms');
// The approved table stages an edit only for each selected row, and saves through one shared path.
const draftSource=source.slice(source.indexOf('const openBulkDraft='),source.indexOf('const sync=',source.indexOf('const openBulkDraft=')));
assert.match(draftSource,/for\(const id of selected\)/);
assert.match(draftSource,/catalogEdits.set\(id,patch\)/);
assert.doesNotMatch(draftSource,/catalog\/bulk|method:'PUT'/,'No saved write before applying the table draft');
const saveSource=source.slice(source.indexOf('function stockSupplierCatalogPatchValue('),source.indexOf('function stockSupplierTable('));
const createSaver=(json,getAuthToken=()=> 'token')=>new Function('json','getAuthToken','urlId',saveSource+
 '\nreturn saveStockSupplierCatalogEdits;')(json,getAuthToken,encodeURIComponent);
const rows=new Map([['a',{id:'a',name:'A',supplierAvailable:false,unit:'уп.'}],
  ['b',{id:'b',name:'B',supplierAvailable:false,unit:'уп.'}],['untouched',{id:'untouched',name:'C',unit:'уп.'}]]);
const draftCases=[
  ['unit','шт.',['a','b']],
  ['supplierAvailable','true',['a']],
];
const drafts=new Map();
for(const [field,value,ids] of draftCases){
  const events=new Map(),kind={value:''},val={value:''};
  const submit={disabled:true},valueHost={hidden:true,innerHTML:''};
  let closes=0,renders=0;
  const form={elements:{catalogBulkField:kind,catalogBulkValue:val},
    querySelector:key=>key==='[data-catalog-bulk-value]'?valueHost:submit,
    addEventListener:(type,fn)=>events.set(type,fn)};
  const popup={querySelector:()=>form,v2Close:()=>closes++};
  const selected=new Set(ids);
  const scope={editingNames:true,busy:false,orderUncertain:false,selected,hiddenCatalog:false,
    escapeHtml:String,mountModal:()=>popup,modal:x=>x,actionBlock:x=>x,button:x=>x,
    applySelection:()=>assert.fail('Catalog editing cannot add to stock'),
    byId:rows,catalogEdits:drafts,render:()=>renders++};
  new Function(...Object.keys(scope),saveSource+draftSource+'\nreturn openBulkDraft;')(...Object.values(scope))({});
  assert.equal(submit.disabled,true,'No action without selected field and value');
  kind.value=field;
  events.get('change')({target:kind});
  assert.equal(valueHost.hidden,false);
  assert.equal(submit.disabled,true);
  val.value=value;
  events.get('change')({target:val});
  assert.equal(submit.disabled,false);
  await events.get('submit')({preventDefault(){}});
  assert.equal(closes,1);
  assert.equal(renders,1);
  assert.equal(selected.size,0);
}
assert.deepEqual([...drafts],[['a',{unit:'шт.',supplierAvailable:true}],['b',{unit:'шт.'}]]);
assert.equal(rows.get('a').unit,'уп.','The staged editor does not mutate saved rows');
const requests=[];
const save=createSaver(async (url,options)=>{
  requests.push([url,options]);
  return {id:url.split('/').at(-1),...options.body};
});
await save({id:'supplier-1'},drafts,rows);
assert.deepEqual(requests,[['/supplier-1/catalog/a',{method:'PUT',body:{supplierAvailable:true,unit:'шт.'}}],
  ['/supplier-1/catalog/b',{method:'PUT',body:{unit:'шт.'}}]]);
assert.equal(rows.get('a').supplierAvailable,true);
assert.equal(rows.get('b').supplierAvailable,false);
assert.equal(rows.get('untouched').unit,'уп.');
assert.equal(drafts.size,0,'Only server-confirmed changes clear drafts');
const unconfirmed=new Map([['a',{unit:'уп.'}]]);
await assert.rejects(createSaver(async()=>({id:'a',unit:'шт.'}))({id:'supplier-1'},unconfirmed,rows),/не подтверждено/);
assert.equal(unconfirmed.get('a').unit,'уп.');
assert.equal(rows.get('a').unit,'шт.','Wrong acknowledgment cannot change stored UI values');

assert.match(source, /openSupplierRow\(node\.dataset\.companyProduct/);
assert.match(source, /openSupplierProductEditor\(company,row,/);
assert.doesNotMatch(source, /if \(check\) check\.click\(\);/);
const detail = source.slice(source.indexOf('function openSupplierProductEditor('),
  source.indexOf('function catalogItemList('));
for (const label of ["'Цена, ₽'","'Скидка'","'РРЦ, ₽'","Цена, РРЦ и цена со скидкой"])
  assert.ok(detail.includes(label), 'Supplier detail missing ' + label);
assert.match(detail, /net\.value=money\(supplierEffectivePrice\(priced,company\)\)/);
assert.doesNotMatch(detail, /row\.actualPrice|updateInventoryItem/);

// Counterparty detail performance contract: repeat opening does not repeat the
// same catalog/warehouse requests, and the list paints before link hydration.
assert.match(source, /let sharedCatalogCache = new Map\(\)/);
assert.match(source, /companyCache\.token !== token[\s\S]*?sharedCatalogCache = new Map\(\)/,
  'Changing account replaces, rather than reuses, the session cache');
assert.match(source, /professional:auth-logout[\s\S]*?sharedCatalogCache = new Map\(\)/);
assert.match(source, /currentCompanyCache\(\) !== state \|\| state\.generation !== generation/,
  'Obsolete catalog requests cannot populate the current cache');
assert.match(source, /if \(cached && Array\.isArray\(cached\.statuses\) && Date\.now\(\) - cached\.at < 60000\)/,
  'Entries alone must not be treated as verified catalog links');
assert.match(source, /initialCompanies: currentCompanies, catalogCache/,
  'The loaded company list is reused when opening the supplier detail');
assert.match(source, /catalogCache\.clear\(\)/,
  'Cache must be invalidated after supplier create, edit or Excel import');
assert.match(source, /catalogCache\?\.delete\(key\)/,
  'Editing or hiding supplier products must bypass the previous catalog snapshot');
const companyPart = source.slice(source.indexOf('async function openCompany('),
  source.indexOf('// A compact X selects an existing counterparty.', source.indexOf('async function openCompany(')));
assert.match(companyPart, /for \(let skip = pageSize; skip < count; skip \+= pageSize \* parallel\)/,
  'Catalog pages load in bounded batches, not one-by-one');
assert.match(companyPart, /await statusesPromise[\s\S]*?renderCatalog\(entries,list,hidden\);/,
  'Clickable brands appear only after link classification and the complete catalog');

// Exercise the actual account-cache reset, including an old in-flight map.
const cacheSource = source.slice(source.indexOf('const COMPANY_CACHE_MS'),source.indexOf('const COUNTERPARTY_CARD_SCOPE'));
let token = 'account-a';
let onLogout;
const sessionCache = new Function('getAuthToken','window',cacheSource+'\nreturn {currentCompanyCache, map:()=>sharedCatalogCache};')(()=>token,{addEventListener:(_,fn)=>{onLogout=fn;}});
const oldState = sessionCache.currentCompanyCache();
const oldMap = sessionCache.map();
oldMap.set('same-company',{entries:['private-a']});
token='account-b';
const newState=sessionCache.currentCompanyCache();
assert.notEqual(newState,oldState);
assert.notEqual(sessionCache.map(),oldMap);
oldMap.set('late-response',{entries:['private-a']});
assert.equal(sessionCache.map().size,0);
onLogout();
assert.equal(sessionCache.map().size,0);
const mockState={token:'test-session',generation:0};
const catalogCalls = [];
const catalogLayers = [];
const catalogCache = new Map();
let stockReads = 0;
let deferStatuses = null;
const catalogRows = offset => Array.from({ length: Math.min(100, 250 - offset) },
  (_, index) => ({
    id: 'row' + (offset + index), name: 'Product ' + (offset + index),
    brand: 'BRAND', supplierSku: String(offset + index),
  }));
const mockCatalogJson = async path => {
  catalogCalls.push(path);
  if (path.endsWith('/catalog/link-status')) {
    if (deferStatuses) await new Promise(resolve => { deferStatuses.resolve = resolve; });
    return { statuses: [] };
  }
  if (path.includes('/catalog?skip=')) {
    const skip = Number(new URLSearchParams(path.split('?')[1]).get('skip'));
    return { count: 250, items: catalogRows(skip) };
  }
  throw new Error('Redundant counterparty list or unexpected request: ' + path);
};
function mockSupplierLayer() {
  const list = { isConnected: true, innerHTML: '', querySelectorAll: () => [],setAttribute(){},removeAttribute(){} };
  const host = { innerHTML: '',
    querySelector: selector => selector === '[data-company-catalog-list]' ? list : null };
  const layer = { isConnected: true,
    querySelector: selector => selector === '[data-counterparty-detail]' ? host
      : selector === '[data-company-actions]' ? { addEventListener() {} } : null,
    v2Close() { this.isConnected = false; } };
  catalogLayers.push({ layer, list, host });
  return layer;
}
const mockOpenCompany = new Function('json', 'workspaceHeaderContext',
  'mountV2ZLayer', 'v2ZLayer', 'v2Section', 'counterpartyInformation', 'emptyState',
  'companyCatalogCategories', 'openStockSupplierBrand', 'urlId', 'escapeHtml', 'openNotice','errText',
  'getInventoryItems', 'loadInventory', 'currentCompanyCache', 'getAuthToken', 'inventoryDesktop','setV2ZHeaderRows','button','compactButton', companyPart + '\nreturn openCompany;')(
  mockCatalogJson, ({ title }) => title, mockSupplierLayer, content => content,
  (title, content) => '<section>' + title + ': ' + content + '</section>',
  company => company.contactName, () => '<LOADING>',
  entries => new Map([['BRAND', new Map([['', entries]])]]),
  (_company,_name,brands,_changed,{zHost})=>{zHost.innerHTML='<READY>'+brands.size;return {replaceRows(){}};},
  value => value, value => value, () => null, String, () => [],
  async options => { assert.equal(options?.preferRecent,true,'Manual offers reuse recent stock snapshot'); stockReads++; }, () => mockState, () => mockState.token, () => false,
  () => [{querySelector:()=>({addEventListener(){}})}],()=>'<button>',()=>'<compact>');
const supplierForCache = { id: 'test-company', name: 'Supplier', contactName: 'Svetlana' };
const tickCatalog = async () => { for (let n = 0; n < 50; n++) await Promise.resolve(); };
deferStatuses = {};
await mockOpenCompany(supplierForCache.id, {}, () => {},
  { initialCompanies: [supplierForCache], catalogCache });
await tickCatalog();
assert.doesNotMatch(catalogLayers[0].list.innerHTML, /<READY>/,
  'A new catalog must not expose clickable brands before classification finishes');
assert.equal(catalogCache.size, 0, 'Incomplete status hydration must not mark cache as fully ready');
deferStatuses.resolve();
deferStatuses = null;
await tickCatalog();
assert.match(catalogLayers[0].list.innerHTML, /<READY>/,'Complete and classified catalog becomes visible');
assert.equal(catalogCache.get(supplierForCache.id)?.entries?.length, 250);
assert.equal(catalogCalls.length, 4,
  'First opening requests three pages and statuses, not supplier list or entire stock');
assert.equal(stockReads, 1,
  'Manual offers use one preferRecent stock snapshot; link-status success must not trigger a second stock read');
const requestCount = catalogCalls.length;
await mockOpenCompany(supplierForCache.id, {}, () => {},
  { initialCompanies: [supplierForCache], catalogCache });
await tickCatalog();
assert.equal(catalogCalls.length, requestCount,
  'Repeat opening a fresh supplier must not refetch the same unchanged catalog');
assert.match(catalogLayers[1].list.innerHTML, /<READY>/,
  'Cached assortment is rendered without another catalog round-trip');
catalogCache.get(supplierForCache.id).at = Date.now() - 61_000;
deferStatuses = {};
await mockOpenCompany(supplierForCache.id, {}, () => {},
  { initialCompanies: [supplierForCache], catalogCache });
await tickCatalog();
assert.doesNotMatch(catalogLayers[2].list.innerHTML, /<READY>/,
  'Expired classification does not expose a stale clickable catalog');
deferStatuses.resolve();
deferStatuses = null;
await tickCatalog();
assert.match(catalogLayers[2].list.innerHTML, /<READY>/,'Refreshed classified assortment becomes visible');
assert.equal(catalogCalls.length, requestCount + 4, 'Older cache must refresh from server');
catalogCache.set(supplierForCache.id,{at:Date.now(),entries:[{id:'unverified'}]});
await mockOpenCompany(supplierForCache.id, {}, () => {},
  { initialCompanies: [supplierForCache], catalogCache });
await tickCatalog();
assert.equal(catalogCalls.length, requestCount + 8,
  'An entries-only cache must not skip verification of links');

console.log('PASS: supplier list price, agreement discount, item exception, bulk update and stock isolation');

assert.ok(source.includes('effectiveFrom:effectiveFrom()'),'Import submits explicitly selected effective date');
assert.ok(source.includes("method:'PUT',body:{effectiveFrom:date.value}"),'Catalog dates are editable through Core');

