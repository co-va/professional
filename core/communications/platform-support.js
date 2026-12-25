import { apiRequest, apiResponseJson as jsonResponse, getAuthToken } from '../auth.js';

const path = '/platform-support';
let summaryRequest;

function supportMessage(row) {
  return row && typeof row.id === 'string' && row.id.trim()
    && row.conversationId === 'support'
    && ['inbound', 'outbound', 'system'].includes(row.direction)
    && typeof row.body === 'string'
    && Array.isArray(row.attachments)
    && Number.isFinite(Date.parse(row.createdAt));
}

// Empty support is a valid, non-mutating summary. A 404 is an older server,
// not proof that the authenticated account has no messages.
export async function getPlatformSupportSummary() {
  const token = getAuthToken();
  if (!token) throw new Error('Войдите в Кабинет');
  if (summaryRequest?.token === token) return summaryRequest.promise;
  const promise = (async () => {
    const response = await apiRequest(path);
    if (response.status === 404) return null;
    const value = await jsonResponse(response, 'Не удалось открыть поддержку');
    if (value?.id !== 'support' || !Number.isInteger(value.unreadCount) || value.unreadCount < 0) {
      throw new Error('Сервер не подтвердил канал поддержки');
    }
    return value;
  })();
  summaryRequest = { token, promise };
  try { return await promise; }
  finally { if (summaryRequest?.promise === promise) summaryRequest = null; }
}

export async function getPlatformSupportMessages({ q = '', limit = 300 } = {}) {
  const params = new URLSearchParams({ limit: String(limit) });
  if (q) params.set('q', String(q).trim());
  const rows = await jsonResponse(await apiRequest(`${path}/messages?${params}`), 'Не удалось загрузить переписку с поддержкой');
  if (!Array.isArray(rows) || !rows.every(supportMessage)) throw new Error('Сервер не подтвердил переписку с поддержкой');
  return rows;
}

export async function sendPlatformSupportMessage({ body, attachments = [], clientMessageId } = {}) {
  const row = await jsonResponse(await apiRequest(`${path}/messages`, {
    method: 'POST',
    body: JSON.stringify({ body, attachments, clientMessageId }),
  }), 'Не удалось отправить сообщение в поддержку');
  if (!supportMessage(row) || row.direction !== 'inbound') throw new Error('Сервер не подтвердил отправку сообщения');
  return row;
}

export async function markPlatformSupportRead(messageIds) {
  const ids = [...new Set(messageIds.filter(id => typeof id === 'string' && id.trim()))];
  if (!ids.length) return null;
  const result = await jsonResponse(await apiRequest(`${path}/read`, {
    method: 'POST',
    body: JSON.stringify({ messageIds: ids }),
  }), 'Не удалось отметить сообщения поддержки');
  if (!Number.isInteger(result?.unreadCount) || result.unreadCount < 0) throw new Error('Сервер не подтвердил прочтение');
  return result;
}
