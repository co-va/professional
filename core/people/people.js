import { bindDesktopTableEnter, inlineDraftValue, setInlineDraft, syncInlineDirtyCells, syncInlineEditor, inlineEditorActionMarkup, syncInlineEditorAction, syncInlineSelection, inlineEditorMenuFooter, prepareInlineEditorAnchor, bindInlineEditorEnter, mobileInlineTableMarkup, syncMobileInlineTableScroll } from '../../ui/lists/inline-editor.js';
import {sortItems} from './sort.js';
import {
  actionBlock,
  button,
  compactButton,
  dataTable,
  collectLinks,
  details,
  collectRepeatedEntries,
  collectTags,
  emptyState,
  entityVisualCard,
  documentTile,
  documentTiles,
  datePicker,
  initDatePickers,
  escapeHtml,
  field,
  initLinks,
  initMonthDayPickers,
  initRepeatedFields,
  initTags,
  initUEI,
  links,
  modal,
  monthDayPicker,
  mountModal,
  mountV2ZLayer,
  openNotice,
  page,
  repeatedField,
  select,
  setV2ZHeaderRows,
  shortDate,
  shortDateTime,
  tags,
  uei,
  v2ListEntry,
  v2ListEntries,
  v2Section,
  v2ZLayer,
  workspaceHeaderContext,
  openEntityCardAppearanceQ,
} from '../../ui/ui.js';
import { ADD_ICON, BULK_ICON, DATA_EXCHANGE_ICON, VIEW_ICON } from '../../ui/buttons/index.js';
import { applyUEI, detachUEI, getMembers, historicalPersonLink, getOptions, getUEI, normalizeUEI, listUEIs, persistCurrentUEI } from '../uei.js';
import { selectionTrigger } from '../../ui/selectors/index.js';
import { LINK_TYPES, linkTypeOptions } from '../../ui/links/index.js';
import { getTags } from '../../settings/tags/data.js';
import { openTagEditor } from '../../settings/tags/tags.js';
import { addTagToSelection } from '../../ui/tags/index.js';
import { getDocuments } from '../../settings/documents/data.js';
import { getPersonConsentState, getPersonConsentDocumentIds } from '../../settings/documents/consents.js';
import { commitPersonChainDeletion, getAllPeople, getIdentityMemberKeys, getPeople, getPersonPriceCondition, savePeople } from './data.js';
import { flushBusinessPersistence, isBusinessServerReady } from '../business-persistence.js';
import { bindPersonCreateForm, personCreateForm } from './create.js';
import { personDisplay } from './presentation.js';
import { openPeopleExcelMenu } from './excel.js';
import { personCardAppearance, personCardFields } from './card-presentation.js';
import { getCurrentPersonHistory, getPersonHistory, personHistoryTypes } from './history.js';
import { listHistoricalLinkOptions, saveHistoricalLink } from './historical-link.js';
import { formatPersonVisitDate, buildPersonVisitIndex } from './metadata.js';
import { checkControl, compactCheck } from '../../ui/selection/check-list.js';
import { getProfile } from '../profile/data.js';
import { normalizePhoneForStorage } from '../phone/index.js';
import { isV2DesktopWorkspace } from '../../ui/v2/geometry.js';
import { openSelectionActionPanel } from '../../ui/selectors/action-dropdown.js';
import { moveDesktopQTool } from '../../ui/v2/z-layout.js';
import { getRecord, getRecords } from '../record/index.js';
import { getProcedures, hasCurrentProceduresSnapshot } from '../service/procedures/data.js';
import { getWorkplaces, isWorkplacesServerReady } from '../profile/workplaces/data.js';
import { loadRecordCreationOperationalState } from '../runtime/operational-state.js';
import { loadFinanceState, loadAuxiliaryState } from '../runtime/auxiliary-state.js';
import { saveCardAppearanceTemplate } from '../card-appearance-templates.js';
import { getPeopleFilters, getPeopleSortMode, setPeopleFilters, setPeopleSortMode } from './view-state.js';
import { buildPersonRelationshipSections } from './programs.js';
import { openPersonProgramActions, personProgramActionTypes } from '../loyalty/person-program-actions.js';
import { listPersonDeposits } from '../loyalty/deposit/data.js';
import { peopleHasAssignedDiscount, peopleAssignedPrograms, peopleAssignedProgramCondition, peopleProgramOptions, refreshPeopleLoyaltyData } from './loyalty-filter.js';
import { openPersonRecordCreation } from './record-creation.js';
import { canUseRealPersonalData } from '../access.js';
import { apiRequest, apiResponseJson } from '../auth.js';
import { isTelegramUserId, loadTelegramUsernames, telegramDisplay } from './telegram-usernames.js';

const name = (person) => [person?.name, person?.surname].filter(Boolean).join(' ').trim() || 'Без имени';
const money = (value) => new Intl.NumberFormat('ru-RU').format(Number(value || 0)) + ' ₽';
const initials = (person) => [person?.name, person?.surname].filter(Boolean).slice(0, 2).map((part) => String(part).slice(0, 1).toUpperCase()).join('') || '?';

function notifyContext() {
  window.dispatchEvent(new CustomEvent('va-tools:v2-context-changed'));
}


function sortOptions() {
  return [
    ['nameAsc', 'Имя ↑'],
    ['nameDesc', 'Имя ↓'],
    ['ueiAsc', 'UEI ↑'],
    ['ueiDesc', 'UEI ↓'],
    ['lastAsc', 'Последнее посещение ↑'],
    ['lastDesc', 'Последнее посещение ↓'],
    ['emailPending','Email — неподтверждённые сначала'],
    ...[['first','Первое посещение'],['visitCount','Количество посещений'],['paidTotal','Оплачено'],['debt','Задолженность']].flatMap(([key,label])=>[[key+'Asc',label+' ↑'],[key+'Desc',label+' ↓']]),
  ].map(([value, label]) => ({ value, label }));
}

function consentSignedMoment(fact) {
  // Never display the timestamp of a revocation or a superseded signature.
  return shortDate(fact?.acceptedAt || fact?.eventAt || '', '');
}



function personDocuments(person) {
  const documents = getDocuments().filter((item) => !item.hidden);
  const byId = new Map(documents.map((item) => [String(item.id || ''), item]));
  const relevantIds = new Set(getPersonConsentDocumentIds(person, getAllPeople()));
  return documents.filter((item) => item.personConsent || relevantIds.has(String(item.id || '')))
    .concat([...relevantIds].filter((id) => !byId.has(id)).map((id) => ({
      id, title: id, version: 1, text: '', personConsent: true,
    })));
}

function personDocumentTile(person, documentItem) {
  const state = getPersonConsentState(person, documentItem, getAllPeople());
  return documentTile({
    title: documentItem.title || 'Документ',
    meta: state.active ? consentSignedMoment(state.fact) : '',
    status: state.active ? 'Подписано' : '',
    statusState: state.active ? 'signed' : '',
    interactive: false,
  });
}

function desktopPersonDocumentsList(person, documents) {
  const people = getAllPeople();
  return dataTable({
    compact: true, caption: 'Документы / согласия',
    columns: [
      { key: 'icon', label: '', sortable: false, narrow: true, render: () => '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6M8 13h8M8 17h8"/></svg>' },
      { key: 'title', label: 'Документ', sortable: false },
      { key: 'date', label: 'Дата', sortable: false, narrow: true },
      { key: 'status', label: '', sortable: false, narrow: true, render: row => row.signed ? '<span class="document-tile__status-mark" aria-label="Подписано" title="Подписано">✓</span>' : '' },
    ],
    rows: documents.map(item => {
      const state = getPersonConsentState(person, item, people);
      return { title: item.title || 'Документ', date: state.active ? consentSignedMoment(state.fact) : '', signed: state.active };
    }),
  });
}

async function openPersonDocuments(root, person, anchor = null) {
  const desktop = isV2DesktopWorkspace(root.closest('[data-v2-app]'));
  if (desktop) {
    try {
      const { loadTenantDocumentArchive } = await import('../runtime/tenant-document-archive.js');
      await loadTenantDocumentArchive();
    } catch (error) {
      if (root.isConnected) openNotice({title:'Документы / согласия',message:error?.message || 'Не удалось загрузить документы.'});
      return null;
    }
    if (!root.isConnected || (anchor && !anchor.isConnected)) return null;
  }
  const documents = personDocuments(person);
  const body = documents.length
    ? (desktop ? desktopPersonDocumentsList(person, documents) : documentTiles(documents.map((item) => personDocumentTile(person, item)), { layout: 'rail' }))
    : emptyState('Документов пока нет', 'Документы и согласия этого человека появятся здесь.');
  return mountModal(desktop && anchor ? anchor : root, modal(body, {
    title: 'Документы / согласия', variant: 'x', surface: 'app',
    className: desktop ? 'people-documents-popup' : '',
  }));
}

const PERSON_HISTORY_SORTS = [
  ['dateDesc','По дате — сначала новые'],
  ['dateAsc','По дате — сначала ранние'],
  ['nameAsc','Наименование — от А до Я'],
  ['nameDesc','Наименование — от Я до А'],
  ['amountAsc','Сумма — по возрастанию'],['amountDesc','Сумма — по убыванию'],
  ['durationAsc','Длительность — по возрастанию'],['durationDesc','Длительность — по убыванию'],
];
const emptyPersonHistoryFilters = () => ({kind:'',procedure:'',product:'',status:'',coverage:'',amountMin:'',amountMax:'',from:'',to:''});
function personHistoryDate(item) {
  if(item.kind==='record' && item.appointmentDate) return String(item.appointmentDate).slice(0,10);
  if(!item.occurredAt) return '';
  const date=new Date(item.occurredAt);
  return Number.isFinite(date.getTime())?[date.getFullYear(),String(date.getMonth()+1).padStart(2,'0'),String(date.getDate()).padStart(2,'0')].join('-'):'';
}
function personHistoryKindLabel(item, selectedKind = '') {
  const types = personHistoryTypes(item);
  if (types.includes('sale') && (selectedKind === 'sale' || !types.includes('record'))) return 'Продажа';
  return types.includes('record') ? 'Запись' : 'Операция';
}
function historyItems(items = [], query = '', filters = {}, sort = 'dateDesc') {
  const normalized=value=>String(value??'').toLocaleLowerCase('ru').replace(/ё/g,'е');
  const words=normalized(query).trim().split(/\s+/).filter(Boolean);
  const filtered=items.filter((item) => {
    const date=personHistoryDate(item);
    if(filters.kind&&!personHistoryTypes(item).includes(filters.kind))return false;
    if(filters.from&&(!date||date<filters.from))return false;
    if(filters.to&&(!date||date>filters.to))return false;
    if(filters.procedure&&!(item.procedures||[]).includes(filters.procedure))return false;
    if(filters.product&&!(item.products||[]).includes(filters.product))return false;
    if(filters.status&&(item.kind!=='record'||(item.subtitle||'Ожидает')!==filters.status))return false;
    if(filters.coverage&&item.consumptionCoverage!==filters.coverage)return false;
    if(filters.amountMin!==''&&filters.amountMin!=null&&(item.amount==null||Number(item.amount)<Number(filters.amountMin)))return false;
    if(filters.amountMax!==''&&filters.amountMax!=null&&(item.amount==null||Number(item.amount)>Number(filters.amountMax)))return false;
    if(!words.length)return true;
    const kind = personHistoryTypes(item).map(type=>({record:'Запись',sale:'Продажа',operation:'Операция'})[type]).join(' ');
    const amount = item.amount == null ? '' : money(item.amount);
    const moment = shortDateTime(item.occurredAt, '');
    const haystack=normalized([kind,item.title,item.subtitle,amount,moment,...(item.procedures||[]),...(item.products||[])].join(' '));
    return words.every(word=>haystack.includes(word));
  });
  const direction=sort.endsWith('Asc')?1:-1;
  const time=item=>{const parsed=Date.parse(item.occurredAt||'');return Number.isFinite(parsed)?parsed:0;};
  return filtered.sort((a,b)=>{
    const metric=sort.startsWith('amount')?'amount':sort.startsWith('duration')?'durationMinutes':'';
    if(metric){const x=a[metric],y=b[metric];if(x==null||y==null)return Number(x==null)-Number(y==null)||time(b)-time(a);return (Number(x)-Number(y))*direction||time(b)-time(a);}
    const comparison=sort.startsWith('name')
      ? String(a.title||'').localeCompare(String(b.title||''),'ru',{numeric:true})
      : time(a)-time(b);
    return comparison*direction || time(b)-time(a) || String(a.id||'').localeCompare(String(b.id||''));
  });
}

function openPersonHistoryFilters(anchor, state, refresh, items) {
  const options=values=>[{value:'',label:'Все'},...[...new Set(values.filter(Boolean))].sort((a,b)=>a.localeCompare(b,'ru',{numeric:true})).map(value=>({value,label:value}))];
  const fields = filters => '<div class="form-grid">'
    +select({label:'Тип',name:'kind',value:filters.kind,options:[
      {value:'',label:'Все'},{value:'record',label:'Записи'},{value:'sale',label:'Продажи'},{value:'operation',label:'Операции'},
    ]})
    +select({label:'Услуга',name:'procedure',value:filters.procedure,options:options(items.flatMap(item=>item.procedures||[])),searchable:true})
    +select({label:'Товар',name:'product',value:filters.product,options:options(items.flatMap(item=>item.products||[])),searchable:true})
    +select({label:'Статус записи',name:'status',value:filters.status,options:options(items.filter(item=>item.kind==='record').map(item=>item.subtitle||'Ожидает'))})
    +select({label:'Расход',name:'coverage',value:filters.coverage,options:[{value:'',label:'Все'},{value:'all',label:'Внесён'},{value:'partial',label:'Частично'},{value:'none',label:'Не внесён'}]})
    +'<div class="form-grid form-grid--two">'+field({name:'amountMin',value:filters.amountMin,label:'Сумма от',type:'number'})+field({name:'amountMax',value:filters.amountMax,label:'Сумма до',type:'number'})+'</div>'
    +'<div class="form-grid form-grid--two">'
    +datePicker({name:'from',value:filters.from,placeholder:'С даты',anchored:true,allowClear:true,modalSurface:'app'})
    +datePicker({name:'to',value:filters.to,placeholder:'По дату',anchored:true,allowClear:true,modalSurface:'app'})
    +'</div></div>';
  const popup=mountModal(anchor,modal('<div data-person-history-filter-fields>'+fields(state.filters)+'</div>'
    +'<p class="form-error" data-person-history-period-error hidden></p>'
    +'<div class="modal-actions" data-people-filter-actions data-person-history-filter-actions'+(Object.values(state.filters).some(Boolean)?'':' hidden')+'>'
    +button('Сбросить',{variant:'secondary',data:'data-people-filter-action data-person-history-filter-reset'})+'</div>',
    {title:'Фильтр',variant:'x',surface:'app',className:'people-action-popup people-filter-popup'}));
  if(!popup)return;
  initDatePickers(popup);
  const draft={...state.filters};
  const error=popup.querySelector('[data-person-history-period-error]');
  const actions=popup.querySelector('[data-person-history-filter-actions]');
  popup.addEventListener('change',event=>{
    const key=event.target?.name;
    if(!Object.prototype.hasOwnProperty.call(draft,key))return;
    draft[key]=String(event.target.value||'');
    actions.hidden=!Object.values(draft).some(Boolean);
    const invalidPeriod=Boolean(draft.from&&draft.to&&draft.from>draft.to);
    const invalidAmount=Boolean(draft.amountMin!==''&&draft.amountMax!==''&&Number(draft.amountMin)>Number(draft.amountMax));
    const invalid=invalidPeriod||invalidAmount;
    error.hidden=!invalid;
    error.textContent=invalidPeriod?'Начальная дата позже конечной.':invalidAmount?'Минимальная сумма больше максимальной.':'';
    if(invalid)return;
    state.filters={...draft};refresh();
  });
  popup.querySelector('[data-person-history-filter-reset]')?.addEventListener('click',()=>{
    state.filters=emptyPersonHistoryFilters();Object.assign(draft,state.filters);
    const host=popup.querySelector('[data-person-history-filter-fields]');
    host.innerHTML=fields(state.filters);initDatePickers(host);
    error.hidden=true;error.textContent='';actions.hidden=true;refresh();
  });
}

function openPersonHistorySort(anchor,state,refresh) {
  const markup='<div class="people-action-menu">'+PERSON_HISTORY_SORTS.map(([value,label])=>
    button(label,{variant:'secondary',data:'data-person-history-sort-choice="'+value+'" aria-pressed="'+(value===state.sort)+'"'})).join('')+'</div>';
  const popup=mountModal(anchor,modal(markup,{title:'Сортировка',variant:'x',surface:'app',xRole:'action',className:'people-action-popup people-sort-popup'}));
  popup?.querySelectorAll('[data-person-history-sort-choice]').forEach(control=>control.addEventListener('click',()=>{
    state.sort=control.dataset.personHistorySortChoice;popup.v2Close?.();refresh();
  }));
}

const HISTORY_CONSUMPTION_INDICATOR = {
  none: {color:'#A8AAAC',label:'Расходники не внесены'},
  partial: {color:'#E58A25',label:'Расходники внесены по части процедур'},
  all: {color:'#37B24D',label:'Расходники внесены по всем процедурам'},
};

function personHistoryMarkup(filtered = [], narrowed = false, selectedKind = '') {
  if (!filtered.length) return emptyState(narrowed ? 'Ничего не найдено' : 'Истории пока нет', narrowed ? 'Измените запрос или фильтр.' : 'Здесь появятся записи, продажи и связанные события.');
  return v2ListEntries(filtered.map((item, index) => {
    const indicator = item.kind === 'record' ? HISTORY_CONSUMPTION_INDICATOR[item.consumptionCoverage] : null;
    return v2ListEntry({
    overline: personHistoryKindLabel(item, selectedKind),
    title: item.title || (item.kind === 'finance' ? 'Финансовая операция' : 'Запись'),
    subtitle: item.subtitle || '',
    omitEmptySubtitle: true,
    className: item.kind === 'record' ? (item.visualClass || '') : '',
    rightTop: item.amount == null ? shortDateTime(item.occurredAt, '') : money(item.amount),
    rightBottom: item.amount == null ? '' : shortDateTime(item.occurredAt, ''),
    interactive: true,
    initial: '',
    leadingSwatch: indicator?.color || '',
    data: `data-person-history-item="${index}"`+(indicator ? ` data-record-consumption-coverage="${item.consumptionCoverage}"` : ''),
    aria: `Открыть ${item.title || 'событие'}`+(indicator ? `. ${indicator.label}` : ''),
    });
  }));
}

function personQContext(person, { title = name(person) } = {}) {
  return workspaceHeaderContext({
    title,
    a: {
      kind: 'avatar',
      image: person.photo || '',
      initials: initials(person),
    },
    d: {
      kind: 'chat',
      data: 'data-person-direct-chat',
      aria: `Чат с ${name(person)}`,
    },
  });
}

function financeHistoryDetail(item = {}) {
  return v2Section('Операция', details([
    { label: 'Операция', value: item.title || 'Финансовая операция' },
    ...(item.subtitle ? [{ label: 'Описание', value: item.subtitle }] : []),
    { label: 'Дата', value: shortDateTime(item.occurredAt, '—') },
    ...(item.provenance?.type === 'import' ? [{ label: 'Происхождение', value: 'Импорт' }, { label: 'Перенесено в CO-VA', value: shortDateTime(item.recordedAt, '—') }] : []),
    { label: 'Сумма', value: money(item.amount) },
  ]));
}

async function openPersonHistoryItemQ(root, person, item, options = {}) {
  if (item.kind === 'record') {
    const current = getRecord(item.recordId);
    const snapshot = item.recordSnapshot || null;
    const record = current || (snapshot?.id ? {
      ...snapshot,
      // History-only Record snapshots retain their original values; deleted
      // records are excluded from the working history at the data owner.
      person: snapshot.person?.key ? snapshot.person : person,
    } : null);
    if (!record?.id) return null;
    const { openRecordView } = await import('../records/view.js');
    if (root?.isConnected === false) return null;
    // History stays Q1; the canonical Record preview opens as Q2 above it.
    // Closing Q2 reveals the same history Q without another network request.
    return openRecordView(record, {
      presentation: 'q',
      readOnlyHistory: !current,
      // History Q1 remains mounted underneath Record Q2. Refresh it after
      // a persisted cancellation/payment before it is visible again.
      onClose: () => { if (typeof options.refreshHistory === 'function') void options.refreshHistory(); },
    });
  }
  // Financial events have their own information, not a Record preview.
  const layer = mountModal(root, modal(`${personQContext(person)}${financeHistoryDetail(item)}`, {
    title: name(person),
    variant: 'q',
    surface: 'app',
    className: 'people-history-q',
  }));
  if (layer) bindPersonContext(layer, person, options);
  return layer;
}

export async function openPersonHistoryQ(root, person, options = {}) {
  const layer = mountModal(root, modal(`${personQContext(person)}<div data-person-history-host></div>`, {
    title: 'История',
    variant: 'q',
    surface: 'app',
    className: 'people-history-q',
  }));
  if (!layer) return null;
  const header = layer.querySelector('[data-v2-q-header-content]');
  if (header) {
    header.innerHTML = `<div class="ui-header-query">
      <div class="people-history-search ui-search-field">${field({ name: 'personHistorySearch', type: 'search', placeholder: 'Поиск', autocomplete: 'off', data: 'data-person-history-search' })}</div>
      ${compactButton({kind:'filter',data:'data-person-history-filter title="Фильтр" aria-haspopup="dialog" aria-pressed="false"',aria:'Фильтр'})}
      ${compactButton({kind:'sort',data:'data-person-history-sort title="Сортировка" aria-haspopup="dialog" aria-pressed="false"',aria:'Сортировка'})}
    </div>`;
  }
  const host = layer.querySelector('[data-person-history-host]');
  const search = layer.querySelector('[data-person-history-search]');
  const viewState={filters:emptyPersonHistoryFilters(),sort:'dateDesc'};
  const filterControl=layer.querySelector('[data-person-history-filter]');
  const sortControl=layer.querySelector('[data-person-history-sort]');
  let sourceItems=[];
  let loading=true;
  let loadFailed=false;
  if(host)host.innerHTML=emptyState('История','Загружаем данные…');
  const refreshHistory = async () => {
    if (!layer.isConnected) return;
    try {
      const current = await getPersonHistory(person.key);
      if (layer.isConnected) {
        sourceItems = current;
        loadFailed=false;render();
      }
    } catch (_) {
      if (layer.isConnected) {
        sourceItems = getCurrentPersonHistory(person.key);
        loadFailed=true;render();
      }
    }
  };
  const render = () => {
    const query = String(search?.value || '').trim();
    const filterActive=Object.values(viewState.filters).some(Boolean);
    filterControl?.setAttribute('aria-pressed',String(filterActive));
    sortControl?.setAttribute('aria-pressed',String(viewState.sort!=='dateDesc'));
    const items = historyItems(sourceItems, query, viewState.filters, viewState.sort);
    if(host){
      if(loading&&!sourceItems.length)host.innerHTML=emptyState('История','Загружаем данные…');
      else if(loadFailed&&!sourceItems.length)host.innerHTML=emptyState('История недоступна','Не удалось получить историю с сервера. Повторите попытку позже.');
      else{
        host.innerHTML=personHistoryMarkup(items,Boolean(query)||filterActive,viewState.filters.kind);
        if(loadFailed)host.insertAdjacentHTML('afterbegin','<p class="muted" role="status">Показаны записи из Журнала. Полная история сейчас недоступна.</p>');
      }
    }
    host?.querySelectorAll('[data-person-history-item]').forEach((node) => {
      node.addEventListener('click', () => {
        const item = items[Number(node.dataset.personHistoryItem)];
        if (item) void openPersonHistoryItemQ(layer, person, item, { ...options, refreshHistory });
      });
    });
  };
  search?.addEventListener('input', render);
  filterControl?.addEventListener('click',event=>openPersonHistoryFilters(event.currentTarget,viewState,render,sourceItems));
  sortControl?.addEventListener('click',event=>openPersonHistorySort(event.currentTarget,viewState,render));
  bindPersonContext(layer, person, options);
  // Paint Q and its controls before projecting the hydrated Journal, on both devices.
  await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  if(!layer.isConnected)return layer;
  sourceItems=getCurrentPersonHistory(person.key);
  render();
  try {
    sourceItems = await getPersonHistory(person.key);
    loading=false;
    if (layer.isConnected !== false) render();
  } catch (error) {
    loading=false;loadFailed=true;
    if(layer.isConnected!==false)render();
  }
  return layer;
}

function birthMonth(value = '') {
  const source = String(value || '').trim();
  const iso = source.match(/^(?:\d{4}-)?(\d{2})-\d{2}(?:$|T)/);
  if (iso) return Number(iso[1]);
  const local = source.match(/^\d{2}[./](\d{2})(?:[./]\d{4})?$/);
  return local ? Number(local[1]) : 0;
}

function currentPeopleFilters() {
  const filters = getPeopleFilters();
  if (!filters.workplace || !isWorkplacesServerReady()) return filters;
  const workplaces = getWorkplaces();
  if (workplaces.length > 1 && workplaces.some((item) => item.key === filters.workplace)) return filters;
  // A deleted/sole workplace must not remain as an invisible, active filter.
  return setPeopleFilters({ ...filters, workplace: '' });
}

function recordPeriodStart(monthCount, today = new Date()) {
  const months = Number(monthCount);
  if (![1, 3, 6].includes(months)) return '';
  // Months are fixed 30-day windows, counted backwards from today, inclusive.
  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate() - months * 30 + 1);
  return [start.getFullYear(), String(start.getMonth() + 1).padStart(2, '0'),
    String(start.getDate()).padStart(2, '0')].join('-');
}

function recordFilterPersonKeys({ procedure = '', workplace = '', recordPeriod = '', recordFrom = '', recordTo = '' } = {}) {
  if (!procedure && !workplace && !recordPeriod) return null;
  const matched = new Set();
  const periodStart = recordPeriodStart(recordPeriod);
  const now = new Date();
  const today = [now.getFullYear(), String(now.getMonth() + 1).padStart(2, '0'),
    String(now.getDate()).padStart(2, '0')].join('-');
  const datePattern = /^\d{4}-\d{2}-\d{2}$/;
  const validRange = recordPeriod !== 'range'
    || (datePattern.test(recordFrom) && datePattern.test(recordTo) && recordFrom <= recordTo);

  for (const record of getRecords()) {
    if (record?.status === 'cancelled') continue;
    if (procedure && !(record?.procedures || []).some((item) => String(item?.id || '') === procedure)) continue;
    if (workplace && String(record?.workplaceId || '') !== workplace) continue;

    const appointmentDate = String(record?.date || '').slice(0, 10);
    if (recordPeriod) {
      if (!datePattern.test(appointmentDate)) continue;
      if (recordPeriod === 'none') {
        if (appointmentDate > today) continue;
      } else if (recordPeriod === 'range') {
        if (!validRange || appointmentDate < recordFrom || appointmentDate > recordTo) continue;
      } else if (!periodStart || appointmentDate < periodStart || appointmentDate > today) {
        continue;
      }
    }

    // All record-based conditions must describe the SAME record.
    // Person fields (gender, labels, email, birthday) are checked separately.
    const keys = [record?.person?.key, ...(record?.group?.participants || []).map((item) => item?.key)];
    for (const key of keys) if (key) matched.add(String(key));
  }
  return matched;
}

function applyPeopleFilters(items = [], filters = currentPeopleFilters(),visitIndex=null,emailStatuses=null) {
  const selectedMonth = Number(filters.birthday);
  const recordKeys = recordFilterPersonKeys(filters);
  const presenceKeys=['phone','telegram','link','note','account'];
  const presenceActive=Boolean(filters.noEmail)||presenceKeys.some(key=>filters[key]);
  const all=presenceActive?getAllPeople():[];
  return items.filter((person) => {
    if (filters.gender === 'none' && person.gender) return false;
    if (filters.gender && filters.gender !== 'none' && person.gender !== filters.gender) return false;
    if (filters.birthday === 'none' && person.birthDate) return false;
    if (filters.birthday === 'has' && !person.birthDate) return false;
    if (selectedMonth >= 1 && selectedMonth <= 12 && birthMonth(person.birthDate) !== selectedMonth) return false;
    if (filters.tag && !(person.tags || []).includes(filters.tag)) return false;
    if (filters.loyaltyMode === 'discount' && !peopleHasAssignedDiscount(person)) return false;
    if (filters.loyaltyMode === 'program') {
      const assigned=peopleAssignedPrograms(person);
      if (!assigned.size || (filters.loyaltyProgram && !assigned.has(filters.loyaltyProgram))) return false;
    }
    if (recordKeys) {
      const matched = getIdentityMemberKeys(person.key).some((key) => recordKeys.has(String(key)));
      if (filters.recordPeriod === 'none' ? matched : !matched) return false;
    }
    const linked=presenceActive?[person,...memberPeople(person,all)]:[person];
    const emailSpecified=linked.some(p=>(p.emails||[]).some(value=>String(value||'').trim()));
    if (filters.noEmail === 'yes' && emailSpecified) return false;
    if (filters.noEmail === 'has' && !emailSpecified) return false;
    if (filters.noEmail === 'pending' && emailStatuses?.get(personEmailVerificationSource(person,all)?.key)!=='pending') return false;
    if (filters.noEmail === 'confirmed' && emailStatuses?.get(personEmailVerificationSource(person,all)?.key)!=='confirmed') return false;
    if(['visitCount','paidTotal','debt'].some(key=>{
      const min=filters[key+'Min'],max=filters[key+'Max'];
      if(!min&&!max)return false;
      const value=visitIndex?.get(String(person.key))?.[key];
      return value==null||min&&Number(value)<Number(min)||max&&Number(value)>Number(max);
    }))return false;
    if(presenceActive){
      const present={phone:linked.some(p=>(p.phones||[]).some(Boolean)),telegram:linked.some(p=>(p.telegrams||[]).some(Boolean)),link:linked.some(p=>(p.links||[]).some(Boolean)),note:linked.some(p=>Boolean(String(p.note||'').trim())),account:linked.some(p=>p.accounts?.length||p.contactStatus==='registered')};
      if(presenceKeys.some(key=>filters[key]&&(filters[key]==='has')!==present[key]))return false;
    }
    return true;
  });
}

function tagFilterOptions() {
  return [{ value: '', label: 'Без фильтра' }, ...getTags().map((item) => ({ value: String(item.id), label: item.name }))];
}

function procedureFilterOptions() {
  const items = getProcedures()
    .filter((item) => item?.id && item?.name)
    .sort((a, b) => String(a.name).localeCompare(String(b.name), 'ru'));
  return [{ value: '', label: 'Без фильтра' }, ...items.map((item) => ({ value: String(item.id), label: String(item.name) }))];
}

function workplaceFilterOptions() {
  const workplaces = getWorkplaces().filter((item) => item.key);
  if (workplaces.length <= 1) return [];
  return [{ value: '', label: 'Без фильтра' },
    ...workplaces.map((item) => ({ value: String(item.key), label: String(item.name || 'Без названия') }))];
}

const BIRTH_MONTH_OPTIONS = [
  'Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь',
  'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь',
].map((label, index) => ({ value: String(index + 1), label }));

function filterPeople(items, query = '') {
  const clean=value=>String(value??'').toLocaleLowerCase('ru').replace(/ё/g,'е');
  const words=clean(query).trim().split(/\s+/).filter(Boolean);
  if (!words.length) return items;
  const all=getAllPeople(),byKey=new Map(all.map(p=>[String(p.key),p])),knownKeys=new Set(byKey.keys());
  return items.filter(person=>{
    const linked=[person,...getIdentityMemberKeys(person.key,{knownKeys}).map(key=>byKey.get(key)).filter(Boolean)];
    const haystack=clean(linked.flatMap(p=>{const display=personDisplay(p);return [display.name,display.uei,display.phone,...(p.phones||[]),...(p.emails||[]),...(p.telegrams||[]),...(p.links||[]),p.note];}).join(' '));
    const phones=linked.flatMap(p=>[p.phone,...(p.phones||[])]).map(value=>String(value||'').replace(/\D/g,''));
    return words.every(word=>haystack.includes(word)||(/^[+\d().-]+$/.test(word)&&/\d/.test(word)&&phones.some(phone=>phone.includes(word.replace(/\D/g,'')))));
  });
}

const PEOPLE_EDIT_COLUMNS=[
  ['name','Имя',150],['surname','Фамилия',150],['phones','Телефон',200],
  ['gender','Пол',110],['birthDate','Дата рождения',155],['telegrams','Telegram',175],
  ['emails','Email',190],['links','Ссылка',255],['note','Примечание',200],
  ['tags','Ярлыки',150],['discountPercent','Скидка %',112],
].map(([key,label,width])=>({key,label,width}));
const PEOPLE_PROGRAM_COLUMN={key:'programs',label:'Программы',width:200,default:true};
const PEOPLE_METRIC_COLUMNS=[
  {key:'account',label:'Аккаунт',width:105,default:true},
  {key:'visitCount',label:'Кол-во посещений',width:82,default:true},
  {key:'finance',label:'Оплачено / задолженность',width:150,default:true},
  {key:'visits',label:'Первое / последнее посещение',width:155,default:true},
];
const PEOPLE_CONTACTS={phones:{label:'Дополнительный телефон',width:190},emails:{label:'Дополнительный Email',width:190},telegrams:{label:'Дополнительный Telegram',width:155}};

const PEOPLE_MOBILE_FIELDS=[
  {key:'firstVisit',label:'Первое посещение'},
  {key:'lastVisit',label:'Последнее посещение'},
  {key:'visitCount',label:'Кол-во посещений'},
  {key:'discountPercent',label:'Скидка %'},
  PEOPLE_PROGRAM_COLUMN,
  {key:'paidTotal',label:'Оплачено'},
  {key:'debt',label:'Задолженность'},
  {key:'account',label:'Аккаунт'},
  ...PEOPLE_EDIT_COLUMNS.filter(c=>!['name','surname','phones','discountPercent'].includes(c.key)),
];
function normalizeMobilePeopleFields(value){
  const valid=new Set(PEOPLE_MOBILE_FIELDS.map(c=>c.key));
  return [...new Set(Array.isArray(value)?value:[])].filter(key=>valid.has(key)).slice(0,3);
}
function mobilePeopleFieldStorage(){const scope=peopleColumnStorage(false);return scope?scope+':mobile':'';}
function readMobilePeopleFields(){
  try{const key=mobilePeopleFieldStorage();return normalizeMobilePeopleFields(key?JSON.parse(localStorage.getItem(key)||'[]'):[]);}catch{return [];}
}
function mobilePeopleEditFields(edit){
  return [{key:'code',label:'Код (UEI)'},...PEOPLE_EDIT_COLUMNS,...peopleExtraDefinitions(getAllPeople(),edit).flatMap(def=>def.columns)];
}
function mobilePeopleValue(person,key,all,metadata,financeReady){
  if(key==='firstVisit')return metadata.firstAttended?formatPersonVisitDate(metadata.firstAttended):'';
  if(key==='lastVisit')return metadata.lastAttended?formatPersonVisitDate(metadata.lastAttended):'';
  if(key==='visitCount')return String(metadata.visitCount??0);
  if(key==='paidTotal'||key==='debt')return financeReady&&metadata[key]!=null?money(metadata[key]):'';
  if(key==='account')return [person,...memberPeople(person,all)].some(p=>p.accounts?.length||p.contactStatus==='registered')?'Аккаунт':'';
  if(key==='discountPercent'){
    const program=peopleProgramDiscount(person,all);
    const value=program?program.percent:peoplePrimaryValue(person,key,all);
    return value?String(value)+'%':'';
  }
  return peopleFieldText(key,peoplePrimaryValue(person,key,all));
}
function mobilePeopleList(root,items,query,visitIndex){
  if(!items.length)return query||Object.values(currentPeopleFilters()).some(Boolean)?emptyState('Ничего не найдено','Измените запрос или фильтр.'):emptyState('Клиентов пока нет','Добавьте человека кнопкой «+».');
  const edit=peopleTableState(root),all=getAllPeople(),selected=root.peopleSelectedKeys||=new Set();
  const field=edit.active&&edit.mobileField?mobilePeopleEditFields(edit).find(c=>c.key===edit.mobileField):null;
  return v2ListEntries(items.map(person=>{
    const display=personDisplay(person),metadata=visitIndex.get(String(person.key))||{};
    const left=[{value:display.uei,strong:true},{value:display.name,strong:true},{value:display.phone,muted:true}];
    const right=edit.mobileView.map(key=>({value:mobilePeopleValue(person,key,all,metadata,root.peopleFinanceReady===true)}));
    const editor=field?peopleInlineCell({person,all,name:display.name},field,edit):'';
    const selection='<label class="ui-compact-check">'+checkControl({data:'data-people-select="'+escapeHtml(person.key)+'"',checked:selected.has(String(person.key)),aria:'Выбрать '+display.name})+'</label>';
    return v2ListEntry({interactive:false,columns:field||!right.length?[left]:[left,right],columnAction:!edit.active?{data:'data-person="'+escapeHtml(person.key)+'"',aria:'Открыть '+display.name}:null,columnEditor:editor,selectionControl:selection,className:'list-entry--record-person people-mobile-entry'+(field?' people-mobile-entry--editing':right.length?' people-mobile-entry--extra':'')});
  }));
}

function peopleContactKey(key){
  const [field,index='0']=key.split(':');
  return PEOPLE_CONTACTS[field]?{field,index:Number(index)}:null;
}
function peopleContactSlots(person,all,field){
  const values=person[field]||[];
  const result=[{owner:person.key,index:0,value:String(values[0]||'')}];
  for(let i=1;i<values.length;i++)result.push({owner:person.key,index:i,value:String(values[i]||'')});
  for(const member of memberPeople(person,all))if(member.key!==person.key)
    (member[field]||[]).forEach((value,index)=>result.push({owner:member.key,index,value:String(value||'')}));
  return result;
}
function peopleContactSlot(person,all,key){
  const {field,index}=peopleContactKey(key),slots=peopleContactSlots(person,all,field);
  return slots[index]||{owner:person.key,index:Math.max(1,(person[field]||[]).length)+Math.max(0,index-slots.length),value:''};
}
function peopleExtraDefinitions(all,edit){
  const primary=getPeople();
  const defs=Object.entries(PEOPLE_CONTACTS).map(([field,meta])=>{
    const existing=primary.reduce((max,person)=>Math.max(max,peopleContactSlots(person,all,field).length-1),0);
    const count=Math.max(1,existing,edit?.extraCounts?.[field]||0);
    return {key:field+':extra',label:meta.label,default:false,columns:Array.from({length:count},(_,i)=>({key:field+':'+(i+1),label:meta.label+(count>1?' '+(i+1):''),width:Math.max(meta.width,230)}))};
  });
  const linksCount=primary.reduce((max,person)=>Math.max(max,(person.links||[]).length-1),0);
  const count=Math.max(1,linksCount,edit?.extraCounts?.links||0);
  defs.push({key:'links:extra',label:'Дополнительные ссылки',default:false,columns:Array.from({length:count},(_,i)=>({key:'links:'+(i+1),label:'Ссылка '+(i+2),width:255}))});
  return defs;
}
function addPeopleTableColumn(root,field){
  const edit=peopleTableState(root);
  if(!edit.active||edit.busy||edit.retryKeys.size)return;
  const all=getAllPeople();
  const def=peopleExtraDefinitions(all,edit).find(c=>c.key===field+':extra');
  if(!def)return;
  edit.extraCounts||={};
  edit.extraCounts[field]=edit.edit[def.key]?def.columns.length+1:
    Math.max(1,def.columns.length+(getPeople().some(p=>field==='links'?(p.links||[]).length>1:peopleContactSlots(p,all,field).length>1)?1:0));
  edit.edit[def.key]=true;
  if(edit.mobileColumns&&!edit.mobileColumns.includes(def.key))edit.mobileColumns.push(def.key);
  try{const key=peopleColumnStorage(true);if(key)localStorage.setItem(key,JSON.stringify(edit.edit));}catch{}
  refreshPeopleList(root);
}
function peopleColumnDefinitions(active,edit){
  const extra=active?new Map(peopleExtraDefinitions(getAllPeople(),edit).map(c=>[c.key.split(':')[0],c])):new Map();
  return [{key:'code',label:'Код',width:72,required:true,default:true},
    ...(active?PEOPLE_EDIT_COLUMNS.flatMap(c=>[{...c,default:true,required:c.key==='name'},...(extra.has(c.key)?[extra.get(c.key)]:[])]):
      [{key:'name',label:'Клиент',width:210,required:true,default:true},...PEOPLE_EDIT_COLUMNS.filter(c=>!['name','surname','phones'].includes(c.key))]),
    PEOPLE_PROGRAM_COLUMN,...(active?[]:PEOPLE_METRIC_COLUMNS)];
}
function peopleColumnStorage(active){
  const profile=getProfile(),id=profile.platformAccountId||profile.id;
  return id?'professional.people.columns.v1:'+id+':'+(active?'edit':'view'):'';
}
function readPeopleColumns(active){
  try{const key=peopleColumnStorage(active),v=key?JSON.parse(localStorage.getItem(key)||'{}'):{};return v&&typeof v==='object'&&!Array.isArray(v)?v:{}}catch{return {}}
}
function peopleTableState(root){
  const scope=peopleColumnStorage(false);
  if(!root.peopleTableEdit||root.peopleTableEdit.scope!==scope)root.peopleTableEdit={scope,active:false,busy:false,drafts:new Map(),retryKeys:new Set(),view:readPeopleColumns(false),edit:readPeopleColumns(true),mobileView:readMobilePeopleFields(),mobileField:''};
  return root.peopleTableEdit;
}
function peopleVisibleColumns(edit){
  const settings=edit.active?edit.edit:edit.view;
  const chosen=peopleColumnDefinitions(edit.active,edit).filter(c=>edit.active&&edit.mobileColumns?edit.mobileColumns.includes(c.key):c.required||(settings[c.key]??Boolean(c.default)));
  return chosen.flatMap(c=>c.columns||[c]);
}
function openPeopleColumns(root,anchor,{desktop=true}={}){
  prepareInlineEditorAnchor(anchor);
  const edit=peopleTableState(root);
  if(edit.busy)return;
  const view=peopleColumnDefinitions(false,edit),editable=peopleColumnDefinitions(true,edit);
  const viewByKey=new Map(view.map(c=>[c.key,c]));
  const definitions=desktop?[...editable,...view.filter(c=>!editable.some(e=>e.key===c.key))]:editable.filter(c=>c.key!=='programs');
  const chosen=new Set(definitions.filter(c=>desktop?(c.required||(edit.active?(edit.edit[c.key]??Boolean(c.default)):(viewByKey.has(c.key)?(edit.view[c.key]??Boolean(viewByKey.get(c.key).default)):(edit.edit[c.key]??Boolean(c.default))))):Boolean(edit.mobileColumns?.includes(c.key))).map(c=>c.key));
  const layer=mountModal(anchor,modal('<div class="sort-grouping-options">'+definitions.map(c=>compactCheck({label:c.label,checked:chosen.has(c.key),disabled:desktop&&Boolean(c.required),data:'data-people-column="'+escapeHtml(c.key)+'"'})).join('')+'</div>'+inlineEditorMenuFooter({disabled:!chosen.size}),{variant:'x',title:'Редактор',surface:'app',className:'people-action-popup people-sort-popup'}));
  const persist=(active,settings)=>{try{const key=peopleColumnStorage(active);if(key)localStorage.setItem(key,JSON.stringify(settings));}catch{}};
  layer?.querySelectorAll('[data-people-column]').forEach(control=>control.addEventListener('change',()=>{
    const key=control.dataset.peopleColumn;
    if(control.checked)chosen.add(key);else chosen.delete(key);
    if(desktop&&!edit.active&&viewByKey.has(key)){edit.view[key]=control.checked;persist(false,edit.view);refreshPeopleList(root);}
    const enter=layer.querySelector('[data-inline-editor-enter]');if(enter)enter.disabled=!chosen.size;
  }));
  bindInlineEditorEnter(layer,popup=>{
    if(edit.busy||!chosen.size)return;
    if(desktop){for(const c of editable)edit.edit[c.key]=chosen.has(c.key);persist(true,edit.edit);delete edit.mobileColumns;}
    else edit.mobileColumns=[...chosen];
    edit.active=true;popup.v2Close?.();refreshPeopleList(root);
  });
}
const peopleEqual=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
function peoplePrimaryValue(person,key,all=getAllPeople()){
  if(peopleContactKey(key))return peopleContactSlot(person,all,key).value;
  if(key==='code')return person.uei||getUEI('person',person.key)||'';
  if(key==='links'||key==='tags')return person[key]||[];
  if(key==='programs')return [...peopleAssignedPrograms(person).values()].map(x=>x.name).join(', ');
  if(key==='discountPercent')return String(getPersonPriceCondition(person).sources.find(s=>s.type==='personal')?.percent||'');
  return String(person[key]||'');
}
function peopleDraftValue(edit,person,key,all){
  return inlineDraftValue(edit.drafts,person.key,key,()=>peoplePrimaryValue(person,key,all));
}
function setPeopleDraft(root,person,key,value){
  const edit=peopleTableState(root);
  setInlineDraft(edit.drafts,person.key,key,value,{
    readOriginal:()=>peoplePrimaryValue(person,key),
    equal:peopleEqual,retain:edit.retryKeys.has(person.key),
    metadata:old=>({slot:old?.slot||(peopleContactKey(key)?peopleContactSlot(person,getAllPeople(),key):null)})
  });
  syncPeopleTableEdit(root);
}
function peopleFieldText(key,value){
  if(key==='birthDate'&&/^\d{4}-\d{2}-\d{2}$/.test(value))return value.split('-').reverse().join('.');
  if(key==='gender')return ({female:'Женский',male:'Мужской'})[value]||'';
  if(key==='tags'){const catalog=getTags();return [...new Set(value.map(id=>catalog.find(t=>t.id===id||t.name===id)?.name).filter(Boolean))].join(', ');}
  if(key==='links')return (Array.isArray(value)?value:[]).map(l=>l.url).join(', ');
  if(peopleContactKey(key)?.field==='telegrams'&&isTelegramUserId(value))return telegramDisplay(value);
  return String(value??'');
}
function peopleProgramDiscount(person,all=getAllPeople()){
  return peopleAssignedProgramCondition(person,all);
}
function peopleDiscountOptions(value=''){
  const options=[{value:'',label:'—'},...Array.from({length:20},(_,i)=>({value:String((i+1)*5),label:String((i+1)*5)+'%'}))];
  if(value&&!options.some(o=>o.value===String(value)))options.splice(1,0,{value:String(value),label:String(value)+'%'});
  return options;
}
function peopleInlineCell(row,column,edit){
  const person=row.person,key=column.key,linkSlot=key==='links'?0:key.startsWith('links:')?Number(key.slice(6)):null,value=linkSlot!==null&&edit.active?(peopleDraftValue(edit,person,'links',row.all)[linkSlot]||{}):peopleDraftValue(edit,person,key,row.all),contact=peopleContactKey(key),contactField=contact?.field;
  const program=key==='discountPercent'&&peopleProgramDiscount(person,row.all);
  if(program){
    const percent=program.percent==null?'—':String(program.percent)+'%';
    return edit.active?'<div class="stock-inline-cell">'+selectionTrigger({value:percent,aria:'Скидка по программе, только просмотр',data:'disabled title="'+escapeHtml(program.name||'Скидка по программе')+'"'})+'</div>':escapeHtml(program.percent==null?'':percent);
  }
  if(!edit.active)return escapeHtml(key==='discountPercent'&&value?String(value)+'%':peopleFieldText(key,value));
  if(key==='discountPercent'&&!edit.loyaltyReady)return '<div class="stock-inline-cell">'+selectionTrigger({value:value?String(value)+'%':'—',aria:'Условия программы уточняются',data:'disabled title="Условия программы уточняются"'})+'</div>';
  const aria=column.label+': '+row.name,fieldName='people-inline-'+person.key+'-'+key;
  let control;
  if(key==='gender')control=select({name:fieldName,value,options:[{value:'',label:'Не указан'},{value:'female',label:'Женский'},{value:'male',label:'Мужской'}],aria});
  else if(key==='discountPercent')control=select({name:fieldName,value,options:peopleDiscountOptions(value),aria});
  else if(key==='birthDate'){
    const today=new Date(),max=today.getFullYear()+'-'+String(today.getMonth()+1).padStart(2,'0')+'-'+String(today.getDate()).padStart(2,'0');
    control=datePicker({name:fieldName,value,anchored:true,allowLegacyMonthDay:true,modalSurface:'app',max,minYear:Math.min(today.getFullYear()-120,Number(/^\d{4}/.exec(value)?.[0]||today.getFullYear())),placeholder:'Выбрать дату'});
  }
  else if(key==='tags')control=selectionTrigger({value:peopleFieldText(key,value)||' ',aria,data:'data-people-cell-popup title="'+escapeHtml(peopleFieldText(key,value))+'"'});
  else if(linkSlot!==null){
    const type=value.type||'';
    const options=[{value:'',label:'Выбрать',displayLabel:'—'},...linkTypeOptions({table:true})];
    if(type&&!LINK_TYPES.includes(type))options.push({value:type,label:type});
    control='<div class="people-inline-link">'+select({name:fieldName+'-type',value:type,options,aria:'Тип ссылки: '+row.name})+field({name:fieldName+'-url',value:value.url||'',autocomplete:'off',data:'aria-label="'+escapeHtml('Ссылка: '+row.name)+'"'})+'</div>';
  }
  else if(key==='code'){
    const linked=getMembers(person.uei).length>1;
    control=field({name:fieldName,value,maxlength:'4',autocomplete:'off',readonly:linked,data:'aria-label="'+escapeHtml(aria)+'"'+(linked?' title="Связанный UEI изменяется через карточку клиента"':'')});
  }
  else if(contactField==='telegrams'&&isTelegramUserId(value))return escapeHtml(telegramDisplay(value));
  else control=field({name:fieldName,value,type:key==='discountPercent'?'number':contactField==='phones'?'tel':contactField==='emails'?'email':'text',autocomplete:'off',...(key==='discountPercent'?{min:'0',max:'100',step:'any',inputmode:'decimal'}:{}),data:'aria-label="'+escapeHtml(aria)+'"'});
  const extraKeys=contact&&contact.index===0&&!edit.edit[contact.field+':extra']?[...new Set([...peopleContactSlots(person,row.all,contact.field).slice(1).map((slot,i)=>contact.field+':'+(i+1)),...[...(edit.drafts.get(person.key)?.keys()||[])].filter(k=>k.startsWith(contact.field+':'))])]:[];
  const extras=extraKeys.map(k=>peopleDraftValue(edit,person,k,row.all)).filter(Boolean).map(v=>peopleFieldText(contact.field,v));
  if(key==='links'&&!edit.edit['links:extra'])extras.push(...peopleDraftValue(edit,person,'links',row.all).slice(1).map(l=>l.url).filter(Boolean));
  const extraLabel=extras.length?'<span class="people-table-person__phone people-table-extra" title="'+escapeHtml(extras.join(', '))+'">'+escapeHtml((contact?PEOPLE_CONTACTS[contact.field].label:'Доп. ссылки')+': '+extras.join(', '))+'</span>':'';
  if(linkSlot!==null&&extraLabel)control=control.replace(/<\/div>$/,extraLabel+'</div>');
  return '<div class="stock-inline-cell" data-people-inline-key="'+escapeHtml(key)+'" data-people-inline-id="'+escapeHtml(person.key)+'"'+(linkSlot!==null?' data-people-link-slot="'+linkSlot+'"':'')+'>'+control+(linkSlot===null?extraLabel:'')+'</div>';
}
function openPeopleCellEditor(root,person,key,anchor){
  const edit=peopleTableState(root);
  if(!edit.active||edit.busy||!anchor)return;
  const value=peopleDraftValue(edit,person,key);
  if(key==='tags'){
    const catalog=getTags();
    if(!catalog.length)return;
    const known=new Set(catalog.map(t=>t.id));
    const selected=new Set(value.map(id=>catalog.find(t=>t.id===id||t.name===id)?.id||id));
    const markup='<div class="people-tags-picker-content"><div class="sort-grouping-options">'+catalog.map(t=>compactCheck({label:t.name,checked:selected.has(t.id),data:'data-people-tag="'+escapeHtml(t.id)+'"'})).join('')+'</div>'+button('Применить',{data:'data-people-tags-apply'})+'</div>';
    anchor.dataset.v2AnchorWidth='280';
    const layer=mountModal(anchor,modal(markup,{title:'Ярлыки',variant:'x',xRole:'picker',surface:'app',className:'people-tags-picker people-sort-popup'}));
    layer?.querySelector('[data-people-tags-apply]')?.addEventListener('click',()=>{
      const next=[...value.filter(id=>!known.has(id)&&!catalog.some(t=>t.name===id)),...Array.from(layer.querySelectorAll('[data-people-tag]:checked'),node=>node.dataset.peopleTag)];
      setPeopleDraft(root,person,key,next);layer.v2Close?.();refreshPeopleList(root);
    });
  }
}
function selectedPeopleForEdit(root){
  const keys=new Set(Array.from(root.querySelectorAll('[data-people-select]:checked'),node=>node.dataset.peopleSelect));
  return getPeople().filter(person=>keys.has(String(person.key)));
}
const peopleBulkFields=[['gender','Пол'],['tags','Ярлыки'],['discountPercent','Скидка %']];
const peopleBulkOption=(label,attributes)=>'<button type="button" class="ui-selector__option" '+attributes+'>'+escapeHtml(label)+'</button>';
function closePeopleBulkActions(root){
  root.peopleBulkPanel?.close({focus:false,force:true});
  root.peopleBulkPanel=null;
}
function openPeopleBulkActions(root,anchor,{mobile=false}={}){
  const edit=peopleTableState(root),people=selectedPeopleForEdit(root);
  if(edit.busy||edit.retryKeys.size||edit.drafts.size||!people.length)return;
  if(root.peopleBulkPanel?.sheet.isConnected){closePeopleBulkActions(root);return;}
  const keys=people.map(person=>String(person.key)).sort();
  const panel=root.peopleBulkPanel=openSelectionActionPanel(anchor,{label:'Действия с выбранными контактами',marker:'data-people-selection-menu'});
  const back=target=>peopleBulkOption('Назад','data-people-bulk-back="'+target+'"');
  let field=null,choices=[];
  const home=()=>panel.show(peopleBulkOption('Изменить характеристику','data-people-bulk-fields'));
  const fields=()=>panel.show(back('home')+peopleBulkFields.map(([key,label])=>peopleBulkOption(label,
    'data-people-bulk-choice="'+key+'"'+(key==='discountPercent'&&!edit.loyaltyReady?' disabled':''))).join(''));
  const choose=key=>{
    field=key;
    if(key==='tags'){
      const tags=getTags();
      panel.show(back('fields')+(tags.length?'<div class="sort-grouping-options">'+tags.map(t=>compactCheck({label:t.name,data:'data-people-bulk-tag="'+escapeHtml(t.id)+'"'})).join('')+'</div>'+
        peopleBulkOption('Применить','data-people-bulk-apply disabled'):'<p>Ярлыков пока нет.</p>'));
      return;
    }
    choices=key==='gender'?[{value:'',label:'Не указан'},{value:'female',label:'Женский'},{value:'male',label:'Мужской'}]:peopleDiscountOptions().map(choice=>choice.value?choice:{...choice,label:'Без скидки'});
    panel.show(back('fields')+choices.map((option,i)=>peopleBulkOption(option.label,'data-people-bulk-value="'+i+'"')).join(''));
  };
  const apply=(value,tags=[])=>{
    const current=selectedPeopleForEdit(root),currentKeys=current.map(person=>String(person.key)).sort();
    if(edit.busy||edit.drafts.size||!peopleEqual(keys,currentKeys)){panel.error('Выбор изменился. Откройте список снова.');return;}
    if(field==='discountPercent'&&!edit.loyaltyReady)return;
    const eligible=current.filter(person=>field!=='discountPercent'||!peopleProgramDiscount(person));
    const skipped=current.length-eligible.length;
    const changes=eligible.map(person=>({person,value:field==='tags'?[...new Set([...peopleDraftValue(edit,person,'tags'),...tags])]:value}))
      .filter(change=>!peopleEqual(peopleDraftValue(edit,change.person,field),change.value));
    if(!changes.length){
      panel.error(skipped?'У выбранных контактов скидка определяется программой, либо уже совпадает.':'У выбранных контактов уже установлено это значение.');
      return;
    }
    panel.close();root.peopleBulkPanel=null;
    if(mobile&&!edit.mobileColumns)edit.mobileColumns=[];
    if(edit.mobileColumns&&!edit.mobileColumns.includes(field))edit.mobileColumns.push(field);
    else if(!edit.mobileColumns)edit.edit[field]=true;
    edit.active=true;
    for(const change of changes)setPeopleDraft(root,change.person,field,change.value);
    refreshPeopleList(root);
    if(skipped)openNotice({title:'Скидка',message:'Пропущено клиентов со скидкой по программе: '+skipped});
  };
  panel.sheet.addEventListener('change',event=>{
    if(!event.target.matches('[data-people-bulk-tag]'))return;
    panel.sheet.querySelector('[data-people-bulk-apply]').disabled=!panel.sheet.querySelector('[data-people-bulk-tag]:checked');
  });
  panel.sheet.addEventListener('click',event=>{
    const control=event.target.closest('button');
    if(!control||control.disabled)return;
    if(control.dataset.peopleBulkBack==='home')home();
    else if(control.dataset.peopleBulkBack==='fields'||control.hasAttribute('data-people-bulk-fields'))fields();
    else if(control.hasAttribute('data-people-bulk-choice'))choose(control.dataset.peopleBulkChoice);
    else if(control.hasAttribute('data-people-bulk-value'))apply(choices[Number(control.dataset.peopleBulkValue)].value);
    else if(control.hasAttribute('data-people-bulk-apply')){
      const tags=[...panel.sheet.querySelectorAll('[data-people-bulk-tag]:checked')].map(node=>node.dataset.peopleBulkTag);
      if(tags.length)apply('',tags);
    }
  });
  home();
}
function setPeopleLinkDraft(root,person,slot,cell){
  const edit=peopleTableState(root),values=peopleDraftValue(edit,person,'links').map(l=>({...l}));
  const [type,url]=cell.querySelectorAll('input');
  if(!type||!url)return;
  while(values.length<=slot)values.push({type:'',url:''});
  values[slot]={type:type.value,url:url.value};
  while(values.length>(person.links||[]).length&&!values.at(-1)?.url&&!values.at(-1)?.type)values.pop();
  setPeopleDraft(root,person,'links',values);
}
function discardPeopleTableDraft(edit){
  if(edit.busy||edit.retryKeys.size)return false;
  edit.drafts.clear();edit.extraCounts={};edit.active=false;edit.mobileField='';delete edit.mobileColumns;edit.sortKey='';edit.sortDesc=false;
  return true;
}
function syncPeopleDirtyCells(host,edit){
  syncInlineDirtyCells(host,edit.drafts,{
    selector:'[data-people-inline-key]',
    identity:cell=>({id:cell.dataset.peopleInlineId,field:cell.dataset.peopleInlineKey}),
    dirtyAttribute:'data-people-cell-dirty',
    special:(cell,fields)=>{
    if(cell.hasAttribute('data-people-link-slot')){
      const draft=fields?.get('links'),slot=Number(cell.dataset.peopleLinkSlot);
      const before=draft?.original?.[slot]||{},after=draft?.value?.[slot]||{};
      const typeDirty=Boolean(draft)&&String(before.type||'')!==String(after.type||'');
      const urlDirty=Boolean(draft)&&String(before.url||'')!==String(after.url||'');
      cell.toggleAttribute('data-people-link-type-dirty',typeDirty);
      cell.toggleAttribute('data-people-link-url-dirty',urlDirty);
      cell.removeAttribute('data-people-cell-dirty');
      return true;
    }
    return false;
  }});
}
function syncPeopleTableEdit(root){
  const edit=peopleTableState(root),toolbar=root.peopleToolbar;
  const dirty=edit.drafts.size>0||edit.retryKeys.size>0;
  const host=root.querySelector('[data-people-list-host]');
  const toggle=toolbar?.querySelector('[data-people-table-edit]');
  const selected=Boolean(root.querySelector('[data-people-select]:checked'));
  syncInlineEditor({host,active:edit.active,dirty,editingAttribute:'data-people-table-editing',dirtyAttribute:'data-people-table-dirty'});
  syncInlineEditorAction(toggle,{active:edit.active,selected,dirty,busy:edit.busy,available:!edit.retryKeys.size,saveAvailable:true,actionAttribute:'data-people-table-save'});
  host?.querySelectorAll('[data-people-select],[data-people-select-all]').forEach(control=>control.disabled=dirty||edit.busy);
  toolbar?.querySelectorAll('[data-people-desktop-excel],[data-people-desktop-view],[data-people-desktop-add]').forEach(c=>c.disabled=edit.active||edit.busy);
  toolbar?.querySelectorAll('[data-people-columns],[data-people-desktop-filter],[data-people-desktop-sort]').forEach(c=>c.disabled=edit.busy);
  if(root.peopleSearchInput)root.peopleSearchInput.disabled=edit.busy||edit.retryKeys.size>0;
  const mobileFields=toolbar?.querySelector('[data-people-mobile-columns]');if(mobileFields)mobileFields.disabled=edit.active||edit.busy;
  const mobileLabel=toolbar?.querySelector('[data-people-mobile-edit-label]');
  if(mobileLabel){const label=edit.active&&edit.mobileField?mobilePeopleEditFields(edit).find(c=>c.key===edit.mobileField)?.label:'';mobileLabel.hidden=!label;mobileLabel.textContent=label||'';}
  if(host){
    const table=host.querySelector('.ui-data-table--compact');
    if(table)table.inert=edit.busy||edit.retryKeys.size>0;
    const mobileList=host.querySelector('.list-entries');if(mobileList)mobileList.inert=edit.busy||edit.retryKeys.size>0;
    syncPeopleDirtyCells(host,edit);
  }
}
function applyPeopleTableField(person,key,value){
  if(peopleContactKey(key))throw new Error('Контакты сохраняются по исходным позициям.');

  else if(key==='discountPercent'){
    if(peopleProgramDiscount(person))throw new Error('Скидка определяется программой: '+name(person));
    const n=Number(String(value||'0').replace(',','.'));
    if(!Number.isFinite(n)||n<0||n>100)throw new Error('Скидка должна быть от 0 до 100%.');
    const before=getPersonPriceCondition(person).sources.find(s=>s.type==='personal')?.percent||0;
    if(n!==before)person.discountAssignedAt=n>0?new Date().toISOString():'';
    person.discountPercent=n;
  }else if(key==='links'){
    const next=value.filter(l=>String(l.url||'').trim()).map(l=>({type:String(l.type||''),url:String(l.url||'').trim()}));
    if(next.some(l=>!l.type))throw new Error('Выберите тип ссылки: '+name(person));
    person.links=next;
  }else if(key==='tags')person[key]=value;
  else{
    const next=String(value||'').trim();
    if(key==='name'&&!next)throw new Error('Укажите имя клиента: '+name(person));
    person[key]=next;
  }
}
async function savePeopleTable(root){
  const edit=peopleTableState(root);
  if(edit.busy||!edit.active||(!edit.drafts.size&&!edit.retryKeys.size))return;
  edit.busy=true;syncPeopleTableEdit(root);
  try{
    if(!isBusinessServerReady())throw new Error('Нет соединения с сервером. Изменения не сохранены.');
    if(!edit.retryKeys.size){
      const discountIds=[...edit.drafts].filter(([,fields])=>fields.has('discountPercent')).map(([id])=>id);
      if(discountIds.length){
        await refreshPeopleLoyaltyData();
        await Promise.all([...new Set(discountIds.flatMap(id=>[id,...getIdentityMemberKeys(id)]))].map(id=>listPersonDeposits(id)));
      }
      const all=getAllPeople(),changed=new Set(),contactChanges=[],codeChanges=[];
      const reserved=new Set(listUEIs().map(e=>e.uei));
      for(const [id,fields] of edit.drafts){
        const person=all.find(p=>p.key===id);
        if(!person)throw new Error('Клиент больше не доступен.');
        for(const [key,draft] of fields){
          if(!peopleEqual(peoplePrimaryValue(person,key,all),draft.original))throw new Error('Данные клиента изменились: '+name(person));
          const contact=peopleContactKey(key);
          if(key==='code'){
            if(getMembers(person.uei).length>1)throw new Error('Связанный UEI изменяется через карточку клиента: '+name(person));
            const next=normalizeUEI(draft.value);
            if(next==='0000')throw new Error('Укажите действительный код клиента: '+name(person));
            if(next!==person.uei){if(reserved.has(next))throw new Error('Этот код уже существует: '+next);reserved.add(next);codeChanges.push({person,next});}
            changed.add(id);
          }else if(contact){
            const slot=peopleContactSlot(person,all,key);
            if(!peopleEqual(slot,draft.slot))throw new Error('Связь контакта изменилась: '+name(person));
            let next=String(draft.value||'').trim();
            if(contact.field==='phones'&&next){next=normalizePhoneForStorage(next);if(!next)throw new Error('Проверьте телефон клиента: '+name(person));}
            if(contact.field==='emails'&&next&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(next))throw new Error('Проверьте Email клиента: '+name(person));
            if(contact.field==='telegrams'&&isTelegramUserId(slot.value))throw new Error('Telegram привязан к аккаунту.');
            contactChanges.push({field:contact.field,slot,next});
          }else{
            applyPeopleTableField(person,key,draft.value);
            changed.add(id);
          }
        }
      }
      const touched=new Map();
      for(const {field,slot,next} of contactChanges){
        const owner=all.find(p=>p.key===slot.owner);
        if(!owner)throw new Error('Связанный контакт больше не доступен.');
        const groupKey=owner.key+'|'+field;
        if(!touched.has(groupKey))touched.set(groupKey,{owner,field,values:[...(owner[field]||[])]});
        touched.get(groupKey).values[slot.index]=next;
        changed.add(owner.key);
      }
      for(const {owner,field,values} of touched.values())owner[field]=values.filter(Boolean);
      savePeople(all);
      for(const {person,next} of codeChanges)applyUEI({entityType:'person',entityId:person.key,currentUEI:person.uei,value:next,identifiers:[...(person.phones||[]),...(person.telegrams||[]),...(person.emails||[])]});
      edit.retryUEI=codeChanges.length>0;
      edit.retryKeys=changed;
    }else{
      // Retry the exact queued local snapshot without re-applying shifted contact indices.
      if(edit.retryUEI)void persistCurrentUEI();
      savePeople(getAllPeople(),{retryKeys:edit.retryKeys});
    }
    await flushBusinessPersistence();
    edit.drafts.clear();edit.retryKeys.clear();edit.retryUEI=false;edit.extraCounts={};edit.active=false;edit.mobileField='';delete edit.mobileColumns;root.peopleVisitIndex=null;
  }catch(error){openNotice({title:'Редактор клиентов',message:error instanceof Error?error.message:'Не удалось сохранить данные клиентов.'});}
  finally{edit.busy=false;if(root.isConnected){refreshPeopleList(root);syncPeopleTableEdit(root);}}
}
function desktopPeopleTable(root,items,visitIndex,mobile=false){
  if(!items.length){
    const filtered=Boolean(root.peopleSearchInput?.value?.trim())||Object.values(currentPeopleFilters()).some(Boolean);
    return filtered?emptyState('Клиенты не найдены','Измените условия поиска или фильтрации.'):emptyState('Клиентов пока нет','Добавьте человека кнопкой «+».');
  }
  const edit=peopleTableState(root),all=getAllPeople(),selected=root.peopleSelectedKeys||=new Set();
  const allSelected=items.every(person=>selected.has(String(person.key)));
  const check=(data,aria,checked)=>'<label class="ui-compact-check">'+checkControl({data,aria,checked})+'</label>';
  const stack=(secondary,primary)=>'<div class="people-table-person">'+(secondary?'<span class="people-table-person__phone">'+escapeHtml(secondary)+'</span>':'')+(primary?'<span class="people-table-person__name">'+escapeHtml(primary)+'</span>':'')+'</div>';
  const headings=(a,b)=>()=>'<span>'+a+'</span><span>'+b+'</span>';
  const columns=[{key:'select',label:'',width:44,narrow:true,sortable:false,header:()=>check('data-people-select-all','Выбрать все видимые контакты',allSelected),render:row=>check('data-people-select="'+escapeHtml(row.key)+'"','Выбрать '+row.name,selected.has(String(row.key)))}];
  if(mobile){columns[0].width=36;columns.push({key:'identity',label:'Клиент',width:144,sortable:false,render:row=>'<div class="stock-mobile-identity"><strong>'+escapeHtml(row.name)+'</strong><span>'+escapeHtml(row.code)+'</span></div>'});}
  for(const column of peopleVisibleColumns(edit)){
    const c={...column,sortable:edit.active&&!['code','account','visitCount','finance','visits'].includes(column.key)};
    if(c.key==='code')c.render=row=>edit.active?peopleInlineCell(row,c,edit):escapeHtml(row.code);
    else if(c.key==='name'&&!edit.active)c.render=row=>'<div class="people-table-person"><span class="people-table-person__name">'+escapeHtml(row.name)+'</span>'+(row.phone?'<span class="people-table-person__phone">'+escapeHtml(row.phone)+'</span>':'')+'</div>';
    else if(c.key==='programs'){c.sortable=edit.active;c.render=row=>{const assigned=peoplePrimaryValue(row.person,'programs',row.all);return assigned?'<span title="'+escapeHtml(assigned)+'">'+escapeHtml(assigned)+'</span>':'';};}
    else if(c.key==='account')c.render=row=>row.account?'<span class="people-account-check" aria-label="Аккаунт есть">✓</span>':'';
    else if(c.key==='visitCount')c.header=headings('Кол-во','посещений');
    else if(c.key==='finance'){
      c.header=headings('Оплачено /','задолженность');
      c.render=row=>'<div class="people-table-person">'+(row.paidTotal==null?'—':'<span class="people-table-person__name">'+escapeHtml(money(row.paidTotal))+'</span>')+(row.debt>0.009?'<span class="people-table-person__phone people-table-debt">'+escapeHtml(money(row.debt))+'</span>':'')+'</div>';
    }else if(c.key==='visits'){
      c.header=headings('Первое / последнее','посещение');
      c.render=row=>stack(row.firstVisit?formatPersonVisitDate(row.firstVisit):'',row.lastVisit?formatPersonVisitDate(row.lastVisit):'');
    }else c.render=row=>peopleInlineCell(row,c,edit);
    if(edit.active&&(PEOPLE_CONTACTS[c.key]||c.key==='links')){
      const key=c.key;
      c.header=()=>'<div class="people-repeat-heading"><button type="button" data-table-sort="'+escapeHtml(key)+'">'+escapeHtml(c.label)+'</button>'+compactButton({kind:'add',data:'data-people-add-column="'+escapeHtml(key)+'"',aria:'Добавить '+(key==='links'?'ссылку':PEOPLE_CONTACTS[key].label.toLowerCase())})+'</div>';
    }
    columns.push(c);
  }
  if(!edit.active)columns.push({key:'edit',label:'',width:36,narrow:true,sortable:false,render:row=>compactButton({kind:'edit',className:'people-table-edit',data:'data-people-row-edit="'+escapeHtml(row.key)+'" title="Редактировать"',aria:'Редактировать клиента '+row.name})});
  const rows=items.map(person=>{
    const display=personDisplay(person),metadata=visitIndex.get(String(person.key))||{};
    const identity=new Set(memberPeople(person,all).map(p=>p.key));identity.add(person.key);
    const account=all.some(p=>identity.has(p.key)&&(p.accounts?.length||p.contactStatus==='registered'));
    return {person,all,key:person.key,code:display.uei,name:display.name,phone:display.phone,account,
      firstVisit:metadata.firstAttended||'',lastVisit:metadata.lastAttended||'',visitCount:metadata.visitCount??0,paidTotal:metadata.paidTotal,debt:metadata.debt};
  });
  if(edit.active&&columns.some(c=>c.key===edit.sortKey&&c.sortable)){const direction=edit.sortDesc?-1:1;rows.sort((a,b)=>{const sortValue=row=>edit.sortKey.startsWith('links:')?(peopleDraftValue(edit,row.person,'links',all)[Number(edit.sortKey.slice(6))]?.url||''):peopleFieldText(edit.sortKey,peopleDraftValue(edit,row.person,edit.sortKey,all));const av=sortValue(a),bv=sortValue(b);return direction*String(av).localeCompare(String(bv),'ru',{numeric:true});});}
  const min=columns.reduce((sum,c)=>sum+c.width,0);
  const colgroup='<colgroup>'+columns.map(c=>'<col'+(c.key==='name'&&!edit.active?'':' style="width:'+c.width+'px"')+'>').join('')+'</colgroup>';
  const table=dataTable({columns,rows,caption:'Клиенты',compact:true}).replace('<table>','<table style="'+(mobile?'width:':'min-width:')+min+'px;table-layout:fixed">'+colgroup);
  return mobile?mobileInlineTableMarkup(table):table;
}


function updatePeopleCount(root, total, selected = 0) {
  const counter = root.peopleCounter;
  if (!counter?.isConnected) return;
  counter.textContent = total == null ? '—' : selected ? `${total} / ${selected}` : String(total);
  counter.setAttribute('aria-label',total == null ? 'Количество клиентов уточняется' : `Клиентов в списке: ${total}. Выбрано: ${selected}`);
}

function bindDesktopPeopleTable(root, host, items) {
  const selected = root.peopleSelectedKeys ||= new Set();
  const all = host.querySelector('[data-people-select-all]');
  const sync = () => {
    const inputs = [...host.querySelectorAll('[data-people-select]')];
    const selectedCount = inputs.filter(input => input.checked).length;
    syncInlineSelection(all,inputs.length,selectedCount);
    updatePeopleCount(root,items.length,selectedCount);
    syncPeopleTableEdit(root);
  };
  host.querySelectorAll('[data-people-select]').forEach(input => input.addEventListener('change', () => {
    if (input.checked) selected.add(input.dataset.peopleSelect);
    else selected.delete(input.dataset.peopleSelect);
    sync();
  }));
  all?.addEventListener('change', () => {
    items.forEach(person => { if (all.checked) selected.add(String(person.key)); else selected.delete(String(person.key)); });
    host.querySelectorAll('[data-people-select]').forEach(input => { input.checked = all.checked; });
    sync();
  });
  sync();
}

function visiblePeople(root, visitIndex = null) {
  const query = root.peopleSearchInput?.value || '';
  const mode=getPeopleSortMode(),all=getAllPeople(),statuses=root.peopleEmailStatuses;
  const sorted=sortItems(getPeople(),mode==='emailPending'?'nameAsc':mode,visitIndex);
  if(mode==='emailPending'){
    const rank=person=>statuses?.get(personEmailVerificationSource(person,all)?.key)==='pending'?0:1;
    sorted.sort((a,b)=>rank(a)-rank(b));
  }
  return filterPeople(applyPeopleFilters(sorted,currentPeopleFilters(),visitIndex,statuses), query);
}

function bindPeopleInlineControls(root,host,items){
  host.querySelectorAll('[data-people-inline-key]').forEach(cell=>{
    const person=items.find(p=>p.key===cell.dataset.peopleInlineId),key=cell.dataset.peopleInlineKey;
    if(!person)return;
    const input=cell.querySelector('input');
    const changed=()=>{if(cell.hasAttribute('data-people-link-slot'))setPeopleLinkDraft(root,person,Number(cell.dataset.peopleLinkSlot),cell);else if(input){if(key==='code')input.value=Array.from(input.value).filter(ch=>/[A-Za-zА-Яа-яЁё0-9]/.test(ch)).slice(0,4).join('').toUpperCase();setPeopleDraft(root,person,key,input.value);}};
    cell.querySelectorAll('input').forEach(control=>{control.addEventListener('input',changed);control.addEventListener('change',changed);});
    cell.querySelector('[data-people-cell-popup]')?.addEventListener('click',event=>openPeopleCellEditor(root,person,key,event.currentTarget));
  });
}

function refreshPeopleList(root) {
  const host = root.querySelector('[data-people-list-host]');
  if (!host) return;
  const toolbar = root.peopleToolbar;
  const filterActive = Object.values(currentPeopleFilters()).some(Boolean);
  const sortActive = getPeopleSortMode() !== 'nameAsc';
  for (const [selector, active] of [['[data-people-desktop-filter]', filterActive], ['[data-people-desktop-sort]', sortActive]]) {
    const control = toolbar?.querySelector(selector);
    if (control && control.getAttribute('aria-pressed') !== String(active)) control.setAttribute('aria-pressed', String(active));
  }
  if (currentPeopleFilters().loyaltyMode && root.peopleLoyaltyLoading) {
    closePeopleBulkActions(root);
    host.textContent='Загружаем контакты…';
    updatePeopleCount(root,null);
    return;
  }
  if (currentPeopleFilters().loyaltyMode && root.peopleLoyaltyError) {
    closePeopleBulkActions(root);
    host.textContent=root.peopleLoyaltyError;
    updatePeopleCount(root,null);
    return;
  }
  const filters=currentPeopleFilters(),sort=getPeopleSortMode();
  const needsEmail=sort==='emailPending'||['pending','confirmed'].includes(filters.noEmail);
  if(needsEmail&&!root.peopleEmailStatuses){
    closePeopleBulkActions(root);updatePeopleCount(root,null);
    if(root.peopleEmailStatusError){host.textContent='Не удалось проверить email. Повторите выбор фильтра или сортировки.';return;}
    host.textContent='Проверяем email…';
    if(!root.peopleEmailStatusLoading){
      root.peopleEmailStatusLoading=true;
      void apiRequest('/online-booking/owner/people/email-verification').then(response=>apiResponseJson(response,'Не удалось проверить email')).then(payload=>{
        if(!Array.isArray(payload?.statuses))throw new Error('Не удалось проверить email');
        if(!host.isConnected||root.querySelector('[data-people-list-host]')!==host)return;
        root.peopleEmailStatuses=new Map(payload.statuses.map(item=>[item.personKey,item.state]));
        root.peopleEmailStatusLoading=false;refreshPeopleList(root);
      }).catch(()=>{
        if(!host.isConnected||root.querySelector('[data-people-list-host]')!==host)return;
        root.peopleEmailStatusError=true;root.peopleEmailStatusLoading=false;refreshPeopleList(root);
      });
    }
    return;
  }
  const needsFinance=['paidTotal','debt'].some(key=>sort.startsWith(key)||filters[key+'Min']||filters[key+'Max']);
  if(needsFinance&&!root.peopleFinanceReady){
    closePeopleBulkActions(root);host.textContent=root.peopleFinanceError?'Не удалось загрузить показатели оплат.':'Загружаем показатели оплат…';updatePeopleCount(root,null);return;
  }
  const query = root.peopleSearchInput?.value || '';
  const desktop = isV2DesktopWorkspace(root.closest('[data-v2-app]'));
  const visitIndex = root.peopleVisitIndex ||= buildPersonVisitIndex({ finance:root.peopleFinanceReady === true });
  const items = visiblePeople(root, visitIndex);
  const tableMode=desktop||peopleTableState(root).active;
  host.toggleAttribute('data-v2-body-scrollport',!tableMode);
  const previousTable=tableMode?host.querySelector('.ui-data-table--compact'):null;
  const scrollLeft=previousTable?.scrollLeft||0,scrollTop=previousTable?.scrollTop||0;
  host.innerHTML = tableMode ? desktopPeopleTable(root,items,visitIndex,!desktop) : mobilePeopleList(root,items,query,visitIndex);
  if (tableMode) {
    const table=host.querySelector('.ui-data-table--compact');
    if(table){table.scrollLeft=scrollLeft;table.scrollTop=scrollTop;}
    if(!desktop)syncMobileInlineTableScroll(host,scrollLeft,scrollTop);
    bindDesktopPeopleTable(root, host, items);
    const editState=peopleTableState(root);
    if(editState.active){
      initDatePickers(host);
      host.querySelectorAll('[data-people-add-column]').forEach(control=>control.addEventListener('click',()=>addPeopleTableColumn(root,control.dataset.peopleAddColumn)));
      host.querySelectorAll('[data-table-sort]').forEach(control=>{
        const key=control.dataset.tableSort;
        if(editState.sortKey===key){control.closest('th')?.setAttribute('aria-sort',editState.sortDesc?'descending':'ascending');control.textContent+=editState.sortDesc?' ↓':' ↑';}
        control.addEventListener('click',()=>{editState.sortDesc=editState.sortKey===key?!editState.sortDesc:false;editState.sortKey=key;refreshPeopleList(root);});
      });
      bindPeopleInlineControls(root,host,items);
      if(desktop)bindDesktopTableEnter(host,{
        enabled:()=>peopleTableState(root).active&&!peopleTableState(root).busy,
        fieldKey:input=>input.closest('[data-people-inline-key]')?.dataset.peopleInlineKey,
      });
      return;
    }
    host.querySelectorAll('[data-people-row-edit]').forEach(control=>{
      const row=control.closest('tr');
      if(!row)return;
      const key=control.dataset.peopleRowEdit;
      const open=()=>openPersonOverview(root,key,root.peopleOptions||{});
      const edit=()=>openPersonEdit(root,key,{onSaved:()=>{
        root.peopleVisitIndex=null;
        refreshPeopleList(root);
      }});
      const nameCell=row.querySelector('[data-table-column="name"]');
      if(nameCell){
        nameCell.tabIndex=0;
        nameCell.setAttribute('role','button');
        nameCell.setAttribute('aria-label','Открыть клиента '+(items.find(person=>String(person.key)===key)?.name||''));
        nameCell.addEventListener('keydown',event=>{
          if(event.key==='Enter'||event.key===' '){event.preventDefault();open();}
        });
      }
      row.addEventListener('click',event=>{
        if(event.target.closest('[data-table-column="select"]'))return;
        if(event.target.closest('[data-table-column="edit"]')){edit();return;}
        open();
      });
    });
  } else {
    bindDesktopPeopleTable(root,host,items);
    if(peopleTableState(root).active){initDatePickers(host);bindPeopleInlineControls(root,host,items);}
    else host.querySelectorAll('[data-person]').forEach(node=>node.addEventListener('click',()=>{
      openPersonOverview(root,node.dataset.person,root.peopleOptions||{});
    }));
  }
}

export function renderPeople(root, options = {}) {
  root.peopleOptions = options;
  const wide = isV2DesktopWorkspace(root.closest('[data-v2-app]'));
  root.peopleVisitIndex = null;
  root.peopleEmailStatuses=null;root.peopleEmailStatusLoading=false;root.peopleEmailStatusError=false;
  root.peopleFinanceReady = false;root.peopleFinanceError=false;
  root.peopleMetricsDispose?.();
  root.innerHTML = page([
    workspaceHeaderContext({title:'Клиенты'}),
    `<section class="ui-table-stack"><div class="ui-table-totals" data-table-totals-align="start"><output data-people-count aria-live="polite">—</output></div><div data-people-list-host></div></section>`,
  ]);
  const search = field({ name:'peopleSearch', type:'search', placeholder:wide?'Поиск по имени или коду':'Поиск по имени или UEI', autocomplete:'off', data:'data-people-search' });
  const editor=inlineEditorActionMarkup('data-people-table-edit');
  const toolsMarkup = wide ? `<section data-people-desktop-toolbar>
    <div class="people-desktop-tools">${search}
      <div class="people-desktop-actions people-desktop-query-tools">
        ${compactButton({kind:'filter',data:'data-people-desktop-filter title="Фильтр" aria-haspopup="dialog" aria-pressed="false"'})}
        ${compactButton({kind:'sort',data:'data-people-desktop-sort title="Сортировка" aria-haspopup="dialog" aria-pressed="false"'})}
      </div>
      <div class="people-desktop-actions people-desktop-actions--right">${editor}
        ${button(DATA_EXCHANGE_ICON,{variant:'secondary',className:'people-desktop-icon',data:'data-people-desktop-excel title="Обмен данными" aria-haspopup="dialog"',aria:'Обмен данными'})}
        ${button(VIEW_ICON,{variant:'secondary',className:'people-desktop-icon',data:'data-people-desktop-view title="Вид"',aria:'Вид'})}
        ${button(ADD_ICON,{variant:'secondary',className:'people-desktop-icon people-desktop-add',data:'data-people-desktop-add title="Добавить клиента" aria-haspopup="dialog"',aria:'Добавить клиента'})}
      </div>
    </div></section>` : `<div class="ui-header-action-stack" data-people-mobile-toolbar><div class="ui-header-actions">${editor}
      ${button(DATA_EXCHANGE_ICON,{variant:'secondary',data:'data-people-desktop-excel',aria:'Обмен данными'})}
      ${button(VIEW_ICON,{variant:'secondary',data:'data-people-desktop-view',aria:'Вид'})}
      ${button(ADD_ICON,{data:'data-people-desktop-add',aria:'Добавить клиента'})}
    </div><div class="ui-header-query"><div class="people-search ui-search-field">${search}</div>
      ${compactButton({kind:'filter',data:'data-people-desktop-filter title="Фильтр" aria-pressed="false"'})}
      ${compactButton({kind:'sort',data:'data-people-desktop-sort title="Сортировка" aria-pressed="false"'})}
    </div><div data-people-mobile-edit-label hidden></div></div>`;
  let [searchRow] = setV2ZHeaderRows(root, [toolsMarkup], {
    desktopTitle: wide ? 'Клиенты' : null,
  });
  if (!searchRow) {root.querySelector('[data-people-list-host]')?.insertAdjacentHTML('beforebegin',toolsMarkup); searchRow=root;}
  root.peopleToolbar=searchRow;
  const edit=peopleTableState(root);
  searchRow?.querySelector('[data-people-table-edit]')?.addEventListener('click',event=>{
    if(edit.busy)return;
    const mode=event.currentTarget.dataset.inlineEditorMode;
    if(mode==='save'){void savePeopleTable(root);return;}
    if(mode==='apply'){openPeopleBulkActions(root,event.currentTarget,{mobile:!wide});return;}
    if(edit.retryKeys.size)return;
    if(edit.active&&!edit.drafts.size){discardPeopleTableDraft(edit);delete edit.mobileColumns;refreshPeopleList(root);return;}
    openPeopleColumns(root,event.currentTarget,{desktop:wide});
  });
  root.peopleSearchInput = searchRow?.querySelector('[data-people-search]') || null;
  root.peopleCounter = root.querySelector('[data-people-count]');
  root.peopleRefreshPresentation = () => refreshPeopleList(root);
  searchRow?.querySelector('[data-people-desktop-filter]')?.addEventListener('click', event => openFilterSettings(root, event.currentTarget));
  searchRow?.querySelector('[data-people-desktop-excel]')?.addEventListener('click', event => openPeopleExcelMenu(root, {
    anchor:event.currentTarget,
    getRows: () => {
      if (currentPeopleFilters().loyaltyMode && (root.peopleLoyaltyLoading || root.peopleLoyaltyError)) throw new Error('Список ещё загружается. Повторите выгрузку после обновления.');
      return visiblePeople(root);
    },
    onLoaded: () => renderPeople(root, options)
  }));
  searchRow?.querySelector('[data-people-desktop-sort]')?.addEventListener('click', event => openSortSettings(root,event.currentTarget));
  searchRow?.querySelector('[data-people-desktop-view]')?.addEventListener('click', () => openPeopleAppearanceQ(root,options));
  searchRow?.querySelector('[data-people-desktop-add]')?.addEventListener('click', event => openAddMenu(root,options,event.currentTarget));
  peopleTableState(root).loyaltyReady=false;
  root.peopleLoyaltyLoading=Boolean(currentPeopleFilters().loyaltyMode);
  root.peopleLoyaltyError='';
  refreshPeopleList(root);
  {
    void refreshPeopleLoyaltyData().then(()=>{
      if(!root.isConnected)return;
      root.peopleLoyaltyLoading=false;
      peopleTableState(root).loyaltyReady=true;
      refreshPeopleList(root);
    }).catch(()=>{
      if(!root.isConnected)return;
      root.peopleLoyaltyLoading=false;
      root.peopleLoyaltyError='Не удалось загрузить программы. Повторите попытку.';
      refreshPeopleList(root);
    });
  }
  root.peopleSearchInput?.addEventListener('input', () => refreshPeopleList(root));
  {
    const host = root.querySelector('[data-people-list-host]');
    let disposed = false;
    let queued = false;
    const current = () => !disposed && host?.isConnected && root.querySelector('[data-people-list-host]') === host;
    const invalidate = () => {
      if (!current() || queued) return;
      queued = true;
      queueMicrotask(() => {
        queued = false;
        if (!current()) return;
        root.peopleVisitIndex = null;
        if(!peopleTableState(root).active)refreshPeopleList(root);
      });
    };
    const events = ['professional:records-changed','professional:dds-changed','professional:people-changed'];
    events.forEach(event=>window.addEventListener(event,invalidate));
    const dispose = () => {
      if(disposed)return;
      disposed = true; events.forEach(event=>window.removeEventListener(event,invalidate));
      closePeopleBulkActions(root);
      discardPeopleTableDraft(peopleTableState(root));
      root.peopleSelectedKeys?.clear();
    };
    root.peopleMetricsDispose = dispose;
    void loadAuxiliaryState('tags').then(()=>{if(current()){
      if(!peopleTableState(root).active)refreshPeopleList(root);
      else host.querySelectorAll('[data-people-inline-key="tags"]').forEach(cell=>{const person=getAllPeople().find(p=>p.key===cell.dataset.peopleInlineId);const node=cell.querySelector('.ui-select__value');if(person&&node)node.textContent=peopleFieldText('tags',peopleDraftValue(peopleTableState(root),person,'tags'))||' ';});
    }}).catch(error=>{if(current())console.error('Не удалось загрузить ярлыки клиентов',error);});
    void loadFinanceState().then(()=>{
      if (!current()) return;
      root.peopleFinanceReady = true;
      invalidate();
    }).catch(error=>{
      if(current()){root.peopleFinanceError=true;if(!peopleTableState(root).active)refreshPeopleList(root);console.error('Не удалось загрузить показатели оплат клиентов',error);}
    });
    return () => root.peopleMetricsDispose?.();
  }
}

function openSortSettings(root, anchor = null) {
  if (anchor) {
    const labels = {nameAsc:'Имя — от А до Я',nameDesc:'Имя — от Я до А',ueiAsc:'Код — по возрастанию',ueiDesc:'Код — по убыванию',lastAsc:'Посещение — сначала ранние',lastDesc:'Посещение — сначала недавние'};
    const markup = '<div class="people-action-menu">' + sortOptions().map(option =>
      button(escapeHtml(labels[option.value] || option.label), {variant:'secondary',data:`data-people-sort-choice="${escapeHtml(option.value)}" aria-pressed="${option.value === getPeopleSortMode()}"`})
    ).join('') + '</div>';
    const layer = mountModal(anchor,modal(markup,{title:'Сортировка',variant:'x',surface:'app',xRole:'action',className:'people-action-popup people-sort-popup'}));
    layer?.querySelectorAll('[data-people-sort-choice]').forEach(node=>node.addEventListener('click',()=>{
      setPeopleSortMode(node.dataset.peopleSortChoice);
      if(!root.peopleEmailStatusLoading){root.peopleEmailStatuses=null;root.peopleEmailStatusError=false;}
      layer.v2Close?.();
      refreshPeopleList(root);
    }));
    return layer;
  }
  const layer = mountModal(anchor || root, modal(`<div class="form-grid">${select({
    label: 'Сортировка',
    value: getPeopleSortMode(),
    options: sortOptions(),
    aria: 'Сортировка клиентов',
    data: 'data-people-sort-settings',
  })}</div>`, { title: 'Сортировка', variant: 'x', surface: 'app' }));
  layer?.querySelector('[data-people-sort-settings]')?.addEventListener('change', (event) => {
    setPeopleSortMode(event.target.value);
    if(!root.peopleEmailStatusLoading){root.peopleEmailStatuses=null;root.peopleEmailStatusError=false;}
    refreshPeopleList(root);
  });
  return layer;
}

function peopleProgramSelect(filters={}){
  const options=[{value:'',label:'Все программы'},...peopleProgramOptions(getPeople())];
  if(filters.loyaltyProgram&&!options.some(item=>item.value===filters.loyaltyProgram)){
    options.push({value:filters.loyaltyProgram,label:'Программа недоступна'});
  }
  return select({
    name:'peopleLoyaltyProgramFilter',value:filters.loyaltyProgram||'',aria:'Выбор программы',
    options,
  });
}

function peopleFilterFields(filters = {}) {
  return `<div class="form-grid">
    ${select({ label: 'Пол', name: 'peopleGenderFilter', value: filters.gender, options: [
      { value: '', label: 'Без фильтра' }, { value: 'female', label: 'Женский' }, { value: 'male', label: 'Мужской' }, { value: 'none', label: 'Не указан' },
    ] })}
    ${select({ label: 'Месяц рождения', name: 'peopleBirthdayFilter', value: filters.birthday, options: [
      { value: '', label: 'Без фильтра' }, ...BIRTH_MONTH_OPTIONS,
      { value: 'has', label: 'Дата указана' }, { value: 'none', label: 'Дата не указана' },
    ] })}
    ${select({ label: 'Ярлык', name: 'peopleTagFilter', value: filters.tag, options: tagFilterOptions() })}
    <div data-people-procedure-filter>${hasCurrentProceduresSnapshot()
      ? select({ label: 'Услуга', name: 'peopleProcedureFilter', value: filters.procedure, options: procedureFilterOptions() })
      : '<div class="field">Услуга: загрузка…</div>'}</div>
    ${workplaceFilterOptions().length ? select({
      label: 'Рабочее пространство', name: 'peopleWorkplaceFilter',
      value: filters.workplace, options: workplaceFilterOptions(),
    }) : ''}
    ${select({
      label:'Скидка / программа',name:'peopleLoyaltyFilter',value:filters.loyaltyMode,aria:'Скидка или программа',
      options:[{value:'',label:'Без фильтра'},{value:'discount',label:'Скидка'},{value:'program',label:'Программа'}],
    })}
    <div data-people-program-filter${filters.loyaltyMode==='program'?'':' hidden'}>
      ${filters.loyaltyMode==='program'?peopleProgramSelect(filters):''}
    </div>
    ${select({ label: 'Email', name: 'peopleNoEmailFilter', value: filters.noEmail, options: [{ value: '', label: 'Без фильтра' }, { value: 'has', label: 'Указан' }, { value: 'yes', label: 'Не указан' }, {value:'pending',label:'Не подтверждён'}, {value:'confirmed',label:'Подтверждён'}] })}
    ${[['phone','Телефон'],['telegram','Telegram'],['link','Ссылка'],['note','Примечание'],['account','Аккаунт']].map(([key,label])=>select({label,name:'peoplePresence-'+key,value:filters[key],options:[{value:'',label:'Без фильтра'},{value:'has',label:'Есть'},{value:'none',label:'Нет'}]})).join('')}
    ${select({ label: 'Посещения', name: 'peopleRecordPeriodFilter', value: filters.recordPeriod, options: [
      { value: '', label: 'Без фильтра' },
      { value: '1', label: 'За 1 месяц' },
      { value: '3', label: 'За 3 месяца' },
      { value: '6', label: 'За 6 месяцев' },
      { value: 'range', label: 'За период' },
      { value: 'none', label: 'Без посещений' },
    ] })}
    ${[['visitCount','Количество посещений'],['paidTotal','Оплачено, ₽'],['debt','Задолженность, ₽']].map(([key,label])=>'<div class="form-grid form-grid--two">'+field({name:'peopleMetric-'+key+'Min',label:label+' от',value:filters[key+'Min'],type:'number',min:0})+field({name:'peopleMetric-'+key+'Max',label:label+' до',value:filters[key+'Max'],type:'number',min:0})+'</div>').join('')}
    <div data-people-record-range${filters.recordPeriod === 'range' ? '' : ' hidden'}>
      <div class="form-grid form-grid--two">
        ${datePicker({ name: 'peopleRecordFromFilter', value: filters.recordFrom || '', label: '', placeholder: 'С даты', allowClear: true, modalSurface: 'app' })}
        ${datePicker({ name: 'peopleRecordToFilter', value: filters.recordTo || '', label: '', placeholder: 'По дату', allowClear: true, modalSurface: 'app' })}
      </div>
    </div>
  </div>`;
}

function openFilterSettings(root, anchor = null) {
  const desktopMenu = Boolean(anchor && isV2DesktopWorkspace(root.closest('[data-v2-app]')));
  let applied = currentPeopleFilters();
  let draft = { ...applied };
  const hasFilters = (filters) => Object.values(filters).some(Boolean);
  const sameFilters = (left, right) => Object.keys(applied).every((key) => String(left[key] || '') === String(right[key] || ''));
  const layer = mountModal(anchor || root, modal(`
    <div data-people-filter-fields>${peopleFilterFields(draft)}</div>
    <div class="modal-actions" data-people-filter-actions hidden>
      ${button(desktopMenu ? 'Сбросить' : 'Применить', { data: 'data-people-filter-action', variant: desktopMenu ? 'secondary' : 'primary' })}
    </div>`, { title: 'Фильтр', variant: 'x', surface: 'app', className: anchor ? 'people-action-popup people-filter-popup' : '' }));
  if (!layer) return null;
  initDatePickers(layer);
  const action = layer.querySelector('[data-people-filter-action]');
  const actions = layer.querySelector('[data-people-filter-actions]');
  let loyaltyReady=false;
  let loyaltyError='';
  let programHost=layer.querySelector('[data-people-program-filter]');
  const refreshProgramSelect=()=>{
    if(programHost && draft.loyaltyMode==='program')programHost.innerHTML=peopleProgramSelect(draft);
  };

  const validDates = filters => filters.recordPeriod !== 'range' || (
    /^\d{4}-\d{2}-\d{2}$/.test(filters.recordFrom)
    && /^\d{4}-\d{2}-\d{2}$/.test(filters.recordTo)
    && filters.recordFrom <= filters.recordTo);
  const validMetrics=filters=>['visitCount','paidTotal','debt'].every(key=>!filters[key+'Min']||!filters[key+'Max']||Number(filters[key+'Min'])<=Number(filters[key+'Max']));
  const applyDesktopFilters = () => {
    if (!desktopMenu) return;
    // Incomplete date edits must not create an empty or invalid result.
    const next = { ...draft };
    if (!validDates(next)) {
      next.recordPeriod = applied.recordPeriod;
      next.recordFrom = applied.recordFrom;
      next.recordTo = applied.recordTo;
    }
    if(!validMetrics(next))return;
    if (sameFilters(next, applied)) return;
    applied = setPeopleFilters(next);
    if(!root.peopleEmailStatusLoading){root.peopleEmailStatuses=null;root.peopleEmailStatusError=false;}
    root.peopleLoyaltyLoading = Boolean(applied.loyaltyMode) && !loyaltyReady && !loyaltyError;
    root.peopleLoyaltyError = applied.loyaltyMode && loyaltyError ? 'Не удалось загрузить программы. Повторите попытку.' : '';
    refreshPeopleList(root);
  };
  const updateAction = () => {
    if (desktopMenu) {
      action.disabled = false;
      action.textContent = 'Сбросить';
      action.classList.add('ui-button--secondary');
      actions.hidden = !hasFilters(applied) && !hasFilters(draft);
      return;
    }
    const changed = !sameFilters(draft, applied);
    const datesValid = draft.recordPeriod !== 'range' || (
      /^\d{4}-\d{2}-\d{2}$/.test(draft.recordFrom)
      && /^\d{4}-\d{2}-\d{2}$/.test(draft.recordTo)
      && draft.recordFrom <= draft.recordTo);
    action.disabled = changed && (!datesValid || !validMetrics(draft) || (Boolean(draft.loyaltyMode) && (!loyaltyReady || Boolean(loyaltyError))));
    const reset = !changed && hasFilters(applied);
    actions.hidden = !changed && !reset;
    action.textContent = changed ? 'Применить' : 'Сбросить';
    action.classList.toggle('ui-button--secondary', reset);
  };

  // Desktop applies valid selections immediately; Mobile retains explicit Apply.
  layer.addEventListener('change', (event) => {
    const keyByName = {
      peopleGenderFilter: 'gender',
      peopleBirthdayFilter: 'birthday',
      peopleTagFilter: 'tag',
      peopleProcedureFilter: 'procedure',
      peopleWorkplaceFilter: 'workplace',
      peopleNoEmailFilter: 'noEmail',
      peopleLoyaltyFilter: 'loyaltyMode',
      peopleLoyaltyProgramFilter: 'loyaltyProgram',
      peopleRecordPeriodFilter: 'recordPeriod',
      peopleRecordFromFilter: 'recordFrom',
      peopleRecordToFilter: 'recordTo',
    };
    const key = keyByName[event.target?.name]||(['phone','telegram','link','note','account'].find(key=>event.target?.name==='peoplePresence-'+key))||(['visitCount','paidTotal','debt'].flatMap(key=>[key+'Min',key+'Max']).find(key=>event.target?.name==='peopleMetric-'+key));
    if (!key) return;
    draft[key] = String(event.target.value || '');
    if (key === 'loyaltyMode') {
      if(draft.loyaltyMode!=='program')draft.loyaltyProgram='';
      if(programHost){
        programHost.hidden=draft.loyaltyMode!=='program';
        if(programHost.hidden)programHost.innerHTML='';
        else refreshProgramSelect();
      }
    }
    if (key === 'recordPeriod') {
      if (draft.recordPeriod !== 'range') {
        draft.recordFrom = '';
        draft.recordTo = '';
      }
      const rangeHost = layer.querySelector('[data-people-record-range]');
      if (rangeHost) rangeHost.hidden = draft.recordPeriod !== 'range';
    }
    applyDesktopFilters();
    updateAction();
  });

  action.addEventListener('click', () => {
    if (!desktopMenu && !sameFilters(draft, applied)) {
      if (action.disabled) return;
      applied = setPeopleFilters(draft);
      if(!root.peopleEmailStatusLoading){root.peopleEmailStatuses=null;root.peopleEmailStatusError=false;}
      root.peopleLoyaltyLoading=false;
      root.peopleLoyaltyError='';
      refreshPeopleList(root);
      layer.v2Close?.();
      return;
    }
    if (!hasFilters(applied) && !(desktopMenu && hasFilters(draft))) return;
    applied = setPeopleFilters({});
    draft = { ...applied };
    root.peopleLoyaltyLoading=false;
    root.peopleLoyaltyError='';
    const fields = layer.querySelector('[data-people-filter-fields]');
    if (fields) {
      fields.innerHTML = peopleFilterFields(draft);
      initDatePickers(fields);
      programHost = layer.querySelector('[data-people-program-filter]');
    }
    refreshPeopleList(root);
    updateAction();
  });

  // Fetch real assignments and available program definitions without delaying X opening.
  void refreshPeopleLoyaltyData().then(()=>{
    loyaltyReady=true;
    if (desktopMenu && root.isConnected && currentPeopleFilters().loyaltyMode) {
      root.peopleLoyaltyLoading=false;
      root.peopleLoyaltyError='';
      refreshPeopleList(root);
    }
    if(!layer.isConnected)return;
    refreshProgramSelect();
    if(!desktopMenu && currentPeopleFilters().loyaltyMode){
      root.peopleLoyaltyLoading=false;
      root.peopleLoyaltyError='';
      refreshPeopleList(root);
    }
    updateAction();
  }).catch(()=>{
    loyaltyReady=false;
    loyaltyError='Не удалось загрузить программы';
    if (desktopMenu && root.isConnected && currentPeopleFilters().loyaltyMode) {
      root.peopleLoyaltyLoading=false;
      root.peopleLoyaltyError='Не удалось загрузить программы. Повторите попытку.';
      refreshPeopleList(root);
    }
    if(!layer.isConnected)return;
    if(programHost && draft.loyaltyMode==='program')programHost.textContent=loyaltyError;
    updateAction();
  });
  if (!hasCurrentProceduresSnapshot()) {
    void loadRecordCreationOperationalState().then(() => {
      if (!layer.isConnected) return;
      const host = layer.querySelector('[data-people-procedure-filter]');
      if (!host) return;
      host.innerHTML = select({
        label: 'Услуга',
        name: 'peopleProcedureFilter',
        value: draft.procedure,
        options: procedureFilterOptions(),
      });
    }).catch(() => {
      if (!layer.isConnected) return;
      const host = layer.querySelector('[data-people-procedure-filter]');
      if (host) host.textContent = 'Не удалось загрузить услуги';
    });
  }
  updateAction();
  return layer;
}

// The shared Excel migration tool is not ready. Keep the existing filtered
// export intact; don't fabricate a contact import workflow or template schema.
function openPeopleAppearanceQ(root, options = {}) {
  const values = getPeople();
  const sample = values[0] || {
    key: '', name: 'Имя', surname: 'Фамилия', phones: ['+7 900 000-00-00'],
    emails: [], telegrams: [], uei: '0000', photo: '',
  };
  return openEntityCardAppearanceQ(root, {
    title: 'Вид',
    className: isV2DesktopWorkspace(root.closest('[data-v2-app]')) ? 'people-card-appearance-q' : '',
    typeLabel: 'Карта',
    typeOptions: [{ value: 'person', label: 'Клиент' }],
    initialType: 'person',
    targetOptions: () => [],
    allowPhoto: false,
    resolve: () => ({
      appearance: personCardAppearance(sample),
      fields: personCardFields(sample),
      photo: sample.photo || '',
      photoPosition: '50% 50%',
    }),
    save: async ({ appearance }) => {
      saveCardAppearanceTemplate('person', { appearance, photo: '', photoPosition: '50% 50%' });
    },
    onSaved: () => renderPeople(root, options),
  });
}


function openAddMenu(root, options = {}, anchor = null) {
  const allowReal = canUseRealPersonalData();
  const desktopMenu = Boolean(anchor);
  const layer = mountModal(anchor || root, modal(`<div class="${desktopMenu ? 'people-action-menu' : 'modal-actions'}">
    ${button(desktopMenu ? '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="3" width="16" height="18" rx="2"/><circle cx="12" cy="9" r="2.5"/><path d="M8 16c0-3 8-3 8 0M2 7h2m-2 5h2m-2 5h2"/></svg><span>Из контактов</span>' : 'Из контакта', { variant: 'secondary', data: 'data-add-from-contacts' })}
    ${button(desktopMenu ? '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="9" cy="7" r="3"/><path d="M3 20v-2a6 6 0 0 1 12 0v2m4-12v6m-3-3h6"/></svg><span>Внести вручную</span>' : 'Внести вручную', { variant: 'secondary', data: 'data-add-manual' })}
  </div><div class="form-error" data-add-choice-error></div>`, {
    title: 'Добавить клиента',
    variant: 'x',
    surface: 'app',
    className: desktopMenu ? 'people-action-popup' : '',
  }));
  if (!layer) return null;

  layer.querySelector('[data-add-manual]')?.addEventListener('click', () => {
    layer.v2Close?.();
    openCreateX(root, options);
  });
  layer.querySelector('[data-add-from-contacts]')?.addEventListener('click', async () => {
    const error = layer.querySelector('[data-add-choice-error]');
    if (!allowReal) {
      if (error) error.textContent = 'Добавление реальных контактов недоступно в текущем режиме.';
      return;
    }
    if (!navigator.contacts?.select) {
      if (error) error.textContent = 'Доступ к системным контактам не поддерживается этим браузером.';
      return;
    }
    try {
      const contact = (await navigator.contacts.select(['name', 'tel'], { multiple: false }))[0];
      if (!contact) return;
      layer.v2Close?.();
      openCreateX(root, options, {
        name: contact.name?.[0] || '',
        phone: contact.tel?.[0] || '',
      });
    } catch {}
  });
  return layer;
}

function openCreateX(root, options = {}, preset = {}) {
  const layer = mountModal(root, modal(personCreateForm(preset), {
    title: 'Внести вручную',
    variant: 'x',
    surface: 'app',
    className: 'people-create-x',
  }));
  if (!layer) return null;
  bindPersonCreateForm(layer, {
    onCreated: (person) => {
      layer.v2Close?.();
      renderPeople(root, options);
      openPersonOverview(root, person.key, options);
    },
  });
  return layer;
}

function bindPersonContext(root, person, options = {}) {
  root.querySelector('[data-person-direct-chat]')?.addEventListener('click', () => {
    options.onDirectChat?.(person.key);
  });
}

function overviewCard(person) {
  const display = personDisplay(person);
  return entityVisualCard({
    appearance: personCardAppearance(person),
    fields: personCardFields(person),
    image: person.photo || '',
    imagePosition: '50% 50%',
    interactive: true,
    data: 'data-person-card',
    aria: `Открыть данные ${display.name}`,
  });
}

function personOverviewTools(layer, person, options = {}) {
  const fullPage = layer.matches('[data-v2-z-layer]');
  const header = fullPage
    ? layer.querySelector(':scope > [data-v2-z-header] > [data-v2-z-header-content]')
    : layer.closest('[data-v2-q="true"]')?.querySelector('[data-v2-q-header-content]');
  if (!header) return;
  const markup = `${fullPage ? '' : '<div class="people-overview-heading"><h2 class="v2-q-title">Клиент</h2></div>'}
  <div class="people-overview-toolbar ui-header-actions" data-v2-layer-gesture-ignore>
    <div class="people-overview-tools ui-header-actions">
      ${compactButton({ kind: 'document', data: 'data-person-overview-documents data-v2-anchor-width="520" title="Документы"', aria: 'Документы' })}
      ${compactButton({ kind: 'history', data: 'data-person-overview-history title="История"', aria: 'История' })}
      ${compactButton({ kind: 'programs', data: 'data-person-overview-programs title="Программы" aria-haspopup="dialog"', aria: 'Программы' })}
    </div>
    ${button('Записать', { className: 'people-overview-record', data: 'data-person-overview-record' })}
  </div>`;
  if (fullPage) setV2ZHeaderRows(layer, [markup], { desktopTitle: 'Клиент' });
  else header.innerHTML = markup;
  header.querySelector('[data-person-overview-documents]')?.addEventListener('click', (event) => openPersonDocuments(layer, person, event.currentTarget));
  header.querySelector('[data-person-overview-history]')?.addEventListener('click', () => void openPersonHistoryQ(layer, person, options));
  header.querySelector('[data-person-overview-programs]')?.addEventListener('click', (event) => {
    const kinds = personProgramActionTypes();
    const menu = mountModal(event.currentTarget, modal(kinds.length
      ? '<div class="people-action-menu">' + kinds.map(item => button(escapeHtml(item.label), { variant: 'secondary', data: 'data-person-overview-program-kind="'+escapeHtml(item.id)+'"' })).join('') + '</div>'
      : emptyState('Нет доступных программ', 'Доступные программы появятся здесь.'), {
      title: 'Программы', variant: 'x', surface: 'app', xRole: 'action', className: 'people-action-popup',
    }));
    menu?.querySelectorAll('[data-person-overview-program-kind]').forEach(control => control.addEventListener('click', () => {
      const kind = control.dataset.personOverviewProgramKind;
      menu.v2Close?.();
      openPersonProgramActions(layer, person, { onChanged: options.onProgramChanged, initialKind: kind });
    }));
  });
  header.querySelector('[data-person-overview-record]')?.addEventListener('click', async (event) => {
    const control = event.currentTarget;
    control.disabled = true;
    try { await openPersonRecordCreation({ person }); }
    finally { if (control.isConnected) control.disabled = false; }
  });
  layer.querySelector('[data-person-overview-delete]')?.addEventListener('click', () => confirmDelete(layer, person, options.onDeleted));
}

// Only an existing Account linkage can offer verification. A locally
// entered phone/email or a UEI association is not a recovery identity.
// For a linked group, select the exact existing member with the sole Account.
function personEmailVerificationSource(person, all) {
  const members=[person,...memberPeople(person,all)];
  const ids=[...new Set(members.flatMap(member=>member.accounts||[]).map(id=>String(id||'').trim()).filter(Boolean))];
  if(ids.length!==1)return null;
  return members.find(member=>(member.accounts||[]).includes(ids[0]))||null;
}

// The action belongs immediately below the existing Email fields, not
// to the modal's floating Save/Delete footer.
async function bindPersonEmailVerification(host,source,form){
  if(!host||!source||!form)return;
  const path='/online-booking/owner/people/'+encodeURIComponent(source.key)+'/email-verification';
  const action=host.querySelector('[data-person-email-verification-send]');
  const status=host.querySelector('[data-person-email-verification-status]');
  let registered='',sent=false;
  const matches=()=>registered&&collectRepeatedEntries(form,'emails').some(entry=>String(entry.value||'').trim().toLowerCase()===registered);
  const sync=()=>{
    const row=[...form.querySelectorAll('[data-repeated-name="emails"] [data-repeated-row]')].find(item=>String(item.querySelector('input[name="emails"]')?.value||'').trim().toLowerCase()===registered);
    if(row&&registered&&row.nextElementSibling!==host)row.after(host);
    host.hidden=!registered||!row;action.hidden=sent;
  };
  form.addEventListener('input',sync);
  form.addEventListener('change',sync);
  action.addEventListener('click',async()=>{
    if(action.disabled||!matches())return;
    action.disabled=true;
    try{
      const payload=await apiResponseJson(await apiRequest(path+'/request',{method:'POST',timeoutMs:20000}),
        'Не удалось отправить подтверждение');
      if(!host.isConnected)return;
      if(payload?.alreadyVerified===true){host.hidden=true;registered='';return;}
      if(payload?.sent===true){status.textContent='Письмо отправлено';sent=true;sync();return;}
      if(payload?.throttled===true){status.textContent='Письмо уже запрошено. Повторить через 10 мин.';return;}
      status.textContent='Отправка не подтверждена';
    }catch(error){if(host.isConnected)status.textContent=error?.message||'Не удалось отправить подтверждение';}
    finally{if(host.isConnected)action.disabled=false;}
  });
  try{
    const payload=await apiResponseJson(await apiRequest(path),'Не удалось проверить email');
    if(!host.isConnected||payload?.state!=='pending')return;
    registered=String(payload.email||'').trim().toLowerCase();sync();
  }catch{/* No verified server status, no action and no extra placeholder. */}
}

async function renderPersonOverview(layer, baseRoot, key, options = {}) {
  const person = getAllPeople().find((item) => item.key === key);
  if (!person) {
    layer.v2Close?.();
    if (baseRoot.querySelector?.('[data-people-list-host]')) renderPeople(baseRoot, options);
    return;
  }
  if (!layer.isConnected) return;
  const revision = Symbol('person-overview');
  layer.personOverviewRevision = revision;
  // Both device layouts share the same overview actions; only their surface differs.
  const fullPage = layer.classList.contains('people-desktop-overview-z');
  const desktop = layer.hasAttribute('data-desktop-person-overview');
  const contextOptions = {
    ...options,
    onProgramChanged: () => void renderPersonOverview(layer, baseRoot, person.key, options),
    onDeleted: () => {
      layer.v2Close?.();
      if (baseRoot.querySelector?.('[data-people-list-host]')) renderPeople(baseRoot, options);
    },
  };
  layer.innerHTML = page([
    personQContext(person, desktop && fullPage ? { title: 'Клиент' } : {}),
    overviewCard(person),
    '<div data-person-relationships></div>',
    actionBlock(
      button('Удалить', { variant: 'danger', data: 'data-person-overview-delete data-ui-keyboard-action="auxiliary"' }),
      { className: desktop && fullPage ? 'v2-desktop-danger-footer' : 'people-overview-footer' },
    ),
  ]);
  setV2ZHeaderRows(layer, []);
  bindPersonContext(layer, person, contextOptions);
  personOverviewTools(layer, person, contextOptions);
  layer.querySelector('[data-person-card]')?.addEventListener('click', () => {
    openPersonEdit(fullPage ? layer : baseRoot, person.key, {
      onSaved: (nextKey) => void renderPersonOverview(layer, baseRoot, nextKey || person.key, options),
    });
  });
  notifyContext();
  // Paint identity and usable actions before lazy E modules.
  await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  const current = () => layer.isConnected && layer.personOverviewRevision === revision;
  if (!current()) return;
  try {
    const relationships = await buildPersonRelationshipSections(person);
    if (!current()) return;
    const host = layer.querySelector('[data-person-relationships]');
    if (!host) return;
    const template = document.createElement('template');
    template.innerHTML = relationships.markup;
    host.replaceChildren(...(template.content.querySelector('[data-person-relationships]')?.childNodes || []));
    relationships.bind(layer, (detail) => openPersonRelationshipQ(fullPage ? layer : baseRoot, person, detail, {
      ...options,
      onNativeChanged: () => renderPersonOverview(layer, baseRoot, person.key, options),
    }));
  } catch (error) {
    if (current()) {
      const host = layer.querySelector('[data-person-relationships]');
      if (host) host.innerHTML = emptyState('Программы недоступны','Не удалось загрузить данные. Повторите вход.');
      console.error(error);
    }
  }
}

export async function openPersonRelationshipQ(root, person, detail, options = {}) {
  // The E owner supplies its original Q with full V actions. Contacts has
  // no Loyalty-specific type branches, menu copies, or business logic.
  if (typeof detail?.open === 'function') {
    try {
      return await detail.open(root, person, options.onNativeChanged);
    } catch (error) {
      openNotice({
        title: detail?.title || 'Программа',
        message: error instanceof Error ? error.message : 'Не удалось открыть программу',
      });
      return null;
    }
  }
  const layer = mountModal(root, modal(`${personQContext(person)}${detail?.body || ''}`, {
    title: detail?.title || name(person),
    variant: 'q',
    surface: 'app',
    className: 'people-program-q',
  }));
  if (layer) bindPersonContext(layer, person, options);
  return layer;
}

function openPersonOverview(root, key, options = {}) {
  if (!key) return null;
  const desktop = isV2DesktopWorkspace(root.closest?.('[data-v2-app]') || document.querySelector('.v2-app--workspace'));
  if (desktop || options.presentation === 'q') {
    // Only navigation from the Clients list replaces its H work area. Preserve
    // other entry points (including Journal) until their own review.
    if (desktop && options.presentation !== 'q' && root.querySelector?.('[data-people-list-host]')) {
      const layer = mountV2ZLayer(root, v2ZLayer('', { className: 'people-overview-layer people-desktop-overview-z' }), {
        stack: true,
        onClose: options.onClose || null,
      });
      if (!layer) return null;
      layer.setAttribute('data-desktop-person-overview', '');
      layer.innerHTML = page([workspaceHeaderContext({title:'Клиент'}), emptyState('Клиент', 'Загружаем данные…')]);
      setV2ZHeaderRows(layer, [], { desktopTitle: 'Клиент' });
      void renderPersonOverview(layer, root, key, options).catch(error => {
        if (layer.isConnected) layer.innerHTML = page([workspaceHeaderContext({title:'Клиент'}), emptyState('Клиент', 'Не удалось открыть клиента.')]);
        console.error(error);
      });
      return layer;
    }
    const layer = mountModal(root, modal(`<div data-person-overview-modal${desktop ? ' data-desktop-person-overview' : ''}></div>`,
      { title:'Клиент', variant:'q', surface:'app', className:desktop ? 'people-desktop-overview-q' : 'people-overview-q' }));
    const host = layer?.querySelector('[data-person-overview-modal]');
    if (!host) return layer;
    const close = layer.v2Close?.bind(layer);
    host.v2Close = () => layer.v2Close?.();
    if (close && options.onClose) layer.v2Close = () => { if (layer.isConnected) { close(); options.onClose(); } };
    void renderPersonOverview(host, root, key, options).catch(error => {
      if (host.isConnected) host.textContent = 'Не удалось открыть клиента.';
      console.error(error);
    });
    return layer;
  }
  const layer = mountV2ZLayer(root, v2ZLayer('', { className: 'people-overview-layer' }), {
    stack: true,
    onClose: options.onClose || null,
  });
  if (!layer) return null;
  void renderPersonOverview(layer, root, key, options);
  return layer;
}

export function openPerson({ root = document.body, key, onClose, onDirectChat, presentation = '' } = {}) {
  return openPersonOverview(root, key, { onClose, onDirectChat, presentation });
}

function memberPeople(person, all) {
  const members = getMembers(person.uei);
  if (members.length <= 1) return [person];
  const ids = members.map((member) => member.startsWith('person:') ? member.slice(7) : member);
  return ids.map((id) => all.find((item) => item.key === id)).filter(Boolean);
}

function businessEntries(person, all, fieldName) {
  const people = memberPeople(person, all);
  const entries = [];
  const seen = new Set();
  for (const member of people) {
    for (const value of Array.isArray(member[fieldName]) ? member[fieldName] : []) {
      const text = String(value ?? '').trim();
      if (!text || seen.has(text)) continue;
      seen.add(text);
      entries.push({ value: text, source: member.key });
    }
  }
  return entries;
}

function contactAnchor(person) {
  const telegram = (person.telegrams || []).map((value) => String(value || '').trim()).find((value) => value && !isTelegramUserId(value));
  if (telegram) return { value: person.key, label: telegram };
  const phone = (person.phones || []).map((value) => String(value || '').trim()).find(Boolean);
  if (phone) return { value: person.key, label: phone };
  const email = (person.emails || []).map((value) => String(value || '').trim()).find(Boolean);
  if (email) return { value: person.key, label: email };
  if ((person.telegrams || []).some((value) => isTelegramUserId(value))) return { value: person.key, label: 'Telegram' };
  return null;
}

function ueiData(person, all) {
  const current = person.uei || getUEI('person', person.key) || '';
  const existing = getOptions('person', person.key);
  const members = getMembers(current);
  const detachable = members.map((member) => {
    const id = member.startsWith('person:') ? member.slice(7) : member;
    const item = all.find((candidate) => candidate.key === id);
    if (item) return contactAnchor(item) || { value: id, label: [item.name, item.surname].filter(Boolean).join(' ') || 'Карточка без контактов' };
    const archived = historicalPersonLink(current, id);
    if (!archived) return null;
    const date = archived.date ? shortDate(archived.date) : '';
    return { value: id, label: date ? `История записи от ${date}` : 'Восстановленная история' };
  }).filter(Boolean);
  return {
    value: current,
    existing,
    detachable,
    memberCount: members.length,
    showApply: false,
  };
}

function telegramEntries(person, all) {
  return businessEntries(person, all, 'telegrams').map((entry) => isTelegramUserId(entry.value)
    ? { ...entry, display: telegramDisplay(entry.value) }
    : entry);
}

function personDataFields(person, all) {
  const discount = getPersonPriceCondition(person);
  const programDiscount = discount.sources.find((source) => source.type === 'program') || null;
  const manualPercent = discount.sources.find((source) => source.type === 'personal')?.percent || 0;
  return [
    `<section class="v2-section"><div class="form-grid people-uei-editor">${uei(ueiData(person, all))}${person.uei ? '<div data-person-archived-source hidden></div>' : ''}</div></section>`,
    v2Section('Персональные данные', `<div class="form-grid">
      ${field({ label: 'Имя', name: 'name', value: person.name, required: true })}
      ${field({ label: 'Фамилия', name: 'surname', value: person.surname })}
      ${field({ label: 'Примечание', name: 'note', value: person.note || '' })}
      ${select({ label: 'Пол', name: 'gender', value: person.gender || '', options: [
        { value: '', label: 'Не указан' },
        { value: 'female', label: 'Женский' },
        { value: 'male', label: 'Мужской' },
      ] })}
      ${monthDayPicker({ label: 'Дата рождения', name: 'birthDate', value: person.birthDate || '' })}
      ${field({ label: 'Скидка %', name: 'discountPercent', value: programDiscount?.percent ?? (manualPercent || ''), type: 'number', inputmode: 'decimal', disabled: Boolean(programDiscount) })}
    </div>`),
    v2Section('Контактные данные',
      repeatedField({ label: 'Телефон', name: 'phones', values: businessEntries(person, all, 'phones'), type: 'tel', addInHeader: true })
      + repeatedField({ label: 'Telegram', name: 'telegrams', values: telegramEntries(person, all), addInHeader: true })
      + repeatedField({ label: 'Email', name: 'emails', values: businessEntries(person, all, 'emails'), type: 'email', addInHeader: true })
      + (personEmailVerificationSource(person, all) ? `<div data-person-email-verification hidden><span data-person-email-verification-status role="status"></span>${button('Подтвердить', {variant:'secondary',className:'ui-button--content-width',aria:'Отправить подтверждение email',data:'data-person-email-verification-send'})}</div>` : '')
      + links({ links: person.links || [], name: 'person-links', label: 'Ссылки', compact: true, addInHeader: true })),
    v2Section('Ярлыки', tags({ tags: getTags(), selected: person.tags || [], name: 'person-tags', allowCreate: true })),
  ].join('');
}

function formSnapshot(form) {
  if (!form) return '';
  return JSON.stringify({
    fields: [...new FormData(form).entries()] .filter(([key]) => key !== 'discountPercent' && key !== 'ueiArchivedSource').map(([key, value]) => [key, typeof value === 'string' ? value : '']),
    tags: collectTags(form, 'person-tags'),
  });
}

function saveBusinessEntries(all, ownerKey, fieldName, entries, memberKeys) {
  const valuesBySource = new Map(memberKeys.map((key) => [key, []]));
  for (const entry of entries) {
    const source = memberKeys.includes(entry.source) ? entry.source : ownerKey;
    if (!valuesBySource.has(source)) valuesBySource.set(source, []);
    if (!valuesBySource.get(source).includes(entry.value)) valuesBySource.get(source).push(entry.value);
  }
  for (const key of memberKeys) {
    const person = all.find((item) => item.key === key);
    if (person) person[fieldName] = valuesBySource.get(key) || [];
  }
}

function savePersonUei(root, key) {
  const all = getAllPeople();
  const person = all.find((item) => item.key === key);
  if (!person) return key;
  const current = person.uei || getUEI('person', person.key) || '';
  const value = String(root.querySelector('[name="uei"]')?.value || '').trim();
  const linkValue = String(root.querySelector('[name="ueiLink"]')?.value || '').trim();
  const detachValue = String(root.querySelector('[name="ueiDetach"]')?.value || '').trim();
  const identifiers = [...(person.phones || []), ...(person.telegrams || []), ...(person.emails || [])];

  if (detachValue && current) {
    detachUEI({ entityType: 'person', entityId: detachValue, uei: current, explicit: true });
    savePeople(all);
    return key;
  }
  if (linkValue) {
    // Linking is not deletion. A name-only contact can be the owner of visits,
    // payments and audit history even if it has no phone, email or Telegram.
    const result = applyUEI({ entityType: 'person', entityId: key, currentUEI: current, value, linkValue, identifiers });
    const targetMember = getMembers(result.uei)[0];
    const targetOwner = targetMember?.startsWith('person:') ? targetMember.slice(7) : targetMember;
    return all.some(item => item.key === targetOwner) ? targetOwner : key;
  }
  if (value && value !== current) {
    applyUEI({ entityType: 'person', entityId: key, currentUEI: current, value, linkValue: '', identifiers });
    savePeople(all);
  }
  return key;
}

function savePersonData(root, key) {
  const all = getAllPeople();
  const person = all.find((item) => item.key === key);
  if (!person) throw new Error('Человек не найден');
  const memberKeys = getMembers(person.uei).map((member) => member.startsWith('person:') ? member.slice(7) : member);
  if (!memberKeys.length) memberKeys.push(key);
  person.name = root.querySelector('[name="name"]')?.value.trim() || person.name;
  person.surname = root.querySelector('[name="surname"]')?.value.trim() || '';
  person.note = root.querySelector('[name="note"]')?.value.trim() || '';
  person.gender = root.querySelector('[name="gender"]')?.value || '';
  const selectedBirthDay = root.querySelector('[name="birthDate"]')?.value || '';
  const originalBirthDate = String(person.birthDate || '');
  // The day/month editor must not erase a known birth year imported from Excel.
  person.birthDate = /^\d{4}-\d{2}-\d{2}$/.test(originalBirthDate)
    && /^\d{2}-\d{2}$/.test(selectedBirthDay)
    ? originalBirthDate.slice(0, 5) + selectedBirthDay
    : selectedBirthDay;
  const discountField = root.querySelector('[name="discountPercent"]');
  const programDiscount = getPersonPriceCondition(person).sources.some((source) => source.type === 'program');
  // The shown program percentage is derived only. Never write it to
  // person.discountPercent: that would create a second competing discount.
  if (programDiscount) {
    if (!discountField?.disabled) throw new Error('Условия скидки изменились. Откройте данные клиента повторно.');
  } else {
    if (discountField?.disabled) throw new Error('Условия скидки изменились. Откройте данные клиента повторно.');
    const rawDiscount = Number(String(discountField?.value || '0').replace(',', '.'));
    const nextDiscount = Number.isFinite(rawDiscount) ? Math.max(0, Math.min(100, rawDiscount)) : 0;
    const effectiveBefore = getPersonPriceCondition(person).sources
      .find((source) => source.type === 'personal')?.percent || 0;
    if(nextDiscount!==effectiveBefore){
      person.discountAssignedAt = nextDiscount>0 ? new Date().toISOString() : '';
    }
    person.discountPercent = nextDiscount;
  }
  saveBusinessEntries(all, key, 'phones', collectRepeatedEntries(root, 'phones'), memberKeys);
  saveBusinessEntries(all, key, 'telegrams', collectRepeatedEntries(root, 'telegrams'), memberKeys);
  saveBusinessEntries(all, key, 'emails', collectRepeatedEntries(root, 'emails'), memberKeys);
  person.links = collectLinks(root, 'person-links');
  person.tags = collectTags(root, 'person-tags');
  savePeople(all);
  return getAllPeople().find((item) => item.key === key) || person;
}

function confirmDelete(root, person, onDeleted) {
  const layer = mountModal(root, modal(`<div class="modal-title"><h2>Удалить?</h2><p>${escapeHtml(name(person))}: визиты, депозиты, платежи, долги и история будут удалены. Восстановить данные нельзя.</p></div>
    <p class="form-error" data-person-delete-error role="status" hidden></p>
    <div class="modal-actions">
      ${button('Удалить', { variant: 'critical', data: 'data-confirm-delete' })}
      ${button('Отмена', { variant: 'secondary', data: 'data-cancel-delete' })}
    </div>`, { title: 'Удалить', variant: 'x', surface: 'app' }));
  if (!layer) return;
  const cancel = layer.querySelector('[data-cancel-delete]');
  const confirm = layer.querySelector('[data-confirm-delete]');
  const status = layer.querySelector('[data-person-delete-error]');
  cancel?.addEventListener('click', () => layer.v2Close?.());
  confirm?.addEventListener('click', async () => {
    confirm.disabled = true;
    if (cancel) cancel.disabled = true;
    try {
      const refreshed = await commitPersonChainDeletion(person.key);
      layer.v2Close?.();
      onDeleted?.();
      if (!refreshed) openNotice({title:'Данные удалены',message:'Не удалось обновить экран. Откройте раздел заново.'});
    } catch (error) {
      if (!layer.isConnected) return;
      confirm.disabled = false;
      if (cancel) cancel.disabled = false;
      if (status) { status.hidden = false; status.textContent = error?.message || 'Не удалось удалить клиента.'; }
    }
  });
}

function openPersonEdit(baseRoot, key, callbacks = {}) {
  const person = getAllPeople().find((item) => item.key === key);
  if (!person) return null;
  const all = getAllPeople();
  const layer = mountModal(baseRoot, modal(`<form class="form-grid" data-person-edit-form>
    ${personDataFields(person, all)}
    <div class="form-error" data-person-edit-error></div>
    ${actionBlock(button('Сохранить', { type: 'button', data: 'data-person-q-save', aria: 'Сохранить изменения' }))}
  </form>`, {
    title: 'Данные клиента',
    variant: 'q',
    surface: 'app',
    className: 'people-edit-q',
  }));
  if (!layer) return null;

  initMonthDayPickers(layer);
  initLinks(layer);
  initTags(layer, { onCreate: (host) => {
    openTagEditor({ onSaved: (tag) => {
      if (layer.isConnected === false) return;
      addTagToSelection(host, tag);
    } });
  } });
  initRepeatedFields(layer);
  initUEI(layer);
  // Resolve the visible alias asynchronously, without replacing the stable ID
  // submitted by the Q form or treating the lookup as a user edit.
  const telegramIds = telegramEntries(person, all).map((entry) => entry.value).filter(isTelegramUserId);
  if (telegramIds.length) {
    void loadTelegramUsernames(telegramIds).then(() => {
      if (layer.isConnected === false) return;
      layer.querySelectorAll('[data-repeated-identity-alias]').forEach((input) => {
        input.value = telegramDisplay(input.dataset.repeatedIdentityAlias);
      });
    }).catch(() => {});
  }

  const form = layer.querySelector('[data-person-edit-form]');
  void bindPersonEmailVerification(layer.querySelector('[data-person-email-verification]'),personEmailVerificationSource(person,all),form);
  const action = layer.querySelector('[data-person-q-save]');
  const actions = action?.closest('.modal-actions');
  moveDesktopQTool(action, { actionBelowTitle: true });
  const initialState = formSnapshot(form);
  const archivedSlot = layer.querySelector('[data-person-archived-source]');
  let archivedOptions = new Map();
  const archivedKey = () => String(layer.querySelector('[name="ueiArchivedSource"]')?.value || '');
  const discountField = layer.querySelector('[name="discountPercent"]');
  let initialManualDiscount = String(getPersonPriceCondition(person).sources
    .find((source) => source.type === 'personal')?.percent || '');
  let discountVerified = false;
  let saving = false;
  // A locked program discount is a view of the program, NOT a personal
  // discount edit. Ignore that derived value in dirty-state detection.
  const personDataDirty = () => formSnapshot(form) !== initialState
    || Boolean(discountField && !discountField.disabled
      && String(discountField.value || '') !== initialManualDiscount);
  const isDirty = () => personDataDirty() || !!archivedKey();
  const syncAction = () => {
    if (!action) return;
    const visible = isDirty();
    action.hidden = !visible;
    action.disabled = saving || !discountVerified;
    if (actions) actions.hidden = !visible;
    notifyContext();
  };

  // The Q renders immediately, but the discount input stays locked until its
  // active program is confirmed by the server. This prevents stale local
  // caches from allowing a conflicting manual discount after reloading.
  if (discountField) discountField.disabled = true;
  void listPersonDeposits(key).then(() => {
    if (layer.isConnected === false) return;
    const condition = getPersonPriceCondition(person);
    const programDiscount = condition.sources.find((source) => source.type === 'program') || null;
    if (discountField) {
      const manual = condition.sources.find((source) => source.type === 'personal')?.percent || 0;
      discountField.value = String(programDiscount?.percent ?? (manual || ''));
      discountField.disabled = Boolean(programDiscount);
      initialManualDiscount = String(manual || '');
    }
    discountVerified = true;
    syncAction();
  }).catch((error) => {
    if (layer.isConnected === false) return;
    const node = layer.querySelector('[data-person-edit-error]');
    if (node) node.textContent = `Не удалось проверить условия скидки: ${error instanceof Error ? error.message : 'Нет ответа сервера'}`;
    syncAction();
  });

  if (archivedSlot) {
    void listHistoricalLinkOptions(person).then(options => {
      if (!layer.isConnected || !options.length) return;
      archivedOptions = new Map(options.map(item => [item.sourceKey,item]));
      const spaces = new Map(getWorkplaces().map(item => [String(item.key), item.name]));
      const visitLabel = visit => {
        const moment = [visit.date ? shortDate(visit.date) : '', visit.from].filter(Boolean).join(' ');
        const workplace = spaces.get(String(visit.workplaceId || ''));
        const service = (Array.isArray(visit.procedures) ? visit.procedures : []).find(row => row?.name)?.name;
        return [moment,workplace,service].filter(Boolean).join(' · ');
      };
      archivedSlot.innerHTML = select({
        label: 'Связать', name: 'ueiArchivedSource', searchable: true, placeholder: 'Выбрать старую карточку',
        data: 'data-ui-select-explicit-choice',
        options: [{value:'',label:'Выбрать старую карточку'},...options.map(item => {
          const details = [...new Set(item.recent.map(visitLabel).filter(Boolean))].slice(0,2);
          const phone = item.phoneTail ? `тел. •${item.phoneTail}` : '';
          const fromCode = item.origin ? `Сейчас код ${item.origin}` : '';
          return {value:item.sourceKey,label:[item.code,item.name].filter(Boolean).join(' '),meta:[fromCode,phone,details.join(' / ')].filter(Boolean).join(' · ')};
        })],
      });
      archivedSlot.hidden = false;
      archivedSlot.querySelector('[name="ueiArchivedSource"]')?.addEventListener('change', syncAction);
    }).catch(() => {
      // Ordinary contact edits remain available when the archive cannot be read.
    });
  }

  let identityStale=false;
  const save = async () => {
    const selectedArchiveKey = archivedKey();
    if (saving || !discountVerified || !isDirty()) return;
    saving = true;
    syncAction();
    const errorNode = layer.querySelector('[data-person-edit-error]');
    if (errorNode) errorNode.textContent = '';
    try {
      if(identityStale)throw Object.assign(Error('Связи клиентов изменились. Откройте редактор заново.'),{status:409});
      if (!isBusinessServerReady()) throw new Error('Нет соединения с сервером. Изменения не сохранены.');
      let nextKey = key,refreshPending=false;
      if (selectedArchiveKey) {
        const archived = archivedOptions.get(selectedArchiveKey);
        if (!archived) throw new Error('Старая карточка больше не доступна. Откройте данные клиента заново.');
        if (personDataDirty()) throw new Error('Сначала сохраните изменения карточки отдельно от связки.');
        const result=await saveHistoricalLink(archived.visit, person);
        refreshPending=result?.refreshPending===true;
      } else {
        savePersonData(layer, key);
        nextKey = savePersonUei(layer, key);
      }
      // The Q must not close on a successful local write while the real
      // server mutation is still queued, retrying or rejected.
      await flushBusinessPersistence();
      layer.v2Close?.();
      callbacks.onSaved?.(nextKey || key);
      if(refreshPending)openNotice({title:'Данные сохранены',message:'Связь сохранена. Откройте журнал заново, чтобы обновить данные.'});
    } catch (error) {
      if(error?.status===409)identityStale=true;
      if (errorNode) errorNode.textContent = error instanceof Error ? error.message : 'Не удалось сохранить на сервере';
    } finally {
      saving = false;
      if (layer.isConnected) syncAction();
    }
  };

  action?.addEventListener('click', () => { void save(); });
  form?.addEventListener('input', syncAction);
  form?.addEventListener('change', syncAction);
  form?.addEventListener('submit', (event) => { event.preventDefault(); void save(); });
  syncAction();
  return layer;
}
