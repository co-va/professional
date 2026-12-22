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
  return payload(await apiRequest(`/notifications/routing/${encodeURIComponent(NOTIFICATION_DELIVERY_POLICY_TYPE)}`));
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

  return payload(await apiRequest(`/notifications/routing/${encodeURIComponent(eventType)}`, {
    method: 'PUT',
    body: JSON.stringify(body),
  }));
}

export async function setNotificationEnabled(eventType, enabled) {
  return saveNotificationRouting(eventType, { enabled });
}

export async function setAllNotificationsEnabled(enabled) {
  return payload(await apiRequest('/notifications/routing', {
    method: 'PUT',
    body: JSON.stringify({ enabled: Boolean(enabled) }),
  }));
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
