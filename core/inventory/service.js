import {orderListDocument,orderListState} from './order-list-formation.js';
import { apiRequest, getAuthToken } from '../auth.js';
import { applyInventoryClassificationGroups, applyInventorySnapshot, applyInventoryPositionChanges, projectStockItem, getInventoryItem, getInventoryItems, getInventoryCriteria, getInventorySnapshot, removeArchivedInventoryItems, setInventoryCriteriaCatalog } from './data.js';
import { canonicalInventoryUnit, stockQuantityForUnit, planStockTargets } from './stock-movement-quantity.js';
import { inventoryEndPosition } from './position-reorder-plan.js';
import { catalogPurchaseFact, currentWarehousePurchase, primaryPurchaseOffer, purchasePeriods, warehouseExpensePurchase, quoteWarehousePurchase, warehouseToday } from './warehouse-pricing.js';

const SERVER_ORDER_UNAVAILABLE = 'Сервер склада ещё не обновлён. Порядок не сохранён.';
// Navigation can reuse an already confirmed stock read briefly. Mutation
// verification and stocktake always request the server explicitly.
const INVENTORY_NAVIGATION_FRESH_MS = 12000;
let lastStockToken = '';
let lastStockReadAt = 0;
let stockRead = null;
let stockRevision = 0;
let inventorySubmissionEpoch=0;
let stocktakeReconciliation=null;
export const getInventorySessionEpoch=()=>inventorySubmissionEpoch;
const pendingInventorySubmissions=new Map();
if (typeof window !== 'undefined') window.addEventListener('professional:auth-logout', () => {
  lastStockToken = '';
  lastStockReadAt = 0;
  stockRead = null;
  stockRevision++;
  inventorySubmissionEpoch++;
  stocktakeReconciliation=null;
  pendingInventorySubmissions.clear();
});
export function inventorySubmission(scope){
  const token=getAuthToken(),epoch=inventorySubmissionEpoch,key=String(scope||'');
  let captured=null;
  const assertSession=()=>{if(token!==getAuthToken()||epoch!==inventorySubmissionEpoch)throw Error('Сеанс изменился. Откройте заказ заново.');};
  const copy=v=>JSON.parse(JSON.stringify(v));
  const read=()=>{assertSession();const existing=pendingInventorySubmissions.get(key);if(!existing)return null;if(existing.token!==token||existing.epoch!==epoch){pendingInventorySubmissions.delete(key);return null;}return existing;};
  return {
    pending(){const e=read();return e?copy(e.body):null;},
    capture(body,signature=body){
      const comparable=JSON.stringify(signature);let entry=read();
      if(entry&&entry.signature!==comparable)throw Error('Предыдущая операция не подтверждена. Проверьте заказ и повторите исходное действие.');
      if(!entry){entry={token,epoch,signature:comparable,body:copy(body),uncertain:false};pendingInventorySubmissions.set(key,entry);}
      captured=entry;return copy(entry.body);
    },
    confirm(){assertSession();if(captured&&read()===captured)pendingInventorySubmissions.delete(key);},
    reject(error){if(!captured||read()!==captured)return;if(!captured.uncertain&&[400,422].includes(Number(error?.httpStatus)))pendingInventorySubmissions.delete(key);else captured.uncertain=true;},
    reconcile(snapshot,verify){const entry=read();if(entry&&verify(snapshot,copy(entry.body))===true){pendingInventorySubmissions.delete(key);return true;}return false;}
  };
}

const rememberSnapshot = token => {
  lastStockToken = token;
  lastStockReadAt = Date.now();
};
// Supplier catalog and pricing updates use their own Core owner, but must
// invalidate cached stock totals/prices without forcing an immediate reload.
export function invalidateInventoryNavigationCache() {
  stockRevision++;
  lastStockReadAt = 0;
  stockRead = null;
}

function snapshotItem(payload, itemId) {
  return Array.isArray(payload?.items)
    ? payload.items.find(item => String(item?.itemId || '') === String(itemId || ''))
    : null;
}

async function inventoryRequest(path = '', options = {}) {
  const { verifySnapshot, ...requestOptions } = options;
  const token = getAuthToken(),epoch=inventorySubmissionEpoch;
  const requestRevision = stockRevision;
  const changing = !['GET','HEAD'].includes(String(requestOptions.method || 'GET').toUpperCase());
  const response = await apiRequest(`/inventory${path}`, requestOptions);
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (path === '/items/reorder' && response.status === 404) {
      throw new Error(SERVER_ORDER_UNAVAILABLE);
    }
    const message = Array.isArray(payload?.message)
      ? payload.message.join('; ')
      : typeof payload?.message === 'string' ? payload.message.trim() : '';
    const error=new Error(message || `Не удалось сохранить склад (HTTP ${response.status})`);error.httpStatus=response.status;throw error;
  }
  // Never apply a read that started before a successful warehouse mutation,
  // or a response belonging to another login.
  if (getAuthToken() !== token || epoch!==inventorySubmissionEpoch) {
    if (changing) {
      const error = new Error('Сеанс изменился. Проверьте результат операции после повторного входа.');
      error.name = 'InventoryAcknowledgementError';
      throw error;
    }
    return getInventorySnapshot();
  }
  if (!changing && requestRevision !== stockRevision) return getInventorySnapshot();
  // The older server accepts arbitrary item fields but silently ignores position.
  verifySnapshot?.(payload);
  if (!Array.isArray(payload?.items)) throw new Error('Сервер не вернул данные склада. Обновите склад и проверьте результат перед повторением.');
  if (changing) stockRevision++;
  const next = applyInventorySnapshot(payload);
  rememberSnapshot(token);
  return next;
}

// Repair historical projections once per authenticated session on opening the
// existing Inventory screen, not during recipe or unrelated catalog loads.
export async function reconcileInventoryStocktakeHistory(){
  const token=getAuthToken(),epoch=inventorySubmissionEpoch;
  if(stocktakeReconciliation?.token===token&&stocktakeReconciliation?.epoch===epoch)return stocktakeReconciliation.promise;
  const entry={token,epoch,promise:null};
  entry.promise=inventoryRequest('/stocktake/reconcile',{method:'POST',body:'{}',timeoutMs:130000}).catch(error=>{
    if(stocktakeReconciliation===entry)stocktakeReconciliation=null;
    throw error;
  });
  stocktakeReconciliation=entry;
  return entry.promise;
}

export async function loadInventory({ preferRecent = false, force=false } = {}) {
  const token = getAuthToken(),epoch=inventorySubmissionEpoch;
  if(force){
    for(let attempt=0;attempt<2;attempt++){
      const revision=stockRevision;
      const result=await inventoryRequest();
      if(token!==getAuthToken()||epoch!==inventorySubmissionEpoch)throw Error('Сеанс изменился. Откройте заказ заново.');
      if(revision===stockRevision)return result;
    }
    throw Error('Данные склада изменились. Обновите заказ заново.');
  }
  if (preferRecent && token === lastStockToken && lastStockReadAt
      && Date.now() - lastStockReadAt < INVENTORY_NAVIGATION_FRESH_MS)
    return getInventorySnapshot();
  if (stockRead?.token === token) return stockRead.promise;
  const promise = inventoryRequest();
  const inFlight = { token, promise };
  stockRead = inFlight;
  try { return await promise; }
  finally { if (stockRead === inFlight) stockRead = null; }
}

// Read-only preview and explicit owner-confirmed cost recovery use the
// existing authenticated inventory API. They never calculate money here.
async function historicalInventoryCostRequest(action, body) {
  const token=getAuthToken();
  const response=await apiRequest('/inventory/cost-repair/'+action,{
    method:'POST',body:JSON.stringify(body),timeoutMs:130000,
  });
  const result=await response.json().catch(()=>({}));
  if(getAuthToken()!==token)throw new Error('Сеанс изменился. Откройте запись заново.');
  if(action==='preview'&&(response.status===404||response.status===403))return null;
  if(!response.ok)throw new Error(Array.isArray(result.message)?result.message.join('; '):
    result.message||'Не удалось проверить себестоимость (HTTP '+response.status+').');
  return result;
}
export async function previewInventoryHistoricalCosts(recordId='',{explicit=false}={}){
  const plan=await historicalInventoryCostRequest('preview',{recordId,...(explicit?{explicit:true}:{})});
  if(!plan)return null;
  if(!/^[a-f0-9]{64}$/.test(String(plan.token||''))||String(plan.recordId??'')!==String(recordId)
    ||!Array.isArray(plan.changes)||!Array.isArray(plan.unresolved)
    ||!Number.isFinite(plan.beforeAmount)||!Number.isFinite(plan.afterAmount))return null;
  return plan;
}
export async function applyInventoryHistoricalCosts(plan){
  if(!plan?.changes?.length||!/^[a-f0-9]{64}$/.test(String(plan.token||'')))
    throw new Error('Сначала проверьте предложенный пересчёт.');
  const result=await historicalInventoryCostRequest('apply',{recordId:plan.recordId,token:plan.token});
  if(result.token!==plan.token||result.updatedCount!==plan.changes.length)
    throw new Error('Сервер не подтвердил восстановление. Обновите проверку.');
  invalidateInventoryNavigationCache();
  return result;
}

// A dedicated staging Core operation repairs historical gaps/blank ranks.
// Do not call the old "clear" endpoint for this: older deployed servers
// deliberately persisted 0 and would damage the order again.
export async function repairInventoryPositions() {
  const token = getAuthToken();
  const response = await apiRequest('/inventory/items/positions/repair', {
    method: 'POST', body: JSON.stringify({}), timeoutMs: 130000,
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(response.status === 404
    ? 'Сервер склада пока не поддерживает восстановление порядковых номеров.'
    : typeof payload.message === 'string' ? payload.message
      : 'Не удалось восстановить номера (HTTP ' + response.status + ').');
  if (!Array.isArray(payload.repairedManufacturers) || !Array.isArray(payload.positions)
    || payload.positions.some(row => !row?.itemId ||
      !Number.isSafeInteger(row.position) || row.position < 1))
    throw new Error('Сервер не подтвердил исправление порядка.');
  if (getAuthToken() !== token) return getInventorySnapshot();
  invalidateInventoryNavigationCache();
  return loadInventory();
}

export async function createInventoryItem(value = {}) {
  // Core assigns the next position atomically. A user-entered insertion rank
  // is still passed through; do not fetch the whole stock just to create a card.
  const hasPosition = value.position != null && value.position !== ''
    && Number(value.position) !== 0;
  const position = hasPosition ? Number(value.position) : null;
  if (hasPosition && (!Number.isSafeInteger(position) || position < 1
    || position > 2147483647))
    throw new Error('Невозможно назначить положительный порядковый номер.');
  const previousIds = new Set(getInventoryItems().map(item => String(item.itemId)));
  return inventoryRequest('/items', {
    method: 'POST',
    body: JSON.stringify({...value, position:hasPosition ? position : undefined}),
    verifySnapshot:payload=>{
      if (!Array.isArray(payload?.items))
        throw new Error('Сервер не подтвердил создание товара.');
      // A normal create may receive its itemId from Core. Verify the actual
      // new row instead of treating an unknown ID as successful confirmation.
      const created = value.itemId
        ? snapshotItem(payload,value.itemId)
        : payload.items.find(item => !previousIds.has(String(item.itemId))
            && String(item.name || '') === String(value.name || '')
            && String(item.manufacturer || '') === String(value.manufacturer || ''));
      if (!created || !Number.isSafeInteger(Number(created.position))
        || Number(created.position) < 1)
        throw new Error('Сервер не подтвердил новый товар с порядковым номером.');
      if(String(created.code??'')!==String(value.code??'').trim())
        throw new Error('Сервер не подтвердил личный код товара.');
    },
  });
}

export async function updateInventoryItem(itemId, value = {}) {
  // A deletion is an ID operation, never a generic item update that returns
  // and reparses the entire warehouse.
  if (value?.archived === true) return archiveSelectedInventoryItems([itemId]);
  const previous = getInventoryItem(itemId);
  // Never forward a historical clear-to-zero from any caller. Empty means
  // move to the last positive rank, including legacy unnumbered records.
  if (Object.prototype.hasOwnProperty.call(value,'position') &&
    (value.position == null || value.position === '' || Number(value.position) === 0)) {
    value = { ...value, position:inventoryEndPosition(getInventoryItems(),
      String(value.manufacturer ?? previous?.manufacturer ?? ''),itemId) };
  }
  const expected = Number(value?.position);
  const positionChanged = Object.prototype.hasOwnProperty.call(value, 'position')
    && Number.isSafeInteger(expected)
    && expected !== (Number(previous?.position) || 0);
  return inventoryRequest(`/items/${encodeURIComponent(String(itemId || ''))}`, {
    method: 'PUT',
    // A bounded wait prevents a stalled Core position write from freezing Q.
    // Core's position transaction has a 60s timeout plus up to 10s lock wait.
    ...(Object.prototype.hasOwnProperty.call(value, 'position') ? { timeoutMs: 75000 } : {}),
    // A stale phone or browser tab cannot overwrite a more recent slot number.
    body: JSON.stringify(Object.prototype.hasOwnProperty.call(value, 'position')
      ? { ...value, expectedPosition: Number(previous?.position) || 0 } : value),
    verifySnapshot: payload => {
      const saved = snapshotItem(payload, itemId);
      if (!saved) throw new Error('Сервер не подтвердил сохранение товара.');
      if (positionChanged && Number(saved.position) !== expected)
        throw new Error('Номер не сохранился. ' + SERVER_ORDER_UNAVAILABLE);
      // A successful HTTP status alone is insufficient: older API versions
      // sometimes acknowledged classification edits without persisting them.
      const fields = ['name','code','catalogName','manufacturer','category','productType','sku','barcode'];
      for (const key of fields) {
        if (Object.prototype.hasOwnProperty.call(value,key)
            && String(saved[key] ?? '') !== String(value[key] ?? ''))
          throw new Error('Не сохранилось поле «' + ({
            name:'Наименование',code:'Код',catalogName:'Полное наименование',
            manufacturer:'Производитель',category:'Группа',productType:'Значение',
            sku:'Артикул',barcode:'Штрихкод',
          }[key] || key) + '». Обновите склад и повторите.');
      }
      if (value.criteriaValues) {
        for (const [id, requested] of Object.entries(value.criteriaValues)) {
          if (String(saved.criteriaValues?.[id] ?? '') !== String(requested ?? ''))
            throw new Error('Не сохранилось значение группы. Обновите склад и повторите.');
        }
      }
    },
  });
}

// A single server transaction can reorder one or many manufacturers.
// No batch can partially succeed; old ranks are checked before any change.
export async function reorderInventoryItemsBatch(plans = []) {
  if (!Array.isArray(plans) || !plans.length || plans.length > 100)
    throw new Error('Выберите производителей для изменения порядка.');
  const reorders = plans.map(plan => {
    const manufacturer=String(plan.manufacturer || '');
    const itemIds = Array.isArray(plan.itemIds) ? plan.itemIds.map(String) : [];
    if (!itemIds.length || itemIds.some(id => !getInventoryItem(id)))
      throw new Error('Состав склада изменился. Обновите список.');
    return {manufacturer,itemIds,
      previousPositions:itemIds.map(id=>Number(getInventoryItem(id)?.position)||0)};
  });
  if (new Set(reorders.map(plan=>plan.manufacturer)).size !== reorders.length)
    throw new Error('Повторяющийся производитель при перестановке.');
  return inventoryRequest('/items/reorder', {
    method:'POST',
    body:JSON.stringify({reorders}),
    verifySnapshot:payload=>{
      if (!Array.isArray(payload?.items)) throw new Error(SERVER_ORDER_UNAVAILABLE);
      for (const {manufacturer,itemIds} of reorders) {
        const rows=payload.items.filter(item =>
          String(item.manufacturer || '')===manufacturer);
        const sorted=[...rows].sort((a,b)=>Number(a.position)-Number(b.position));
        if (sorted.length !== itemIds.length || sorted.some((item,index)=>
          item.itemId !== itemIds[index] || Number(item.position) !== index+1))
          throw new Error('Сервер не подтвердил непрерывный порядок производителя.');
      }
    },
  });
}

export async function reorderInventoryItems(manufacturer, itemIds) {
  return reorderInventoryItemsBatch([{manufacturer,itemIds}]);
}

// All item validations remain on Core. One request/ack for a group of
// field changes; the caller performs one canonical read after the batch.
export async function updateInventoryItemsBatch(updates = []) {
  if (!Array.isArray(updates) || !updates.length || updates.length > 100)
    throw new Error('Выберите от 1 до 100 позиций для изменения.');
  const response = await apiRequest('/inventory/items/bulk-update', {
    method: 'POST',
    body: JSON.stringify({ updates }),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const reason = Array.isArray(payload?.message) ? payload.message.join('; ')
      : typeof payload?.message === 'string' ? payload.message.trim() : '';
    throw new Error(reason || 'Не удалось изменить выбранные позиции.');
  }
  const expected = updates.map(row => String(row.itemId));
  if (!Array.isArray(payload?.updatedItemIds) ||
      payload.updatedItemIds.length !== expected.length ||
      expected.some(id => !payload.updatedItemIds.includes(id)))
    throw new Error('Core не подтвердил изменения выбранных позиций.');
  stockRevision++;
  lastStockReadAt = 0;
  stockRead = null;
  return expected;
}

// Compatibility entry point: "clear" now means move selected products to
// the end, with positive 1..N ranks. The compact response confirms the order.
export async function clearInventoryItemPositions(itemIds = []) {
  const ids = [...new Set((Array.isArray(itemIds) ? itemIds : []).map(String))];
  if (!ids.length || ids.length > 10000)
    throw new Error('Выберите от 1 до 10000 позиций для очистки.');
  const items = ids.map(id => getInventoryItem(id));
  if (items.some(item => !item)) throw new Error('Список изменился. Обновите остатки.');
  const input = items.map(item => ({
    itemId: item.itemId, expectedPosition: Number(item.position) || 0,
  }));
  const response = await apiRequest('/inventory/items/positions/clear', {
    method: 'POST', body: JSON.stringify({ items: input }), timeoutMs: 60000,
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = Array.isArray(payload.message) ? payload.message.join('; ')
      : typeof payload.message === 'string' ? payload.message.trim() : '';
    throw new Error(message || (response.status === 404
      ? 'Сервер ещё не поддерживает очистку с пересчётом номеров.'
      : 'Не удалось очистить номера (HTTP ' + response.status + ').'));
  }
  const confirmed = Array.isArray(payload?.clearedItemIds)
    ? payload.clearedItemIds.map(String) : [];
  const positions = Array.isArray(payload?.positions) ? payload.positions : [];
  const byId = new Map(positions.map(row => [String(row.itemId), row.position]));
  if (confirmed.length !== ids.length || ids.some(id => !confirmed.includes(id))
    || !positions.length || positions.some(row => !row?.itemId
      || !Number.isSafeInteger(row.position) || row.position < 1)
    || ids.some(id => !(byId.get(id) > 0))) {
    invalidateInventoryNavigationCache();
    throw new Error('Сервер не подтвердил новый порядок. Обновите остатки.');
  }
  invalidateInventoryNavigationCache();
  applyInventoryPositionChanges(positions);
  return ids;
}

export async function archiveSelectedInventoryItems(itemIds) {
  const ids = [...new Set(Array.isArray(itemIds) ? itemIds.map(String) : [])];
  if (!ids.length || ids.length > 500) throw new Error('Выберите от 1 до 500 товаров.');
  // One compact request, one compact response; no GET /inventory after deletion.
  const response = await apiRequest('/inventory/items/archive-selection', {
    method: 'POST',
    body: JSON.stringify({ itemIds: ids }),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = Array.isArray(payload?.message) ? payload.message.join('; ')
      : typeof payload?.message === 'string' ? payload.message.trim() : '';
    throw new Error(message || 'Не удалось удалить выбранные позиции.');
  }
  if (!Array.isArray(payload?.archivedItemIds) ||
      payload.archivedItemIds.length !== ids.length ||
      ids.some(id => !payload.archivedItemIds.includes(id)))
    throw new Error('Сервер не подтвердил удаление выбранных позиций.');
  // An archive also renumbers its manufacturer(s). Refuse a legacy
  // response that gives no rank confirmation: old Core left gaps on removal.
  if (!Array.isArray(payload?.positions) || payload.positions.some(row =>
    !row || !row.itemId || !Number.isSafeInteger(row.position) || row.position < 1)) {
    invalidateInventoryNavigationCache();
    await loadInventory();
    throw new Error('Сервер не подтвердил непрерывную нумерацию после удаления.');
  }
  stockRevision++;
  removeArchivedInventoryItems(ids);
  applyInventoryPositionChanges(payload.positions);
  rememberSnapshot(getAuthToken());
  return getInventorySnapshot();
}

function movementAckError(label){
  const error=new Error('Сервер не подтвердил '+label+'. Обновите склад и проверьте движение перед повторением.');
  error.name='InventoryAcknowledgementError';return error;
}
function movementQuantity(item,quantity,unit,transfer=false){
  const amount=Math.abs(Number(String(quantity).replace(',','.')));
  if(!Number.isFinite(amount)||amount<=0)throw movementAckError('количество движения');
  if(!unit)return Math.round(amount*1000)/1000;
  if(!item)throw movementAckError('единицу движения');
  const net=item.grossWeight!=null&&(transfer||item.tareWeight!=null)?Number(item.grossWeight)-Number(item.tareWeight||0):null;
  return Math.round(stockQuantityForUnit({...item,netPackageWeight:net},amount,unit)*1000)/1000;
}
function quantityMatches(actual,expected){return actual!=null&&Number.isFinite(Number(actual))&&Math.abs(Number(actual)-expected)<0.000001;}
function storedMovement(payload,request,kind,source){
  const movement=Array.isArray(payload?.movements)&&payload.movements.find(row=>row?.movementId===request.movementId);
  if(!movement||movement.kind!==kind||movement.status!=='completed'||String(movement.sourceType||'').trim()!==String(source||'').trim()
    ||(request.occurredAt&&new Date(movement.occurredAt).getTime()!==new Date(request.occurredAt).getTime())
    ||['recordId','personKey','personUei','procedureKey','workplaceKey'].some(key=>request[key]!=null&&String(movement[key]||'')!==String(request[key]))
    ||!Array.isArray(movement.lines))throw movementAckError('документ складского движения');
  return movement;
}
function expectedManualMovementLines(request){
  return (Array.isArray(request.lines)?request.lines:[]).map(line=>{
    const provided=String(line.direction||'').trim().toUpperCase();
    const direction=['IN','OUT'].includes(provided)?provided:['RECEIPT','RETURN'].includes(request.kind)?'IN':['CONSUMPTION','SALE','WRITE_OFF','SUPPLIER_RETURN'].includes(request.kind)?'OUT':Number(String(line.quantity).replace(',','.'))<0?'OUT':'IN';
    return {itemId:line.itemId,direction,location:String(line.storageLocationId||'primary'),quantity:movementQuantity(getInventoryItem(line.itemId),line.quantity,line.quantityUnit),...(line.containerDelta!=null?{containerDelta:Number(line.containerDelta)}:{})};
  });
}
function verifyManualMovement(payload,request,expected){
  const movement=storedMovement(payload,request,request.kind,request.sourceType);
  const remaining=[...movement.lines];
  if(!expected.length||remaining.length!==expected.length)throw movementAckError('состав складского движения');
  for(const line of expected){
    const index=remaining.findIndex(row=>row.itemId===line.itemId&&row.direction===line.direction&&String(row.storageLocationId||'primary')===line.location&&quantityMatches(row.quantity,line.quantity)&&(!Object.hasOwn(line,'containerDelta')||quantityMatches(row.containerDelta,line.containerDelta)));
    if(index<0)throw movementAckError('состав складского движения');
    remaining.splice(index,1);
  }
}

export async function createInventoryMovement(value = {}) {
  const request = { ...value, kind:String(value.kind||'').trim().toUpperCase(), movementId: value.movementId || crypto.randomUUID() };
  const stocktake = request.kind === 'ADJUSTMENT' && request.sourceType === 'inventory-count';
  const expected=stocktake?null:expectedManualMovementLines(request);
  return inventoryRequest('/movements', {
    method: 'POST', body: JSON.stringify(request),
    ...(stocktake ? { verifySnapshot(payload) {
      const movement = Array.isArray(payload?.movements)
        ? payload.movements.find(row => row?.movementId === request.movementId) : null;
      const matchesQuantity = (saved, wanted) => {
        if (saved == null || wanted == null) return saved == null && wanted == null;
        return Number.isFinite(Number(saved)) && Math.abs(Number(saved) - Number(wanted)) < 0.000001;
      };
      const stored = Array.isArray(movement?.lines) ? movement.lines : [];
      const requested = Array.isArray(request.lines) ? request.lines : [];
      const matches = movement?.kind === request.kind && movement.sourceType === request.sourceType
        && movement.status === 'completed' && requested.length > 0 && stored.length === requested.length
        && requested.every(line => {
          const saved = stored.find(row => row?.itemId === line.itemId);
          // The measurement is the acknowledgement, not its derived correction.
          // Earlier facts can change the expected quantity/direction in the
          // same transaction; validate the returned adjustment against that fact.
          const signed=saved?.direction==='OUT'?-Number(saved.quantity):Number(saved?.quantity);
          return saved && ['IN','OUT'].includes(saved.direction) && saved.expectedQuantity!=null
            && matchesQuantity(saved.actualQuantity,line.actualQuantity)
            && matchesQuantity(signed,Number(saved.actualQuantity)-Number(saved.expectedQuantity))
            && (!Object.hasOwn(line,'actualContainerCount') || matchesQuantity(saved.actualContainerCount,line.actualContainerCount));
        });
      if (!Array.isArray(payload?.items) || !matches) {
        const error = new Error('Сервер не подтвердил документ инвентаризации. Обновите склад и проверьте движение перед повторением.');
        error.name = 'InventoryAcknowledgementError'; throw error;
      }
    } } : {verifySnapshot:payload=>verifyManualMovement(payload,request,expected)}),
  });
}

export async function loadInventoryCorrectionFacts(movementId) {
  const token=getAuthToken(),revision=stockRevision,epoch=inventorySubmissionEpoch;
  const response=await apiRequest('/inventory?correctionMovementId='+encodeURIComponent(String(movementId||'')));
  const value=await response.json().catch(()=>({}));
  if(getAuthToken()!==token||epoch!==inventorySubmissionEpoch||stockRevision!==revision)throw Error('Данные склада изменились. Откройте движение заново.');
  if(!response.ok)throw Error(typeof value?.message==='string'?value.message:'Не удалось загрузить исходное движение.');
  const validNumber=n=>n!==null&&n!==''&&Number.isFinite(Number(n));
  if(!value?.movementId||!value.kind||!value.status||typeof value.sourceType!=='string'||!/^[a-f0-9]{64}$/.test(String(value.revision||''))||!Array.isArray(value.facts)
    ||!value.facts.every(line=>line?.itemId&&['IN','OUT'].includes(line.direction)&&validNumber(line.quantity)&&Number(line.quantity)>=0&&(line.containerDelta==null||validNumber(line.containerDelta)&&Number.isSafeInteger(Number(line.containerDelta)))))
    throw Error('Сервер не подтвердил данные исходного движения. Откройте его заново.');
  return value;
}
export async function correctInventoryMovement(movementId, value = {}) {
  const expected=String(value.expectedCorrectionRevision||'');
  if(!/^[a-f0-9]{64}$/.test(expected))throw Error('Данные склада изменились. Откройте движение заново.');
  return inventoryRequest(`/movements/${encodeURIComponent(String(movementId || ''))}/correct`, {
    method: 'POST',
    body: JSON.stringify(value),
    verifySnapshot(payload){
      const c=payload?.correction;
      if(c?.rootMovementId!==movementId||typeof c.applied!=='boolean'||!/^[a-f0-9]{64}$/.test(String(c.revision||''))||(c.applied?(!c.movementId||c.revision===expected):(c.movementId!==null||c.revision!==expected)))
        throw Error('Сервер не подтвердил исправление. Откройте движение заново и проверьте результат.');
    }
  });
}

// Purchase orders have no browser-side shadow store: Core returns the
// persisted order snapshot after every accepted mutation.
const purchaseOrderPath = (orderId) => `/orders/${encodeURIComponent(String(orderId || ''))}`;

function requireOrderResponse(payload) {
  if (!Array.isArray(payload?.orders)) {
    throw new Error('Сервер ещё не поддерживает закупочные заказы. Заказ не сохранён.');
  }
  return payload.orders;
}

function verifyOrderState(payload, orderId, statuses = [], stage) {
  const root = requireOrderResponse(payload).find(item =>
    String(item?.orderId || '') === String(orderId || ''));
  if(stage!==undefined&&root?.stageLifecycleSupported!==true)throw Error('Сервер не подтвердил этап заказа.');
  const order=stage===undefined?root:orderListDocument(root,stage);
  if (!order || statuses.length && !statuses.includes(order.status)) {
    throw new Error('Сервер не подтвердил состояние закупочного заказа.');
  }
  return order;
}

export async function createInventoryPurchaseOrder(value) {
  if(!String(value?.supplier||'').trim())throw Error('Выберите контрагента.');
  const token=getAuthToken();
  const {ensureInventoryOrderSupplier}=await import('./counterparties.js');
  const company=await ensureInventoryOrderSupplier(value.supplier);
  if(getAuthToken()!==token)throw Error('Сеанс изменился.');
  const requested={...value,supplier:company.name};
  const previousIds = new Set((getInventorySnapshot()?.orders || []).map(order => order.orderId));
  return inventoryRequest('/orders', {
    method: 'POST', body: JSON.stringify(requested),
    verifySnapshot: payload => {
      const created=requireOrderResponse(payload).filter(order => !previousIds.has(order.orderId)&&order.supplier===company.name);
      if (created.length!==1) throw new Error('Сервер не подтвердил создание заказа с контрагентом. Проверьте заказы перед повтором.');
      verifyPurchaseOrderLines(payload,created[0].orderId,requested);
    },
  });
}


function verifyPurchaseOrderLines(payload, orderId, requested, statuses=['formed']) {
  const saved = verifyOrderState(payload, orderId, statuses, requested?.stage);
  if(requested?.supplier!=null&&String(saved.supplier||'')!==String(requested.supplier))
    throw Error('Сервер не подтвердил контрагента заказа.');
  const expected = Array.isArray(requested?.lines) ? requested.lines : [];
  const actual = Array.isArray(saved.lines) ? saved.lines : [];
  if (expected.length !== actual.length) {
    throw new Error('Сервер сохранил неполный состав заказа.');
  }
  const persisted = [...actual];
  for (const line of expected) {
    const index=persisted.findIndex(row=>String(row.itemId)===String(line.itemId)&&(!line.offerId||String(row.offerId)===String(line.offerId)));
    const row=index<0?null:persisted.splice(index,1)[0];
    const expectedPrice = Number(line.packPrice);
    const actualPrice = Number(row?.packPrice);
    if (!row || Number(row.packages) !== Number(line.packages)
      || line.lineId&&row.lineId!==line.lineId
      || line.availability&&row.availability!==line.availability
      || !Number.isFinite(actualPrice)||actualPrice<0
      || expectedPrice>0&&Math.abs(actualPrice-expectedPrice)>0.011) {
      throw new Error('Сервер не подтвердил количество или цену позиции заказа.');
    }
  }
}
// The existing Core PUT rebuilds order lines from current stock metadata.
// Only use it to repair a legacy formed order when the original immutable
// line facts can be reproduced. Otherwise a dedicated Core metadata endpoint
// is required. Never rewrite a paid or received order using this route.
export function legacyOrderAssociationPayload(order,companyName,items=getInventoryItems()){
  if(order?.status!=='formed'||!String(companyName||'').trim())throw Error('Нельзя изменить контрагента этого заказа.');
  const byId=new Map(items.map(item=>[String(item.itemId),item]));
  const lines=order.lines||[];
  if(!lines.length)throw Error('В заказе нет позиций.');
  const mismatch=()=>{throw Error('Карточки товаров изменились. Для привязки без изменения состава заказа требуется отдельная операция Core.');};
  const payloadLines=lines.map(line=>{
    const item=byId.get(String(line.itemId));
    if(!item)mismatch();
    const unit=String(item.unit||'').trim()||'шт.';
    const weighted=['г','гр','гр.','грамм','граммы'].includes(unit.toLocaleLowerCase('ru-RU'));
    const size=Number(item.packageQuantity)>0?Number(item.packageQuantity):(weighted?0:1);
    const offerId=String(line.offerId||item.primaryOfferId||'');
    const offer=offerId?(item.supplierOffers||[]).find(row=>String(row.offerId)===offerId&&row.isActive!==false):null;
    const savedOffer=offer?offerId:'';
    if(String(line.name||'').trim()!==String(item.name||'').trim()||
      String(line.manufacturer||'').trim()!==String(item.manufacturer||'').trim()||
      line.unit!==unit||Number(line.packageSize)!==size||String(line.offerId||'')!==savedOffer||
      (offer&&String(offer.supplier||'').trim()&&String(offer.supplier).trim()!==String(companyName).trim())||
      !Number.isSafeInteger(Number(line.packages))||Number(line.packages)<1||
      !Number.isFinite(Number(line.packPrice))||Number(line.packPrice)<0)mismatch();
    return {itemId:line.itemId,packages:Number(line.packages),packPrice:Number(line.packPrice),...(line.offerId?{offerId:line.offerId}:{})};
  });
  return {supplier:companyName,note:order.note||'',lines:payloadLines};
}
export async function verifyLegacyOrderAssociation(order,company){
  const companyName=String(company?.name||'').trim(),counterpartyId=String(company?.id||'');
  if(order?.status!=='formed'||!companyName||!counterpartyId)throw Error('Выберите контрагента.');
  const verify=response=>{
    const saved=verifyOrderState(response,order.orderId,['formed']);
    if(String(saved.supplier||'')!==companyName||saved.lines.length!==order.lines.length)
      throw Error('Сохранение не подтверждено. Проверьте заказ.');
    const keys=['itemId','name','manufacturer','unit','packageSize','offerId','packages','packPrice'];
    for(const [index,line] of saved.lines.entries()){
      const before=order.lines[index];
      if(keys.some(key=>String(line[key]??'')!==String(before[key]??'')))
        throw Error('Состав заказа не подтверждён. Не повторяйте сохранение без проверки.');
    }
  };
  try{
    return await inventoryRequest(purchaseOrderPath(order.orderId)+'/counterparty',{
      method:'POST',body:JSON.stringify({counterpartyId}),verifySnapshot:verify,
    });
  }catch(error){
    if(error.httpStatus!==404)throw error;
    let payload;
    try{payload=legacyOrderAssociationPayload(order,companyName);}
    catch{throw Error('Сохранение контрагента пока недоступно. Заказ не изменён.');}
    return inventoryRequest(purchaseOrderPath(order.orderId),{
      method:'PUT',body:JSON.stringify(payload),verifySnapshot:verify,
    });
  }
}
export async function updateInventoryPurchaseOrder(orderId, value) {
  if(!String(value?.supplier||'').trim())throw Error('Сначала укажите контрагента заказа.');
  return inventoryRequest(purchaseOrderPath(orderId), {
    method: 'PUT', body: JSON.stringify(value),
    verifySnapshot: payload => verifyPurchaseOrderLines(payload, orderId, value),
  });
}

export async function updateInventoryPurchaseOrderNote(orderId,value) {
  return inventoryRequest(`${purchaseOrderPath(orderId)}/note`,{
    method:'PATCH',body:JSON.stringify(value),
    verifySnapshot:payload=>{
      const order=verifyOrderState(payload,orderId,['formed','paid','received']);
      if(order.note!==value.note)throw Error('Сервер не подтвердил примечание.');
    },
  });
}

export async function correctInventoryPurchaseOrder(orderId,value,financeOperationId) {
  if(!financeOperationId||!value?.correctionId||!value?.expectedUpdatedAt)throw Error('Обновите оплаченный заказ.');
  return inventoryRequest(purchaseOrderPath(orderId)+'/correct',{
    method:'POST',body:JSON.stringify(value),timeoutMs:75000,
    verifySnapshot:payload=>{
      const order=verifyOrderState(payload,orderId,['paid']);
      if(order.financeOperationId!==financeOperationId||Math.abs(Number(order.total)-Number(value.actualPaidTotal))>0.011)
        throw Error('Сервер не подтвердил исправление исходной оплаты.');
      verifyPurchaseOrderLines(payload,orderId,value,['paid']);
    },
  });
}

export async function deleteInventoryPurchaseOrder(orderId) {
  return inventoryRequest(purchaseOrderPath(orderId), {
    method: 'DELETE',
    verifySnapshot: payload => {
      if (requireOrderResponse(payload).some(order => order.orderId === orderId)) {
        throw new Error('Сервер не подтвердил удаление заказа.');
      }
    },
  });
}

function receiptCommandSignature(body){return JSON.stringify([String(body?.receivedAt??'').trim(),String(body?.storageLocationId??'').trim(),body?.allocations??null,body?.rejections??null,body?.discrepancies??null]);}
export function inventoryPurchaseReceiptConfirmed(snapshot,orderId,body,{requireAck=false}={}){
  let order;try{order=verifyOrderState(snapshot,orderId,['received'],body.stage);}catch{return false;}
  if(Date.parse(order.receivedAt)!==Date.parse(body.receivedAt))return false;
  if(requireAck){const ack=snapshot?.receipt;return ack?.orderId===orderId&&(ack.stage??null)===(body.stage??null)&&Date.parse(ack.receivedAt)===Date.parse(body.receivedAt)&&String(ack.movementId||'')===String(order.receiptMovementId||'')&&typeof ack.applied==='boolean'&&(!order.receiptCommandSignature||order.receiptCommandSignature===receiptCommandSignature(body));}
  return typeof order.receiptCommandSignature==='string'&&order.receiptCommandSignature===receiptCommandSignature(body);
}
export function inventoryPurchasePaymentConfirmed(snapshot,finance,orderId,body){
  let order;try{order=verifyOrderState(snapshot,orderId,['paid','received'],body.stage);}catch{return false;}
  if(!order.financeOperationId||Date.parse(order.paidAt)!==Date.parse(body.paidAt)||String(order.supplierInvoiceNumber||'')!==String(body.supplierInvoiceNumber||''))return false;
  const op=finance?.operations?.find(row=>row.operationId===order.financeOperationId);
  if(!op||op.kind!=='manual-expense'||op.status!=='completed'||op.source?.type!=='inventory-purchase-order'||op.source?.id!==orderId||Date.parse(op.occurredAt)!==Date.parse(body.paidAt))return false;
  const ledger=finance?.ledger?.filter(row=>row.operationId===op.operationId)||[];
  if(!ledger.length||ledger.some(row=>row.direction!=='OUT'))return false;
  if(Array.isArray(body.paymentAllocations)&&body.paymentAllocations.length){
    const grouped=rows=>JSON.stringify([...rows.reduce((map,row)=>map.set(String(row.walletId||''),(map.get(String(row.walletId||''))||0)+Math.round(Number(row.amount)*100)),new Map())].sort(([a],[b])=>a.localeCompare(b)));
    return Array.isArray(op.data?.purchasePaymentAllocations)&&op.data.purchasePaymentAllocations.length>0&&grouped(op.data.purchasePaymentAllocations)===grouped(body.paymentAllocations)&&grouped(ledger)===grouped(body.paymentAllocations);
  }
  return !!body.walletId&&ledger.every(row=>row.walletId===body.walletId);
}
export async function payInventoryPurchaseOrder(orderId, value) {
  return inventoryRequest(`${purchaseOrderPath(orderId)}/pay`, {
    method: 'POST', body: JSON.stringify(value),
    verifySnapshot: payload => {
      const order = verifyOrderState(payload, orderId, ['paid', 'received'], value.stage);
      if (!order.financeOperationId) throw new Error('Сервер не подтвердил финансовую операцию.');
      if(value.paidAt&&Date.parse(order.paidAt)!==Date.parse(value.paidAt))throw Error('Дата оплаты не подтверждена. Проверьте заказ.');
      if(value.supplierInvoiceNumber&&order.supplierInvoiceNumber!==value.supplierInvoiceNumber)
        throw new Error('Номер счёта не подтверждён. Проверьте заказ перед повтором оплаты.');
    },
  });
}

export async function cancelInventoryPurchaseOrderPayment(orderId, financeOperationId, scope={}) {
  const pendingPay=inventorySubmission('pay:'+orderId+':'+(scope.stage??'root')),pendingReceipt=inventorySubmission('receipt:'+orderId+':'+(scope.stage??'root'));
  const confirmed=await inventoryRequest(`${purchaseOrderPath(orderId)}/cancel-payment`, {
    method:'POST', body:JSON.stringify({financeOperationId,...scope}),
    verifySnapshot: payload=>{
      const order=verifyOrderState(payload,orderId,['formed'],scope.stage);
      if(order.financeOperationId||order.paidAt||scope.receiptMovementId&&payload.movements?.some(row=>row.movementId===scope.receiptMovementId))throw new Error('Сервер не подтвердил отмену оплаты.');
    },
  });
  try{pendingPay.reconcile(confirmed,()=>true);pendingReceipt.reconcile(confirmed,()=>true);}catch{/* confirmed write, old session scope discarded */}
  return confirmed;
}

export async function cancelReceivedInventoryPurchaseOrder(orderId, financeOperationId, receiptMovementId) {
  const pendingPay=inventorySubmission('pay:'+orderId+':'+('root')),pendingReceipt=inventorySubmission('receipt:'+orderId+':'+('root'));
  const confirmed=await inventoryRequest(`${purchaseOrderPath(orderId)}/cancel-receipt-and-payment`, {
    method:'POST', body:JSON.stringify({financeOperationId,receiptMovementId}),
    verifySnapshot: payload=>{
      const order=verifyOrderState(payload,orderId,['formed']);
      if(order.financeOperationId||order.paidAt||order.receivedAt||order.receiptMovementId||
        payload.movements?.some(row=>row.movementId===receiptMovementId))
        throw new Error('Сервер не подтвердил отмену получения и оплаты.');
    },
  });
  try{pendingPay.reconcile(confirmed,()=>true);pendingReceipt.reconcile(confirmed,()=>true);}catch{/* confirmed write, old session scope discarded */}
  return confirmed;
}

export function patchInventoryOrderLineAvailability(orderId,{expectedUpdatedAt,changes}) {
  return inventoryRequest(`${purchaseOrderPath(orderId)}/line-availability`,{
    method:'PATCH',body:JSON.stringify({expectedUpdatedAt,changes}),
    verifySnapshot:payload=>{
      const updated=verifyOrderState(payload,orderId,['formed']);
      if(!changes.every(change=>updated.lines.some(line=>line.lineId===change.lineId&&line.availability===change.availability)))
        throw Error('Сервер не подтвердил изменение списка.');
    },
  });
}

export function removeLinkedInventoryOrderLines(orderId,{parentOrderId,lineIds,expectedUpdatedAt}) {
  return inventoryRequest(`${purchaseOrderPath(orderId)}/adjust-follow-up`,{
    method:'POST',body:JSON.stringify({parentOrderId,lineIds,expectedUpdatedAt,mode:'remove'}),
    verifySnapshot:payload=>{
      verifyOrderState(payload,parentOrderId,['formed','paid','received']);
      if(payload.orders?.find(row=>row.orderId===orderId)?.lines?.some(row=>lineIds.includes(row.lineId)))
        throw Error('Сервер не подтвердил изменение допзаказа.');
    },
  });
}

export function receiveReconciledInventoryOrder(orderId,{receivedAt,storageLocationId,discrepancies,expectedUpdatedAt,stage,financeOperationId}) {
  const body={receivedAt,storageLocationId,discrepancies,expectedUpdatedAt,...(stage===undefined?{}:{stage,financeOperationId})};
  return inventoryRequest(`${purchaseOrderPath(orderId)}/receive`, {
    method:'POST',body:JSON.stringify(body),
    verifySnapshot:payload=>{
      if(!inventoryPurchaseReceiptConfirmed(payload,orderId,body,{requireAck:true}))throw Error('Сервер не подтвердил получение заказа.');
      const order=verifyOrderState(payload,orderId,['received'],stage);
      if(Date.parse(order.receivedAt)!==Date.parse(receivedAt))throw Error('Дата получения не подтверждена. Проверьте заказ.');
      if(stage!==undefined){
        const root=verifyOrderState(payload,orderId);
        if(!order.receiptDetails?.differences?.length||orderListState(root,stage)?.receiptTargetStage!==stage+1||
          !orderListDocument(root,stage+1)?.lines?.length)
          throw Error('Сервер не подтвердил недовоз в следующем списке.');
        return;
      }
      if(!order.receiptDetails?.differences?.length||!order.followUpOrderId||
        !payload.orders?.some(row=>row.orderId===order.followUpOrderId&&row.parentOrderId===orderId))
        throw Error('Сервер не подтвердил приёмку и допзаказ. Обновите список перед повтором.');
    },
  });
}

export async function receiveInventoryPurchaseOrder(orderId, receivedAt, allocations, rejections = [], scope={}) {
  // The purchase receipt always uses explicit location allocations.
  // The former unscoped path must not remain available through Professional.
  if (!Array.isArray(allocations) || !Array.isArray(rejections)) {
    throw new Error('Для получения заказа обязательно распределение по складам.');
  }
  const body={receivedAt,allocations,rejections,...scope};
  return inventoryRequest(`${purchaseOrderPath(orderId)}/receive`, {
    method: 'POST', body: JSON.stringify(body),
    verifySnapshot: payload => {
      if(!inventoryPurchaseReceiptConfirmed(payload,orderId,body,{requireAck:true}))throw Error('Сервер не подтвердил получение заказа.');
      const order = verifyOrderState(payload, orderId, ['received'], scope.stage);
      if(Date.parse(order.receivedAt)!==Date.parse(receivedAt))throw Error('Дата получения не подтверждена. Проверьте заказ.');
      if (!order.receiptMovementId && !rejections.length) throw new Error('Сервер не подтвердил приход.');
      if (rejections.length) {
        const claims = Array.isArray(payload?.supplierClaims) ? payload.supplierClaims : [];
        for (const line of rejections) if (!claims.some(claim =>
          claim.orderId === orderId && claim.itemId === line.itemId && (!line.lineId||claim.orderLineId===line.lineId) && Number(claim.packages) === Number(line.packages)))
          throw new Error('Сервер не подтвердил возврат неверной позиции.');
      }
    },
  });
}

export function inventorySupplierReturnConfirmed(snapshot,orderId,body,{requireAck=false}={}){
  const movementId='inventory-supplier-return-'+String(body?.returnId||'');
  if(!body?.returnId||!Array.isArray(body.lines)||!body.lines.length||!Array.isArray(snapshot?.supplierClaims))return false;
  const claims=snapshot.supplierClaims.filter(row=>row.movementId===movementId&&row.orderId===orderId&&row.sourceKind==='supplier-return');
  if(claims.length!==body.lines.length)return false;
  const unused=[...claims];
  for(const line of body.lines){
    const index=unused.findIndex(row=>row.itemId===line.itemId&&(!line.lineId||row.orderLineId===line.lineId)&&Number(row.packages)===Number(line.packages)&&String(row.reason||'').trim()===String(line.reason||'').trim());
    if(index<0)return false;unused.splice(index,1);
  }
  const ack=snapshot.supplierReturn;
  if(ack)return ack.orderId===orderId&&ack.returnId===body.returnId&&ack.movementId===movementId&&ack.storageLocationId===body.storageLocationId&&typeof ack.applied==='boolean'&&Array.isArray(ack.claimIds)&&ack.claimIds.length===claims.length&&new Set(ack.claimIds).size===claims.length&&claims.every(row=>ack.claimIds.includes(row.claimId));
  if(requireAck)return false;
  const movement=snapshot.movements?.find(row=>row.movementId===movementId);
  return !!movement&&movement.kind==='SUPPLIER_RETURN'&&movement.sourceId===orderId&&Array.isArray(movement.lines)&&movement.lines.length>0&&movement.lines.every(line=>line.direction==='OUT'&&(line.storageLocationId||'primary')===body.storageLocationId);
}
export function inventorySupplierRefundConfirmed(snapshot,claimId,body){
  const row=snapshot?.supplierClaimSettlements?.find(row=>row.claimId===claimId&&row.settlementId===body?.settlementId);
  return !!row&&row.kind==='refund'&&Number(row.amount)===Number(body.amount)&&row.walletId===body.walletId&&!!row.financeOperationId&&(!body.occurredAt||Date.parse(row.occurredAt)===Date.parse(body.occurredAt));
}

export function returnInventoryPurchaseOrderToSupplier(orderId, value) {
  return inventoryRequest(`${purchaseOrderPath(orderId)}/supplier-returns`, {
    method: 'POST', body: JSON.stringify(value),
    verifySnapshot: payload => {
      if(!inventorySupplierReturnConfirmed(payload,orderId,value,{requireAck:true}))throw Error('Сервер не подтвердил возврат поставщику. Проверьте заказ перед повтором.');
    },
  });
}

export function refundInventorySupplierClaim(claimId, value) {
  return inventoryRequest('/supplier-claims/' + encodeURIComponent(claimId) + '/refund', {
    method: 'POST', body: JSON.stringify(value),
    verifySnapshot: payload => {
      if(!inventorySupplierRefundConfirmed(payload,claimId,value))throw Error('Сервер не подтвердил возврат денег. Проверьте заказ перед повтором.');
    },
  });
}

// Offers are persisted only by Core. A successful response refreshes the same inventory snapshot.
const itemOffersPath = (itemId) => `/items/${encodeURIComponent(String(itemId || ''))}/offers`;

const offerFields=['supplier','supplierSku','note','listPrice','discountPercent','actualPrice','unitsPerOffer'];
const offerText=new Set(['supplier','supplierSku','note']);
function supplierOfferMatches(row,value,creating=false){
  if(!row)return false;
  return offerFields.every(key=>{
    if(!creating&&!Object.hasOwn(value,key))return true;
    const raw=value[key];
    if(offerText.has(key))return String(row[key]??'')===String(raw??'').trim();
    if(raw==null||String(raw).trim()==='')return row[key]===null;
    if(row[key]==null||row[key]==='')return false;
    const expected=Number(String(raw).replace(',','.')),actual=Number(row[key]),tolerance=key==='unitsPerOffer'?0.0005:0.00005;
    return Number.isFinite(expected)&&Number.isFinite(actual)&&Math.abs(actual-expected)<=tolerance+1e-10;
  });
}
function confirmedOffers(payload,itemId){
  const item=snapshotItem(payload,itemId);
  if(!item||!Array.isArray(item.supplierOffers))throw Error('Сервер не подтвердил предложения поставщика.');
  return item;
}
export async function createInventorySupplierOffer(itemId, value = {}) {
  const previous=new Set((snapshotItem(getInventorySnapshot(),itemId)?.supplierOffers||[]).map(row=>row.offerId));
  return inventoryRequest(itemOffersPath(itemId), {method:'POST',body:JSON.stringify(value),verifySnapshot(payload){
    const matches=confirmedOffers(payload,itemId).supplierOffers.filter(row=>row.offerId&&!previous.has(row.offerId)&&supplierOfferMatches(row,value,true));
    if(matches.length!==1)throw Error('Сервер не подтвердил новое предложение поставщика.');
  }});
}
export async function updateInventorySupplierOffer(itemId, offerId, value = {}) {
  return inventoryRequest(`${itemOffersPath(itemId)}/${encodeURIComponent(String(offerId || ''))}`, {
    method:'PUT',body:JSON.stringify(value),verifySnapshot(payload){
      if(!supplierOfferMatches(confirmedOffers(payload,itemId).supplierOffers.find(row=>row.offerId===offerId),value))throw Error('Сервер не подтвердил изменение предложения поставщика.');
    }
  });
}
export async function archiveInventorySupplierOffer(itemId, offerId) {
  return inventoryRequest(`${itemOffersPath(itemId)}/${encodeURIComponent(String(offerId || ''))}`, {
    method:'DELETE',verifySnapshot(payload){
      const item=confirmedOffers(payload,itemId);
      if(item.supplierOffers.some(row=>row.offerId===offerId)||item.primaryOfferId===offerId)throw Error('Сервер не подтвердил удаление предложения поставщика.');
    }
  });
}
export async function setInventoryPrimarySupplierOffer(itemId, offerId = '') {
  return inventoryRequest(`${itemOffersPath(itemId)}/primary`, {
    method:'PUT',body:JSON.stringify({offerId:String(offerId||'')}),verifySnapshot(payload){
      const item=confirmedOffers(payload,itemId);
      if(!Object.hasOwn(item,'primaryOfferId')||String(item.primaryOfferId||'')!==String(offerId||'')||(offerId&&!item.supplierOffers.some(row=>row.offerId===offerId)))throw Error('Сервер не подтвердил основное предложение поставщика.');
    }
  });
}



// Classification is a tenant-owned Core dictionary. Mutations return the
// dictionary, so refresh the canonical Inventory snapshot after every write.
async function inventoryGroupMutation(path, method, value = {}, groupId='') {
  const token=getAuthToken(),epoch=inventorySubmissionEpoch;
  const previous=new Set((getInventorySnapshot()?.classificationGroups||[]).map(g=>g.groupId));
  const response=await apiRequest('/inventory'+path,{method,body:JSON.stringify(value)});
  const payload=await response.json().catch(()=>({}));
  if(token!==getAuthToken()||epoch!==inventorySubmissionEpoch)throw Error('Сеанс изменился. Откройте группы заново.');
  if(!response.ok)throw Error(Array.isArray(payload?.message)?payload.message.join('; '):payload?.message||'Не удалось изменить группы (HTTP '+response.status+')');
  if(!Array.isArray(payload)||!payload.every(g=>g&&typeof g.groupId==='string'&&g.groupId&&typeof g.name==='string'&&Number.isSafeInteger(g.position))||new Set(payload.map(g=>g.groupId)).size!==payload.length)throw Error('Сервер не подтвердил сохранение группы.');
  const parent=v=>String(v||'').trim();
  if(method==='POST'){
    const added=payload.filter(g=>!previous.has(g.groupId)&&parent(g.parentGroupId)===parent(value.parentGroupId)&&g.name.localeCompare(String(value.name||'').trim(),'ru',{sensitivity:'accent'})===0);
    if(added.length!==1)throw Error('Сервер не подтвердил создание группы.');
  }else{
    const g=payload.find(g=>g.groupId===groupId);
    if(value.archived===true?!!g:!g||Object.hasOwn(value,'name')&&g.name!==String(value.name||'').trim()||Object.hasOwn(value,'parentGroupId')&&parent(g.parentGroupId)!==parent(value.parentGroupId)||Object.hasOwn(value,'position')&&g.position!==Number(value.position))throw Error('Сервер не подтвердил изменение группы.');
  }
  applyInventoryClassificationGroups(payload);
  invalidateInventoryNavigationCache();
  try{return await loadInventory({force:true});}
  catch(error){if(token!==getAuthToken()||epoch!==inventorySubmissionEpoch)throw error;return {...getInventorySnapshot(),classificationRefreshPending:true};}
}
export function createInventoryClassificationGroup(value) {
  return inventoryGroupMutation('/classification-groups','POST',value);
}
export function updateInventoryClassificationGroup(groupId,value) {
  return inventoryGroupMutation('/classification-groups/'+encodeURIComponent(String(groupId)),'PUT',value,String(groupId));
}

function confirmedLocations(payload){if(!Array.isArray(payload?.storageLocations)||!payload.storageLocations.some(row=>row.locationId==='primary'&&row.isPrimary===true))throw Error('Сервер не подтвердил места хранения.');return payload.storageLocations;}
export function createInventoryStorageLocation(value) {
  const previous=new Set((getInventorySnapshot()?.storageLocations||[]).map(row=>row.locationId));
  return inventoryRequest('/storage-locations',{method:'POST',body:JSON.stringify(value),verifySnapshot(payload){
    const matches=confirmedLocations(payload).filter(row=>row.locationId&&!previous.has(row.locationId)&&!row.archivedAt&&String(row.name||'')===String(value.name||'').trim());
    if(matches.length!==1)throw Error('Сервер не подтвердил создание места хранения.');
  }});
}
export function updateInventoryStorageLocation(locationId,value) {
  return inventoryRequest('/storage-locations/'+encodeURIComponent(String(locationId)),{method:'PUT',body:JSON.stringify(value),verifySnapshot(payload){
    const row=confirmedLocations(payload).find(row=>row.locationId===locationId);
    if(value.archived===true){if(row&&!row.archivedAt)throw Error('Сервер не подтвердил закрытие места хранения.');}
    else if(!row||row.archivedAt||String(row.name||'')!==String(value.name||'').trim())throw Error('Сервер не подтвердил изменение места хранения.');
  }});
}

export function transferInventoryStock(value) {
  const request={...value,transferId:value.transferId||crypto.randomUUID()};
  const from=String(request.fromLocationId||'primary').trim(),to=String(request.toLocationId||'primary').trim();
  const expected=(Array.isArray(request.lines)?request.lines:[]).map(line=>{
    const item=getInventoryItem(line.itemId);
    const quantity=line.fullBalance===true?null:line.measurement!=null?Number(line.expectedStockQuantity):movementQuantity(item,line.quantity,line.unit||item?.unit,true);
    const count=line.measurement!=null?Number(line.measurement.count):line.fullBalance===true?null:['г','мл'].includes(canonicalInventoryUnit(item?.unit))&&canonicalInventoryUnit(line.unit||item?.unit)==='шт.'?Number(line.quantity):null;
    return {itemId:line.itemId,quantity,count};
  });
  return inventoryRequest('/transfers',{method:'POST',body:JSON.stringify(request),verifySnapshot(payload){
    const movement=storedMovement(payload,{...request,movementId:request.transferId},'TRANSFER','inventory-storage-transfer');
    if(movement.sourceId!==request.transferId||!expected.length||movement.lines.length!==expected.length*2)throw movementAckError('документ перемещения');
    for(const row of expected){
      const pair=movement.lines.filter(line=>line.itemId===row.itemId);
      const outgoing=pair.find(line=>line.direction==='OUT'&&line.storageLocationId===from),incoming=pair.find(line=>line.direction==='IN'&&line.storageLocationId===to);
      if(pair.length!==2||!outgoing||!incoming||!(Number(outgoing.quantity)>0)||!quantityMatches(incoming.quantity,Number(outgoing.quantity))
        ||(row.quantity!==null&&!quantityMatches(outgoing.quantity,row.quantity))
        ||(row.count!==null&&(!quantityMatches(outgoing.containerDelta,-row.count)||!quantityMatches(incoming.containerDelta,row.count)))
        ||(row.count===null&&((outgoing.containerDelta==null)!==(incoming.containerDelta==null)||outgoing.containerDelta!=null&&!quantityMatches(incoming.containerDelta,-Number(outgoing.containerDelta)))))
        throw movementAckError('состав перемещения');
    }
  }});
}

// Desired quantities are a separate planning operation; never create a physical movement.
export function updateInventoryStockTargets(itemId,value) {
  return inventoryRequest('/items/'+encodeURIComponent(String(itemId))+'/targets',{method:'PUT',body:JSON.stringify(value),verifySnapshot(payload){
    const item=snapshotItem(payload,itemId);
    if(!item||!Array.isArray(item.locationTargets))throw Error('Сервер не подтвердил желаемый остаток.');
    const planned=planStockTargets({input:value,minStock:item.minStock});
    const targets=rows=>JSON.stringify(rows.map(row=>[String(row.locationId),Number(row.targetStock)]).sort(([a],[b])=>a.localeCompare(b)));
    if(item.targetStockMode!==planned.mode||(planned.targetStock===null?item.targetStock!==null:item.targetStock==null||Number(item.targetStock)!==planned.targetStock)||item.locationTargets.some(row=>row.targetStock==null||row.targetStock==='')||targets(item.locationTargets)!==targets(planned.locations))throw Error('Сервер не подтвердил желаемый остаток.');
  }});
}

let criteriaRevision=0;
function criteriaShape(rows){return Array.isArray(rows)&&rows.every(group=>group&&typeof group.id==='string'&&group.id&&typeof group.name==='string'&&Array.isArray(group.values)&&group.values.every(v=>v&&typeof v.id==='string'&&v.id&&typeof v.name==='string')&&new Set(group.values.map(v=>v.id)).size===group.values.length)&&new Set(rows.map(g=>g.id)).size===rows.length;}
const criterionColor=value=>value==null?null:value==='none'?'none':String(value).toUpperCase();
const criteriaName=value=>String(value??'').trim();
async function criteriaRequest(path='',method='GET',data=null,verify=null,{archiveManufacturer=false}={}){
 const token=getAuthToken(),epoch=inventorySubmissionEpoch,revision=criteriaRevision;
 const previous=getInventoryCriteria()||[];
 const response=await apiRequest('/inventory/criteria'+path,{method,...(data===null?{}:{body:JSON.stringify(data)})});
 const payload=await response.json().catch(()=>({}));
 if(token!==getAuthToken()||epoch!==inventorySubmissionEpoch)throw Error('Сеанс изменился. Откройте группы заново.');
 if(!response.ok)throw Error(Array.isArray(payload.message)?payload.message.join('; '):payload.message||'Не удалось сохранить классификацию склада.');
 if(method==='GET'&&revision!==criteriaRevision)return getInventoryCriteria();
 if(!criteriaShape(payload)||(!archiveManufacturer&&(!payload.length||previous.some(g=>g.id==='manufacturer')&&!payload.some(g=>g.id==='manufacturer'))))throw Error('Сервер не подтвердил справочник групп.');
 verify?.(payload);if(method!=='GET')criteriaRevision++;return setInventoryCriteriaCatalog(payload);
}
const requireCriterion=(rows,id)=>{const group=rows.find(g=>g.id===id);if(!group)throw Error('Сервер не подтвердил группу.');return group;};
export const loadInventoryCriteria=()=>criteriaRequest();
export const createInventoryCriterion=(name,color)=>{const ids=new Set((getInventoryCriteria()||[]).map(g=>g.id));return criteriaRequest('','POST',{name,...(color?{color}:{})},rows=>{const added=rows.filter(g=>!ids.has(g.id)&&g.name===criteriaName(name)&&criterionColor(g.color)===criterionColor(color));if(added.length!==1)throw Error('Сервер не подтвердил создание группы.');});};
export const updateInventoryCriterion=(id,patch)=>criteriaRequest('/'+encodeURIComponent(id),'PUT',patch,rows=>{const group=rows.find(g=>g.id===id);if(patch.archived===true){if(group)throw Error('Сервер не подтвердил удаление группы.');return;}if(!group||Object.hasOwn(patch,'name')&&group.name!==criteriaName(patch.name)||Object.hasOwn(patch,'position')&&Number(group.position)!==Number(patch.position)||Object.hasOwn(patch,'color')&&criterionColor(group.color)!==criterionColor(patch.color))throw Error('Сервер не подтвердил изменение группы.');},{archiveManufacturer:id==='manufacturer'&&patch.archived===true});
export const createInventoryCriterionValue=(id,name)=>{const ids=new Set((getInventoryCriteria()||[]).find(g=>g.id===id)?.values?.map(v=>v.id)||[]);return criteriaRequest('/'+encodeURIComponent(id)+'/values','POST',{name},rows=>{const added=requireCriterion(rows,id).values.filter(v=>!ids.has(v.id)&&v.name.localeCompare(criteriaName(name),'ru',{sensitivity:'accent'})===0);if(added.length!==1)throw Error('Сервер не подтвердил создание значения.');});};
export const updateInventoryCriterionValue=(id,valueId,patch)=>criteriaRequest('/'+encodeURIComponent(id)+'/values/'+encodeURIComponent(valueId),'PUT',patch,rows=>{const value=requireCriterion(rows,id).values.find(v=>v.id===valueId);if(patch.archived===true){if(value)throw Error('Сервер не подтвердил удаление значения.');return;}if(!value||Object.hasOwn(patch,'name')&&value.name!==criteriaName(patch.name))throw Error('Сервер не подтвердил изменение значения.');});
export const reorderInventoryCriterionValues=(id,valueIds)=>criteriaRequest('/'+encodeURIComponent(id)+'/values/order','PUT',{valueIds},rows=>{const actual=requireCriterion(rows,id).values.map(v=>v.id);if(!valueIds.every((v,index)=>actual[index]===v))throw Error('Сервер не подтвердил порядок значений.');});

/**
 * Remove a criterion value and release its assignments through the existing
 * per-item Core PATCH endpoint. Never delete any stock item or movement.
 * No new backend endpoint, migration or shared UI dependency.
 *
 * This is intentionally serial and retryable. Since Core does not expose a
 * transactional detach-and-archive operation, failures must be reported:
 * successful earlier detaches cannot be rolled back by the browser.
 */
export async function removeInventoryCriterionValueAndAssignments(group, value) {
  if (!group?.id || !value?.id) throw new Error('Значение не найдено.');
  const token=getAuthToken(),epoch=inventorySubmissionEpoch;
  const ensureSession=()=>{if(token!==getAuthToken()||epoch!==inventorySubmissionEpoch)throw Error('Сеанс изменился. Откройте группы заново.');};
  await Promise.all([loadInventory({force:true}), loadInventoryCriteria()]);
  ensureSession();
  const liveGroup = (getInventoryCriteria() || []).find(entry => entry.id === group.id);
  const liveValue = liveGroup?.values?.find(entry => entry.id === value.id);
  if (!liveValue || liveValue.name !== value.name) {
    throw new Error('Значение изменилось. Обновите список и повторите удаление.');
  }
  const field = liveGroup.legacyField;
  const assigned = item => field
    ? String(item?.[field] ?? '').trim() === liveValue.name
    : String(item?.criteriaValues?.[liveGroup.id] ?? '') === liveValue.id;
  const affected = getInventoryItems().filter(assigned).map(item => item.itemId);
  let released = 0;
  for (const itemId of affected) {
    const item = getInventoryItem(itemId);
    if (!item || !assigned(item)) continue;
    try {
      await updateInventoryItem(itemId, field
        ? { [field]: '' }
        : { criteriaValues: { [liveGroup.id]: '' } });
      ensureSession();
      released++;
    } catch (error) {
      const detail = error instanceof Error ? error.message : 'Ошибка сохранения.';
      throw new Error('Снято назначений: ' + released + ' из ' + affected.length +
        '. Удаление не завершено; повторите действие. ' + detail);
    }
  }
  // Recheck the canonical Core snapshot before archiving the dictionary value.
  await loadInventory({force:true});
  ensureSession();
  if (getInventoryItems().some(assigned)) {
    throw new Error('Часть назначений ещё используется. Обновите список и повторите удаление.');
  }
  try {
    const groups = await updateInventoryCriterionValue(liveGroup.id,liveValue.id,{archived:true});
    return { groups, released };
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'Ошибка сохранения.';
    throw new Error('Назначения сняты (' + released +
      '), но значение ещё не удалено. Повторите действие. ' + detail);
  }
}

// Read the dated original catalog facts through the existing authenticated
// data API. Do not copy the catalog into a second history table or reverse a
// previously calculated unit cost into a fictitious purchase price.
async function purchaseData(path,token){
  const response=await apiRequest(path,{cache:'no-store',timeoutMs:20000});
  if(!response.ok||getAuthToken()!==token)throw Error('Источник закупки недоступен.');
  return response.json();
}
async function loadPurchaseHistories(items,token){
  const companies=await purchaseData('/inventory/counterparties',token);
  if(!Array.isArray(companies))throw Error('Контрагенты не подтверждены.');
  const sources=new Map();
  for(const item of items){
    const offer=primaryPurchaseOffer(item);
    const company=companies.find(c=>c.id===offer?.counterpartyId);
    if(!company||!offer?.catalogItemId)continue;
    for(const list of company.priceLists||[]){
      if(list.parserStatus!=='READY'||!list.effectiveFrom)continue;
      const key=company.id+'|'+list.id;
      if(!sources.has(key))sources.set(key,{company,list});
    }
  }
  const pages=new Map(),pending=[...sources.values()];
  // Read each source list once, bounded concurrency and complete pagination.
  async function worker(){
    while(pending.length){
      const {company,list}=pending.shift(),rows=[];
      let offset=0;
      do{
        const path='/inventory/counterparties/'+encodeURIComponent(company.id)+'/pricelists/'+encodeURIComponent(list.id)+'?take=500&skip='+offset;
        const result=await purchaseData(path,token);
        if(result.priceList?.id!==list.id||!Array.isArray(result.items)||!Number.isSafeInteger(result.count)||result.count<0)throw Error('Прайс не подтверждён.');
        rows.push(...result.items);offset+=result.items.length;
        if(offset>=result.count)break;
        if(!result.items.length||offset>100000)throw Error('Прайс загружен не полностью.');
      }while(true);
      pages.set(company.id+'|'+list.id,rows);
    }
  }
  await Promise.all(Array.from({length:Math.min(4,pending.length)},()=>worker()));
  const histories=new Map();
  for(const item of items){
    const offer=primaryPurchaseOffer(item),company=companies.find(c=>c.id===offer?.counterpartyId);
    const facts=[];
    if(company&&offer?.catalogItemId){
      for(const list of company.priceLists||[]){
        const rows=pages.get(company.id+'|'+list.id);
        if(!rows)continue;
        const fact=catalogPurchaseFact(item,offer,company,list,rows);
        if(fact)facts.push(fact);
      }
    }
    histories.set(String(item.itemId),purchasePeriods(facts));
  }
  if(getAuthToken()!==token)throw Error('Сеанс изменился.');
  return histories;
}
export async function loadInventoryStockAnalytics(itemId){
  const token=getAuthToken();
  if(!token)throw Error('Требуется авторизация.');
  const item=getInventoryItem(itemId);
  if(!item)throw Error('Товар недоступен.');
  const histories=await loadPurchaseHistories([item],token),today=warehouseToday();
  const purchaseHistory=histories.get(String(itemId))||[];
  const currentPurchase=currentWarehousePurchase(item,purchaseHistory,today);
  const cost=quoteWarehousePurchase(item,currentPurchase);
  return {itemId:String(itemId),today,purchaseHistory,currentPurchase,unitCost:cost.unitCost,accountingUnit:cost.unit};
}
// A recipe only reads product identity/units. Pricing is a separate
// data-only projection; neither read replaces the full warehouse snapshot.
export async function loadInventoryConsumptionCatalog({pricing=false}={}){
  const token=getAuthToken(),epoch=inventorySubmissionEpoch;
  if(!token)throw Error('Требуется авторизация.');
  const response=await apiRequest('/inventory/consumables-catalog'+(pricing?'?pricing=1':''),{cache:'no-store',timeoutMs:20000});
  if(getAuthToken()!==token||epoch!==inventorySubmissionEpoch)throw Error('Сеанс изменился.');
  if(!response.ok)throw Error(pricing?'Не удалось загрузить цены расходников.':'Не удалось загрузить каталог расходников. Нажмите на продукт, чтобы повторить.');
  const payload=await response.json();
  if(!Array.isArray(payload?.items))throw Error('Каталог расходников не подтверждён.');
  return pricing?payload.items.map(projectStockItem):payload.items;
}
export async function loadInventoryConsumptionPricing(itemIds){
  const token=getAuthToken();
  if(!token)throw Error('Требуется авторизация.');
  const items=await loadInventoryConsumptionCatalog({pricing:true});
  if(getAuthToken()!==token)throw Error('Сеанс изменился.');
  const byId=new Map(items.map(item=>[String(item.itemId),item]));
  const wanted=[...new Set(itemIds.map(String))].map(id=>byId.get(id)).filter(Boolean);
  return {token,byId,histories:await loadPurchaseHistories(wanted,token)};
}

export async function quoteInventoryConsumption(date,rows,pricing){
  const {token,byId,histories}=pricing??await loadInventoryConsumptionPricing(rows.map(row=>row.itemId));
  if(getAuthToken()!==token)throw Error('Сеанс изменился.');
  return rows.map(row=>{
    const item=byId.get(String(row.itemId));
    if(!item)return {...row,unitCost:null,amount:null,pricePeriod:null};
    const history=histories.get(String(row.itemId))||[];
    const purchase=warehouseExpensePurchase(item,history,date);
    const quote=quoteWarehousePurchase(item,purchase,row.quantity,row.unit);
    return {itemId:row.itemId,unit:quote.unit,unitCost:quote.unitCost,amount:quote.amount,
      pricePeriod:purchase?.effectiveFrom?{effectiveFrom:purchase.effectiveFrom,effectiveTo:purchase.effectiveTo,
        counterpartyName:purchase.supplier,catalogFilename:purchase.catalogFilename,
        counterpartyId:purchase.counterpartyId,catalogId:purchase.catalogId}:null};
  });
}

