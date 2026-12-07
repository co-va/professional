import assert from 'node:assert/strict';
import { planFinancePriceCondition } from '../../backend/finance/price-condition-plan.mjs';

const active = { ref:'d0', state:'active', fundedDay:'2026-01-01', startDay:'2026-01-02', endDay:'2026-01-31', termMode:'fixed', benefitType:'discount', percent:'12,5' };
const run = ({ mode = 'automatic', visitDay = '2026-01-02', today = '2026-01-10', deposits = [active], extra = [] } = {}) =>
  planFinancePriceCondition({ mode, visitDay, today, deposits, extra });
assert.deepEqual(run(), { selected:'d0', percent:12.5, candidates:[{ ref:'d0', percent:12.5 }], conflict:false, unavailable:false });
assert.equal(run({ visitDay:'2026-01-01' }).selected, null);
assert.equal(run({ visitDay:'2026-01-31', today:'2026-02-01', deposits:[{ ...active, state:'expired' }] }).selected, 'd0');
assert.equal(run({ visitDay:'2026-01-31', today:'2026-01-31', deposits:[{ ...active, state:'expired' }] }).selected, null);
assert.equal(run({ visitDay:'2026-01-20', today:'2026-01-28', deposits:[{ ...active, state:'expired' }] }).selected, null);
assert.equal(run({ deposits:[{ ...active, fundedDay:'2026-01-03' }] }).selected, null);
assert.equal(run({ deposits:[{ ...active, state:'withdrawn' }] }).selected, null);
assert.equal(run({ mode:'selected', deposits:[{ ...active, state:'withdrawn' }] }).unavailable, true);
assert.equal(run({ mode:'selected', deposits:[{ ...active, benefitType:'accrual' }], extra:[{ref:'x0',percent:5}] }).unavailable, false);
assert.equal(run({ mode:'other', extra:[{ref:'x0',percent:5}] }).percent, 0);
assert.equal(run({ extra:[{ref:'x0',percent:5}] }).conflict, true);
assert.equal(run({ mode:'selected', extra:[{ref:'x0',percent:5}] }).conflict, false);
assert.equal(run({ deposits:[{...active, percent:0}], extra:[{ref:'x0',percent:120}] }).percent, 100);
console.log('PASS: visit date and term boundaries, expired and withdrawn deposits, explicit override, and program conflicts');

const accountAt = '2026-01-03';
const personal = { ref:'x0', percent:15, assignedAt:500 };
const account = deposits => planFinancePriceCondition({ mode:'account', visitDay:accountAt,
  today:accountAt, deposits, personal });
assert.equal(account([]).percent, 15);
assert.equal(account([{ ...active, fundedAt:500 }]).percent, 12.5);
assert.equal(account([{ ...active, fundedAt:499, state:'expired' }]).percent, 15);
assert.equal(account([{ ...active, fundedAt:500, state:'expired' }]).percent, 0);
assert.equal(account([{ ...active, fundedAt:499 }]).conflict, true);
assert.equal(account([{ ...active, fundedAt:null }]).percent, 12.5);
console.log('PASS: exact Account discount precedence, expiry, later personal grant, and legacy deposits');
