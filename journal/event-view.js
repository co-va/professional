import { escapeHtml as esc } from '../ui/utils/escape-html.js';
import { isoDateLabel as dateLabel } from '../ui/utils/date-time.js';
import { actionBlock } from '../ui/page/page.js';
import {
  button,
  field,
  modal,
  mountModal,
  openNotice,
  textareaField,
} from '../ui/ui.js';
import { initJournalScheduleFields, journalScheduleFields, readJournalColor } from './schedule-fields.js';
import { checkTimeAvailability, timeToMinutes } from '../core/time/index.js';
import { createEvent, readEvent, removeEvent, updateEvent } from '../core/event/index.js';
import { getNotesForTarget } from '../core/note/index.js';
import { flushBusinessPersistence } from '../core/business-persistence.js';
import { noteAttachmentStickers } from '../ui/note/index.js';
import { openNoteView } from './note-view.js';



function unavailable(reason = '') {
  if (reason === 'occupied') return 'Это время уже занято.';
  if (reason === 'day-not-working' || reason === 'outside-working-time') return 'Время находится вне рабочего графика.';
  return 'Проверьте время события.';
}

function timeRangeValid(from, to) {
  const start = timeToMinutes(from);
  const end = timeToMinutes(to);
  return start != null && end != null && end > start;
}

export function openEventView(eventOrId, { onClose = () => {}, presentation = 'x' } = {}) {
  const eventId = String(typeof eventOrId === 'object' ? eventOrId?.id : eventOrId || '');
  const readCurrent = () => readEvent(eventId);
  let current = readCurrent();
  if (!current) return null;

  const sidePreview = presentation === 'q';
  const sheetClass = sidePreview ? 'journal-event-detail-q' : 'journal-event-detail-x';
  const layer = mountModal(document.body, modal('<div data-event-view-host></div>', {
    variant: sidePreview ? 'q' : 'x',
    xRole: 'editor',
    surface: 'app',
    title: sidePreview ? current.title || 'Событие' : 'Просмотр события',
    className: sheetClass,
  }));
  if (!layer) return null;
  const sheet = layer.querySelector('.' + sheetClass);

  const originalClose = layer.v2Close?.bind(layer);
  if (originalClose) {
    layer.v2Close = () => {
      if (!layer.isConnected) return;
      originalClose();
      onClose?.();
    };
  }
  const host = () => layer.querySelector('[data-event-view-host]');

  const renderRead = () => {
    current = readCurrent();
    const root = host();
    if (!root || !current) return;
    sheet?.setAttribute('aria-label', 'Просмотр события');
    const heading = sidePreview ? sheet?.querySelector('.v2-q-title') : null;
    if (heading) heading.textContent = current.title || 'Событие';
    const attachedNotes = getNotesForTarget('event', eventId);
    const metaStyle = 'color:var(--text-secondary);font-size:13px;line-height:1.35;font-weight:650;white-space:nowrap';
    root.innerHTML = `<section class="compact-form event-view">
      ${sidePreview ? '' : `<div class="modal-title"><h2>${esc(current.title || 'Событие')}</h2></div>`}
      ${current.description ? `<div class="event-view__description" style="white-space:pre-wrap;overflow-wrap:anywhere;font-size:18px;line-height:1.5">${esc(current.description)}</div>` : ''}
      <div data-event-date-time style="${metaStyle}">${esc(dateLabel(current.date || ''))} ${esc(current.from || '')}–${esc(current.to || '')}</div>
      ${noteAttachmentStickers(attachedNotes)}
    </section>
    ${actionBlock(button('Удалить', { variant: 'danger', data: 'data-event-delete' })
      + button('Изменить', { data: 'data-event-edit' }))}`;

    root.querySelector('[data-event-edit]')?.addEventListener('click', renderEdit);
    root.querySelector('[data-event-delete]')?.addEventListener('click', confirmDelete);
    root.querySelectorAll('[data-note-attachment]').forEach((node) => node.addEventListener('click', () => {
      const noteId = String(node.dataset.noteAttachment || '');
      const note = attachedNotes.find((item) => String(item?.id || '') === noteId);
      if (!note) return;
      openNoteView(note, { onSaved: renderRead, onDeleted: renderRead });
    }));
  };

  const renderEdit = () => {
    current = readCurrent();
    const root = host();
    if (!root || !current) return;
    sheet?.setAttribute('aria-label', 'Редактировать событие');
    root.innerHTML = `<form class="form-grid" data-event-edit-form>
      ${journalScheduleFields({ ...current, color: current.color || '#777A7D' })}
      ${field({ label: 'Наименование', name: 'title', value: current.title, required: true })}
      ${textareaField({ label: 'Описание', name: 'description', value: current.description, rows: 6 })}
      ${actionBlock(button('Отмена', { variant: 'secondary', data: 'data-event-cancel' }) + button('Сохранить', { type: 'submit' }))}
    </form>`;
    initJournalScheduleFields(root);
    root.querySelector('[data-event-cancel]')?.addEventListener('click', renderRead);
    root.querySelector('[data-event-edit-form]')?.addEventListener('submit', async (event) => {
      event.preventDefault();
      const form = event.currentTarget;
      const data = new FormData(form);
      const title = String(data.get('title') || '').trim();
      const date = String(data.get('date') || '').slice(0, 10);
      const from = String(data.get('from') || '').slice(0, 5);
      const to = String(data.get('to') || '').slice(0, 5);
      if (!date) return openNotice({ title: 'Событие', message: 'Выберите дату.' });
      if (!title) return openNotice({ title: 'Событие', message: 'Укажите наименование события.' });
      if (!timeRangeValid(from, to)) return openNotice({ title: 'Событие', message: 'Проверьте время события.' });

      // Changing an event's title/color is not a Time mutation.
      // A later WorkPlan change must not prevent editing those fields.
      let placementChanged = date !== current.date;
      if (from !== current.from || to !== current.to) placementChanged = true;
      if (placementChanged) {
        const availability = checkTimeAvailability({
          date,
          workplaceId: current.workplaceId,
          from,
          to,
          excludeId: eventId,
        });
        if (!availability.ok) return openNotice({ title: 'Событие', message: unavailable(availability.reason) });
      }

      const before = { ...current };
      const patch = {
        title,
        date,
        description: String(data.get('description') || '').trim(),
        from,
        to,
        color: readJournalColor(data, before.color || '#777A7D', form),
      };
      const submit = form.querySelector('[type="submit"]');
      if (submit) submit.disabled = true;
      const updated = updateEvent(eventId, patch);
      if (!updated) {
        if (submit) submit.disabled = false;
        return openNotice({ title: 'Событие', message: 'Не удалось сохранить событие.' });
      }
      try {
        await flushBusinessPersistence();
        renderRead();
      } catch (error) {
        updateEvent(eventId, before);
        openNotice({ title: 'Не удалось сохранить событие', message: String(error?.message || 'Сервер не подтвердил изменения.') });
        if (submit?.isConnected) submit.disabled = false;
      }
    });
  };

  const confirmDelete = () => {
    const snapshot = readCurrent();
    if (!snapshot) return;
    const date = dateLabel(snapshot.date || '');
    const prompt = date ? `Удалить событие от ${date}?` : 'Удалить событие?';
    const confirm = mountModal(document.body, modal(
      `<div class="modal-title"><h2>${esc(prompt)}</h2><p>Событие будет удалено без восстановления.</p></div>${actionBlock(
        button('Удалить', { variant: 'critical', data: 'data-event-delete-confirm' }),
      )}`, { variant: 'x', surface: 'app', title: 'Удалить событие' },
    ));
    confirm?.querySelector('[data-event-delete-confirm]')?.addEventListener('click', async (event) => {
      const submit = event.currentTarget;
      submit.disabled = true;
      if (!removeEvent(eventId)) {
        submit.disabled = false;
        return;
      }
      try {
        await flushBusinessPersistence();
        confirm.v2Close?.();
        layer.v2Close?.();
      } catch (error) {
        createEvent(snapshot);
        openNotice({ title: 'Не удалось удалить событие', message: String(error?.message || 'Сервер не подтвердил удаление.') });
        if (submit.isConnected) submit.disabled = false;
      }
    });
  };

  renderRead();
  return layer;
}
