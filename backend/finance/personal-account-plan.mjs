const number = value => {
  const num = Number(String(value ?? '').replace(',', '.'));
  return Number.isFinite(num) ? num : 0;
};
const money = value => Math.round(Math.max(0, number(value)) * 100) / 100;
const percent = value => Math.max(0, Math.min(100, Math.round(number(value == null || value === '' ? 100 : value) * 100) / 100));
const spendLimit = (chargeTotal, rate) => money(money(chargeTotal) * rate / 100);

export function planPersonalAccount(input) {
  switch (input.mode) {
    case 'availability': {
      const balance = money(input.balance);
      const spendLimitPercent = percent(input.spendLimitPercent);
      return { balance, spendLimitPercent, maxSpend: Math.min(balance, spendLimit(input.chargeTotal, spendLimitPercent)) };
    }
    case 'movement': {
      if (!['IN','OUT'].includes(input.direction)) throw new Error('Некорректное движение Личного счёта');
      const amount = money(input.amount);
      const balance = money(input.balance);
      if (amount <= 0) throw new Error('Сумма должна быть больше нуля');
      if (input.direction === 'OUT') {
        if (amount > balance + 0.009) throw new Error('На Личном счёте недостаточно средств');
        const rate = percent(input.spendLimitPercent);
        if (input.enforceSpendLimit && amount > spendLimit(input.chargeTotal, rate) + 0.009) {
          throw new Error(`С Личного счёта можно оплатить не более ${rate}% этой операции`);
        }
      }
      return { amount, balanceAfter: money(input.direction === 'IN' ? balance + amount : balance - amount) };
    }
    case 'record-debt': {
      const outstandingAmount = money(input.outstandingAmount);
      return { skip: input.hasDebt !== true && outstandingAmount <= 0.009, outstandingAmount,
        originalAmount: Math.max(money(input.originalAmount), outstandingAmount), closed: outstandingAmount <= 0.009 };
    }
    case 'repay-debt': {
      const paid = money(input.amount);
      if (paid <= 0) throw new Error('Сумма погашения должна быть больше нуля');
      const outstanding = money(input.outstandingAmount);
      if (outstanding <= 0.009) throw new Error('Задолженность уже закрыта');
      if (paid > outstanding + 0.009) throw new Error('Платёж превышает задолженность');
      const outstandingAmount = money(outstanding - paid);
      return { outstandingAmount, closed: outstandingAmount <= 0.009 };
    }
    default: throw new Error('Неизвестный расчёт Личного счёта');
  }
}
