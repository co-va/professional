import { apiRequest, apiResponseJson as payload } from '../../auth.js';
import { describePriceConditionConflict, resolvePersonPriceCondition } from '../price-condition.js';
import { localDateKey, termsActive } from './term-window.js';

let programs = [];
let deposits = [];
let allDepositsRequest = null;

function clone(value){return value==null?value:JSON.parse(JSON.stringify(value));}
function list(value){return Array.isArray(value)?value:[];}
function text(value){return String(value??'').trim();}
function numberValue(value){const number=Number(String(value??'').replace(',','.'));return Number.isFinite(number)?number:0;}
function percent(value){return Math.max(0,Math.min(100,numberValue(value)));}
async function refreshFinance(){
  const { refreshFinanceState } = await import('../../finance/index.js');
  return refreshFinanceState();
}

function personKeyOf(value={}){
  const person=value?.person&&typeof value.person==='object'?value.person:{};
  return text(person.key||person.personKey||person.id||value.personKey);
}

function normalizeDeposits(value){
  return list(value).map((item)=>{
    const deposit=clone(item);
    deposit.history=list(deposit.history).map((entry)=>({
      ...entry,
      direction:text(entry?.direction).toLowerCase(),
    }));
    deposit.discountPercent=percent(deposit.discountPercent);
    return deposit;
  });
}

function replacePersonDeposits(personKey='',values=[]){
  const key=text(personKey);
  const incoming=normalizeDeposits(values);
  deposits=[...deposits.filter((item)=>personKeyOf(item)!==key),...incoming];
  return incoming.map((item)=>clone(item));
}

function upsertDeposit(value=null){
  const normalized=normalizeDeposits(value?[value]:[])[0]||null;
  if(!normalized?.depositId)return normalized;
  const id=text(normalized.depositId);
  const index=deposits.findIndex((item)=>text(item?.depositId)===id);
  if(index>=0)deposits[index]=normalized;
  else deposits.push(normalized);
  return clone(normalized);
}

export function getDepositPrograms(){return programs.map((item)=>clone(item));}
export function getDepositInstances(){return deposits.map((item)=>clone(item));}

export function hydrateDepositInstances(values=[]){
  deposits=normalizeDeposits(values);
  return getDepositInstances();
}

// A deposit's right to a percentage belongs to its immutable terms. The
// DTO's discountPercent is calculated for TODAY, and must not price a later visit.
function depositRate(deposit=null){
  const terms=deposit?.terms||{};
  const mode=text(terms?.benefitType || deposit?.benefitMode).toLowerCase();
  if(mode && mode!=='discount')return 0;
  return percent(terms?.benefitValue ?? deposit?.discountPercent);
}

// One date-aware active-assignment predicate for pricing and Record selection.
export function isActiveDepositAssignment(deposit=null,at=new Date()){
  const status=text(deposit?.status);
  const day=localDateKey(at);
  const today=localDateKey();
  const historical=Boolean(day && today && day<today);
  const end=text(deposit?.terms?.termEndDate).slice(0,10);
  const naturallyExpired=/^\d{4}-\d{2}-\d{2}$/.test(end)&&end<today;
  const funded=text(deposit?.fundedAt).slice(0,10);
  // Only natural end-of-term expiry revives the historic assignment, not
  // an early closure/cancellation. Current terms and spendability are separate.
  return (status==='active' || (historical && status==='expired' && naturallyExpired))
    && (!funded || funded<=day)
    && termsActive(deposit?.terms,at);
}

export function getPersonDepositPriceConditions(personKey='',at=new Date()){
  const key=text(personKey);
  if(!key)return [];
  return deposits
    .filter((deposit)=>personKeyOf(deposit)===key
      && isActiveDepositAssignment(deposit,at)
      && depositRate(deposit)>0)
    .map((deposit)=>({
      type:'program',
      programType:'deposit',
      depositId:text(deposit.depositId),
      programId:text(deposit.programId),
      name:text(deposit.programName)||'Депозит',
      percent:depositRate(deposit),
    }));
}

export async function loadDepositPrograms(){
  const remote=await payload(await apiRequest('/auxiliary-state/loyalty'),'Не удалось загрузить депозитные программы');
  programs=list(remote.depositPrograms).map((item)=>clone(item));
  return getDepositPrograms();
}

export async function loadAllDeposits(){
  if(!allDepositsRequest){
    allDepositsRequest=apiRequest('/loyalty/deposits')
      .then((response)=>payload(response,'Не удалось загрузить депозиты'))
      .then((remote)=>{
        deposits=normalizeDeposits(remote);
        return getDepositInstances();
      })
      .finally(()=>{
        allDepositsRequest=null;
      });
  }
  return allDepositsRequest;
}

export async function saveDepositPrograms(next=[]){
  const values=list(next).map((item)=>clone(item));
  const nextIds=new Set(values.map((item)=>text(item?.id)).filter(Boolean));
  const removedProgramIds=programs.map((item)=>text(item?.id)).filter((id)=>id&&!nextIds.has(id));
  if(removedProgramIds.length){
    for(const programId of removedProgramIds){
      await payload(await apiRequest(`/loyalty/deposits/program/${encodeURIComponent(programId)}`,{method:'DELETE'}),'Не удалось полностью удалить депозитную программу');
    }
    await Promise.all([refreshFinance(),loadAllDeposits()]);
    return loadDepositPrograms();
  }
  const remote=await payload(await apiRequest('/auxiliary-state/depositPrograms',{
    method:'PUT',
    body:JSON.stringify({value:values}),
  }),'Не удалось сохранить депозитные программы');
  programs=list(remote.depositPrograms).map((item)=>clone(item));
  return getDepositPrograms();
}

export async function setProgramVisibility(programId, showToAll) {
  const now = new Date().toISOString();
  const next = getDepositPrograms().map((item) => String(item?.id) === String(programId)
    ? { ...item, showToAll: Boolean(showToAll), updatedAt: now }
    : item);
  await saveDepositPrograms(next);
}

// Leave already-issued cards as they are when moving from automatic to
// manual visibility. Only inherited visible cards need an explicit value.
let individualVisibilityWrites = Promise.resolve();
export function setIndividualDepositVisibility(programId, depositId, visibleToPerson) {
  const write = individualVisibilityWrites.then(async () => {
    await loadDepositPrograms();
    const program = getDepositPrograms().find(item => text(item.id) === text(programId));
    if (!program) throw new Error('Депозитная программа не найдена.');
    if (!visibleToPerson && program.showToAll !== false) {
      const issued = (await listAllDeposits()).filter(item => text(item.programId) === text(programId));
      const preserved = [];
      for (const card of issued) {
        if (text(card.depositId) === text(depositId) || typeof card.visibleToPersonOverride === 'boolean') continue;
        const saved = await updateDepositSettings(card.depositId, { visibleToPerson: true });
        if (saved?.visibleToPersonOverride !== true) throw new Error('Не удалось сохранить видимость ранее оформленной карты.');
        preserved.push(text(card.depositId));
      }
      const deposit = await updateDepositSettings(depositId, { visibleToPerson: false });
      await setProgramVisibility(programId, false);
      return { deposit, defaultVisible: false, preserved };
    }
    const deposit = await updateDepositSettings(depositId, { visibleToPerson });
    return { deposit, defaultVisible: program.showToAll !== false };
  });
  individualVisibilityWrites = write.catch(() => {});
  return write;
}

export async function listPersonDeposits(personKey='',asOf=''){
  const key=text(personKey);
  if(!key)return [];
  const date=localDateKey(asOf);
  const query=asOf && date ? '?at='+encodeURIComponent(date) : '';
  const values=await payload(await apiRequest(`/loyalty/deposits/person/${encodeURIComponent(key)}${query}`),'Не удалось загрузить депозиты');
  return replacePersonDeposits(key,values);
}

export async function listAllDeposits(){
  return loadAllDeposits();
}

async function assertPricePercentAvailable(programId='',person=null){
  const program=programs.find((item)=>text(item?.id)===text(programId))||null;
  const incomingPercent=text(program?.benefitType)==='discount'?percent(program?.benefitValue):0;
  if(incomingPercent<=0)return;
  const key=text(person?.key||person?.id);
  if(!key)return;
  await listPersonDeposits(key);
  const incoming={
    type:'program',
    programType:'deposit',
    programId:text(program?.id||programId),
    name:text(program?.name)||'Депозит',
    percent:incomingPercent,
  };
  // The new deposit supersedes an earlier personal percentage. Reject only
  // competing PROGRAM percentage sources; never treat the superseded manual
  // field as a second program.
  const condition=resolvePersonPriceCondition(null,[...getPersonDepositPriceConditions(key),incoming]);
  if(condition.conflict){
    throw new Error(`Процентная скидка задваивается: ${describePriceConditionConflict(condition)}. Оставьте один источник скидки и повторите оформление.`);
  }
}

// Assigning a program is an entitlement write, not a financial operation.
export async function assignDepositProgram({programId='',personKey=''}={}){
  const key = text(personKey);
  const program = text(programId);
  if (!key || !program) return null;
  const response = await apiRequest('/loyalty/deposits/assign',{
    method:'POST',
    body:JSON.stringify({ programId: program, personKey: key }),
  });
  if (response.status === 404) throw new Error('Назначение программ без оплаты пока недоступно.');
  const result = await payload(response, 'Не удалось присвоить программу');
  if (!result?.depositId || !['pending','active'].includes(result.status)) return null;
  return result.status === 'pending' ? upsertDeposit(result) : result;
}

export async function fundDeposit({programId='',person=null,amount=0,walletId='',walletName='',occurredAt=null}={}){
  if(!programId||!person?.key||!walletId||!occurredAt)return null;
  await assertPricePercentAvailable(programId,person);
  const result=await payload(await apiRequest('/loyalty/deposits/fund',{
    method:'POST',
    body:JSON.stringify({
      programId,
      person,
      amount,
      walletId,
      walletName,
      occurredAt:occurredAt instanceof Date?occurredAt.toISOString():occurredAt,
    }),
  }),'Не удалось оформить депозит');
  await refreshFinance();
  return upsertDeposit(result);
}

export async function fundExistingDeposit({depositId='',amount=0,walletId='',walletName='',occurredAt=null}={}){
  if(!depositId||!walletId||!occurredAt)return null;
  const result=await payload(await apiRequest(`/loyalty/deposits/${encodeURIComponent(depositId)}/fund`,{
    method:'POST',
    body:JSON.stringify({
      amount,walletId,walletName,
      occurredAt:occurredAt instanceof Date?occurredAt.toISOString():occurredAt,
    }),
  }),'Не удалось пополнить депозит');
  await refreshFinance();
  return upsertDeposit(result);
}

export async function correctDepositFunding({depositId='',operationId='',amount=0,walletId='',walletName='',occurredAt=null}={}){
  if(!depositId||!operationId||!walletId||!occurredAt)return null;
  const result=await payload(await apiRequest(`/loyalty/deposits/${encodeURIComponent(depositId)}/funding/${encodeURIComponent(operationId)}`,{
    method:'PUT',
    body:JSON.stringify({
      amount,walletId,walletName,
      occurredAt:occurredAt instanceof Date?occurredAt.toISOString():occurredAt,
    }),
  }),'Не удалось исправить внесение');
  await refreshFinance();
  return upsertDeposit(result);
}

export async function deleteDepositFunding({depositId='',operationId=''}={}){
  if(!depositId||!operationId)return null;
  const result=await payload(await apiRequest(`/loyalty/deposits/${encodeURIComponent(depositId)}/funding/${encodeURIComponent(operationId)}`,{
    method:'DELETE',
  }),'Не удалось удалить внесение');
  await refreshFinance();
  return upsertDeposit(result);
}

export async function updateDepositSettings(depositId='',settings={}){
  if(!depositId)return null;
  const result=await payload(await apiRequest(`/loyalty/deposits/${encodeURIComponent(depositId)}/settings`,{
    method:'PUT',body:JSON.stringify(settings),
  }),'Не удалось сохранить настройки депозита');
  return upsertDeposit(result);
}

export async function withdrawDeposit({depositId='',amount=0,walletId='',walletName='',reason='',occurredAt=null}={}){
  if(!depositId||!walletId||!occurredAt)return null;
  const result=await payload(await apiRequest(`/loyalty/deposits/${encodeURIComponent(depositId)}/withdraw`,{
    method:'POST',
    body:JSON.stringify({
      amount,
      walletId,
      walletName,
      reason,
      occurredAt:occurredAt instanceof Date?occurredAt.toISOString():occurredAt,
    }),
  }),'Не удалось вернуть остаток депозита');
  await refreshFinance();
  return upsertDeposit(result);
}

export async function deleteDeposit(depositId=''){
  const id=text(depositId);
  if(!id)return false;
  await payload(await apiRequest(`/loyalty/deposits/${encodeURIComponent(id)}`,{method:'DELETE'}),'Не удалось полностью удалить депозит');
  deposits=deposits.filter((item)=>text(item?.depositId)!==id);
  await refreshFinance();
  return true;
}
