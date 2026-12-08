const pathFor = id => '/internal/professional/payment-credits/'+encodeURIComponent(id);

// Never infer this origin from the normal /api proxy. Local test installs may
// use loopback; a remote bridge must use TLS and cannot be the public live API.
export function createCoreReceiptCreditStore({
  origin: value = process.env.INTERNAL_PAYMENT_CREDIT_ORIGIN,
  key = process.env.INTERNAL_PAYMENT_CREDIT_KEY,
  fetchImpl = fetch,
} = {}) {
  if (!value || typeof key !== 'string' || key.length < 32) return undefined;
  const origin = new URL(value);
  if (origin.username || origin.password || origin.pathname!=='/' || origin.search || origin.hash ||
      ['api.va-tools.ru','prof.va-tools.ru'].includes(origin.hostname.toLowerCase().replace(/\.$/,'')) ||
      !(origin.protocol==='https:' || origin.protocol==='http:' && ['localhost','127.0.0.1','[::1]'].includes(origin.hostname)))
    throw new Error('INVALID_RECEIPT_CREDIT_ORIGIN');
  async function send(method, {authorization,operationId,plan,expectedProgramRevisionAt}) {
    const response = await fetchImpl(new URL(pathFor(operationId),origin), {
      method, redirect:'error', signal:AbortSignal.timeout(12000), cache:'no-store',
      headers:{authorization,'x-professional-credit-key':key,accept:'application/json',
        ...(method==='POST'?{'content-type':'application/json'}:{})},
      ...(method==='POST'?{body:JSON.stringify({plan,expectedProgramRevisionAt})}:{}),
    });
    if (!response.ok) throw Object.assign(new Error('CORE_CREDIT_REJECTED'),{status:response.status});
    return response.json();
  }
  return {read: values=>send('GET',values), commit:values=>send('POST',values)};
}
