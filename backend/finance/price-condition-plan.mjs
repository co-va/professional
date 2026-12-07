import { clampPricePercent, resolvePriceConditionSources } from '../../core/loyalty/price-condition.js';

import { depositHasEnded } from './deposit-lifecycle-plan.mjs';

const isoDay = /^\d{4}-\d{2}-\d{2}$/;

function visitCanUseDeposit(row, visitDay, today) {
  const funded = String(row.fundedDay ?? '');
  const start = String(row.startDay ?? '');
  const end = String(row.endDay ?? '');
  const historical = visitDay < today;
  if (row.state !== 'active' && !(row.state === 'expired' && historical && depositHasEnded(end, today))) return false;
  if (funded && funded > visitDay) return false;
  if (!['dated', 'fixed'].includes(row.termMode)) return true;
  return isoDay.test(end) && (!isoDay.test(start) || visitDay >= start) && visitDay <= end;
}

export function planFinancePriceCondition({ mode, visitDay, today, deposits = [], extra = [] }) {
  if (!isoDay.test(visitDay) || !isoDay.test(today)) throw new Error('Некорректная дата визита');
  const none = { percent: 0, selected: null, candidates: [], conflict: false, unavailable: false };
  if (mode === 'other') return none;
  const rows = deposits.filter(row => visitCanUseDeposit(row, visitDay, today));
  if (mode === 'selected' && deposits.length && !rows.length) return { ...none, unavailable: true };
  const eligible = rows.filter(row => row.benefitType === 'discount')
    .map(row => ({ ref: row.ref, percent: clampPricePercent(row.percent) }));
  if (mode === 'automatic') eligible.push(...extra);
  const decided = resolvePriceConditionSources(eligible);
  return {
    percent: decided.percent, selected: decided.source?.ref ?? null, conflict: decided.conflict,
    candidates: decided.sources.map(({ ref, percent }) => ({ ref, percent })), unavailable: false,
  };
}
