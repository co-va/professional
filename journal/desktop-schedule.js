import { WORKPLACES_ICON, WORKING_TIME_ICON } from '../ui/buttons/index.js';
import { ALL_WORKPLACES_ID, button, modal, mountModal } from '../ui/ui.js';
import { bindCalendarHeaderHost } from '../ui/calendar/header-host.js';
import { openJournalWorkplaceDropdown } from './workplace-control.js';
import { renderJournalGraphMode } from './график.js';
import { renderCalendarWorkplacePager } from './mobile-day-pager.js';

export function openDesktopJournalSchedule({ month, getWorkplaceScope, onVisibility } = {}) {
  let selected = String(getWorkplaceScope().pages[0]?.key || ALL_WORKPLACES_ID);
  const house = button(WORKPLACES_ICON,{variant:'secondary',className:'desktop-q-action-slot',data:'data-graph-q-workplace data-v2-anchor-width="280" aria-haspopup="dialog"',aria:'Рабочее пространство'});
  const clock = button(WORKING_TIME_ICON,{variant:'secondary',className:'desktop-q-action-slot',data:'data-graph-q-time data-ui-toolbar-picker data-v2-anchor-width="240"',aria:'Рабочее время',disabled:true});
  const body = '<div data-v2-body-scrollport><p data-graph-q-workplace-label hidden>Выберите рабочие пространства в домике</p><div data-graph-q-calendar></div></div><div data-journal-calendar-pager-host></div>';
  const layer = mountModal(document.body, modal(body, { title:'График', variant:'q', surface:'app', className:'desktop-q-fixed-tools journal-graph-q' }));
  if (!layer) return null;
  const calendar = layer.querySelector('[data-graph-q-calendar]');
  const label = layer.querySelector('[data-graph-q-workplace-label]');
  const header = layer.querySelector('[data-v2-q-header-content]');
  const pager = layer.querySelector('[data-journal-calendar-pager-host]');
  if (!calendar || !label || !header) { layer.v2Close?.(); return null; }
  header.insertAdjacentHTML('beforeend', '<div class="desktop-q-toolbar ui-header-actions" data-graph-q-tools>'+house+clock+'<div data-graph-q-action hidden></div></div>'
    + '<div data-desktop-q-secondary-tools data-graph-q-month></div>');
  const releaseMonth = bindCalendarHeaderHost(calendar,header.querySelector('[data-graph-q-month]'));
  const houseButton = header.querySelector('[data-graph-q-workplace]');
  const clockButton = header.querySelector('[data-graph-q-time]');
  let controls = null;
  const syncScope = () => {
    const {pages} = getWorkplaceScope();
    const next = pages.some(place=>String(place.key)===selected) ? selected : String(pages[0]?.key || ALL_WORKPLACES_ID);
    if (controls && next!==selected) {
      controls.selectWorkplace(next);
      return;
    }
    label.hidden = pages.length>0;
    clockButton.disabled = !controls?.canEditTime?.();
    renderCalendarWorkplacePager(pager,pages,selected,id=>controls?.selectWorkplace?.(id),{graph:true});
  };
  const dispose = renderJournalGraphMode({
    root:layer, calendarRoot:calendar, actionsRoot:header.querySelector('[data-graph-q-action]'),
    month, workplaceId:selected, compactAction:true, requireWorkplace:true,
    onWorkplaceChange:id=>{selected=id;syncScope();},
    onControls:value=>{controls=value;syncScope();},
  });
  houseButton.addEventListener('click',()=>openJournalWorkplaceDropdown(houseButton,{
    ...getWorkplaceScope(), mode:'columns', includeAggregate:false,
    onVisibility:(id,visible)=>{onVisibility(id,visible);syncScope();},
  }));
  clockButton.addEventListener('click',()=>controls?.openTime?.(clockButton));
  const close=layer.v2Close?.bind(layer);
  if(close) layer.v2Close=()=>{releaseMonth();dispose?.();close();};
  return layer;
}
