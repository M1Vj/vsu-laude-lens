import test from 'node:test';
import assert from 'node:assert/strict';
import { access, readFile } from 'node:fs/promises';
import { constants } from 'node:fs';

const root = new URL('../', import.meta.url);
const packageJson = JSON.parse(await readFile(new URL('package.json', root), 'utf8'));
const vercel = JSON.parse(await readFile(new URL('vercel.json', root), 'utf8'));

test('keeps the local HTTP server outside Vercel root auto-detection', async () => {
  await assert.rejects(access(new URL('server.js', root), constants.F_OK));
  assert.equal(packageJson.scripts.dev, 'node scripts/dev-server.js');
  await access(new URL('scripts/dev-server.js', root), constants.F_OK);
});

test('production responses carry a strict browser security policy', () => {
  const globalHeaders = Object.fromEntries(vercel.headers
    .find((entry) => entry.source === '/(.*)').headers
    .map(({ key, value }) => [key, value]));
  assert.match(globalHeaders['Content-Security-Policy'], /default-src 'none'/);
  assert.match(globalHeaders['Content-Security-Policy'], /script-src 'self'/);
  assert.match(globalHeaders['Content-Security-Policy'], /connect-src 'self'/);
  assert.match(globalHeaders['Content-Security-Policy'], /frame-ancestors 'none'/);
  assert.doesNotMatch(globalHeaders['Content-Security-Policy'], /unsafe-inline|unsafe-eval/);
  assert.equal(globalHeaders['Strict-Transport-Security'], 'max-age=31536000; includeSubDomains');
  assert.equal(globalHeaders['X-Frame-Options'], 'DENY');
  assert.equal(globalHeaders['Cross-Origin-Opener-Policy'], 'same-origin');
  assert.equal(globalHeaders['Cross-Origin-Resource-Policy'], 'same-origin');
});
