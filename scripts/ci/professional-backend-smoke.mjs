import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { startProfessionalBackend } from '../../backend/server.mjs';

const backend = await startProfessionalBackend({ port: 0 });
try {
  assert.equal(backend.address().address, '127.0.0.1');
  const origin = `http://127.0.0.1:${backend.address().port}`;
  const health = await fetch(origin + '/health');
  assert.equal(health.status, 200);
  assert.equal(health.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await health.json(), { service: 'professional', status: 'ok' });
  const head = await fetch(origin + '/health', { method: 'HEAD' });
  assert.equal(head.status, 200);
  assert.equal(await head.text(), '');
  const post = await fetch(origin + '/health', { method: 'POST' });
  assert.equal(post.status, 405);
  assert.equal(post.headers.get('allow'), 'GET, HEAD');
  for (const route of ['/inventory', '/api/inventory', '/health?anything=1']) {
    const response = await fetch(origin + route);
    assert.equal(response.status, 404);
    assert.deepEqual(await response.json(), { error: 'not_found' });
  }
  await assert.rejects(startProfessionalBackend({ port: backend.address().port }), { code: 'EADDRINUSE' });
  await assert.rejects(startProfessionalBackend({ port: -1 }), RangeError);
} finally {
  await new Promise(resolve => backend.close(resolve));
}

const child = spawn(process.execPath, ['backend/server.mjs'], {
  env: { ...process.env, PROFESSIONAL_BACKEND_PORT: '0' },
  stdio: ['ignore', 'pipe', 'pipe'],
});
const exited = once(child, 'exit');
const startup = new Promise((resolve, reject) => {
  let output = '';
  const timer = setTimeout(() => reject(new Error('Backend startup timeout')), 5000);
  child.once('error', err => { clearTimeout(timer); reject(err); });
  child.once('exit', code => { clearTimeout(timer); reject(new Error(`Backend exited: ${code}`)); });
  child.stdout.on('data', chunk => {
    output += chunk;
    const match = output.match(/listening on 127\.0\.0\.1:(\d+)/);
    if (match) { clearTimeout(timer); resolve(Number(match[1])); }
  });
});
try {
  const port = await startup;
  const response = await fetch(`http://127.0.0.1:${port}/health`);
  assert.equal(response.status, 200);
  await response.text();
  child.kill('SIGTERM');
  assert.deepEqual(await exited, [0, null]);
} finally {
  if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
}
console.log('PASS: independent Professional backend, loopback isolation, health, closed business routes, port collision, process startup/shutdown');

await import('./stocktake-reconciliation-smoke.mjs');
