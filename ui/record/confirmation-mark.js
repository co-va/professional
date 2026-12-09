import { recordAppointmentTime } from '../../core/record/state.js';

export function recordConfirmationMark(record, { timeZone = '', now = Date.now() } = {}) {
  if (record?.confirmed !== true || record.status === 'cancelled' || record.completed === true
    || record.attendance === 'no-show' || record.attendance === 'arrived') return null;
  const expiresAt = recordAppointmentTime(record, 'from', timeZone);
  return expiresAt > now ? { label: 'Запись подтверждена', symbol: '✓', expiresAt } : null;
}
