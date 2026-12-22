import { apiRequest, apiResponseJson as payload } from '../auth.js';
import { setBusinessServerReady, isBusinessServerReady, getBusinessMutationRevision, awaitBusinessPersistenceIdle } from '../business-persistence.js';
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
  if(!businessStateLoad){
    const hadReady=isBusinessServerReady(),epoch=businessEpoch;
    if(!hadReady)setBusinessServerReady(false);
    businessStateLoad=(async()=>{
      for(let attempt=0;attempt<2;attempt++){
        if(hadReady)await awaitBusinessPersistenceIdle();
        if(epoch!==businessEpoch)return null;
        const revision=getBusinessMutationRevision();
        const remote=await payload(await apiRequest('/business-state/journal'),'Не удалось загрузить данные Журнала');
        if(epoch!==businessEpoch)return null;
        if(revision!==getBusinessMutationRevision())continue;
        if(!['people','records','recordEvents','events','notes'].every(key=>Array.isArray(remote?.[key]))||!remote?.uei||typeof remote.uei!=='object'||Array.isArray(remote.uei)||!remote.uei.entities||typeof remote.uei.entities!=='object'||Array.isArray(remote.uei.entities)||!remote.uei.relations||typeof remote.uei.relations!=='object'||Array.isArray(remote.uei.relations)||!Array.isArray(remote.uei.revoked))throw Error('Сервер не подтвердил данные Журнала.');
        hydrate(remote);setBusinessServerReady(true);return remote;
      }
      throw Error('Данные Журнала изменились во время загрузки. Обновите их заново.');
    })().catch(error=>{if(epoch===businessEpoch){businessStateLoad=null;if(!hadReady)setBusinessServerReady(false);}throw error;});
  }
  return businessStateLoad;
}
