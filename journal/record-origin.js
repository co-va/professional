import { normalizePhone } from '../core/phone/index.js';
import { personDisplay } from '../core/people/presentation.js';

const creationFormatters=new Map();

function formatter(timeZone){
  const key=timeZone||'UTC';
  if(!creationFormatters.has(key)){
    const options={year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'};
    let format;
    try{format=new Intl.DateTimeFormat('ru-RU',{...options,timeZone:key});}
    catch{format=new Intl.DateTimeFormat('ru-RU',{...options,timeZone:'UTC'});}
    creationFormatters.set(key,format);
  }
  return creationFormatters.get(key);
}

function isProfileActor(actor,profile){
  const profileId=String(actor?.profileId||'');
  const accountId=String(actor?.accountId||'');
  return Boolean(profile && (profileId && [profile.id,profile.key].map(String).includes(profileId)
    || accountId && accountId===String(profile.platformAccountId||'')));
}

export function splitMoment(value,timeZone=''){
  const date=new Date(String(value||''));
  if(!Number.isFinite(date.getTime()))return {date:'',time:''};
  const parts=formatter(timeZone).formatToParts(date);
  const key=Object.fromEntries(parts.map(part=>[part.type,part.value]));
  return {date:[key.year,key.month,key.day].join('-'),time:key.hour+':'+key.minute};
}
export function actorName(actor,record,person,profile){
  const name=String(actor?.name||actor?.displayName||'').trim();
  if(name)return name;
  const accountId=String(actor?.accountId||'');
  if(isProfileActor(actor,profile))
    return [profile.name,profile.surname].filter(Boolean).join(' ');
  if(accountId && Array.isArray(person?.accounts) && person.accounts.includes(accountId))
    return [person.name,person.surname].filter(Boolean).join(' ');
  return String(record?.historicalCreatorName||'');
}
const normalizedEmail = value => String(value || '').trim().toLowerCase();
const normalizedPersonName = value => String(value || '').trim().toLocaleLowerCase('ru').replace(/\s+/g,' ');

export function indexCreationPeople(people){
  const accounts=new Map(), phones=new Map(), emails=new Map();
  const add=(index,key,person)=>{
    if(!key)return;
    const matches=index.get(key)||new Set();
    matches.add(person);
    index.set(key,matches);
  };
  for (const person of people) {
    for(const account of person.accounts||[]) add(accounts,String(account||''),person);
    for(const phone of [...(person.phones||[]),person.phone]) add(phones,normalizePhone(phone),person);
    for(const email of [...(person.emails||[]),person.email]) add(emails,normalizedEmail(email),person);
  }
  return {accounts,phones,emails};
}

function resolveBooker(people,actorAccount,booker){
  const accounts=people?.accounts.get(actorAccount);
  if(accounts?.size===1)return [...accounts][0];
  const contacts=[
    accounts,
    people?.phones.get(normalizePhone(booker?.phone)),
    people?.emails.get(normalizedEmail(booker?.email)),
  ].filter(matches=>matches?.size);
  if(!contacts.length)return null;
  const candidates=[...contacts[0]].filter(person=>contacts.every(matches=>matches.has(person)));
  if(candidates.length===1)return candidates[0];
  const name=normalizedPersonName(booker?.name);
  if(!name)return null;
  const named=candidates.filter(person=>normalizedPersonName([person.name,person.surname].filter(Boolean).join(' '))===name);
  return named.length===1 ? named[0] : null;
}

export function recordCreationDetails(record,{createdEvent=null,owner={},profile=null,people=null,timeZone=''}={}){
  const stored=record.createdBy;
  const actor=stored&&Object.values(stored).some(Boolean)?stored:createdEvent?.actor;
  const actorAccount=String(actor?.accountId||createdEvent?.actor?.accountId||'');
  const booker=stored?.booker||createdEvent?.actor?.booker;
  // Never borrow a participant’s code just because they are on the visit.
  const creator=resolveBooker(people,actorAccount,booker)
    || (actorAccount && owner?.accounts?.includes(actorAccount) ? owner : null);
  const historicalName=String(record.historicalCreatorName||'').trim();
  const normalizedName=name=>/^(?:самозапись|онлайн[- ]запись|[-–—])$/iu.test(name)?'':name;
  // The booker and the participant are separate in a booking for someone else.
  const bookingName = String(booker?.name || '').trim();
  const canonicalName = [creator?.name,creator?.surname].filter(Boolean).join(' ').trim();
  const name=normalizedName(canonicalName || bookingName) || normalizedName(historicalName) || normalizedName(actorName(actor,{},creator,profile));
  const moment=splitMoment(record.createdAt||createdEvent?.at,timeZone);
  const source=String(record.source||createdEvent?.source||'').toLowerCase();
  const role=String(actor?.role||actor?.kind||actor?.type||'').toLowerCase();
  const professional=isProfileActor(actor,profile)||/^(admin|administrator|professional|profile)$/.test(role)
    // The Professional manual flow stores "journal"; older records use the
    // record service's "manual" default even without an explicit actor.
    || (['journal','manual'].includes(source)&&!/^(user|client|customer)$/.test(role));
  let channel = '';
  if (professional) channel = 'Professional';
  else if (source === 'account-journal'
    || (source === 'online-booking' && role === 'account' && actor?.bookingSessionId)) channel = 'Приложение клиента';
  else if (source === 'online-booking' && role === 'booking') channel = 'По ссылке';
  else if (source === 'online-booking') channel = 'Онлайн-запись';
  const code=professional||!creator?'':personDisplay(creator).uei;
  return {
    channel,
    code,
    name:professional?'Администратор':name,
    displayName:professional?'Администратор':[code,name].filter(Boolean).join(' ')||'Не указан',
    date:String(record.historicalCreatedDate||moment.date||''),
    time:String(record.historicalCreatedTime||moment.time||''),
  };
}
