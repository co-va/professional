import { paymentCreditTargets } from './payment-credit-targets.mjs';
import { preparePaymentCredit, acceptedCashReceipt } from './payment-credit-command.mjs';

const path = /^\/finance\/payment-credits\/([\w-]{1,160})$/;
const choiceKeys = new Set(['requestId', 'destination']);
const safeId = /^[a-zA-Z0-9][a-zA-Z0-9_-]{9,127}$/;
const reply = (res, status, value) => {
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.writeHead(status).end(JSON.stringify(value));
  return true;
};

async function readChoice(req) {
  if (!/^application\/json(?:;|$)/i.test(req.headers['content-type'] ?? '')) throw new Error('INVALID_CHOICE');
  let length = 0;
  const chunks = [];
  for await (const chunk of req) {
    length += chunk.length;
    if (length > 4096) throw new Error('INVALID_CHOICE');
    chunks.push(chunk);
  }
  let value;
  try { value = JSON.parse(Buffer.concat(chunks).toString('utf8')); }
  catch { throw new Error('INVALID_CHOICE'); }
  if (!value || Array.isArray(value) || typeof value !== 'object' ||
      Object.keys(value).some(key => !choiceKeys.has(key)) ||
      typeof value.requestId !== 'string' || !safeId.test(value.requestId) ||
      typeof value.destination !== 'string' || value.destination.length > 200)
    throw new Error('INVALID_CHOICE');
  return value;
}

// No fallback to live Core, no placeholder choices. Not registered unless the
// host explicitly supplies an authenticated storage adapter. The adapter verifies
// the user's bearer token and entitlement for each read/commit. Its commit must
// validate the receipt/target revisions again inside the database transaction.
export function createPaymentCreditHandler({ paymentCreditStore: store } = {}) {
  const available = store && typeof store.read === 'function' && typeof store.commit === 'function';
  const commit = available ? store.commit.bind(store) : null;
  return async function handlePaymentCredit(req, res) {
    const match = path.exec(req.url || '');
    if (!match || !available) return false;
    if (!['GET','POST'].includes(req.method)) {
      res.setHeader('Allow', 'GET, POST');
      return reply(res,405,{code:'METHOD_NOT_ALLOWED'});
    }
    const authorization = req.headers.authorization;
    if (typeof authorization !== 'string' || !/^Bearer [^\s]+$/.test(authorization))
      return reply(res,401,{code:'UNAUTHORIZED'});
    const operationId = match[1];
    try {
      const choice = req.method === 'POST' ? await readChoice(req) : null;
      const snapshot = await store.read({ authorization, operationId, requestId:choice?.requestId });
      if (!snapshot) return reply(res,404,{code:'RECEIPT_NOT_AVAILABLE'});

      // A retry after a committed transfer no longer has a service receipt to
      // plan. Only acknowledge the exact request and target returned by storage.
      if (snapshot.applied) {
        const applied = snapshot.applied;
        if (choice && applied.requestId === choice.requestId && applied.destination === choice.destination &&
            applied.operationId === operationId)
          return reply(res,200,{operationId,replayed:true});
        return reply(res,409,{code:'RECEIPT_ALREADY_CREDITED'});
      }
      if (snapshot.receipt?.id !== operationId) return reply(res,404,{code:'RECEIPT_NOT_AVAILABLE'});
      acceptedCashReceipt(snapshot);
      if (snapshot.capabilities?.creditExistingReceipt !== true)
        return reply(res,404,{code:'CREDIT_NOT_AVAILABLE'});
      const targets = paymentCreditTargets(snapshot.businessDay, {
        creditPersonalAccount:commit,
        registered:[{ type:'deposit', programs:snapshot.programs, creditExistingPayment:commit }],
      });
      if (!choice) return reply(res,200,{operationId,targets});
      if (!targets.some(target => target.value === choice.destination))
        return reply(res,409,{code:'DESTINATION_NOT_AVAILABLE'});
      const plan = preparePaymentCredit(snapshot, choice);
      const program = plan.destination.kind === 'deposit-program'
        ? snapshot.programs.find(row => row.id === plan.destination.programId) : null;
      if (program && (typeof program.revisionAt !== 'string' || !Number.isFinite(Date.parse(program.revisionAt))))
        return reply(res,409,{code:'DESTINATION_NOT_AVAILABLE'});
      const result = await commit({ authorization, operationId, plan, expectedProgramRevisionAt:program?.revisionAt });
      if (!result || result.operationId !== operationId) return reply(res,502,{code:'CREDIT_RESULT_UNAVAILABLE'});
      return reply(res,200,{operationId,replayed:result.replayed === true});
    } catch (e) {
      const http = e?.status;
      if ([401,403,404].includes(http)) return reply(res,http,{code:'RECEIPT_NOT_AVAILABLE'});
      if (e?.message === 'INVALID_CHOICE') return reply(res,400,{code:'INVALID_CHOICE'});
      if (http === 409 || ['RECEIPT_NOT_AVAILABLE','RECEIPT_HAS_DEPENDENCIES','CASH_FACTS_MISSING','CASH_FACTS_MISMATCH',
        'PROGRAM_NOT_AVAILABLE','OVER_DEPOSIT_NOMINAL'].includes(e?.message))
        return reply(res,409,{code:'CREDIT_CONFLICT'});
      return reply(res,502,{code:'CREDIT_UNAVAILABLE'});
    }
  };
}
