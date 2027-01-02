import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const entry = readFileSync('online-booking/booking-entry.js', 'utf8');
const access = readFileSync('online-booking/access.js', 'utf8');
const css = readFileSync('ui/booking/booking.css', 'utf8');

// The existing human-readable public-route slug is passed through the guest
// entry and confirmed by Core. Legacy query links do not get that capability.
assert.match(entry, /routeProfileSlug: workplaceSlug \? profileSlug : ''/);
assert.match(entry, /routeWorkplaceSlug: workplaceSlug/);
assert.match(access, /params\.set\('profileSlug', state\.directRoute\.profileSlug\)/);
assert.match(access, /params\.set\('workplaceSlug', state\.directRoute\.workplaceSlug\)/);
assert.match(access, /directRoute: state\.directRoute/);
assert.match(access, /directRoute: \{ profileSlug: text\(routeProfileSlug\), workplaceSlug: text\(routeWorkplaceSlug\) \}/);
assert.match(css, /\.booking-entry__card\{[^}]*border-radius:0\}/);
assert.match(css, /\.booking-entry \.ui-button\{width:100%\}/);
assert.doesNotMatch(css, /\.booking-entry \.ui-button\{[^}]*border-radius:/, 'Use the shared button shape');
assert.doesNotMatch(css, /\.booking-entry__card\{[^}]*border-radius:24px\}/);
console.log('PASS: rectangular entry and server-validated individual workplace link propagation');

// Exercise the real date-step controller, with a calendar adapter driven as a user selection.
const dateSource=access.slice(access.indexOf('function preliminaryDates('),access.indexOf('function renderTime('));
let calendar,frame,transition;
const dateController=new Function('totalDuration','getBookingWorkingDates','getBookingSlots','renderFrame','initCalendar','emptyState','resetAfterDate','persistDraft','go',dateSource+'\nreturn renderDate;')(
  ()=>60,()=>['2027-01-05'],()=>[{}],(_state,options)=>{frame=options;return {querySelector:()=>({})}},
  (_root,options)=>{calendar=options},()=>'empty',state=>{state.from='';state.to=''},()=>{},(_state,step)=>{transition=step.kind},
);
const state={workplaceKey:'w',context:{preliminaryDates:{w:['2027-01-06','2027-01-07']}},settings:{slotStep:0},history:[],personStatus:{pdnActive:true},date:''};
dateController(state);assert.equal(transition,'preliminary-info');assert.equal(calendar,undefined,'Information must precede the mixed calendar');
state.preliminaryInfoAccepted=true;dateController(state);
assert.equal(calendar.month.getFullYear(),2027);assert.equal(calendar.month.getMonth(),0);
assert.equal(frame.action,undefined,'Date step must not have a Next button');
calendar.onDateSelect('2027-01-05');assert.equal(state.date,'2027-01-05');assert.equal(transition,'time');assert.equal(state.preliminary,false);
calendar.onDateSelect('2027-01-06');assert.equal(state.date,'2027-01-06');assert.equal(transition,'preview');assert.equal(state.preliminary,true);
state.preliminaryToken='invite';state.preliminaryPeriod={from:'2027-01-05',to:'2027-01-07'};
dateController(state);assert.deepEqual(calendar.workingDates,['2027-01-05']);
assert.match(access,/preliminary\/resume/);assert.match(access,/state\.participants=saved\.participants/);
console.log('PASS: January selection immediately opens time, preliminary does not reserve time, invitation only offers actual dates');
