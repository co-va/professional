const number = value => {
  const num = Number(String(value ?? '').replace(',', '.'));
  return Number.isFinite(num) ? num : 0;
};
const money = value => Math.round(Math.max(0, number(value)) * 100) / 100;

export function planOperationChange(input) {
  switch (input.mode) {
    case 'correct': {
      if (input.source === 'inventory-purchase-order') throw new Error('Оплата заказа изменяется только через заказ');
      if (input.kind === 'cancel' || input.status === 'cancelled') throw new Error('Отменённую операцию корректировать нельзя');
      if (input.related) throw new Error('Операцию со связанными возвратами или отменами сначала нужно привести в исходное состояние');
      if (input.kind === 'payment' && input.depositLinked) {
        throw new Error('Оплату с депозитом нельзя корректировать напрямую. Отмените оплату и проведите её заново.');
      }
      if (input.kind === 'refund' && input.depositLinked) {
        throw new Error('Возврат со списанием депозита нельзя корректировать напрямую. Отмените возврат и проведите его заново.');
      }
      return { accepted:true };
    }
    case 'payment-correction': {
      const due = money(money(input.planTotal) - money(input.otherPaid));
      if (money(input.serviceAmount) > due + 0.009) throw new Error('Оплата превышает остаток к оплате');
      if (input.prepayment && (money(input.tips) > 0 || input.occurredAt > input.now + 60000)) {
        throw new Error('Некорректная дата или сумма предоплаты');
      }
      return { accepted:true, prepayment:Boolean(input.prepayment) };
    }
    case 'cancel': {
      if (input.source === 'inventory-purchase-order') throw new Error('Оплату заказа нельзя отменять отдельно от заказа');
      if (input.status === 'cancelled' && !input.wholeGroup) return { noop:true, includeGroup:false, includeRefunds:false };
      if (['deposit-funding','deposit-withdrawal'].includes(input.kind)) {
        throw new Error('Финансовый факт Депозита отменяется через сам Депозит, чтобы не разрушить его состояние.');
      }
      return { noop:false, includeGroup:input.wholeGroup === true && input.groupPresent === true && input.source === 'manual', includeRefunds:input.kind === 'payment' };
    }
    case 'reverse-entries':
      return { entries: input.entries.map(entry => ({ ref:entry.ref, direction:entry.direction === 'IN' ? 'OUT' : 'IN', economicType:'REVERSAL' })) };
    default: throw new Error('Некорректное изменение операции');
  }
}
