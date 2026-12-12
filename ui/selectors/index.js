import { escapeHtml } from '../utils/escape-html.js';
import { button, compactButton } from '../buttons/index.js';
import { modal, mountModal } from '../modals/index.js';

let selectorEventsReady = false;
let selectorId = 0;

function normalizeOptions(options = []) {
  return (Array.isArray(options) ? options : []).map((option) => {
    const item = typeof option === 'string' ? { value: option, label: option } : option || {};
    return {
      value: String(item.value ?? ''),
      label: String(item.label ?? item.value ?? ''),
      displayLabel: item.displayLabel == null ? null : String(item.displayLabel),
      meta: String(item.meta ?? ''),
      indicatorColor: String(item.indicatorColor ?? '').trim(),
      fieldState: ['unused', 'placed', 'active'].includes(item.fieldState) ? item.fieldState : '',
    };
  });
}

function closeSelector(surface) {
  if(surface?.hasAttribute('data-ui-selector-inline')){
    surface.uiSourceTrigger?.setAttribute('aria-expanded','false');
    surface.uiSourceTrigger?.removeAttribute('aria-controls');
    surface.remove();
    return;
  }
  const modalRoot = surface?.closest?.('[data-modal]');
  if (modalRoot?.v2Close) modalRoot.v2Close();
  else surface?.remove?.();
}

function commitSelectorValue(surface, value, label, meta = '', indicatorColor = '') {
  const input = surface?.uiSourceInput || document.getElementById(surface?.dataset.inputId || '');
  const trigger = surface?.uiSourceTrigger || input?.closest('.ui-select')?.querySelector('[data-ui-select-trigger]');
  if (!input || !trigger) {
    closeSelector(surface);
    return;
  }
  input.value = String(value ?? '');
  const valueNode = trigger.querySelector('.ui-select__value');
  const metaNode = trigger.querySelector('.ui-select__meta');
  const indicatorNode = trigger.querySelector('.ui-select__indicator');
  const chosen = JSON.parse(trigger.dataset.options || '[]').find(option => String(option.value) === String(value));
  if (valueNode) valueNode.textContent = String(chosen?.displayLabel ?? label ?? value ?? '');
  if (metaNode) {
    metaNode.textContent = String(meta || '');
    metaNode.hidden = !meta;
  }
  if (indicatorNode) {
    indicatorNode.hidden = !indicatorColor;
    indicatorNode.style.setProperty('--ui-select-indicator', String(indicatorColor || 'transparent'));
  }
  closeSelector(surface);
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new Event('change', { bubbles: true }));
}

function filterSelector(surface, query) {
  const needle = String(query || '').trim().toLocaleLowerCase('ru');
  surface.querySelectorAll('[data-ui-select-option]').forEach((option) => {
    const text = `${option.dataset.value || ''} ${option.textContent || ''}`.toLocaleLowerCase('ru');
    option.hidden = Boolean(needle) && !text.includes(needle);
  });
}

function ensureSelectorEvents() {
  if (selectorEventsReady || typeof document === 'undefined') return;
  selectorEventsReady = true;

  document.addEventListener('click', (event) => {
    const trigger = event.target.closest?.('[data-ui-select-trigger]');
    if (!trigger) return;
    event.preventDefault();
    openSelector(trigger);
  });

  document.addEventListener('click', (event) => {
    const option = event.target.closest?.('[data-ui-select-option]');
    if (!option) return;
    const surface = option.closest('[data-ui-selector]');
    if (!surface) return;
    commitSelectorValue(
      surface,
      option.dataset.value ?? '',
      option.querySelector('.ui-selector__option-label')?.textContent ?? '',
      option.dataset.meta ?? '',
      option.dataset.indicatorColor ?? '',
    );
  });

  document.addEventListener('input', (event) => {
    const search = event.target.closest?.('[data-ui-selector-search]');
    if (!search) return;
    const surface = search.closest('[data-ui-selector]');
    if (surface) filterSelector(surface, search.value);
  });

  document.addEventListener('pointerdown',(event)=>{
    for(const surface of document.querySelectorAll('[data-ui-selector-inline]')){
      if(!surface.contains(event.target)&&!surface.uiSourceTrigger?.contains(event.target))closeSelector(surface);
    }
  },true);

  document.addEventListener('keydown', (event) => {
    const search = event.target.closest?.('[data-ui-selector-search]');
    if (search && event.key === 'Enter') {
      event.preventDefault();
      const surface = search.closest('[data-ui-selector]');
      if (!surface || surface.uiSourceTrigger?.hasAttribute('data-ui-select-explicit-choice')) return;
      const query = search.value.trim();
      if (!query) return;
      const options = JSON.parse(surface.dataset.options || '[]');
      const exact = options.find((option) => option.label.toLocaleLowerCase('ru') === query.toLocaleLowerCase('ru') || option.value.toLocaleLowerCase('ru') === query.toLocaleLowerCase('ru'));
      if (exact) commitSelectorValue(surface, exact.value, exact.label, exact.meta, exact.indicatorColor);
      else if (surface.dataset.allowCustom === 'true') commitSelectorValue(surface, query, query);
      return;
    }
    if (event.key !== 'Escape') return;
    document.querySelectorAll('[data-ui-selector]').forEach(closeSelector);
  });
}

function openSelector(trigger) {
  const inline=trigger.hasAttribute('data-ui-select-inline');
  const currentInline=inline&&trigger.getAttribute('aria-expanded')==='true';
  document.querySelectorAll('[data-ui-selector]').forEach(closeSelector);
  if(currentInline)return;

  const inputId = trigger.dataset.inputId;
  const input = inputId ? document.getElementById(inputId) : null;
  if (!input) return;

  const options = JSON.parse(trigger.dataset.options || '[]');
  const currentValue = String(input.value ?? '');
  const selectedIndex = options.findIndex((option) => String(option.value ?? '') === currentValue);
  const optionMarkup = options.map((option, index) => `
    <button type="button" class="ui-selector__option${index === selectedIndex ? ' is-current' : ''}" data-ui-select-option data-value="${escapeHtml(option.value)}" data-meta="${escapeHtml(option.meta || '')}" data-indicator-color="${escapeHtml(option.indicatorColor || '')}"${option.fieldState ? ` data-field-state="${escapeHtml(option.fieldState)}"` : ''}>
      <span class="ui-selector__option-indicator"${option.indicatorColor ? ` style="--ui-select-indicator:${escapeHtml(option.indicatorColor)}"` : ' hidden'} aria-hidden="true"></span>
      <span class="ui-selector__option-main"><span class="ui-selector__option-label">${escapeHtml(option.label)}</span>${option.meta ? `<small>${escapeHtml(option.meta)}</small>` : ''}</span>
    </button>`).join('');
  const searchable = trigger.dataset.searchable === 'true';
  const allowCustom = trigger.dataset.allowCustom === 'true';
  const placeholder = trigger.dataset.placeholder || 'Начните вводить';

  const centered = trigger.closest('.ui-select')?.classList.contains('ui-select--center');
  const content = `<div class="ui-selector${centered ? ' ui-selector--center' : ''}" data-ui-selector data-input-id="${escapeHtml(input.id)}">
    <div class="ui-selector__wheel${searchable ? ' is-searchable' : ''}" role="listbox" aria-label="Выбор значения">
      ${searchable ? `<div class="ui-selector__search-wrap"><input class="ui-selector__search" type="search" data-ui-selector-search placeholder="${escapeHtml(placeholder)}" autocomplete="off"></div>` : ''}
      <div class="ui-selector__viewport">${optionMarkup}</div>
    </div>
  </div>`;

  const desktopContactSelector = Boolean(trigger.closest('.people-filter-popup, .people-card-appearance-q, .people-overview-toolbar, .stock-desktop-select'));
  const desktopCardField = Boolean(trigger.matches('[data-card-line-field]') && trigger.closest('.desktop-appearance-q, .people-card-appearance-q'));
  const popupClass = (desktopContactSelector || desktopCardField) ? 'people-action-popup people-filter-selector' + (desktopCardField ? ' people-card-field-selector' : '') : '';
  let surface;
  if(inline){
    const wrapper=trigger.closest('.ui-select');
    if(!wrapper)return;
    wrapper.insertAdjacentHTML('afterend',content);
    surface=wrapper.nextElementSibling;
    surface.setAttribute('data-ui-selector-inline','');
    surface.setAttribute('data-v2-layer-gesture-ignore','');
    surface.id=inputId+'-dropdown';
    trigger.setAttribute('aria-expanded','true');
    trigger.setAttribute('aria-controls',surface.id);
  }else{
    const modalRoot=mountModal(trigger,modal(content,{variant:'x',title:trigger.dataset.pickerTitle||'Выбор',xRole:'picker',className:popupClass}));
    surface=modalRoot?.querySelector('[data-ui-selector]');
  }
  if (!surface) return;
  surface.uiSourceInput = input;
  surface.uiSourceTrigger = trigger;
  surface.dataset.options = JSON.stringify(options);
  surface.dataset.allowCustom = allowCustom ? 'true' : 'false';

  if (searchable) {
    const search = surface.querySelector('[data-ui-selector-search]');
    if(!inline)search?.focus();
    if (currentValue && !options.some((option) => option.value === currentValue)) search.value = currentValue;
    if (search?.value) filterSelector(surface, search.value);
  } else {
    const viewport = surface.querySelector('.ui-selector__viewport');
    const current = viewport?.querySelector('.is-current');
    if (viewport && current) {
      const targetTop = current.offsetTop - (viewport.clientHeight - current.offsetHeight) / 2;
      viewport.scrollTop = Math.max(0, targetTop);
    }
  }
}


/** Shared presentation for all selectors, independent of selection cardinality. */
function selectorControl({ value = '', meta = '', indicatorColor = '', attributes = '' } = {}) {
  return `<button type="button" class="ui-select__control"${attributes ? ` ${attributes}` : ''}>
      <span class="ui-select__selection">
        <span class="ui-select__indicator"${indicatorColor ? ` style="--ui-select-indicator:${escapeHtml(indicatorColor)}"` : ' hidden'} aria-hidden="true"></span>
        <span class="ui-select__text"><span class="ui-select__value">${escapeHtml(value)}</span><small class="ui-select__meta"${meta ? '' : ' hidden'}>${escapeHtml(meta)}</small></span>
      </span>
      <span class="ui-select__chevron" aria-hidden="true">⌄</span>
    </button>`;
}

/** Shared selector appearance, external picker (e.g. multiple choice). */
export function selectionTrigger({ value = 'Выбрать', meta = '', aria = '', data = '', className = '' } = {}) {
  const attributes = `${data ? ` ${data}` : ''}${aria ? ` aria-label="${escapeHtml(aria)}"` : ''} aria-haspopup="dialog"`;
  return `<div class="field ui-select${className ? ` ${escapeHtml(className)}` : ''}">${selectorControl({ value, meta, attributes })}</div>`;
}

export function select({ name = '', label = '', value = '', options = [], aria = '', className = '', data = '', searchable = false, allowCustom = false, placeholder = '', triggerKind = '', pickerTitle = '', inline = false } = {}) {
  ensureSelectorEvents();

  const normalized = normalizeOptions(options);
  const stringValue = String(value ?? '');
  if (stringValue && !normalized.some((option) => option.value === stringValue) && allowCustom) normalized.unshift({ value: stringValue, label: stringValue });
  const inputId = `ui-select-${++selectorId}`;
  const current = normalized.find((option) => option.value === stringValue) || (!stringValue && placeholder ? { value: '', label: placeholder, meta: '', indicatorColor: '' } : normalized[0]) || { value: '', label: placeholder || 'Выбрать', meta: '', indicatorColor: '' };
  const optionData = escapeHtml(JSON.stringify(normalized));
  const dataAttrs = data ? ` ${data}` : '';
  const triggerAttributes = `data-ui-select-trigger${inline?' data-ui-select-inline aria-haspopup="listbox" aria-expanded="false"':''} data-input-id="${inputId}" data-options="${optionData}" data-searchable="${searchable ? 'true' : 'false'}" data-allow-custom="${allowCustom ? 'true' : 'false'}" data-placeholder="${escapeHtml(placeholder)}"${pickerTitle ? ` data-picker-title="${escapeHtml(pickerTitle)}"` : ''}${dataAttrs}`;
  if (triggerKind) return `<div class="ui-select ${escapeHtml(className)}">
    <input id="${inputId}" type="hidden" name="${escapeHtml(name)}" value="${escapeHtml(stringValue)}"${dataAttrs}>
    ${triggerKind === 'toolbar-add'
      ? button('+', { variant:'secondary', data:triggerAttributes + ' data-ui-toolbar-picker aria-haspopup="dialog"', aria:aria || label })
      : compactButton({ kind: triggerKind, data: triggerAttributes + ' aria-haspopup="dialog"', aria: aria || label })}
  </div>`;

  return `<label class="field ui-select ${escapeHtml(className)}">
    ${label ? `<span>${escapeHtml(label)}</span>` : ''}
    <input id="${inputId}" type="hidden" name="${escapeHtml(name)}" value="${escapeHtml(stringValue)}"${dataAttrs}>
    ${selectorControl({
      value: current.displayLabel ?? current.label,
      meta: current.meta || '',
      indicatorColor: current.indicatorColor,
      attributes: triggerAttributes + (aria ? ` aria-label="${escapeHtml(aria)}"` : ''),
    })}
  </label>`;
}

export function searchableSelect({ label = '', name = '', value = '', options = [], placeholder = 'Начните вводить', required = false, aria = '' } = {}) {
  return select({ label: required && label && !label.trim().endsWith('*') ? `${label} *` : label, name, value, options, placeholder, searchable: true, allowCustom: true, aria: aria || label });
}
