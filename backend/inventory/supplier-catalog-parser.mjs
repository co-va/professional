import ExcelJS from 'exceljs';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const MAX_FILE = 8 * 1024 * 1024;
const MAX_ROWS = 10000;
const COLUMNS = [
  'supplierSku','name','manufacturer','brand','category','supplierNote',
  'supplierAvailable','listPrice','retailPrice','actualPrice','discountPercent',
  'unit','packageQuantity','barcode','suggestedOrderQuantity',
];
const HEADERS = {
  supplierSku: ['артикул','артикул поставщика','код товара','код продукта','sku','article','item code'],
  name: ['наименование','наименование товара','название','название товара','номенклатура','товар','продукт','product','description','name'],
  manufacturer: ['производитель','manufacturer'],
  brand: ['бренд','марка','brand'],
  category: ['категория','группа','раздел','category'],
  supplierNote: ['комментарии','комментарий','примечание','описание','новинка','note'],
  supplierAvailable: ['есть нет на складе','наличие у поставщика','наличие','доступность','есть нет','availability','in stock'],
  listPrice: ['цена','прайс','прайсовая цена','цена прайс','цена руб','цена бцо','бцо','оптовая цена','base price','wholesale','price','list price'],
  retailPrice: ['ррц','цена ррц','розничная цена','рекомендованная розничная цена','retail price','msrp'],
  actualPrice: ['цена закупки','цена со скидкой','фактическая цена','закупочная цена','purchase price'],
  discountPercent: ['скидка','скидка %','discount','discount %'],
  unit: ['единица','ед изм','единица измерения','ед','unit'],
  packageQuantity: ['в упаковке','количество в упаковке','номинал','фасовка','упаковка','package quantity'],
  barcode: ['штрихкод','штрих код','ean','barcode'],
  suggestedOrderQuantity: ['кол во штук','количество заказа','количество штук','количество','qty','order quantity'],
};
const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

function plain(value) {
  if (value == null) return '';
  if (typeof value === 'object') {
    const o = value;
    if (o.result != null) return plain(o.result);
    if (o.text != null) return plain(o.text);
    if (Array.isArray(o.richText)) return o.richText.map((p) => plain(p)).join('');
    return '';
  }
  return String(value).trim();
}
function normal(value) {
  return plain(value).toLocaleLowerCase('ru-RU').replace(/[.,:;()№*/\\-]/g, ' ').replace(/\s+/g, ' ').trim();
}
function amount(value, field, row, errors, max = 1e12) {
  const raw = plain(value).replace(/[\s\u00a0\u202f₽]/g, '').replace(/руб(?:лей|ля|\.)?/gi, '');
  if (!raw) return null;
  const s = raw.includes(',') ? raw.replace(/\./g, '').replace(',', '.') : raw;
  const n = Number(s);
  if (!Number.isFinite(n) || n < 0 || n > max) {
    errors.push('Строка ' + row + ': неверное значение «' + field + '»');
    return null;
  }
  return n;
}
function supplierAvailability(value) {
  const raw = normal(value);
  if (['да','есть','в наличии','доступен','доступно','1','yes','true'].includes(raw)) return true;
  if (['нет','отсутствует','нет в наличии','нет на складе','0','no','false'].includes(raw)) return false;
  return null;
}

const supplierWeightColumns={
  grossWeight:['масса брутто','вес брутто','брутто','gross weight'],
  tareWeight:['масса тары','вес тары','тара','tare weight'],
  netWeight:['масса нетто','вес нетто','нетто','net weight'],
};
function weightColumn(label){
  for(const [key,names] of Object.entries(supplierWeightColumns)){
    if(names.some(name=>[name+' г',name+' гр',name+' g',name+' грамм'].includes(label)))return key+'Grams';
    if(names.some(name=>[name+' кг',name+' kg'].includes(label)))return key+'Kg';
    if(names.includes(label))return key+'Explicit';
  }
  return null;
}
function supplierWeights(values){
  const result={};
  for(const key of Object.keys(supplierWeightColumns)){
    for(const [suffix,unit] of [['Grams','г'],['Kg','кг'],['Explicit','']]){
      const raw=plain(values[key+suffix]).trim().toLowerCase();
      if(!raw)continue;
      const match=raw.match(/^([0-9][0-9\s]*(?:[.,][0-9]+)?)\s*(кг|kg|г|гр\.?|g|грамм(?:ов|ы)?)?$/iu);
      if(!match||!match[2]&&!unit)continue;
      const value=Number(match[1].replace(/\s/gu,'').replace(',','.'));
      const factor=/^(кг|kg)$/iu.test(match[2]||unit)?1000:1;
      const grams=value*factor;
      if(Number.isFinite(grams)&&grams<=1e9)result[key]=Math.round(grams*1000)/1000;
      if(Object.hasOwn(result,key))break;
    }
  }
  return result;
}
function mapRow(values, position, errors, meta = {}) {
  const name = plain(values.name).slice(0, 300);
  if (!name) { errors.push('Строка ' + position + ': нет наименования'); return null; }
  const size = amount(values.packageQuantity, 'В упаковке', position, errors);
  if (size !== null && size <= 0) errors.push('Строка ' + position + ': количество в упаковке должно быть больше нуля');
  return {
    position, name,
    supplierSku: plain(values.supplierSku).slice(0, 160),
    manufacturer: plain(values.manufacturer).slice(0, 160),
    brand: (plain(values.brand) || meta.brand || '').slice(0, 160),
    category: (plain(values.category) || meta.category || '').slice(0, 200),
    supplierNote: plain(values.supplierNote).slice(0, 2000),
    sourceSheet: (meta.sourceSheet || '').slice(0, 160),
    sourceRow: meta.sourceRow ?? null,
    supplierAvailable: supplierAvailability(values.supplierAvailable),
    barcode: plain(values.barcode).slice(0, 160),
    unit: plain(values.unit).slice(0, 24),
    packageQuantity: size && size > 0 ? size : null,
    ...(meta.catalogWeights?supplierWeights(values):{}),
    listPrice: amount(values.listPrice, 'Цена БЦО/прайса', position, errors),
    retailPrice: normal(values.retailPrice) === 'не для продажи'
      ? null : amount(values.retailPrice, 'РРЦ', position, errors),
    suggestedOrderQuantity: amount(values.suggestedOrderQuantity, 'Количество для заказа', position, errors),
    actualPrice: amount(values.actualPrice, 'Моя закупочная цена', position, errors),
    discountPercent: amount(values.discountPercent, 'Скидка', position, errors, 100),
  };
}

function detectColumn(label) {
  if (/(?:^| )бцо(?: |$)|базов.*цен/i.test(label)) return 'listPrice';
  if (/(?:^| )ррц(?: |$)|рекомендованн.*рознич/i.test(label)) return 'retailPrice';
  for (const key of COLUMNS) if (HEADERS[key].some((name) => normal(name) === label)) return key;
  return null;
}

async function parseExcel(data,catalogWeights=false) {
  const workbook = new ExcelJS.Workbook();
  try { await workbook.xlsx.load(data); }
  catch { return { format: 'xlsx', status: 'NEEDS_TEMPLATE', rows: [], errors: ['Не удалось прочитать Excel. Используйте шаблон .xlsx.'] }; }
  const rows = [], errors = [], terms = [];
  const supplierNames = new Set();
  // An order form can have hidden lookup/helper sheets. Choose the actual priced
  // supplier sheets, never import auxiliary SKU lists as additional products.
  const definitions = workbook.worksheets.map((sheet) => {
    let header = 0;
    let mapping = {};
    for (let n = 1; n <= Math.min(30, sheet.rowCount); n++) {
      const candidate = {};
      sheet.getRow(n).eachCell({ includeEmpty: false }, (cell, index) => {
        const label=normal(cell.value);
        const key=detectColumn(label)||(catalogWeights?weightColumn(label):null);
        if (key && candidate[key] == null) candidate[key] = index;
      });
      if (candidate.name && (candidate.listPrice || candidate.retailPrice || candidate.actualPrice || candidate.supplierSku)) {
        header = n; mapping = candidate; break;
      }
    }
    return { sheet, header, mapping, priced: Boolean(mapping.listPrice || mapping.retailPrice || mapping.actualPrice) };
  });
  const priced = definitions.some(d => d.header && d.priced);
  const eligible = definitions.filter(d => d.header && (!priced || d.priced));
  if (!eligible.length) {
    return { format: 'xlsx', status: 'NEEDS_TEMPLATE', rows: [], errors: [
      'Не найдены колонки наименования и цены/артикула. Перенесите данные в шаблон Excel.',
    ] };
  }
  for (const { sheet, header, mapping } of eligible) {
    let brand = '', category = '';
    let sheetSupplier = '';
    const headerCells = sheet.getRow(header);
    let supplierColumn = 0;
    headerCells.eachCell({ includeEmpty: false }, (cell, index) => {
      if (['контрагент', 'поставщик', 'supplier'].includes(normal(cell.value)))
        supplierColumn = index;
    });
    for (let n = 1; n < header; n++) {
      sheet.getRow(n).eachCell({ includeEmpty: false }, (cell) => {
        const phrase = plain(cell.value);
        if (/минимальн.*сумм.*заказ/i.test(phrase)) terms.push(sheet.name + ': ' + phrase.slice(0, 500));
        const inlineSupplier = phrase.match(/^(?:контрагент|поставщик|supplier)\s*[:：]\s*(.+)$/i);
        if (inlineSupplier) sheetSupplier = inlineSupplier[1].trim().slice(0, 160);
        else if (/^(?:контрагент|поставщик|supplier)\s*[:：]?$/i.test(phrase)) {
          const next = plain(sheet.getRow(n).getCell(cell.col + 1).value);
          if (next) sheetSupplier = next.slice(0, 160);
        }
      });
    }
    for (let n = header + 1; n <= sheet.rowCount; n++) {
      const source = sheet.getRow(n);
      if (supplierColumn) {
        const cellSupplier = plain(source.getCell(supplierColumn).value).slice(0, 160);
        if (cellSupplier) sheetSupplier = cellSupplier;
      }
      const keys=catalogWeights?[...COLUMNS,...Object.keys(supplierWeightColumns).flatMap(key=>['Grams','Kg','Explicit'].map(unit=>key+unit))]:COLUMNS;
      const values = Object.fromEntries(keys.map((key) =>
        [key, mapping[key] ? source.getCell(mapping[key]).value : '']));
      // Supplier's unlabeled helper column may mark a product as new.
      if (!values.supplierNote) {
        let newArrival = false;
        source.eachCell({ includeEmpty: false }, (cell) => {
          if (normal(cell.value) === 'новинка') newArrival = true;
        });
        if (newArrival) values.supplierNote = 'Новинка';
      }
      const name = plain(values.name);
      const sku = plain(values.supplierSku);
      const price = plain(values.listPrice) || plain(values.retailPrice) || plain(values.actualPrice);
      const barcode = plain(values.barcode);
      if (!name && !sku && !price && !barcode) continue;
      if (!barcode && !price && /^\d{1,3}[.)]\s*/.test(name)) {
        // Brand and numbered collection headings are not catalog items.
        if (sku) brand = sku.slice(0, 160);
        category = name.slice(0, 200);
        continue;
      }
      if (!sku && !barcode && !price) {
        // Text-only section heading, never an orderable product.
        if (name) category = name.slice(0, 200);
        continue;
      }
      if (!name) {
        errors.push('Лист «' + sheet.name + '», строка ' + n + ': отсутствует наименование');
        continue;
      }
      if (!sku && !barcode && !price) continue;
      const row = mapRow(values, rows.length + 1, errors, { brand, category, sourceSheet: sheet.name, sourceRow: n, catalogWeights });
      if (row) {
        rows.push(row);
        if (sheetSupplier) supplierNames.add(sheetSupplier);
      }
      if (rows.length > MAX_ROWS) throw new Error('Слишком большой прайс: максимум 10 000 строк');
    }
  }
  if (!rows.length) errors.push('В файле нет строк товаров.');
  if (new Set([...supplierNames].map(value => normal(value))).size > 1)
    errors.push('В файле несколько поставщиков. Загрузите прайс каждого отдельно.');
  return { format: 'xlsx', status: errors.length ? 'NEEDS_TEMPLATE' : 'READY',
    rows: errors.length ? [] : rows, errors, terms: terms.join(' | ').slice(0, 3000),
    supplierName: supplierNames.size ? [...supplierNames][0] : '' };
}
async function parsePdf(data) {
  const parse = require('pdf-parse');
  let result;
  try { result = await parse(data, { max: 100 }); }
  catch {
    // A scanned, unusual or extractor-incompatible PDF is still a valid
    // supplier original. Preserve it and request a structured Excel template;
    // never invent or silently drop catalog rows from a failed extraction.
    return { format: 'pdf', status: 'NEEDS_TEMPLATE', rows: [],
      errors: ['Не удалось извлечь таблицу из PDF. Оригинал будет сохранён; для каталога используйте шаблон Excel.'] };
  }
  if (result.numpages > 100) throw new Error('PDF: максимум 100 страниц');
  const errors = [], rows = [];
  // PDF is not a table format. Parse only lines with a clearly separated final price.
  const lines = result.text.split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
  for (let n = 0; n < lines.length; n++) {
    const match = lines[n].match(/^(?:(\S+)\s{2,})?(.{3,}?)\s{2,}(\d[\d\s.,]*)\s*(?:₽|руб\.?)?$/i);
    if (!match) continue;
    const row = mapRow({ supplierSku: match[1] || '', name: match[2], listPrice: match[3],
      manufacturer: '', brand: '', category: '', supplierNote: '', supplierAvailable: '',
      barcode: '', unit: '', packageQuantity: '', retailPrice: '', suggestedOrderQuantity: '',
      actualPrice: '', discountPercent: '' }, n + 1, errors);
    if (row) rows.push(row);
    if (rows.length > MAX_ROWS) throw new Error('Слишком большой прайс: максимум 10 000 строк');
  }
  // Never silently treat an OCR scan or ambiguous PDF layout as the complete catalog.
  const looksComplete = rows.length >= 1 && !errors.length && lines.length <= rows.length * 3 + 10;
  if (!looksComplete) return { format: 'pdf', status: 'NEEDS_TEMPLATE', rows: [], errors: [
    'PDF сохранится как оригинал. Таблицу невозможно надёжно распознать полностью: перенесите её в шаблон Excel.',
  ] };
  return { format: 'pdf', status: 'READY', rows, errors: [] };
}
function validFile(file) {
  if (!file?.buffer || !file.size || file.size > MAX_FILE || file.buffer.length !== file.size) {
    throw new Error('Выберите файл Excel или PDF размером до 8 МБ');
  }
  const name = file.originalname.toLowerCase();
  if (name.endsWith('.xlsx') && file.buffer[0] === 0x50 && file.buffer[1] === 0x4b) return 'xlsx';
  if (name.endsWith('.pdf') && file.buffer.subarray(0, 5).toString('ascii') === '%PDF-') return 'pdf';
  throw new Error('Поддерживаются Excel .xlsx и PDF. Для .xls используйте шаблон .xlsx');
}


export async function planSupplierCatalogFile({base64,filename,catalogWeights=false}){
  if(typeof base64!=='string'||typeof filename!=='string')throw Error('Выберите файл Excel или PDF.');
  const buffer=Buffer.from(base64,'base64');
  const format=validFile({buffer,size:buffer.length,originalname:filename});
  return format==='xlsx'?parseExcel(buffer,catalogWeights===true):parsePdf(buffer);
}
