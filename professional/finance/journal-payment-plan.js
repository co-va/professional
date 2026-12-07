import { canOpenRecordPrepayment, recordPaymentTiming } from '../../core/finance/prepayment-model.js';

const number = value => Number(value || 0);
const amountChanged = (a,b) => Math.abs(a-b) > 0.009;

export function canAcceptJournalPaymentTips(record,payment,settlement) {
  return Boolean(record?.id&&!payment?.hasPayments&&number(settlement?.serviceTotal)>0.009&&number(settlement?.planTotal)<=0.009);
}

/**
 * Professional owns the visit payment decision. Feed it persisted Record and
 * Finance facts; it neither loads them nor writes an operation. The same rules
 * are used on opening and immediately before submitting a payment.
 */
export function planJournalPayment({ record, settlement, payment, timeZone, now=new Date() }) {
  const timing=recordPaymentTiming(record,timeZone,now);
  const due=number(settlement?.planTotal);
  const paid=number(payment?.paidTotal);
  const total=Math.max(0,due-paid);
  const serviceTotal=number(settlement?.serviceTotal);
  const gratuityOnly=total<=0.009&&serviceTotal>0.009;
  const acceptsTips=canAcceptJournalPaymentTips(record,payment,settlement);
  const prepayment=timing==='prepayment';
  const problem=!timing ? 'missing-time' :
    payment?.fullyPaid&&!acceptsTips ? 'closed' :
    prepayment&&!canOpenRecordPrepayment(record,payment,settlement,timeZone,now) ? 'prepayment-unavailable' : '';
  return {timing,total,gratuityOnly,prepayment,acceptsTips,problem,
    due,pricePercent:number(settlement?.pricePercent),paid,fullyPaid:Boolean(payment?.fullyPaid),
    acceptsInternalMoney:!gratuityOnly&&!prepayment};
}

export function changedJournalPaymentPlan(original,current) {
  if(!current.timing||original.timing!==current.timing)return 'timing';
  if(amountChanged(original.due,current.due)||amountChanged(original.pricePercent,current.pricePercent)||
     amountChanged(original.paid,current.paid)||(current.fullyPaid&&!current.acceptsTips)||
     (current.problem && current.problem!==original.problem))return 'amount';
  return '';
}
