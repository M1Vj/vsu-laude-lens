import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { calculateGwa, DEFAULT_THRESHOLDS, requiredFutureGwa } from '../public/grade-engine.js';

const html = await readFile(new URL('../public/index.html', import.meta.url), 'utf8');

test('navigation points to unique guide sections and each label points to a control', () => {
  const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map(match => match[1]);
  assert.equal(new Set(ids).size, ids.length);
  for (const [, id] of html.matchAll(/(?:href="#|for="|aria-controls=")([^"]+)"/g)) {
    assert.ok(ids.includes(id), `missing #${id}`);
  }
});

test('worked examples and default honors cutoffs agree with the calculator', () => {
  const { gwa } = calculateGwa([
    { included: true, value: 1.5, units: 3 },
    { included: true, value: 2, units: 2 },
  ]);
  assert.ok(html.includes(`${gwa.toFixed(3)} GWA`));
  const { value } = requiredFutureGwa({
    currentPoints: 1.8 * 60, currentUnits: 60, futureUnits: 30, target: DEFAULT_THRESHOLDS.cum,
  });
  assert.ok(html.includes(`${value.toFixed(3)} or better`));
  for (const limit of Object.values(DEFAULT_THRESHOLDS)) {
    assert.ok(html.includes(`– ${limit.toFixed(3)}</td>`));
  }
});

test('cancel and close are not implicit submit buttons', () => {
  const form = html.match(/<form id="subject-form"[\s\S]*?<\/form>/)[0];
  const buttons = [...form.matchAll(/<button[^>]*>/g)].map(([tag]) => tag);
  const submits = buttons.filter(tag => !tag.includes('type="button"'));
  assert.equal(submits.length, 1);
  assert.match(submits[0], /value="default"/);
});
