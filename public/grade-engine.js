export const DEFAULT_THRESHOLDS = Object.freeze({ summa: 1.2, magna: 1.45, cum: 1.75 });

export function toFinite(value) {
  if (value === null || value === undefined || value === '') return null;
  const number = Number.parseFloat(value);
  return Number.isFinite(number) ? number : null;
}

export function resolveGrade(record) {
  if (!record?.grade?.credited || !record?.grade_status?.final?.approved) return null;
  return toFinite(record.grade.completion) ?? toFinite(record.grade.final);
}

export function classifySubject(code = '') {
  const normalized = String(code).trim().toUpperCase().replace(/[._]/g, ' ');
  if (/^(NSTP|ROTC|CWTS|LTS)(\b|[-\s])/.test(normalized)) return 'nstp';
  if (/^(PE|P E|PATHFIT|PATH FIT|PHED)(\b|[-\s])/.test(normalized)) return 'pe';
  return 'regular';
}

export function isIncluded(subject, settings = {}) {
  if (typeof subject?.override === 'boolean') return subject.override;
  if (!subject?.academic || subject?.credited === false || !Number.isFinite(subject?.value)) return false;
  const kind = classifySubject(subject.code);
  if (kind === 'nstp') return settings.includeNstp === true;
  if (kind === 'pe') return settings.preset === 'new' || settings.includePe === true;
  return true;
}

export function calculateGwa(rows = []) {
  let units = 0;
  let points = 0;
  for (const row of rows) {
    const rowUnits = toFinite(row?.units);
    if (!row?.included || !Number.isFinite(row?.value) || !rowUnits || rowUnits <= 0) continue;
    units += rowUnits;
    points += rowUnits * row.value;
  }
  return { units, points, gwa: units ? points / units : null };
}

export function honorBand(gwa, thresholds = DEFAULT_THRESHOLDS) {
  if (!Number.isFinite(gwa)) return { key: 'pending', label: 'Awaiting grades' };
  if (gwa <= thresholds.summa) return { key: 'summa', label: 'Summa Cum Laude range' };
  if (gwa <= thresholds.magna) return { key: 'magna', label: 'Magna Cum Laude range' };
  if (gwa <= thresholds.cum) return { key: 'cum', label: 'Cum Laude range' };
  return { key: 'none', label: 'Outside Latin-honor GPA range' };
}

export function evaluateEligibility(subjects = []) {
  const failures = [];
  const reviews = [];
  let resolvedCount = 0;

  for (const subject of subjects) {
    if (subject?.academic === false) continue;
    const final = toFinite(subject?.final);
    const completion = toFinite(subject?.completion);
    const text = `${subject?.remark ?? ''} ${subject?.statusLabel ?? ''}`.toLowerCase();
    const explicitFailure = /\b(fail|failed|failing)\b/.test(text);
    const conditionalSignal = /\b(conditional|incomplete|inc)\b/.test(text);
    const passingCompletion = completion !== null && completion <= 3;
    const effective = completion ?? final;
    const id = String(subject?.id ?? subject?.code ?? `subject-${failures.length + reviews.length}`);

    if (effective !== null) resolvedCount += 1;
    if (passingCompletion && ((final !== null && final > 3) || explicitFailure || conditionalSignal)) {
      reviews.push(id);
      continue;
    }
    if ((effective !== null && effective >= 5) || explicitFailure) {
      failures.push(id);
      continue;
    }
    if ((effective !== null && effective > 3) || conditionalSignal) reviews.push(id);
  }

  if (failures.length) {
    return {
      status: 'likely-ineligible',
      label: 'Likely ineligible for Latin honors',
      detail: `${failures.length} subject${failures.length === 1 ? '' : 's'} show${failures.length === 1 ? 's' : ''} a confirmed failed-grade signal. Confirm with the VSU Registrar.`,
      affectedIds: [...failures, ...reviews],
    };
  }
  if (reviews.length) {
    return {
      status: 'review',
      label: 'Registrar review required',
      detail: `${reviews.length} subject${reviews.length === 1 ? '' : 's'} show${reviews.length === 1 ? 's' : ''} a conditional or completed problem-grade history.`,
      affectedIds: reviews,
    };
  }
  if (!resolvedCount) {
    return {
      status: 'pending',
      label: 'Eligibility check pending',
      detail: 'No resolved academic grades are available yet.',
      affectedIds: [],
    };
  }
  return {
    status: 'clear',
    label: 'No grade-based eligibility issue detected',
    detail: 'Your GWA range and other Registrar requirements still determine final eligibility.',
    affectedIds: [],
  };
}

export function requiredFutureGwa({ currentPoints, currentUnits, futureUnits, target, minimum = 1, maximum = 5 }) {
  const points = toFinite(currentPoints) ?? 0;
  const units = toFinite(currentUnits) ?? 0;
  const future = toFinite(futureUnits) ?? 0;
  const goal = toFinite(target);
  if (!goal || future <= 0) return { status: units && points / units <= goal ? 'secured' : 'no-units', value: null };
  const value = (goal * (units + future) - points) / future;
  if (value < minimum) return { status: 'impossible', value };
  if (value >= maximum) return { status: 'secured', value };
  return { status: 'reachable', value };
}

export function applyInclusion(subject, settings) {
  const value = toFinite(subject.value);
  return { ...subject, value, included: isIncluded({ ...subject, value }, settings) };
}
