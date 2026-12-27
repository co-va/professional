import { isProfessionalPreviewHost } from '../../core/environment.js';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { operationRequestId } from '../../core/finance/operation-request-id.js';
const source = readFileSync(new URL('../../core/payment/record-payment.js', import.meta.url), 'utf8');
const read = readFileSync(new URL('../../core/finance/read.js', import.meta.url), 'utf8');
const view=source.slice(source.indexOf('function allocationSignature('),source.indexOf('async function openPaymentCorrection('));
const payments = [
  {id:'p1',total:5000,serviceAmount:5000,occurredAt:'2026-11-27T09:00:11.300Z',allocations:[{walletName:'Наличные',walletId:'cash',amount:5000}]},
  {id:'p2',total:7000,serviceAmount:7000,occurredAt:'2026-11-28T09:00:13.025Z',allocations:[{walletName:'Карта',walletId:'card',amount:7000}]},
];
const edits=[];
const deps = {
  isProfessionalPreviewHost,
  operationRequestId,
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
assert.match(entry,/if \(paymentInFlightRecords\.has\(recordId\) \|\| inlineHost\?\.hidden\) return;\s*if\(!entrySessionCurrent\(\)\)\{closeEntry\(\);return;\}\s*const selected/);
assert.match(entry,/if \(!submit \|\| paymentInFlightRecords\.has\(recordId\)\) return/);
assert.match(entry,/allocations: selected\.allocations/);
assert.match(entry,/if \(allocationHost\) allocationHost\.inert = true/);
assert.match(entry,/finally \{\s*paymentInFlightRecords\.delete\(recordId\);/);
console.log('PASS: independent inline receipt edits, original seconds, no picker or implicit writes, guarded payment');

const chosen=[]
const selectors=[]
const ordinary={...payments[0], paymentTiming:'settlement'};
const configuredChoices=[
  {value:'personal-account',label:'Личный счёт'},
  {value:'program:deposit:active',label:'Действующая программа'},
];
const makePurpose = new Function(...Object.keys(deps), 'select', 'savePaymentCredit', 'refreshFinanceState', view+'\nreturn createPaymentCorrectionBlock;')(
  ...Object.values(deps),
  opts=>{selectors.push(opts);return '<select-standin/>';},
  async (id, command)=>{chosen.push([id,command]);},
  async ()=>{},
);
for (const option of configuredChoices) {
  const events=new Map(), purposeField={}, dateField={}, originalFields={};
  const purpose={value:'',closest:()=>purposeField,addEventListener:(type,fn)=>events.set(type,fn)};
  const date={value:ordinary.occurredAt.slice(0,10),closest:()=>dateField,addEventListener(){}};
  const methods={};
  const host={insertAdjacentHTML(){},querySelector(q){
    if(q.includes('Purpose'))return purpose;
    if(q.includes('Date'))return date;
    return q.includes('original-fields')?originalFields:methods;
  }};
  const editor=makePurpose(host,{},ordinary,{wallets:[],deposits:[],sourceError:'',creditChoices:configuredChoices},()=>{});
  methods.onChange({valid:true,allocations:ordinary.allocations,depositAllocations:[],applied:ordinary.total,tips:0});
  assert.equal(editor.canSave(),false);
  assert.deepEqual(selectors.at(-1).options,[{value:'',label:'Оплата'},...configuredChoices]);
  purpose.value=option.value; events.get('change')();
  assert.equal(editor.canSave(),true);
  assert.equal(dateField.inert,true);
  assert.equal(originalFields.inert,true);
  await editor.save();
  await editor.save();
  assert.equal(chosen.at(-1)[0],ordinary.id);
  assert.equal(chosen.at(-1)[1].destination,option.value);
  assert.deepEqual(chosen.at(-1),chosen.at(-2),'Retry does not generate another command identity');
  assert.equal(date.value,ordinary.occurredAt.slice(0,10));
  purpose.value=''; events.get('change')();
  assert.equal(editor.canSave(),false);
  assert.equal(originalFields.inert,false);
}
assert.equal(edits.length,1,'Crediting never calls the old payment editor');
console.log('PASS: existing wallet-only payment can select current deposit or personal account without reposting');
const removeBindings = [], removalTargets = [], cancellationRequests = [];
const makeRemovable=new Function(...Object.keys(deps), 'compactRemoveButton', view+'\nreturn { createPaymentCorrectionBlock, walletRemovalPlan };')(
  ...Object.values(deps),opts=>'<button '+opts.data+' aria-label="'+opts.aria+'">×</button>',
);
const split={...payments[1], allocations:[
  {walletId:'cash',walletName:'Наличные',amount:2500},
  {walletId:'card',walletName:'Карта',amount:4500},
]};
for (const payment of [payments[0],split]) {
  const remove=payment.allocations.map((_,index)=>({
    dataset:{recordPaymentRemove:String(index)},
    addEventListener:(event,handler)=>{ assert.equal(event,'click'); removeBindings.push(handler); },
  }));
  const host={html:'',insertAdjacentHTML(_pos,value){this.html=value;},querySelector:q=>q.includes('Date')?{value:payment.occurredAt.slice(0,10),addEventListener(){}}:{},querySelectorAll:()=>remove};
  const removed=makeRemovable.createPaymentCorrectionBlock(host,{},payment,{wallets:[],deposits:[],sourceError:'',onRemove:(p,i)=>removalTargets.push([p.id,i])},()=>{});
  assert.equal(removed.canSave(),false);
}
assert.equal(removeBindings.length,3);
assert.deepEqual(removalTargets,[]);
removeBindings[2]();
assert.deepEqual(removalTargets,[['p2',1]],'Third cross selects the second wallet of second payment');
const removedCard=makeRemovable.walletRemovalPlan(split,1);
assert.deepEqual(removedCard.allocations,[split.allocations[0]]);
assert.equal(removedCard.serviceAmount,2500);
assert.equal(removedCard.amount,4500);
assert.equal(removedCard.occurredAt.toISOString(),split.occurredAt);
assert.equal(makeRemovable.walletRemovalPlan(payments[0],0).allocations.length,0);
assert.equal(makeRemovable.walletRemovalPlan({...split,tips:500},1),null);
const methodsSource = readFileSync(new URL('../../ui/payment/methods.js',import.meta.url),'utf8');
const amountRow = methodsSource.slice(methodsSource.indexOf('function allocationRow('),methodsSource.indexOf('function totalReceipt('));
const renderAmount = new Function('moneyInputText','sourceKey','select','paymentSourceOptions','field',amountRow+'\nreturn allocationRow;')(
  String, (_type,id)=>id, ()=>'<button>Кошелёк</button>', ()=>[],
  x=>'<label class="field"><span>'+x.label+'</span><input '+x.data+' value="'+x.value+'"></label>',
);
for(const index of [0,1]){
  const row=renderAmount(index,[],[],null,{amount:5000},'<button data-record-payment-remove>×</button>');
  assert.match(row, /class="payment-allocation-amount-action"><label.+data-payment-allocation-amount="[01]".+<\/label><button data-record-payment-remove>×<\/button>/);
}
assert.doesNotMatch(renderAmount(2,[],[],null,{amount:7000}),/data-record-payment-remove/);
const confirmBody=source.slice(source.indexOf('function confirmWalletRemoval('),source.indexOf('async function openPaymentCorrection('));
const listener = {};
const fakeConfirm={disabled:false,isConnected:true,addEventListener:(event,handler)=>{listener[event]=handler;}};
const fakeDialog={querySelector:()=>fakeConfirm,v2Close:()=>{fakeConfirm.isConnected=false;}};
const confirmWallet=new Function('document','mountModal','modal','money','button','openNotice','escapeHtml',confirmBody+'\nreturn confirmWalletRemoval;')(
  {body:{}},()=>fakeDialog,String,String,String,()=>assert.fail('Unexpected error'),String,
);
confirmWallet(removedCard,()=>{cancellationRequests.push(removedCard.target.walletId);return true;});
assert.deepEqual(cancellationRequests,[]);
await listener.click();
assert.deepEqual(cancellationRequests,['card']);
assert.match(correction,/checked.allocations.length\s*\? await correctFinanceOperation\(payment.id/);
console.log('PASS: each recorded wallet has its own cross; confirming removes only that row');
// An explicitly opened cash correction can confirm Tips from a lower service
// obligation without touching the received amount. Not written on opening.
const overpay={id:'cash-overpay',total:9000,serviceAmount:9000,tips:0,occurredAt:'2026-11-14T14:00:00Z',allocations:[{walletName:'Касса',walletId:'cash',amount:9000}]};
const date={value:'2026-11-14',addEventListener(){}},methods={};
const host={insertAdjacentHTML(){},querySelector:q=>q.includes('Date')?date:methods};
let shownTotal=null;
const makeOverpay=new Function(...Object.keys({...deps,paymentMethods:null}), view+'\nreturn createPaymentCorrectionBlock;')(
  ...Object.values({...deps,paymentMethods:opts=>{shownTotal=opts.total;return ''}}));
const overpayEditor=makeOverpay(host,{},overpay,{wallets:[],deposits:[],sourceError:'',serviceTarget:7000},()=>{});
assert.equal(shownTotal,7000);
const beforeExplicit=edits.length;
methods.onChange({valid:true,allocations:overpay.allocations,depositAllocations:[],applied:7000,tips:2000});
assert.equal(edits.length,beforeExplicit,'No payment is changed by opening the editor');
assert.equal(overpayEditor.canSave(),true);
await overpayEditor.save();
assert.equal(edits.length,beforeExplicit+1);
assert.deepEqual(edits.at(-1),['cash-overpay',{allocations:overpay.allocations,depositAllocations:[],serviceAmount:7000,tips:2000,occurredAt:new Date(overpay.occurredAt)}]);
assert.match(correction,/cashOnly = !hasRefund && payment.paymentTiming !== 'prepayment'/);
assert.match(correction,/!paymentDepositAllocations\(payment\)\.length && !\(Number\(payment.personalAccountAmount/);
console.log('PASS: explicit cash-only Tips correction preserves total; never occurs on open, excludes prepayment/deposit/personal account');

