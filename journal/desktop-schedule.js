import { WORKPLACES_ICON, WORKING_TIME_ICON } from '../ui/buttons/index.js';
import { ALL_WORKPLACES_ID, button, modal, mountModal } from '../ui/ui.js';
import { bindCalendarHeaderHost } from '../ui/calendar/header-host.js';
import { getWorkplaces } from '../core/workplace-time.js';
import { openJournalWorkplaceDropdown } from './workplace-control.js';
import { renderJournalGraphMode } from './график.js';

export function openDesktopJournalSchedule({ month, workplaceId } = {}) {
  const places = getWorkplaces();
  const valid = id => places.some(item => String(item.key || '') === String(id || ''));
  let selected = valid(workplaceId) ? String(workplaceId) : ALL_WORKPLACES_ID;
  const house = button(WORKPLACES_ICON,{variant:'secondary',className:'desktop-q-action-slot',data:'data-graph-q-workplace data-v2-anchor-width="280" aria-haspopup="dialog"',aria:'Рабочее пространство'});
  const clock = button(WORKING_TIME_ICON,{variant:'secondary',className:'desktop-q-action-slot',data:'data-graph-q-time data-ui-toolbar-picker data-v2-anchor-width="240"',aria:'Рабочее время',disabled:true});
  const body = '<p data-graph-q-workplace-label></p><div data-graph-q-calendar></div>';
  const layer = mountModal(document.body, modal(body, { title:'График', variant:'q', surface:'app', className:'desktop-q-fixed-tools journal-graph-q' }));
  if (!layer) return null;
  const calendar = layer.querySelector('[data-graph-q-calendar]');
  const label = layer.querySelector('[data-graph-q-workplace-label]');
  const header = layer.querySelector('[data-v2-q-header-content]');
  const heading = header?.querySelector('.v2-q-title');
  if (!calendar || !label || !heading) { layer.v2Close?.(); return null; }
  header.insertAdjacentHTML('beforeend', '<div class="desktop-q-toolbar ui-header-actions" data-graph-q-tools>'+house+clock+'<div data-graph-q-action hidden></div></div>'
    + '<div data-desktop-q-secondary-tools data-graph-q-month></div>');
  const releaseMonth = bindCalendarHeaderHost(calendar,header.querySelector('[data-graph-q-month]'));
  const houseButton = header.querySelector('[data-graph-q-workplace]');
  const clockButton = header.querySelector('[data-graph-q-time]');
  let controls = null;
  const syncScope = () => {
    const item = getWorkplaces().find(place=>String(place.key || '')===selected);
    heading.textContent = item?.name ? `График · ${item.name}` : 'График';
    heading.title = heading.textContent;
    label.hidden = Boolean(item);
    label.textContent = item ? '' : 'Выберите рабочее пространство';
    clockButton.disabled = !controls?.canEditTime?.();
  };
  const dispose = renderJournalGraphMode({
    root:layer, calendarRoot:calendar, actionsRoot:header.querySelector('[data-graph-q-action]'),
    month, workplaceId:selected, compactAction:true, requireWorkplace:true,
    onWorkplaceChange:id=>{selected=id;syncScope();},
    onControls:value=>{controls=value;syncScope();},
  });
  houseButton.addEventListener('click',()=>openJournalWorkplaceDropdown(houseButton,{
    mode:'list', includeAggregate:false, workplaces:getWorkplaces(), workplaceId:selected,
    onSelect:id=>controls?.selectWorkplace?.(id),
  }));
  clockButton.addEventListener('click',()=>controls?.openTime?.(clockButton));
  const close=layer.v2Close?.bind(layer);
  if(close) layer.v2Close=()=>{releaseMonth();dispose?.();close();};
  return layer;
}
