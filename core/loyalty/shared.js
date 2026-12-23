import {
  datePicker,
  entityCardRail,
  v2Section,
  details,
  emptyState,
  entityVisualCard,
  escapeHtml,
  field,
  initDatePickers,
  modal,
  mountModal,
  openEntityCardAppearanceQ,
  openNotice,
  openSharedProfileSettingsMenu,
  shortDateTime,
  select,
  twoColumnLayout,
  v2ListEntries,
  v2ListEntry,
  workspaceHeaderContext,
} from '../../ui/ui.js';
import { bindDesktopRailControls } from '../../ui/v2/horizontal-affordance.js';
import { compactCheck } from '../../ui/selection/check-list.js';
import { settingsPanel } from '../../ui/settings/index.js';
import { flushBusinessPersistence } from '../business-persistence.js';
import { getCardAppearanceTemplate, saveCardAppearanceTemplate } from '../card-appearance-templates.js';
import { getAllPeople } from '../people/data.js';
import { personDisplay } from '../people/presentation.js';
import { getProfile } from '../profile/data.js';
import { getWallets } from '../finance/index.js';
import { loadWalletCatalog } from '../runtime/auxiliary-state.js';
import { getProcedures } from '../service/procedures/data.js';
import {
  loyaltyCardAppearance,
  loyaltyCardFields,
  loyaltyCardLabel,
  loyaltyCardPhoto,
  loyaltyCardPhotoPosition,
  loyaltyCardScope,
  loyaltyProgramCardScope,
} from './card-presentation.js';

export const money = (value) => `${new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 }).format(Number(value || 0)).replaceAll('\u00a0', ' ')} ₽`;
export const text = (value) => String(value ?? '').trim();
export const uid = (prefix = 'loyalty') => globalThis.crypto?.randomUUID?.() || `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2)}`;

// The Journal shows the programs active now, independent of the visit date.
export function isCurrentProgramInstance(instance = {}, now = new Date()) {
  const localDay = `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}-${String(now.getDate()).padStart(2,'0')}`;
  const dayKey = value => String(value || '').match(/^\d{4}-\d{2}-\d{2}/)?.[0] || '';
  const start = dayKey(instance.startsAt || instance.issuedAt);
  const end = dayKey(instance.expiresAt);
  return instance.status === 'active' && (!start || start <= localDay) && (!end || end >= localDay);
}

export function relationshipStatusLabel(value = '') {
  if (value === 'used' || value === 'closed' || value === 'ended') return 'Завершено';
  if (value === 'paused') return 'Приостановлено';
  if (value === 'expired') return 'Срок завершён';
  return 'Активно';
}
export function relationshipDetailsSection(rows) {
  return `<section class="v2-section">${details(rows)}</section>`;
}
export function relationshipHistoryList(items = [], emptyText = 'Истории пока нет') {
  if (!items.length) return emptyState(emptyText, 'Движения появятся после использования.');
  return v2ListEntries(items.map(item => v2ListEntry({
    title: item.title || 'Операция',
    subtitle: item.subtitle || shortDateTime(item.occurredAt, '—'),
    rightTop: item.rightTop || '', rightBottom: item.rightBottom || '',
    interactive: false, initial: '',
  })));
}
export function notifyLoyaltyContext() {
  window.dispatchEvent(new CustomEvent('va-tools:v2-context-changed'));
}

export function crop(value) {
  const number = Number(value);
  return Number.isFinite(number) ? Math.max(0, Math.min(100, Math.round(number))) : 50;
}

export function loyaltyHeader(title, { settings = false, c = null, settingsData = 'data-loyalty-e-settings' } = {}) {
  const profile = getProfile();
  const name = [profile?.name, profile?.surname].filter(Boolean).join(' ').trim() || 'Профиль';
  return workspaceHeaderContext({
    title,
    a: {
      kind: 'avatar',
      image: String(profile?.photo || ''),
      imagePosition: `${crop(profile?.photoCropX)}% ${crop(profile?.photoCropY)}%`,
      initials: name.slice(0, 1).toUpperCase() || '?',
    },
    v: settings ? {
      data: settingsData,
      aria: `Настройки ${title}`,
    } : null,
    c,
  });
}

export function loyaltyVisualCard(type, fields, { data = '', aria = '', interactive = true, programId = '' } = {}) {
  return entityVisualCard({
    appearance: loyaltyCardAppearance(type, programId),
    fields,
    image: loyaltyCardPhoto(type, programId),
    imagePosition: loyaltyCardPhotoPosition(type, programId),
    interactive,
    data,
    aria,
  });
}

export function loyaltyAppearanceOptions({
  type,
  fields = loyaltyCardFields({ title: loyaltyCardLabel(type), subtitle: loyaltyCardLabel(type), status: 'Активна' }),
  onSaved = () => {},
  programs = null,
} = {}) {
  const scope = loyaltyCardScope(type);
  const label = loyaltyCardLabel(type);
  const resolveFields = typeof fields === 'function' ? fields : () => fields;
  const values = () => typeof programs === 'function' ? programs().filter(item => item?.id && !item.archivedAt) : [];
  const targets = () => values().length
    ? values().map(item => ({ value: String(item.id), label: item.name || label }))
    : [{ value: 'all', label: 'Общий вид' }];
  const idFor = target => target && target !== 'all' ? target : '';
  return {
    title: 'Вид',
    typeLabel: 'Тип карты',
    typeOptions: [{ value: scope, label }],
    initialType: scope,
    targetOptions: programs ? targets : () => [],
    showTargetSelector: Boolean(programs),
    defaultTarget: () => targets()[0]?.value,
    allowPhoto: true,
    resolve: (_type, target) => ({
      appearance: loyaltyCardAppearance(type, idFor(target)),
      fields: resolveFields(values().find(item => String(item.id) === target)),
      photo: loyaltyCardPhoto(type, idFor(target)),
      photoPosition: loyaltyCardPhotoPosition(type, idFor(target)),
    }),
    save: async ({ target, appearance, photo, editor }) => {
      const id = idFor(target);
      if (id && !values().some(item => String(item.id) === id)) throw new Error('Программа недоступна');
      const key = id ? loyaltyProgramCardScope(type, id) : scope;
      const current = getCardAppearanceTemplate(key);
      saveCardAppearanceTemplate(key, {
        appearance,
        photo,
        photoPosition: editor?.photoPosition || current?.photoPosition || loyaltyCardPhotoPosition(type, id),
      });
      await flushBusinessPersistence();
    },
    onSaved,
  };
}

export function openLoyaltyAppearanceQ(root, options = {}) {
  return openEntityCardAppearanceQ(root, loyaltyAppearanceOptions(options));
}

export function renderDesktopProgramSection(root, cards, empty) {
  root.innerHTML = v2Section(root.dataset.loyaltyOverviewTitle, cards.length ? entityCardRail(cards) : empty, { className: 'loyalty-program-section' });
  bindDesktopRailControls(root.querySelector('[data-entity-card-rail]'), { prefix: 'loyalty-rail', label: root.dataset.loyaltyOverviewTitle });
}

export function bindViewSettings(root, title, { type, fields, onSaved = () => {} } = {}) {
  if (root?.hasAttribute('data-loyalty-program-section')) return;
  root?.querySelector?.('[data-loyalty-e-settings]')?.addEventListener('click', () => {
    openSharedProfileSettingsMenu({
      title,
      actions: [{
        id: 'appearance',
        label: 'Вид',
        onSelect: () => openLoyaltyAppearanceQ(root, { type, fields, onSaved }),
      }],
    });
  });
}

export function openLoyaltySettingsMenu({
  title = 'Настройки',
  checked = true,
  onToggle = null,
  actions = [],
} = {}) {
  const actionItems = (Array.isArray(actions) ? actions : []).filter((item) => item?.id && item?.label);
  const showToggle = typeof onToggle === 'function';
  const actionsMarkup = actionItems.length ? settingsPanel(actionItems.map((item) => ({
    label: item.label,
    variant: item.variant || 'outline',
    data: `data-loyalty-settings-action="${escapeHtml(item.id)}"`,
    disabled: Boolean(item.disabled),
  }))) : '';
  const body = `<div class="form-grid" data-loyalty-settings-menu>
    ${showToggle ? compactCheck({ label: 'Показать', checked, data: 'data-loyalty-visibility', aria: 'Показать' }) : ''}
    ${actionsMarkup}
  </div>`;
  const menu = mountModal(document.body, modal(body, {
    variant: 'x',
    surface: 'app',
    title,
    className: 'modal--profile-settings-sheet',
    xRole: 'action',
  }));
  if (!menu) return null;

  const visibility = menu.querySelector('[data-loyalty-visibility]');
  visibility?.addEventListener('change', async () => {
    const requested = Boolean(visibility.checked);
    visibility.disabled = true;
    try {
      const resolved = await onToggle?.(requested);
      if (typeof resolved === 'boolean') visibility.checked = resolved;
    } catch {
      visibility.checked = !requested;
    } finally {
      visibility.disabled = false;
    }
  });

  actionItems.forEach((item) => {
    if (item.disabled) return;
    menu.querySelector(`[data-loyalty-settings-action="${CSS.escape(String(item.id))}"]`)?.addEventListener('click', () => {
      menu.v2Close?.();
      void item.onSelect?.();
    });
  });
  return menu;
}

export function openLoyaltyProgramSettings({
  title = 'Программа',
  status = 'active',
  visible = true,
  onVisibility = null,
  correctLabel = 'Корректировать',
  onCorrect = () => {},
  onToggle = () => {},
  onFinish = () => {},
  onDelete = () => {},
} = {}) {
  const ended = status === 'ended' || status === 'closed';
  const actions = [
    { id: 'correct', label: correctLabel, onSelect: onCorrect },
  ];
  if (!ended) {
    actions.push({
      id: 'toggle',
      label: status === 'paused' ? 'Возобновить' : 'Приостановить',
      onSelect: onToggle,
    });
    actions.push({ id: 'finish', label: 'Завершить', onSelect: onFinish });
  }
  actions.push({ id: 'delete', label: 'Удалить', variant: 'danger', onSelect: onDelete });
  return openLoyaltySettingsMenu({
    title,
    checked: visible,
    onToggle: onVisibility,
    actions,
  });
}

export function normalizeOptionalUei(value = '') {
  return Array.from(String(value || '').toUpperCase())
    .filter((char) => /[A-ZА-ЯЁ0-9]/.test(char))
    .slice(0, 4)
    .join('');
}

export function optionalUeiField({ name = 'uei', value = '' } = {}) {
  return field({
    label: 'Код',
    name,
    value: normalizeOptionalUei(value),
    maxlength: 4,
    autocomplete: 'off',
  });
}

export function initOptionalUeiField(root, name = 'uei') {
  const input = root?.querySelector?.(`[name="${CSS.escape(name)}"]`);
  if (!input || input.dataset.loyaltyUeiReady === 'true') return;
  input.dataset.loyaltyUeiReady = 'true';
  input.addEventListener('input', () => {
    input.value = normalizeOptionalUei(input.value);
  });
}

const TERM_UNIT_OPTIONS = [
  { value: 'days', label: 'Дней' },
  { value: 'months', label: 'Месяцев' },
  { value: 'years', label: 'Лет' },
];

export function loyaltyTermFields({
  prefix = 'term',
  label = 'Срок действия',
  mode = 'indefinite',
  allowDuration = true,
  allowRange = true,
  count = '',
  unit = 'months',
  startDate = '',
  endDate = '',
  startLabel = 'С',
  endLabel = 'До',
} = {}) {
  const options = [{ value: 'indefinite', label: 'Бессрочно' }];
  if (allowDuration) options.push({ value: 'duration', label: 'N дней / месяцев / лет' });
  if (allowRange) options.push({ value: 'range', label: 'Период' });
  const resolvedMode = options.some((item) => item.value === mode) ? mode : options[0].value;

  const duration = allowDuration ? `<div data-loyalty-term-panel="duration" hidden>${twoColumnLayout(
    field({ label: 'Количество', name: `${prefix}Count`, type: 'number', min: '1', step: '1', inputmode: 'numeric', value: count }),
    select({ label: 'Период', name: `${prefix}Unit`, value: unit, options: TERM_UNIT_OPTIONS }),
    { ariaLabel: `${label}: период` },
  )}</div>` : '';

  const range = allowRange ? `<div data-loyalty-term-panel="range" hidden>${twoColumnLayout(
    datePicker({ label: startLabel, name: `${prefix}StartDate`, value: startDate, showYear: true, modalVariant: 'q', modalSurface: 'app', allowClear: true }),
    datePicker({ label: endLabel, name: `${prefix}EndDate`, value: endDate, showYear: true, modalVariant: 'q', modalSurface: 'app', allowClear: true }),
    { ariaLabel: `${label}: даты` },
  )}</div>` : '';

  return `<div data-loyalty-term data-loyalty-term-prefix="${text(prefix)}">
    ${select({ label, name: `${prefix}Mode`, value: resolvedMode, options, data: 'data-loyalty-term-mode' })}
    ${duration}
    ${range}
  </div>`;
}

export function initLoyaltyTermFields(root) {
  if (!root) return;
  initDatePickers(root);
  root.querySelectorAll('[data-loyalty-term]').forEach((host) => {
    const prefix = text(host.dataset.loyaltyTermPrefix || 'term');
    const mode = host.querySelector(`[name="${CSS.escape(`${prefix}Mode`)}"]`);
    if (!mode) return;
    const sync = () => {
      host.querySelectorAll('[data-loyalty-term-panel]').forEach((panel) => {
        panel.hidden = panel.dataset.loyaltyTermPanel !== mode.value;
      });
    };
    if (mode.dataset.loyaltyTermReady !== 'true') {
      mode.dataset.loyaltyTermReady = 'true';
      mode.addEventListener('change', sync);
    }
    sync();
  });
}

export function loyaltyTermData(values = {}, prefix = 'term') {
  const mode = text(values[`${prefix}Mode`] || 'indefinite');
  if (mode === 'duration') {
    const count = Math.max(1, Number(values[`${prefix}Count`] || 1));
    const unit = text(values[`${prefix}Unit`] || 'months');
    const unitLabel = unit === 'days' ? 'дн.' : unit === 'years' ? 'лет' : 'мес.';
    return { type: 'duration', count, unit, startDate: '', endDate: '', label: `${count} ${unitLabel}` };
  }
  if (mode === 'range') {
    const startDate = text(values[`${prefix}StartDate`]);
    const endDate = text(values[`${prefix}EndDate`]);
    const label = startDate && endDate ? `${startDate} — ${endDate}` : startDate ? `С ${startDate}` : endDate ? `До ${endDate}` : 'Период не задан';
    return { type: 'range', count: 0, unit: '', startDate, endDate, label };
  }
  return { type: 'indefinite', count: 0, unit: '', startDate: '', endDate: '', label: 'Бессрочно' };
}

export function formObject(form) {
  return Object.fromEntries([...new FormData(form).entries()].map(([key, value]) => [key, typeof value === 'string' ? value.trim() : value]));
}

// Journey from Journal can reach a card before Cash has loaded the catalog.
// Reuse the canonical cached loader only when the catalog is not available.
export async function loyaltyWallets(root) {
  try {
    const current = getWallets();
    const wallets = current.length ? current : await loadWalletCatalog();
    return root?.isConnected === false ? null : wallets;
  } catch (error) {
    if (root?.isConnected !== false) openNotice({ title: 'Кошельки', message: error instanceof Error ? error.message : 'Не удалось загрузить кошельки.' });
    return null;
  }
}

// Shared loyalty form action: no empty/unchanged or duplicate writes.
export function bindLoyaltyFormAction(form, isReady, submit, control = form?.querySelector('button[type="submit"]')) {
  if (!form || !control) return;
  const actions = control.closest('.modal-actions');
  let saving = false;
  const sync = () => {
    const ready = form.checkValidity() && isReady(formObject(form));
    if (actions) actions.hidden = !ready;
    else control.hidden = !ready;
    control.disabled = saving || !ready;
    return ready;
  };
  form.addEventListener('input', sync);
  form.addEventListener('change', sync);
  sync();
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (saving || !sync()) return;
    saving = true;
    sync();
    try { await submit(); }
    finally { saving = false; if (form.isConnected) sync(); }
  });
}

export function people() {
  return getAllPeople();
}

export function personLabel(person = {}) {
  const display = personDisplay(person);
  return display.name || display.uei || 'Без имени';
}

export function personOption(person = {}) {
  const display = personDisplay(person);
  return {
    value: String(person?.key || person?.id || ''),
    label: [display.uei, display.name].filter(Boolean).join(' · ') || 'Без имени',
  };
}

export function resolvePerson(personKey = '') {
  const key = String(personKey || '');
  return people().find((item) => String(item?.key || item?.id || '') === key) || null;
}

export function rows(items = []) {
  return v2ListEntries(items.map((item) => v2ListEntry({
    title: item.title || '',
    subtitle: item.subtitle || '',
    rightTop: item.rightTop || '',
    rightBottom: item.rightBottom || '',
    interactive: Boolean(item.interactive),
    initial: item.initial ?? '',
    image: item.image || '',
    data: item.data || '',
    aria: item.aria || '',
  })));
}

export function mockPerson(name, key) {
  return { key, name, uei: '' };
}

export function availablePeople(fallback = []) {
  const values = people();
  return values.length ? values : fallback;
}

export { loyaltyCardFields };

export function periodLabel(count = 0, unit = 'days') { const amount = Math.max(1, Number(count || 1)); return `${amount} ${unit === 'months' ? 'мес.' : unit === 'years' ? 'лет' : 'дн.'}`; }

export function serviceItems() {
  return getProcedures().map((item) => ({ value: String(item.id || ''), label: item.name || 'Позиция Сервиса' })).filter((item) => item.value);
}

export function serviceName(id = '') { return serviceItems().find((item) => item.value === String(id || ''))?.label || ''; }
