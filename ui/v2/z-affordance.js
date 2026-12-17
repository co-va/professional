const Z_DISMISS_STYLE = [
  'box-sizing:border-box',
  'display:grid',
  'place-items:center',
  'width:24px',
  'min-width:24px',
  'max-width:24px',
  'height:24px',
  'min-height:24px',
  'max-height:24px',
  'margin:0',
  'padding:0',
  'border:0',
  'border-radius:0',
  'background:transparent',
  'box-shadow:none',
  'color:#111',
  'font:inherit',
  'line-height:1',
  'cursor:pointer',
  'touch-action:manipulation',
  'position:absolute',
  'top:50%',
  'left:18px',
  'transform:translateY(-50%)',
  'z-index:3',
].join(';');

export function v2BackIcon() {
  return '<svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="m9 10-5 5 5 5M20 4v7a4 4 0 0 1-4 4H4"/></svg>';
}

export function v2ZDismissAffordance() {
  return `<button type="button" data-v2-z-dismiss aria-label="Назад" style="${Z_DISMISS_STYLE}">${v2BackIcon()}</button>`;
}

export function bindV2ZDismissAffordance(surface, { onDismiss = null, isEnabled = null } = {}) {
  const control = surface?.querySelector?.(':scope > [data-v2-z-header] > [data-v2-z-dismiss], :scope > [data-v2-q-header] > [data-v2-z-dismiss]');
  if (!control || typeof onDismiss !== 'function') return () => {};
  const click = (event) => {
    if (typeof isEnabled === 'function' && !isEnabled()) return;
    event.preventDefault();
    event.stopPropagation();
    onDismiss();
  };
  control.addEventListener('click', click);
  return () => control.removeEventListener('click', click);
}
