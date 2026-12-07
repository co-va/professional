import assert from 'node:assert/strict';
import test from 'node:test';
import {planJournalPayment,changedJournalPaymentPlan} from '../../professional/finance/journal-payment-plan.js';

const record={id:'visit',date:'2026-12-07',from:'12:00',to:'13:00'};
const settlement={planTotal:3000,serviceTotal:3000,pricePercent:0,items:[{sourceType:'procedure'}]};
const common={record,settlement,payment:{paidTotal:1000,hasPayments:true},timeZone:'Europe/Moscow'};
const before=new Date('2026-12-07T08:59:59Z');
const start=new Date('2026-12-07T09:00:00Z');

test('Professional determines timing and remaining payable from saved facts',()=>{
  const early=planJournalPayment({...common,now:before});
  const visit=planJournalPayment({...common,now:start});
  assert.equal(early.timing,'prepayment');
  assert.equal(early.total,2000);
  assert.equal(early.problem,'');
  assert.equal(early.acceptsInternalMoney,false);
  assert.equal(visit.timing,'settlement');
  assert.equal(visit.total,2000);
  assert.equal(visit.acceptsInternalMoney,true);
  assert.equal(changedJournalPaymentPlan(early,visit),'timing');
});
test('Professional reads verified discounts and receipts once per plan, no extra source needed for tips',()=>{
  const original=planJournalPayment({...common,now:start});
  assert.equal(changedJournalPaymentPlan(original,planJournalPayment({...common,now:start})), '');
  const discounted=planJournalPayment({...common,now:start,settlement:{...settlement,pricePercent:20,planTotal:2400}});
  assert.equal(discounted.total,1400);
  assert.equal(changedJournalPaymentPlan(original,discounted),'amount');
  const second=planJournalPayment({...common,now:start,payment:{...common.payment,paidTotal:1500}});
  assert.equal(second.total,1500);
  assert.equal(changedJournalPaymentPlan(original,second),'amount');
  const free=planJournalPayment({...common,now:start,settlement:{...settlement,planTotal:0},payment:{paidTotal:0,hasPayments:false,fullyPaid:true}});
  assert.equal(free.gratuityOnly,true);
  assert.equal(free.problem,'');
  assert.equal(free.acceptsInternalMoney,false);
  const closed=planJournalPayment({...common,now:start,payment:{paidTotal:3000,hasPayments:true,fullyPaid:true}});
  assert.equal(closed.problem,'closed');
});
test('existing prepayment restrictions are unchanged; cannot advance product sales or deposit discounts',()=>{
  const withoutTime=planJournalPayment({...common,record:{id:'visit',date:record.date},now:before});
  assert.equal(withoutTime.problem,'missing-time');
  for(const terms of [{...settlement,items:[{sourceType:'product'}]},{...settlement,pricePercent:20}])
    assert.equal(planJournalPayment({...common,settlement:terms,now:before}).problem,'prepayment-unavailable');
});
