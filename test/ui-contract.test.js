import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const root = new URL('../', import.meta.url);
const html = await readFile(new URL('public/index.html', root), 'utf8').catch(() => '');
const app = await readFile(new URL('public/app.js', root), 'utf8').catch(() => '');

test('uses direct project login with no bookmarklet connector', () => {
  assert.match(html, /id="username"/);
  assert.match(html, /id="password"/);
  assert.match(html, /id="login-form"/);
  assert.doesNotMatch(`${html}${app}`, /bookmarklet|javascript:/i);
});

test('contains the required minimal dashboard and semester controls', () => {
  for (const id of ['cumulative-gwa', 'honor-standing', 'counted-units', 'pending-units', 'remaining-units', 'semester-list', 'settings-panel', 'preset-legacy', 'preset-new', 'manual-mode', 'export-json']) {
    assert.match(html, new RegExp(`id="${id}"`), `missing #${id}`);
  }
  assert.match(html, /Registrar/i);
  assert.match(html, /NSTP/i);
  assert.match(html, /Physical Education|PE/);
});

test('uses one focused overview and a frameless record hierarchy', () => {
  for (const id of ['overview-card', 'overview-primary', 'overview-planner', 'unit-stat-strip', 'record-toolbar', 'record-count']) {
    assert.match(html, new RegExp(`id="${id}"`), `missing minimal layout #${id}`);
  }
  assert.doesNotMatch(html, /class="metric-grid"/, 'the four-card metric grid should be removed');
});

test('contains a separate grade-based eligibility status', () => {
  for (const id of ['eligibility-status', 'eligibility-label', 'eligibility-detail']) {
    assert.match(html, new RegExp(`id="${id}"`), `missing eligibility signal #${id}`);
  }
});

test('does not persist credentials or VSU tokens', () => {
  assert.doesNotMatch(app, /localStorage\.setItem\([^\n]*(password|username|token|authorization)/i);
  assert.doesNotMatch(app, /api_auth_token|Token token=/);
  assert.doesNotMatch(app, /LAUREL_API_BASE/);
  assert.match(app, /let password = passwordInput\.value;[\s\S]*passwordInput\.value = '';[\s\S]*await fetch/);
  assert.match(app, /normalizeSnapshot\(JSON\.parse\(localStorage\.getItem/);
  assert.match(app, /\\s\*\[=\+\\-@\]/, 'CSV exports should neutralize spreadsheet formulas even after whitespace');
});
