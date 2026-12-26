import { chatTime } from '../../ui/utils/date-time.js';
import {
  compactButton,
  emptyState,
  field,
  initSegmentControls,
  openNotice,
  segmentControl,
  setV2ZHeaderRows,
  v2ListEntries,
  v2ListEntry,
} from '../../ui/ui.js';
import { openActionDropdown } from '../../ui/selectors/action-dropdown.js';
import { bindMessageActivation, bindMessageAttachments, initMessageComposer, messageComposer, messageThread } from '../../ui/chat/index.js';


function threadUnread(thread = {}) {
  const count = Math.max(0, Math.trunc(Number(thread?.unreadCount) || 0));
  return count > 0 ? String(count > 99 ? '99+' : count) : '';
}

function zSurface(root) {
  if (!root) return null;
  if (root.matches?.('[data-v2-z],[data-v2-z-layer]')) return root;
  return root.closest?.('[data-v2-z],[data-v2-z-layer]') || null;
}

export function mountChatChannelHeader(root, { channelOptions = [], channel = 'CHAT' } = {}) {
  const options = (Array.isArray(channelOptions) ? channelOptions : [])
    .filter((option) => option?.value)
    .map((option) => ({ value: String(option.value), label: String(option.label || option.value) }));
  if (!options.length) return () => '';

  const available = options.map((option) => option.value);
  const requested = String(channel || '').trim().toUpperCase();
  const initial = available.includes(requested) ? requested : available[0];
  const control = segmentControl(options, {
    value: initial,
    name: 'messageChannel',
    aria: 'Канал отправки сообщения',
  });
  const header = root.querySelector('[data-chat-channel-header]');
  if (header) header.innerHTML = control;
  else setV2ZHeaderRows(root, [control]);

  const surface = header || zSurface(root) || root;
  initSegmentControls(surface);
  return () => String(surface.querySelector?.('[name="messageChannel"]')?.value || initial).trim().toUpperCase();
}

export function normalizeChatMessages(messages = []) {
  return (Array.isArray(messages) ? messages : [])
    .filter((message) => !(message?.notificationId && String(message?.kind || '').toLowerCase() === 'system'))
    .slice()
    .sort((a, b) => new Date(a?.createdAt || 0).getTime() - new Date(b?.createdAt || 0).getTime())
    .map((message) => ({ ...message, time: message?.time || chatTime(message?.createdAt) }));
}

// Shared selectors own the anchored menu and keyboard/outside-dismiss behavior.
export function openChatDropdown(anchor,title,items,onSelect) {
  return openActionDropdown(anchor,{label:title,options:items.map(item=>({
    label:item.label,
    attributes:{
      ...(item.data?{[item.data]:''}:{}),
      ...(item.checked==null?{}:{role:'menuitemradio','aria-checked':String(item.checked),class:'ui-selector__option'+(item.checked?' is-current':'')}),
    },
    action:()=>onSelect(item),
  }))});
}

const CHAT_FILTERS = {
  status: [['all','Все контакты'],['unread','Непрочитанные'],['read','Прочитанные']],
  channel: [['all','Все каналы'],['CHAT','Чат'],['TELEGRAM','Telegram'],['EMAIL','Email']],
  period: [['all','За всё время'],['1','За 24 часа'],['7','За 7 дней'],['30','За 30 дней']],
};
const CHAT_SORTS = [['newest','Сначала новые'],['oldest','Сначала старые'],['name-asc','Имя: от А до Я'],['name-desc','Имя: от Я до А'],['unread','Сначала непрочитанные']];
const CHAT_DEFAULT_QUERY = { text:'', status:'all', channel:'all', period:'all', sort:'newest' };
const lastMessageTime = thread => Date.parse(thread?.lastMessageAt || thread?.createdAt) || 0;
const unreadCount = thread => Math.max(0,Number(thread?.unreadCount)||0);
const channelOf = thread => {
  const value=String(thread?.channel||'').trim().toUpperCase();
  return ['PUSH','IN_APP','CHAT'].includes(value) ? 'CHAT' : value;
};

export function mountChatList(root, {
  title = 'Чат',
  threads = [],
  emptyTitle = 'Чат пока пуст',
  emptyText = 'Диалоги появятся здесь.',
  surface,
  onSettings = null,
  onContacts = null,
  onCreate = null,
  onModeSwitch = null,
  onOpenThread = null,
  threadTitle = (thread) => String(thread?.title || ''),
  threadSubtitle = (thread) => String(thread?.subtitle || ''),
  threadTime = (thread) => String(thread?.time || ''),
  threadPinned = () => false,
  query = {},
} = {}) {
  if (typeof surface !== 'function') throw new Error('Chat surface owner is required');
  let values = Array.isArray(threads) ? threads : [];
  const a = onSettings ? { kind: 'settings', data: 'data-chat-settings', aria: 'Настройки чата' } : null;
  const c = onCreate
    ? { kind: 'text', label: '+', data: 'data-chat-create', aria: 'Создать группу' }
    : onContacts
      ? { kind: 'contacts', data: 'data-chat-contacts', aria: 'Контакты' }
      : null;
  const d = onModeSwitch ? { kind: 'mode', data: 'data-chat-mode-switch', aria: 'Вернуться в приложение' } : null;
  const rowItems = () => values.map((thread, index) => v2ListEntry({
    title: threadTitle(thread),
    subtitle: threadSubtitle(thread),
    rightTop: threadTime(thread),
    rightBottom: threadUnread(thread),
    className: `list-entry--chat${threadUnread(thread) ? ' chat-thread--unread' : ''}`,
    data: `data-chat-thread="${index}"`,
    aria: `Открыть диалог ${threadTitle(thread)}`,
  }));
  const items = rowItems();
  const standalone = root.hasAttribute('data-professional-chat-screen');
  const search = standalone ? `<div class="professional-chat-toolbar">
    <input class="professional-chat-search" type="search" name="chatThreadSearch" placeholder="Поиск по имени или коду" aria-label="Поиск диалогов">
    ${compactButton({kind:'filter',data:'data-chat-filter aria-haspopup="menu" aria-pressed="false"'})}
    ${compactButton({kind:'sort',data:'data-chat-sort aria-haspopup="menu" aria-pressed="false"'})}
  </div>` : values.length > 1
    ? `<div data-chat-thread-search>${field({ label: 'Поиск', name: 'chatThreadSearch', placeholder: 'Найти диалог', autocomplete: 'off' })}</div>`
    : '';
  surface({
    mode: 'list',
    title,
    a,
    c,
    d,
    body: items.length || standalone
      ? `${search}<div data-chat-thread-list>${items.length ? v2ListEntries(items) : emptyState(emptyTitle, emptyText)}</div><p data-chat-thread-search-empty hidden>Ничего не найдено.</p>`
      : emptyState(emptyTitle, emptyText),
  });
  root.querySelector('[data-chat-settings]')?.addEventListener('click', () => onSettings?.());
  root.querySelector('[data-chat-contacts]')?.addEventListener('click', () => onContacts?.());
  root.querySelector('[data-chat-create]')?.addEventListener('click', () => onCreate?.());
  root.querySelector('[data-chat-mode-switch]')?.addEventListener('click', () => onModeSwitch?.());
  const listHost = root.querySelector('[data-chat-thread-list]');
  const bindRows = () => listHost?.querySelectorAll('[data-chat-thread]').forEach((node) => node.addEventListener('click', () => {
    const thread = values[Number(node.dataset.chatThread)];
    if (thread) onOpenThread?.(thread);
  }));
  bindRows();
  const searchInput = root.querySelector('[name="chatThreadSearch"]');
  if (standalone) {
    for (const [key,value] of Object.entries(CHAT_DEFAULT_QUERY)) query[key] ??= value;
    searchInput.value=query.text;
  }
  const filter=root.querySelector('[data-chat-filter]'), sort=root.querySelector('[data-chat-sort]');
  const collator=new Intl.Collator('ru',{sensitivity:'base',numeric:true});
  const refresh = () => {
    const words=String(searchInput?.value||'').trim().toLocaleLowerCase('ru-RU').split(/\s+/).filter(Boolean);
    const nodes=[...root.querySelectorAll('[data-chat-thread]')];
    const threadFor=node=>values[Number(node.dataset.chatThread)];
    if(standalone) {
      query.text=searchInput.value;
      filter.setAttribute('aria-pressed',String(query.status!=='all'||query.channel!=='all'||query.period!=='all'));
      sort.setAttribute('aria-pressed',String(query.sort!=='newest'));
      nodes.sort((a,b)=>{
        const x=threadFor(a),y=threadFor(b),time=lastMessageTime(y)-lastMessageTime(x);
        const name=collator.compare(threadTitle(x),threadTitle(y));
        const pinned=Number(Boolean(threadPinned(y)))-Number(Boolean(threadPinned(x)));
        if(pinned)return pinned;
        if(!query.sort.startsWith('name-')&&Boolean(x.emptyContact)!==Boolean(y.emptyContact))return x.emptyContact?1:-1;
        return query.sort==='name-asc'?name:query.sort==='name-desc'?-name:query.sort==='oldest'?-time:
          query.sort==='unread'?unreadCount(y)-unreadCount(x)||time:time;
      });
      const parent=nodes[0]?.parentElement;
      if(parent) nodes.forEach(node=>parent.append(node));
    }
    let visible=0;
    for(const node of nodes) {
      const thread=threadFor(node);
      const haystack=`${threadTitle(thread)} ${threadSubtitle(thread)} ${thread?.uei||''} ${thread?.personPhone||''}`.toLocaleLowerCase('ru-RU');
      const count=unreadCount(thread);
      const matches=words.every(word=>haystack.includes(word))
        && (!standalone || (query.status!=='unread'||count>0) && (query.status!=='read'||count===0&&!thread.emptyContact)
          && (query.channel==='all'||channelOf(thread)===query.channel)
          && (query.period==='all'||lastMessageTime(thread)>=Date.now()-Number(query.period)*86400000));
      node.hidden=!matches;
      if(matches)visible++;
    }
    const empty=root.querySelector('[data-chat-thread-search-empty]');
    if(empty)empty.hidden=visible>0||!values.length;
  };
  if(standalone){
    const choices=(key,values)=>values.map(([value,label])=>({key,value,label,checked:query[key]===value}));
    const choose=item=>{query[item.key]=item.value;refresh();};
    filter.addEventListener('click',()=>openChatDropdown(filter,'Фильтр',Object.entries(CHAT_FILTERS).flatMap(([key,values])=>choices(key,values)),choose));
    sort.addEventListener('click',()=>openChatDropdown(sort,'Сортировка',choices('sort',CHAT_SORTS),choose));
    refresh();
  }
  searchInput?.addEventListener('input',refresh);
  return { setThreads(next) {
    if (!listHost?.isConnected) return;
    values = Array.isArray(next) ? next : [];
    const items = rowItems();
    const scroll=listHost.scrollTop;
    listHost.innerHTML = items.length ? v2ListEntries(items) : emptyState(emptyTitle, emptyText);
    bindRows();
    refresh();
    listHost.scrollTop=scroll;
  } };
}

export function mountChatThread(root, {
  title = 'Чат',
  messages = [],
  viewer = 'account',
  surface,
  onSettings = null,
  onContacts = null,
  onSend,
  onMessageOpen = null,
  onPollVote = null,
  sendErrorMessage = 'Не удалось отправить сообщение',
  channelOptions = [],
  channel = '',
  pending = false,
  showChannelHeader = true,
  supportFiles = false,
  immediateSend = false,
} = {}) {
  if (typeof surface !== 'function') throw new Error('Chat surface owner is required');
  if (typeof onSend !== 'function') throw new Error('Chat send owner is required');
  const normalized = normalizeChatMessages(messages);
  const a = onSettings ? { kind: 'settings', data: 'data-chat-settings', aria: 'Настройки чата' } : null;
  const c = onContacts ? { kind: 'contacts', data: 'data-chat-contacts', aria: 'Контакты' } : null;
  const standalone = root.hasAttribute('data-professional-chat-screen');
  const d = standalone ? null : { kind: 'attachment', data: 'data-chat-attachment', aria: 'Вложения' };
  const composer = standalone && !pending && !channelOptions.length
    ? '<p role="status">Нет доступных каналов связи.</p>'
    : messageComposer({ attachments: true, attachmentTrigger: standalone ? 'composer' : 'external', supportFiles });
  const log = normalized.length ? messageThread(normalized, { viewer }) : pending ? '' : emptyState('Сообщений пока нет', 'Напишите первое сообщение.');
  const body = standalone ? `<div data-chat-log role="log" aria-busy="${pending}">${log}</div>${pending?'<p role="status" data-chat-channel-status hidden></p>':''}${composer}` : `${log}${composer}`;
  surface({
    mode: 'thread',
    title,
    a,
    c,
    d,
    body,
  });

  const resolveChannel=(options,selected)=>showChannelHeader
    ? mountChatChannelHeader(root,{channelOptions:options,channel:selected})
    : ()=>String(options[0]?.value||'').trim().toUpperCase();
  let selectedChannel = resolveChannel(channelOptions, channel || 'CHAT');
  let channelReady=!standalone||channelOptions.length>0;
  root.querySelector('[data-chat-settings]')?.addEventListener('click', () => onSettings?.());
  root.querySelector('[data-chat-contacts]')?.addEventListener('click', () => onContacts?.());

  initMessageComposer(root);
  const form = root.querySelector('[data-message-composer]');
  const setChannels=(options, selected, resolved=true)=>{
    if(!form?.isConnected)return;
    selectedChannel=resolveChannel(options,selected);
    channelReady=options.length>0;
    for(const node of form.querySelectorAll('button[type="submit"],[data-message-attachment]'))node.disabled=!channelReady;
    const status=root.querySelector('[data-chat-channel-status]');
    if(status){status.hidden=!resolved||channelReady;status.textContent=status.hidden?'':'Нет доступных каналов связи.';}
  };
  if(pending)setChannels(channelOptions,channel,false);
  root.querySelector('[data-chat-attachment]')?.addEventListener('click', (event) => {
    if (document.querySelector('[data-v2-app].is-deck-open')) {
      event.preventDefault();
      event.stopPropagation();
      window.dispatchEvent(new CustomEvent('va-tools:v2-navigation-request', { detail: { open: false } }));
      return;
    }
    form?.querySelector('[data-message-attachment]')?.click();
  });
  const getAttachments = bindMessageAttachments(form,{supportFiles});

  let replyTo = null;
  const setReply = (message = null) => {
    replyTo = message?.id ? message : null;
    form?.querySelector('[data-message-reply]')?.remove();
    if (!replyTo || !form) return;
    const preview = document.createElement('div');
    preview.className = 'message-composer__reply';
    preview.dataset.messageReply = 'true';
    const label = document.createElement('span');
    label.textContent = `Ответ: ${String(replyTo.body || 'Сообщение').slice(0, 80)}`;
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'message-composer__reply-close';
    close.setAttribute('aria-label', 'Отменить ответ');
    close.textContent = '×';
    close.addEventListener('click', () => setReply(null));
    preview.append(label, close);
    form.prepend(preview);
  };

  if (typeof onMessageOpen === 'function') {
    root.querySelectorAll('[data-message-id]').forEach((node) => {
      const message = normalized.find((item) => String(item?.id || '') === String(node.dataset.messageId || ''));
      if (!message || message.deleted || message.deletedAt) return;
      bindMessageActivation(node, (event) => onMessageOpen({ node, message, event, setReply }));
    });
  }

  if (typeof onPollVote === 'function') {
    root.querySelectorAll('[data-message-poll-option]').forEach((button) => button.addEventListener('click', async (event) => {
      event.stopPropagation();
      const bubble = button.closest('[data-message-id]');
      const message = normalized.find((item) => String(item?.id || '') === String(bubble?.dataset?.messageId || ''));
      const optionId = String(button.dataset.messagePollOption || '');
      if (!message || !optionId) return;
      button.disabled = true;
      try {
        await onPollVote({ message, optionId });
      } catch (error) {
        button.disabled = false;
        openNotice({ title: 'Голос не сохранён', message: error instanceof Error ? error.message : 'Не удалось сохранить голос', variant: 'technical' });
      }
    }));
  }

  let sending=false;
  form?.addEventListener('submit', async (event) => {
    event.preventDefault();
    if(sending)return;
    const input = form.querySelector('[name="message"]');
    const bodyValue = String(input?.value || '').trim();
    if(!channelReady)return;
    const submit = form.querySelector('button[type="submit"]');
    const attach = form.querySelector('[data-message-attachment]');
    sending=true;
    if (submit) submit.disabled = true;
    if((supportFiles||immediateSend)&&attach)attach.disabled=true;
    const file=form.querySelector('[data-message-attachment-input]');
    if(immediateSend&&file)file.disabled=true;
    const reset=()=>{sending=false;if(submit)submit.disabled=false;if((supportFiles||immediateSend)&&attach)attach.disabled=false;if(immediateSend&&file)file.disabled=false;};
    try {
      if((supportFiles||immediateSend)&&!await getAttachments.waitForReady()){reset();return;}
      const attachments = getAttachments();
      if(!bodyValue&&!attachments.length){reset();return;}
      if(immediateSend&&input){input.value='';input.dispatchEvent(new Event('input'));}
      await onSend({
        body: bodyValue,
        attachments,
        replyToId: String(replyTo?.id || ''),
        channel: selectedChannel() || String(channel || 'CHAT').trim().toUpperCase(),
      });
      if(immediateSend&&form.isConnected){
        if(file){file.value='';file.dispatchEvent(new Event('change'));}
        reset();
      }
    } catch (error) {
      if(immediateSend&&input?.isConnected){input.value=[bodyValue,input.value].filter(Boolean).join('\n');input.dispatchEvent(new Event('input'));}
      reset();
      openNotice({
        title: immediateSend?'Отправка не подтверждена':'Сообщение не отправлено',
        message: error instanceof Error && error.message ? error.message : sendErrorMessage,
        action: 'Закрыть',
        variant: 'technical',
      });
    }
  });

  requestAnimationFrame(() => {
    const z = root.querySelector('[data-chat-log], [data-v2-z]') || root.closest?.('[data-v2-z]');
    if (z) z.scrollTop = z.scrollHeight;
  });
  return {setChannels};
}
