import { recordConfirmationMark } from '../ui/record/confirmation-mark.js';
import { localDateKey as dateKey } from '../core/time/index.js';
import {
  ALL_WORKPLACES_ID,
  clearV2Y,
  durationText,
  focusNoteReels,
  initDateNavigator,
  initJournalDayTimeline,
  initNoteReels,
  journalDayTimeline,
  noteReels,
  openNotice,
  setV2Y,
} from '../ui/ui.js';
import { getWorkplaces, resolveWorkplaceTime } from '../core/workplace-time.js';
import { getDays, getDay, getDayTime, getDaysForDate, getScheduleConflicts } from '../core/day/index.js';
import { createTimeGrid, getTimeGridMinuteState, getTimeUsagesForScope, minutesToTime, recordDurationHours } from '../core/time/index.js';
import { getRecordPaymentState } from '../core/finance/index.js';
import { indexActiveDDSMovementsBySource } from '../core/finance/read.js';
import { getNotesForDay } from '../core/note/index.js';
import { setV2ZHeaderInline } from '../ui/v2/z-layout.js';
import { noteTargetLabel, noteVisibleForWorkplace } from './note-target.js';
import { formatReportRubles } from '../ui/utils/values.js';

// The lightweight Journal chooser is available when Day becomes interactive.
// Record/Event/Note data and editors still load only after a choice.
import { openJournalCreation } from './creation-flow.js';


// Visible range only; availability and conflicts remain owned by Time.
function usageDisplayRange(date, usages = []) {
  // Use Time's existing visible-day normalization. It also clips a Record
  // carried over from yesterday at midnight; raw from/to cannot do that.
  const grid = createTimeGrid({ date, usages });
  if (!grid.usages.length) return null;
  const start = Math.min(...grid.usages.map((usage) => usage.gridStart));
  const end = Math.min(1439, Math.max(...grid.usages.map((usage) => usage.gridEnd)));
  return end > start ? { from: minutesToTime(start), to: minutesToTime(end) } : null;
}

function withFinancialState(usages = [], paymentsByRecord = null) {
  return (Array.isArray(usages) ? usages : []).map((usage) => {
    if (usage?.type !== 'record') return usage;
    // PaymentState already carries the canonical Settlement planTotal.
    // Reuse it instead of resolving the same Settlement again for the price.
    const payment = paymentsByRecord
      ? getRecordPaymentState(usage, { movements: paymentsByRecord.get(String(usage.id || usage.sourceId || '')) || [] })
      : getRecordPaymentState(usage);
    return {
      ...usage,
      paid: Boolean(payment.fullyPaid),
      financialTotal: payment.planTotal,
      financialPaid: payment.paidTotal,
    };
  });
}

function workplaceDayMetrics(day, time, usages) {
  const records = usages.filter(usage=>usage.type==='record' && String(usage.date || '').slice(0,10)===day);
  const shift = time ? Math.round(recordDurationHours(time)*60) : 0;
  const booked = Math.round(records.reduce((sum,record)=>sum+recordDurationHours(record)*60,0));
  const procedures = records.reduce((sum,record)=>sum+(Array.isArray(record.procedures)?record.procedures.length:0),0);
  const total = records.reduce((sum,record)=>sum+Math.max(0,Number(record.financialTotal)||0),0);
  const paid = records.reduce((sum,record)=>sum+Math.max(0,Number(record.financialPaid)||0),0);
  const [shiftText,bookedText,totalText,paidText] = [durationText(shift),durationText(booked),formatReportRubles(total),formatReportRubles(paid)];
  return [
    {text:`${shiftText} / ${bookedText}`,label:`По графику ${shiftText}, по записям ${bookedText}`},
    {text:`${records.length} зп / ${procedures} пр`,label:`Записей: ${records.length}, процедур: ${procedures}`},
    {text:`${totalText} / ${paidText}`,label:`Сумма по записям: ${totalText} Оплачено: ${paidText}`},
  ];
}

async function openExistingRecord(record, rerender = () => {}) {
  const { openRecordView } = await import('../core/records/view.js');
  const source = record?.id ? record : { ...record, id: record?.sourceId };
  if (!source?.id || !openRecordView(source, { onClose: rerender, presentation: 'q', allowPersonHistory: true })) {
    throw new Error('Не удалось открыть запись.');
  }
}

async function openUsage(usage, rerender = () => {}) {
  try {
    if (usage?.type === 'record') {
      await openExistingRecord(usage, rerender);
      return;
    }
    if (usage?.type === 'event') {
      const { openEventView } = await import('./event-view.js');
      if (!openEventView(usage, { onClose: rerender })) {
        throw new Error('Не удалось открыть событие.');
      }
      return;
    }
    throw new Error('Не найдено действие на выбранное время.');
  } catch (error) {
    // Never silently swallow a failed dynamic import or a missing Record.
    openNotice({
      title: 'Журнал',
      message: String(error?.message || 'Не удалось открыть запись или событие.'),
    });
  }
}

// Keep the clock lifecycle with the current Day, including internal rerenders.
const dayTimelineDisposers=new WeakMap();
function disposeDayTimeline(root){
  dayTimelineDisposers.get(root)?.();
  dayTimelineDisposers.delete(root);
}

export function renderJournalDay(root, {
  date = new Date(),
  workplaceId = '',
  onChange = () => {},
  onWorkplaceFieldClick = () => {},
  onWorkplaceClock = () => {},
  visibleWorkplaceIds = null,
  navigationRoot = null,
  focusTarget = null,
  workplacePager = null,
  onCreationFinished = null,
  onUsageSummary = () => {},
  desktop = false,
} = {}) {
  disposeDayTimeline(root);
  root.dataset.journalDayContext = 'professional';
  const pager = !desktop ? workplacePager : null;
  const scrollport = pager?.visible ? ' data-v2-body-scrollport' : '';
  const navigator = navigationRoot ? '' : '<div data-journal-day-navigator></div>';
  root.innerHTML = navigator
    + `<div data-journal-day-content${scrollport}><div data-journal-timeline-host></div></div>`
    + (pager?.markup || '');
  if (pager?.visible) root.querySelectorAll('[data-journal-workplace-step]').forEach(control=>{
    control.addEventListener('click',()=>pager.onStep(Number(control.dataset.journalWorkplaceStep)));
  });

  const navigatorRoot = navigationRoot || root.querySelector('[data-journal-day-navigator]');
  if (navigatorRoot) initDateNavigator(navigatorRoot, { date, onChange });

  const contentRoot = root.querySelector('[data-journal-day-content]');
  const timelineRoot = contentRoot?.querySelector('[data-journal-timeline-host]');
  const dayDate = dateKey(date);
  const bindTimeline=options=>dayTimelineDisposers.set(root,initJournalDayTimeline(timelineRoot,options));
  const dispose = () => {
    disposeDayTimeline(root);
    if (desktop) setV2ZHeaderInline(root);
    else clearV2Y(root);
  };

  const rerender = () => {
    dispose();
    return renderJournalDay(root, {
      date,
      workplaceId,
      onChange,
      onWorkplaceFieldClick,
      onWorkplaceClock,
      visibleWorkplaceIds,
      navigationRoot,
      focusTarget,
      workplacePager,
      onCreationFinished,
      onUsageSummary,
      desktop,
    });
  };

  const workplaces = getWorkplaces();
  const allMode = workplaceId === ALL_WORKPLACES_ID;
  const workplaceHeading = desktop && !allMode
    ? workplaces.find(item => String(item.key || '') === String(workplaceId))?.name || 'Рабочее место' : '';
  const workingDayRows = getDaysForDate(getDays(), dayDate);
  // One Time-owned read for the visible day, shared by Journal timeline and V.
  // The V menu never needs to read or re-project all Record/Finance facts.
  const dayUsages = getTimeUsagesForScope({ date: dayDate });
  const paymentIndex = dayUsages.some(item=>item.type==='record' && (allMode || String(item.workplaceId || '')===String(workplaceId)))
    ? indexActiveDDSMovementsBySource('record') : null;
  const timeZones=new Map(workplaces.map(place=>[String(place.key),place.timeZone]));
  const projectUsages = items => withFinancialState(items, paymentIndex).map(usage=>usage.type==='record' ? {
    ...usage, confirmationMark:recordConfirmationMark(usage,{timeZone:timeZones.get(String(usage.workplaceId))}),
  } : usage);
  const usageById = new Map(dayUsages.map((usage) => [
    String(usage?.sourceId || usage?.id || ''), usage,
  ]));
  const openSelectedUsage = ({ usageId }) => {
    void openUsage(usageById.get(String(usageId || '')), rerender);
  };
  const catalogSelection=desktop&&visibleWorkplaceIds!==null ? visibleWorkplaceIds : null;
  const isVisible=id=>!catalogSelection||catalogSelection.has(String(id || ''));
  const visibleDayUsages=catalogSelection ? dayUsages.filter(usage=>isVisible(usage.workplaceId)) : dayUsages;
  if (desktop || allMode || !workplaceId) onUsageSummary({ usages: visibleDayUsages });
  const desktopHeading = (column) => {
    const {workplaceId,name,from,to,usages,hasWorkPlan}=column;
    const working=hasWorkPlan!==false;
    return {
      name,workplaceId,working,clockLabel:working ? `${from}–${to}` : '',
      metrics:workplaceDayMetrics(dayDate,working ? {from,to} : null,usages),
    };
  };
  const bookSlot = async ({from,id,grid}) => {
    const minuteState = getTimeGridMinuteState(grid,from);
    if (minuteState.state === 'occupied' && minuteState.usage) {
      const usage = usageById.get(String(minuteState.usage.sourceId || '')) || minuteState.usage;
      await openUsage(usage,rerender);
      return;
    }
    if (minuteState.state !== 'free' || !root.isConnected) return;
    openJournalCreation({
      date:dayDate,workplaceId:id,timeHint:from,timeGrid:grid,
      onCreated:onCreationFinished || rerender,onCancel:onCreationFinished || rerender,
    });
  };
  const renderInteractiveSingle = (id,time,usages,heading) => {
    const timeGrid=createTimeGrid({date:dayDate,workplaceId:id,plan:time,usages});
    timelineRoot.innerHTML=journalDayTimeline({
      from:time.from,to:time.to,usages,day:dayDate,clipUsagesToWorkRange:false,workplaceHeading:heading,
    });
    bindTimeline({onWorkFieldClick:()=>onWorkplaceFieldClick(id),onUsageClick:openSelectedUsage,
      onWorkplaceClock,onSlotClick:({from})=>bookSlot({from,id,grid:timeGrid})});
  };
  const renderReadOnlyUsages = (usages) => {
    const range = usageDisplayRange(dayDate, usages);
    if (!range) return false;
    timelineRoot.innerHTML = journalDayTimeline({
      ...range, usages, day: dayDate, interactiveSlots: false, workplaceHeading,
    });
    bindTimeline({ onUsageClick: openSelectedUsage });
    return true;
  };
  if (!desktop && !workplaceId) {
    timelineRoot.innerHTML = '<div class="time-day-state">Выберите рабочие пространства в домике</div>';
    return dispose;
  }

  const dayNotes = getNotesForDay(dayDate);
  const visibleNotes = dayNotes.filter(note=>noteVisibleForWorkplace(note, workplaceId, { allMode }));
  const relatedIds = focusTarget?.targetType && focusTarget?.targetId
    ? visibleNotes
      .filter((note) => note.targetType === focusTarget.targetType && note.targetId === focusTarget.targetId)
      .map((note) => note.id)
    : [];

  const renderY = () => {
    const content = noteReels(visibleNotes, { relatedIds, targetLabel: noteTargetLabel });
    const yRoot = desktop ? setV2ZHeaderInline(root, content) : setV2Y(root, content);
    if (!yRoot || yRoot.hidden) return;
    initNoteReels(yRoot, {
      onOpen: async ({ noteId }) => {
        const note = visibleNotes.find((item) => String(item?.id || '') === String(noteId || ''));
        if (!note) return;
        const { openNoteView } = await import('./note-view.js');
        openNoteView(note, {
          onSaved: rerender,
          onDeleted: rerender,
        });
      },
    });
    if (relatedIds.length) {
      requestAnimationFrame(() => focusNoteReels(yRoot, relatedIds));
    }
  };

  renderY();

  if (allMode) {
    const days = workingDayRows;
    const columns = days.filter(day=>isVisible(day.workplaceId)).map((day) => {
      const currentId = String(day?.workplaceId || '');
      const workplace = workplaces.find((item) => String(item?.key || '') === currentId) || null;
      const time = getDayTime(day, workplaces);
      if (!currentId || !time) return null;
      return {
        workplaceId: currentId,
        name: workplace?.name || 'Рабочее место',
        from: time.from,
        to: time.to,
        usages: projectUsages(dayUsages.filter((usage) => String(usage?.workplaceId || '') === currentId)),
        conflict: getScheduleConflicts(days, {
          workplaceId: currentId,
          date: dayDate,
          from: time.from,
          to: time.to,
        }).length > 0,
      };
    }).filter(Boolean);

    // A schedule correction/removal must never make a historical Record/Event
    // disappear from aggregate Day. Add a readonly column for that workplace,
    // without inventing a WorkPlan or an editable working-time field.
    const scheduledIds = new Set(columns.map((column) => column.workplaceId));
    const missingIds = [...new Set(visibleDayUsages.map((usage) => String(usage?.workplaceId || '')))]
      .filter((id) => id && !scheduledIds.has(id));
    missingIds.forEach((id) => {
      const usages = projectUsages(dayUsages.filter((usage) => String(usage?.workplaceId || '') === id));
      const range = usageDisplayRange(dayDate, usages);
      if (!range) return;
      const workplace = workplaces.find((item) => String(item?.key || '') === id);
      columns.push({
        workplaceId: id,
        name: workplace?.name || 'Рабочее место',
        ...range,
        usages,
        hasWorkPlan: false,
        conflict: false,
      });
    });

    if (catalogSelection) {
      const byId=new Map(columns.map(column=>[column.workplaceId,column]));
      const visiblePlaces=workplaces.filter(place=>isVisible(place.key));
      // An enabled workplace without a shift stays visible without creating
      // any available time or altering the real schedule.
      const bounds=columns.length ? {from:columns[0].from,to:columns[0].to} : null;
      for(const place of visiblePlaces){
        const id=String(place.key || '');
        if(!id||byId.has(id)) continue;
        const range=bounds || resolveWorkplaceTime(workplaces,id) || {from:'09:00',to:'18:00'};
        columns.push({workplaceId:id,name:place.name,...range,usages:[],hasWorkPlan:false,isOffDay:true});
      }
      const order=new Map(workplaces.map((place,index)=>[String(place.key || ''),index]));
      columns.sort((left,right)=>(order.get(left.workplaceId)??Infinity)-(order.get(right.workplaceId)??Infinity));
    }
    if (!columns.length) {
      timelineRoot.innerHTML = `<div class="time-day-state" aria-disabled="true">${catalogSelection ? 'Выберите рабочие пространства в домике' : days.length ? 'Не задано рабочее время' : 'Выходной день'}</div>`;
      return dispose;
    }

    // Keep scheduled workplaces at the left of the Desktop Day while
    // retaining the established relative order within each group.
    if (desktop) columns.sort((left,right)=>Number(left.hasWorkPlan===false)-Number(right.hasWorkPlan===false));
    const headings = desktop ? columns.map(desktopHeading) : null;
    const grids = new Map();
    timelineRoot.innerHTML = journalDayTimeline({ columns, day: dayDate, columnHeadings:headings, bookColumns:desktop });
    bindTimeline({
      onWorkFieldClick: ({ workplaceId: nextWorkplaceId }) => {
        if (!desktop && nextWorkplaceId) onWorkplaceFieldClick(nextWorkplaceId);
      },
      onWorkplaceClock,
      onSlotClick:({from,workplaceId:id})=>{
        const column=columns.find(item=>item.workplaceId===id && item.hasWorkPlan!==false);
        if (!desktop || !column) return;
        if(!grids.has(id))grids.set(id,createTimeGrid({date:dayDate,workplaceId:id,plan:column,usages:column.usages}));
        return bookSlot({from,id,grid:grids.get(id)});
      },
      onUsageClick: openSelectedUsage,
    });
    return dispose;
  }

  const workingDay = getDay(getDays(), workplaceId, dayDate);
  const workplaceUsages = projectUsages(dayUsages.filter((usage) =>
    String(usage?.workplaceId || '') === String(workplaceId)));
  const time = getDayTime(workingDay, workplaces);
  if (!desktop) onUsageSummary({ usages:visibleDayUsages, metrics:workplaceDayMetrics(dayDate,time,workplaceUsages) });
  if (!workingDay) {
    if (!renderReadOnlyUsages(workplaceUsages)) {
      timelineRoot.innerHTML = '<div class="time-day-state" aria-disabled="true">Выходной день</div>';
    }
    return dispose;
  }

  if (!time) {
    if (!renderReadOnlyUsages(workplaceUsages)) {
      timelineRoot.innerHTML = '<div class="time-day-state" aria-disabled="true">Не задано рабочее время</div>';
    }
    return dispose;
  }

  renderInteractiveSingle(workplaceId,time,workplaceUsages,workplaceHeading);
  return dispose;
}
