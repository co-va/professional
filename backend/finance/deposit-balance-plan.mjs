import { depositHistoricalLedger } from './deposit-net-ledger.mjs';
import { depositHasEnded, depositTermIncludes } from './deposit-lifecycle-plan.mjs';

const day = value => String(value ?? '').slice(0,10);
const money = value => {
  const num=Number(String(value??'').replace(',','.'));
  return Math.round((Number.isFinite(num)?Math.max(0,num):0)*100)/100;
};
function balancePatch(principal, benefit, status) {
  return { principalBalance:principal, benefitBalance:benefit, balance:money(principal+benefit), status };
}
function statusForSpending(principal,benefit,terms) {
  return money(principal+benefit)<=0.009 && terms.benefitType!=='discount' ? 'closed' : 'active';
}
export function planDepositBalanceMovement(input) {
  const { row, allocation = {}, eligibilityDay, paymentDay, today, historical = false } = input;
  const terms = row.terms ?? {};
  const includes = date => depositTermIncludes(terms.termMode,terms.termStartDate,terms.termEndDate,date);
  const principal=money(row.principalBalance),benefit=money(row.benefitBalance);
  const amount=money(allocation.amount);
  const givenPrincipal=money(allocation.principalAmount),givenBenefit=money(allocation.benefitAmount);
  if (input.mode === 'restore') {
    if (row.status==='closed' && input.withdrawalPresent) throw new Error('Депозит расторгнут. Возврат на закрытый депозит недоступен.');
    if (!includes(paymentDay) || row.status==='expired') return { patch:null };
    const principalRestore=Math.min(amount,givenPrincipal);
    const benefitRestore=Math.min(money(amount-principalRestore),givenBenefit);
    return { patch:balancePatch(money(principal+principalRestore),money(benefit+benefitRestore),'active') };
  }
  if (input.mode === 'reconsume') {
    if (row.status!=='active' || !includes(paymentDay)) throw new Error('Депозит больше недоступен');
    if (givenPrincipal>principal+0.009 || givenBenefit>benefit+0.009) {
      throw new Error('Состояние депозита изменилось и не позволяет отменить возврат');
    }
    const p=money(principal-givenPrincipal),b=money(benefit-givenBenefit);
    return { patch:balancePatch(p,b,statusForSpending(p,b,terms)) };
  }
  if (input.mode !== 'consume') throw new Error('Некорректное движение депозита');
  const historicVisit = eligibilityDay < today;
  const funded = date => !row.fundedDay || row.fundedDay <= date;
  const eligible = (row.status==='active' || (row.status==='expired' && historicVisit && depositHasEnded(terms.termEndDate,today)))
    && funded(eligibilityDay) && includes(eligibilityDay);
  const historicalOnly = historical && row.status==='expired' && eligible;
  if (historicalOnly && (!funded(eligibilityDay) || !funded(paymentDay))) {
    throw new Error('Оплата раньше первого внесения депозита невозможна');
  }
  if (!historicalOnly && (row.status!=='active' || !eligible || !funded(paymentDay))) {
    throw new Error('Депозит недоступен для оплаты');
  }
  let split=null;
  if (historicalOnly || historicVisit) {
    split=depositHistoricalLedger(input.operations,row.depositId,terms,new Date(day(eligibilityDay)+'T23:59:59.999Z'),amount).allocation;
    if (!split) throw new Error(historicalOnly?'Не удалось определить списание по депозиту':'Не удалось определить историческое списание');
  }
  if (historicalOnly) return { allocation:split, patch:null, historicalOnly:true };
  const available=money(row.balance);
  if (amount>available+0.009) throw new Error('На депозите недостаточно средств');
  if (split && (split.principalAmount>principal+0.009 || split.benefitAmount>benefit+0.009)) {
    throw new Error('Историческое списание превышает текущий остаток депозита');
  }
  const principalAmount=split?split.principalAmount:Math.min(principal,amount);
  const benefitAmount=split?split.benefitAmount:Math.min(benefit,money(amount-principalAmount));
  const p=money(principal-principalAmount),b=money(benefit-benefitAmount);
  return { allocation:{amount,principalAmount,benefitAmount}, patch:balancePatch(p,b,statusForSpending(p,b,terms)),
    historicalOnly:false, available };
}
