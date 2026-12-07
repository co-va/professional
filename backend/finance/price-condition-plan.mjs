import { clampPricePercent, resolvePriceConditionSources } from '../../core/loyalty/price-condition.js';

import { depositHasEnded, depositTermIncludes } from './deposit-lifecycle-plan.mjs';

const isoDay = /^\d{4}-\d{2}-\d{2}$/;

function visitCanUseDeposit(row, visitDay, today) {
  const funded = String(row.fundedDay ?? '');
  const end = String(row.endDay ?? '');
  const historical = visitDay < today;
  if (row.state !== 'active' && !(row.state === 'expired' && historical && depositHasEnded(end, today))) return false;
  if (funded && funded > visitDay) return false;
  return depositTermIncludes(row.termMode, row.startDay, end, visitDay);
}

export function planFinancePriceCondition({ mode, visitDay, today, deposits = [], extra = [], personal = null }) {
  if (!isoDay.test(visitDay) || !isoDay.test(today)) throw new Error('Некорректная дата визита');
  const none = { percent: 0, selected: null, candidates: [], conflict: false, unavailable: false };
  if (mode === 'other') return none;
  const rows = deposits.filter(row => visitCanUseDeposit(row, visitDay, today));
  if (mode === 'selected' && deposits.length && !rows.length) return { ...none, unavailable: true };
  const eligible = rows.filter(row => row.benefitType === 'discount')
    .map(row => ({ ref: row.ref, percent: clampPricePercent(row.percent) }));
  if (mode === 'automatic') eligible.push(...extra);
  if (mode === 'account' && personal) {
    // All historical instances count: when a deposit ends, the old manual
    // percentage must not silently return. An explicit newer manual grant can.
    const superseded = deposits.some(row => !Number.isSafeInteger(personal.assignedAt)
      || !Number.isSafeInteger(row.fundedAt) || row.fundedAt >= personal.assignedAt);
    if (!superseded) eligible.unshift({ ref: personal.ref, percent: clampPricePercent(personal.percent) });
  }
  const decided = resolvePriceConditionSources(eligible);
  return {
    percent: decided.percent, selected: decided.source?.ref ?? null, conflict: decided.conflict,
    candidates: decided.sources.map(({ ref, percent }) => ({ ref, percent })), unavailable: false,
  };
}
