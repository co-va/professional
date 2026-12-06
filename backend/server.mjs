import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';
import { createOrderExportHandler } from './inventory/order-export-route.mjs';
import { createStockCardHandler } from './inventory/warehouse-unit-service.mjs';
import { createPurchaseHistoryHandler } from './inventory/purchase-history-route.mjs';
import { createPurchaseHistoryStore } from './inventory/purchase-history-store.mjs';

// Professional-owned process, separate from the public web root and Core.
// Listen only on loopback; a future approved API cutover must explicitly route
// requests to authenticated domain handlers. Read-only domain operations are explicitly registered.
export function createProfessionalBackend(options = {}) {
  const handleOrderExport = createOrderExportHandler(options);
  const handleStockCard = createStockCardHandler(options);
  const handlePurchaseHistory = createPurchaseHistoryHandler(options);
  const server = createServer({ requestTimeout: 30_000, headersTimeout: 10_000 }, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (await handlePurchaseHistory(req,res)) return;
    if (await handleStockCard(req,res)) return;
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
  let pool=null;
  if(!options.purchaseHistoryStore&&process.env.PROFESSIONAL_WAREHOUSE_DATABASE_URL){
    const {default:pg}=await import('pg');
    pool=new pg.Pool({connectionString:process.env.PROFESSIONAL_WAREHOUSE_DATABASE_URL});
    // Never auto-run a migration against an unknown existing database.
    try{
      const result=await pool.query("SELECT to_regclass('warehouse_purchase_history') AS history, to_regclass('warehouse_item') AS item");
      if(!result.rows[0]?.history||!result.rows[0]?.item)throw Error('Professional warehouse schema has not been installed.');
      options.purchaseHistoryStore=createPurchaseHistoryStore(pool);
    }catch(error){await pool.end();throw error;}
  }
  const ownedPool=!options.warehouseDb&&process.env.PROFESSIONAL_WAREHOUSE_DATABASE_URL
    ?new (await import('pg')).Pool({connectionString:process.env.PROFESSIONAL_WAREHOUSE_DATABASE_URL}):null;
  const server = createProfessionalBackend({...options,warehouseDb:options.warehouseDb||ownedPool});
  if(ownedPool)server.once('close',()=>void ownedPool.end());
  if(pool)server.once('close',()=>void pool.end());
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
