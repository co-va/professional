import { localDateKey as dateKey } from './time/index.js';
const CONTEXT_PREFIX = 'professional:workplace-context';

function contextKey(scope = '') {
  const value = String(scope || '').trim();
  return value ? `${CONTEXT_PREFIX}:${value}` : CONTEXT_PREFIX;
}

function readContext(scope = '') {
  try {
    const value = JSON.parse(localStorage.getItem(contextKey(scope)) || '{}');
    return value && typeof value === 'object' ? value : {};
  } catch {
    return {};
  }
}

function writeContext(scope, value) {
  localStorage.setItem(contextKey(scope), JSON.stringify(value || {}));
}


export function getWorkplaceContext(workplaces = [], { scope = '' } = {}) {
  const items = Array.isArray(workplaces) ? workplaces : [];
  const context = readContext(scope);
  const first = items[0]?.key || '';
  const workplaceId = items.some((item) => item.key === context.workplaceId) ? context.workplaceId : first;
  const parsedDate = typeof context.date === 'string' ? new Date(`${context.date}T00:00:00`) : null;
  const date = parsedDate && !Number.isNaN(parsedDate.getTime()) ? parsedDate : new Date();
  const result = { workplaceId, date };
  if (Array.isArray(context.visibleWorkplaceIds)) {
    const known = new Set(items.map(item=>String(item?.key || '')));
    const visible = context.visibleWorkplaceIds.filter(id=>typeof id==='string' && known.has(id));
    // Ignore stale IDs if the catalog belongs to a different profile.
    if (!context.visibleWorkplaceIds.length || visible.length) result.visibleWorkplaceIds = visible;
  }
  return result;
}

export function setWorkplaceContext({ workplaceId, date, visibleWorkplaceIds, scope = '' } = {}) {
  const next = { ...readContext(scope) };
  if (workplaceId !== undefined) next.workplaceId = String(workplaceId || '');
  if (Array.isArray(visibleWorkplaceIds)) next.visibleWorkplaceIds = [...new Set(visibleWorkplaceIds.filter(id=>typeof id==='string' && id))];
  if (date instanceof Date && !Number.isNaN(date.getTime())) next.date = dateKey(date);
  writeContext(scope, next);
  return next;
}
