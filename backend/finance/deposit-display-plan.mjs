import { depositTermIncludes } from './deposit-lifecycle-plan.mjs';
import { depositHistoricalLedger } from './deposit-net-ledger.mjs';
import { financialMoney as money, clampFinancialPercent } from '../../core/finance/rules.js';

const sameDeposit = (row, value) => value === row.depositId;
const ownDeposit = (row, op) => op.sourceType === 'deposit' && sameDeposit(row, op.sourceId);
const validDay = (terms, day) => depositTermIncludes(terms.termMode,terms.termStartDate,terms.termEndDate,day);

export function planDepositHistoryDisplay({row,operations = [],presentDay,asOf = '',fundedAt = '',nominal,amountMode,refundableAmount,accountingComplete}) {
 const rate = clampFinancialPercent(row.terms.benefitValue);
 const slots=[];
 let principal=0, bonus=0, funded=0;
 const target = amountMode === 'fixed' ? money(nominal) : 0;
 const write=(op,kind,amount,direction)=>slots.push({
  ref:op.operationId,kind,amount,direction,principalAfter:principal,benefitAfter:bonus,
  balanceAfter:money(principal+bonus),fundedTotal:funded,dueToFund:target>0?money(target-funded):null,
 });
 const inOrder=[...operations].filter(op=>op.status==='completed').sort((a,b)=>a.occurredAt.localeCompare(b.occurredAt));
 for (const op of inOrder) {
  const data=op.data||{};
  if(op.kind==='deposit-funding'&&ownDeposit(row,op)){
   const amount=money(data.amount??data.total);
   if(!amount)continue;
   principal=money(principal+amount);funded=money(funded+amount);
   write(op,op.kind,amount,'IN');
   const benefit=row.terms.benefitType==='accrual'?money(amount*rate/100):0;
   if(benefit>0){bonus=money(bonus+benefit);write(op,'deposit-benefit',benefit,'IN');}
   continue;
  }
  if(op.kind==='deposit-withdrawal'&&ownDeposit(row,op)){
   const amount=money(data.amount??data.total);
   if(amount){principal=0;bonus=0;write(op,op.kind,amount,'OUT');}
   continue;
  }
  if(!['payment','refund','deposit-import-spend'].includes(op.kind)||
    op.kind==='deposit-import-spend'&&!ownDeposit(row,op))continue;
  const allocations=(data.depositAllocations||[]).filter(a=>sameDeposit(row,a.depositId));
  const amount=money(allocations.reduce((sum,a)=>sum+money(a.amount),0));
  if(!amount)continue;
  const part=allocations[0], refunds=op.kind==='refund';
  const base=part.principalAmount==null?(refunds?amount:Math.min(principal,amount)):money(part.principalAmount);
  const added=part.benefitAmount==null?money(amount-base):money(part.benefitAmount);
  principal=money(principal+(refunds?base:-base)); bonus=money(bonus+(refunds?added:-added));
  write(op,op.kind,amount,refunds?'IN':'OUT');
 }
 const ready=row.status==='active'&&validDay(row.terms,presentDay);
 const visibleRefund=row.status==='active'&&accountingComplete?money(refundableAmount):0;
 const result={ history:slots, discountPercent:ready&&row.terms.benefitType==='discount'?rate:0,
  refundableAmount:visibleRefund,canRefund:ready&&visibleRefund>0.009 };
 if(asOf)result.availableAt=['active','expired'].includes(row.status)&&validDay(row.terms,asOf.slice(0,10))&&fundedAt&&fundedAt<=asOf
  ?depositHistoricalLedger(operations,row.depositId,row.terms,new Date(asOf)).available:0;
 return result;
}

export function planExcelDepositRules({mode,status,terms,day,initialAmount,toAdd,nominal,amountMode}) {
 if(status==='closed')throw new Error('Депозит закрыт возвратом');
 if(!validDay(terms,day))throw new Error('Дата вне срока действия депозита');
 if(mode==='funding'){
  const total=money(money(initialAmount)+money(toAdd));
  if(amountMode==='fixed'&&total>money(nominal)+0.009)throw new Error('Пополнение превышает номинал');
  return {initialAmount:total};
 }
 return {initialAmount:money(initialAmount)};
}
