import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const read=file=>readFileSync(file,'utf8');
const strip=source=>source.replace(/^import[\s\S]*?;\s*/gm,'').replace(/^export\s+/gm,'');
const peopleSource=read('core/people/people.js');
const helperSource=read('core/people/loyalty-filter.js');
const storage=new Map();
const view=runInNewContext(strip(read('core/people/view-state.js'))+'\n({getPeopleFilters,setPeopleFilters})',{
  localStorage:{getItem:key=>storage.get(key)||null,setItem:(key,value)=>storage.set(key,value)},
});
view.setPeopleFilters({loyaltyMode:'program',loyaltyProgram:'deposit:hand'});
assert.equal(view.getPeopleFilters().loyaltyProgram,'deposit:hand');
view.setPeopleFilters({loyaltyMode:'discount',loyaltyProgram:'deposit:hand'});
assert.equal(view.getPeopleFilters().loyaltyProgram,'','Discount must clear specific program');

const assigned=[
  {person:{key:'program-person'},programId:'hand',status:'active',terms:{termMode:'indefinite'}},
  {person:{key:'expired-person'},programId:'hand',status:'expired'},
  {person:{key:'zero-person'},programId:'hand',status:'active',terms:{termMode:'indefinite',benefitValue:0}},
  {personKey:'linked-owner',programId:'hand',status:'active',terms:{termMode:'indefinite'}},
];
const choices=[
  {id:'hand',name:'Руки вверх',status:'active'},
  {id:'ended',name:'Завершённая',status:'ended'},
];
const helper=runInNewContext(strip(helperSource)+'\n({peopleHasAssignedDiscount,peopleAssignedPrograms,peopleAssignedProgramCondition,peopleProgramOptions,refreshPeopleLoyaltyData})',{
  getIdentityMemberKeys:key=>key==='linked-view'?['linked-owner']:[key],
  getIdentityPeople:key=>[{key}],
  getPersonPriceCondition:person=>({
    sources:person.key==='manual-person'?[{percent:10}]:
      person.key==='program-person'?[{percent:12,type:'program'}]:[],
  }),
  loyaltyNavigationItems:()=>[
    {id:'deposit'},{id:'certificate'},{id:'subscription'},
    {id:'referral'},{id:'bonus'},{id:'personal-account'},
  ],
  getDepositPrograms:()=>choices,getDepositInstances:()=>assigned,
  isActiveDepositAssignment:item=>item.status==='active',
  loadAllDeposits:async()=>assigned,loadDepositPrograms:async()=>choices,
  getCertificateAssignmentsForPerson:()=>[],
  getSubscriptionAssignmentsForPerson:()=>[],
  getReferralAssignmentsForPerson:()=>[],
  getBonusAssignmentsForPerson:()=>[],
});
assert.equal(helper.peopleHasAssignedDiscount({key:'manual-person'}),true);
assert.equal(helper.peopleHasAssignedDiscount({key:'program-person'}),true);
assert.equal(helper.peopleHasAssignedDiscount({key:'other-person'}),false);
assert.equal(helper.peopleAssignedPrograms({key:'program-person'}).has('deposit:hand'),true);
assert.equal(helper.peopleAssignedPrograms({key:'expired-person'}).size,0);
assert.equal(helper.peopleAssignedProgramCondition({key:'program-person'},[]).percent,12);
assert.equal(helper.peopleAssignedProgramCondition({key:'zero-person'},[]).percent,null);
assert.equal(helper.peopleAssignedProgramCondition({key:'linked-view'},[]).name,'Руки вверх');
assert.equal(helper.peopleAssignedProgramCondition({key:'expired-person'},[]),null);
assert.equal(helper.peopleAssignedProgramCondition({key:'manual-person'},[]),null);
assert.ok(helper.peopleProgramOptions([{key:'program-person'}]).some(x=>
  x.value==='deposit:hand'&&x.label==='Руки вверх'));
assert.ok(!helper.peopleProgramOptions([{key:'expired-person'}]).some(x=>x.value==='deposit:ended'));
assert.ok(!helper.peopleProgramOptions([{key:'program-person'}]).some(x=>x.label==='Личный счёт'));

function sourceBetween(start,end){
  const i=peopleSource.indexOf(start),j=peopleSource.indexOf(end,i+start.length);
  assert.ok(i>=0&&j>i,'Missing People filter section '+start);
  return peopleSource.slice(i,j);
}
const pick=({name='',label='',options=[]})=>
  '<select name="'+name+'" data-label="'+label+'">'+options.map(option=>
    '<option value="'+option.value+'">'+option.label+'</option>').join('')+'</select>';
const peopleUI=runInNewContext(sourceBetween('function peopleProgramSelect(','function openFilterSettings(')
  +'\n({peopleFilterFields})',{
  select:pick,field:({name})=>'<input name="'+name+'">', peopleProgramOptions:helper.peopleProgramOptions,
  getPeople:()=>[{key:'program-person'}],tagFilterOptions:()=>[],
  hasCurrentProceduresSnapshot:()=>true,procedureFilterOptions:()=>[],
  workplaceFilterOptions:()=>[],datePicker:()=>'',BIRTH_MONTH_OPTIONS:[],
});
const basic=peopleUI.peopleFilterFields({loyaltyMode:''});
const discounted=peopleUI.peopleFilterFields({loyaltyMode:'discount'});
const specific=peopleUI.peopleFilterFields({loyaltyMode:'program',loyaltyProgram:'deposit:hand'});
assert.match(basic,/name="peopleLoyaltyFilter"/);
for(const key of ['visitCount','paidTotal','debt'])for(const bound of ['Min','Max'])assert.ok(basic.includes('name="peopleMetric-'+key+bound+'"'));
for(const label of ['Без фильтра','Скидка','Программа'])assert.ok(basic.includes('>'+label+'</option>'));
assert.ok(!basic.includes('name="peopleLoyaltyProgramFilter"'));
assert.ok(!discounted.includes('name="peopleLoyaltyProgramFilter"'));
assert.match(specific,/name="peopleLoyaltyProgramFilter"/);
assert.ok(specific.includes('>Руки вверх</option>'));

const filterPeople=runInNewContext(sourceBetween('function applyPeopleFilters(','function tagFilterOptions(')
  +'\napplyPeopleFilters',{
    birthMonth:()=>0, recordFilterPersonKeys:()=>null,
    peopleHasAssignedDiscount:helper.peopleHasAssignedDiscount,
    peopleAssignedPrograms:helper.peopleAssignedPrograms,
    getIdentityMemberKeys:key=>[key],
  });
const persons=[
  {key:'manual-person',tags:[],emails:[]},
  {key:'program-person',tags:[],emails:[]},
  {key:'other-person',tags:[],emails:[]},
];
assert.deepEqual(Array.from(filterPeople(persons,{loyaltyMode:'discount'}),p=>p.key),
  ['manual-person','program-person']);
assert.deepEqual(Array.from(filterPeople(persons,{loyaltyMode:'program'}),p=>p.key),
  ['program-person']);
assert.deepEqual(Array.from(filterPeople(persons,{loyaltyMode:'program',loyaltyProgram:'deposit:hand'}),p=>p.key),
  ['program-person']);
const metrics=new Map([['manual-person',{visitCount:2,paidTotal:2000,debt:500}],['program-person',{visitCount:10,paidTotal:10000,debt:0}],['other-person',{visitCount:0,paidTotal:null,debt:null}]]);
for(const [criteria,want] of [[{visitCountMin:'5'},['program-person']],[{paidTotalMin:'1000',paidTotalMax:'3000'},['manual-person']],[{debtMax:'0'},['program-person']],[{visitCountMin:'1',debtMin:'100'},['manual-person']],[{paidTotalMin:'0'},['manual-person','program-person']]])assert.deepEqual(Array.from(filterPeople(persons,criteria,metrics),p=>p.key),want);
await helper.refreshPeopleLoyaltyData();
console.log('People loyalty filter PASS: one selector, conditional program, real assignments and discounts.');

const mobileFields=runInNewContext(sourceBetween('const PEOPLE_EDIT_COLUMNS=','function mobilePeopleFieldStorage(')+'\n({normalizeMobilePeopleFields})');
assert.deepEqual(Array.from(mobileFields.normalizeMobilePeopleFields(['gender','firstVisit','lastVisit','debt','gender','bad'])),['gender','firstVisit','lastVisit']);
assert.deepEqual(Array.from(mobileFields.normalizeMobilePeopleFields(['bad','discountPercent','discountPercent'])),['discountPercent']);
assert.deepEqual(Array.from(mobileFields.normalizeMobilePeopleFields(null)),[]);
const mobileHeader=read('ui/v2/header.js');
const mobileWorkspace=read('professional/workspace.js');
assert.ok(mobileHeader.includes("kind==='counter'&&role==='c'"));
assert.ok(mobileWorkspace.includes("contextRoot===surface&&!isV2DesktopWorkspace"));
assert.match(peopleSource,/else edit\.mobileColumns=\[\.\.\.chosen\];\s*edit\.active=true;popup\.v2Close\?\.\(\);refreshPeopleList\(root\);/,'Mobile editor uses selected columns in the existing table');
assert.match(peopleSource,/edit\.active&&edit\.mobileColumns\?edit\.mobileColumns\.includes\(c\.key\)/,'Selected fields control the editable columns');
assert.ok(peopleSource.includes("bindPeopleInlineControls(root,host,items)"));
assert.ok(peopleSource.includes("edit.mobileField=''"));
console.log('Mobile People field limit, single-field state and C counter source PASS');
