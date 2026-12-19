import { hasConfiguredEntityCardAppearance } from '../../ui/ui.js';
import { apiRequest, apiResponseJson, getAuthToken } from '../auth.js';
import { hasPublishedCardLayout } from '../card-appearance-templates.js';
import { depositCardAppearance, depositCardScope } from '../loyalty/deposit/card-presentation.js';
import { loyaltyCardAppearance, loyaltyCardScope } from '../loyalty/card-presentation.js';
import { profileCardAppearance, workplaceCardAppearance } from '../profile/card-presentation.js';

const list = (value) => Array.isArray(value) ? value : [];

// Existing records may predate storage of a concrete view. The Professional
// that presents the card sends that exact view once, not a new server layout.
export function createdCardViews(profileState, loyalty) {
  const profile = profileState?.profile;
  const storedViews = list(loyalty?.cardAppearanceTemplates);
  const hasCommon = (scope) => storedViews.some((view) => view?.scope === scope && hasPublishedCardLayout(view.appearance));
  const personalAccountScope = loyaltyCardScope('personal-account');
  const personalView = storedViews.find((view) => view?.scope === personalAccountScope);
  return {
    ...(hasConfiguredEntityCardAppearance(personalView?.appearance) ? {} : { personalAccount: loyaltyCardAppearance('personal-account') }),
    ...(profile && !hasPublishedCardLayout(profile.cardAppearance)
      ? { profile: profileCardAppearance(profile) } : {}),
    workplaces: hasCommon('workplace') ? [] : list(profileState?.workplaces)
      .filter((space) => space?.key && !hasPublishedCardLayout(space.cardAppearance))
      .map((space) => ({ key: space.key, appearance: workplaceCardAppearance(space) })),
    depositPrograms: hasCommon(depositCardScope()) ? [] : list(loyalty?.depositPrograms)
      .filter((program) => program?.id && !program.archivedAt && !hasPublishedCardLayout(program.cardAppearance))
      .map((program) => ({ key: program.id, appearance: depositCardAppearance(program) })),
  };
}

let run = null;
export function publishCreatedCardViews() {
  const token = getAuthToken();
  if (!token) return Promise.resolve(null);
  if (run?.token === token) return run.promise;
  const promise = (async () => {
    const read = async (path) => {
      const response = await apiRequest(path);
      if (response.status === 404) return null;
      return apiResponseJson(response, 'Не удалось прочитать виды карт');
    };
    // These are read-only snapshots, intentionally not hydration of Wallet,
    // Journal or Contacts state. Opening Professional keeps its normal data flow.
    const [profile, loyalty] = await Promise.all([read('/profile'), read('/auxiliary-state/card-views')]);
    if (getAuthToken() !== token || !profile || !loyalty) return null;
    const views = createdCardViews(profile, loyalty);
    if (!views.personalAccount && !views.profile && !views.workplaces.length && !views.depositPrograms.length) return null;
    const step = 100;
    const batches = Math.max(1, Math.ceil(Math.max(views.workplaces.length, views.depositPrograms.length) / step));
    let last = null;
    for (let i = 0; i < batches; i++) {
      if (getAuthToken() !== token) return null;
      const response = await apiRequest('/auxiliary-state/card-views/initialize', {
        method: 'POST', body: JSON.stringify({
          ...(i === 0 && views.personalAccount ? { personalAccount: views.personalAccount } : {}),
          ...(i === 0 && views.profile ? { profile: views.profile } : {}),
          workplaces: views.workplaces.slice(i * step, (i + 1) * step),
          depositPrograms: views.depositPrograms.slice(i * step, (i + 1) * step),
        }),
      });
      // The rollout of the storage endpoint must not block logging in.
      if (response.status === 404) return null;
      last = await apiResponseJson(response, 'Не удалось передать созданные карты');
    }
    return last;
  })().catch((error) => {
    if (run?.promise === promise) run = null;
    throw error;
  });
  run = { token, promise };
  return promise;
}
