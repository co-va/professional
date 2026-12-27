import { API_BASE,isProfessionalPreviewHost } from './environment.js';

const TOKEN_KEY = 'va-tools.auth.token';
const SESSION_CHECK_TIMEOUT_MS = 12000;
const JOURNAL_BOOTSTRAP_TIMEOUT_MS = 12000;
const DEFAULT_READ_TIMEOUT_MS = 12000;
const OPTIONAL_STARTUP_READ_TIMEOUT_MS = 8000;
const LOGIN_TIMEOUT_MS = 12000;

export function getAuthToken() {
  return localStorage.getItem(TOKEN_KEY) || '';
}

export function setAuthToken(token) {
  const value = String(token || '').trim();
  if (!value) {
    localStorage.removeItem(TOKEN_KEY);
    return;
  }
  localStorage.setItem(TOKEN_KEY, value);
}

export function clearAuthToken() {
  localStorage.removeItem(TOKEN_KEY);
}

function timeoutValue(value, fallback) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function defaultReadTimeout(path) {
  if (path === '/business-state/journal-bootstrap') return JOURNAL_BOOTSTRAP_TIMEOUT_MS;
  if (path === '/profile' || path === '/finance') return OPTIONAL_STARTUP_READ_TIMEOUT_MS;
  return DEFAULT_READ_TIMEOUT_MS;
}

// Staging Preview can intermittently return an upstream 5xx. Keep the
// saved session and retry only the two affected idempotent GET requests,
// under the original request deadline. Never retry financial mutations.
function shouldRetryPreviewRead(path, method) {
  return typeof location !== 'undefined'
    && isProfessionalPreviewHost(location.hostname)
    && API_BASE === '/api'
    && method === 'GET'
    && (path === '/auth/me' || path === '/loyalty/personal-accounts');
}

async function fetchPreviewRead(url, options) {
  const retryable = new Set([500, 502, 503, 504]);
  for (let attempt = 0; ; attempt += 1) {
    const response = await fetch(url, { ...options, cache: 'no-store' });
    if (attempt >= 2 || !retryable.has(response.status) || options.signal?.aborted) return response;
    if (response.body) void response.body.cancel().catch(() => {});
    await new Promise(resolve => setTimeout(resolve, 250 * (attempt + 1)));
    if (options.signal?.aborted) throw options.signal.reason || new DOMException('Aborted', 'AbortError');
  }
}

export async function apiRequest(path, options = {}) {
  const token = getAuthToken();
  const { timeoutMs, ...requestOptions } = options;
  const headers = new Headers(requestOptions.headers || {});
  const multipart = typeof FormData !== 'undefined' && options.body instanceof FormData;
  if (token) headers.set('Authorization', `Bearer ${token}`);
  if (requestOptions.body != null && !multipart && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');

  const url = `${API_BASE}${path}`;
  const method = String(requestOptions.method || 'GET').toUpperCase();
  const request = (opts) => shouldRetryPreviewRead(path, method)
    ? fetchPreviewRead(url, opts)
    : fetch(url, opts);
  if (requestOptions.signal) return request({ ...requestOptions, headers });

  const shouldBound = timeoutMs != null || method === 'GET' || method === 'HEAD';
  if (!shouldBound) return request({ ...requestOptions, headers });

  const controller = new AbortController();
  const timer = globalThis.setTimeout(() => controller.abort(), timeoutValue(timeoutMs, defaultReadTimeout(path)));
  try {
    return await request({ ...requestOptions, headers, signal: controller.signal });
  } finally {
    globalThis.clearTimeout(timer);
  }
}

export async function login(identifier, password) {
  const controller = new AbortController();
  const timer = globalThis.setTimeout(() => controller.abort(), LOGIN_TIMEOUT_MS);
  let response;
  try {
    response = await fetch(`${API_BASE}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier, password }),
      signal: controller.signal,
    });
  } catch (error) {
    if (error?.name === 'AbortError') throw new Error('Сервер входа не ответил за 12 секунд');
    throw new Error('Не удалось связаться с сервером входа');
  } finally {
    globalThis.clearTimeout(timer);
  }

  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    // Non-JSON HTTP errors (e.g. a reverse proxy's 502 page) are not bad passwords.
    if (response.status >= 500) {
      throw new Error(`Сервер входа временно недоступен (HTTP ${response.status})`);
    }
    const serverMessage = Array.isArray(payload?.message)
      ? payload.message.filter((item) => typeof item === 'string').join('; ')
      : typeof payload?.message === 'string' ? payload.message.trim() : '';
    if (serverMessage) throw new Error(serverMessage);
    if (response.status === 401) throw new Error('Вход не подтверждён. Проверьте телефон, email и пароль');
    if (response.status === 429) throw new Error('Слишком много запросов на вход. Повторите позже');
    throw new Error(`Сервер отклонил вход (HTTP ${response.status})`);
  }
  if (!payload || typeof payload.accessToken !== 'string' || !payload.accessToken) {
    throw new Error('Сервер входа вернул неполный ответ');
  }

  setAuthToken(payload.accessToken);
  return payload;
}

export async function requestPasswordReset(identifier) {
  const response = await apiRequest('/auth/password-reset/request', {
    method: 'POST',
    body: JSON.stringify({ identifier, email: identifier, surface: 'app' }),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload?.message || 'Не удалось отправить ссылку восстановления');
  return payload;
}

export async function getCurrentAccount() {
  const token = getAuthToken();
  if (!token) return null;

  const controller = new AbortController();
  const timer = globalThis.setTimeout(() => controller.abort(), SESSION_CHECK_TIMEOUT_MS);
  let response;
  try {
    response = await apiRequest('/auth/me', { signal: controller.signal });
  } catch (error) {
    if (error?.name === 'AbortError') throw new Error('Сервер не ответил вовремя');
    throw error;
  } finally {
    globalThis.clearTimeout(timer);
  }

  if (response.status === 401) {
    clearAuthToken();
    return null;
  }

  if (!response.ok) {
    throw new Error(`Не удалось проверить вход (HTTP ${response.status})`);
  }

  return response.json();
}

export async function changePassword(currentPassword, newPassword) {
  const response = await apiRequest('/auth/password', {
    method: 'PUT',
    body: JSON.stringify({ currentPassword, newPassword }),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload?.message || 'Не удалось изменить пароль');
  return payload;
}

export function logout() {
  clearAuthToken();
  window.dispatchEvent(new CustomEvent('professional:auth-logout'));
}

// Common transport decoding only; each domain retains its own validation and persistence.
export async function apiResponseJson(response, fallback) {
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload?.message || fallback);
  return payload;
}
