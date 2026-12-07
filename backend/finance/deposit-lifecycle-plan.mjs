import { clampPricePercent } from '../../core/loyalty/price-condition.js';

const isoDay = /^\d{4}-\d{2}-\d{2}$/;
const amount = value => {
  const num = Number(String(value ?? '').replace(',', '.'));
  return Math.round((Number.isFinite(num) ? Math.max(0, num) : 0) * 100) / 100;
};

export function depositHasEnded(endDay, today) {
  return isoDay.test(endDay ?? '') && endDay < today;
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
