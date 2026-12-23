import test from 'node:test';
import assert from 'node:assert/strict';
import * as engine from '../lib/grade-engine.js';
import {
  calculateGwa,
  classifySubject,
  honorBand,
  isIncluded,
  requiredFutureGwa,
  resolveGrade,
} from '../lib/grade-engine.js';

const approved = (final, completion = null) => ({
  grade: { final, completion, credited: true },
  grade_status: { final: { approved: true, pending: false } },
});

test('completion grade takes precedence over an approved final', () => {
  assert.equal(resolveGrade(approved('2.00', '1.75')), 1.75);
});

test('pending and uncredited grades do not resolve', () => {
  assert.equal(resolveGrade({ grade: { final: '1.25', credited: true }, grade_status: { final: { approved: false, pending: true } } }), null);
  assert.equal(resolveGrade({ grade: { final: '1.25', credited: false }, grade_status: { final: { approved: true } } }), null);
});

test('classifies common PE and NSTP course numbers conservatively', () => {
  assert.equal(classifySubject('PATHFIT 2'), 'pe');
  assert.equal(classifySubject('PE 101'), 'pe');
  assert.equal(classifySubject('NSTP-CWTS 1'), 'nstp');
  assert.equal(classifySubject('MATH 21'), 'regular');
});

test('legacy excludes PE and NSTP while new-student includes PE', () => {
  const pe = { code: 'PATHFIT 1', academic: true, credited: true, value: 1.5 };
  const nstp = { code: 'NSTP 1', academic: true, credited: true, value: 1.5 };
  assert.equal(isIncluded(pe, { preset: 'legacy' }), false);
  assert.equal(isIncluded(pe, { preset: 'new' }), true);
  assert.equal(isIncluded(nstp, { preset: 'new' }), false);
  assert.equal(isIncluded({ ...pe, override: true }, { preset: 'legacy' }), true);
});

test('calculates unit-weighted GWA and ignores excluded or unresolved rows', () => {
  const result = calculateGwa([
    { units: 3, value: 1, included: true },
    { units: 2, value: 2, included: true },
    { units: 3, value: 5, included: false },
    { units: 3, value: null, included: true },
  ]);
  assert.deepEqual(result, { units: 5, points: 7, gwa: 1.4 });
});

test('honor boundaries match sourced VSU bands', () => {
  assert.equal(honorBand(1.2).key, 'summa');
  assert.equal(honorBand(1.201).key, 'magna');
  assert.equal(honorBand(1.45).key, 'magna');
  assert.equal(honorBand(1.451).key, 'cum');
  assert.equal(honorBand(1.75).key, 'cum');
  assert.equal(honorBand(1.751).key, 'none');
});

test('solves the required future GWA and labels impossible/secured cases', () => {
  assert.deepEqual(requiredFutureGwa({ currentPoints: 135, currentUnits: 90, futureUnits: 30, target: 1.45 }), { status: 'reachable', value: 1.3 });
  assert.equal(requiredFutureGwa({ currentPoints: 100, currentUnits: 100, futureUnits: 10, target: 1.5 }).status, 'secured');
  assert.equal(requiredFutureGwa({ currentPoints: 200, currentUnits: 100, futureUnits: 10, target: 1.2 }).status, 'impossible');
});

test('flags confirmed failed grades as likely ineligible', () => {
  const result = engine.evaluateEligibility([
    { id: 'failed', code: 'MATH 21', academic: true, final: '5.00', completion: null, remark: 'Failed', statusLabel: 'Approved' },
  ]);
  assert.equal(result.status, 'likely-ineligible');
  assert.deepEqual(result.affectedIds, ['failed']);
});

test('requires Registrar review for conditional and completed problem grades', () => {
  const conditional = engine.evaluateEligibility([
    { id: 'conditional', code: 'CHEM 11', academic: true, final: '4.00', completion: null, remark: 'Conditional' },
  ]);
  assert.equal(conditional.status, 'review');

  const completed = engine.evaluateEligibility([
    { id: 'completed', code: 'PHYS 11', academic: true, final: '4.00', completion: '2.75', remark: 'Passed' },
  ]);
  assert.equal(completed.status, 'review');
  assert.deepEqual(completed.affectedIds, ['completed']);
});

test('reports clear and pending eligibility states without using GWA inclusion', () => {
  const clear = engine.evaluateEligibility([
    { id: 'excluded-from-gwa', code: 'HIST 1', academic: true, final: '2.00', completion: null, approved: true, override: false },
  ]);
  assert.equal(clear.status, 'clear');

  const pending = engine.evaluateEligibility([
    { id: 'pending', code: 'CMSC 99', academic: true, final: null, completion: null, pending: true },
  ]);
  assert.equal(pending.status, 'pending');
});
