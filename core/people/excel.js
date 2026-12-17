import { downloadBlob } from '../excel/scoped.js';
import { openNotice } from '../../ui/ui.js';
import { openTransferMenu, openTransferExport, confirmTransferTemplate, chooseTransferFile } from '../excel/transfer-ui.js';
import { apiRequest } from '../auth.js';
import { getPersonPriceCondition } from './data.js';
import { openContactImportUpload, openContactImportBatches } from './contact-import-review.js';

function message(error) {
  if (error instanceof Error && error.message && !/HTTP|fetch|network|404|500|502|503|JSON|API|Failed to|Prisma|SQL|P20\d+|transaction|sourceKey|tenantId|stack|undefined|constraint|database/i.test(error.message))
    return error.message;
  return 'Не удалось выполнить действие. Повторите попытку.';
}
function notice(error) {
  openNotice({ title: 'Контакты', message: message(error) });
}
async function request(path, body) {
  const response = await apiRequest('/data-transfer/' + path, {
    method: 'POST', body: JSON.stringify(body),
  });
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    const reason = Array.isArray(data.message) ? data.message[0] : data.message;
    throw new Error(typeof reason === 'string' && reason.length < 240 ? reason
      : 'Не удалось обработать файл');
  }
  return response;
}
async function getWorkbook(rows, template = false) {
  const response = await request('table', { domain: 'people', rows, template });
  downloadBlob(await response.blob(), template ? 'Контакты-шаблон.xlsx' : 'Контакты.xlsx');
}
function birthdayLabel(value) {
  const raw=String(value||'').trim();
  const full=/^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
  if(full)return full[3]+'.'+full[2]+'.'+full[1];
  const partial=/^(\d{2})-(\d{2})$/.exec(raw);
  return partial?partial[2]+'.'+partial[1]:raw;
}
function contactRows(people) {
  return (Array.isArray(people) ? people : []).map(person => ({
    uei: String(person.uei || ''),
    name: String(person.name || ''),
    surname: String(person.surname || ''),
    gender: person.gender === 'female' ? 'Ж'
      : person.gender === 'male' ? 'М' : '',
    birthday: birthdayLabel(person.birthDate),
    // Export only an active personal percentage, never duplicate a program's
    // historical rate as a new independently assigned manual discount.
    discountPercent: String(getPersonPriceCondition(person).sources
      .find(source => source.type === 'personal')?.percent || ''),
    phone: String(person.phones?.[0] || ''),
    additionalPhone: String(person.phones?.[1] || ''),
    email: String(person.emails?.[0] || ''),
    additionalEmail: String(person.emails?.[1] || ''),
    telegram: String(person.telegrams?.[0] || ''),
    additionalTelegram: String(person.telegrams?.[1] || ''),
    note: String(person.note || ''),
    personKey: String(person.key || ''),
  }));
}
const CONTACT_EXPORT_COLUMNS = [
  ['uei', 'Код клиента'],
  ['name', 'Имя'], ['surname', 'Фамилия'],
  ['gender', 'Пол'], ['birthday', 'Дата рождения'],
  ['discountPercent', 'Скидка, %'],
  ['phone', 'Телефон'], ['additionalPhone', 'Дополнительный телефон'],
  ['email', 'Email'], ['additionalEmail', 'Дополнительный Email'],
  ['telegram', 'Telegram'], ['additionalTelegram', 'Дополнительный Telegram'],
  ['note', 'Примечание'],
];

function getCsv(rows) {
  const encodeCell = (value) => {
    let raw = String(value ?? '').replaceAll('\u0000', '');
    // Spreadsheet applications can execute CSV values beginning with a formula sign.
    // Keep names, phone numbers and comments as text, not executable formulas.
    if (/^[\s\u0009\r\n]*[=+\-@]/.test(raw)) raw = "'" + raw;
    return '"' + raw.replaceAll('"', '""') + '"';
  };
  const columns = CONTACT_EXPORT_COLUMNS;
  const lines = [
    columns.map(([, label]) => label),
    ...rows.map(row => columns.map(([field]) => row[field])),
  ];
  return '\uFEFF' + lines.map(row => row.map(encodeCell).join(';')).join('\r\n');
}

function openPeopleExport(root,getRows) {
  return openTransferExport(root,{
    formDataAttribute:'data-people-excel-export-form',onError:notice,
    exportFile:format=>{
      const rows=contactRows(getRows());
      return format==='csv'
        ?downloadBlob(new Blob([getCsv(rows)],{type:'text/csv;charset=utf-8'}),'Контакты.csv')
        :getWorkbook(rows);
    },
  });
}

async function chooseAndLoad(root,onLoaded) {
  const file=await chooseTransferFile();
  if(file)openContactImportUpload(root,file,{onLoaded});
}

export function openPeopleExcelMenu(root, { getRows = () => [], onLoaded = () => {}, anchor = null } = {}) {
  const desktop=Boolean(anchor?.matches?.('[data-people-desktop-excel]'));
  const downloadFile=()=>getWorkbook([],true);
  return openTransferMenu(root,{anchor,desktop,prefix:'data-people-excel-',onError:notice,actions:[
    {id:'export',label:'Выгрузка',run:()=>openPeopleExport(root,getRows)},
    {id:'import',label:'Загрузка',run:()=>chooseAndLoad(root,onLoaded)},
    {id:'template',label:'Шаблон',run:()=>desktop?confirmTransferTemplate(root,{downloadFile,onError:notice}):downloadFile()},
    {id:'history',label:'История загрузок',run:()=>openContactImportBatches(root,{onLoaded})},
  ]});
}
