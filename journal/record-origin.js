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
export function indexCreationAccounts(people){
  const linked=new Map();
  for(const person of people)for(const account of person.accounts||[]){
    const id=String(account||'');
    if(id)linked.set(id,person);
  }
  return linked;
}

export function recordCreationDetails(record,{createdEvent=null,owner={},profile=null,peopleByAccount=null,timeZone=''}={}){
  const stored=record.createdBy;
  const actor=stored&&Object.values(stored).some(Boolean)?stored:createdEvent?.actor;
  const actorAccount=String(actor?.accountId||'');
  const creator=peopleByAccount?.get(actorAccount)||owner;
  const historicalName=String(record.historicalCreatorName||'').trim();
  const normalizedName=name=>/^(?:самозапись|онлайн[- ]запись|[-–—])$/iu.test(name)?'':name;
  // The booker and the participant are separate in a booking for someone else.
  const bookingName = String(stored?.booker?.name || createdEvent?.actor?.booker?.name || '').trim();
  const name=normalizedName(bookingName) || normalizedName(historicalName) || normalizedName(actorName(actor,{},creator,profile));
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
  return {
    channel,
    name:professional?'Администратор':name,
    displayName:professional?'Администратор':name||'Не указан',
    date:String(record.historicalCreatedDate||moment.date||''),
    time:String(record.historicalCreatedTime||moment.time||''),
  };
}
