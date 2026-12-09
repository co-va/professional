import { statusMarkMarkup } from '../utils/status-mark.js';
import { WORKING_TIME_ICON } from '../buttons/index.js';
import { timeToMinutes, minutesToTime, localDateKey } from '../../core/time/index.js';
import { recordVisualState } from '../../core/record/state.js';
import { recordPersonDisplay } from '../../core/people/presentation.js';

const DAY_MINUTES = 24 * 60;
const DESKTOP_GRID_STEP = 15;
const DESKTOP_GRID_PX_PER_MINUTE = 1.2;

function nextGridBoundary(minute, end, step) {
  return Math.min(end, (Math.floor(minute / step) + 1) * step);
}

const escape = (value) => String(value ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#039;');
const moneyText = (value) => `${Math.max(0, Number(value) || 0).toLocaleString('ru-RU')} ₽`;
const overlapMarkup = (usage) => usage?.overlap ? '<span class="journal-usage__overlap" aria-label="Есть пересечение" title="Есть пересечение">⚠</span>' : '';

function recordMarkup(usage, { interactive = true } = {}) {
  const person = usage?.person || {};
  const {uei,firstName,surname,name,title} = recordPersonDisplay(usage);
  const code = uei ? `<span class="journal-record__client-code">${escape(uei)}</span>` : '';
  const primaryName = `<span class="journal-record__client-name">${escape(firstName || name)}</span>`;
  const familyName = firstName && surname ? `<span class="journal-record__client-surname">${escape(surname)}</span>` : '';
  const identity = [code,primaryName,familyName].filter(Boolean).join(' ');
  const total = moneyText(usage?.financialTotal ?? usage?.finance?.planTotal ?? usage?.finance?.dueTotal ?? 0);
  const phone = person.phone ? `<span class="journal-record__phone">${escape(person.phone)}</span>` : '';
  const services = (usage.procedures || []).map((item) => `<span class="journal-record__service">${escape(item.name)}</span>`).join('');
  const visualState = recordVisualState(usage, { paid: Boolean(usage?.paid) });
  const statusClass = visualState === 'paid' || visualState === 'no-show' ? ` journal-record--${visualState}` : '';
  const mark=statusMarkMarkup(usage.confirmationMark);
  const price=`<strong class="journal-record__total">${escape(total)}</strong>`;
  const content = `<span class="journal-record__head"><strong class="journal-record__identity" title="${escape(title)}">${identity}</strong>${mark?`<span class="journal-record__head-status">${mark}${price}</span>`:price}</span>${phone}${services}${overlapMarkup(usage)}`;
  return interactive
    ? `<button type="button" class="journal-record${statusClass}" data-journal-usage="${escape(usage.sourceId || usage.id)}">${content}</button>`
    : `<div class="journal-record${statusClass}" aria-disabled="true">${content}</div>`;
}

function usageMarkup(usage, { interactive = true } = {}) {
  if (usage?.type === 'record') return recordMarkup(usage, { interactive });
  const title = escape(usage?.title || 'Событие');
  const period = `${escape(usage?.from || '')}–${escape(usage?.to || '')}`;
  const color = /^#[0-9A-Fa-f]{6}$/.test(String(usage?.color || '')) ? String(usage.color) : '#777A7D';
  const content = `<span class="journal-event__time">${period}</span><strong class="journal-event__title">${title}</strong>${overlapMarkup(usage)}`;
  return interactive
    ? `<button type="button" class="journal-record journal-record--event" style="--journal-event-color:${escape(color)}" data-journal-usage="${escape(usage.sourceId || usage.id)}">${content}</button>`
    : `<div class="journal-record journal-record--event" style="--journal-event-color:${escape(color)}" aria-disabled="true">${content}</div>`;
}

function dateOrdinal(value) {
  const match = String(value || '').slice(0, 10).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;
  const year = Number(match[1]), month = Number(match[2]), day = Number(match[3]);
  const stamp = Date.UTC(year, month - 1, day);
  return Number.isFinite(stamp) ? Math.floor(stamp / 86400000) : null;
}

function usageSegment(usage, day = '') {
  const start = timeToMinutes(usage?.from);
  const rawEnd = timeToMinutes(usage?.to);
  if (start == null || rawEnd == null || rawEnd === start) return null;

  let absoluteStart = start;
  let absoluteEnd = rawEnd > start ? rawEnd : rawEnd + DAY_MINUTES;
  const usageDay = dateOrdinal(usage?.date);
  const visibleDay = dateOrdinal(day);
  if (usageDay != null && visibleDay != null) {
    const offset = usageDay - visibleDay;
    absoluteStart += offset * DAY_MINUTES;
    absoluteEnd += offset * DAY_MINUTES;
  }

  const clippedStart = Math.max(0, absoluteStart);
  const clippedEnd = Math.min(DAY_MINUTES, absoluteEnd);
  if (clippedEnd <= clippedStart) return null;
  return { start: clippedStart, end: clippedEnd };
}

function usageLaneLayout(values = [], day = '') {
  const entries = (Array.isArray(values) ? values : []).map((usage, index) => ({
    usage,
    index,
    segment: usageSegment(usage, day),
  })).filter((entry) => entry.segment && entry.usage?.overlap === true)
    .sort((a, b) => a.segment.start - b.segment.start || a.segment.end - b.segment.end || a.index - b.index);
  const layout = new Map();
  let group = [];
  let groupEnd = -1;

  const flush = () => {
    if (!group.length) return;
    const laneEnds = [];
    group.forEach((entry) => {
      let lane = laneEnds.findIndex((end) => end <= entry.segment.start);
      if (lane < 0) lane = laneEnds.length;
      laneEnds[lane] = entry.segment.end;
      entry.lane = lane;
    });
    const laneCount = Math.max(1, laneEnds.length);
    group.forEach((entry) => layout.set(entry.index, { lane: entry.lane, laneCount }));
    group = [];
    groupEnd = -1;
  };

  entries.forEach((entry) => {
    if (group.length && entry.segment.start >= groupEnd) flush();
    group.push(entry);
    groupEnd = Math.max(groupEnd, entry.segment.end);
  });
  flush();
  return layout;
}

function renderUsage(usage, options, renderer) {
  return String((typeof renderer === 'function' ? renderer : usageMarkup)(usage, options) ?? '');
}

function timelineRange({ workRanges = [], usages = [], day = '', neutralBaseline = null } = {}) {
  const segments = (Array.isArray(usages) ? usages : []).map((usage) => usageSegment(usage, day)).filter(Boolean);
  const starts = workRanges.map((range) => timeToMinutes(range?.from)).filter((value) => value != null);
  const ends = workRanges.map((range) => timeToMinutes(range?.to)).filter((value) => value != null);
  const baselineStart = timeToMinutes(neutralBaseline?.from);
  const baselineEnd = timeToMinutes(neutralBaseline?.to);
  if (baselineStart != null && baselineEnd != null && baselineEnd > baselineStart) {
    starts.push(baselineStart);
    ends.push(baselineEnd);
  }
  starts.push(...segments.map((segment) => segment.start));
  ends.push(...segments.map((segment) => segment.end));
  if (!starts.length || !ends.length) return { start: 0, end: 0, segments };
  const start = Math.max(0, Math.min(...starts));
  const end = Math.min(DAY_MINUTES, Math.max(...ends));
  return { start, end, segments };
}

function slotsMarkup(start, end, { interactive = true, workStart = start, workEnd = end, hoursOnly = false } = {}) {
  const slots = [];
  const step = hoursOnly ? DESKTOP_GRID_STEP : 30;
  // Partial edge rows stay proportional so bookings and the clock align.
  for (let minutes = start; minutes < end;) {
    const next = nextGridBoundary(minutes, end, step);
    const label = minutesToTime(minutes);
    const nextLabel = minutesToTime(next);
    const inner = hoursOnly
      ? `<span class="time-timeline__hour">${minutes===start || minutes%60===0 ? label : ''}</span>`
      : `<span class="time-timeline__hour">${label}</span><span class="time-timeline__line"></span>`;
    const insideWork = interactive && minutes >= workStart && minutes < workEnd;
    const duration = next - minutes;
    const height = hoursOnly ? duration * DESKTOP_GRID_PX_PER_MINUTE : duration;
    const partialSize = hoursOnly || duration < step ? ` style="height:${height}px;min-height:${height}px"` : '';
    slots.push(insideWork
      ? `<button type="button" class="time-timeline__slot"${partialSize} data-time-slot-from="${label}" data-time-slot-to="${nextLabel}" aria-label="${label}–${nextLabel}">${inner}</button>`
      : `<div class="time-timeline__slot time-timeline__slot--readonly${interactive ? ' time-timeline__slot--outside-work' : ''}"${partialSize} aria-hidden="true">${inner}</div>`);
    minutes = next;
  }
  return slots.join('');
}

// The clock follows Journal's existing local calendar and visible Time range.
// It is presentation only and never creates a Time usage or changes availability.
export function journalNowPosition({day='',start,end,now=new Date()}={}) {
  if(!day||day!==localDateKey(now)||!Number.isFinite(start)||!Number.isFinite(end)||end<=start)return null;
  const minute=now.getHours()*60+now.getMinutes();
  if(minute<start||minute>end)return null;
  return {label:minutesToTime(minute),percent:(minute-start)/(end-start)*100};
}

const NOW_LABEL_MARKUP = '<span data-time-now-label></span>';

function nowTrackMarkup(day,start,end,{pinnedLabel=false}={}) {
  if(!day)return '';
  return `<div class="time-timeline__now-track" data-time-now-track data-time-now-day="${escape(day)}" data-time-now-start="${start}" data-time-now-end="${end}" aria-hidden="true"><div class="time-timeline__now" data-time-now hidden>${pinnedLabel ? '' : NOW_LABEL_MARKUP}</div></div>`;
}

function bindCurrentTime(root) {
  const track=root.querySelector('[data-time-now-track]');
  const marker=track?.querySelector('[data-time-now]');
  const pinnedLabel=root.querySelector('[data-journal-pinned-now]');
  const label=(pinnedLabel||marker)?.querySelector('[data-time-now-label]');
  if(!track||!marker||!label)return ()=>{};
  let timer=0,disposed=false;
  const stop=()=>{
    if(disposed)return;
    disposed=true;
    clearTimeout(timer);
    document.removeEventListener('visibilitychange',refresh);
    window.removeEventListener('pageshow',refresh);
  };
  function refresh() {
    clearTimeout(timer);
    if(disposed)return;
    if(!root.isConnected){stop();return;}
    const now=new Date();
    const position=journalNowPosition({day:track.dataset.timeNowDay,start:Number(track.dataset.timeNowStart),end:Number(track.dataset.timeNowEnd),now});
    marker.hidden=!position;
    if(pinnedLabel)pinnedLabel.hidden=!position;
    if(position){
      label.textContent=position.label;
      marker.style.top=position.percent+'%';
      if(pinnedLabel)pinnedLabel.style.top=marker.style.top;
    }
    // Align with wall-clock minute boundaries, never count elapsed ticks.
    // Recalculate when iOS returns from sleep or a backgrounded web app.
    if(!document.hidden)timer=setTimeout(refresh,60000-(now.getTime()%60000)+10);
  }
  document.addEventListener('visibilitychange',refresh);
  window.addEventListener('pageshow',refresh);
  refresh();
  return stop;
}

function timelineColumnsFrame(names, body) {
  const headings = names.map(value => {
    const label = escape((typeof value === 'string' ? value : value?.name) || 'Рабочее место');
    if (typeof value === 'string') return `<strong class="journal-day-columns__heading" title="${label}">${label}</strong>`;
    const title = value.clockLabel ? `${label}: ${escape(value.clockLabel)}` : label;
    const clockHint = value.working ? `Рабочее время: ${title}` : `Сделать день рабочим: ${label}`;
    const clock = `<button type="button" class="journal-day-columns__clock" data-journal-column-clock="${escape(value.workplaceId)}" data-ui-toolbar-picker data-v2-anchor-width="240" aria-label="${clockHint}" title="${clockHint}">${WORKING_TIME_ICON}</button>`;
    const metrics = (value.metrics || []).map(({text, label: description}) =>
      `<span title="${escape(description)}" aria-label="${escape(description)}">${escape(text)}</span>`).join('<span class="journal-day-columns__metric-divider" aria-hidden="true">|</span>');
    return `<div class="journal-day-columns__heading journal-day-columns__heading--working" title="${title}">
      <div class="journal-day-columns__title"><strong>${label}</strong>${clock}</div>
      <output class="journal-day-columns__metrics" data-journal-workplace-metrics>${metrics}</output>
    </div>`;
  }).join('');
  const desktop = names.some(value => typeof value === 'object');
  const desktopHeaders = desktop ? ' data-journal-workday-headings' : '';
  const columnMin = desktop ? 332 : 104;
  const axisHead = desktop ? ' class="journal-day-columns__axis-head"' : '';
  return `<div class="journal-day-columns" data-journal-day-columns${desktop ? ' data-v2-body-scrollport' : ''}><div class="journal-day-columns__inner" style="min-width:${56 + names.length * columnMin}px;--journal-column-count:${names.length};--journal-column-min:${columnMin}px"><div class="journal-day-columns__headings"${desktopHeaders}><span${axisHead} aria-hidden="true"></span>${headings}</div>${body}</div></div>`;
}

function aggregateTimeline(columns = [], { day = '', usageRenderer = usageMarkup, neutralBaseline = null, columnHeadings, bookColumns } = {}) {
  const prepared = (Array.isArray(columns) ? columns : []).map((column) => {
    const start = timeToMinutes(column?.from);
    const end = timeToMinutes(column?.to);
    if (start == null || end == null || end <= start) return null;
    return { ...column, start, end, usages: Array.isArray(column?.usages) ? column.usages : [] };
  }).filter(Boolean);
  if (!prepared.length) return '';

  const { start, end } = timelineRange({
    workRanges: prepared.map((column) => ({ from: column.from, to: column.to })),
    usages: prepared.flatMap((column) => column.usages),
    day,
    neutralBaseline,
  });
  const total = end - start;

  const fields = prepared.map((column, index) => {
    const top = ((column.start - start) / total) * 100;
    const height = ((column.end - column.start) / total) * 100;
    const usages = column.usages.map((usage) => {
      const segment = usageSegment(usage, day);
      if (!segment) return '';
      // WorkPlan may have been shortened after a Record/Event was created.
      // The actual source stays visible outside its later work interval.
      const visibleStart = Math.max(segment.start, start);
      const visibleEnd = Math.min(segment.end, end);
      if (visibleEnd <= visibleStart) return '';
      const usageTop = ((visibleStart - start) / total) * 100;
      const usageHeight = ((visibleEnd - visibleStart) / total) * 100;
      // A record remains actionable in the aggregate Day, not a read-only
      // decoration. Its click is handled by the same Time wrapper as single Day.
      const markup = renderUsage(usage, { interactive: true }, usageRenderer);
      return `<div class="journal-work-field__usage" style="top:${usageTop}%;height:${usageHeight}%" data-time-usage="${escape(usage.sourceId || usage.id)}">${markup}</div>`;
    }).join('');
    const style=`top:${top}%;height:${height}%`;
    let work='';
    if (column.hasWorkPlan!==false) {
      if(bookColumns){
        const id=escape(column.workplaceId || '');
        const name=escape(column.name || 'Рабочее место');
        const slots=[];
        for(let minute=column.start;minute<column.end;){
          const next=nextGridBoundary(minute,column.end,DESKTOP_GRID_STEP);
          const from=minutesToTime(minute),to=minutesToTime(next);
          slots.push(`<button type="button" class="journal-work-field__slot" aria-label="${name}, ${from}–${to}" data-time-slot-from="${from}" data-time-slot-to="${to}" data-time-slot-workplace="${id}" style="flex-grow:${next-minute}"></button>`);
          minute=next;
        }
        work=`<div class="journal-work-field journal-work-field--slots${column.conflict ? ' is-conflict' : ''}" style="${style}" data-journal-work-column="${id}">${slots.join('')}</div>`;
      }else{
        work=`<div class="journal-work-field${column.conflict ? ' is-conflict' : ''}" role="button" tabindex="0" aria-label="Изменить рабочее пространство ${escape(column.name || '')}" style="${style}" data-journal-work-field="${escape(column.workplaceId || '')}"></div>`;
      }
    }
    const endOfPair = ((Math.max(column.end, prepared[index-1]?.end || 0)-start)/total)*100;
    const columnStyle = bookColumns ? ` style="--journal-divider-end:${endOfPair}%"` : '';
    return `<div class="journal-work-column"${columnStyle}>${bookColumns&&index>0 ? '<i class="journal-work-column__divider" aria-hidden="true"></i>' : ''}${column.isOffDay?'<span class="journal-work-column__off">Выходной</span>':''}${work}${usages}</div>`;
  }).join('');

  const rows = slotsMarkup(start,end,{interactive:false,hoursOnly:bookColumns});
  const axis = bookColumns
    ? `<div class="journal-day-columns__axis" data-journal-pinned-axis aria-hidden="true">${rows}${day ? `<div class="time-timeline__now journal-day-columns__axis-now" data-journal-pinned-now hidden>${NOW_LABEL_MARKUP}</div>` : ''}</div>`
    : rows;
  return timelineColumnsFrame(columnHeadings || prepared.map(column => column.name), `<section class="time-timeline time-timeline--columns" data-time-timeline${bookColumns ? ' data-journal-workday-grid' : ''} data-time-from="${escape(minutesToTime(start))}" data-time-to="${escape(minutesToTime(end))}" style="--time-total-minutes:${total}">${axis}<div class="journal-work-columns">${fields}</div>${nowTrackMarkup(day,start,end,{pinnedLabel:bookColumns})}</section>`);
}

export function journalDayTimeline({
  from = '09:00',
  to = '18:00',
  usages = [],
  columns = [],
  day = '',
  renderUsage: usageRenderer = usageMarkup,
  neutralBaseline = null,
  clipUsagesToWorkRange = false,
  interactiveSlots = true,
  workplaceHeading = '',
  columnHeadings = null,
  bookColumns = false,
} = {}) {
  if (Array.isArray(columns) && columns.length) return aggregateTimeline(columns, { day, usageRenderer, neutralBaseline, columnHeadings, bookColumns });
  const workStart = timeToMinutes(from), workEnd = timeToMinutes(to);
  if (workStart == null || workEnd == null || workEnd <= workStart) return '';

  const values = Array.isArray(usages) ? usages : [];
  const naturalRange = timelineRange({ workRanges: [{ from, to }], usages: values, day, neutralBaseline });
  const start = clipUsagesToWorkRange ? workStart : naturalRange.start;
  const end = clipUsagesToWorkRange ? workEnd : naturalRange.end;
  const total = end - start;
  const laneLayout = usageLaneLayout(values, day);
const overlays = values.map((usage, index) => {
  const segment = usageSegment(usage, day);
  if (!segment) return '';
  const clippedStart = Math.max(start, segment.start), clippedEnd = Math.min(end, segment.end);
  if (clippedEnd <= clippedStart) return '';
  const top = ((clippedStart - start) / total) * 100;
  const height = ((clippedEnd - clippedStart) / total) * 100;
  const lane = laneLayout.get(index);
  let horizontal = '';
  if (lane && lane.laneCount > 1) {
    const left = (lane.lane / lane.laneCount) * 100;
    const right = ((lane.laneCount - lane.lane - 1) / lane.laneCount) * 100;
    const leftValue = lane.lane > 0 ? `calc(${left}% + 2px)` : '0';
    const rightValue = lane.lane < lane.laneCount - 1 ? `calc(${right}% + 2px)` : '0';
    horizontal = `;left:${leftValue};right:${rightValue};z-index:${lane.lane + 1}`;
  }
  return `<div class="time-timeline__usage" style="top:${top}%;height:${height}%${horizontal}" data-time-usage="${escape(usage.sourceId || usage.id)}">${renderUsage(usage, { interactive: true }, usageRenderer)}</div>`;
}).join('');

  const timeline = `<section class="time-timeline" data-time-timeline data-time-from="${escape(minutesToTime(start))}" data-time-to="${escape(minutesToTime(end))}" style="--time-total-minutes:${total}">${slotsMarkup(start, end, { interactive: interactiveSlots, workStart, workEnd })}<div class="time-timeline__usages">${overlays}</div>${nowTrackMarkup(day,start,end)}</section>`;
  return workplaceHeading ? timelineColumnsFrame([workplaceHeading], timeline) : timeline;
}

export function initJournalDayTimeline(root, {
  onSlotClick = () => {},
  onUsageClick = () => {},
  onWorkFieldClick = () => {},
  onWorkplaceClock = () => {},
} = {}) {
  root.querySelectorAll('[data-journal-column-clock]').forEach(button=>button.addEventListener('click',()=>{
    const workplaceId=button.dataset.journalColumnClock;
    if(workplaceId)onWorkplaceClock({workplaceId,anchor:button});
  }));
  root.querySelectorAll('[data-journal-work-field]').forEach((field) => {
    const open = () => {
      const workplaceId = String(field.dataset.journalWorkField || '');
      if (workplaceId) onWorkFieldClick({ workplaceId });
    };
    field.addEventListener('click', open);
    field.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      event.preventDefault();
      open();
    });
  });

  root.querySelectorAll('[data-time-slot-from]').forEach((slot) => slot.addEventListener('click', () => {
    onSlotClick({
      from: slot.dataset.timeSlotFrom || '',
      to: slot.dataset.timeSlotTo || '',
      workplaceId: slot.dataset.timeSlotWorkplace || '',
    });
  }));

  // One event owner per Time usage. The wrapper is the hit target in both
  // single and aggregate Day; the inner button remains its accessible UI.
  root.querySelectorAll('[data-time-usage]').forEach((node) => node.addEventListener('click', (event) => {
    event.stopPropagation();
    const usageId = String(node.dataset.timeUsage || '');
    if (usageId) onUsageClick({ usageId });
  }));
  return bindCurrentTime(root);
}
