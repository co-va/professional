import assert from 'node:assert/strict';
import { planDepositFunding } from '../../backend/finance/deposit-lifecycle-plan.mjs';

const active = {
  initialAmount:100, principalBalance:100, benefitBalance:12.5, balance:112.5,
  state:'active', termMode:'fixed', startDay:'2026-03-01', endDay:'2026-03-31', fundedAt:Date.parse('2026-03-02T00:00:00Z'),
  benefitType:'accrual', benefitValue:12.5, amountMode:'fixed', target:200,
};
const run = details => planDepositFunding({ mode:'add', row:active, contribution:50, previous:100,
  count:2, occurredAt:Date.parse('2026-03-08T00:00:00Z'), now:Date.parse('2026-04-04T00:00:00Z'), ...details });
assert.deepEqual(run({}), {initialAmount:150,principalBalance:150,benefitBalance:18.75,balance:168.75,status:'active'});
assert.throws(() => run({contribution:101}), /не более 200/);
assert.deepEqual(run({row:{...active,state:'expired'}}), {initialAmount:150});
assert.throws(() => run({row:{...active,state:'expired'},occurredAt:Date.parse('2026-04-01T00:00:00Z')}), /нельзя пополнить/);
assert.throws(() => run({row:{...active,state:'expired'},occurredAt:Date.parse('2026-03-01T00:00:00Z')}), /нельзя пополнить/);
assert.deepEqual(run({mode:'correct',contribution:80}), {initialAmount:80,principalBalance:80,benefitBalance:10,balance:90});
assert.throws(() => run({mode:'correct',contribution:80,row:{...active,principalBalance:10,balance:12.5}}), /уже частично использовано/);
assert.throws(() => run({mode:'remove',count:1}), /Последнее внесение/);
assert.deepEqual(run({mode:'remove',previous:20}), {initialAmount:80,principalBalance:80,benefitBalance:10,balance:90});
console.log('PASS: deposit top-up limits, expired historic funding, correction and removal safeguards');
