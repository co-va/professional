import { button } from '../ui/buttons/index.js';
import { modal, mountModal, openNotice } from '../ui/modals/index.js';
import { escapeHtml } from '../ui/utils/escape-html.js';
import { openRecordCreationOwner } from '../ui/record/creation-flow.js';
import { timeSlots } from '../ui/time/index.js';
import { getTimeGridMinuteState } from '../core/time/grid.js';
import { minutesToTime, timeToMinutes } from '../core/time/math.js';

// Tapping the time field enters Record only. Other entities have their own menu entry.
export function openJournalCreation({
  date = '',
  workplaceId = '',
  timeHint = '',
  timeGrid = null,
  surfaceRoot = null,
  bodyRoot = null,
  onCreated = () => {},
  onCancel = () => {},
} = {}) {
  if (!timeGrid) return null;
  const owner = openRecordCreationOwner({
    onCancel,
    surfaceRoot,
    bodyRoot,
    shellTitle: 'Запись',
  });
  if (!owner) return null;

  let selectedTime = '';
  let requestVersion = 0;

  const tappedMinute = timeToMinutes(timeHint);
  const hour = Math.floor((tappedMinute ?? 0) / 60) * 60;
  // A tap on a partial slot must preserve its exact minute. The regular
  // :00/:30 chooser remains unchanged for standard half-hour slots.
  const halfHour = hour + 30;
  const choiceMinutes = tappedMinute != null
    && tappedMinute !== hour
    && tappedMinute !== halfHour
    ? [tappedMinute, Math.ceil(tappedMinute / 30) * 30]
    : [hour, halfHour];
  const timeChoices = [...new Set(choiceMinutes)]
    .map((minute) => minutesToTime(minute))
    .filter(Boolean)
    .map((value) => {
      const availability = getTimeGridMinuteState(timeGrid, value);
      return {
        value,
        label: value,
        available: availability.state === 'free',
        occupied: availability.state === 'occupied',
        state: availability.state,
      };
    });

  const returnToChoices = () => {
    // Discard the previous entity and invalidate any unfinished lazy import.
    ++requestVersion;
    selectedTime = '';
    showTimeChoices();
    return true;
  };

  const showTimeChoices = () => {
    owner.setBackHandler?.(() => {
      owner.close?.();
      return true;
    });
    owner.setShellHeader('');
    const view = owner.render({
      step: 'time',
      body: `<div class="record-screen record-screen--time">${timeSlots({
        values: timeChoices,
        data: 'data-journal-start-time',
        selected: '',
        ariaLabel: 'Уточните время',
      })}</div>`,
    });
    view?.body?.querySelectorAll('[data-journal-start-time]:not(:disabled)').forEach((node) => {
      node.addEventListener('click', () => {
        const from = String(node.dataset.journalStartTime || '');
        if (getTimeGridMinuteState(timeGrid, from).state !== 'free') return;
        selectedTime = from;
        const version = ++requestVersion;
        void beginRecord(version);
      });
    });
  };

  async function beginRecord(version) {
    if (!owner.isOpen?.() || version !== requestVersion || !selectedTime) return;
    owner.setShellHeader('');
    owner.setBackHandler?.(returnToChoices);
    owner.render({
      step: 'procedures',
      title: 'Выбор услуг',
      body: '<div class="muted">Загружаем текущие услуги…</div>',
    });
    try {
      const [{ openRecords }, { loadRecordCreationOperationalState }, { hasCurrentProceduresSnapshot }] = await Promise.all([
        import('../core/records/records.js'),
        import('../core/runtime/operational-state.js'),
        import('../core/service/procedures/data.js'),
      ]);
      if (!owner.isOpen?.() || version !== requestVersion) return;
      // The Journal and server sync may already have hydrated the procedures owner.
      // A failed duplicate request must never block an existing usable catalog.
      if (!hasCurrentProceduresSnapshot()) await loadRecordCreationOperationalState();
      if (!owner.isOpen?.() || version !== requestVersion) return;
      openRecords({
        context: 'journal',
        date,
        workplaceId,
        timeHint: selectedTime,
        journalTimeConfirmed: true,
        professionalActions: true,
        creationOwner: owner,
        stepBack: true,
        onBackFromStart: returnToChoices,
        onCreated: (...args) => window.setTimeout(() => onCreated(...args), 0),
      });
    } catch (error) {
      if (!owner.isOpen?.() || version !== requestVersion) return;
      // Keep the selected time and the same Q. No extra S-modal or duplicate chooser.
      const { escapeHtml } = await import('../ui/utils/escape-html.js');
      if (!owner.isOpen?.() || version !== requestVersion) return;
      const view = owner.render({
        step: 'procedures',
        title: 'Выбор услуг',
        body: `<p role="alert">${escapeHtml(String(error?.message || 'Не удалось загрузить рабочие данные'))}</p>`,
        action: { label: 'Повторить', data: 'data-record-retry-load' },
      });
      view?.action?.addEventListener('click', () => {
        const nextVersion = ++requestVersion;
        void beginRecord(nextVersion);
      });
    }
  }

  showTimeChoices();
  return owner;
}


// Reuse the established anchored action-card presentation, without a new selector.
export function openJournalActionMenu(anchor, {items = [], title = 'Действия'} = {}) {
  if (!anchor?.isConnected) return null;
  const content = '<div class="people-action-menu">'+items.map(item=>button(escapeHtml(item.label),{
    variant:'secondary',data:'data-journal-create-action="'+escapeHtml(item.id)+'"'+(item.disabled?' title="'+escapeHtml(item.reason||'Недоступно')+'"':''),
    disabled:Boolean(item.disabled),aria:item.label,
  })).join('')+'</div>';
  const layer=mountModal(anchor,modal(content,{title,variant:'x',xRole:'action',surface:'app',className:'people-action-popup journal-create-popup'}));
  if(!layer)return null;
  layer.querySelectorAll('[data-journal-create-action]').forEach(control=>control.addEventListener('click',()=>{
    const item=items.find(value=>value.id===control.dataset.journalCreateAction);
    if(!item||item.disabled)return;
    layer.v2Close?.();
    item.onSelect?.();
  }));
  return layer;
}

export async function openJournalAuxiliary({mode,date,workplaceId='',timeHint='',onCreated=()=>{},onCancel=()=>{}}={}) {
  if(mode!=='note'&&mode!=='event')return null;
  const title=mode==='note'?'Заметка':'Событие';
  const owner=openRecordCreationOwner({shellTitle:title,onCancel});
  if(!owner)return null;
  owner.setShellHeader('<div class="record-creation-step-title">'+title+'</div>');
  owner.render({step:mode,title:false,body:''});
  try {
    if(mode==='note'){
      const {createJournalNoteFlow}=await import('./note-create.js');
      if(owner.isOpen?.())createJournalNoteFlow({owner,date,onCreated});
    }else{
      const {createJournalEventFlow}=await import('./event-create.js');
      if(owner.isOpen?.())createJournalEventFlow({owner,date,workplaceId,timeHint,onCreated});
    }
  }catch(error){
    if(owner.isOpen?.())owner.close();
    openNotice({title,message:String(error?.message||'Не удалось открыть действие.')});
  }
  return owner;
}

export async function openJournalRecordAction({date='',workplaceId='',onCreated=()=>{},onCancel=()=>{}}={}) {
  const owner=openRecordCreationOwner({shellTitle:'Запись',onCancel});
  if(!owner)return null;
  owner.render({step:'procedures',title:'Выбор услуг',body:'<div class="muted">Загружаем текущие услуги…</div>'});
  try{
    const [{openRecords},{loadRecordCreationOperationalState},{hasCurrentProceduresSnapshot}]=await Promise.all([
      import('../core/records/records.js'),import('../core/runtime/operational-state.js'),import('../core/service/procedures/data.js'),
    ]);
    if(!owner.isOpen?.())return null;
    if(!hasCurrentProceduresSnapshot())await loadRecordCreationOperationalState();
    if(!owner.isOpen?.())return null;
    return openRecords({context:'professional',date,workplaceId,creationOwner:owner,professionalActions:true,stepBack:true,onCreated:(...args)=>window.setTimeout(()=>onCreated(...args),0)});
  }catch(error){
    if(owner.isOpen?.())owner.close();
    openNotice({title:'Запись',message:String(error?.message||'Не удалось открыть запись.')});
    return null;
  }
}
