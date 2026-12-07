import assert from 'node:assert/strict';
import { planSpecialFinance } from '../../backend/finance/special-finance-plan.mjs';
import { SPECIAL_FINANCE_ACTIONS } from '../../core/finance/dds/special-finance-actions.js';

const transfer={kind:'transfer',amount:'10,05',fromPresent:true,toPresent:true};
assert.deepEqual(planSpecialFinance(transfer).entries.map(row=>[row.side,row.direction,row.economicType]),[['from','OUT','TRANSFER'],['to','IN','TRANSFER']]);
assert.equal(planSpecialFinance(transfer).amount,10.05);
assert.throws(()=>planSpecialFinance({...transfer,sameWallet:true}),/разные кошельки/);
assert.throws(()=>planSpecialFinance({...transfer,fromPresent:false}),/оба кошелька/);
assert.deepEqual(planSpecialFinance({kind:'loan-repayment',amount:75,walletPresent:true}),{
  kind:'loan-repayment',entityType:'loan',systemKey:'LOAN_REPAYMENT',economicType:'LOAN_REPAYMENT',direction:'OUT',amount:75,
});
assert.throws(()=>planSpecialFinance({kind:'investment-received',amount:75,walletPresent:true,role:'self'}),/не соответствует роли/);
assert.equal(planSpecialFinance({kind:'investment-received',amount:75,walletPresent:true,role:'raise'}).direction,'IN');
assert.throws(()=>planSpecialFinance({kind:'investment-saving',amount:75,walletPresent:true}),/Неизвестный вид/);
assert.equal(SPECIAL_FINANCE_ACTIONS.filter(row=>row.nonCash).length,5);
console.log('PASS: wallet transfer sides, cash operation roles and report classifications');
