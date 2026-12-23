import { v2ZDismissAffordance } from './z-affordance.js';
import { isV2DesktopWorkspace } from './geometry.js';

const Z_VIEWPORT_OVERSCAN = 'var(--v2-z-viewport-overscan)';
// One geometry and one 12px spacing token for Z and Q.
const SURFACE_HEADER_SPACING = '12px';

const SURFACE_HEADER_STYLE = [
  'position:relative',
  'z-index:20',
  'box-sizing:border-box',
  'min-height:36px',
  'margin:0 -18px',
  'padding:0 18px 0 0',
  `--v2-surface-header-spacing:${SURFACE_HEADER_SPACING}`,
  'display:grid',
  'flex:0 0 auto',
  'grid-template-columns:24px minmax(0,1fr)',
  'align-items:center',
  'padding-top:var(--v2-surface-header-spacing)',
  'padding-bottom:var(--v2-surface-header-spacing)',
  'background:var(--v2-inner-surface,#F5F5F3)',
].join(';');

const SURFACE_HEADER_CONTENT_STYLE = [
  'box-sizing:border-box',
  'grid-column:2',
  'min-height:12px',
  'min-width:0',
  'flex:1 1 auto',
  'padding-left:18px',
  'display:flex',
  'flex-direction:column',
  'gap:var(--v2-surface-header-spacing)',
].join(';');

const Z_BODY_STYLE = [
  'min-width:0',
  'min-height:0',
  'box-sizing:border-box',
  'flex:1 1 auto',
  // The Z/Q body is never a horizontal rail. Its explicit child rails own pan-x.
  // Keep vertical scrolling and the separate surface dismiss gesture intact.
  'overflow-x:hidden',
  'overflow-y:auto',
  'overscroll-behavior:contain',
  '--v2-z-body-section-gap:20px',
].join(';');

const Z_BODY_SECTIONS_STYLE = [
  'min-width:0',
  'box-sizing:border-box',
  'display:flex',
  'flex-direction:column',
  'gap:var(--v2-z-body-section-gap,20px)',
].join(';');

const Z_BODY_SECTION_STYLE = [
  'min-width:0',
  'box-sizing:border-box',
].join(';');

const Z_BODY_KINDS = new Set(['content', 'full', 'list']);
const Z_HEADER_OWNER_BOUND = new WeakSet();

function visibleWorkAreaStyle(style, kind = 'z') {
  return kind === 'z' ? `${style};margin-right:${Z_VIEWPORT_OVERSCAN}` : style;
}

function surfaceHeader(content = '', { kind = 'z', dismiss = true } = {}) {
  const data = kind === 'q' ? 'data-v2-q-header' : 'data-v2-z-header';
  const contentData = kind === 'q' ? 'data-v2-q-header-content' : 'data-v2-z-header-content';
  const contentStyle = visibleWorkAreaStyle(SURFACE_HEADER_CONTENT_STYLE, kind);
  const desktopClose = kind === 'q' && dismiss ? '<button type="button" class="v2-layer__close v2-desktop-q-close" data-v2-q-close aria-label="Закрыть">×</button>' : '';
  const desktopHeading = kind === 'z' ? '<div data-h-title-row><h2 data-h-title></h2><div data-h-accessory></div><button type="button" data-h-back data-v2-z-close>Назад</button></div>' : '';
  return `<div ${data} style="${SURFACE_HEADER_STYLE}">${dismiss ? v2ZDismissAffordance() : ''}${desktopHeading}<div ${contentData} style="${contentStyle}">${content}</div>${desktopClose}</div>`;
}

function surfaceBody(content = '', { kind = 'z' } = {}) {
  const data = kind === 'q' ? 'data-v2-q-body' : 'data-v2-z-body';
  return `<div ${data} style="${visibleWorkAreaStyle(Z_BODY_STYLE, kind)}">${content}</div>`;
}

export function v2ZHeader(content = '') {
  return surfaceHeader(content, { kind: 'z' });
}

export function v2ZBody(content = '') {
  return surfaceBody(content, { kind: 'z' });
}

export function v2QHeader(content = '') {
  return surfaceHeader(content, { kind: 'q' });
}

export function v2QBody(content = '') {
  return surfaceBody(content, { kind: 'q' });
}

export function v2ZBodySection(content = '', { kind = 'content' } = {}) {
  const normalizedKind = Z_BODY_KINDS.has(kind) ? kind : 'content';
  return `<section data-v2-z-body-section="${normalizedKind}" style="${Z_BODY_SECTION_STYLE}">${String(content || '')}</section>`;
}

export function v2ZBodySections(sections = []) {
  const values = (Array.isArray(sections) ? sections : [sections])
    .map((section) => section && typeof section === 'object' && !Array.isArray(section)
      ? { content: section.content ?? '', kind: section.kind ?? 'content' }
      : { content: section ?? '', kind: 'content' })
    .filter((section) => String(section.content || '').trim());
  const listIndex = values.findIndex((section) => section.kind === 'list');
  if (listIndex >= 0 && listIndex !== values.length - 1) {
    throw new Error('Z Body list section must be terminal.');
  }
  return `<div data-v2-z-body-sections style="${Z_BODY_SECTIONS_STYLE}">${values.map((section) => v2ZBodySection(section.content, { kind: section.kind })).join('')}</div>`;
}

// The application root passes dismiss:false; nested Z levels keep the Shared dismiss affordance.
export function v2ZFrame(content = '', { header = '', dismiss = true } = {}) {
  return `${surfaceHeader(header, { kind: 'z', dismiss })}${v2ZBody(content)}`;
}

export function v2QFrame(content = '', { header = '' } = {}) {
  return `${v2QHeader(header)}${v2QBody(content)}`;
}

function resolveZSurface(root) {
  if (!root) return null;
  if (root.matches?.('[data-v2-z],[data-v2-z-layer]')) return root;
  return root.closest?.('[data-v2-z],[data-v2-z-layer]') || null;
}

function bindV2ZHeaderOwner(root) {
  if (!root || Z_HEADER_OWNER_BOUND.has(root) || typeof root.replaceChildren !== 'function') return;
  const replaceChildren = root.replaceChildren.bind(root);
  root.replaceChildren = (...children) => {
    clearV2ZHeaderRows(root);
    return replaceChildren(...children);
  };
  Z_HEADER_OWNER_BOUND.add(root);
}

export function setV2ZHeaderRows(root, rows = [], { desktopTitle = null, desktopAccessory = '' } = {}) {
  const surface = resolveZSurface(root);
  const host = surface?.querySelector?.(':scope > [data-v2-z-header] > [data-v2-z-header-content]');
  if (!host) return [];
  bindV2ZHeaderOwner(root);
  const accessory = surface.querySelector(':scope > [data-v2-z-header] > [data-h-title-row] > [data-h-accessory]');
  if (accessory) accessory.innerHTML = desktopAccessory;
  if (desktopTitle !== null) syncV2DesktopZTitle(surface, desktopTitle);
  const values = (Array.isArray(rows) ? rows : [rows]).filter((row) => String(row || '').trim());
  host.innerHTML = values.map((row, index) => `<div data-v2-z-header-row="${index}" style="min-width:0">${row}</div>`).join('');
  host.querySelectorAll(':scope > [data-v2-z-header-row] > *').forEach((node) => {
    node.style.margin = '0';
  });
  return [...host.querySelectorAll(':scope > [data-v2-z-header-row]')];
}

export function setV2ZHeaderInline(root, content = '') {
  const titleRow = resolveZSurface(root)?.querySelector(':scope > [data-v2-z-header] > [data-h-title-row]');
  if (!titleRow) return null;
  let slot = titleRow.querySelector(':scope > [data-h-inline]');
  if (!slot && content) {
    slot = titleRow.ownerDocument.createElement('div');
    slot.dataset.hInline = '';
    titleRow.querySelector('[data-h-title]')?.after(slot);
  }
  if (!slot) return null;
  slot.innerHTML = content;
  slot.hidden = !content;
  return slot;
}

// When an action occupies its own mobile header row, use the same
// Back button in that row. Its shared click handler and accessible name stay.
export function alignV2ZBackToAction(root, action) {
  const surface=resolveZSurface(root);
  const back=surface?.querySelector('[data-v2-z-dismiss]');
  const row=action?.parentElement;
  const header=back?.parentElement;
  if(!header||!row)return ()=>{};
  const next=back.nextSibling;
  const restore=()=>{
    if(back.parentElement!==header)header.insertBefore(back,next?.parentElement===header?next:header.firstChild);
    delete back.dataset.v2ZBackInToolbar;
  };
  const sync=()=>{
    if(!action.isConnected||action.hidden){restore();return;}
    back.dataset.v2ZBackInToolbar='';
    if(back.parentElement!==row)row.prepend(back);
  };
  const observer=new MutationObserver(sync);
  observer.observe(action,{attributes:true,attributeFilter:['hidden']});
  sync();
  return ()=>{observer.disconnect();restore();};
}

export function clearV2ZHeaderRows(root) {
  const surface = resolveZSurface(root);
  const host = surface?.querySelector?.(':scope > [data-v2-z-header] > [data-v2-z-header-content]');
  if (host) host.replaceChildren();
  surface?.querySelector(':scope > [data-v2-z-header] > [data-h-title-row] > [data-h-accessory]')?.replaceChildren();
}

export function syncV2DesktopZTitle(root, title = '') {
  const surface = resolveZSurface(root);
  const node = surface?.querySelector(':scope > [data-v2-z-header] > [data-h-title-row] > [data-h-title]');
  const next = String(title || '');
  if (node && node.textContent !== next) node.textContent = next;
}

/** Mobile Q table contract. The Q owns navigation, query and fixed totals;
 * the table is the only scroll owner. Domain code supplies controls and cells,
 * never header geometry, offsets or a separate scrolling layout.
 */
// The form scrolls until its counter reaches the fixed Q header. Native
// table headings then pin below the counter in the same scroll container.
export function bindDesktopQStickyCatalog(content,totals,{wide=false}={}){
  const body=content?.closest('[data-v2-q-body]');
  if(!body||!content.contains(totals)||!isV2DesktopWorkspace(body.closest('[data-v2-app]')))return false;
  body.setAttribute('data-q-sticky-catalog','');
  if(wide)body.closest('.v2-layer--standard')?.setAttribute('data-q-wide-catalog','');
  content.setAttribute('data-q-sticky-catalog-content','');
  totals.setAttribute('data-q-sticky-catalog-totals','');
  return true;
}

export function bindMobileQTableLayout(layer,{query,totals,table,actions=null}={}){
  const sheet=layer?.querySelector('.v2-layer--standard');
  const header=sheet?.querySelector(':scope > [data-v2-q-header] > [data-v2-q-header-content]');
  const body=sheet?.querySelector(':scope > [data-v2-q-body]');
  const title=header?.querySelector(':scope > .v2-q-title');
  if(!sheet||!header||!body||!title||!query||!totals||!table)return false;
  sheet.setAttribute('data-q-compact-header','');
  sheet.setAttribute('data-q-table-layout','');
  const row=header.ownerDocument.createElement('div');
  row.className='desktop-q-toolbar ui-header-actions';
  row.setAttribute('data-q-table-title-row','');
  title.replaceWith(row);row.append(title);
  query.classList.add('ui-header-query');
  query.setAttribute('data-q-table-query','');
  query.setAttribute('data-v2-layer-gesture-ignore','');
  header.append(query);
  totals.setAttribute('data-q-table-totals','');
  table.setAttribute('data-q-table-scroll-host','');
  if(actions)actions.setAttribute('data-q-table-actions','');
  return true;
}

/** Move an explicitly selected page-level action into the Desktop Q toolbar.
 * Keep its original node, listeners and any existing Save visibility wrapper.
 * Mobile and non-Q surfaces are no-ops; field-local controls stay in place.
 */
export function moveDesktopQTool(control, { desktopLabel = '', compactHeader = false, titleBelow = false, actionBelowTitle = false, toolsOnly = false } = {}) {
  // Destructive page actions must remain separate at the bottom right.
  if (control?.matches?.('.ui-button--danger,.ui-button--critical,.ui-button--delete-outline')) return false;
  const sheet = control?.closest?.('.v2-layer--standard');
  const body = control?.closest?.('[data-v2-q-body]');
  if (!sheet || !body || !sheet.closest('[data-v2-q="true"]')) return false;
  const desktop = isV2DesktopWorkspace(sheet.closest('[data-v2-app]'));
  if (!desktop && !compactHeader && !actionBelowTitle) return false;
  // Desktop always uses the canonical title and toolbar rows.
  compactHeader = compactHeader && !desktop && !actionBelowTitle;
  const header = sheet.querySelector(':scope > [data-v2-q-header] > [data-v2-q-header-content]');
  if (!header) return false;
  let row = header.querySelector(':scope > .desktop-q-toolbar');
  if (!row) {
    const heading = header.querySelector(':scope > .v2-q-title');
    if (toolsOnly) {
      sheet.setAttribute('data-q-compact-header', '');
      sheet.setAttribute('data-q-tools-only', '');
    } else if (compactHeader) {
      // Keep the existing Q heading, but place it in the action row below.
      sheet.setAttribute('data-q-compact-header', '');
      if (titleBelow) sheet.setAttribute('data-q-title-below', '');
    } else {
      if (!heading) return false;
      const wrapper = header.ownerDocument.createElement('div');
      wrapper.className = 'desktop-q-heading';
      heading.replaceWith(wrapper);
      wrapper.append(heading);
    }
    row = header.ownerDocument.createElement('div');
    row.className = compactHeader ? 'desktop-q-toolbar ui-header-actions' : 'desktop-q-toolbar';
    if (toolsOnly && desktop) row.classList.add('desktop-q-heading');
    row.setAttribute('data-v2-layer-gesture-ignore', '');
    if (compactHeader && heading && !titleBelow) row.append(heading);
    if (compactHeader && titleBelow && heading) header.insertBefore(row, heading);
    else header.append(row);
    if (!compactHeader) sheet.classList.add('desktop-q-fixed-tools');
    if (actionBelowTitle) {
      sheet.setAttribute('data-q-compact-header', '');
      sheet.setAttribute('data-q-controls-below-back', '');
      sheet.setAttribute('data-q-title-with-back', '');
    }
  }
  const actions = control.closest('.modal-actions');
  // The existing save controller owns this wrapper's visibility and inert
  // state. Keep it around the same button, not in the scrollable Q body.
  const slot = actions && actions.children.length === 1 && actions.firstElementChild === control
    ? actions : control;
  const previous = slot.parentElement;
  if (desktopLabel) {
    const originalLabel = control.getAttribute('aria-label') || control.textContent.trim();
    control.setAttribute('aria-label', originalLabel);
    control.title = originalLabel;
    control.textContent = desktopLabel;
  }
  // Once moved, the header action must not behave like a floating body footer.
  if (actionBelowTitle && slot === actions) slot.classList.remove('profile-actions', 'modal-actions');
  slot.classList.add('desktop-q-action-slot');
  row.append(slot);
  if (previous?.matches('.app-settings-panel') && !previous.children.length) previous.remove();
  return true;
}

// Keep a submit control connected to the same form after moving it into the Q header.
export function moveQFormSave(form, control) {
  if (!form || !control || !moveDesktopQTool(control, { actionBelowTitle: true })) return false;
  form.id ||= 'q-form-'+crypto.randomUUID();
  control.setAttribute('form', form.id);
  return true;
}

// Move an existing single form action outside the scrolling Q body, using
// the same end-aligned footer as the card detail. Keep native form ownership.
export function moveQFooterEnd(control) {
  const sheet = control?.closest('.v2-layer--standard');
  const actions = control?.closest('.modal-actions');
  if (!sheet || !actions || actions.children.length !== 1) return null;
  const form = control.form;
  if (form && control.type === 'submit') {
    form.id ||= 'q-form-'+crypto.randomUUID();
    control.setAttribute('form', form.id);
  }
  actions.classList.remove('profile-actions', 'modal-actions');
  actions.setAttribute('data-q-footer-end', '');
  const slot = actions.ownerDocument.createElement('div');
  slot.setAttribute('data-q-footer-end-action', '');
  slot.append(control);
  actions.append(slot);
  sheet.append(actions);
  control.classList.add('ui-button--content-width');
  return actions;
}

export function placeQTitleWithBack(layer) {
  const title = layer?.querySelector('[data-v2-q-header-content] > .v2-q-title');
  const sheet = title?.closest('.v2-layer--standard');
  if (!sheet) return;
  const heading = title.ownerDocument.createElement('div');
  heading.className = 'desktop-q-heading';
  title.replaceWith(heading);
  heading.append(title);
  sheet.setAttribute('data-q-compact-header', '');
  sheet.setAttribute('data-q-title-with-back', '');
}

/** Desktop Q destructive footer, using the existing measured modal-actions
 * owner. The original control and its confirmation handler are retained. */
export function pinDesktopQDanger(control, { allViewports = false } = {}) {
  if (!control?.matches?.('.ui-button--danger,.ui-button--critical,.ui-button--delete-outline')) return false;
  const sheet = control.closest('.v2-layer--standard');
  const body = control.closest('[data-v2-q-body]');
  if (!sheet || !body || !sheet.closest('[data-v2-q="true"]')
      || (!allViewports && !isV2DesktopWorkspace(sheet.closest('[data-v2-app]')))) return false;
  const footer = control.parentElement;
  if (footer?.parentElement !== body || footer.children.length !== 1) return false;
  footer.classList.remove('app-settings-panel');
  footer.classList.add('modal-actions', 'v2-desktop-danger-footer');
  if (allViewports) footer.classList.add('v2-q-danger-footer--all');
  control.setAttribute('data-ui-keyboard-action', 'auxiliary');
  return true;
}
