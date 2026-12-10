import { apiRequest, changePassword, logout } from '../../core/auth.js';
import { disablePlatformPush, enablePlatformPush, getPlatformPushState } from '../../core/platform-notices.js';
import { button, compactButton, documentTile, documentTiles, emptyState, escapeHtml, field, modal, mountModal, openDocumentViewer, openSharedPasswordAction, v2Section } from '../../ui/ui.js';
import { notificationSettings } from '../../ui/settings/index.js';
import { placeQTitleWithBack } from '../../ui/v2/z-layout.js';
import { ACCOUNT_EXIT_ICON, ACCOUNT_PASSWORD_ICON } from '../../ui/buttons/index.js';

async function request(path, options = {}) {
  const response = await apiRequest(path, options);
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload?.message || 'Не удалось загрузить настройки');
  return payload;
}

function consentCards(consents) {
  if (!consents.length) return emptyState('Согласий пока нет', 'Здесь появятся актуальные согласия вашей учётной записи.');
  const tiles = documentTiles(consents.map((item) => documentTile({
    title:item.title || 'Документ',
    version:item.displayVersion || item.currentVersion || item.eventVersion || '',
    openData:`data-account-consent-open="${escapeHtml(item.key)}"`,
    toggleData:`data-consent-toggle="${escapeHtml(item.key)}" data-active="${item.active ? 'true' : 'false'}"`,
    toggleChecked:Boolean(item.active),
    aria:`Открыть документ ${item.title || ''}`,
    toggleAria:`${item.active ? 'Отозвать' : 'Дать'} согласие: ${item.title || ''}`,
  })), { layout:'rail', className:'account-consent-rail' });
  return '<div class="account-consent-carousel" data-v2-layer-gesture-ignore>'+
    '<div class="account-consent-navigation">'+
    compactButton({kind:'previous',data:'data-account-consent-prev',aria:'Предыдущий документ'})+
    compactButton({kind:'next',data:'data-account-consent-next',aria:'Следующий документ'})+
    '</div>'+tiles+'</div>';
}

function serviceMarkup(state, pushState, emailState = {}) {
  const verified = emailState.verified === true;
  const emailEnabled = verified && state.serviceNotifications?.email !== false;
  const pushSupported = Boolean(pushState?.supported && pushState?.enabled);
  const pushEnabled = Boolean(pushState?.subscribed);

  return notificationSettings([
    {
      label: 'Push',
      description: pushSupported ? 'Push-уведомления платформы на этом устройстве.' : 'Push на этом устройстве сейчас недоступен.',
      checked: pushEnabled,
      disabled: !pushSupported,
      data: 'data-service-push',
    },
    {
      label: 'Email',
      description: verified ? 'Сервисные уведомления платформы на подтверждённый email.' : 'Email не подтверждён. Канал станет доступен после подтверждения адреса.',
      checked: emailEnabled,
      disabled: !verified,
      data: 'data-service-email',
    },
  ]);
}
function emailMarkup(emailState = {}) {
  const status = emailState.verified ? 'Email подтверждён.' : 'Email не подтверждён.';
  return `<div class="form-grid">
    ${field({ label: 'Email', name: 'platformAccountEmail', value: emailState.email || '', type: 'email', required: true, autocomplete: 'email', data: 'data-platform-account-email' })}
    <div class="muted" data-platform-account-email-status>${escapeHtml(status)}</div>
    ${button(emailState.verified ? 'Сохранить новый email' : 'Исправить email / отправить письмо повторно', { type: 'button', variant: 'outline', data: 'data-platform-account-email-save' })}
  </div>`;
}

function openConsentDocument(item) {
  return openDocumentViewer({
    title:item.title || 'Документ',
    version:item.displayVersion || item.currentVersion || item.eventVersion || '',
    content:String(item?.documentText || '').trim(),
  });
}

function bindConsentRail(root, scrollLeft=0) {
  const rail=root.querySelector('.account-consent-rail');
  if(!rail)return;
  // Q must never claim horizontal swipes initiated within this rail.
  rail.setAttribute('data-v2-layer-gesture-ignore','');
  const prev=root.querySelector('[data-account-consent-prev]');
  const next=root.querySelector('[data-account-consent-next]');
  const sync=()=>{
    const max=Math.max(0,rail.scrollWidth-rail.clientWidth);
    if(prev)prev.disabled=rail.scrollLeft<=1;
    if(next)next.disabled=rail.scrollLeft>=max-1;
    const nav=prev?.parentElement;
    if(nav)nav.hidden=max<=1;
  };
  const step=direction=>{
    const max=Math.max(0,rail.scrollWidth-rail.clientWidth);
    const origin=rail.firstElementChild?.offsetLeft||0;
    const positions=[...new Set([0,...[...rail.children].map(tile=>Math.max(0,Math.min(max,tile.offsetLeft-origin))),max])].sort((a,b)=>a-b);
    const from=rail.scrollLeft;
    const target=direction>0?positions.find(value=>value>from+1):positions.slice().reverse().find(value=>value<from-1);
    if(target!=null)rail.scrollTo({left:target,behavior:'smooth'});
  };
  prev?.addEventListener('click',()=>step(-1));
  next?.addEventListener('click',()=>step(1));
  rail.addEventListener('scroll',sync,{passive:true});
  rail.scrollLeft=scrollLeft;
  requestAnimationFrame(sync);
}
async function renderPanelState(root,state,pushState=null,emailState={}){
  const consents=Array.isArray(state.consents)?state.consents:[];
  const push=pushState || await getPlatformPushState().catch(()=>({supported:false,enabled:false,subscribed:false}));
  const railPosition=root.querySelector('.account-consent-rail')?.scrollLeft||0;
  root.innerHTML=`
    ${v2Section('Уведомления',serviceMarkup(state,push,emailState))}
    <p class="form-error" data-controls-status role="status" aria-live="polite"></p>
    ${v2Section('Документы',consentCards(consents))}
  `;

  bindConsentRail(root,railPosition);
  root.querySelectorAll('[data-account-consent-open]').forEach((control)=>{
    control.addEventListener('click',()=>{
      const item=consents.find((entry)=>entry.key===control.dataset.accountConsentOpen);
      if(item)openConsentDocument(item);
    });
  });

  root.querySelectorAll('[data-consent-toggle]').forEach((control)=>{
    control.addEventListener('click',async()=>{
      const key=control.dataset.consentToggle;
      const active=control.dataset.active==='true';
      control.disabled=true;
      try{
        const next=await request(`/profile/account-controls/consents/${encodeURIComponent(key)}`,{
          method:'PUT',
          body:JSON.stringify({active:!active}),
        });
        await renderPanelState(root,next,push,emailState);
      }catch(error){
        control.disabled=false;
        const status=root.querySelector('[data-controls-status]');
        if(status)status.textContent=error instanceof Error?error.message:'Не удалось изменить согласие';
      }
    });
  });

  root.querySelector('[data-service-email]')?.addEventListener('change',async(event)=>{
    const input=event.currentTarget;
    const status=root.querySelector('[data-controls-status]');
    input.disabled=true;
    if(status)status.textContent='Сохраняем…';
    try{
      const next=await request('/profile/account-controls/service-notifications',{
        method:'PUT',
        body:JSON.stringify({email:input.checked}),
      });
      input.checked=next.serviceNotifications?.email!==false;
      if(status)status.textContent='Сохранено.';
    }catch(error){
      input.checked=!input.checked;
      if(status)status.textContent=error instanceof Error?error.message:'Не удалось сохранить';
    }finally{
      input.disabled=false;
    }
  });

  root.querySelector('[data-service-push]')?.addEventListener('change',async(event)=>{
    const input=event.currentTarget;
    const status=root.querySelector('[data-controls-status]');
    input.disabled=true;
    if(status)status.textContent='Сохраняем…';
    try{
      const next=input.checked?await enablePlatformPush():await disablePlatformPush();
      input.checked=Boolean(next?.subscribed);
      input.disabled=!(next?.supported&&next?.enabled);
      if(status)status.textContent=input.checked?'Push включён.':'Push выключен.';
    }catch(error){
      input.checked=!input.checked;
      if(status)status.textContent=error instanceof Error?error.message:'Не удалось изменить Push';
    }finally{
      if(push?.supported&&push?.enabled)input.disabled=false;
    }
  });
}

async function renderAccountEmailPanel(root) {
  root.innerHTML = emptyState('Загрузка', 'Проверяем email аккаунта.');
  let emailState;
  try {
    emailState = await request('/auth/email-verification/status');
  } catch (error) {
    root.innerHTML = emptyState('Email недоступен', error instanceof Error ? error.message : 'Не удалось проверить email');
    return;
  }
  root.innerHTML = emailMarkup(emailState);
  root.querySelector('[data-platform-account-email-save]')?.addEventListener('click', async (event) => {
    const control = event.currentTarget;
    const input = root.querySelector('[data-platform-account-email]');
    const status = root.querySelector('[data-platform-account-email-status]');
    const nextEmail = String(input?.value || '').trim().toLowerCase();
    if (!nextEmail) { if (status) status.textContent = 'Укажите email.'; return; }
    control.disabled = true;
    if (status) status.textContent = 'Запрашиваем письмо…';
    try {
      const current = String(emailState.email || '').trim().toLowerCase();
      if (nextEmail === current && emailState.verified) {
        if (status) status.textContent = 'Email уже подтверждён.';
        return;
      }
      const response = nextEmail === current
        ? await request('/auth/email-verification/request', { method: 'POST' })
        : await request('/auth/email-verification/change', {
            method: 'POST',
            body: JSON.stringify({ email: nextEmail }),
          });
      if (status) status.textContent = response?.throttled
        ? 'Повторная отправка пока ограничена. Проверьте почту и папку «Спам».'
        : `Письмо запрошено для ${nextEmail}. Адрес изменится после подтверждения.`;
    } catch (error) {
      if (status) status.textContent = error instanceof Error ? error.message : 'Не удалось отправить письмо';
    } finally {
      control.disabled = false;
    }
  });
}

export function openAccountEmailSettingsModal() {
  const layer = mountModal(document.body, modal('<div data-account-email-settings-panel></div>', {
    variant: 'q',
    title: 'Email аккаунта',
    className: 'modal--account-email-settings',
  }));
  const root = layer?.querySelector('[data-account-email-settings-panel]');
  if (root) void renderAccountEmailPanel(root);
  return layer;
}

export async function renderAccountControlsPanel(root){
  root.innerHTML=emptyState('Загрузка','Получаем актуальные состояния.');
  try{
    const [state,push,emailState]=await Promise.all([
      request('/profile/account-controls'),
      getPlatformPushState().catch(()=>({supported:false,enabled:false,subscribed:false})),
      request('/auth/email-verification/status').catch(()=>({email:'',verified:false})),
    ]);
    await renderPanelState(root,state,push,emailState);
  }catch(error){
    root.innerHTML=emptyState('Раздел недоступен',error instanceof Error?error.message:'Не удалось загрузить данные');
  }
}

export function openAccountMenu(anchor) {
  if (!anchor) return null;
  anchor.dataset.v2AnchorWidth = '190';
  const layer = mountModal(anchor, modal(
    '<div class="desktop-q-action-menu" data-profile-exit-menu>' +
      button(ACCOUNT_PASSWORD_ICON + '<span>Заменить пароль</span>', { variant: 'secondary', data: 'data-profile-exit-password' }) +
      button(ACCOUNT_EXIT_ICON + '<span>Выход</span>', { variant: 'danger', className: 'ui-action-delete-text', data: 'data-profile-exit-confirm' }) +
    '</div>', { variant: 'x', xRole: 'picker', className: 'desktop-q-action-popup', title: 'Действия аккаунта' },
  ));
  layer?.querySelector('[data-profile-exit-password]')?.addEventListener('click', () => {
    layer.v2Close?.();
    openSharedPasswordAction({
      title: 'Заменить пароль',
      onSubmit: ({currentPassword,newPassword}) => changePassword(currentPassword,newPassword),
    });
  });
  layer?.querySelector('[data-profile-exit-confirm]')?.addEventListener('click', () => {
    layer.v2Close?.();
    openLogoutConfirmation();
  });
  return layer;
}

function openLogoutConfirmation() {
  const title = 'Вы уверены, что хотите выйти?';
  const layer = mountModal(document.body, modal(
    '<div class="modal-title"><h2>' + title + '</h2></div><div class="modal-actions">' +
      button('Отмена', { variant: 'secondary', data: 'data-cancel-profile-logout data-modal-autofocus' }) +
      button('Выйти', { variant: 'danger', data: 'data-confirm-profile-logout' }) +
    '</div>', { variant: 'x', surface: 'app', title },
  ));
  layer?.querySelector('[data-cancel-profile-logout]')?.addEventListener('click', () => layer.v2Close?.());
  layer?.querySelector('[data-confirm-profile-logout]')?.addEventListener('click', () => {
    layer.v2Close?.();
    logout();
  }, { once: true });
  return layer;
}

export function openAccountControlsModal() {
  const layer = mountModal(document.body, modal('<div data-profile-account-controls-panel></div>', {
    variant: 'q',
    title: 'Документы / Уведомления',
    className: 'modal--account-controls',
  }));
  placeQTitleWithBack(layer);
  const host = layer?.querySelector('[data-profile-account-controls-panel]');
  if (host) void renderAccountControlsPanel(host);
  return layer;
}

let remindedAccountId = '';
let reminderInFlight = false;
let reminderEpoch = 0;

/**
 * Check once after a successful Professional workspace entry. The server
 * owns verification status and email delivery; this UI never marks it verified.
 */
export async function offerAccountEmailVerificationReminder(account = {}) {
  const accountId = String(account?.account?.id || '').trim();
  if (!accountId || remindedAccountId === accountId || reminderInFlight) return null;
  reminderInFlight = true;
  const epoch = reminderEpoch;
  try {
    const status = await request('/auth/email-verification/status');
    if (epoch !== reminderEpoch) return null;
    if (status.verified === true) {
      remindedAccountId = accountId;
      return null;
    }
    if (!document.querySelector('[data-v2-app].v2-app--workspace')) return null;
    if (document.querySelector('[data-account-email-verification-reminder]')) return null;

    remindedAccountId = accountId;
    const accountEmail = String(status.email || account?.account?.email || '').trim();
    const content = `<div class="modal-title">
      <h2>Подтвердите email</h2>
      <p>Подтвердите адрес <strong>${escapeHtml(accountEmail || 'вашей учётной записи')}</strong>, чтобы получать сервисные письма платформы и восстанавливать пароль.</p>
      <p>Если письмо уже приходило, проверьте почту и папку «Спам». Новое письмо отправляется только по нажатию «Отправить повторно». Неверный адрес можно исправить.</p>
    </div>
    <p class="muted" data-email-verification-reminder-status role="status" aria-live="polite">Отправка письма — только по кнопке ниже.</p>
    <div class="modal-actions">
      ${button('Исправить email', { variant: 'outline', data: 'data-email-verification-change' })}
      ${button('Отправить повторно', { variant: 'outline', data: 'data-email-verification-resend' })}
      ${button('Понятно', { data: 'data-email-verification-later' })}
    </div>`;
    const layer = mountModal(document.body, modal(content, {
      variant: 'technical',
      title: 'Подтверждение email',
      className: 'modal--email-verification-reminder',
    }));
    if (!layer) return null;
    layer.dataset.accountEmailVerificationReminder = accountId;

    const message = layer.querySelector('[data-email-verification-reminder-status]');
    const resend = layer.querySelector('[data-email-verification-resend]');
    const send = async () => {
      if (!layer.isConnected || resend?.disabled) return;
      if (resend) resend.disabled = true;
      if (message) message.textContent = 'Запрашиваем письмо подтверждения…';
      try {
        const result = await request('/auth/email-verification/request', { method: 'POST' });
        if (epoch !== reminderEpoch || !layer.isConnected) return;
        if (message) message.textContent = result?.alreadyVerified
          ? 'Email уже подтверждён. При следующем входе это уведомление не появится.'
          : result?.throttled
            ? 'Повторная отправка временно ограничена. Проверьте «Входящие» и «Спам».'
            : result?.sent
              ? 'Письмо принято почтовым сервером. Проверьте «Входящие» и «Спам».'
              : 'Отправка не подтверждена сервером. Попробуйте позднее.';
      } catch {
        if (epoch === reminderEpoch && layer.isConnected && message) message.textContent = 'Письмо сейчас не отправлено: почтовый сервис платформы недоступен. Повторите попытку позднее.';
      } finally {
        if (resend?.isConnected) resend.disabled = false;
      }
    };
    layer.querySelector('[data-email-verification-change]')?.addEventListener('click', () => {
      layer.v2Close?.();
      openAccountEmailSettingsModal();
    });
    layer.querySelector('[data-email-verification-later]')?.addEventListener('click', () => {
      layer.v2Close?.();
    });
    resend?.addEventListener('click', () => void send());
    return layer;
  } catch {
    // Verification must not block login. Retry on a later entry.
    return null;
  } finally {
    if (epoch === reminderEpoch) reminderInFlight = false;
  }
}

window.addEventListener('professional:auth-logout', () => {
  reminderEpoch += 1;
  remindedAccountId = '';
  reminderInFlight = false;
  document.querySelector('[data-account-email-verification-reminder]')?.v2Close?.();
});
