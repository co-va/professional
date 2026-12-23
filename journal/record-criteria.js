import { getRecordEvents, recordActionState, recordVisitState } from '../core/record/index.js';
import { getRecordPaymentState } from '../core/finance/index.js';
import { getIdentityMemberKeys } from '../core/people/data.js';
import { recordPersonDisplay } from '../core/people/presentation.js';
export function journalClientKey(record){const key=String(record.personKey||record.person?.key||record.person?.id||'');const code=recordPersonDisplay(record).uei;return key?'person:'+(getIdentityMemberKeys(key)[0]||key):code?'code:'+code:'';}

export const actionLabels = { booked: 'Записался', rescheduled: 'Перенёс', cancelled: 'Отменил', deleted: 'Удалена' };
export const visitLabels = { expected: 'Ожидает', arrived: 'Пришёл', 'no-show': 'Не пришёл' };
export const paymentLabels = ['Не оплачено', 'Частично', 'Оплачено'];

export function recordCriteria(record, events = getRecordEvents(record.id)) {
  const payment = getRecordPaymentState(record);
  const paymentStatus = payment.fullyPaid ? 'Оплачено' : payment.partiallyPaid ? 'Частично'
    : (!payment.hasPayments && record.historicalPaymentStatus) || 'Не оплачено';
  return {
    action: record.historicalAction === 'Удалена' ? 'deleted' : recordActionState(record, events),
    visit: recordVisitState(record, events),
    payment: paymentStatus,
  };
}
