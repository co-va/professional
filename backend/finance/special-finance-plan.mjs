import { SPECIAL_FINANCE_ACTIONS } from '../../core/finance/dds/special-finance-actions.js';
import { financialMoney } from '../../core/finance/rules.js';

const cashDirections = {
  'loan-received':'IN','loan-repayment':'OUT','investment-received':'IN','investment-return':'OUT',
  'investment-income-payment':'OUT','investment-contribution':'OUT','investment-capital-return':'IN','investment-income':'IN',
  'investment-expense':'OUT',
};

export function planSpecialFinance(input) {
  const action = SPECIAL_FINANCE_ACTIONS.find(row => row.kind === input.kind && !row.nonCash);
  if (!action) throw new Error(input.correction === true
    ? 'Для этой операции корректировка недоступна' : 'Неизвестный вид финансовой операции');
  const amount = financialMoney(input.amount);
  if (!amount) throw new Error('Введите сумму операции');
  if (action.transfer) {
    if (!input.fromPresent || !input.toPresent) throw new Error('Выберите оба кошелька');
    if (input.sameWallet) throw new Error('Для перевода нужны разные кошельки');
    return { kind:'transfer', systemKey:'TRANSFER', amount, entries:[
      { side:'from', direction:'OUT', economicType:'TRANSFER', component:'transfer-out' },
      { side:'to', direction:'IN', economicType:'TRANSFER', component:'transfer-in' },
    ] };
  }
  if (!input.walletPresent) throw new Error('Выберите кошелёк');
  if (input.role != null && action.entityType === 'investment' && !action.roles?.includes(input.role)) {
    throw new Error('Операция не соответствует роли инвестиции');
  }
  const systemKey = action.kind.replaceAll('-','_').toUpperCase();
  return { kind:action.kind, entityType:action.entityType, systemKey, economicType:systemKey, direction:cashDirections[action.kind], amount };
}
