const number = value => {
  const num = Number(String(value ?? '').replace(',', '.'));
  return Number.isFinite(num) ? num : 0;
};
const money = value => Math.round(Math.max(0, number(value)) * 100) / 100;
const percent = value => Math.max(0, Math.min(100, Math.round(number(value == null || value === '' ? 100 : value) * 100) / 100));

export function remainingPersonalAccountLimit({ balance, spendLimitPercent, planTotal, alreadyUsed, due }) {
  const fullLimit = money(money(planTotal) * percent(spendLimitPercent) / 100);
  return Math.min(money(balance), money(fullLimit - money(alreadyUsed)), money(due));
}

export function planSettlementExecution(facts) {
  const timing = facts.timing || '';
  if (timing && !['prepayment','settlement'].includes(timing)) throw new Error('Некорректный вид оплаты');
  const occurredAt = Number(facts.occurredAt);
  const now = Number(facts.now);
  if (timing && occurredAt > now + 60_000) throw new Error('Дата фактической оплаты не может быть в будущем');
  const prepayment = timing === 'prepayment';
  if (prepayment && (!facts.record || money(facts.tips) > 0 || money(facts.depositAllocated) > 0 ||
    money(facts.personalAccountAmount) > 0 || facts.finalizeDebt)) {
    throw new Error('Предоплата записи принимается в кошелёк без чаевых, списания лояльности и оформления долга');
  }
  if (facts.record && timing) {
    if (!Number.isSafeInteger(facts.visitStart)) throw new Error('Не определено время визита');
    if (prepayment && occurredAt >= facts.visitStart) throw new Error('Предоплата проводится до начала визита');
    if (!prepayment && occurredAt < facts.visitStart) throw new Error('До начала визита оформите предоплату');
    if (prepayment && facts.recordUnavailable) throw new Error('Предоплата недоступна для завершённой или отменённой записи');
  }
  const planTotal = money(facts.planTotal);
  if (facts.requirePositivePlan && planTotal <= 0) throw new Error('У оплаты отсутствует сумма к оплате');
  const due = money(planTotal - money(facts.paid));
  const serviceAmount = money(facts.serviceAmount);
  if (serviceAmount > due + 0.009) throw new Error('Оплата превышает остаток к оплате');
  if (prepayment && (serviceAmount >= due - 0.009 || facts.containsProducts || facts.conditionalDepositBenefit)) {
    throw new Error('Предоплата должна быть частичной оплатой услуг без условной выгоды по депозиту');
  }
  const accountAmount = money(facts.personalAccountAmount);
  if (accountAmount > 0) {
    const allowed = remainingPersonalAccountLimit({ ...facts, planTotal, due });
    if (accountAmount > allowed + 0.009) {
      throw new Error(`С Личного счёта для этой операции доступно не более ${allowed}`);
    }
  }
  const remainingDue = money(due - serviceAmount);
  const day = value => new Date(value).toISOString().slice(0, 10);
  const historicalRecordPayment = Boolean(facts.record && facts.visitDay && facts.visitDay < day(now) && day(occurredAt) < day(now));
  return { prepayment, historicalRecordPayment, remainingDue, fullyPaid: remainingDue <= 0.009 };
}

export function planPersonalAccountRefund(facts) {
  const original = money(facts.original);
  if (!original) throw new Error('Эта оплата не использовала Личный счёт');
  const remaining = money(original - money(facts.restored));
  const amount = Math.min(remaining, money(facts.requested ?? remaining));
  if (amount <= 0) throw new Error('Оплата уже возвращена полностью');
  return { amount };
}
