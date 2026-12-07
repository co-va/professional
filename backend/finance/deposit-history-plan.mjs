import { planDepositDiscountPayment, planDepositDiscountRefund } from './deposit-discount-plan.mjs';
import { depositTermIncludes } from './deposit-lifecycle-plan.mjs';

const objectValue = value => value && typeof value === 'object' && !Array.isArray(value) ? value : {};
const text = value => String(value ?? '').trim();
const depositMoney = value => {
  const num = Number(String(value ?? '').replace(',', '.'));
  return Math.round((Number.isFinite(num) ? Math.max(0, num) : 0) * 100) / 100;
};
const depositBenefitMode = terms => text(objectValue(terms).benefitType).toLowerCase();

function originalDiscountFacts(data) {
  const condition = objectValue(data.priceCondition), settlement = objectValue(data.settlement);
  return { sourcePresent: Boolean(text(condition.depositId)), programType: condition.programType,
    settlementTotal: settlement.planTotal, discountTotal: settlement.pricePercentTotal, netAmount: data.serviceAmount };
}

function savedDepositDiscount(dataValue) {
  const data = objectValue(dataValue);
  const saved = objectValue(data.depositDiscount);
  const depositId = text(saved.depositId);
  if (depositId) return { depositId, netAmount: depositMoney(saved.netAmount), benefitAmount: depositMoney(saved.benefitAmount) };
  const proposal = planDepositDiscountPayment(originalDiscountFacts(data));
  return proposal ? { ...proposal, depositId: text(objectValue(data.priceCondition).depositId) } : null;
}

function depositDiscountForRefund(dataValue, netAmount, refundedBefore = 0) {
  const data = objectValue(dataValue), saved = objectValue(data.depositDiscount);
  const proposal = planDepositDiscountRefund({
    saved: { sourcePresent: Boolean(text(saved.depositId)), netAmount: saved.netAmount, benefitAmount: saved.benefitAmount },
    original: originalDiscountFacts(data), netAmount, refundedBefore,
  });
  return proposal;
}

export function depositConditionalBenefit(operations, depositId) {
  const rows = Array.isArray(operations) ? operations.filter(row => row?.status === 'completed') : [];
  const refunds = new Map();
  for (const row of rows) {
    if (row.kind !== 'refund') continue;
    const id = text(row.originalOperationId);
    if (!id) continue;
    refunds.set(id, depositMoney((refunds.get(id) || 0) + depositMoney(objectValue(row.data).serviceAmount)));
  }
  let benefit = 0;
  for (const row of rows) {
    if (row.kind !== 'payment') continue;
    const discount = savedDepositDiscount(row.data);
    if (!discount || discount.depositId !== depositId) continue;
    const reversed = depositDiscountForRefund(row.data, refunds.get(text(row.operationId)) || 0);
    benefit = depositMoney(benefit + Math.max(0, discount.benefitAmount - (reversed?.benefitAmount || 0)));
  }
  return benefit;
}

// Canonical real/benefit view of discount deposits. The existing materialized
// balance and allocations remain the NET spendability contract; the two
// components below are replayed from immutable facts (including old payments).
// Never put conditional benefit movements in the physical wallet ledger.
export function depositDiscountAccounting(operations, depositId) {
  const rows = (Array.isArray(operations) ? operations : []).filter(row => row?.status === 'completed')
    .slice().sort((a,b) => new Date(a.occurredAt || 0).getTime() - new Date(b.occurredAt || 0).getTime()
      || new Date(a.createdAt || 0).getTime() - new Date(b.createdAt || 0).getTime());
  const signed = (v) => Math.round(v * 100) / 100;
  const entries = new Map();
  const returned = new Map();
  const balances=new Map();
  let real=0, bonus=0, creditNet=0, hasFunding=false, complete=true, withdrawn=false;
  for (const row of rows) {
    const data=objectValue(row.data), id=text(row.operationId);
    const own=row.sourceType==='deposit' && text(row.sourceId)===depositId;
    if (row.kind==='deposit-funding' && own) {
      if (withdrawn) complete=false;
      real=signed(real+depositMoney(data.amount ?? data.total)); hasFunding=true;
      if(id)balances.set(id,{realBalance:real,benefitBalance:bonus});
      continue;
    }
    if (row.kind==='deposit-withdrawal' && own) { real=0; bonus=0; withdrawn=true; if(id)balances.set(id,{realBalance:0,benefitBalance:0}); continue; }
    if (!['payment','refund','deposit-import-spend'].includes(row.kind)) continue;
    const allocations=Array.isArray(data.depositAllocations)?data.depositAllocations:[];
    const netAmount=depositMoney(allocations.reduce((sum, raw)=>{
      const a=objectValue(raw);
      return sum+(text(a.depositId ?? a.sourceId ?? a.id)===depositId?depositMoney(a.amount):0);
    },0));
    if (!netAmount) continue;
    if (withdrawn) complete=false;
    const oldReal=real, oldBonus=bonus;
    let grossAmount=netAmount, benefitGranted=0, benefitUsed=0, benefitRestored=0, benefitReversed=0;
    if (row.kind==='refund') {
      const originalId=text(row.originalOperationId), original=entries.get(originalId);
      const before=returned.get(originalId)||0;
      if (!original || before+netAmount>original.netAmount+0.009) {
        // Missing historical linkage is not evidence of a cash refund split.
        complete=false; real=signed(real+netAmount);
      } else {
        const after=depositMoney(before+netAmount);
        const part=(value)=>signed(depositMoney(value*after/original.netAmount)-depositMoney(value*before/original.netAmount));
        benefitReversed=part(original.benefitGranted);
        grossAmount=depositMoney(netAmount+benefitReversed);
        const realRestored=Math.min(grossAmount,part(-original.realDelta));
        benefitRestored=depositMoney(grossAmount-realRestored);
        real=signed(real+realRestored);
        bonus=signed(bonus+benefitRestored-benefitReversed);
        // If a later service already used the credited benefit, its reversal
        // comes out of the restored amount, not out of newly invented cash.
        if (bonus<0) { real=signed(real+bonus); bonus=0; }
        returned.set(originalId,after);
        creditNet=signed(creditNet-benefitReversed);
      }
    } else {
      const discount=savedDepositDiscount(data);
      if (discount?.depositId===depositId && discount.netAmount>0) {
        benefitGranted=depositMoney(discount.benefitAmount*Math.min(netAmount,discount.netAmount)/discount.netAmount);
      } else if (!discount && depositMoney(objectValue(data.settlement).pricePercentTotal)>0 && !objectValue(data.priceCondition).type) {
        // Historical automatic discount without a saved program cannot be
        // assigned to this deposit by guessing.
        complete=false;
      }
      grossAmount=depositMoney(netAmount+benefitGranted);
      const realSpent=Math.min(Math.max(0,real),grossAmount);
      benefitUsed=depositMoney(grossAmount-realSpent);
      real=signed(real-realSpent);
      bonus=signed(bonus+benefitGranted-benefitUsed);
      creditNet=signed(creditNet+benefitGranted);
    }
    if (real< -0.009 || bonus< -0.009) complete=false;
    if(id)balances.set(id,{realBalance:real,benefitBalance:bonus});
    if (id) entries.set(id,{depositId,netAmount,grossAmount,realDelta:signed(real-oldReal),
      benefitDelta:signed(bonus-oldBonus),benefitGranted,benefitUsed,benefitRestored,benefitReversed,
      realAfter:real,benefitAfter:bonus,
      articleId:row.kind==='refund'?'system-deposit-payment-refund':'system-deposit-spend',
      articleName:row.kind==='refund'?'Возврат на депозит':'Списание с депозита'});
  }
  return { realBalance:depositMoney(real), benefitBalance:depositMoney(bonus),
    creditedBenefit:depositMoney(creditNet), complete:complete&&hasFunding, entries, balances };
}

export function depositRefundQuote(row, operations, replay = null) {
  const principal = depositMoney(row.principalBalance);
  const accrued = depositMoney(row.benefitBalance);
  const balanceBefore = depositMoney(row.balance);
  if (depositBenefitMode(row.terms) !== 'discount') {
    return {refundableAmount:principal,conditionalBenefit:0,conditionalWrittenOff:0,
      benefitWrittenOff:accrued,balanceBefore,realBalance:principal,conditionalBenefitBalance:0,accountingComplete:true};
  }
  const conditionalBenefit=depositConditionalBenefit(operations,row.depositId);
  const projection=replay ?? depositDiscountAccounting(operations,row.depositId);
  const accountingComplete=projection.complete && Math.abs(projection.realBalance+projection.benefitBalance-balanceBefore)<0.009;
  const externalBenefit=Math.max(0,depositMoney(conditionalBenefit-projection.creditedBenefit));
  const refundableAmount=accountingComplete
    ? depositMoney(projection.realBalance-Math.min(projection.realBalance,externalBenefit))
    : depositMoney(principal-Math.min(principal,conditionalBenefit));
  const conditionalWrittenOff=depositMoney(balanceBefore-refundableAmount);
  return {refundableAmount,conditionalBenefit,conditionalWrittenOff,
    benefitWrittenOff:conditionalWrittenOff,balanceBefore,
    realBalance:accountingComplete?projection.realBalance:null,
    conditionalBenefitBalance:accountingComplete?projection.benefitBalance:null,accountingComplete};
}

export function planDepositHistory({ row, operations = [], withdrawal = null }) {
  const term = objectValue(row.terms);
  if (withdrawal && (row.status !== 'active' || !depositTermIncludes(term.termMode,term.termStartDate,term.termEndDate,withdrawal.day))) {
    throw new Error('Возврат по этому депозиту недоступен');
  }
  const projection = depositBenefitMode(term) === 'discount' ? depositDiscountAccounting(operations, row.depositId) : null;
  const quote = depositRefundQuote(row, operations, projection);
  if (withdrawal) {
    if (!quote.accountingComplete) throw new Error('Невозможно подтвердить денежную и бонусную части исторических операций депозита. Возврат заблокирован до сверки.');
    const requested = depositMoney(withdrawal.amount);
    if (!requested || Math.abs(requested - quote.refundableAmount) > 0.009) {
      throw new Error('Сумма возврата должна соответствовать остатку после аннулирования выгоды');
    }
  }
  return { quote, projection: projection ? { ...projection, entries: [...projection.entries], balances: [...projection.balances] } : null };
}
