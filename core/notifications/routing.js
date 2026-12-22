import { apiRequest } from '../auth.js';

export const NOTIFICATION_DELIVERY_POLICY_TYPE = '__delivery__';

async function payload(response) {
  const value = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(value?.message || 'Не удалось сохранить настройки уведомлений');
  return value;
}

export async function getNotificationCatalog() {
  return payload(await apiRequest('/notifications/catalog'));
}

export async function getNotificationRouting() {
  return payload(await apiRequest('/notifications/routing'));
}

export async function getNotificationDeliveryRouting() {
  const saved = await payload(await apiRequest(`/notifications/routing/${encodeURIComponent(NOTIFICATION_DELIVERY_POLICY_TYPE)}`));
  if (saved?.eventType !== NOTIFICATION_DELIVERY_POLICY_TYPE
      || !['always','fallback'].includes(saved.mode)
      || !Array.isArray(saved.channels) || saved.channels[0] !== 'PUSH'
      || new Set(saved.channels).size !== saved.channels.length
      || !saved.channels.every(channel=>['PUSH','EMAIL','TELEGRAM'].includes(channel)))
    throw new Error('Не удалось загрузить сохранённые настройки доставки.');
  return saved;
}

export function validateNotificationRouting(catalog,routing) {
  if (!Array.isArray(catalog) || !catalog.length || !Array.isArray(routing))
    throw new Error('Не удалось загрузить сохранённые настройки уведомлений.');
  const types = catalog.map(row=>row?.type);
  if (types.some(type=>typeof type!=='string'||!type) || new Set(types).size!==types.length
      || types.some(type=>{
        const rows=routing.filter(row=>row?.eventType===type);
        return rows.length!==1 || typeof rows[0].enabled!=='boolean';
      }))
    throw new Error('Не удалось загрузить сохранённые настройки уведомлений.');
  return routing;
}

export async function saveNotificationRouting(eventType, input = {}) {
  const body = {};
  if (input.enabled !== undefined) body.enabled = Boolean(input.enabled);
  if (input.mode !== undefined) body.mode = input.mode;
  if (input.channels !== undefined) {
    body.channels = [...new Set((Array.isArray(input.channels) ? input.channels : [])
      .map((value) => String(value || '').trim().toUpperCase())
      .filter((value) => ['PUSH', 'TELEGRAM', 'EMAIL'].includes(value)))];
  }
  if (input.titleTemplate !== undefined) body.titleTemplate = input.titleTemplate;
  if (input.bodyTemplate !== undefined) body.bodyTemplate = input.bodyTemplate;
  if (input.reminderMinutes !== undefined) body.reminderMinutes = input.reminderMinutes;
  if (input.delayMinutes !== undefined) body.delayMinutes = input.delayMinutes;

  const saved = await payload(await apiRequest(`/notifications/routing/${encodeURIComponent(eventType)}`, {
    method: 'PUT',
    body: JSON.stringify(body),
  }));
  const sameArray = (actual, expected) => Array.isArray(actual) && Array.isArray(expected)
    && actual.length === expected.length && actual.every((value,index) => value === expected[index]);
  const equalReminders = (actual, expected) => Array.isArray(actual) && Array.isArray(expected)
    && sameArray([...actual].sort((a,b)=>a-b), [...expected].sort((a,b)=>a-b));
  const expectedChannels = eventType === NOTIFICATION_DELIVERY_POLICY_TYPE && Array.isArray(body.channels)
    ? ['PUSH',...body.channels.filter(channel=>channel!=='PUSH')] : body.channels;
  if (saved?.eventType !== eventType
      || (Object.hasOwn(body,'enabled') && saved.enabled !== body.enabled)
      || (Object.hasOwn(body,'mode') && saved.mode !== String(body.mode).trim().toLowerCase())
      || (Object.hasOwn(body,'channels') && !sameArray(saved.channels, expectedChannels))
      || (Object.hasOwn(body,'titleTemplate') && saved.titleTemplate !== String(body.titleTemplate).trim())
      || (Object.hasOwn(body,'bodyTemplate') && saved.bodyTemplate !== String(body.bodyTemplate).trim())
      || (Object.hasOwn(body,'reminderMinutes') && !equalReminders(saved.reminderMinutes, body.reminderMinutes))
      || (Object.hasOwn(body,'delayMinutes') && saved.delayMinutes !== body.delayMinutes))
    throw new Error('Сервер не подтвердил сохранение настроек уведомления.');
  return saved;
}

export async function setNotificationEnabled(eventType, enabled) {
  return saveNotificationRouting(eventType, { enabled });
}

export async function setAllNotificationsEnabled(enabled, eventTypes = []) {
  const saved = await payload(await apiRequest('/notifications/routing', {
    method: 'PUT',
    body: JSON.stringify({ enabled: Boolean(enabled) }),
  }));
  if (!Array.isArray(saved) || !saved.length || saved.some(row=>row?.enabled!==Boolean(enabled))
      || eventTypes.some(type=>!saved.some(row=>row.eventType===type)))
    throw new Error('Сервер не подтвердил сохранение настроек уведомлений.');
  return saved;
}

export async function saveNotificationDeliveryRouting(input = {}) {
  return saveNotificationRouting(NOTIFICATION_DELIVERY_POLICY_TYPE, input);
}

export async function getNotificationDeliveryLog({limit = 50, cursor = '', q = '', channel = '', status = '', sort = 'newest', client='', eventType='', dateFrom='', dateTo=''} = {}) {
  const params = new URLSearchParams({limit: String(limit)});
  for (const [key, value] of Object.entries({cursor, q, channel, status, client, eventType, dateFrom, dateTo, sort:sort==='oldest' ? sort : ''})) if (value) params.set(key, value);
  const response = await apiRequest('/notifications/delivery-log?' + params.toString());
  if (!response.ok) throw Object.assign(new Error('Не удалось загрузить журнал уведомлений'), { status:response.status });
  return payload(response);
}
