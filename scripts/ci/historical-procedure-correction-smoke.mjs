import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { selectedProcedureCorrection, selectedProcedureChange } from '../../core/records/procedure-correction.js';
import { calculateSettlement, calculateSettlementPaymentState, repriceSettlement } from '../../core/finance/rules.js';
import { recordPaymentButtonSummary } from '../../core/finance/prepayment-model.js';
const service=id=>({id});
assert.equal(selectedProcedureCorrection([service('color')],[service('color')]),null);
assert.equal(selectedProcedureCorrection([service('color')],[service('color'),service('roots')]),null);
assert.equal(selectedProcedureCorrection([service('color'),service('cut')],[service('roots'),service('style')]),null);
assert.deepEqual(selectedProcedureCorrection([service('color'),service('cut')],[service('cut'),service('roots')]),
  {fromProcedureId:'color',toProcedureId:'roots'});
const paid=[{id:'p',movementType:'income',serviceAmount:9000,total:9000,tips:0}];
const line=(price)=>({sourceType:'procedure',sourceId:'roots',name:'Окраска корней',price});
const lower=calculateSettlementPaymentState(calculateSettlement([line(7000)]),paid);
assert.equal(lower.paidTotal,9000);assert.equal(lower.remaining,0);assert.equal(lower.overpaidTotal,2000);assert.equal(lower.tipsTotal,0);
assert.deepEqual(recordPaymentButtonSummary(lower),{label:'Переплата',amount:2000});
const higher=calculateSettlementPaymentState(calculateSettlement([line(11000)]),paid);
assert.equal(higher.paidTotal,9000);assert.equal(higher.remaining,2000);assert.equal(higher.overpaidTotal,0);
const free=repriceSettlement([line(7000)],calculateSettlement([{...line(9000),correctionMode:'percent',correctionPercent:100}]),{pricePercent:0});
assert.equal(free.planTotal,0);assert.equal(free.items[0].price,7000);assert.equal(free.items[0].correctionPercent,100);
const editor=readFileSync(new URL('../../core/records/records.js',import.meta.url),'utf8');
const view=readFileSync(new URL('../../core/records/view.js',import.meta.url),'utf8');
assert.match(view,/actionBlock\(button\('Добавить услугу', \{ data: 'data-record-view-add-service' \}\)\)/);
assert.match(editor,/if \(initialStep === 'procedures' && \(!scheduleOnly \|\| historicalProcedureCorrection\)\) renderProcedures\(\)/);
assert.match(editor,/correctRecordProcedure\(state.recordId, correctionCommand\)/);
assert.doesNotMatch(view,/Услугу проведённой записи нельзя заменить здесь/);
console.log('PASS: existing selection, unambiguous one-for-one correction, saved 100% discount, exact paid amount, debt and overpayment without invented tips');

const old=[service('shatush'),service('cut'),service('color')];
assert.equal(selectedProcedureChange(old,old),null);
assert.equal(selectedProcedureChange(old,[]),null);
assert.deepEqual(selectedProcedureChange(old,[service('cut'),service('color')]),{
  expectedProcedureIds:['shatush','cut','color'],procedureIds:['cut','color'],addedIds:[],removedIds:['shatush']});
assert.deepEqual(selectedProcedureChange([service('cut'),service('color')],[...old.slice(1),service('roots')]).procedureIds,['cut','color','roots']);
assert.deepEqual(selectedProcedureChange(old,[service('cut'),service('roots'),service('style')]).procedureIds,['cut','roots','style']);
assert.match(editor,/const change = selectionChange\(\);[\s\S]{0,180}Boolean\(change\)/);
assert.doesNotMatch(editor,/historicalProcedureCorrection \? Boolean\(correctionPair\(\)\)/);
console.log('PASS: existing gear accepts pure removal, addition, swap, multi change, but unchanged/empty selection cannot save');
