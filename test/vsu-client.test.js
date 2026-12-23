import test from 'node:test';
import assert from 'node:assert/strict';
import { createGradesHandler } from '../api/grades.js';
import { fetchAcademicRecord } from '../lib/vsu-client.js';

function response(status, body) {
  return { ok: status >= 200 && status < 300, status, json: async () => body };
}

function makeRes() {
  return {
    statusCode: 200,
    headers: {},
    body: null,
    setHeader(name, value) { this.headers[name] = value; },
    status(code) { this.statusCode = code; return this; },
    json(value) { this.body = value; return this; },
    end() { return this; },
  };
}

test('VSU client sends official origin headers, strips token, and preserves partial terms', async () => {
  const calls = [];
  const fakeFetch = async (url, options = {}) => {
    calls.push({ url, options });
    if (url.endsWith('/api/sessions')) return response(200, { user: { api_auth_token: 'secret-token', id: 9, name: 'Private Name' } });
    if (url.includes('enrolled_sems')) return response(200, { year_periods: [
      { year: '2025-2026', period: '1', name: 'First Semester' },
      { year: '2025-2026', period: '2', name: 'Second Semester' },
    ] });
    if (url.includes('sy_period=1')) return response(200, { grades: [{
      offer: { subject: { subject_no: 'CMSC 1', description: 'Intro', units: 3, academic: true }, instructor: { name: 'Private' } },
      grade: { final: '1.50', completion: null, credited: true, remark: 'Passed' },
      grade_status: { final: { approved: true, pending: false, status_label: 'Approved', updated_at: '2026-07-10' } },
    }] });
    return response(503, { error: 'upstream detail' });
  };

  const result = await fetchAcademicRecord({ username: 'student', password: 'password', fetchImpl: fakeFetch });
  assert.equal(result.semesters.length, 2);
  assert.equal(result.semesters[0].subjects[0].code, 'CMSC 1');
  assert.equal(result.semesters[1].status, 'error');
  assert.equal(JSON.stringify(result).includes('secret-token'), false);
  assert.equal(JSON.stringify(result).includes('Private Name'), false);
  const protectedCalls = calls.filter(call => !call.url.endsWith('/api/sessions'));
  for (const call of calls) assert.equal(call.options.redirect, 'error');
  for (const call of protectedCalls) {
    assert.equal(call.options.headers.Origin, 'https://my.vsu.edu.ph');
    assert.equal(call.options.headers.Referer, 'https://my.vsu.edu.ph/');
    assert.equal(call.options.headers.Authorization, 'Token token=secret-token');
  }
});

test('API handler is POST-only, validates input, never caches, and returns generic auth errors', async () => {
  const handler = createGradesHandler({ client: async () => { throw Object.assign(new Error('password leaked'), { code: 'AUTH' }); } });
  const headers = { origin: 'https://vsu-laude-lens.vercel.app', 'content-type': 'application/json', 'x-vercel-forwarded-for': '203.0.113.10' };

  let res = makeRes();
  await handler({ method: 'GET', headers, body: null }, res);
  assert.equal(res.statusCode, 405);
  assert.equal(res.headers['Cache-Control'], 'no-store');

  res = makeRes();
  await handler({ method: 'POST', headers, body: { username: '', password: '' } }, res);
  assert.equal(res.statusCode, 400);

  res = makeRes();
  await handler({ method: 'POST', headers, body: { username: 'student', password: 'wrong' } }, res);
  assert.equal(res.statusCode, 401);
  assert.deepEqual(res.body, { error: 'Invalid VSU username or password.' });
  assert.equal(JSON.stringify(res.body).includes('leaked'), false);
});

test('API handler rejects untrusted and opaque origins before calling VSU', async () => {
  let calls = 0;
  const handler = createGradesHandler({ client: async () => { calls += 1; return { semesters: [] }; } });
  for (const origin of ['https://attacker.vercel.app', 'null', undefined]) {
    const res = makeRes();
    await handler({
      method: 'POST',
      headers: { origin, 'content-type': 'application/json', 'x-vercel-forwarded-for': '203.0.113.11' },
      body: { username: 'student', password: 'password' },
    }, res);
    assert.equal(res.statusCode, 403);
    assert.equal(res.headers['Access-Control-Allow-Origin'], undefined);
  }
  assert.equal(calls, 0);
});

test('API handler enforces JSON and a small credential-request body', async () => {
  const handler = createGradesHandler({ client: async () => ({ semesters: [] }) });
  const baseHeaders = { origin: 'https://vsu-laude-lens.vercel.app', 'x-vercel-forwarded-for': '203.0.113.12' };

  let res = makeRes();
  await handler({ method: 'POST', headers: { ...baseHeaders, 'content-type': 'text/plain' }, body: {} }, res);
  assert.equal(res.statusCode, 415);

  res = makeRes();
  await handler({ method: 'POST', headers: { ...baseHeaders, 'content-type': 'application/json', 'content-length': '5000' }, body: {} }, res);
  assert.equal(res.statusCode, 413);
});

test('approved CORS preflight is narrow and untrusted preflight is denied', async () => {
  const handler = createGradesHandler();
  let res = makeRes();
  await handler({ method: 'OPTIONS', headers: { origin: 'https://vsu-laude-lens.vercel.app' } }, res);
  assert.equal(res.statusCode, 204);
  assert.equal(res.headers['Access-Control-Allow-Origin'], 'https://vsu-laude-lens.vercel.app');
  assert.equal(res.headers['Access-Control-Allow-Methods'], 'POST, OPTIONS');

  res = makeRes();
  await handler({ method: 'OPTIONS', headers: { origin: 'https://untrusted.example' } }, res);
  assert.equal(res.statusCode, 403);
});

test('custom domain and existing origins pass preflight and POST', async () => {
  let calls = 0;
  const handler = createGradesHandler({ client: async () => { calls += 1; return { semesters: [] }; } });
  const origins = [
    'https://vsu-lens.m1vj.com',
    'https://vsu-laude-lens.vercel.app',
    'http://localhost:3000',
    'http://127.0.0.1:3000',
  ];
  for (const origin of origins) {
    let res = makeRes();
    await handler({ method: 'OPTIONS', headers: { origin } }, res);
    assert.equal(res.statusCode, 204);
    assert.equal(res.headers['Access-Control-Allow-Origin'], origin);

    res = makeRes();
    await handler({
      method: 'POST',
      headers: { origin, 'content-type': 'application/json', 'x-vercel-forwarded-for': '203.0.113.20' },
      body: { username: `synthetic-${origin}`, password: 'synthetic' },
    }, res);
    assert.equal(res.statusCode, 200);
    assert.equal(res.headers['Access-Control-Allow-Origin'], origin);
    assert.deepEqual(res.body, { semesters: [] });
  }
  assert.equal(calls, origins.length);
});

test('custom domain impostors are rejected before calling VSU', async () => {
  let calls = 0;
  const handler = createGradesHandler({ client: async () => { calls += 1; return { semesters: [] }; } });
  for (const origin of [
    'http://vsu-lens.m1vj.com',
    'https://m1vj.com',
    'https://evil.m1vj.com',
    'https://evil.vsu-lens.m1vj.com',
    'https://evilvsu-lens.m1vj.com',
    'https://vsu-lens.m1vj.com.evil.example',
  ]) {
    for (const method of ['OPTIONS', 'POST']) {
      const res = makeRes();
      await handler({
        method,
        headers: { origin, 'content-type': 'application/json', 'x-vercel-forwarded-for': '203.0.113.21' },
        body: { username: 'synthetic', password: 'synthetic' },
      }, res);
      assert.equal(res.statusCode, 403);
      assert.equal(res.headers['Access-Control-Allow-Origin'], undefined);
    }
  }
  assert.equal(calls, 0);
});

test('API handler throttles repeated attempts for the same username and IP', async () => {
  const handler = createGradesHandler({ client: async () => { throw Object.assign(new Error('no'), { code: 'AUTH' }); } });
  const headers = { origin: 'https://vsu-laude-lens.vercel.app', 'content-type': 'application/json', 'x-vercel-forwarded-for': '203.0.113.90' };
  for (let attempt = 1; attempt <= 7; attempt += 1) {
    const res = makeRes();
    await handler({ method: 'POST', headers, body: { username: 'same-student', password: 'wrong' } }, res);
    assert.equal(res.statusCode, attempt <= 6 ? 401 : 429);
    if (attempt === 7) assert.equal(res.headers['Retry-After'], '300');
  }
});
