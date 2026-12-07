import { clampPricePercent } from '../../core/loyalty/price-condition.js';

const isoDay = /^\d{4}-\d{2}-\d{2}$/;
const amount = value => {
  const num = Number(String(value ?? '').replace(',', '.'));
  return Math.round((Number.isFinite(num) ? Math.max(0, num) : 0) * 100) / 100;
};

export function depositHasEnded(endDay, today) {
  return isoDay.test(endDay ?? '') && endDay < today;
}

export function depositTermIncludes(termMode, startDay, endDay, day) {
  if (!['dated','fixed'].includes(termMode)) return true;
  return isoDay.test(endDay ?? '') && (!isoDay.test(startDay ?? '') || day >= startDay) && day <= endDay;
}

export function planDepositExpiry({ today, deposits = [] }) {
  if (!isoDay.test(today ?? '')) throw new Error('Некорректная дата срока депозита');
  return {
    expired: deposits.filter(row => row.state === 'active' &&
      ['dated','fixed'].includes(row.termMode) && depositHasEnded(row.endDay, today))
      .map(row => row.ref),
  };
}

export function planDepositOpening({ initialAmount, benefitType, benefitValue }) {
  const principalBalance = amount(initialAmount);
  const benefitBalance = benefitType === 'accrual' ? amount(principalBalance * clampPricePercent(benefitValue) / 100) : 0;
  return { initialAmount: principalBalance, principalBalance, benefitBalance, balance: amount(principalBalance + benefitBalance) };
}

const signed = value => Math.round(value * 100) / 100;
const benefitRate = row => row.benefitType === 'accrual' ? clampPricePercent(row.benefitValue) : 0;
const usedMessage = 'Это внесение уже частично использовано. Для полной отмены удалите карту целиком.';
function checkTarget(row, next) {
  const target = amount(row.target);
  const fixed = row.amountMode === 'fixed' || (!row.amountMode && target > 0);
  if (fixed && target > 0 && next > target + 0.009) {
    throw new Error(`По этой программе можно внести не более ${target}`);
  }
}

export function planDepositFunding({ mode, row, contribution, previous, count, occurredAt, now }) {
  const initial = amount(row.initialAmount), principal = amount(row.principalBalance);
  const benefit = amount(row.benefitBalance), balance = amount(row.balance);
  if (mode === 'add') {
    const value = amount(contribution);
    if (!value) throw new Error('Введите сумму пополнения');
    const activeAt = depositTermIncludes(row.termMode,row.startDay,row.endDay,new Date(occurredAt).toISOString().slice(0,10));
    const historical = row.state === 'expired' && occurredAt < now && activeAt && occurredAt >= row.fundedAt;
    if ((!historical && row.state !== 'active') || !activeAt) {
      throw new Error('Этот депозит нельзя пополнить на указанную дату');
    }
    const next = amount(initial + value);
    checkTarget(row, next);
    if (historical) return { initialAmount: next };
    const accrued = amount(value * benefitRate(row) / 100);
    return { initialAmount: next, principalBalance: amount(principal + value),
      benefitBalance: amount(benefit + accrued), balance: amount(balance + value + accrued), status: 'active' };
  }

  if (mode !== 'correct' && mode !== 'remove') throw new Error('Некорректная операция пополнения');
  if (mode === 'remove' && count <= 1) throw new Error('Последнее внесение удаляется вместе с картой депозита');
  const next = amount(contribution);
  if (mode === 'correct' && !next) throw new Error('Введите сумму внесения');
  const old = amount(previous);
  const delta = mode === 'correct' ? signed(next - old) : -old;
  const bonusDelta = mode === 'correct' ? signed(delta * benefitRate(row) / 100) : -amount(old * benefitRate(row) / 100);
  const funded = signed(initial + delta), nextPrincipal = signed(principal + delta);
  const nextBenefit = signed(benefit + bonusDelta), nextBalance = signed(balance + delta + bonusDelta);
  if ((mode === 'correct' && funded <= 0) || nextPrincipal < -0.009 || nextBenefit < -0.009 || nextBalance < -0.009) {
    throw new Error(usedMessage);
  }
  if (mode === 'correct') checkTarget(row, funded);
  return { initialAmount: amount(funded), principalBalance: amount(nextPrincipal),
    benefitBalance: amount(nextBenefit), balance: amount(nextBalance) };
}
