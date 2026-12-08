import { modal, mountModal } from '../modals/index.js';
import { button } from '../buttons/index.js';
import { escapeHtml } from '../utils/escape-html.js';
import { isV2DesktopWorkspace } from '../v2/geometry.js';

export const COLOR_PALETTE = Object.freeze([
  '#FFFF00', '#FF1111', '#111111', '#777A7D', '#2C2A28', '#817A73', '#D7D1CA',
  '#F6D32D', '#F2C94C', '#F2994A', '#F08C46', '#E76F51',
  '#E63946', '#D62828', '#B42318', '#9B1C31', '#7F1D1D',
  '#FF6B9D', '#E64980', '#C2255C', '#A61E4D', '#7A284B',
  '#C77DFF', '#9D4EDD', '#7B2CBF', '#5A189A', '#3C096C',
  '#74C0FC', '#339AF0', '#1C7ED6', '#1864AB', '#0B3C5D',
  '#63E6BE', '#20C997', '#12B886', '#0F766E', '#0B7285',
  '#8CE99A', '#51CF66', '#37B24D', '#2B8A3E', '#1B5E20',
  '#DDB892', '#BC8A5F', '#9C6644', '#7F5539', '#5B4636',
  '#FFFFFF', '#E9ECEF', '#ADB5BD', '#6C757D', '#212529',
  '#927D7D', '#CDBABA', '#EFE5E5', '#DCE5EC', '#E0D6D6',
  '#F5F5F3', '#F2F2F2', '#D7D7D7', '#E7E1D8', '#D8D3CF',
  '#FFF3D1', '#F5E7BA', '#F8D8B9', '#F2C2B3', '#F4D6D6',
  '#F4DFE9', '#E7C3D7', '#E7DFF2', '#D5C9E8', '#C5D3EC',
  '#E5F0FA', '#D0E6F3', '#C3DBE7', '#D9EFEC', '#BFDCD6',
  '#E6F0DB', '#CFE1BE', '#D9DEB9', '#E9E8CE', '#EDE4D2',
  '#B9C9D8', '#B9D2CB', '#C8D1E6', '#DDC9E0', '#D9C2B8'
]);

function exactHex(value = '') {
  const normalized = String(value || '').trim().toUpperCase();
  return /^#[0-9A-F]{6}$/.test(normalized) ? normalized : '';
}

export function colorPicker({ name = 'color', value = COLOR_PALETTE[0], colors = COLOR_PALETTE, required = false, compact = false } = {}) {
  const palette = Array.isArray(colors) && colors.length ? colors : COLOR_PALETTE;
  const requested = exactHex(value);
  const selected = requested || (required ? '' : palette[0]);
  const swatchStyle = selected ? ` style="background:${escapeHtml(selected)}"` : '';
  const emptyClass = selected ? '' : ' is-empty';
  const trigger = compact
    ? `<button type="button" class="ui-select__control color-picker__compact" data-color-open data-v2-anchor-width="246" aria-label="Цвет" aria-haspopup="dialog" aria-expanded="false"><span class="color-picker__swatch${emptyClass}" data-color-swatch${swatchStyle}></span><span class="ui-select__chevron" aria-hidden="true">⌄</span></button>`
    : `<button type="button" class="color-picker__trigger" data-color-open><span class="color-picker__swatch${emptyClass}" data-color-swatch${swatchStyle}></span><span>Выбор цвета</span></button>`;
  return `<div class="color-picker" data-color-picker data-color-name="${escapeHtml(name)}" data-color-required="${required ? 'true' : 'false'}"><input type="hidden" name="${escapeHtml(name)}" value="${escapeHtml(selected)}" data-color-value>${trigger}</div>`;
}

// Desktop uses the same anchored X picker as the shared select and duration controls.
function mountColorPalette(root, content, title, anchor = null) {
  const desktop = Boolean(anchor?.matches?.('button') && isV2DesktopWorkspace(anchor.closest('[data-v2-app]')));
  const compact = Boolean(anchor?.matches?.('.color-picker__compact') && anchor.closest('[data-v2-app]'));
  const anchored = desktop || compact || Boolean(anchor?.matches?.('[data-ui-toolbar-picker]') && anchor.closest('[data-v2-app]'));
  return mountModal(anchored ? anchor : root, modal(content, {
    variant: 'x',
    title,
    className: compact ? 'modal--color-sheet modal--color-dropdown' : 'modal--color-sheet',
    ...(anchored ? { xRole: 'picker' } : {}),
  }));
}

export function initColorPickers(root, colors = COLOR_PALETTE) {
  const paletteColors = Array.isArray(colors) && colors.length ? colors : COLOR_PALETTE;
  root.querySelectorAll('[data-color-picker]').forEach((picker) => {
    const value = picker.querySelector('[data-color-value]');
    const swatch = picker.querySelector('[data-color-swatch]');
    const open = picker.querySelector('[data-color-open]');
    if (!value || !swatch || !open) return;
    open.onclick = () => {
      const palette = paletteColors.map((color) => `<button type="button" class="color-picker__option ${color === value.value ? 'is-selected' : ''}" data-color-option="${escapeHtml(color)}" aria-label="Цвет ${escapeHtml(color)}"><span style="background:${escapeHtml(color)}"></span></button>`).join('');
      const m = mountColorPalette(root, `<div class="compact-form"><div class="color-picker__palette" data-color-palette>${palette}</div></div>`, 'Выбор цвета', open);
      if (m && open.hasAttribute('aria-expanded')) {
        open.setAttribute('aria-expanded', 'true');
        const close = m.v2Close?.bind(m);
        m.v2Close = () => {
          open.setAttribute('aria-expanded', 'false');
          close?.();
        };
      }
      m?.querySelectorAll('[data-color-option]').forEach((option) => option.addEventListener('click', () => {
        value.value = option.dataset.colorOption || paletteColors[0];
        swatch.style.background = value.value;
        swatch.classList.remove('is-empty');
        value.dispatchEvent(new Event('change', { bubbles: true }));
        m.v2Close?.();
      }));
    };
  });
}

export function openColorPickerAction({
  value = '',
  title = 'Выбор цвета',
  confirm = false,
  allowNone = false,
  anchor = null,
  onSelect = () => {},
} = {}) {
  const selected = allowNone && value === 'none' ? 'none' : exactHex(value);
  let next = selected || COLOR_PALETTE[0];
  const noneOption = allowNone ? `<button type="button" class="color-picker__option ${selected === 'none' ? 'is-selected' : ''}" data-shared-color-option="none" aria-label="Без фона" title="Без фона"><span class="color-swatch--none"></span></button>` : '';
  const palette = noneOption + COLOR_PALETTE.map((color) => `<button type="button" class="color-picker__option ${color === selected ? 'is-selected' : ''}" data-shared-color-option="${escapeHtml(color)}" aria-label="Цвет ${escapeHtml(color)}"><span style="background:${escapeHtml(color)}"></span></button>`).join('');
  const content = `<div class="color-picker__palette" data-color-palette>${palette}</div>${confirm ? button('Сохранить', { data: 'data-shared-color-save' }) : ''}`;
  const layer = mountColorPalette(document.body, content, title, anchor);

  const selectOption = (option) => {
    next = option.dataset.sharedColorOption || COLOR_PALETTE[0];
    layer?.querySelectorAll('[data-shared-color-option]').forEach((item) => {
      item.classList.toggle('is-selected', item === option);
    });
  };

  layer?.querySelectorAll('[data-shared-color-option]').forEach((option) => option.addEventListener('click', () => {
    selectOption(option);
    if (confirm) return;
    layer.v2Close?.();
    onSelect(next);
  }));

  layer?.querySelector('[data-shared-color-save]')?.addEventListener('click', () => {
    layer.v2Close?.();
    onSelect(next);
  });
  return layer;
}
