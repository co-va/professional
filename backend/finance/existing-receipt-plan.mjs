import { acceptsProgramPaymentCredit } from './payment-credit-targets.mjs';
import { depositFundingProgress } from '../../core/loyalty/deposit/funding-progress.js';

// Core provides only anonymous program references and verified cash facts.
// Professional decides which destinations can accept this existing receipt.
export function planReceiptDestinations({ amount, businessDay, eligible, programs }) {
  const funded = Number(amount);
  if (eligible !== true || !Number.isFinite(funded) || funded <= 0 ||
      !/^\d{4}-\d{2}-\d{2}$/.test(businessDay || '') ||
      !Number.isFinite(Date.parse(businessDay)) ||
      new Date(businessDay).toISOString().slice(0,10) !== businessDay)
    return { personalAccount: false, programRefs: [] };
  const programRefs = [];
  for (const program of programs || []) {
    const terms = { ...program, id: program.ref, name: program.ref };
    if (!acceptsProgramPaymentCredit(terms,businessDay)) continue;
    const funding = depositFundingProgress({ terms, fundedAmount: funded });
    if (!funding.fixed || Math.round(funded*100) <= Math.round(funding.nominal*100))
      programRefs.push(program.ref);
  }
  return { personalAccount: true, programRefs };
}
