const amount = value => Math.round(Math.max(0, Number(value) || 0) * 100) / 100;
const GRANTED = { articleId: 'system-deposit-benefit-granted', articleName: 'Предоставление выгоды по депозиту' };
const REVERSED = { articleId: 'system-deposit-benefit-reversed', articleName: 'Аннулирование выгоды по депозиту' };

function projection(netAmount, benefitAmount, article) {
  return { netAmount, benefitAmount, grossAmount: amount(netAmount + benefitAmount), ...article };
}

export function planDepositDiscountPayment(input) {
  if (!input.sourcePresent || input.programType !== 'deposit') return null;
  const netAmount = amount(input.netAmount);
  const total = amount(input.settlementTotal);
  const benefit = amount(input.discountTotal);
  if (!total || !netAmount || !benefit) return null;
  const before = Math.min(total, amount(input.paidBefore));
  const after = Math.min(total, amount(before + netAmount));
  const benefitAmount = amount(amount(benefit * after / total) - amount(benefit * before / total));
  return { source: 'original', ...projection(netAmount, benefitAmount, GRANTED) };
}

export function planDepositDiscountRefund(input) {
  const saved = input.saved;
  const original = saved?.sourcePresent
    ? { source: 'saved', netAmount: amount(saved.netAmount), benefitAmount: amount(saved.benefitAmount) }
    : planDepositDiscountPayment(input.original ?? {});
  if (!original?.netAmount) return null;
  const before = Math.min(original.netAmount, amount(input.refundedBefore));
  const netAmount = Math.min(amount(input.netAmount), amount(original.netAmount - before));
  if (!netAmount) return null;
  const after = amount(before + netAmount);
  const benefitAmount = amount(amount(original.benefitAmount * after / original.netAmount)
    - amount(original.benefitAmount * before / original.netAmount));
  return { source: original.source, ...projection(netAmount, benefitAmount, REVERSED) };
}
