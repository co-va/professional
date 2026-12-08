import {
  field,
  select,
  textareaField,
} from '../ui/ui.js';
import { initJournalScheduleFields, journalScheduleFields, readJournalColor } from './schedule-fields.js';
import { NOTE_DEFAULT_COLOR } from '../core/note/index.js';
import {
  noteContextWithTarget,
  noteTargetOptions,
  noteTargetValue,
  parseNoteTargetValue,
} from './note-target.js';

export function professionalNoteEditorMarkup(note = {}, {
  includeNote = null,
  formData = 'data-professional-note-editor',
} = {}) {
  return `<form class="form-grid" ${formData}>
    ${journalScheduleFields({ ...note, color: note.color || NOTE_DEFAULT_COLOR }, { allowEmpty: true })}
    ${select({
      label: 'Прикрепить к',
      name: 'target',
      value: noteTargetValue(note),
      options: noteTargetOptions(note.date || note.journalDate, { includeNote }),
      aria: 'Прикрепить заметку',
    })}
    ${field({ label: 'Наименование', name: 'title', value: note.title || '' })}
    ${textareaField({ label: 'Текст', name: 'text', value: note.text || '', rows: 8, placeholder: 'Текст заметки' })}
  </form>`;
}

export function initProfessionalNoteEditor(root) {
  initJournalScheduleFields(root);
}

export function readProfessionalNoteEditor(form, {
  currentContext = { scope: 'professional' },
  fallbackDate = '',
  fallbackColor = NOTE_DEFAULT_COLOR,
} = {}) {
  const data = form ? new FormData(form) : new FormData();
  const target = parseNoteTargetValue(data.get('target'));
  return {
    context: noteContextWithTarget(currentContext, target.targetType, target.targetId),
    date: String(data.get('date') || fallbackDate || '').slice(0, 10),
    from: String(data.get('from') || '').slice(0, 5),
    to: String(data.get('to') || '').slice(0, 5),
    targetType: target.targetType,
    targetId: target.targetId,
    title: String(data.get('title') || '').trim(),
    text: String(data.get('text') || '').trim(),
    color: readJournalColor(data, fallbackColor, form),
  };
}
