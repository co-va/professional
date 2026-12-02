import { getIdentityMemberKeys, getIdentityPeople, getPersonPriceCondition } from './data.js';
import { loyaltyNavigationItems } from '../loyalty/index.js';
import { getDepositPrograms, getDepositInstances, getPersonDepositPriceConditions, isActiveDepositAssignment, loadAllDeposits, loadDepositPrograms } from '../loyalty/deposit/data.js';
import { getCertificateAssignmentsForPerson } from '../loyalty/certificate/index.js';
import { getSubscriptionAssignmentsForPerson } from '../loyalty/subscription/index.js';
import { getReferralAssignmentsForPerson } from '../loyalty/referral/index.js';
import { getBonusAssignmentsForPerson } from '../loyalty/bonus/index.js';

const loyaltyTypeLabel = kind => loyaltyNavigationItems().find(item => item.id === kind)?.label || kind;
const text = value => String(value??'').trim();
const activeProgram = program => Boolean(program?.id) && !program?.archivedAt && (!program.status || program.status==='active');
function activeInstance(item){
  if(['closed','ended','expired','cancelled','paused','used'].includes(text(item?.status).toLowerCase()))return false;
  const expiry=text(item?.expiresAt).slice(0,10);
  // Some program types use a descriptive string (e.g. "Бессрочно"), not a date.
  if(/^\d{4}-\d{2}-\d{2}$/.test(expiry)){
    const now=new Date();
    const today=[now.getFullYear(),String(now.getMonth()+1).padStart(2,'0'),String(now.getDate()).padStart(2,'0')].join('-');
    if(expiry<today)return false;
  }
  return true;
}

export async function refreshPeopleLoyaltyData(){
  // Actual server assignments, not sample or automatic Personal Accounts.
  await Promise.all([loadAllDeposits(),loadDepositPrograms()]);
}

export function peopleHasAssignedDiscount(person={}){
  return getIdentityPeople(person.key).some(member => {
    const condition=getPersonPriceCondition(member);
    return Array.isArray(condition?.sources) && condition.sources.some(source=>Number(source?.percent)>0);
  });
}

export function peopleAssignedPrograms(person={}, {forDiscountGuard=false,includeInactive=false}={}){
  const allowed=new Set(loyaltyNavigationItems().map(item=>item.id));
  const result=new Map();
  const keys=new Set([person.key,...getIdentityMemberKeys(person.key)].map(text).filter(Boolean));
  if(!keys.size)return result;
  const add=(kind,program)=>{
    if(!allowed.has(kind)||!activeProgram(program))return;
    const id=text(program.id);
    if(id)result.set(kind+':'+id,{id:kind+':'+id,name:text(program.name)||loyaltyTypeLabel(kind),kind});
  };
  if(allowed.has('deposit')||forDiscountGuard){
    const catalog=new Map(getDepositPrograms().map(program=>[text(program.id),program]));
    for(const item of getDepositInstances()){
      const owner=item?.person||{};
      const key=text(owner.key||owner.personKey||owner.id||item.personKey);
      if(!keys.has(key))continue;
      const active=isActiveDepositAssignment(item);
      if(!active&&!includeInactive)continue;
      // The issued instance is the source of the title, as on the Person card.
      const id=text(item.programId)||text(item.depositId||item.id);
      if(!id)continue;
      const mapKey='deposit:'+id;
      const program=catalog.get(text(item.programId));
      // Prefer a currently active instance when the same offer was issued twice.
      if(result.get(mapKey)?.active&&!active)continue;
      result.set(mapKey,{id:mapKey,name:text(item.programName)||text(program?.name)||'Депозит',kind:'deposit',active,status:text(item.status)});
    }
  }
  for(const key of keys){
    if(allowed.has('certificate')){
      for(const {instance,program} of getCertificateAssignmentsForPerson(key,{includeHidden:true})){
        if(activeInstance(instance))add('certificate',program);
      }
    }
    if(allowed.has('subscription')){
      for(const {instance,program} of getSubscriptionAssignmentsForPerson(key,{includeHidden:true})){
        if(activeInstance(instance))add('subscription',program);
      }
    }
    if(allowed.has('referral')){
      for(const {relation,program} of getReferralAssignmentsForPerson(key,{includeHidden:true})){
        // A general eligibility program is not the same as a personal assignment.
        if(relation && activeInstance(relation))add('referral',program);
      }
    }
    if(allowed.has('bonus')){
      for(const {participant,program} of getBonusAssignmentsForPerson(key,{includeHidden:true})){
        if(participant && activeInstance(participant))add('bonus',program);
      }
    }
  }
  return result;
}

// Presentation includes issued deposit cards even when their pricing term ended.
export function peopleProgramDisplay(person={}){
  return [...peopleAssignedPrograms(person,{includeInactive:true}).values()].map(item=>{
    if(item.kind!=='deposit'||item.active)return item.name;
    const status=item.status==='expired'?'Списан':item.status==='closed'||item.status==='ended'?'Завершена':item.status==='paused'?'Приостановлена':'Не действует';
    return item.name+' · '+status;
  }).join(', ');
}

// Assignment and percentage are different concepts. A program with no
// percentage must still protect the personal discount editor.
export function peopleAssignedProgramCondition(person={},all=[]){
  const keys=new Set([person.key,...getIdentityMemberKeys(person.key)].map(text).filter(Boolean));
  const members=[person,...all.filter(member=>member.key!==person.key&&keys.has(text(member.key)))];
  const program=members.flatMap(member=>getPersonPriceCondition(member).sources||[]).find(source=>source.type==='program')
    || [...keys].flatMap(key=>getPersonDepositPriceConditions(key)).find(source=>source.type==='program');
  if(program)return program;
  const assigned=[...peopleAssignedPrograms(person,{forDiscountGuard:true}).values()];
  return assigned.length?{name:assigned.map(item=>item.name).join(', '),percent:null}:null;
}

export function peopleProgramOptions(people=[]){
  const programs=new Map();
  if(loyaltyNavigationItems().some(item=>item.id==='deposit')){
    for(const program of getDepositPrograms().filter(activeProgram)){
      programs.set('deposit:'+text(program.id),{id:'deposit:'+text(program.id),name:text(program.name)||'Депозит',kind:'deposit'});
    }
  }
  for(const person of Array.isArray(people)?people:[]){
    for(const [id,program] of peopleAssignedPrograms(person))programs.set(id,program);
  }
  const names=new Map();
  for(const program of programs.values())names.set(program.name,(names.get(program.name)||0)+1);
  return [...programs.values()].map(program=>({
    value:program.id,
    label:names.get(program.name)>1?program.name+' · '+loyaltyTypeLabel(program.kind):program.name,
  })).sort((a,b)=>a.label.localeCompare(b.label,'ru'));
}
