import { text } from './html.js';
import { v2ModalPortalGeometry, v2QModalPortalGeometry, isV2DesktopWorkspace } from './geometry.js';
import {
  activeV2ModalSurface,
  lockV2ModalSurface,
  unlockV2ModalSurface,
  lockV2StageInteraction,
  unlockV2StageInteraction,
} from './lifecycle.js';
import { initV2LayerDismissGesture } from './swipe.js';

export function v2Layer(content = '', { kind = 'standard', title = '', className = '' } = {}) {
  const allowed = new Set(['top', 'standard', 'bottom', 'technical']);
  const resolved = allowed.has(kind) ? kind : 'standard';
  const closeControl = resolved === 'technical'
    ? '<button type="button" class="v2-layer__close" data-v2-layer-close aria-label="Закрыть">×</button>'
    : '';
  const gestureZone = resolved === 'top' || resolved === 'bottom'
    ? `<span class="v2-layer__gesture-zone v2-layer__gesture-zone--${resolved}" data-v2-layer-gesture-zone aria-hidden="true"></span>`
    : '';
  const inner = `${title ? `<header class="v2-layer__header"><h2>${text(title)}</h2></header>` : ''}${content}`;
  // One technical surface contract: X is a fixed sibling, only the inner
  // body scrolls. Every current and future technical modal gets this layout.
  const body = resolved === 'technical'
    ? `<div class="v2-layer__technical-body">${inner}</div>`
    : inner;
  return `<div class="v2-layer-backdrop" data-v2-layer data-v2-layer-kind="${resolved}"><section class="v2-layer v2-layer--${resolved} ${text(className)}" role="dialog" aria-modal="true" aria-label="${text(title)}" tabindex="-1">${closeControl}${gestureZone}${body}</section></div>`;
}

function mountV2ModalPortal(host, app = null, kind = 'standard', anchor = null) {
  if (!host) return null;

  const portal = document.createElement('div');
  // Every app modal must share the same containing block as H and Z.
  // A separate fixed body portal follows iOS VisualViewport panning on
  // its own timeline and moves Q/X independently of the application.
  const owner = app || document.body;
  const inApp = Boolean(app);
  portal.className = inApp
    ? 'v2-layer-portal v2-layer-portal--workspace'
    : 'v2-layer-portal v2-layer-portal--viewport';
  portal.dataset.v2LayerPortal = '';
  owner.appendChild(portal);
  let qLayer = false;

  const sync = () => {
    if (!portal.isConnected || !host.isConnected) return;
    // Portal and app share the same stable coordinate space. Never clip
    // modal geometry to a shrinking visual viewport or its transient origin.
    const hostRect = host.getBoundingClientRect();
    const appRect = app?.getBoundingClientRect() || hostRect;
    const layoutViewport = {
      offsetLeft: appRect.left,
      offsetTop: appRect.top,
      width: appRect.width,
      height: appRect.height,
    };
    const wide = isV2DesktopWorkspace(app);
    let geometry = v2ModalPortalGeometry(wide && (kind === 'top' || kind === 'bottom') ? appRect : hostRect, layoutViewport);
    const anchorRect = kind === 'bottom' && anchor?.isConnected ? anchor.getBoundingClientRect() : null;
    const anchored = Boolean(anchorRect && anchorRect.width > 0 && anchorRect.height > 0);
    portal.classList.toggle('is-anchored', anchored);
    if (anchored) {
      geometry = v2ModalPortalGeometry(appRect, layoutViewport);
      const gap = 6;
      // An explicit preferred width is presentation metadata, not a second portal.
      const requestedWidth = Number(anchor.dataset.v2AnchorWidth);
      const explicitWidth = Number.isFinite(requestedWidth) && requestedWidth > 0;
      const preferredWidth = explicitWidth ? requestedWidth : anchor.matches('[data-people-desktop-filter]') ? 360 : 240;
      const width = Math.min(Math.max(anchorRect.width, preferredWidth), explicitWidth ? preferredWidth : 380, Math.max(0, appRect.width - 16));
      const left = Math.max(8, Math.min(anchorRect.left - appRect.left, appRect.width - width - 8));
      const below = Math.max(0, appRect.bottom - anchorRect.bottom - gap - 8);
      const above = Math.max(0, anchorRect.top - appRect.top - gap - 8);
      const openAbove = below < 280 && above > below;
      portal.style.setProperty('--v2-anchor-left', `${left}px`);
      portal.style.setProperty('--v2-anchor-width', `${width}px`);
      portal.style.setProperty('--v2-anchor-top', openAbove ? 'auto' : `${anchorRect.bottom - appRect.top + gap}px`);
      portal.style.setProperty('--v2-anchor-bottom', openAbove ? `${appRect.bottom - anchorRect.top + gap}px` : 'auto');
      portal.style.setProperty('--v2-anchor-max-height', `${Math.max(0, openAbove ? above : below)}px`);
    }
    if (qLayer && app) {
      geometry = v2ModalPortalGeometry(appRect, layoutViewport);
      const headerBottom = app.querySelector?.('[data-v2-header]')?.getBoundingClientRect?.().bottom;
      const qGeometry = v2QModalPortalGeometry(appRect, layoutViewport, { headerBottom });
      portal.style.setProperty('--v2-q-top', `${Math.max(0, qGeometry.top - geometry.top)}px`);
      portal.style.setProperty('--v2-q-left', `${Math.max(0, qGeometry.left - geometry.left)}px`);
    } else {
      portal.style.removeProperty('--v2-q-top');
      portal.style.removeProperty('--v2-q-left');
    }
    portal.style.left = `${geometry.left - (inApp ? appRect.left : 0)}px`;
    portal.style.top = `${geometry.top - (inApp ? appRect.top : 0)}px`;
    portal.style.width = `${geometry.width}px`;
    portal.style.height = `${geometry.height}px`;
  };

  let settleFrame = 0;
  const settle = () => {
    if (settleFrame) return;
    settleFrame = requestAnimationFrame(() => {
      settleFrame = 0;
      sync();
    });
  };

  sync();
  const resizeObserver = typeof ResizeObserver === 'function' ? new ResizeObserver(settle) : null;
  resizeObserver?.observe(host);
  if (app && host !== app) resizeObserver?.observe(app);
  window.addEventListener('resize', settle);
  if (!inApp) window.visualViewport?.addEventListener('resize', settle);
  // Keyboard focus and visual viewport panning do not change portal geometry.

  return {
    portal,
    sync: settle,
    setQLayer(value) {
      qLayer = Boolean(value);
      portal.classList.toggle('is-q', qLayer);
      sync();
      settle();
    },
    dispose() {
      resizeObserver?.disconnect();
      if (settleFrame) cancelAnimationFrame(settleFrame);
      settleFrame = 0;
      window.removeEventListener('resize', settle);
      if (!inApp) window.visualViewport?.removeEventListener('resize', settle);
      // No focus/scroll geometry listeners to dispose.
      if (portal.isConnected) portal.remove();
    },
  };
}

// Keep the modal veil and its interaction locks until rapid dismissal taps settle.
const ANCHORED_VEIL_SETTLE_MS = 320;
const modalHeaderLocks = new WeakMap();

function retainModalHeaderTarget(target) {
  if (!target) return () => {};
  const next = (modalHeaderLocks.get(target) || 0) + 1;
  modalHeaderLocks.set(target, next);
  target.classList.add('is-modal-locked');
  let released = false;
  return () => {
    if (released) return;
    released = true;
    const count = Math.max(0, (modalHeaderLocks.get(target) || 1) - 1);
    if (count) modalHeaderLocks.set(target, count);
    else {
      modalHeaderLocks.delete(target);
      target.classList.remove('is-modal-locked');
    }
  };
}

function lockModalHeader(app) {
  const header = app?.querySelector?.('[data-v2-header]');
  if (!header) return () => {};
  header.inert = true;
  const release = retainModalHeaderTarget(header);
  return () => {
    release();
    if (!modalHeaderLocks.has(header)) header.inert = false;
  };
}

function applicationLayers() {
  return [...document.querySelectorAll('[data-v2-layer]:not([data-v2-layer-kind="technical"])')];
}

function qLayerKey(layer) {
  if (layer?.dataset?.v2Q !== 'true') return '';
  const explicit = String(layer.dataset.v2QKey || '').trim();
  if (explicit) return explicit;
  return String(layer.querySelector(':scope > .v2-layer')?.getAttribute('aria-label') || '').trim();
}

function applicationLayerKey(layer) {
  if (!layer) return '';
  const explicit = String(layer.dataset.v2LayerKey || '').trim();
  if (explicit) return explicit;
  if (layer.dataset.v2Q === 'true') {
    const key = qLayerKey(layer);
    return key ? `q:${key}` : '';
  }
  const kind = String(layer.dataset.v2LayerKind || '').trim();
  const label = String(layer.querySelector(':scope > .v2-layer')?.getAttribute('aria-label') || '').trim();
  if (kind === 'bottom') return label ? `${kind}:${xLayerRole(layer)}:${label}` : '';
  return label ? `${kind}:${label}` : '';
}

function xLayerRole(layer) {
  if (layer?.dataset?.v2LayerKind !== 'bottom') return '';
  const role = String(layer.dataset.v2XRole || '').trim();
  return role === 'action' || role === 'picker' ? role : 'editor';
}

function canOpenApplicationModal(node) {
  const key = applicationLayerKey(node);
  if (!key) return true;
  return !applicationLayers().some((layer) => applicationLayerKey(layer) === key);
}

function applyXTransitionPolicy(node, root) {
  if (node?.dataset?.v2LayerKind !== 'bottom') return;
  const parent = applicationLayers().at(-1);
  if (parent?.dataset?.v2LayerKind !== 'bottom') return;
  // A dropdown anchored to a control in an action menu must keep its anchor.
  // Editors and all other X transitions still replace that action menu.
  const nestedPicker = xLayerRole(node) === 'picker' &&
    root?.matches?.('[data-v2-nested-picker]') && parent.contains(root);
  if (xLayerRole(parent) === 'action' && !nestedPicker) parent.v2Close?.();
}

// Deletion confirmations share one safety policy across Mobile and Desktop.
 // Only explicit delete-confirm actions or destructive actions in a deletion
 // dialog qualify; ordinary action menus and edit forms are not rearranged.
function prepareV2DeletionConfirmation(node) {
  if (node.dataset.v2LayerKind !== 'bottom') return null;
  const sheet = node.querySelector(':scope > .v2-layer');
  if (!sheet) return null;
  const normalize = value => String(value || '').trim().toLocaleLowerCase('ru');
  const title = normalize(sheet.getAttribute('aria-label'));
  const heading = normalize(sheet.querySelector('.modal-title h2')?.textContent);
  const isDeleteTitle = /^(?:удалить|удаление|снять с продажи|снятие с продажи)(?:$|[\s?])/;
  const isDeleteAction = /^(?:удалить|да,?\s+удалить|снять с продажи)(?:$|[\s?])/;
  const isCancel = /^(?:отмена|отменить|не удалять|нет|нет,?\s+отмена)$/;
  for (const group of sheet.querySelectorAll('.modal-actions')) {
    const controls = [...group.children].filter(child => child.matches('button'));
    if (controls.length < 1 || controls.length > 2) continue;
    const destructive = controls.find(control => {
      const explicit = [...control.attributes].some(attr => /^data-/.test(attr.name)
        && /(?:confirm.*(?:delete|remove)|(?:delete|remove).*confirm)/i.test(attr.name));
      return explicit || ((isDeleteTitle.test(title) || isDeleteTitle.test(heading))
        && isDeleteAction.test(normalize(control.textContent))
        && control.matches('.ui-button--danger,.ui-button--critical,.ui-button--delete-outline'));
    });
    if (!destructive) continue;
    let cancel = controls.find(control => control !== destructive && isCancel.test(normalize(control.textContent)));
    if (controls.length === 2 && !cancel) continue;
    const created = !cancel;
    if (created) {
      cancel = document.createElement('button');
      cancel.type = 'button';
      cancel.className = 'ui-button';
      cancel.textContent = 'Отмена';
      cancel.setAttribute('data-v2-confirmation-cancel', '');
    }
    group.insertBefore(cancel, destructive);
    cancel.classList.add('v2-confirmation-safe');
    destructive.classList.add('v2-confirmation-destructive');
    cancel.setAttribute('data-modal-autofocus', '');
    node.setAttribute('data-v2-delete-confirmation', '');
    sheet.setAttribute('role', 'alertdialog');
    return created ? cancel : null;
  }
  return null;
}

export function mountV2Layer(html, { root = null } = {}) {
  const template = document.createElement('template');
  template.innerHTML = String(html || '').trim();
  const node = template.content.firstElementChild;
  if (!node?.matches('[data-v2-layer]')) return null;
  const kind = node.dataset.v2LayerKind || 'standard';
  const technical = kind === 'technical';
  const qLayer = node.dataset.v2Q === 'true';

  if (!technical && !canOpenApplicationModal(node)) return null;
  const generatedCancel = prepareV2DeletionConfirmation(node);
  const deletionConfirmation = node.hasAttribute('data-v2-delete-confirmation');

  const host = technical ? document.body : activeV2ModalSurface(root);
  if (!host) return null;
  if (!technical) applyXTransitionPolicy(node, root);
  const app = technical ? null : host.closest?.('[data-v2-app]');
  const active = document.activeElement;
  const candidate = root?.matches?.('button') ? root : (kind === 'bottom' && active?.matches?.('.v2-desktop-v') && app?.contains(active) ? active : null);
  const sheet = node.querySelector(':scope > .v2-layer');
  const mobilePopup = (candidate?.matches?.('.ui-select__control,[data-ui-toolbar-picker],.duration-picker__button,.time-picker__button') && node.dataset.v2XRole === 'picker') || sheet?.matches?.('.people-action-popup,.desktop-q-action-popup');
  const anchor = deletionConfirmation || !(isV2DesktopWorkspace(app) || (app && mobilePopup)) ? null : candidate;
  const lockedStage = technical ? null : lockV2StageInteraction(app);
  const releaseHeaderLock = technical ? () => {} : lockModalHeader(app);
  const portalOwner = technical ? null : mountV2ModalPortal(host, app, kind, anchor);
  portalOwner?.setQLayer?.(qLayer);
  const mountHost = portalOwner?.portal || host;
  node.classList.add(technical ? 'v2-layer-backdrop--technical' : 'v2-layer-backdrop--contained');
  if (!technical && host.matches?.('[data-v2-z], [data-v2-z-layer]')) lockV2ModalSurface(host);
  mountHost.appendChild(node);
  node.v2Portal = portalOwner?.portal || null;
  if (qLayer) {
    app?.classList.add('has-v2-q-modal');
    window.dispatchEvent(new CustomEvent('va-tools:v2-context-changed'));
  }

  let disposeGesture = () => {};
  let veilDismissTimer = 0;
  let veilDismissing = false;
  let veilPointerId = null;
  let veilPointerX = 0;
  let veilPointerY = 0;
  let veilPointerMoved = false;
  const stopPointerPropagation = (event) => event.stopPropagation();
  ['pointerdown', 'pointermove', 'pointerup', 'pointercancel'].forEach((type) => {
    node.addEventListener(type, stopPointerPropagation);
  });

  const nativeRemove = node.remove.bind(node);
  let closed = false;

  const isTopApplicationLayer = () => technical || applicationLayers().at(-1) === node;

  const eventIsOwnedByModal = (event) => {
    const foreignLayer = event.target.closest?.('[data-v2-layer]');
    if (foreignLayer && foreignLayer !== node) return true;
    const sheet = node.querySelector(':scope > .v2-layer');
    if (sheet?.contains(event.target)) return true;
    const vHost = event.target.closest?.('[data-v2-v-host]');
    if (vHost && app && vHost.parentElement === app) return true;
    return false;
  };

  const resetVeilPointer = () => {
    veilPointerId = null;
    veilPointerX = 0;
    veilPointerY = 0;
    veilPointerMoved = false;
  };

  const close = () => {
    if (closed) return;
    closed = true;
    if (veilDismissTimer) window.clearTimeout(veilDismissTimer);
    veilDismissTimer = 0;
    resetVeilPointer();
    document.removeEventListener('pointerdown', handleOutsidePointerDown, true);
    document.removeEventListener('pointermove', handleOutsidePointerMove, true);
    document.removeEventListener('pointerup', handleOutsidePointerUp, true);
    document.removeEventListener('pointercancel', handleOutsidePointerCancel, true);
    document.removeEventListener('click', handleOutsideClick, true);
    disposeGesture();
    if (node.isConnected) nativeRemove();
    portalOwner?.dispose();
    if (!technical && host.matches?.('[data-v2-z], [data-v2-z-layer]')) unlockV2ModalSurface(host);
    if (!technical) unlockV2StageInteraction(app, lockedStage);
    const anotherQ = qLayer && applicationLayers().some((layer) => layer.dataset.v2Q === 'true');
    releaseHeaderLock();
    if (qLayer && !anotherQ) app?.classList.remove('has-v2-q-modal');
    if (qLayer) window.dispatchEvent(new CustomEvent('va-tools:v2-context-changed'));
  };

  const isAnchoredPopup = () => Boolean(portalOwner?.portal.classList.contains('is-anchored'));
  const cancelVeilTimer = () => {
    if (veilDismissTimer) window.clearTimeout(veilDismissTimer);
    veilDismissTimer = 0;
  };
  const settleAnchoredVeil = () => {
    cancelVeilTimer();
    // Never uncover the background while an outside finger is still down.
    if (veilPointerId != null) return;
    veilDismissTimer = window.setTimeout(close, ANCHORED_VEIL_SETTLE_MS);
  };
  const dismissThroughVeil = () => {
    if (closed) return;
    const sheet = node.querySelector(':scope > .v2-layer');
    if (isAnchoredPopup()) {
      if (!veilDismissing) {
        veilDismissing = true;
        node.classList.add('is-veil-settling');
        if (sheet) sheet.inert = true;
      }
      settleAnchoredVeil();
      return;
    }
    if (veilDismissing) return;
    if (!sheet) {
      close();
      return;
    }
    veilDismissing = true;
    sheet.classList.remove('is-dragging');
    sheet.classList.add('is-dismissing');
    if (kind === 'top') sheet.style.setProperty('--v2-layer-drag-y', '-110%');
    else if (kind === 'bottom') sheet.style.setProperty('--v2-layer-drag-y', '110%');
    else sheet.style.setProperty('--v2-layer-drag-x', '110%');
    veilDismissTimer = window.setTimeout(() => {
      if (node.dataset.recordCreationX === 'true') node.v2Close?.();
      else close();
    }, 150);
  };

  const handleOutsidePointerDown = (event) => {
    if (closed || technical || !isTopApplicationLayer() || (!veilDismissing && eventIsOwnedByModal(event))) return;
    if (veilDismissing && isAnchoredPopup()) {
      cancelVeilTimer();
      event.preventDefault();
    }
    veilPointerId = event.pointerId;
    veilPointerX = event.clientX;
    veilPointerY = event.clientY;
    veilPointerMoved = false;
    event.stopImmediatePropagation();
  };

  const handleOutsidePointerMove = (event) => {
    if (closed || technical || veilPointerId == null || event.pointerId !== veilPointerId) return;
    const dx = event.clientX - veilPointerX;
    const dy = event.clientY - veilPointerY;
    if ((dx * dx) + (dy * dy) > 100) veilPointerMoved = true;
    event.stopImmediatePropagation();
  };

  const handleOutsidePointerUp = (event) => {
    if (closed || technical || veilPointerId == null || event.pointerId !== veilPointerId) return;
    const shouldDismiss = !veilPointerMoved;
    resetVeilPointer();
    event.preventDefault();
    event.stopImmediatePropagation();
    if (shouldDismiss || (veilDismissing && isAnchoredPopup())) dismissThroughVeil();
  };

  const handleOutsidePointerCancel = (event) => {
    if (closed || technical || veilPointerId == null || event.pointerId !== veilPointerId) return;
    resetVeilPointer();
    event.stopImmediatePropagation();
    if (veilDismissing && isAnchoredPopup()) settleAnchoredVeil();
  };

  const handleOutsideClick = (event) => {
    if (closed || technical || !isTopApplicationLayer() || (!veilDismissing && eventIsOwnedByModal(event))) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    dismissThroughVeil();
  };

  const requestBack = () => qLayer && typeof node.v2Back === 'function' && node.v2Back() === true;

  node.v2Close = close;
  node.remove = close;
  generatedCancel?.addEventListener('click', () => node.v2Close?.());
  document.addEventListener('pointerdown', handleOutsidePointerDown, true);
  document.addEventListener('pointermove', handleOutsidePointerMove, true);
  document.addEventListener('pointerup', handleOutsidePointerUp, true);
  document.addEventListener('pointercancel', handleOutsidePointerCancel, true);
  document.addEventListener('click', handleOutsideClick, true);
  disposeGesture = initV2LayerDismissGesture(node, {
    kind,
    onBeforeDismiss: () => !requestBack(),
    onDismiss: () => node.v2Close?.(),
  });
  node.addEventListener('click', (event) => {
    // Technical is mounted on document.body, outside the application portal.
    // Only its own veil may dismiss it; clicks in the document must stay inside.
    if (technical && event.target === node) {
      event.preventDefault();
      event.stopPropagation();
      node.v2Close?.();
      return;
    }
    if (event.target.closest('[data-v2-layer-close]')) node.v2Close?.();
    if (qLayer && event.target.closest('[data-v2-z-dismiss], [data-v2-q-close]') && !requestBack()) node.v2Close?.();
  });
  return node;
}
