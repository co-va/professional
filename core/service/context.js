import { workspaceHeaderContext } from '../../ui/header/index.js';
import { page } from '../../ui/page/page.js';
import { miniCardRail } from '../../ui/cards/mini-card.js';
import { setV2ZHeaderRows } from '../../ui/v2/z-layout.js';
import { isV2DesktopWorkspace } from '../../ui/v2/geometry.js';

export function serviceHeaderContext({
  title = '',
  settingsData = '',
  settingsAria = 'Настройки',
  c = null,
  d = null,
} = {}) {
  // The shared Professional workspace owns Header A, including the live
  // profile photo. Service must not construct a second/stale avatar source.
  return workspaceHeaderContext({
    title,
    v: settingsData ? { data: settingsData, aria: settingsAria } : null,
    c,
    d,
  });
}

export function notifyServiceContext() {
  window.dispatchEvent(new CustomEvent('va-tools:v2-context-changed'));
}

// Both Service Z2 overviews share actions; only the card arrangement adapts.
export function renderServiceOverviewLayout(layer, {
  title, card, workplaceCards = [], actions = '',
} = {}) {
  const desktop = isV2DesktopWorkspace(layer.closest('[data-v2-app]'));
  layer.innerHTML = page([
    serviceHeaderContext({ title }),
    ...(desktop
      ? ['<div class="service-desktop-overview-cards">' + card +
        (workplaceCards.length ? miniCardRail(workplaceCards, { className: 'service-desktop-workplace-cards' }) : '') +
        '</div>']
      : [card, workplaceCards.length ? miniCardRail(workplaceCards) : '']),
  ]);
  setV2ZHeaderRows(layer, actions
    ? [desktop
      ? '<div class="v2-desktop-tool-row" data-service-overview-toolbar><div class="v2-desktop-tool-actions">' + actions + '</div></div>'
      : '<div class="ui-header-actions" data-service-overview-toolbar>' + actions + '</div>']
    : [], { desktopTitle: desktop ? title : null });
}
