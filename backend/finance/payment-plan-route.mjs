import { planPaymentFunding, planPaymentRefund } from './payment-funding-plan.mjs';

// This route has no tenant lookup or writes. Core supplies throwaway references
// and monetary facts, never account IDs, names, records, or credentials.
const ROOT = '/finance/payment-plan';
const reference = /^[wd][0-9]{1,6}$/;
const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const amount = value => value == null || typeof value === 'number' && Number.isFinite(value) ||
  typeof value === 'string' && value.length <= 48 && /^\s*[+-]?(?:\d+(?:[.,]\d*)?|[.,]\d+)(?:[eE][+-]?\d+)?\s*$|^\s*$/.test(value);
const optionalBoolean = value => value == null || typeof value === 'boolean';
const shape = (value, rules) => isRecord(value) &&
  Object.keys(value).every(key => Object.hasOwn(rules, key) && rules[key](value[key]));
const optionalList = rule => value => value == null ||
  Array.isArray(value) && value.length <= 5000 && value.every(rule);
const allocation = shapeValue => shape(shapeValue, { walletId: value => typeof value === 'string' && reference.test(value), amount });
const deposit = shapeValue => shape(shapeValue, {
  depositId: value => typeof value === 'string' && reference.test(value), amount, principalAmount: amount, benefitAmount: amount,
});
const paidFacts = {
  serviceAmount: amount, tips: amount, depositAllocations: optionalList(deposit),
  personalAccountAmount: amount,
};
const refundFacts = { ...paidFacts, personalAccountRestored: amount };
const inputs = {
  funding: {
    ...paidFacts, allocations: optionalList(allocation), hasAccountOwner: optionalBoolean,
  },
  refund: {
    payment: value => shape(value, paidFacts), priorRefunds: optionalList(value => shape(value, refundFacts)),
    amount, hasRefundWallet: optionalBoolean,
  },
};
const planners = { funding: planPaymentFunding, refund: planPaymentRefund };

export function createPaymentPlanHandler() {
  return async (req, res) => {
    if (req.url !== ROOT) return false;
    const send = (status, data) => {
      res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }).end(JSON.stringify(data));
      return true;
    };
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'POST');
      return send(405, { message: 'Метод не поддерживается.' });
    }
    const invalid = 'Некорректный запрос расчёта оплаты.';
    if (!/^application\/json(?:;|$)/i.test(req.headers['content-type'] ?? '')) {
      return send(400, { message: invalid });
    }
    let input;
    try {
      const chunks = [];
      let size = 0;
      for await (const chunk of req) {
        size += chunk.length;
        if (size > 1_000_000) {
          req.resume();
          return send(413, { message: 'Расчёт оплаты слишком большой.' });
        }
        chunks.push(chunk);
      }
      input = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      if (!shape(input, { intent: value => typeof value === 'string' && Object.hasOwn(planners, value),
        revision: value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value), facts: isRecord }) ||
        !Object.hasOwn(planners, input.intent) || !/^[a-f0-9]{64}$/.test(input.revision) ||
        !shape(input.facts, inputs[input.intent])) return send(400, { message: invalid });
    } catch {
      return send(400, { message: invalid });
    }
    try {
      return send(200, { revision: input.revision, plan: planners[input.intent](input.facts) });
    } catch (error) {
      return send(400, { message: error instanceof Error ? error.message : invalid });
    }
  };
}
