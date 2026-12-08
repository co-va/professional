import { termsActive } from '../../core/loyalty/deposit/term-window.js';

const key = (v) => String(v ?? '').trim();
const excluded = new Set(['bonus','referral']);
const calendarDay = value => {
  const day = key(value);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return '';
  const parsed = new Date(day+'T00:00:00Z');
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0,10) === day ? day : '';
};
const registeredForCredit = route => {
  const type = key(route?.type).toLowerCase();
  return Boolean(type && !excluded.has(type) && typeof route?.creditExistingPayment === 'function');
};

export function acceptsProgramPaymentCredit(program, businessDay) {
  const day = calendarDay(businessDay);
  const status = key(program?.status);
  return Boolean(day && key(program?.id) && key(program?.name) &&
    !program.depositId && !program.personKey && !program.person && !program.archivedAt &&
    (status === 'active' || !status) && termsActive(program, day));
}

// The command server supplies an authenticated catalogue for each registered
// handler. Browser data cannot register or authorize a financial operation.
// This is a read projection only; it performs no ledger writes.
export function paymentCreditTargets(businessDay, { registered = [], creditPersonalAccount } = {}) {
  const day = calendarDay(businessDay);
  if (!day) throw new RangeError('INVALID_BUSINESS_DAY');
  if (typeof creditPersonalAccount !== 'function') return [];
  const targets = [{ kind: 'personal-account', value: 'personal-account', label: 'Личный счёт' }];
  const emitted = new Set();
  for (const route of registered) {
    const type = key(route?.type).toLowerCase();
    if (!registeredForCredit(route)) continue;
    for (const program of Array.isArray(route.programs) ? route.programs : []) {
      if (!acceptsProgramPaymentCredit(program, day)) continue;
      if (route.isAvailable && route.isAvailable(program, day) !== true) continue;
      const programId = key(program.id);
      const value = 'program:'+encodeURIComponent(type)+':'+encodeURIComponent(programId);
      if (emitted.has(value)) continue;
      emitted.add(value);
      targets.push({ kind: 'program', type, programId, value, label: key(program.name) });
    }
  }
  return targets;
}

// Fetch through the current authorized catalogue on each open or recheck.
export async function readPaymentCreditTargets(businessDay, { registered = [], creditPersonalAccount } = {}) {
  if (!calendarDay(businessDay)) throw new RangeError('INVALID_BUSINESS_DAY');
  if (typeof creditPersonalAccount !== 'function') return [];
  const active = registered.filter(registeredForCredit);
  const loaded = await Promise.all(active.map(async route => {
    if (typeof route.readPrograms !== 'function') throw new TypeError('PROGRAM_CATALOG_UNAVAILABLE');
    return { ...route, programs: await route.readPrograms() };
  }));
  return paymentCreditTargets(businessDay, { registered: loaded, creditPersonalAccount });
}
