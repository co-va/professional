import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const source = readFileSync(new URL('../../core/payment/record-payment.js', import.meta.url), 'utf8');
const read = readFileSync(new URL('../../core/finance/read.js', import.meta.url), 'utf8');
const view=source.slice(source.indexOf('function allocationSignature('),source.indexOf('async function openPaymentCorrection('));
const payments = [
  {id:'p1',total:5000,serviceAmount:5000,occurredAt:'2026-11-27T09:00:11.300Z',allocations:[{walletName:'Наличные',walletId:'cash',amount:5000}]},
  {id:'p2',total:7000,serviceAmount:7000,occurredAt:'2026-11-28T09:00:13.025Z',allocations:[{walletName:'Карта',walletId:'card',amount:7000}]},
];
const edits=[];
const deps = {
  financialMoney:Number,
  paymentDateValue:p=>p.occurredAt.slice(0,10),
  occurredAtForDate:date=>new Date(date+'T09:00:00Z'),
  datePicker:opts=>opts.value,
  paymentAllocations:p=>p.allocations,
  paymentDepositAllocations:()=>[],
  initPaymentMethods:(methods,opts)=>{methods.onChange=opts.onChange;},
  initDatePickers:()=>{},
  correctFinanceOperation:(id,payload)=>{edits.push([id,payload]);return true;},
  money:String,
  escapeHtml:String,
  twoColumnLayout:(x,y)=>x+' '+y,
  paymentMethods:opts=>JSON.stringify(opts.initialAllocations),
};
const make = new Function(...Object.keys(deps), view+'\nreturn createPaymentCorrectionBlock;')(...Object.values(deps));
const blocks=payments.map(p=>{
  const date={value:p.occurredAt.slice(0,10),addEventListener(){}},methods={};
  const host={html:'',insertAdjacentHTML(_pos,value){this.html=value;},querySelector:q=>q.includes('Date')?date:methods};
  const editor=make(host,{},p,{wallets:[],deposits:[],sourceError:''},()=>{});
  methods.onChange({valid:true,allocations:p.allocations,depositAllocations:[],applied:p.total,tips:0});
  assert.equal(editor.canSave(),false,'Opening the receipt does not arm a financial write');
  for(const field of [String(p.total),date.value,p.allocations[0].walletName]) assert.ok(host.html.includes(field));
  return {editor,date};
});
assert.equal(edits.length,0);
blocks[0].date.value='2026-11-30';
assert.equal(blocks[0].editor.canSave(),true);
assert.equal(blocks[1].editor.canSave(),false,'Editing one receipt must not change the other');
await blocks[0].editor.save();
assert.equal(edits.length,1);
assert.equal(edits[0][0],'p1');
assert.equal(edits[0][1].occurredAt.toISOString(),'2026-11-30T09:00:11.300Z');
const correction = source.slice(source.indexOf('async function openPaymentCorrection('),source.indexOf('async function openPaymentRefund('));
assert.match(correction,/payments\.forEach\(\(payment, index\) =>/);
assert.match(correction,/createPaymentCorrectionBlock\(section, current, payment/);
assert.doesNotMatch(correction,/openPaymentCorrectionSelection|v2ListEntry/);
assert.match(read,/depositAllocations: Array\.isArray\(data\.depositAllocations\)/);
assert.match(read,/personalAccountAmount: Math\.max\(0, financialNumber\(data\.personalAccountAmount\)\)/);
const entry = source.slice(source.indexOf('async function openPaymentEntry('),source.indexOf('function allocationSignature('));
assert.doesNotMatch(entry,/state\.payments|openPaymentCorrectionSelection/,'Quick payment has no history');
assert.match(entry,/if \(paymentInFlightRecords\.has\(recordId\) \|\| inlineHost\?\.hidden\) return;\s*const selected/);
assert.match(entry,/if \(!submit \|\| paymentInFlightRecords\.has\(recordId\)\) return/);
assert.match(entry,/allocations: selected\.allocations/);
assert.match(entry,/if \(allocationHost\) allocationHost\.inert = true/);
assert.match(entry,/finally \{\s*paymentInFlightRecords\.delete\(recordId\);/);
console.log('PASS: independent inline receipt edits, original seconds, no picker or implicit writes, guarded payment');
