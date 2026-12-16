import { Buffer } from 'node:buffer';

const TYPES = { pdf: 'application/pdf', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' };
const json = (res, status, message) => {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.writeHead(status).end(JSON.stringify({ message }));
};

export function createOrderExportHandler({ coreOrigin = process.env.PROFESSIONAL_CORE_ORIGIN || 'https://api.va-tools.ru', fetchImpl = fetch, renderOrder } = {}) {
  const origin = new URL(coreOrigin);
  if (origin.username || origin.password || origin.pathname !== '/' || origin.search || origin.hash ||
      (origin.protocol !== 'https:' && !(origin.protocol === 'http:' && ['localhost','127.0.0.1'].includes(origin.hostname)))) {
    throw new Error('Invalid Core origin');
  }
  return async function handleOrderExport(req, res) {
    const requestUrl=new URL(req.url||'/',origin);
    const match = /^\/inventory\/orders\/([^/?#]+)\/export\/([^/?#]+)$/.exec(requestUrl.pathname);
    if (!match) return false;
    if (req.method !== 'GET') {
      res.setHeader('Allow', 'GET');
      json(res, 405, 'Метод не поддерживается.');
      return true;
    }
    const authorization = req.headers.authorization;
    if (typeof authorization !== 'string' || !/^Bearer [^\s]+$/.test(authorization)) {
      json(res, 401, 'Требуется авторизация.');
      return true;
    }
    let orderId;
    try { orderId = decodeURIComponent(match[1]); } catch { orderId = ''; }
    const format = match[2];
    if (!orderId || orderId.length > 200 || /[\x00-\x1f/\\]/.test(orderId) || !Object.hasOwn(TYPES, format)) {
      json(res, 400, 'Некорректный заказ или формат: PDF или Excel.');
      return true;
    }
    try {
      // Core verifies the actual user's token and tenant before reading any order.
      const readUrl=new URL('/inventory/orders/' + encodeURIComponent(orderId) + '/export-data', origin);
      if(requestUrl.searchParams.has('stage')){
        const stages=requestUrl.searchParams.getAll('stage');
        if(stages.length!==1||!/^(0|[1-9]\d{0,9})$/.test(stages[0])||Number(stages[0])>2147483647){
          json(res,400,'Некорректный список заказа.');
          return true;
        }
        readUrl.searchParams.set('stage',stages[0]);
      }
      const upstream = await fetchImpl(readUrl, {
        method: 'GET', headers: { authorization, accept: 'application/json' },
        redirect: 'error', signal: AbortSignal.timeout(20000), cache: 'no-store',
      });
      if (!upstream.ok) {
        const denied = [401,403,404].includes(upstream.status);
        if (upstream.body) await upstream.body.cancel().catch(() => {});
        json(res, denied ? upstream.status : 502, denied ? 'Заказ недоступен.' : 'Не удалось получить данные заказа.');
        return true;
      }
      const order = await upstream.json();
      if (order?.orderId !== orderId || !Array.isArray(order.lines) || !Number.isFinite(Date.parse(order.createdAt)) ||
          order.lines.some(line => !line || typeof line.article !== 'string' || typeof line.name !== 'string' ||
            typeof line.packages !== 'number' || !Number.isFinite(line.packages))) {
        json(res, 502, 'Некорректные данные заказа.');
        return true;
      }
      const render = renderOrder || (await import('./order-export.mjs'))[format === 'xlsx' ? 'excel' : 'pdf'];
      const bytes = await (renderOrder ? render(order, format) : render(order));
      if (!Buffer.isBuffer(bytes) || !bytes.length) throw new Error('Empty export');
      const label = typeof order.displayNumber==='string'&&/^\d+(?:-\d{2,}){0,2}$/.test(order.displayNumber)
        ?order.displayNumber:orderId.replaceAll('-', '').slice(0, 12).toUpperCase().replace(/[^A-Z0-9_]/g, '_');
      res.setHeader('Content-Type', TYPES[format]);
      res.setHeader('Content-Disposition', 'attachment; filename="zakaz_' + label + '.' + format + '"');
      res.setHeader('Cache-Control', 'private, no-store');
      res.writeHead(200).end(bytes);
    } catch (error) {
      json(res, error?.name === 'TimeoutError' ? 504 : 502, 'Не удалось подготовить файл заказа.');
    }
    return true;
  };
}
