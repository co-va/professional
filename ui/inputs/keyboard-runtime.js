// One shared viewport, keyboard and action-height controller for every Z, Q and X.
const EDITABLE_SELECTOR = [
  'input:not([type="hidden"]):not([type="file"]):not([type="checkbox"]):not([type="radio"]):not([type="range"]):not([disabled]):not([readonly])',
  'textarea:not([disabled]):not([readonly])',
  '[contenteditable="true"]',
].join(',');

const root = document.documentElement;
const viewport = () => window.visualViewport;
let stableHeight = 0;
let stableWidth = 0;
// Keep the outer shell's pre-keyboard dimensions through input changes and
// WebKit's staggered focus/viewport events. Only its work area may shrink.
let keyboardSession = false;
// Keep the last real keyboard inset through WebKit's intermediate focusout /
// focusin viewport rebounds. A short rebound must not move the Z/Q footer.
let keyboardInset = 0;
// WebKit sometimes briefly restores the entire viewport between two fields.
// Confirm a blur before releasing keyboard geometry, never per field.
let blurGraceUntil = 0;
let actionsFrame = 0;
let trackingFrame = 0;
let trackThrough = 0;
let focusFrame = 0;
let stableOrientation = null;
let recoverySince = null;
let recordTouch = null;
let recordFocusRoom = null;
let recordFocusTimer = 0;

function setRootPixel(name, value) {
  const next = `${Math.round(value)}px`;
  if (root.style.getPropertyValue(name) !== next) root.style.setProperty(name, next);
}

function recordExpenseField(field) {
  return field?.closest?.('.record-consumption-q') && field.matches?.(EDITABLE_SELECTOR);
}
function recordQuantityField(field) {
  return recordExpenseField(field) && field.matches('[data-record-consumption-quantity]');
}
function touchWebKit() {
  return /iPad|iPhone|iPod/.test(window.navigator?.userAgent || '')
    || (/Macintosh/.test(window.navigator?.userAgent || '') && window.navigator?.maxTouchPoints > 1);
}

// A real iPhone tap must reveal the row inside the scrollable paper before
// focus opens the native keyboard. At the end of a long recipe there may
// be no scroll room until WebKit reports the keyboard: extend ONLY that
// inner scroll body for the focus transition, not the physical sheet.
function releaseRecordFocusRoom() {
  if(recordFocusTimer)clearTimeout(recordFocusTimer);
  recordFocusTimer=0;
  if(recordFocusRoom){recordFocusRoom.style.removeProperty('--ui-record-focus-room');recordFocusRoom=null;}
}
function prepareRecordField(field) {
  if(!recordQuantityField(field))return;
  const area=field.closest('[data-v2-q-body]');
  if(!area)return; // The product search has its own viewport-anchored menu.
  const bounds=area.getBoundingClientRect();
  const rect=field.getBoundingClientRect();
  // Before the native keyboard has a measured height, place a low field
  // near the upper part of its current scroll body, leaving the header fixed.
  const band=keyboardInset>0?Math.min(bounds.bottom,stableHeight-keyboardInset)-12
    : Math.min(bounds.bottom-12,bounds.top+Math.min(bounds.height*.42,220));
  if(rect.bottom<=band+1)return;
  area.scrollBy({top:rect.bottom-band,behavior:'instant'});
  const remaining=field.getBoundingClientRect().bottom-band;
  if(remaining>1&&!keyboardInset){
    releaseRecordFocusRoom();
    area.style.setProperty('--ui-record-focus-room',Math.ceil(remaining+12)+'px');
    recordFocusRoom=area;
    area.scrollBy({top:remaining+1,behavior:'instant'});
    // Hardware keyboards and cancelled focus never leave artificial tail room.
    recordFocusTimer=setTimeout(releaseRecordFocusRoom,800);
  }
}

function activeEditable() {
  const node = document.activeElement;
  return node instanceof HTMLElement && node.matches(EDITABLE_SELECTOR) ? node : null;
}

function viewportSize() {
  const vv = viewport();
  return {
    height: Math.round(vv?.height || window.innerHeight || root.clientHeight || 0),
    // VisualViewport.width can change on iOS focus zoom/pan without rotating.
    // Rotation is a LAYOUT width change, not a keyboard-size change.
    width: Math.round(window.innerWidth || root.clientWidth || vv?.width || 0),
  };
}

function syncViewport() {
  const { height, width } = viewportSize();
  if (!height || !width) return;

  // The keyboard changes VisualViewport, not the physical bottom of H/Z/Q/X.
  // The layout viewport is an additional source of the pre-keyboard height.
  // Neither a focusout nor an iOS viewport rebound may make this shell shorter.
  const layoutHeight = Math.round(window.innerHeight || root.clientHeight || height);
  const focused = Boolean(activeEditable());
  const orientation = window.screen?.orientation?.angle ?? (typeof window.orientation === 'number' ? window.orientation : null);
  const orientationChanged = stableOrientation !== null && orientation !== null && orientation !== stableOrientation;
  const rotated = !stableHeight || !stableWidth || orientationChanged
    || (!keyboardSession && !focused && Math.abs(width - stableWidth) > 48);
  stableOrientation = orientation;
  // A non-touch Desktop browser has no native iOS keyboard to protect.
  // Its visible window may shrink without an orientation/width change.
  const desktopViewport = window.matchMedia?.('(hover: hover) and (pointer: fine)')?.matches
    && !(window.navigator?.maxTouchPoints > 0);
  if (desktopViewport) {
    stableWidth = width;
    // Desktop pinch zoom changes only the visible viewport. Keep H/Z/Q/X
    // in the browser's layout coordinate space; let Safari own zoom and pan.
    stableHeight = layoutHeight;
    keyboardSession = false;
    keyboardInset = 0;
    blurGraceUntil = 0;
    recoverySince = null;
  } else if (rotated) {
    // A real orientation change starts a new coordinate space; an ordinary
    // keyboard event never changes its layout width by this amount.
    stableWidth = width;
    stableHeight = Math.max(height, layoutHeight);
    keyboardSession = false;
    keyboardInset = 0;
    recoverySince = null;
  } else {
    // Critical invariant: the containing block for Z/Q/X NEVER shrinks while
    // the phone stays in the same orientation. In particular, do not replace
    // it with VisualViewport.height after a delayed blur or keyboard event.
    if (!keyboardSession && !focused) stableHeight = Math.max(stableHeight, height, layoutHeight);
  }

  if (focused && !desktopViewport) {
    keyboardSession = true;
    blurGraceUntil = 0;
  }
  const awaitingNextField = !focused && performance.now() < blurGraceUntil;
  if (keyboardSession && !focused && !awaitingNextField
      && height >= stableHeight - 10) {
    keyboardSession = false;
  }

  const visibleInset = Math.max(0, stableHeight - height);
  if (!keyboardSession) { keyboardInset = 0; recoverySince = null; }
  else if (visibleInset >= 60) { keyboardInset = visibleInset; recoverySince = null; }
  else if (height >= stableHeight - 10) {
    // The Done key may hide the keyboard without blurring the native input.
    // Wait out brief WebKit focus rebounds, then release only the inset.
    recoverySince ??= performance.now();
    if (performance.now() - recoverySince >= 220 && !awaitingNextField) {
      keyboardInset = 0; keyboardSession = false; recoverySince = null;
    }
  } else recoverySince = null;
  // When WebKit briefly expands the viewport during a focus transition,
  // keep the last real inset; do not expose the underlying H background.
  const keyboardOpen = keyboardSession && keyboardInset > 0;

  setRootPixel('--app-stable-vh', stableHeight);
  setRootPixel('--app-stable-vw', stableWidth);
  // Never apply VisualViewport pan offsets to the shell. WebKit can
  // report stale offsets during the native keyboard animation.
  const nextInset = keyboardOpen ? keyboardInset : 0;
  const priorInset = Number.parseFloat(root.style.getPropertyValue('--ui-keyboard-inset')) || 0;
  setRootPixel('--ui-keyboard-inset', nextInset);
  root.classList.toggle('keyboard-open', keyboardOpen);
  if(keyboardOpen && recordFocusRoom)releaseRecordFocusRoom();
  if (keyboardOpen && Math.abs(nextInset - priorInset) > 1) {
    scheduleActionSync();
    scheduleFocusedFieldVisibility();
  }
}

const observedActions = new Set();
const actionObserver = typeof ResizeObserver === 'function'
  ? new ResizeObserver(() => scheduleActionSync())
  : null;

function measurableAction(surface) {
  if (!surface) return null;
  // A hidden Q/Z footer remains measurable so editing does not suddenly
  // increase the inner scroll surface's height when Save first appears.
  return [...surface.querySelectorAll('.modal-actions')]
    .reverse()
    .find((node) => node.getBoundingClientRect().height > 0 && getComputedStyle(node).display !== 'none') || null;
}

// Keyboard footer actions have two semantic roles. Commit actions can finish
// the current input; contextual/destructive/navigation actions must not float
// over the keyboard. Shared classification also handles a button whose caption
// switches dynamically (e.g. "Редактировать" -> "Применить").
// Explicit data-ui-keyboard-action="commit|auxiliary" on a button is authoritative.
const COMMIT_CAPTION = /^(?:сохранить|применить|подтвердить|оплатить|отправить)(?:\s|$|[.!,:])/iu;
function syncKeyboardFooterActions() {
  document.querySelectorAll('.modal-actions button').forEach((button) => {
    if (!button.hasAttribute('data-ui-keyboard-auto')
        && /^(?:commit|auxiliary)$/.test(button.getAttribute('data-ui-keyboard-action') || '')) return;
    const dangerous = button.classList.contains('ui-button--critical')
      || button.classList.contains('ui-button--danger')
      || button.classList.contains('ui-button--delete-outline');
    const label = (button.textContent || '').trim().replace(/\s+/g, ' ');
    const isCommit = !dangerous && (
      COMMIT_CAPTION.test(label) || button.type === 'submit'
    );
    const role = isCommit ? 'commit' : 'auxiliary';
    if (button.getAttribute('data-ui-keyboard-action') !== role) {
      button.setAttribute('data-ui-keyboard-action', role);
    }
    if (!button.hasAttribute('data-ui-keyboard-auto')) {
      button.setAttribute('data-ui-keyboard-auto', '');
    }
  });
}

function syncActionHeights() {
  actionsFrame = 0;
  syncKeyboardFooterActions();
  const areas = document.querySelectorAll('[data-v2-z-body], [data-v2-q-body]');
  const nextActions = new Set();
  areas.forEach((area) => {
    const action = measurableAction(area);
    if (action) nextActions.add(action);
    const height = action ? Math.ceil(action.getBoundingClientRect().height) : 0;
    const value = `${height}px`;
    if (area.style.getPropertyValue('--ui-action-height') !== value) area.style.setProperty('--ui-action-height', value);
  });
  for (const node of observedActions) {
    if (!nextActions.has(node)) actionObserver?.unobserve(node);
  }
  for (const node of nextActions) {
    if (!observedActions.has(node)) actionObserver?.observe(node);
  }
  observedActions.clear();
  nextActions.forEach((node) => observedActions.add(node));

  const app = document.querySelector('[data-v2-app]');
  if (!app) return;
  const q = [...document.querySelectorAll('[data-v2-layer][data-v2-q="true"]')].at(-1);
  const z = [...app.querySelectorAll('[data-v2-z-layer]')].at(-1)
    || app.querySelector('[data-v2-front] > [data-v2-z]');
  const active = q || z;
  const action = measurableAction(active);
  const value = `${action && !action.hidden && !action.hasAttribute('data-ui-action-hidden') ? Math.ceil(action.getBoundingClientRect().height) : 0}px`;
  if (app.style.getPropertyValue('--ui-active-action-height') !== value) {
    app.style.setProperty('--ui-active-action-height', value);
  }
}

function scheduleActionSync() {
  if (actionsFrame) return;
  actionsFrame = requestAnimationFrame(syncActionHeights);
}

/* Shared keyboard focus contract:
 * H, Z and Q headers are fixed. Only the existing Z/Q scroll body (or X
 * content) may move to reveal the focused input. Never scroll window,
 * document, app shell or the fixed modal surface itself.
 */
function keepFocusedFieldVisible() {
  focusFrame = 0;
  if (!root.classList.contains('keyboard-open')) return;
  const field = activeEditable();
  if (!field?.isConnected) return;
  const surfaceBody = field.closest('[data-v2-z-body], [data-v2-q-body], .v2-layer--bottom');
  const tableRail = field.closest('[data-stock-mobile-table-scroll]');
  // Some table rails scroll horizontally only. Reveal their fields using
  // the containing document vertically, without shifting the app or keyboard.
  const area = surfaceBody?.matches('[data-table-document-scroll]') ? surfaceBody : tableRail || surfaceBody;
  if (!area) return;
  const bounds = area.getBoundingClientRect();
  const fieldBounds = field.getBoundingClientRect();
  const vv = viewport();
  const visibleBottom = recordExpenseField(field)&&touchWebKit()&&Math.abs(Number(vv?.scale||1)-1)<.02
    ? Number(vv?.height || window.innerHeight || 0)
    : Number(vv?.offsetTop || 0) + Number(vv?.height || window.innerHeight || 0);
  const tableHeader = area === tableRail ? tableRail.querySelector('thead')
    : area.matches('[data-table-document-scroll]') ? area.querySelector('[data-table-scroll-totals]') : null;
  const gap = tableRail ? 2 : 12;
  const upper = bounds.top + (tableHeader?.getBoundingClientRect().height || 0) + gap;
  let lower = Math.min(bounds.bottom, visibleBottom) - gap;
  // Z/Q actions float over the form; a field must never be covered by them.
  if (!area.matches('.v2-layer--bottom')) {
    const surface = area.closest('[data-v2-z], [data-v2-z-layer], .v2-layer--standard');
    const actions = tableRail ? surfaceBody?.querySelector('[data-inline-editor-actions]:has(>button:not([hidden]))') : measurableAction(surface);
    if (actions && !actions.hidden && !actions.hasAttribute('data-ui-action-hidden')) {
      // Overlay actions reserve no layout height. Scroll only if a visible
      // button intersects the field's horizontal band.
      const buttons = tableRail ? [...actions.querySelectorAll('button:not([hidden])')] : [actions];
      for (const button of buttons) {
        const rect = button.getBoundingClientRect();
        if (rect.height > 0 && rect.top > upper && (!tableRail || (rect.left < fieldBounds.right && rect.right > fieldBounds.left)))
          lower = Math.min(lower, rect.top - gap);
      }
    }
  }
  if (lower <= upper) return;
  // A tall textarea keeps its top visible; ordinary fields fit completely.
  const tooTall = fieldBounds.height > lower - upper;
  const delta = fieldBounds.top < upper - 1
    ? fieldBounds.top - upper
    : !tooTall && fieldBounds.bottom > lower + 1
      ? fieldBounds.bottom - lower
      : 0;
  let horizontal = 0;
  if (tableRail && tableRail.scrollWidth > tableRail.clientWidth) {
    const railBounds = tableRail.getBoundingClientRect();
    const identity = tableRail.querySelector('thead [data-table-column="identity"], tbody [data-table-column="identity"]');
    const left = Math.max(railBounds.left, identity?.getBoundingClientRect().right || railBounds.left) + 2;
    const right = railBounds.right - 2;
    if (fieldBounds.left < left - 1) horizontal = fieldBounds.left - left;
    else if (fieldBounds.right > right + 1) horizontal = fieldBounds.right - right;
  }
  const vertical = area.scrollHeight > area.clientHeight ? delta : 0;
  if (tableRail && tableRail !== area) {
    if (horizontal) tableRail.scrollBy({ left: horizontal, behavior: 'instant' });
    if (vertical) area.scrollBy({ top: vertical, behavior: 'instant' });
  } else if (horizontal || vertical) {
    area.scrollBy({ top: vertical, left: horizontal, behavior: 'instant' });
  }
}

function scheduleFocusedFieldVisibility() {
  if (focusFrame) return;
  focusFrame = requestAnimationFrame(keepFocusedFieldVisible);
}

// Track only the keyboard inset and recovery, never root translation.
function followVisualViewport() {
  trackingFrame = 0;
  if (document.visibilityState === 'hidden') return;
  syncViewport();
  if ((activeEditable() && root.classList.contains('keyboard-open'))
    || performance.now() < trackThrough) {
    trackingFrame = requestAnimationFrame(followVisualViewport);
  }
}

function ensureViewportTracking(milliseconds = 0) {
  trackThrough = Math.max(trackThrough, performance.now() + milliseconds);
  if (!trackingFrame && document.visibilityState !== 'hidden') {
    trackingFrame = requestAnimationFrame(followVisualViewport);
  }
}

function onViewportChange() {
  syncViewport();
  if (root.classList.contains('keyboard-open')) {
    // Resolve the real WebKit resize in its event, before a stale viewport
    // pan can hide the stationary Record header for an extra frame.
    if(recordExpenseField(activeEditable()))keepFocusedFieldVisible();
    ensureViewportTracking();
  }
}

// A touchend is the actual user gesture on iOS; synthesized mousedown can
// arrive after WebKit's default focus scroll. Do not steal a finger swipe or
// a long press, and do not replace the input with a proxy.
document.addEventListener('touchstart',event=>{
  const field=event.target,touch=event.changedTouches?.[0];
  recordTouch=touchWebKit()&&event.touches?.length===1&&touch&&recordQuantityField(field)&&field!==document.activeElement
    ? {field,id:touch.identifier,x:touch.clientX,y:touch.clientY,at:performance.now()} : null;
},{capture:true,passive:true});
document.addEventListener('touchmove',event=>{
  if(!recordTouch)return;
  const touch=Array.from(event.changedTouches||[]).find(t=>t.identifier===recordTouch.id);
  if(!touch||Math.hypot(touch.clientX-recordTouch.x,touch.clientY-recordTouch.y)>8)recordTouch=null;
},{capture:true,passive:true});
document.addEventListener('touchcancel',()=>{recordTouch=null;},{capture:true,passive:true});
document.addEventListener('touchend',event=>{
  const tap=recordTouch;recordTouch=null;
  if(!tap||!event.cancelable||event.defaultPrevented||!tap.field.isConnected||!recordQuantityField(tap.field)||performance.now()-tap.at>450)return;
  const touch=[...event.changedTouches].find(t=>t.identifier===tap.id);
  if(!touch||Math.hypot(touch.clientX-tap.x,touch.clientY-tap.y)>8)return;
  event.preventDefault();
  prepareRecordField(tap.field);
  tap.field.focus({preventScroll:true});
},{capture:true,passive:false});

// Intercept initial iOS tap focus before Safari's default focus scroll.
// Native picker controls and an already focused field retain their normal
// interactions. The real input stays in place and owns its keyboard.
document.addEventListener('mousedown', (event) => {
  const field = event.target;
  if (!touchWebKit() || event.button !== 0 || !event.cancelable || event.defaultPrevented
      || !field?.matches?.(EDITABLE_SELECTOR) || field === document.activeElement
      || field.matches('input[type="date"],input[type="time"],input[type="datetime-local"],input[type="month"],input[type="week"],input[type="color"]')
      || !field.closest('[data-v2-app]') || typeof field.focus !== 'function') return;
  event.preventDefault();
  prepareRecordField(field);
  field.focus({ preventScroll: true });
}, { capture: true, passive: false });

document.addEventListener('focusin', (event) => {
  if (!event.target?.matches?.(EDITABLE_SELECTOR)) return;
  onViewportChange();
  scheduleFocusedFieldVisibility();
  ensureViewportTracking(800);
});
document.addEventListener('focusout', (event) => {
  if(recordFocusRoom&&event?.relatedTarget&&!recordExpenseField(event.relatedTarget)) releaseRecordFocusRoom();
  blurGraceUntil = performance.now() + 180;
  onViewportChange();
  ensureViewportTracking(500);
});
window.addEventListener('resize', onViewportChange, { passive: true });
viewport()?.addEventListener('resize', onViewportChange, { passive: true });
viewport()?.addEventListener('scroll', onViewportChange, { passive: true });
document.addEventListener('visibilitychange', onViewportChange);

new MutationObserver(records => {
  scheduleActionSync();
  if (activeEditable()?.closest('[data-stock-mobile-table-scroll]') && records.some(record =>
    record.attributeName === 'hidden' && !record.target.hidden && record.target.closest?.('[data-inline-editor-actions]'))) scheduleFocusedFieldVisibility();
}).observe(document.body, {
  childList: true,
  subtree: true,
  attributes: true,
  attributeFilter: ['hidden', 'class', 'data-ui-action-hidden'],
});
window.addEventListener('va-tools:v2-context-changed', scheduleActionSync);

syncViewport();
scheduleActionSync();
