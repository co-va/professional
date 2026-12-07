import {createRecordConsumptionHandler} from './inventory/record-consumption-route.mjs';
import {createRecordStockStore} from './inventory/record-stock-store.mjs';
import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';
import { createOrderExportHandler } from './inventory/order-export-route.mjs';
import { createStockAnalyticsHandler } from './inventory/stock-analytics.mjs';

// Professional-owned process, separate from the public web root and Core.
// Listen only on loopback; a future approved API cutover must explicitly route
// requests to authenticated domain handlers. Read-only domain operations are explicitly registered.
export function createProfessionalBackend(options = {}) {
  const recordStockStore=options.recordStockStore??createRecordStockStore();
  const stockCutover=Boolean(recordStockStore)&&(options.stockCutover??process.env.PROFESSIONAL_RECORD_STOCK_ENABLED==='1');
  const handleRecordStock=createRecordConsumptionHandler({recordStockStore});
  const handleOrderExport = createOrderExportHandler(options);
  const handleStockAnalytics = createStockAnalyticsHandler(options);
  const server = createServer({ requestTimeout: 30_000, headersTimeout: 10_000 }, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if(req.url==='/inventory/record-stock-mode.js'){
      if(!['GET','HEAD'].includes(req.method)){res.setHeader('Allow','GET, HEAD');res.writeHead(405).end();return;}
      res.setHeader('Content-Type','application/javascript; charset=utf-8');
      res.writeHead(200).end(req.method==='HEAD'?undefined:'globalThis.__PROFESSIONAL_RECORD_STOCK__ = '+JSON.stringify(stockCutover)+';\n');
      return;
    }
    if (await handleRecordStock(req,res)) return;
    if (await handleStockAnalytics(req, res)) return;
    if (await handleOrderExport(req, res)) return;
    if (req.url !== '/health') {
      res.writeHead(404).end(JSON.stringify({ error: 'not_found' }));
      return;
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.setHeader('Allow', 'GET, HEAD');
      res.writeHead(405).end(JSON.stringify({ error: 'method_not_allowed' }));
      return;
    }
    res.writeHead(200).end(req.method === 'HEAD' ? undefined : JSON.stringify({ service: 'professional', status: 'ok' }));
  });
  return server;
}

export async function startProfessionalBackend({ port = 3100, ...options } = {}) {
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new RangeError('Invalid backend port');
  const server = createProfessionalBackend(options);
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => {
      server.removeListener('error', reject);
      resolve();
    });
  });
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const server = await startProfessionalBackend({ port: Number(process.env.PROFESSIONAL_BACKEND_PORT ?? '3100') });
  console.log(`Professional backend listening on 127.0.0.1:${server.address().port}`);
  function shutdown() {
    server.close(err => { process.exitCode = err ? 1 : 0; });
    server.closeIdleConnections();
  }
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
}
