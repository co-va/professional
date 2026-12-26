import { normalizeStringList as normalizedPersonKeys } from '../ui/utils/values.js';
import { chatTime as messageTime } from '../ui/utils/date-time.js';
import { getCommunicationChannels, getCommunicationThread, getCommunicationThreads, sendCommunicationMessage } from '../core/communications/chat.js';
import {
  deleteBroadcastTemplate,
  deleteCommunicationGroup,
  getBroadcastTemplates,
  getCommunicationGroups,
  saveBroadcastTemplate,
  saveCommunicationGroup,
  sendBroadcast,
} from '../core/communications/broadcasts.js';
import { getPlatformSupportSummary, getPlatformSupportMessages, sendPlatformSupportMessage, markPlatformSupportRead } from '../core/communications/platform-support.js';
import { canUseCapability } from '../core/access.js';
import { getAuthToken } from '../core/auth.js';
import { getAllPeople, getPeople } from '../core/people/data.js';
import { phonesMatch } from '../core/phone/index.js';
import {
  button,
  checkList,
  collectCheckList,
  emptyState,
  field,
  initCheckList,
  v2ListEntries,
  v2ListEntry,
  modal,
  mountModal,
  openNotice,
  select,
  textareaField,
  escapeHtml,
} from '../ui/ui.js';
import { initMessageComposer, messageComposer, messageThread } from '../ui/chat/index.js';
import { openChatDropdown, mountChatList, mountChatThread, normalizeChatMessages } from '../core/chat/runtime.js';
import { OPERATIONS_MENU_ICON, HISTORY_ICON } from '../ui/buttons/index.js';
import { v2BackIcon } from '../ui/v2/z-affordance.js';
import { settingsPanel } from '../ui/settings/index.js';
import { formView } from '../ui/forms/index.js';

const PLATFORM_SUPPORT = Symbol('platform-support');
const isSupportThread = thread => Boolean(thread?.[PLATFORM_SUPPORT]);
function supportThread(summary, unavailable=false) {
  return {
    [PLATFORM_SUPPORT]:true, title:'Поддержка', channel:'IN_APP',
    body:summary?.body|| (unavailable?'Не удалось подключиться':'Связь с платформой'),
    createdAt:summary?.lastMessageAt||null, unreadCount:summary?.unreadCount||0,
    emptyContact:!summary?.lastMessageAt,
  };
}

function leaveSupport(root) {
  if(!root.hasAttribute('data-platform-support-active'))return;
  root.removeAttribute('data-platform-support-active');
  window.dispatchEvent(new CustomEvent('va-tools:platform-support-closed'));
}

function stopChatUpdates(state) {
  state.stopUpdates?.();
  state.stopUpdates=null;
}

const DIRECT_CHANNEL_LABELS = Object.freeze({
  PUSH: 'Чат',
  TELEGRAM: 'Telegram',
  EMAIL: 'Email',
});

function directChannelOptions(channels = [], { defaultPush = true } = {}) {
  const normalized = (Array.isArray(channels) ? channels : [])
    .map(directChannelValue)
    .filter((value) => DIRECT_CHANNEL_LABELS[value]);
  const available = new Set(normalized.length ? normalized : (defaultPush ? ['PUSH'] : []));
  return ['PUSH', 'TELEGRAM', 'EMAIL']
    .filter((value) => available.has(value))
    .map((value) => ({ value, label: DIRECT_CHANNEL_LABELS[value] }));
}

function threadAccountId(thread = {}) {
  const key=String(thread.threadKey||'');
  return key.startsWith('account:') ? key.slice(8) : String(thread.accountId||'');
}

function threadPerson(thread = {}) {
  const people=getAllPeople(),accountId=threadAccountId(thread);
  const phone=String(thread.personPhone||''),uei=String(thread.uei||'');
  const matches=people.filter(person=>thread.personKey ? String(person.key)===String(thread.personKey)
    : accountId ? (person.accounts||[]).includes(accountId)
    : !thread.externalThreadId&&phone&&uei&&phoneOf(person)===phone&&String(person.uei||'')===uei);
  return matches.length===1?matches[0]:null;
}

function threadTitle(thread = {}) {
  if(isSupportThread(thread))return 'Поддержка';
  const local=threadPerson(thread);
  if(local)return personName(local);
  return String(thread.display||thread.personPhone||(thread.externalThreadId?'Telegram':'Человек'));
}

function personName(person = {}) {
  return [person.name, person.surname].filter(Boolean).join(' ').trim() || person.phones?.[0] || 'Человек';
}

function phoneOf(person = {}) {
  return String((Array.isArray(person.phones) ? person.phones : []).find(Boolean) || '');
}


function directChannelValue(value) {
  const channel = String(value || '').trim().toUpperCase();
  if (channel === 'CHAT' || channel === 'IN_APP' || channel === 'PUSH') return 'PUSH';
  if (channel === 'TELEGRAM' || channel === 'EMAIL') return channel;
  return '';
}

function lastDirectChannel(messages = []) {
  const values = Array.isArray(messages) ? messages : [];
  for (let index = values.length - 1; index >= 0; index -= 1) {
    if (String(values[index]?.direction || '').toLowerCase() !== 'outbound') continue;
    const channel = directChannelValue(values[index]?.channel);
    if (channel) return channel;
  }
  return 'PUSH';
}

const CHAT_SEARCH_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="10" cy="10" r="6"/><path d="m15 15 5 5"/></svg>';

function renderChatSurface(root, {
  title = 'Чат',
  photo = '',
  a = { kind: 'settings', data: 'data-chat-settings', aria: 'Настройки чата' },
  body = '',
  actions = [],
  mode = '',
} = {}) {
  const action = (slot, icon) => slot ? `<button type="button" class="professional-chat-action" ${slot.data} aria-label="${escapeHtml(slot.aria || '')}">${icon}</button>` : '';
  root.innerHTML = `<header class="professional-chat-header">
    <button type="button" class="professional-chat-action" data-chat-back aria-label="Назад">${v2BackIcon()}</button>
    ${photo?`<img class="professional-chat-avatar" src="${escapeHtml(photo)}" alt="">`:'' }<h1>${escapeHtml(title)}</h1>${action(a, a?.kind==='search' ? CHAT_SEARCH_ICON : OPERATIONS_MENU_ICON)}${actions.map(item=>action(item,item.icon)).join('')}
  </header><div data-chat-channel-header></div>
  ${a?.kind==='search'?'<div data-chat-thread-search hidden><input type="search" class="professional-chat-search" placeholder="Поиск по переписке" aria-label="Поиск по переписке"></div>':''}
  <main class="professional-chat-body${mode ? ' professional-chat-body--'+mode : ''}">${body}</main>`;
  root.querySelector('[data-chat-back]')?.addEventListener('click', root.chatBack);
  initMessageComposer(root);
}

function peopleList() {
  return getAllPeople().filter(person=>person.key);
}

function personByKey(key) {
  return peopleList().find(person=>String(person.key)===String(key))||null;
}

function contactThread(person) {
  const accounts=[...new Set(person.accounts||[])];
  return { personKey:person.key, personPhone:phoneOf(person), uei:person.uei||'',
    accountId:accounts.length===1?accounts[0]:'', display:personName(person), emptyContact:true };
}

// History stays authoritative. Contacts without a thread are read-only list entries,
// matched only through an exact account or unambiguous legacy thread identity.
function mergeContactThreads(threads) {
  const history=Array.isArray(threads)?threads:[];
  const people=peopleList();
  const historyKeys=new Set(history.map(thread=>String(thread.threadKey||'')).filter(Boolean));
  const contactKeys=new Set();
  const empty=getPeople().filter(person=>person.key).filter(person=>{
    const accounts=[...new Set(person.accounts||[])];
    if(accounts.some(id=>historyKeys.has('account:'+id)))return false;
    const account=accounts.length===1?'account:'+accounts[0]:'';
    if(account&&contactKeys.has(account))return false;
    if(account)contactKeys.add(account);
    if(!accounts.length){
      const exact=[person.uei&&'uei:'+person.uei,phoneOf(person)&&'phone:'+phoneOf(person)].filter(Boolean);
      if(exact.some(key=>historyKeys.has(key)&&people.filter(other=>key==='uei:'+other.uei||key==='phone:'+phoneOf(other)).length===1))return false;
    }
    return true;
  });
  return [...history,...empty.map(contactThread)];
}

function recipientLabel(recipient = {}) {
  if (recipient.mode === 'many') return `Выбрано: ${recipient.personKeys?.length || 0}`;
  if (recipient.mode === 'group') return recipient.groupName || 'Группа';
  if (recipient.mode === 'all') return 'Все люди';
  return 'Получатели';
}

async function chooseTemplate(input) {
  const templates = await getBroadcastTemplates();
  if (!templates.length) return;
  const layer = mountModal(document.body, modal(v2ListEntries(templates.map((template, index) => v2ListEntry({
    title: template.name,
    subtitle: template.body,
    data: `data-chat-template="${index}"`,
    aria: `Выбрать шаблон ${template.name}`,
  }))), { title: 'Шаблоны', variant: 'q', surface: 'app' }));
  layer?.querySelectorAll('[data-chat-template]').forEach((node) => node.addEventListener('click', () => {
    const template = templates[Number(node.dataset.chatTemplate)];
    if (template && input) input.value = template.body || '';
    layer.remove();
    input?.focus();
  }));
}

async function renderCompose(root, state, recipient) {
  leaveSupport(root);stopChatUpdates(state);
  const request = ++state.request;
  state.view = 'compose';
  state.recipient = recipient;
  renderChatSurface(root, {
    title: 'Рассылка',
    body: `
      <div class="action-block"><strong>Кому: ${recipientLabel(recipient)}</strong></div>
      ${select({label:'Канал',name:'broadcastChannel',value:'TELEGRAM',options:[
        {value:'TELEGRAM',label:'Telegram'},{value:'EMAIL',label:'Email'},
      ]})}
      ${button('Выбрать шаблон', { variant: 'secondary', data: 'data-profile-template-choose' })}
      ${messageComposer({placeholder:'Написать сообщение...',attachments:false})}
    `,
  });
  root.querySelector('[data-chat-settings]')?.addEventListener('click', () => openProfileChatSettings(root, state));
  const form = root.querySelector('[data-message-composer]');
  const input = form?.querySelector('[name="message"]');
  root.querySelector('[data-profile-template-choose]')?.addEventListener('click', () => void chooseTemplate(input));
  form?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const body = String(input?.value || '').trim();
    if (!body) return;
    const submit = form.querySelector('button[type="submit"]');
    if (submit) submit.disabled = true;
    try {
      await sendBroadcast({
        channel: String(root.querySelector('[name="broadcastChannel"]')?.value || 'TELEGRAM'),
        all: recipient.mode === 'all',
        personKeys: recipient.mode === 'many' ? recipient.personKeys || [] : [],
        groupId: recipient.mode === 'group' ? recipient.groupId || '' : '',
        name: recipientLabel(recipient),
        body,
      });
      if (root.isConnected && request === state.request) await renderThreads(root, state);
    } catch (error) {
      if (submit) submit.disabled = false;
      openNotice({
        title: 'Сообщение не отправлено',
        message: error instanceof Error && error.message ? error.message : 'Не удалось отправить сообщение',
        action: 'Закрыть',
        variant: 'technical',
      });
    }
  });
}

function recipientOptions(root, state) {
  const layer = mountModal(document.body, modal(settingsPanel([
    { label: 'Несколько людей', data: 'data-recipient-many' },
    { label: 'Группа', data: 'data-recipient-group' },
    { label: 'Все люди', data: 'data-recipient-all' },
  ]), { title: 'Кому?', variant: 'x', surface: 'app' }));
  layer?.querySelector('[data-recipient-many]')?.addEventListener('click', () => { layer.remove(); void chooseMany(root, state); });
  layer?.querySelector('[data-recipient-group]')?.addEventListener('click', () => { layer.remove(); void chooseGroup(root, state); });
  layer?.querySelector('[data-recipient-all]')?.addEventListener('click', () => { layer.remove(); void renderCompose(root, state, { mode: 'all' }); });
}

async function chooseMany(root, state) {
  const people = peopleList();
  const content = `<div class="form-grid">${checkList(people.map((person) => ({ value: person.key, label: personName(person), secondary: phoneOf(person) })))}${button('Далее', { data: 'data-recipient-many-next' })}</div>`;
  const layer = mountModal(document.body, modal(content, { title: 'Несколько людей', variant: 'q', surface: 'app' }));
  if (!layer) return;
  initCheckList(layer);
  layer.querySelector('[data-recipient-many-next]')?.addEventListener('click', () => {
    const personKeys = collectCheckList(layer);
    if (!personKeys.length) return;
    layer.remove();
    void renderCompose(root, state, { mode: 'many', personKeys });
  });
}

async function chooseGroup(root, state) {
  const groups = await getCommunicationGroups();
  const layer = mountModal(document.body, modal(groups.length ? v2ListEntries(groups.map((group, index) => v2ListEntry({
    title: group.name,
    subtitle: `${group.personKeys?.length || 0} людей`,
    data: `data-recipient-group-choice="${index}"`,
  }))) : emptyState('Групп пока нет', 'Создайте группу в настройках чата.'), { title: 'Группа', variant: 'q', surface: 'app' }));
  layer?.querySelectorAll('[data-recipient-group-choice]').forEach((node) => node.addEventListener('click', () => {
    const group = groups[Number(node.dataset.recipientGroupChoice)];
    if (!group) return;
    layer.remove();
    void renderCompose(root, state, { mode: 'group', groupId: group.id, groupName: group.name });
  }));
}

async function editGroup(group = null) {
  const people = peopleList();
  const content = formView(`
    ${field({ label: 'Название группы', name: 'name', value: group?.name || '', required: true })}
    ${checkList(people.map((person) => ({ value: person.key, label: personName(person), secondary: phoneOf(person), checked: (group?.personKeys || []).includes(person.key) })))}
    ${button('Сохранить', { type: 'submit' })}
    ${group?.id ? button('Удалить группу', { type: 'button', variant: 'danger', data: 'data-group-delete' }) : ''}
  `, { className: 'form-grid', data: 'data-group-form' });
  const layer = mountModal(document.body, modal(content, { title: group ? group.name : 'Новая группа', variant: 'q', surface: 'app' }));
  if (!layer) return;
  initCheckList(layer);
  const form = layer.querySelector('[data-group-form]');
  form?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const data = new FormData(form);
    const personKeys = collectCheckList(layer);
    await saveCommunicationGroup({ id: group?.id || '', name: data.get('name'), personKeys });
    layer.remove();
    await manageGroups();
  });
  layer.querySelector('[data-group-delete]')?.addEventListener('click', async () => {
    await deleteCommunicationGroup(group.id);
    layer.remove();
    await manageGroups();
  });
}

async function manageGroups() {
  const groups = await getCommunicationGroups();
  const content = `<div class="form-grid">${button('Новая группа', { data: 'data-group-new' })}${groups.length ? v2ListEntries(groups.map((group, index) => v2ListEntry({ title: group.name, subtitle: `${group.personKeys?.length || 0} людей`, data: `data-group-edit="${index}"` }))) : emptyState('Групп пока нет', 'Создайте первую группу людей.')}</div>`;
  const layer = mountModal(document.body, modal(content, { title: 'Группы', variant: 'q', surface: 'app' }));
  layer?.querySelector('[data-group-new]')?.addEventListener('click', () => { layer.remove(); void editGroup(); });
  layer?.querySelectorAll('[data-group-edit]').forEach((node) => node.addEventListener('click', () => {
    const group = groups[Number(node.dataset.groupEdit)];
    layer.remove();
    void editGroup(group);
  }));
}

async function editTemplate(template = null) {
  const content = formView(`
    ${field({ label: 'Название шаблона', name: 'name', value: template?.name || '', required: true })}
    ${textareaField({ label: 'Текст сообщения', name: 'body', value: template?.body || '', required: true, rows: 6 })}
    ${button('Сохранить', { type: 'submit' })}
    ${template?.id ? button('Удалить шаблон', { type: 'button', variant: 'danger', data: 'data-template-delete' }) : ''}
  `, { className: 'form-grid', data: 'data-template-form' });
  const layer = mountModal(document.body, modal(content, { title: template ? template.name : 'Новый шаблон', variant: 'q', surface: 'app' }));
  const form = layer?.querySelector('[data-template-form]');
  form?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const data = new FormData(form);
    await saveBroadcastTemplate({ id: template?.id || '', name: data.get('name'), body: data.get('body') });
    layer.remove();
    await manageTemplates();
  });
  layer?.querySelector('[data-template-delete]')?.addEventListener('click', async () => {
    await deleteBroadcastTemplate(template.id);
    layer.remove();
    await manageTemplates();
  });
}

async function manageTemplates() {
  const templates = await getBroadcastTemplates();
  const content = `<div class="form-grid">${button('Новый шаблон', { data: 'data-template-new' })}${templates.length ? v2ListEntries(templates.map((template, index) => v2ListEntry({ title: template.name, subtitle: template.body, data: `data-template-edit="${index}"` }))) : emptyState('Шаблонов пока нет', 'Создайте первый шаблон сообщения.')}</div>`;
  const layer = mountModal(document.body, modal(content, { title: 'Шаблоны', variant: 'q', surface: 'app' }));
  layer?.querySelector('[data-template-new]')?.addEventListener('click', () => { layer.remove(); void editTemplate(); });
  layer?.querySelectorAll('[data-template-edit]').forEach((node) => node.addEventListener('click', () => {
    const template = templates[Number(node.dataset.templateEdit)];
    layer.remove();
    void editTemplate(template);
  }));
}

function openProfileChatSettings(root, state) {
  openChatDropdown(root.querySelector('[data-chat-settings]'), 'Настройки сообщений', [
    ...(state.restricted?[]:[
      { label: 'Рассылка', data: 'data-chat-new-message', action: () => recipientOptions(root, state) },
      { label: 'Группы людей', data: 'data-chat-groups', action: () => void manageGroups() },
      { label: 'Шаблоны сообщений', data: 'data-chat-templates', action: () => void manageTemplates() },
    ]),
    ...(canUseCapability('notifications.access')?[{label:'Уведомления',data:'data-chat-notifications-open',action:()=>void renderNotifications(root,state)}]:[]),
  ], item=>item.action());
}

async function renderNotifications(root,state) {
  if(!canUseCapability('notifications.access'))return;
  leaveSupport(root);stopChatUpdates(state);
  const request=++state.request;
  state.view='notifications';
  renderChatSurface(root,{title:'Уведомления',a:null,actions:[{data:'data-notification-delivery-report',aria:'Журнал доставки',icon:HISTORY_ICON},{data:'data-notification-card-info',aria:'О доставке уведомлений',icon:'<span aria-hidden="true">i</span>'}],mode:'notifications',body:'<div data-chat-notifications></div>'});
  const host=root.querySelector('[data-chat-notifications]');
  const {renderChatNotificationSettings}=await import('../settings/notifications/notifications.js');
  if(root.isConnected&&request===state.request&&canUseCapability('notifications.access'))renderChatNotificationSettings(host);
}

function targetIsAmbiguous(thread, phone, uei) {
  if(thread.externalThreadId)return false;
  const people=peopleList();
  const person=thread.personKey?personByKey(thread.personKey):null;
  const account=threadAccountId(thread);
  if(person&&(person.accounts||[]).length>1)return true;
  const owners=people.filter(other=>
    (phone&&(other.phones||[]).some(value=>phonesMatch(value,phone)))||
    (uei&&String(other.uei||'')===uei));
  if(account)return owners.some(other=>(other.accounts||[]).length>0&&!(other.accounts||[]).includes(account))
    || owners.filter(other=>!(other.accounts||[]).length).length>0&&owners.length>1;
  return owners.length>1;
}

function bindThreadSearch(root, load, { viewer='profile', preserveScroll=false, onHistoryVisible=()=>{} }={}) {
  const toggle=root.querySelector('[data-chat-find]');
  const wrapper=root.querySelector('[data-chat-thread-search]');
  const input=wrapper?.querySelector('input');
  const log=root.querySelector('[data-chat-log]');
  if(!toggle||!input||!log)return;
  let initial=log.innerHTML,originalIds=new Set([...log.querySelectorAll('[data-message-id]')].map(el=>el.dataset.messageId));
  let revision=0,timer=0,scroll=log.scrollTop,historyLoaded=false;
  const restore=()=>{log.innerHTML=initial;log.scrollTop=scroll===Infinity?log.scrollHeight:scroll;onHistoryVisible();};
  const close=(id='')=>{
    if(wrapper.hidden)return;
    wrapper.hidden=true;toggle.setAttribute('aria-expanded','false');
    clearTimeout(timer);revision++;input.value='';restore();
    if(id) [...log.querySelectorAll('[data-message-id]')].find(el=>el.dataset.messageId===id)?.scrollIntoView({block:'center'});
  };
  toggle.setAttribute('aria-expanded','false');
  toggle.addEventListener('click',()=>{
    if(!wrapper.hidden){close();return;}
    scroll=log.scrollTop;wrapper.hidden=false;toggle.setAttribute('aria-expanded','true');input.focus();
  });
  root.querySelector('[data-message-composer]')?.addEventListener('focusin',()=>close());
  root.querySelector('[data-message-composer]')?.addEventListener('click',()=>close());
  log.addEventListener('click',event=>{
    if(!input.value.trim()){close();return;}
    const id=event.target.closest('[data-message-id]')?.dataset.messageId;
    if(id&&originalIds.has(id))close(id);
  });
  const dismissOnScroll=()=>{if(!input.value.trim())close();};
  log.addEventListener('wheel',dismissOnScroll,{passive:true});
  log.addEventListener('touchmove',dismissOnScroll,{passive:true});
  input.addEventListener('input',()=>{
    clearTimeout(timer);
    const version=++revision,q=input.value.trim();
    if(!q){restore();return;}
    log.innerHTML=emptyState('Поиск','Ищем в переписке…');
    timer=setTimeout(async()=>{
      if(!log.isConnected||version!==revision)return;
      try{
        const rows=normalizeChatMessages(await load(q));
        if(!log.isConnected||version!==revision)return;
        log.innerHTML=rows.length?messageThread(rows,{viewer}):emptyState('Ничего не найдено','Попробуйте другой запрос.');
        log.scrollTop=log.scrollHeight;
      }catch(error){
        if(log.isConnected&&version===revision)log.innerHTML=emptyState('Поиск недоступен',error instanceof Error?error.message:'Не удалось выполнить поиск');
      }
    },250);
  });
  const updateHistory=(messages,error=null)=>{
    const rows=normalizeChatMessages(messages);
    const before=log.scrollTop,nearBottom=log.scrollHeight-log.clientHeight-before<40;
    initial=rows.length?messageThread(rows,{viewer}):error?emptyState('Переписка недоступна','Откройте диалог ещё раз.'):emptyState('Сообщений пока нет','Напишите первое сообщение.');
    originalIds=new Set(rows.map(row=>String(row.id||'')));
    log.setAttribute('aria-busy','false');
    if(!preserveScroll||!historyLoaded||nearBottom)scroll=Infinity;
    else if(!input.value.trim())scroll=before;
    historyLoaded=true;
    if(!input.value.trim())restore();
  };
  updateHistory.isShowingHistory=()=>!input.value.trim();
  return updateHistory;
}

async function openThread(root, state, thread, previousMessages=[]) {
  leaveSupport(root);stopChatUpdates(state);
  const request = ++state.request;
  state.view = 'thread';
  state.thread = thread;
  const phone = String(thread?.personPhone || '').trim();
  const uei = String(thread?.uei || '').trim();
  const externalThreadId = String(thread?.externalThreadId || '').trim();
  const title = threadTitle(thread),photo=threadPerson(thread)?.photo||'';
  if ((!phone&&!uei&&!externalThreadId)||targetIsAmbiguous(thread,phone,uei)) {
    renderChatSurface(root,{title,photo,a:null,body:emptyState('Чат недоступен',!phone&&!uei&&!externalThreadId
      ? 'У контакта нет доступных данных для связи.' : 'Контакт связан с несколькими аккаунтами. Нельзя выбрать получателя однозначно.')});
    return;
  }

  let messages=previousMessages,pendingMessage=null,revision=0,refreshBusy=false,loaded=false;
  const token=getAuthToken(),target={phone,uei,externalThreadId},valid=()=>root.isConnected&&request===state.request&&getAuthToken()===token;
  const {setChannels}=mountChatThread(root,{
    title,messages,viewer:'profile',pending:true,immediateSend:true,
    surface:surface=>renderChatSurface(root,{...surface,photo,a:{kind:'search',data:'data-chat-find',aria:'Поиск по переписке'}}),
    onSend:async({body,attachments,channel})=>{
      revision++;
      pendingMessage={id:'pending-send',body,attachments,direction:'outbound',status:'processing',createdAt:new Date().toISOString()};
      draw();
      try{
        const sent=await sendCommunicationMessage({channel,...target,body,attachments});
        if(!sent?.id)throw new Error('Сервер не подтвердил сообщение. Проверьте переписку перед повтором.');
        if(valid())messages=[...messages.filter(row=>row.id!==sent.id),sent];
      }finally{
        pendingMessage=null;revision++;
        if(valid()){draw();void refresh();window.dispatchEvent(new CustomEvent('va-tools:chat-unread-refresh'));}
      }
    },
  });
  const updateHistory=bindThreadSearch(root,q=>getCommunicationThread({...target,q,limit:1000}),{preserveScroll:true});
  const draw=()=>{updateHistory?.(pendingMessage?[...messages,pendingMessage]:messages);const log=root.querySelector('[data-chat-log]');if(log)log.scrollTop=log.scrollHeight;};
  const refresh=async()=>{
    if(!valid()||document.hidden||refreshBusy||pendingMessage||!updateHistory?.isShowingHistory())return;
    const started=revision;refreshBusy=true;
    try{
      const rows=await getCommunicationThread(target);
      if(!valid()||started!==revision)return;
      const key=row=>JSON.stringify([row.id,row.status,row.readAt,row.deliveredAt,row.sentAt,row.failedAt,row.body,row.editedAt,row.deletedAt]);
      const changed=!loaded||rows.length!==messages.length||rows.some((row,i)=>key(row)!==key(messages[i]));
      const seen=new Set(messages.map(row=>row.id));
      const received=!loaded||rows.some(row=>row.direction==='inbound'&&!seen.has(row.id));
      messages=rows;loaded=true;
      if(changed)updateHistory?.(rows);
      if(received)window.dispatchEvent(new CustomEvent('va-tools:chat-unread-refresh'));
    }catch(error){if(valid()&&!loaded&&!pendingMessage)updateHistory?.(messages,error);}
    finally{refreshBusy=false;if(valid()&&started!==revision&&!pendingMessage)void refresh();}
  };
  const onVisible=()=>{if(!document.hidden)void refresh();};
  const onPush=event=>{if(event.data?.type==='va-tools:push-unread')onVisible();};
  window.addEventListener('focus',onVisible);
  document.addEventListener('visibilitychange',onVisible);
  navigator.serviceWorker?.addEventListener?.('message',onPush);
  const timer=window.setInterval(onVisible,5000);
  state.stopUpdates=()=>{
    window.clearInterval(timer);
    window.removeEventListener('focus',onVisible);
    document.removeEventListener('visibilitychange',onVisible);
    navigator.serviceWorker?.removeEventListener?.('message',onPush);
  };
  await Promise.all([
    refresh(),
    getCommunicationChannels(target).then(result=>{
      if(!valid())return;
      const channelOptions = directChannelOptions(result?.channels, { defaultPush: false });
      const previousChannel = lastDirectChannel(messages);
      const channel = channelOptions.some((option) => option.value === 'PUSH') ? 'PUSH'
        : channelOptions.some((option) => option.value === previousChannel) ? previousChannel
        : (channelOptions[0]?.value || '');
      setChannels(channelOptions,channel);
    }).catch(()=>{if(valid())setChannels([],'');}),
  ]);
}

async function openSupportThread(root,state,previousMessages=[]) {
  stopChatUpdates(state);
  const request=++state.request;
  root.setAttribute('data-platform-support-active','');
  state.view='support';state.thread=supportThread(state.supportSummary);
  const token=getAuthToken(),valid=()=>root.isConnected&&request===state.request&&getAuthToken()===token;
  let messages=previousMessages,pendingSend=null,readBusy=false,refreshBusy=false,ready=false,timer;
  const acknowledged=new Set();
  const {setChannels}=mountChatThread(root,{
    title:'Поддержка',messages,viewer:'account',pending:true,showChannelHeader:false,supportFiles:true,
    surface:surface=>renderChatSurface(root,{...surface,a:{kind:'search',data:'data-chat-find',aria:'Поиск по переписке'}}),
    onSend:async({body,attachments})=>{
      const signature=JSON.stringify({body,attachments});
      if(!pendingSend||pendingSend.signature!==signature)pendingSend={signature,id:crypto.randomUUID()};
      const sent=await sendPlatformSupportMessage({body,attachments,clientMessageId:pendingSend.id});
      pendingSend=null;
      if(valid())void openSupportThread(root,state,[...messages.filter(row=>row.id!==sent.id),sent]);
    },
  });
  const acknowledgeObserved=async()=>{
    if(!valid()||document.hidden||readBusy||!updateHistory?.isShowingHistory())return;
    // Acknowledge only IDs in the ordinary rendered support history, never a
    // summary, search result, unseen page, or another account's messages.
    const ids=messages.filter(row=>row.direction!=='inbound'&&row.channel==='IN_APP'&&!row.readAt&&!acknowledged.has(row.id)).map(row=>row.id);
    if(!ids.length)return;
    readBusy=true;
    try{
      const result=await markPlatformSupportRead(ids);
      if(!valid()||!result)return;
      ids.forEach(id=>acknowledged.add(id));
      const notices=ids.filter(id=>id.startsWith('notice:')).map(id=>id.slice(7));
      if(notices.length)window.dispatchEvent(new CustomEvent('va-tools:platform-support-notices-read',{detail:notices}));
      window.dispatchEvent(new CustomEvent('va-tools:chat-unread-refresh'));
    }catch{
      // Keep the indicator until the server confirms the exact receipt.
    }finally{readBusy=false;}
  };
  const updateHistory=bindThreadSearch(root,q=>getPlatformSupportMessages({q,limit:1000}),{
    viewer:'account',preserveScroll:true,onHistoryVisible:()=>void acknowledgeObserved(),
  });
  const signature=rows=>JSON.stringify(rows.map(row=>[row.id,row.status,row.readAt,row.deliveredAt,row.createdAt]));
  const refresh=async()=>{
    if(!valid()||document.hidden||refreshBusy)return;
    refreshBusy=true;
    try{
      const rows=await getPlatformSupportMessages();
      if(!valid())return;
      const changed=!ready||signature(rows)!==signature(messages);
      messages=rows;
      if(changed)updateHistory?.(rows);
      if(!ready){setChannels([{value:'CHAT',label:'Чат'}],'CHAT');ready=true;}
      void acknowledgeObserved();
    }catch(error){
      if(valid()&&!ready){updateHistory?.(messages,error);setChannels([],'');}
    }finally{refreshBusy=false;}
  };
  const onVisible=()=>{if(!document.hidden)void refresh();};
  const onPush=event=>{if(event.data?.type==='va-tools:push-unread')onVisible();};
  window.addEventListener('focus',onVisible);
  document.addEventListener('visibilitychange',onVisible);
  navigator.serviceWorker?.addEventListener?.('message',onPush);
  timer=window.setInterval(onVisible,15_000);
  state.stopUpdates=()=>{
    window.clearInterval(timer);
    window.removeEventListener('focus',onVisible);
    document.removeEventListener('visibilitychange',onVisible);
    navigator.serviceWorker?.removeEventListener?.('message',onPush);
  };
  await refresh();
}

async function renderThreads(root,state) {
  leaveSupport(root);stopChatUpdates(state);
  const request=++state.request;
  state.view='threads';state.thread=null;
  let normalThreads=state.normalThreads||[],normalLoaded=Boolean(state.normalThreads),normalFailed=false,supportFailed=false;
  const valid=()=>root.isConnected&&request===state.request;
  const rows=()=>[supportThread(state.supportSummary,supportFailed),...(state.restricted?[]:mergeContactThreads(normalThreads))];
  const list=mountChatList(root,{
    title:'Чат',threads:rows(),query:state.listQuery||={},
    surface:surface=>renderChatSurface(root,surface),
    onSettings:()=>openProfileChatSettings(root,state),
    onOpenThread:thread=>isSupportThread(thread)?void openSupportThread(root,state):void openThread(root,state,thread),
    threadPinned:isSupportThread,
    threadTitle,
    threadSubtitle:thread=>isSupportThread(thread)?thread.body:thread.emptyContact
      ?normalLoaded?'Нет переписки':normalFailed?'Переписка не загружена':''
      :thread.body||(Array.isArray(thread.attachments)&&thread.attachments.length?'Медиа':'Открыть диалог'),
    threadTime:thread=>thread.createdAt?messageTime(thread.createdAt):'',
  });
  const redraw=()=>{if(valid())list.setThreads(rows());};
  const setSummary=summary=>{
    if(!valid())return;
    const before=state.supportSummary;
    if(before&&summary&&before.body===summary.body&&before.lastMessageAt===summary.lastMessageAt&&before.unreadCount===summary.unreadCount&&!supportFailed)return;
    state.supportSummary=summary;supportFailed=!summary;redraw();
  };
  const onSummary=event=>setSummary(event.detail);
  window.addEventListener('va-tools:platform-support-summary',onSummary);
  let listBusy=false;
  const refreshList=async()=>{
    if(!valid()||state.restricted||document.hidden||listBusy)return;
    listBusy=true;
    try{
      const threads=await getCommunicationThreads();
      if(!valid())return;
      const next=Array.isArray(threads)?threads:[];
      const key=row=>JSON.stringify([row.id,row.threadKey,row.display,row.personPhone,row.uei,row.externalThreadId,row.body,row.channel,row.createdAt,row.lastMessageAt,row.unreadCount]);
      const changed=!normalLoaded||normalThreads.length!==next.length||next.some((row,i)=>key(row)!==key(normalThreads[i]));
      normalThreads=next;state.normalThreads=normalThreads;normalLoaded=true;normalFailed=false;
      if(changed)redraw();
    }catch{if(valid()&&!normalLoaded){normalFailed=true;redraw();}}
    finally{listBusy=false;}
  };
  const onPush=event=>{if(event.data?.type==='va-tools:push-unread')void refreshList();};
  const onVisible=()=>{if(!document.hidden)void refreshList();};
  const timer=window.setInterval(onVisible,5000);
  navigator.serviceWorker?.addEventListener?.('message',onPush);
  window.addEventListener('focus',onVisible);
  document.addEventListener('visibilitychange',onVisible);
  state.stopUpdates=()=>{
    window.removeEventListener('va-tools:platform-support-summary',onSummary);
    window.clearInterval(timer);
    navigator.serviceWorker?.removeEventListener?.('message',onPush);
    window.removeEventListener('focus',onVisible);
    document.removeEventListener('visibilitychange',onVisible);
  };
  await Promise.all([
    refreshList(),
    getPlatformSupportSummary().then(setSummary).catch(()=>{if(valid()){supportFailed=true;redraw();}}),
  ]);
}

export function closeChatScreen(app) {
  const root = app?.querySelector('[data-professional-chat-screen]');
  root?.chatClose?.();
}

export function openChatScreen(app, { personKey = '', personKeys = [], supportOnly = false, notificationsOnly = false, restricted = false, onClose = null } = {}) {
  if((supportOnly||notificationsOnly||restricted)&&!getAuthToken())return false;
  if(notificationsOnly&&!canUseCapability('notifications.access'))return false;
  closeChatScreen(app);
  const workspace = app.querySelector(':scope > [data-v2-app].v2-app--workspace') || (supportOnly?app.firstElementChild:null);
  if (!workspace) return false;
  const wasInert = workspace.inert;
  const root = document.createElement('section');
  root.className = 'v2-app professional-chat-screen';
  root.setAttribute('data-v2-app', '');
  root.setAttribute('data-professional-chat-screen', '');
  root.setAttribute('aria-label', 'Чат');
  app.append(root);
  workspace.inert = true;
  const state = { view: 'threads', thread: null, recipient: null, request: 0, restricted };
  const keys = supportOnly||restricted?[]:normalizedPersonKeys(personKeys);
  const person = supportOnly||restricted?null:personByKey(personKey || keys[0]);
  const direct = supportOnly||notificationsOnly||keys.length > 1 || Boolean(person);
  root.chatClose = () => {
    ++state.request;
    stopChatUpdates(state);
    [...root.querySelectorAll('[data-v2-layer]')].reverse().forEach((layer) => layer.v2Close?.());
    root.remove();
    workspace.inert = wasInert;
    leaveSupport(root);
    onClose?.();
  };
  root.chatBack = () => {
    if (state.view === 'threads' || direct) root.chatClose();
    else void renderThreads(root, state);
  };
  if(notificationsOnly)void renderNotifications(root,state);
  else if(supportOnly)void openSupportThread(root,state);
  else if (keys.length > 1) void renderCompose(root, state, { mode: 'many', personKeys: keys });
  else if (person) void openThread(root, state, contactThread(person));
  else void renderThreads(root, state);
  return true;
}

export function openPlatformSupportScreen(app,{consumeLink=false,onClose=null}={}) {
  if(!getAuthToken()||!openChatScreen(app,{supportOnly:true,onClose}))return false;
  if(consumeLink){const url=new URL(location.href);url.searchParams.delete('support');history.replaceState(history.state,'',url.pathname+url.search+url.hash);}
  return true;
}

export function openChatNotificationsScreen(app) {
  return openChatScreen(app,{notificationsOnly:true});
}
