import { colorPicker, datePicker, initColorPickers, initDatePickers, initTimePickers, timePicker } from '../ui/ui.js';

export function journalScheduleFields({ date = '', from = '', to = '', color }, { allowEmpty = false } = {}) {
  return `<div class="journal-color-date-fields">
    ${colorPicker({ name: 'color', value: color, compact: true })}
    ${datePicker({ label: 'Дата', hideLabel: true, placeholder: 'Дата', name: 'date', value: date,
      allowClear: allowEmpty, anchored: true, modalSurface: 'app' })}
  </div>
  <div class="time-range-fields">
    ${timePicker({ label: 'С', name: 'from', value: from, allowEmpty, minuteStep: 1 })}
    ${timePicker({ label: 'До', name: 'to', value: to, allowEmpty, minuteStep: 1 })}
  </div>`;
}

export function initJournalScheduleFields(root) {
  initDatePickers(root);
  initTimePickers(root);
  initColorPickers(root);
  root.querySelectorAll('[data-color-value]').forEach(input => {
    input.addEventListener('change', () => { input.dataset.journalColorChosen = 'true'; }, { once: true });
  });
}

// An unrelated edit must never replace a saved color with a default.
export function readJournalColor(data, previous, form) {
  const input = form?.querySelector('[data-color-value]');
  if (input?.dataset.journalColorChosen !== 'true') return previous;
  const value = String(data.get('color') || '').trim();
  return /^#[0-9A-Fa-f]{6}$/.test(value) ? value : previous;
}
