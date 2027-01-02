import { CALENDAR_ICON, DATA_EXCHANGE_ICON, WORKPLACES_ICON, WORKING_TIME_ICON, Z_REPORT_ICON, OPERATIONS_MENU_ICON } from '../ui/buttons/index.js';
import { formatReportRubles as formatRubles, formatReportNumber as formatNumber } from '../ui/utils/values.js';
import { recordDurationHours } from '../core/time/index.js';
import { viewNavigation, initViewNavigation, ALL_WORKPLACES_ID, modal, mountModal, workspaceHeaderContext, button } from '../ui/ui.js';
import { setV2ZHeaderRows, clearV2ZHeaderRows } from '../ui/v2/z-layout.js';
import { isV2DesktopWorkspace, V2_DESKTOP_MEDIA } from '../ui/v2/geometry.js';
import { getWorkplaceContext, setWorkplaceContext } from '../core/workplace-context.js';
import { readOnlyReceipt } from '../ui/receipt/index.js';
import { canUseCapability } from '../core/access.js';
import { getAllWorkplacesMonthStats, getWorkingDayTotalMinutes, getWorkingDays, getWorkplaces, resolveWorkingDayTime } from '../core/workplace-time.js';
import { getActiveDayWorkplaces } from '../core/day/index.js';
import { getRecordPaymentState } from '../core/finance/index.js';
import { readFinanceState } from '../core/finance/data.js';
import { recordPaymentReport, recordPaymentPresentation } from '../core/finance/prepayment-model.js';
import { zonedDateTimeParts } from '../core/time/index.js';
import { openTimetableDayColumnTime, openTimetableDayTimeEditor } from '../timetable/day-editor.js';
import { getRecordsInRange, getRecordsForDay } from '../core/record/index.js';
import { openJournalWorkplaceDropdown } from './workplace-control.js';
import { renderJournalDay } from './день.js';
import { openJournalActionMenu, openJournalAuxiliary, openJournalRecordAction } from './creation-flow.js';
import { openNotice } from '../ui/modals/index.js';
import { renderJournalMonth } from './месяц.js';
import { openDesktopJournalSchedule } from './desktop-schedule.js';
import { renderJournalList } from './список.js';
import { bindJournalListQuery, journalListQuery, newJournalListView } from './list-controls.js';
import { openJournalExcel } from './excel.js';
import { openStandaloneSale } from '../core/sale/sale.js';
import { bindWorkplacePager, mobileDayPager, mobileDayWorkplacePages, renderCalendarWorkplacePager } from './mobile-day-pager.js';

const JOURNAL_CONTEXT_SCOPE = 'journal';
const DESKTOP_DAY_CONTEXT_SCOPE = 'journal:desktop';

function standaloneSalesInPeriod(operations, catalog, period, isMonth) {
  const zones = new Map(catalog.map(item => [String(item?.key || ''), item?.timeZone]));
  return operations.filter(operation => {
    if (operation.source?.type !== 'standalone-sale' || operation.status !== 'completed'
      || !['payment', 'refund'].includes(operation.kind) || !(Number(operation.data?.serviceAmount) > 0)) return false;
    const occurred = new Date(operation.occurredAt);
    if (!Number.isFinite(occurred.getTime())) return false;
    const key = zonedDateTimeParts(occurred, zones.get(String(operation.data?.workplace || ''))).date;
    return isMonth ? key.startsWith(period) : key === period;
  });
}

function standaloneSaleReport(operations, ledger) {
  const ids = new Set(operations.map(operation => operation.operationId));
  const gross = operations.reduce((sum, operation) => sum + (operation.kind === 'payment' ? Number(operation.data.serviceAmount) : 0), 0);
  const refunds = operations.reduce((sum, operation) => sum + (operation.kind === 'refund' ? Number(operation.data.serviceAmount) : 0), 0);
  const wallets = new Map();
  for (const entry of ledger) {
    if (!ids.has(entry.operationId) || entry.component !== 'service' || !entry.walletId
      || !['IN', 'OUT'].includes(entry.direction)) continue;
    const wallet = wallets.get(entry.walletId) || { label: entry.walletName || 'Кошелёк', amount: 0 };
    wallet.amount += (entry.direction === 'OUT' ? -1 : 1) * Number(entry.amount || 0);
    wallets.set(entry.walletId, wallet);
  }
  return { gross, refunds, net: gross - refunds, wallets: [...wallets.values()] };
}

const views = [
  { id: 'day', label: 'День', render: renderJournalDay, capability: 'journal.day.access' },
  { id: 'month', label: 'Месяц', render: renderJournalMonth, capability: 'journal.month.access' },
  { id: 'list', label: 'Список', render: renderJournalList, capability: 'journal.list.access' },
];


function dateKey(date) {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) return '';
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function monthPrefix(date) {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) return '';
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-`;
}





export function renderJournal(root, options = {}) {
  const availableViews = views.filter((view) => canUseCapability(view.capability));
  const desktop = () => isV2DesktopWorkspace(root.closest('[data-v2-app]'));
  const visibleViews = () => desktop() ? availableViews.filter(view => view.id !== 'month') : availableViews;
  let activeView = visibleViews().some((view) => view.id === options.initialView)
    ? options.initialView
    : (visibleViews()[0]?.id || (desktop() ? 'calendar-only' : 'day'));
  const listView = newJournalListView();
  const desktopListSelectedIds=new Set();
  let desktopListVisibleRecords=[];
  let monthMode = 'view';
  let graphControls = null;
  let refreshMobileGraphScope = null;
  const workplaces = getWorkplaces();
  // The aggregate choice is valid even though it is not a catalog workplace.
  const contextWorkplaces = [...workplaces, { key: ALL_WORKPLACES_ID }];
  const professionalContext = getWorkplaceContext(contextWorkplaces, { scope: JOURNAL_CONTEXT_SCOPE });
  // Only Mobile selects a single workplace. Desktop Day always renders the visible date's work plans.
  let selectedWorkplaceId = professionalContext.workplaceId;
  let selectedDate = professionalContext.date;
  let todayFlash = false;
  const desktopContext = getWorkplaceContext(workplaces,{scope:DESKTOP_DAY_CONTEXT_SCOPE});
  let desktopListWorkplaceId=desktopContext.workplaceId;
  let desktopDaySelection = Array.isArray(desktopContext.visibleWorkplaceIds)
    ? new Set(desktopContext.visibleWorkplaceIds) : null;
  let mobileDaySelection = Array.isArray(professionalContext.visibleWorkplaceIds)
    ? new Set(professionalContext.visibleWorkplaceIds) : null;
  const calendarContext = () => ({ date: selectedDate, workplaceId: desktop() ? ALL_WORKPLACES_ID : selectedWorkplaceId });
  let disposeActiveView = () => {};
  let noteFocusTarget = null;
  let graphLayer = null;


  root.dataset.journalContext = 'professional';

  const persistProfessionalContext = () => {
    const wide = desktop();
    setWorkplaceContext({
      workplaceId: wide ? undefined : selectedWorkplaceId, date: selectedDate, scope: JOURNAL_CONTEXT_SCOPE,
      visibleWorkplaceIds: !wide && mobileDaySelection ? [...mobileDaySelection] : undefined,
    });
    if (!desktop()) options.onCalendarContextChange?.(calendarContext());
  };

  // A mobile Journal always shows a real workplace, never the aggregate
  // Day overlay. The desktop multi-column projection remains available.
  const resolveWorkplaceChoice = candidate => {
    const catalog = getWorkplaces();
    const id = String(candidate || '');
    if (catalog.some(workplace => String(workplace?.key || '') === id && id)) return id;
    if (desktop()) return ALL_WORKPLACES_ID;
    const active = activeView === 'day' ? getActiveDayWorkplaces(selectedDate, catalog) : [];
    return String(active[0]?.workplaceId || catalog[0]?.key || '');
  };

  const activeDayWorkplaces = () => getActiveDayWorkplaces(selectedDate, getWorkplaces());
  const openDayTime = (workplaceId = '', anchor = null) => {
    const id = String(workplaceId || selectedWorkplaceId || '');
    if (!id || id === ALL_WORKPLACES_ID) return;
    openTimetableDayTimeEditor({
      anchor,
      date: selectedDate,
      workplaceId: id,
      personalClock: !desktop(),
      onSave: () => {
        if (!desktop()) selectedWorkplaceId = id;
        persistProfessionalContext();
        renderView();
      },
    });
  };

  const selectWorkplace = (nextId) => {
    selectedWorkplaceId = resolveWorkplaceChoice(nextId || selectedWorkplaceId);
    persistProfessionalContext();
    renderView();
  };

  const dayWorkplaceChoices = () => {
    const rawActive = activeDayWorkplaces();
    const catalog = getWorkplaces();
    const byId = new Map(catalog.map((item) => [String(item?.key || ''), item]));
    const active = rawActive.map((day) => {
      const workplace = byId.get(String(day.workplaceId || '')) || null;
      return {
        ...(workplace || {}),
        key: day.workplaceId,
        workplaceId: day.workplaceId,
        name: day.name,
        indicatorColor: day.indicatorColor,
        from: day.from,
        to: day.to,
      };
    });
    const ids = new Set(rawActive.map((day) => String(day.workplaceId || '')));
    return {
      active,
      available: catalog.filter((item) => item?.key && !ids.has(String(item.key))),
    };
  };

  const journalTitle = () => {
    if (selectedWorkplaceId === ALL_WORKPLACES_ID) return 'Журнал';
    return getWorkplaces().find((item) => String(item?.key || '') === String(selectedWorkplaceId || ''))?.name || 'Журнал';
  };

  const journalHeader = ({daySubtitle = ''} = {}) => {
    if (desktop()) return {title:'Журнал',subtitle:''};
    const aggregate = selectedWorkplaceId === ALL_WORKPLACES_ID || !selectedWorkplaceId;
    if (activeView === 'month' && monthMode === 'graph') return {title:'График',subtitle:''};
    return {
      title: aggregate ? 'Журнал' : journalTitle(),
      subtitle: activeView === 'day' ? daySubtitle : aggregate ? '' : 'Журнал',
    };
  };

  const syncJournalHeader = (options = {}) => {
    const context = root.querySelector('[data-workspace-header-context]');
    if (!context) return;
    const { title, subtitle } = journalHeader(options);
    const keepLines = !desktop() && activeView === 'day' && Boolean(subtitle);
    if (context.dataset.workspaceTitle === title && context.dataset.workspaceSubtitle === subtitle
        && context.hasAttribute('data-workspace-subtitle-lines') === keepLines) return;
    context.dataset.workspaceTitle = title;
    context.dataset.workspaceSubtitle = subtitle;
    context.toggleAttribute('data-workspace-subtitle-lines',keepLines);
    window.dispatchEvent(new CustomEvent('va-tools:v2-context-changed'));
  };

  const openJournalZReport = () => {
    const isMonth = activeView === 'month';
    const day = dateKey(selectedDate);
    const allRecords = (isMonth
      ? getRecordsInRange({
        from: `${monthPrefix(selectedDate)}01`,
        to: `${monthPrefix(selectedDate)}${String(new Date(selectedDate.getFullYear(), selectedDate.getMonth() + 1, 0).getDate()).padStart(2, '0')}`,
        workplaceId: '',
      })
      : getRecordsForDay(day))
      .filter(record => record?.status !== 'cancelled');
    // The report is independent of the visible workplace. Resolve Settlement
    // once per Record and use the exact same facts for sections and grand total.
    const allPaymentStates = allRecords.map(record => ({ record, state: getRecordPaymentState(record) }));
    const catalog = getWorkplaces();
    const workingDays = getWorkingDays();
    const finance = readFinanceState();
    const sales = standaloneSalesInPeriod(finance.operations, catalog, isMonth ? monthPrefix(selectedDate) : day, isMonth);
    const periodLabel = isMonth
      ? selectedDate.toLocaleDateString('ru-RU', { month: 'long', year: 'numeric' })
      : selectedDate.toLocaleDateString('ru-RU');
    const relevantDays = workingDays.filter(item =>
      (isMonth ? String(item?.date || '').startsWith(monthPrefix(selectedDate)) : String(item?.date || '') === day)
      && resolveWorkingDayTime(catalog, item));
    // Keep scheduled shifts even with no records, and retain records from
    // archived or unscheduled workplaces. Catalog membership alone is not work.
    const activeIds = new Set([
      ...[...allRecords, ...relevantDays].map(item => String(item?.workplaceId || '')),
      ...sales.map(operation => String(operation.data?.workplace || '')),
    ]);
    const spaces = new Map(catalog.filter(item => item?.key && activeIds.has(String(item.key)))
      .map(item => [String(item.key), item.name || 'Рабочее пространство']));
    for (const id of activeIds) {
      if (!spaces.has(id)) spaces.set(id, id ? 'Рабочее пространство (архив)' : 'Без рабочего пространства');
    }
    if (!spaces.size) return openNotice({ title: 'Z-отчёт', message: isMonth
      ? 'В этом месяце нет рабочих смен, записей и продаж.'
      : 'В этот день нет рабочих смен, записей и продаж.' });
    const reportGroup = (workplaceId, workplaceLabel, allMode = false) => {
      const paymentStates = allMode ? allPaymentStates : allPaymentStates.filter(({record}) => String(record?.workplaceId || '') === workplaceId);
      const records = paymentStates.map(({record}) => record);
      const reportDays = allMode ? relevantDays : relevantDays.filter(item => String(item?.workplaceId || '') === workplaceId);
      const procedureCount = records.reduce((sum, record) => sum + (Array.isArray(record?.procedures) ? record.procedures.length : 0), 0);
      const hours = records.reduce((sum, record) => sum + recordDurationHours(record), 0);
      const totalForVisits = paymentStates.reduce((sum, { state }) => sum + Math.max(0, Number(state?.planTotal) || 0), 0);
      const averageRecord = records.length ? totalForVisits / records.length : 0;
      const averageProcedure = procedureCount ? totalForVisits / procedureCount : 0;
      const averageHour = hours ? totalForVisits / hours : 0;
      const workingDayStats = isMonth ? getAllWorkplacesMonthStats(reportDays, catalog, selectedDate) : null;
      const scheduledHours = (isMonth ? workingDayStats.totalMinutes : getWorkingDayTotalMinutes(reportDays, catalog, day)) / 60;
      const workingDayCount = Math.max(0, Number(workingDayStats?.days || 0));
      const averageWorkingDay = workingDayCount ? totalForVisits / workingDayCount : 0;
      const paidTotal = paymentStates.reduce((sum, item) => sum + Math.max(0, Number(item.state?.paidTotal) || 0), 0);
      const tipsTotal = paymentStates.reduce((sum, item) => sum + Math.max(0, Number(item.state?.tipsTotal) || 0), 0);
      const outstanding = paymentStates.filter((item) => Math.max(0, Number(item.state?.remaining) || 0) > 0.009);
      const dueTotal = outstanding
        .filter((item) => recordPaymentPresentation(item.record,item.state,catalog.find(w=>String(w?.key||'')===String(item.record?.workplaceId||''))?.timeZone).phase!=='after')
        .reduce((sum, item) => sum + Math.max(0, Number(item.state?.remaining) || 0), 0);
      const debtTotal = outstanding
        .filter((item) => recordPaymentPresentation(item.record,item.state,catalog.find(w=>String(w?.key||'')===String(item.record?.workplaceId||''))?.timeZone).phase==='after')
        .reduce((sum, item) => sum + Math.max(0, Number(item.state?.remaining) || 0), 0);
      const statusRows = records.length
        ? (outstanding.length === 0
          ? [{ label: 'Статус', value: paymentStates.every(({ state }) => state?.fullyPaid) ? 'Оплачено' : 'К оплате' }]
          : [
            { label: 'Оплачено', value: formatRubles(paidTotal) },
            dueTotal > 0.009 ? { label: 'К оплате', value: formatRubles(dueTotal) } : null,
            debtTotal > 0.009 ? { label: 'Задолженность', value: formatRubles(debtTotal) } : null,
          ].filter(Boolean))
        : [];
      const summaryRows = [
        { label: workplaceLabel, value: periodLabel, strong: true },
        { label: 'Кол-во записей', value: String(records.length) },
        { label: 'Кол-во услуг', value: String(procedureCount) },
        { label: 'Кол-во часов', value: formatNumber(hours) },
        { label: 'Рабочие часы по графику', value: formatNumber(scheduledHours) },
        isMonth ? { label: 'Кол-во рабочих дней', value: String(workingDayCount) } : null,
        { label: 'Средний чек записи', value: formatRubles(averageRecord) },
        { label: 'Средний чек услуги', value: formatRubles(averageProcedure) },
        { label: 'Средний чек часа', value: formatRubles(averageHour) },
        isMonth ? { label: 'Средний чек за рабочий день', value: formatRubles(averageWorkingDay) } : null,
      ].filter(Boolean);
      const paymentReport=recordPaymentReport(finance.operations,finance.ledger,records.map(r=>String(r.id)));
      const paymentRows=paymentReport.prepayment>0?[{label:'Предоплата',value:formatRubles(paymentReport.prepayment)},...paymentReport.wallets.map(w=>({label:w.label,value:formatRubles(w.amount)}))]:[];
      const saleOperations = allMode ? sales : sales.filter(operation => String(operation.data?.workplace || '') === workplaceId);
      const saleReport = standaloneSaleReport(saleOperations, finance.ledger);
      const salesRows = [
        saleReport.gross > 0 ? { label: 'Продажи без записи', value: formatRubles(saleReport.gross) } : null,
        saleReport.refunds > 0 ? { label: 'Возвраты продаж', value: formatRubles(saleReport.refunds) } : null,
        ...saleReport.wallets.map(wallet => ({ label: `Продажи · ${wallet.label}`, value: formatRubles(wallet.amount) })),
      ].filter(Boolean);
      const total = totalForVisits + saleReport.net;
      return [
        summaryRows,
        [...statusRows,...paymentRows,...salesRows],
        [{ label: 'Tips', value: formatRubles(tipsTotal) }],
        [{ label: 'Сумма', value: formatRubles(total), strong: true }],
      ].flat();
    };
    const groups = [...spaces].map(([id, name]) => reportGroup(id, name));
    if (groups.length > 1) groups.push(reportGroup('', 'Итого', true));
    mountModal(document.body, modal(readOnlyReceipt({ groups }), {
      variant: 's', surface: 'app', title: 'Z-отчёт', className: 'modal--wide',
    }));
  };

  const toggleMonthGraph = () => {
    if (activeView !== 'month' || !canUseCapability('timetable.access')) return;
    monthMode = monthMode === 'graph' ? 'view' : 'graph';
    renderView();
  };

  const dayWorkplaceScope = wide => {
    const {active,available}=dayWorkplaceChoices();
    const activeIds=new Set(active.map(item=>String(item.key)));
    const recordCounts={};
    for(const record of getRecordsForDay(dateKey(selectedDate))){
      if(record?.status==='cancelled') continue;
      const id=String(record?.workplaceId||'');
      if(id)recordCounts[id]=(recordCounts[id]||0)+1;
    }
    const selectedIds=wide
      ? desktopDaySelection || new Set([...activeIds,...Object.keys(recordCounts)])
      : mobileDaySelection || new Set([...activeIds,resolveWorkplaceChoice(selectedWorkplaceId)]);
    return {
      workplaces:[...active,...available], activeIds, selectedIds, recordCounts,
      pages:mobileDayWorkplacePages(getWorkplaces(),activeIds,selectedIds),
    };
  };

  const setDayWorkplaceVisibility = (wide,id,visible) => {
    const next=new Set(dayWorkplaceScope(wide).selectedIds);
    if(visible)next.add(id);
    else next.delete(id);
    if(wide){
      desktopDaySelection=next;
      setWorkplaceContext({scope:DESKTOP_DAY_CONTEXT_SCOPE,visibleWorkplaceIds:[...next]});
    }else{
      mobileDaySelection=next;
      persistProfessionalContext();
    }
  };

  const openMobileWorkplaces = anchor => {
    const graph=activeView==='month'&&monthMode==='graph';
    return openJournalWorkplaceDropdown(anchor,{
      ...dayWorkplaceScope(false),mode:'columns',includeAggregate:false,
      onVisibility:(id,visible)=>{
        setDayWorkplaceVisibility(false,id,visible);
        if(graph) refreshMobileGraphScope?.();
        else renderView();
      },
    });
  };

  const openDesktopDayWorkplaces = anchor => openJournalWorkplaceDropdown(anchor,{
    ...dayWorkplaceScope(true),mode:'columns',includeAggregate:false,
    onVisibility:(id,visible)=>{setDayWorkplaceVisibility(true,id,visible);renderView();},
  });
  const openCreationMenu = anchor => {
    const date=dateKey(selectedDate);
    const id=desktop()||selectedWorkplaceId===ALL_WORKPLACES_ID?'':String(selectedWorkplaceId||'');
    const active=getActiveDayWorkplaces(selectedDate,getWorkplaces());
    const onCreated=()=>renderView();
    const createEventAt=workplace=>openJournalAuxiliary({mode:'event',date,workplaceId:workplace.workplaceId,timeHint:workplace.from,onCreated,onCancel:onCreated});
    const openEvent=()=>{
      const selected=active.find(item=>item.workplaceId===id);
      if(selected)return createEventAt(selected);
      if(active.length===1)return createEventAt(active[0]);
      if(!active.length)return openNotice({title:'Событие',message:'На выбранную дату нет рабочего времени.'});
      return openJournalActionMenu(anchor,{title:'Рабочее пространство',items:active.map(item=>({id:item.workplaceId,label:item.name,onSelect:()=>createEventAt(item)}))});
    };
    const openSaleHere = () => {
      const start = workplaceId => openStandaloneSale({workplaceId,onSaved:onCreated});
      if (desktop()) {
        const startDesktop = workplaceId => openStandaloneSale({workplaceId,presentation:'desktop-x',onSaved:onCreated});
        const earliest = [...active].sort((left,right)=>left.from.localeCompare(right.from)
          || String(left.workplaceId).localeCompare(String(right.workplaceId)))[0];
        if (earliest) return startDesktop(String(earliest.workplaceId));
        const choices = getWorkplaces().filter(item=>item?.key);
        if (choices.length === 1) return startDesktop(String(choices[0].key));
        if (!choices.length) return openNotice({title:'Продажа',message:'Сначала добавьте рабочее пространство.'});
        return openJournalActionMenu(anchor,{title:'Куда отнести продажу?',items:choices.map(item=>({
          id:item.key,label:item.name,onSelect:()=>startDesktop(String(item.key)),
        }))});
      }
      if (id) return start(id);
      const choices = getWorkplaces().filter(item=>item?.key);
      if (choices.length === 1) return start(String(choices[0].key));
      if (!choices.length) return openNotice({title:'Продажа',message:'Сначала добавьте рабочее пространство.'});
      return openJournalActionMenu(anchor,{title:'Рабочее пространство',items:choices.map(item=>({
        id:item.key,label:item.name,onSelect:()=>start(String(item.key)),
      }))});
    };
    return openJournalActionMenu(anchor,{items:[
      {id:'sale',label:'Продажа',onSelect:openSaleHere},
      {id:'record',label:'Запись',onSelect:()=>openJournalRecordAction({onCreated,onCancel:onCreated})},
      {id:'note',label:'Заметки',onSelect:()=>openJournalAuxiliary({mode:'note',date,onCreated,onCancel:onCreated})},
      {id:'event',label:'События',onSelect:openEvent},
    ]});
  };

  const renderView = ({keepGraph=false} = {}) => {
    // An inline Record/Event/Note editor owns the visible Z body until commit/cancel.
    if (!root.isConnected || root.querySelector('[data-record-creation-flow]')) return;
    const displayedViews = visibleViews();
    if (!displayedViews.some(view => view.id === activeView)) {
      activeView = displayedViews[0]?.id || (desktop() ? 'calendar-only' : 'day');
      monthMode = 'view';
      options.onViewChange?.(activeView);
    }
    if(!keepGraph)graphLayer?.v2Close?.();
    disposeActiveView();
    disposeActiveView = () => {};
    graphControls = null;
    refreshMobileGraphScope = null;
    const wide = desktop();
    const mobileDay = !wide && activeView === 'day';
    const mobileCalendar = !wide && activeView === 'month';
    const mobileList = !wide && activeView === 'list';
    const mobileWorkplaceView = mobileDay || mobileCalendar || mobileList;
    const activeIds = mobileWorkplaceView ? new Set(activeDayWorkplaces().map(item=>String(item.workplaceId))) : new Set();
    const pages = mobileWorkplaceView ? mobileDayWorkplacePages(
      getWorkplaces(), activeIds, mobileDaySelection || new Set([...activeIds,resolveWorkplaceChoice(selectedWorkplaceId)]),
    ) : [];
    const resolved = mobileWorkplaceView && pages.length
      ? String(pages.find(item=>String(item.key)===selectedWorkplaceId)?.key || pages[0].key)
      : resolveWorkplaceChoice(selectedWorkplaceId);
    if (resolved !== selectedWorkplaceId) {
      selectedWorkplaceId = resolved;
      persistProfessionalContext();
    }

    const pageIndex = pages.findIndex(item=>String(item.key)===selectedWorkplaceId);
    const stepMobileDay = delta => {
      const target = pages[pageIndex + delta];
      if (!target || root.querySelector('[data-record-creation-flow]')) return;
      selectWorkplace(String(target.key));
      root.querySelector('[data-journal-mobile-day-current]')?.focus({preventScroll:true});
    };
    const shortcut = wide && availableViews.some(view => view.id === 'day') ? { label: 'Сегодня', title: 'Перейти на сегодня' } : null;
    const primaryNavigation = wide && displayedViews.length < 2 && !shortcut ? '' : viewNavigation({ views: displayedViews, activeView, shortcut });
    const secondaryNavigation = activeView === 'list'
      ? journalListQuery(listView, { desktop: wide })
      : '<div data-journal-period-navigation></div>';
    const creationButton = button(OPERATIONS_MENU_ICON, {
      variant: wide ? 'pearl' : 'primary',
      data: 'data-journal-create-menu aria-haspopup="dialog"',
      aria: 'Действия',
      className: wide ? 'v2-desktop-tool-icon v2-desktop-tool-accent' : 'journal-create-menu-button',
    });
    const desktopIcon = (icon, label, data, disabled = false) => button(icon, {
      variant: 'secondary', className: 'v2-desktop-tool-icon',
      data: `${data} title="${label}"`, aria: label, disabled,
    });
    const desktopWorkplace = ['day','list'].includes(activeView) ? desktopIcon(WORKPLACES_ICON, 'Рабочее пространство', 'data-journal-desktop-workplaces data-v2-anchor-width="280" aria-haspopup="dialog"') : '';
    const desktopGraph = canUseCapability('timetable.access')
      ? desktopIcon(CALENDAR_ICON,'График','data-journal-desktop-graph aria-haspopup="dialog"') : '';
    const desktopExtra = activeView === 'list'
      ? desktopIcon(DATA_EXCHANGE_ICON, 'Обмен данными', 'data-journal-direct-excel aria-haspopup="dialog"')
      : desktopIcon(Z_REPORT_ICON, 'Z-отчёт', 'data-journal-day-report');
    const toolbar = wide ? `<div class="v2-journal-desktop-toolbar v2-desktop-tool-row">
      <div class="v2-desktop-tool-context" data-journal-primary-navigation>${primaryNavigation}</div>
      <div data-journal-secondary-navigation>${secondaryNavigation}</div>
      <div class="v2-journal-desktop-actions v2-desktop-tool-actions">${desktopWorkplace}${desktopGraph}${desktopExtra}${creationButton}</div>
    </div>` : '';
    const graphActive = activeView === 'month' && monthMode === 'graph';
    const graphLabel = graphActive ? 'Вернуться к месяцу' : 'График';
    const mobileGraph = activeView === 'month' && canUseCapability('timetable.access')
      ? button(CALENDAR_ICON, { variant: graphActive ? 'pearl' : 'secondary', data: 'data-journal-mobile-graph aria-pressed="'+graphActive+'" title="'+graphLabel+'"', aria: graphLabel })
      : '';
    const graphActionHost = '<div data-journal-graph-header-action hidden></div>';
    const mobileActions=wide?'':'<div class="ui-header-actions" data-journal-mobile-actions>'+
      button(WORKPLACES_ICON,{variant:'secondary',data:'data-journal-mobile-workplaces data-v2-anchor-width="280" aria-haspopup="dialog"',aria:'Рабочее пространство'})+
      mobileGraph+
      (activeView==='day'||(activeView==='month'&&monthMode==='graph')?button(WORKING_TIME_ICON,{variant:'secondary',data:'data-journal-mobile-time data-ui-toolbar-picker data-v2-anchor-width="240"',aria:'Рабочее время',disabled:activeView==='day'&&pageIndex<0}):'')+
      (activeView==='day'||(activeView==='month'&&monthMode!=='graph')?button(Z_REPORT_ICON,{variant:'secondary',data:'data-journal-mobile-report',aria:'Z-отчёт',disabled:activeView==='day'}):'')+
      (activeView==='list'?button(DATA_EXCHANGE_ICON,{variant:'secondary',data:'data-journal-mobile-excel',aria:'Обмен данными'}):'')+(graphActive?graphActionHost:creationButton)+'</div>';
    const pager = mobileDay ? mobileDayPager(pages,pageIndex) : '';
    const headerRows = setV2ZHeaderRows(root, wide ? [toolbar] : [mobileActions,primaryNavigation,secondaryNavigation]);
    const mobileTools=wide?null:headerRows[0];
    const creationControl=headerRows[0]?.querySelector('[data-journal-create-menu]');
    creationControl?.addEventListener('click',()=>openCreationMenu(creationControl));
    const workplaceButton=mobileTools?.querySelector('[data-journal-mobile-workplaces]');
    workplaceButton?.addEventListener('click',()=>openMobileWorkplaces(workplaceButton));
    mobileTools?.querySelector('[data-journal-mobile-time]')?.addEventListener('click',event=>{
      if(activeView==='day')openDayTime(selectedWorkplaceId,event.currentTarget);
      else {
        const clock = event.currentTarget;
        if (graphControls?.canEditTime?.()) graphControls.openTime(clock);
        else openMobileWorkplaces(workplaceButton);
      }
    });
    mobileTools?.querySelector('[data-journal-mobile-graph]')?.addEventListener('click',toggleMonthGraph);
    mobileTools?.querySelector('[data-journal-mobile-report]')?.addEventListener('click',openJournalZReport);
    mobileTools?.querySelector('[data-journal-mobile-excel]')?.addEventListener('click',event=>openJournalExcel(document.body,{anchor:event.currentTarget,onImported:()=>renderView()}));
    const primaryNavigationRoot = wide ? headerRows[0]?.querySelector('[data-journal-primary-navigation]') : headerRows[1] || null;
    const secondaryNavigationRoot = wide
      ? headerRows[0]?.querySelector('[data-journal-secondary-navigation]')
      : headerRows[2] || null;
    if (wide) {
      const today = headerRows[0]?.querySelector('[data-view-shortcut]');
      if (todayFlash && today) {
        todayFlash = false;
        today.dataset.journalTodayFlash = '';
        today.addEventListener('animationend', () => delete today.dataset.journalTodayFlash, { once: true });
      }
      today?.addEventListener('click', () => {
        todayFlash = true;
        selectedDate = new Date();
        activeView = 'day';
        monthMode = 'view';
        persistProfessionalContext();
        options.onViewChange?.(activeView);
        renderView();
      });
      headerRows[0]?.querySelector('[data-journal-desktop-workplaces]')?.addEventListener('click', event => openDesktopDayWorkplaces(event.currentTarget));
      headerRows[0]?.querySelector('[data-journal-desktop-graph]')?.addEventListener('click', () => {
        if (graphLayer?.isConnected) return;
        graphLayer = openDesktopJournalSchedule({
          month:selectedDate,
          getWorkplaceScope:()=>dayWorkplaceScope(true),
          onVisibility:(id,visible)=>{
            setDayWorkplaceVisibility(true,id,visible);
            renderView({keepGraph:true});
          },
        });
      });
      headerRows[0]?.querySelector('[data-journal-day-report]')?.addEventListener('click', () => openJournalZReport());
      headerRows[0]?.querySelector('[data-journal-direct-excel]')?.addEventListener('click', event => openJournalExcel(document.body,{
        anchor:event.currentTarget,onImported:()=>renderView(),
        selectedRecordIds:desktopListVisibleRecords.map(record=>String(record.id)).filter(id=>desktopListSelectedIds.has(id)),
      }));
    }
    const periodNavigationRoot = secondaryNavigationRoot?.querySelector('[data-journal-period-navigation]') || null;
    const viewClass = activeView === 'list' ? ' class="journal-list-viewport"' : '';
    const oldView = root.querySelector(':scope > [data-journal-view]');
    const reusableDesktopView = wide && (
      (activeView === 'day' && oldView?.dataset.journalDayContext === 'professional') ||
      (activeView === 'list' && oldView?.dataset.journalListContext === 'professional')
    );
    if (wide) {
      disposeActiveView();
      disposeActiveView = () => {};
    }
    if (reusableDesktopView) {
      syncJournalHeader();
    } else {
      root.innerHTML = `${workspaceHeaderContext(journalHeader())}<div data-journal-view${viewClass}></div>`;
    }
    options.onCalendarContextChange?.(calendarContext());
    const viewRoot = root.querySelector('[data-journal-view]');
    if (activeView === 'day') {
      disposeActiveView = renderJournalDay(viewRoot, {
        context: 'professional',
        desktop: wide,
        date: selectedDate,
        workplaceId: wide ? ALL_WORKPLACES_ID : pageIndex>=0 ? selectedWorkplaceId : '',
        navigationRoot: periodNavigationRoot,
        focusTarget: noteFocusTarget,
        workplacePager: mobileDay ? { markup:pager, visible:pages.length>1, onStep:stepMobileDay } : null,
        onCreationFinished: renderView,
        onWorkplaceFieldClick: openDayTime,
        visibleWorkplaceIds: wide ? desktopDaySelection : null,
        onWorkplaceClock: wide ? ({anchor,workplaceId})=>openTimetableDayColumnTime({anchor,date:selectedDate,workplaceId,onSave:renderView}) : undefined,
        onUsageSummary: ({ usages = [], metrics = [] } = {}) => {
          if (!wide) {
            const operational = metrics.slice(0,2).map(metric=>metric.text).join(' | ');
            const financial = metrics[2]?.text || '';
            syncJournalHeader({daySubtitle:[operational,financial].filter(Boolean).join('\n')});
          }
          const report=mobileTools?.querySelector('[data-journal-mobile-report]');
          const hasSales = report && standaloneSalesInPeriod(readFinanceState().operations, getWorkplaces(), dateKey(selectedDate), false).length > 0;
          if(report)report.disabled=usages.length===0 && !activeIds.size && !hasSales;
        },
        onChange: (nextDate) => {
          selectedDate = nextDate;
          persistProfessionalContext();
          renderView();
        },
      }) || (() => {});
      noteFocusTarget = null;
    } else if (activeView === 'month') {
      const graphPages = graphActive ? dayWorkplaceScope(false).pages : [];
      let graphId = graphPages.some(place=>String(place.key)===selectedWorkplaceId)
        ? selectedWorkplaceId : String(graphPages[0]?.key || ALL_WORKPLACES_ID);
      if(graphActive && graphId!==ALL_WORKPLACES_ID && graphId!==selectedWorkplaceId){
        selectedWorkplaceId=graphId;
        persistProfessionalContext();
      }
      disposeActiveView = renderJournalMonth(viewRoot, {
        context: 'professional',
        month: selectedDate,
        mode: monthMode,
        onGraphControls: (controls) => { graphControls = controls; },
        graphActionRoot: mobileTools?.querySelector('[data-journal-graph-header-action]') || null,
        onDateFocus: (nextDate) => {
          selectedDate = nextDate;
          persistProfessionalContext();
        },
        onWorkplaceChange: (nextId) => {
          if(graphActive){
            graphId=nextId;
            if(nextId!==ALL_WORKPLACES_ID){
              selectedWorkplaceId=nextId;
              persistProfessionalContext();
            }
            refreshMobileGraphScope?.();
            return;
          }
          selectedWorkplaceId = resolveWorkplaceChoice(nextId);
          persistProfessionalContext();
          syncJournalHeader();
          if (selectedWorkplaceId !== nextId && !desktop()) queueMicrotask(renderView);
        },
        workplaceId: graphActive ? graphId : pageIndex>=0 ? selectedWorkplaceId : ALL_WORKPLACES_ID,
        navigationRoot: periodNavigationRoot,
        showWorkplacePager:mobileCalendar,
        onMonthChange: (nextMonth) => {
          const year = nextMonth.getFullYear();
          const month = nextMonth.getMonth();
          const day = Math.min(selectedDate.getDate(), new Date(year, month + 1, 0).getDate());
          selectedDate = new Date(year, month, day);
          persistProfessionalContext();
        },
        onDateSelect: (nextDate) => {
          selectedDate = nextDate;
          persistProfessionalContext();
          activeView = 'day';
          options.onViewChange?.(activeView);
          renderView();
        },
      }) || (() => {});
      if(graphActive){
        const footer=viewRoot.querySelector('[data-journal-calendar-pager-host]');
        const empty=viewRoot.querySelector('[data-journal-calendar-empty]');
        const clock=mobileTools?.querySelector('[data-journal-mobile-time]');
        refreshMobileGraphScope=()=>{
          const {pages}=dayWorkplaceScope(false);
          const next=pages.some(place=>String(place.key)===graphId) ? graphId : String(pages[0]?.key || ALL_WORKPLACES_ID);
          if(graphControls && next!==graphId){graphControls.selectWorkplace(next);return;}
          if(empty)empty.hidden=pages.length>0;
          if(clock)clock.disabled=!graphControls?.canEditTime?.();
          renderCalendarWorkplacePager(footer,pages,graphId,id=>graphControls?.selectWorkplace?.(id),{graph:true});
        };
        refreshMobileGraphScope();
      }else if(mobileCalendar){
        renderCalendarWorkplacePager(viewRoot.querySelector('[data-journal-calendar-pager-host]'),pages,selectedWorkplaceId,selectWorkplace);
      }
    } else if (activeView === 'list') {
      let listRoot=viewRoot;
      if(mobileList){
        viewRoot.innerHTML='<div data-journal-mobile-list-content data-v2-body-scrollport></div>'
          +mobileDayPager(pages,pageIndex,{mobileList:true});
        listRoot=viewRoot.querySelector('[data-journal-mobile-list-content]');
        bindWorkplacePager(viewRoot,pages,pageIndex,id=>{
          selectWorkplace(id);
          root.querySelector('[data-journal-mobile-list-pager] output')?.focus({preventScroll:true});
        });
      }
      const renderList = () => {
        const listPages=wide ? dayWorkplaceScope(true).pages : [];
        const combined=wide && listView.combined;
        const selectedIndex=listPages.findIndex(item=>String(item.key)===desktopListWorkplaceId);
        const index=Math.max(0,selectedIndex);
        const page=listPages[index];
        renderJournalList(listRoot, {
          mode:listView.sort,combined,query:listView.query,filters:listView.filters,
          workplaceId:wide ? ALL_WORKPLACES_ID : selectedWorkplaceId,
          selectedRecordIds:wide ? desktopListSelectedIds : null,
          onRecords:records=>{ if(wide)desktopListVisibleRecords=records; },
          workplaceIds:wide ? (combined ? listPages.map(place=>String(place.key)) : page ? [String(page.key)] : []) : pageIndex>=0 ? [selectedWorkplaceId] : [],
          workplacePager:wide && page && !combined ? {pages:listPages,index,onSelect:id=>{
            desktopListWorkplaceId=id;
            setWorkplaceContext({scope:DESKTOP_DAY_CONTEXT_SCOPE,workplaceId:id});
            renderList();
            viewRoot.querySelector('[data-journal-list-pager] output')?.focus({preventScroll:true});
          }} : null,
        });
      };
      bindJournalListQuery(secondaryNavigationRoot, listView, renderList,{desktop:wide});
      renderList();
    } else viewRoot.replaceChildren();
    if (primaryNavigationRoot) {
      initViewNavigation(primaryNavigationRoot, { views: displayedViews, activeView, onChange: (nextView) => {
        if (nextView !== 'month') monthMode = 'view';
        activeView = nextView;
        options.onViewChange?.(activeView);
        renderView();
      } });
    }
  };

  const focusJournalNotes = (event) => {
    const detail = event?.detail && typeof event.detail === 'object' ? event.detail : {};
    const targetType = detail.targetType === 'record' || detail.targetType === 'event' ? detail.targetType : '';
    const targetId = String(detail.targetId || '');
    const date = String(detail.date || '').slice(0, 10);
    if (!targetType || !targetId || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return;

    const nextDate = new Date(`${date}T12:00:00`);
    if (!Number.isNaN(nextDate.getTime())) selectedDate = nextDate;
    const targetWorkplaceId = String(detail.workplaceId || '');
    activeView = 'day';
    if (!desktop() && selectedWorkplaceId !== ALL_WORKPLACES_ID && targetWorkplaceId) {
      selectedWorkplaceId = targetWorkplaceId;
    }
    noteFocusTarget = { targetType, targetId };
    persistProfessionalContext();
    options.onViewChange?.(activeView);
    renderView();
  };

  window.addEventListener('professional:journal-note-focus-request', focusJournalNotes);
  const selectDesktopDate = (event) => {
    const nextDate = event.detail?.date;
    if (!(nextDate instanceof Date) || Number.isNaN(nextDate.getTime()) || !availableViews.some(view => view.id === 'day')) return;
    if (root.querySelector('[data-record-creation-flow]')) return;
    selectedDate = nextDate;
    activeView = 'day';
    monthMode = 'view';
    persistProfessionalContext();
    options.onViewChange?.(activeView);
    renderView();
  };
  const openUnseenPreliminary=event=>{
    const item=event.detail||{};
    const id=String(item.workplaceKey||'');
    if(!availableViews.some(view=>view.id==='list')||!getWorkplaces().some(place=>String(place.key)===id)||root.querySelector('[data-record-creation-flow]'))return;
    if(/^\d{4}-\d{2}-\d{2}$/.test(item.date))selectedDate=new Date(item.date+'T12:00:00');
    if(desktop()){
      desktopListWorkplaceId=id;desktopDaySelection=new Set([...dayWorkplaceScope(true).selectedIds,id]);
      setWorkplaceContext({scope:DESKTOP_DAY_CONTEXT_SCOPE,workplaceId:id,visibleWorkplaceIds:[...desktopDaySelection]});
    }else{
      selectedWorkplaceId=id;mobileDaySelection=new Set([...dayWorkplaceScope(false).selectedIds,id]);
    }
    Object.assign(listView,newJournalListView());listView.combined=false;
    listView.filters={...listView.filters,period:'all',from:'',to:''};
    activeView='list';persistProfessionalContext();options.onViewChange?.(activeView);renderView();
    // List data arrives asynchronously. Reveal only the exact pending request.
    const reveal=()=>{
      const node=[...root.querySelectorAll('[data-preliminary-id]')].find(el=>el.dataset.preliminaryId===item.entityId);
      if(!node)return false;node.scrollIntoView({block:'nearest'});return true;
    };
    if(!reveal()){
      const watcher=new MutationObserver(()=>{if(reveal())watcher.disconnect();});
      watcher.observe(root,{childList:true,subtree:true});window.setTimeout(()=>watcher.disconnect(),10000);
    }
  };
  window.addEventListener('professional:preliminary-unseen-open',openUnseenPreliminary);
  window.addEventListener('professional:desktop-journal-date', selectDesktopDate);
  const wideMedia = window.matchMedia?.(V2_DESKTOP_MEDIA);
  wideMedia?.addEventListener?.('change', renderView);

  let refreshQueued = false;
  const scheduleRefresh = () => {
    if (refreshQueued) return;
    refreshQueued = true;
    queueMicrotask(() => {
      refreshQueued = false;
      renderView();
    });
  };
  const refreshEvents = [
    'professional:records-changed',
    'professional:dds-changed',
    'professional:time-usage-changed',
    'professional:people-changed',
    'professional:procedures-changed',
    'professional:products-changed',
    'professional:workplaces-changed',
  ];
  refreshEvents.forEach((eventName) => window.addEventListener(eventName, scheduleRefresh));
  const confirmationExpiry=window.setInterval(()=>{
    const now=Date.now();
    root.querySelectorAll('[data-status-expires-at]').forEach(mark=>{
      if(Number(mark.dataset.statusExpiresAt)<=now)mark.remove();
    });
  },15000);
  renderView();

  return () => {
    window.clearInterval(confirmationExpiry);
    disposeActiveView();
    refreshEvents.forEach((eventName) => window.removeEventListener(eventName, scheduleRefresh));
    window.removeEventListener('professional:journal-note-focus-request', focusJournalNotes);
    window.removeEventListener('professional:desktop-journal-date', selectDesktopDate);
    window.removeEventListener('professional:preliminary-unseen-open',openUnseenPreliminary);
    wideMedia?.removeEventListener?.('change', renderView);
    clearV2ZHeaderRows(root);
  };
}
