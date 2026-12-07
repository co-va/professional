import { splitCashByComponent } from './cash-component-plan.mjs';

// Financial rules for the specialist. These planners only calculate a result;
// they do not have a database client, user identity, or payment credentials.
const record = value => value && typeof value === 'object' && !Array.isArray(value) ? value : {};
const rows = value => Array.isArray(value) ? value : [];
const text = value => String(value ?? '').trim();
const number = value => {
  const result = Number(String(value ?? '').replace(',', '.'));
  return Number.isFinite(result) ? result : 0;
};
const money = value => Math.round(Math.max(0, number(value)) * 100) / 100;
const total = (list, select) => money(list.reduce((sum, item) => sum + select(item), 0));

function depositAllocation(value) {
  const row = record(value);
  const amount = money(row.amount);
  const principalAmount = row.principalAmount == null
    ? money(amount - money(row.benefitAmount)) : money(row.principalAmount);
  const benefitAmount = row.benefitAmount == null
    ? money(amount - money(row.principalAmount ?? amount)) : money(row.benefitAmount);
  return { depositId: text(row.depositId ?? row.sourceId ?? row.id), amount, principalAmount, benefitAmount };
}

function deposits(value) {
  return rows(value).map(depositAllocation).filter(entry => entry.depositId && entry.amount > 0);
}

export function planPaymentFunding(value) {
  const input = record(value);
  const allocations = rows(input.allocations).map(value => {
    const row = record(value);
    return { walletId: text(row.walletId), amount: money(row.amount) };
  }).filter(entry => entry.walletId && entry.amount > 0);
  const depositAllocations = deposits(input.depositAllocations);
  const personalAccountAmount = money(input.personalAccountAmount);
  if (!allocations.length && !depositAllocations.length && personalAccountAmount <= 0) {
    throw new Error('Не выбран источник оплаты');
  }
  if (personalAccountAmount > 0 && input.hasAccountOwner !== true) {
    throw new Error('Для Личного счёта выберите человека');
  }
  const cashAllocated = total(allocations, entry => entry.amount);
  const depositAllocated = total(depositAllocations, entry => entry.amount);
  const tips = Math.min(cashAllocated, money(input.tips));
  const cashServiceAmount = money(cashAllocated - tips);
  const serviceAmount = money(input.serviceAmount ?? money(cashServiceAmount + depositAllocated + personalAccountAmount));
  if ((serviceAmount <= 0 && tips <= 0) ||
      money(serviceAmount + tips) !== money(cashAllocated + depositAllocated + personalAccountAmount)) {
    throw new Error('Сумма оплаты не совпадает с распределением по источникам');
  }
  return { allocations, depositAllocations, personalAccountAmount, cashAllocated, depositAllocated, tips, cashServiceAmount, serviceAmount };
}

export function planPaymentRefund(value) {
  const input = record(value);
  const payment = record(input.payment);
  const refunds = rows(input.priorRefunds).map(record);
  const tipsRemaining = money(number(payment.tips) - total(refunds, refund => money(refund.tips)));
  const serviceRemaining = money(number(payment.serviceAmount) - total(refunds, refund => money(refund.serviceAmount)));
  const remaining = money(tipsRemaining + serviceRemaining);
  if (remaining <= 0.009) throw new Error(input.correction === true
    ? 'Некорректная сумма возврата' : 'Оплата уже возвращена полностью');
  const requested = Math.min(remaining, money(input.amount ?? remaining));
  if (requested <= 0) throw new Error('Некорректная сумма возврата');
  const serviceAmount = Math.min(requested, serviceRemaining);
  const tips = Math.min(money(requested - serviceAmount), tipsRemaining);

  const alreadyRestored = new Map();
  for (const refund of refunds) {
    for (const entry of deposits(refund.depositAllocations)) {
      const previous = alreadyRestored.get(entry.depositId) ?? { principalAmount: 0, benefitAmount: 0 };
      alreadyRestored.set(entry.depositId, {
        principalAmount: money(previous.principalAmount + entry.principalAmount),
        benefitAmount: money(previous.benefitAmount + entry.benefitAmount),
      });
    }
  }

  let sourceLeft = serviceAmount;
  const restoredDeposits = [];
  for (const original of deposits(payment.depositAllocations)) {
    const previous = alreadyRestored.get(original.depositId) ?? { principalAmount: 0, benefitAmount: 0 };
    const principalAvailable = money(original.principalAmount - previous.principalAmount);
    const benefitAvailable = money(original.benefitAmount - previous.benefitAmount);
    const amount = Math.min(sourceLeft, money(principalAvailable + benefitAvailable));
    const principalAmount = Math.min(amount, principalAvailable);
    const benefitAmount = Math.min(money(amount - principalAmount), benefitAvailable);
    if (amount > 0) restoredDeposits.push({ depositId: original.depositId, amount, principalAmount, benefitAmount });
    sourceLeft = money(sourceLeft - amount);
    if (sourceLeft <= 0.009) break;
  }

  const accountAvailable = money(money(payment.personalAccountAmount) -
    total(refunds, refund => money(refund.personalAccountRestored)));
  const personalAccountRestored = Math.min(sourceLeft, accountAvailable);
  const cashServiceAmount = money(sourceLeft - personalAccountRestored);
  const cashRefund = money(cashServiceAmount + tips);
  if (cashRefund > 0.009 && input.hasRefundWallet !== true) {
    throw new Error('Не выбран кошелёк возврата');
  }
  return { serviceAmount, tips, restoredDeposits, personalAccountRestored, cashServiceAmount, cashRefund };
}


// Imported documents describe historical facts, not a new register payment.
// Keep their explicit services/tips components and their historic wallet order.
export function planImportedFinance(value) {
  const tips = money(value.tips);
  if (value.mode === 'refund') {
    const total = money(value.total);
    if (total <= 0 || tips > total) throw new Error('Проверьте сумму возврата и чаевые');
    const serviceAmount = money(total - tips), paid = record(value.payment), prior = rows(value.priorRefunds);
    const refundedService = money(prior.reduce((sum,row) => sum + money(row.serviceAmount), 0));
    const refundedTips = money(prior.reduce((sum,row) => sum + money(row.tips), 0));
    if (serviceAmount - money(number(paid.serviceAmount) - refundedService) > 0.009 ||
      tips - money(number(paid.tips) - refundedTips) > 0.009)
      throw new Error('Сумма возврата превышает не возвращённую часть оплаты');
    return { total,tips,serviceAmount,entries:[] };
  }
  const total = Number(value.total);
  if (!Number.isFinite(total) || total <= 0) throw new Error('Сумма имеет неверный формат');
  if (tips > total || value.fromDeposit && tips > 0) throw new Error('Чаевые превышают сумму оплаты');
  const serviceAmount = money(total - tips);
  if (value.fromDeposit) return { total,tips,serviceAmount,entries:[] };
  const allocations = rows(value.allocations).map(item=>({walletId:item.walletId,amount:money(item.amount),systemCash:false}));
  if (allocations.some(item=>item.amount<=0)) throw new Error('Сумма по кошельку должна быть больше нуля');
  if (Math.abs(money(allocations.reduce((sum,item)=>sum+item.amount,0))-total)>0.009)
    throw new Error('Сумма по кошелькам не совпадает с общей суммой оплаты');
  const split = splitCashByComponent(allocations,serviceAmount,tips);
  if (!split) throw new Error('Сумма по кошелькам не совпадает с общей суммой оплаты');
  const entries = [...split.filter(item=>item.component==='service'),...split.filter(item=>item.component==='tips').reverse()]
    .map(({walletId,amount,component})=>({walletId,amount,component}));
  return { total,tips,serviceAmount,entries };
}
