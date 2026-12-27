// Persistence gateway for Record facts.
// Runtime reads are synchronous from an in-memory cache hydrated from the server.
import {
  queueRecordDelete,
  queueRecordEventUpsert,
  queueRecordEventsDelete,
  queueRecordUpsert,
} from '../business-persistence.js';

let recordRowsState = [];
let eventRowsState = [];

function clone(value) {
  if (value == null) return value;
  return JSON.parse(JSON.stringify(value));
}

function normalizeId(value) {
  return String(value || '');
}

export function hydrateRecordStateFromServer({ records = [], recordEvents = [] } = {}) {
  recordRowsState = (Array.isArray(records) ? records : []).map((row) => clone(row));
  eventRowsState = (Array.isArray(recordEvents) ? recordEvents : []).map((row) => clone(row));
  return { records: clone(recordRowsState), recordEvents: clone(eventRowsState) };
}

export function getRecordRows() {
  return clone(recordRowsState);
}

/** Select canonical Record rows by procedure ID before cloning or projecting history. */
export function getRecordRowsForProcedure(procedureId) {
  const id = normalizeId(procedureId);
  if (!id) return [];
  return recordRowsState.filter((row) => (Array.isArray(row?.procedures) ? row.procedures : [])
    .some((item) => normalizeId(item?.id) === id)).map((row) => clone(row));
}

/**
 * Read only a specific day's raw Record facts before cloning them.
 * Date/workplace filtering belongs to the storage gateway; Finance and
 * lifecycle projections are applied by the existing Record read contract.
 */
export function getRecordRowsForDay(date, workplaceId = '') {
  const day = String(date || '').slice(0, 10);
  const workplace = normalizeId(workplaceId);
  return recordRowsState
    .filter((row) => row?.date === day
      && (!workplace || normalizeId(row?.workplaceId) === workplace))
    .map((row) => clone(row));
}

/** Inclusive ISO day range; an empty bound is unbounded. Clone only matches. */
export function getRecordRowsInRange({ from = '', to = '', workplaceId = '' } = {}) {
  const start = String(from || '').slice(0, 10);
  const end = String(to || '').slice(0, 10);
  const workplace = normalizeId(workplaceId);
  return recordRowsState.filter((row) => {
    const date = String(row?.date || '').slice(0, 10);
    return /^\d{4}-\d{2}-\d{2}$/.test(date)
      && (!start || date >= start)
      && (!end || date <= end)
      && (!workplace || normalizeId(row?.workplaceId) === workplace);
  }).map((row) => clone(row));
}

export function getRecordRow(id) {
  const recordId = normalizeId(id);
  const row = recordRowsState.find((item) => normalizeId(item?.id) === recordId) || null;
  return clone(row);
}

export function insertRecordRow(row = null) {
  if (!row?.id || getRecordRow(row.id)) return null;
  const stored = clone(row);
  recordRowsState.push(stored);
  void queueRecordUpsert(stored, recordRowsState.length - 1);
  return clone(stored);
}

export function patchRecordRow(id, patch = {}) {
  const recordId = normalizeId(id);
  const index = recordRowsState.findIndex((item) => normalizeId(item?.id) === recordId);
  if (index < 0) return null;
  recordRowsState[index] = { ...recordRowsState[index], ...clone(patch) };
  void queueRecordUpsert(recordRowsState[index], index);
  return clone(recordRowsState[index]);
}

// A failed sale draft must not leak into a later Record update.
export async function patchRecordRowConfirmed(id, patch = {}) {
  const recordId = normalizeId(id);
  const position = recordRowsState.findIndex(row => normalizeId(row?.id) === recordId);
  if (position < 0) return null;
  const saved = await queueRecordUpsert({ ...recordRowsState[position], ...clone(patch) }, position, { scoped: true });
  if (saved?.ok === false) throw saved.error;
  if (normalizeId(saved?.id) !== recordId) throw new Error('Сервер не подтвердил сохранение записи.');
  const currentPosition = recordRowsState.findIndex(row => normalizeId(row?.id) === recordId);
  if (currentPosition < 0) return null;
  recordRowsState[currentPosition] = clone(saved);
  return clone(saved);
}

// Apply the one exact server receipt without submitting a duplicate Record or Event.
export function applyConfirmedProcedureCorrection(record, event) {
  const id = normalizeId(record?.id);
  const position = recordRowsState.findIndex(row => normalizeId(row?.id) === id);
  if (!id || position < 0 || normalizeId(event?.recordId) !== id || !event?.id) return null;
  recordRowsState[position] = clone(record);
  if (!eventRowsState.some(row => normalizeId(row?.id) === normalizeId(event.id))) eventRowsState.push(clone(event));
  return clone(recordRowsState[position]);
}

// The existing Core DELETE owns all Record and RecordEvent removal.
// Never enqueue a second delete after its exact authoritative receipt.
export function applyConfirmedRecordDeletion(id) {
  const recordId=normalizeId(id);
  const before=recordRowsState.find(item=>normalizeId(item?.id)===recordId);
  recordRowsState=recordRowsState.filter(item=>normalizeId(item?.id)!==recordId);
  eventRowsState=eventRowsState.filter(item=>normalizeId(item?.recordId)!==recordId);
  return clone(before||null);
}

export function deleteRecordRow(id) {
  const recordId = normalizeId(id);
  const index = recordRowsState.findIndex((item) => normalizeId(item?.id) === recordId);
  if (index < 0) return null;
  const [removed] = recordRowsState.splice(index, 1);
  void queueRecordDelete(recordId);
  return clone(removed);
}

export function getRecordEventRows(recordId = '') {
  const id = normalizeId(recordId);
  return eventRowsState
    .filter((row) => !id || normalizeId(row?.recordId) === id)
    .map((row) => clone(row));
}

export function insertRecordEventRow(row = null) {
  if (!row?.id || !row?.recordId) return null;
  if (eventRowsState.some((item) => normalizeId(item?.id) === normalizeId(row.id))) return null;
  const stored = clone(row);
  eventRowsState.push(stored);
  void queueRecordEventUpsert(stored, eventRowsState.length - 1);
  return clone(stored);
}

export function deleteRecordEventRows(recordId) {
  const id = normalizeId(recordId);
  if (!id) return 0;
  const next = eventRowsState.filter((row) => normalizeId(row?.recordId) !== id);
  const removed = eventRowsState.length - next.length;
  if (removed) {
    eventRowsState = next;
    void queueRecordEventsDelete(id);
  }
  return removed;
}
