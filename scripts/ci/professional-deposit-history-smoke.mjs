import assert from 'node:assert/strict';
import { planDepositHistory } from '../../backend/finance/deposit-history-plan.mjs';

const row = { depositId:'d0', status:'active', terms:{benefitType:'discount',termMode:'fixed',termStartDate:'2026-03-01',termEndDate:'2026-03-31'}, principalBalance:82, benefitBalance:0, balance:82 };
const operations = [
  { operationId:'o1', sourceType:'deposit', sourceId:'d0', kind:'deposit-funding', status:'completed', occurredAt:'2026-03-01', data:{ amount:100 } },
  { operationId:'o2', kind:'payment', status:'completed', occurredAt:'2026-03-02', data:{ serviceAmount:36,
    depositAllocations:[{ depositId:'d0', amount:36 }], depositDiscount:{ depositId:'d0', netAmount:36, benefitAmount:4 } } },
  { operationId:'o3', originalOperationId:'o2', status:'completed', kind:'refund', occurredAt:'2026-03-03', data:{ serviceAmount:18,
    depositAllocations:[{ depositId:'d0', amount:18 }] } },
];
const quote = planDepositHistory({ row, operations }).quote;
assert.deepEqual([quote.accountingComplete,quote.realBalance,quote.refundableAmount,quote.conditionalWrittenOff],[true,80,80,2]);
const withdrawal = { day:'2026-03-31', amount:80 };
const projected = planDepositHistory({ row, operations, withdrawal });
assert.equal(new Map(projected.projection.entries).get('o3').benefitReversed,2);
assert.throws(() => planDepositHistory({ row, operations, withdrawal:{...withdrawal,day:'2026-04-01'} }),/недоступен/);
assert.throws(() => planDepositHistory({ row, operations, withdrawal:{...withdrawal,amount:81} }),/соответствовать остатку/);
const missingLink = operations.map(op => op.kind==='refund'?{ ...op, originalOperationId:'missing' }:op);
assert.throws(() => planDepositHistory({ row, operations:missingLink, withdrawal }),/Возврат заблокирован/);
assert.equal(planDepositHistory({ row:{...row,terms:{benefitType:'accrual'},principalBalance:80,benefitBalance:2},operations:[] }).quote.benefitWrittenOff,2);
console.log('PASS: historical deposit refund preserves principal, benefit, linkage, and closing safeguards');
