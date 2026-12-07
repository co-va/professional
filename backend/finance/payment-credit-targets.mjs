import { localDateKey, termsActive } from '../../core/loyalty/deposit/term-window.js';

const key = (v) => String(v ?? '').trim();
const excluded = new Set(['bonus','referral']);

export function acceptsProgramPaymentCredit(program, businessDay) {
  const day = localDateKey(businessDay);
  const status = key(program?.status);
  return Boolean(day && key(program?.id) && key(program?.name) &&
    !program.depositId && !program.personKey && !program.person && !program.archivedAt &&
    (status === 'active' || !status) && termsActive(program, day));
}

// The command server supplies an authenticated catalogue for each registered
// handler. Browser data cannot register or authorize a financial operation.
// This is a read projection only; it performs no ledger writes.
export function paymentCreditTargets(businessDay, { registered = [], creditPersonalAccount } = {}) {
  const day = localDateKey(businessDay);
  if (!day) throw new RangeError('INVALID_BUSINESS_DAY');
  if (typeof creditPersonalAccount !== 'function') return [];
  const targets = [{ kind: 'personal-account', value: 'personal-account', label: 'Личный счёт' }];
  const emitted = new Set();
  for (const route of registered) {
    const type = key(route?.type).toLowerCase();
    if (!type || excluded.has(type) || typeof route?.creditExistingPayment !== 'function') continue;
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
