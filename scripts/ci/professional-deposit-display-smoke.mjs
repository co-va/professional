import assert from 'node:assert/strict';
import {planDepositHistoryDisplay,planExcelDepositRules} from '../../backend/finance/deposit-display-plan.mjs';
const terms={benefitType:'accrual',benefitValue:20,termMode:'dated',termStartDate:'2024-01-01',termEndDate:'2024-12-31'};
const row={depositId:'d0',status:'active',terms};
const op=(id,kind,day,data)=>({operationId:id,kind,status:'completed',occurredAt:day+'T11:00:00.000Z',sourceType:'deposit',sourceId:'d0',data});
const operations=[
 op('o0','deposit-funding','2024-01-01',{amount:100}),
 op('o1','payment','2024-01-02',{depositAllocations:[{depositId:'d0',amount:30,principalAmount:20,benefitAmount:10}]}),
 op('o2','refund','2024-01-03',{depositAllocations:[{depositId:'d0',amount:5,principalAmount:0,benefitAmount:5}]}),
];
const projected=planDepositHistoryDisplay({row,operations,presentDay:'2024-01-04',asOf:'2024-01-04T00:00:00.000Z',fundedAt:'2024-01-01T11:00:00.000Z',nominal:150,amountMode:'fixed',refundableAmount:80,accountingComplete:true});
assert.deepEqual(projected.history.map(x=>[x.kind,x.balanceAfter,x.principalAfter,x.benefitAfter,x.dueToFund]),[
 ['deposit-funding',100,100,0,50],['deposit-benefit',120,100,20,50],['payment',90,80,10,50],['refund',95,80,15,50],
]);
assert.equal(projected.availableAt,95);
assert.equal(projected.canRefund,true);
assert.equal(planDepositHistoryDisplay({row:{...row,status:'expired'},operations,presentDay:'2025-01-01',refundableAmount:80,accountingComplete:true}).refundableAmount,0);
const input={mode:'funding',terms,status:'expired',day:'2024-04-04',initialAmount:100,toAdd:50,nominal:150,amountMode:'fixed'};
assert.equal(planExcelDepositRules(input).initialAmount,150);
assert.throws(()=>planExcelDepositRules({...input,toAdd:51}),/номинал/);
assert.throws(()=>planExcelDepositRules({...input,day:'2025-01-01'}),/вне срока/);
