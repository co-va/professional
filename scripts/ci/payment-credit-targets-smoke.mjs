import assert from 'node:assert/strict';
import test from 'node:test';
import { paymentCreditTargets, readPaymentCreditTargets } from '../../backend/finance/payment-credit-targets.mjs';

const day = '2026-12-07';
const fundingHandler = () => { throw Error('A selector must never post money'); };
const targets = (businessDay, registered=[]) => paymentCreditTargets(businessDay,{registered,creditPersonalAccount:fundingHandler});
const data = (id, name, extra = {}) => ({ id, name, status: 'active', ...extra });
const account = { kind: 'personal-account', value: 'personal-account', label: 'Личный счёт' };

test('only the personal account when no compatible programme exists', () => {
  assert.deepEqual(paymentCreditTargets(day),[],'Do not expose a menu without account credit support');
  assert.deepEqual(targets(day),[account]);
  assert.deepEqual(targets(day, [
    { type:'subscription', programs:[data('precreated','Будущий абонемент')] },
    { type:'bonus', programs:[data('bon','Бонусная')],creditExistingPayment:fundingHandler },
    { type:'referral', programs:[data('ref','Реферальная')],creditExistingPayment:fundingHandler },
  ]),[account]);
});
test('show exact current programme names, no archive, old assignment or placeholder', () => {
  assert.deepEqual(targets(day,[{type:'deposit',creditExistingPayment:fundingHandler, programs:[
    data('all','Депозит «Все услуги 2026»'),
    data('archived','Архив',{archivedAt:'2026-12-04'}),
    data('old','Старый договор',{depositId:'issued-1'}),
    data('expired','Истекла',{termMode:'dated',termStartDate:'2026-01-01',termEndDate:'2026-12-06'}),
    data('next','Ещё не действует',{termMode:'dated',termStartDate:'2026-12-08',termEndDate:'2027-01-01'}),
    data('paused','На паузе',{status:'paused'}), data('unnamed',''),
    data('cash','Окрашивание',{termMode:'dated',termStartDate:'2026-01-01',termEndDate:day}),
  ]}]).map(x=>x.label),['Личный счёт','Депозит «Все услуги 2026»','Окрашивание']);
});
test('new implemented capabilities are listed automatically, without a UI type list', () => {
  const options=targets(day,[{type:'subscription',creditExistingPayment:fundingHandler,programs:[
    data('ten','Десять визитов'), data('blocked','Недоступна'),
  ],isAvailable: programme=>programme.id !== 'blocked'}]);
  assert.deepEqual(options,[account,{ kind:'program',type:'subscription',programId:'ten',value:'program:subscription:ten',label:'Десять визитов' }]);
});

test('current catalogue picks up issuing, pausing and removing a programme without local changes', async () => {
  let records = [];
  let reads = 0;
  let forbiddenReads = 0;
  const config = { creditPersonalAccount:fundingHandler,registered:[
    {type:'deposit',creditExistingPayment:fundingHandler,readPrograms:async()=>{reads++;return records;}},
    {type:'bonus',creditExistingPayment:fundingHandler,readPrograms:async()=>{forbiddenReads++;return [];}},
  ]};
  assert.deepEqual(await readPaymentCreditTargets(day,config),[account]);
  records=[data('issued','20% на услуги')];
  assert.deepEqual((await readPaymentCreditTargets(day,config)).map(x=>x.label),['Личный счёт','20% на услуги']);
  records=[{...records[0],status:'paused'}];
  assert.deepEqual(await readPaymentCreditTargets(day,config),[account]);
  assert.equal(reads,3);
  assert.equal(forbiddenReads,0);
});
test('business day is explicit and invalid calendar days do not expose options', () => {
  assert.throws(()=>targets(undefined),/INVALID_BUSINESS_DAY/);
  assert.throws(()=>targets('2026-02-31'),/INVALID_BUSINESS_DAY/);
});
