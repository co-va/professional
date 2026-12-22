import { apiRequest, apiResponseJson as payload } from '../auth.js';
import { setBusinessServerReady } from '../business-persistence.js';
import { hydrateUEIFromServer } from '../uei.js';
import { hydrateRecordStateFromServer } from '../record/index.js';
import { hydrateEventsFromServer } from '../event/index.js';
import { hydrateNotesFromServer } from '../note/index.js';
import { hydratePeopleFromServer } from '../people/data.js';

function clone(value) {
  return value == null ? value : JSON.parse(JSON.stringify(value));
}

function normalizeUEI(value = {}) {
  return {
    entities: value?.entities && typeof value.entities === 'object' && !Array.isArray(value.entities) ? clone(value.entities) : {},
    relations: value?.relations && typeof value.relations === 'object' && !Array.isArray(value.relations) ? clone(value.relations) : {},
    revoked: Array.isArray(value?.revoked) ? clone(value.revoked) : [],
  };
}


function hydrate(remote = {}) {
  hydratePeopleFromServer(Array.isArray(remote.people) ? clone(remote.people) : []);
  hydrateUEIFromServer(normalizeUEI(remote.uei));
  hydrateRecordStateFromServer({
    records: Array.isArray(remote.records) ? clone(remote.records) : [],
    recordEvents: Array.isArray(remote.recordEvents) ? clone(remote.recordEvents) : [],
  });
  hydrateEventsFromServer(Array.isArray(remote.events) ? clone(remote.events) : []);
  hydrateNotesFromServer(Array.isArray(remote.notes) ? clone(remote.notes) : []);
}

let businessStateLoad = null;
let businessEpoch = 0;
if (typeof window !== 'undefined') {
  window.addEventListener('professional:auth-logout', () => {
    businessEpoch += 1;
    businessStateLoad = null;
    setBusinessServerReady(false);
  });
}
export function loadBusinessState({ refresh = false } = {}) {
  if (refresh) {
    businessEpoch += 1;
    businessStateLoad = null;
  }
  if (!businessStateLoad) {
    setBusinessServerReady(false);
    const epoch = businessEpoch;
    businessStateLoad = apiRequest('/business-state/journal')
      .then((response) => payload(response, 'Не удалось загрузить данные Журнала'))
      .then((remote) => {
        if (epoch !== businessEpoch) return null;
        if(!['people','records','recordEvents','events','notes'].every(key=>Array.isArray(remote?.[key]))||!remote?.uei||typeof remote.uei!=='object'||Array.isArray(remote.uei))
          throw new Error('Сервер не подтвердил данные Журнала.');
        hydrate(remote);
        setBusinessServerReady(true);
        return remote;
      })
      .catch((error) => {
        if (epoch === businessEpoch) {
          businessStateLoad = null;
          setBusinessServerReady(false);
        }
        throw error;
      });
  }
  return businessStateLoad;
}
