import { apiRequest as request, apiResponseJson as responsePayload, getAuthToken } from '../../auth.js';
import { describePriceConditionConflict, resolvePersonPriceCondition } from '../price-condition.js';
import { localDateKey, termsActive } from './term-window.js';

let programs = [];
let deposits = [];
let allDepositsRequest = null;
let depositsRevision = 0;
export function invalidateDepositReadRevision(){depositsRevision++;allDepositsRequest=null;}
let programsRevision = 0;
let depositEpoch = 0;
const responseSessions = new WeakMap();
function depositSession(){return {token:getAuthToken(),epoch:depositEpoch};}
function assertDepositSession(session){
  if(!session||session.token!==getAuthToken()||session.epoch!==depositEpoch)
    throw new Error('Сеанс изменился. Откройте депозит заново.');
}
async function apiRequest(path,options){
  const session=depositSession();
  const response=await request(path,options);
  assertDepositSession(session);
  responseSessions.set(response,session);
  return response;
}
async function payload(response,message){
  const value=await responsePayload(response,message);
  assertDepositSession(responseSessions.get(response));
  return value;
}
if(typeof window!=='undefined')window.addEventListener('professional:auth-logout',()=>{
  depositEpoch++;depositsRevision++;programsRevision++;allDepositsRequest=null;deposits=[];programs=[];
});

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

function checkedDeposit(value,expected={}){
  if(!text(value?.depositId)||!Array.isArray(value.history)
    ||(expected.depositId&&text(value.depositId)!==text(expected.depositId))
    ||(expected.programId&&text(value.programId)!==text(expected.programId))
    ||(expected.personKey&&personKeyOf(value)!==text(expected.personKey))
    ||(expected.correctOperationId&&!value.history.some(entry=>text(entry.operationId)===text(expected.correctOperationId)&&entry.kind==='deposit-funding'))
    ||(expected.deletedOperationId&&value.history.some(entry=>text(entry.operationId)===text(expected.deletedOperationId))))
    throw new Error('Сервер не подтвердил данные депозита. Проверьте историю перед повтором.');
  return value;
}
function checkedDeposits(values){
  if(!Array.isArray(values))throw new Error('Не удалось загрузить депозиты.');
  const result=values.map(value=>checkedDeposit(value));
  if(new Set(result.map(value=>text(value.depositId))).size!==result.length)throw new Error('Не удалось загрузить депозиты.');
  return result;
}
function checkedPrograms(remote){
  if(!Array.isArray(remote?.depositPrograms))throw new Error('Не удалось получить подтверждённые депозитные программы.');
  return remote.depositPrograms;
}
async function confirmDepositWrite(value,expected={}){
  const session=depositSession();
  const saved=upsertDeposit(checkedDeposit(value,expected));
  let financeRefreshPending=false;
  try{await refreshFinance();}catch(error){
    financeRefreshPending=true;
    console.warn('Операция сохранена, но обновить кассу не удалось.',error);
  }
  assertDepositSession(session);
  return financeRefreshPending?{...saved,financeRefreshPending:true}:saved;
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
  depositsRevision++;
  return clone(normalized);
}

export function getDepositPrograms(){return programs.map((item)=>clone(item));}
export function getDepositInstances(){return deposits.map((item)=>clone(item));}

export function hydrateDepositInstances(values=[]){
  depositsRevision++;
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
  const session=depositSession(),revision=programsRevision;
  const remote=await payload(await apiRequest('/auxiliary-state/loyalty'),'Не удалось загрузить депозитные программы');
  assertDepositSession(session);
  if(revision!==programsRevision)return loadDepositPrograms();
  programs=checkedPrograms(remote).map((item)=>clone(item));
  return getDepositPrograms();
}

export async function loadAllDeposits(){
  const session=depositSession(), revision=depositsRevision;
  if(!allDepositsRequest||allDepositsRequest.session.token!==session.token||allDepositsRequest.session.epoch!==session.epoch||allDepositsRequest.revision!==revision){
    const pending={session,revision};
    pending.promise=apiRequest('/loyalty/deposits')
      .then(response=>payload(response,'Не удалось загрузить депозиты'))
      .then(remote=>{
        assertDepositSession(session);
        if(revision!==depositsRevision)return loadAllDeposits();
        deposits=normalizeDeposits(checkedDeposits(remote));
        return getDepositInstances();
      })
      .finally(()=>{if(allDepositsRequest===pending)allDepositsRequest=null;});
    allDepositsRequest=pending;
  }
  return allDepositsRequest.promise;
}

export async function saveDepositPrograms(next=[]){
  const session=depositSession();
  const values=list(next).map((item)=>clone(item));
  const nextIds=new Set(values.map((item)=>text(item?.id)).filter(Boolean));
  const removedProgramIds=programs.map((item)=>text(item?.id)).filter((id)=>id&&!nextIds.has(id));
  if(removedProgramIds.length){
    for(const programId of removedProgramIds){
      assertDepositSession(session);
      const receipt=await payload(await apiRequest(`/loyalty/deposits/program/${encodeURIComponent(programId)}`,{method:'DELETE'}),'Не удалось полностью удалить депозитную программу');
      if(receipt?.deleted!==true||text(receipt.programId)!==programId)throw new Error('Сервер не подтвердил удаление депозитной программы.');
      programsRevision++;depositsRevision++;
      programs=programs.filter(item=>text(item?.id)!==programId);
      deposits=deposits.filter(item=>text(item?.programId)!==programId);
    }
    const refreshed=await Promise.allSettled([refreshFinance(),loadAllDeposits(),loadDepositPrograms()]);
    assertDepositSession(session);
    if(refreshed.some(result=>result.status==='rejected'))console.warn('Программа удалена, не удалось обновить связанные данные.');
    return getDepositPrograms();
  }
  const remote=await payload(await apiRequest('/auxiliary-state/depositPrograms',{
    method:'PUT',
    body:JSON.stringify({value:values}),
  }),'Не удалось сохранить депозитные программы');
  assertDepositSession(session);
  const confirmed=checkedPrograms(remote);
  programsRevision++;
  programs=confirmed.map((item)=>clone(item));
  return getDepositPrograms();
}

export async function listPersonDeposits(personKey='',asOf=''){
  const key=text(personKey);
  if(!key)return [];
  const session=depositSession(),revision=depositsRevision;
  const date=localDateKey(asOf);
  const query=asOf && date ? '?at='+encodeURIComponent(date) : '';
  const values=await payload(await apiRequest(`/loyalty/deposits/person/${encodeURIComponent(key)}${query}`),'Не удалось загрузить депозиты');
  assertDepositSession(session);
  if(revision!==depositsRevision)return listPersonDeposits(key,asOf);
  return replacePersonDeposits(key,checkedDeposits(values));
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
  if (!['pending','active'].includes(result?.status)) throw new Error('Сервер не подтвердил присвоение программы.');
  const saved=checkedDeposit(result,{programId:program,personKey:key});
  return saved.status === 'pending' ? upsertDeposit(saved) : saved;
}

export async function fundDeposit({programId='',person=null,amount=0,walletId='',walletName='',occurredAt=null}={}){
  if(!programId||!person?.key||!walletId||!occurredAt)return null;
  const session=depositSession();
  await assertPricePercentAvailable(programId,person);
  assertDepositSession(session);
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
  return confirmDepositWrite(result,{programId,personKey:person.key});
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
  return confirmDepositWrite(result,{depositId});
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
  return confirmDepositWrite(result,{depositId,correctOperationId:operationId});
}

export async function deleteDepositFunding({depositId='',operationId=''}={}){
  if(!depositId||!operationId)return null;
  const result=await payload(await apiRequest(`/loyalty/deposits/${encodeURIComponent(depositId)}/funding/${encodeURIComponent(operationId)}`,{
    method:'DELETE',
  }),'Не удалось удалить внесение');
  return confirmDepositWrite(result,{depositId,deletedOperationId:operationId});
}

export async function updateDepositSettings(depositId='',settings={}){
  if(!depositId)return null;
  const result=await payload(await apiRequest(`/loyalty/deposits/${encodeURIComponent(depositId)}/settings`,{
    method:'PUT',body:JSON.stringify(settings),
  }),'Не удалось сохранить настройки депозита');
  return upsertDeposit(checkedDeposit(result,{depositId}));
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
  return confirmDepositWrite(result,{depositId});
}

export async function deleteDeposit(depositId=''){
  const id=text(depositId);
  if(!id)return false;
  const session=depositSession();
  const receipt=await payload(await apiRequest(`/loyalty/deposits/${encodeURIComponent(id)}`,{method:'DELETE'}),'Не удалось полностью удалить депозит');
  if(receipt?.deleted!==true||text(receipt.depositId)!==id)throw new Error('Сервер не подтвердил удаление депозита.');
  deposits=deposits.filter((item)=>text(item?.depositId)!==id);
  depositsRevision++;
  try{await refreshFinance();}catch(error){console.warn('Депозит удалён, но обновить кассу не удалось.',error);}
  assertDepositSession(session);
  return true;
}
