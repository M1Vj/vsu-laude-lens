import { DEFAULT_THRESHOLDS, applyInclusion, calculateGwa, evaluateEligibility, honorBand, requiredFutureGwa, toFinite } from './grade-engine.js';

const $ = (selector) => document.querySelector(selector);
const SNAPSHOT_KEY = 'vsu-laude-lens:normalized-snapshot:v1';
const PRIVACY_NOTICE_KEY = 'vsu-laude-lens:privacy-notice:v1';
const HOSTED_APP = 'https://vsu-lens.m1vj.com';
const MAX_SNAPSHOT_SEMESTERS = 50;
const MAX_SUBJECTS_PER_SEMESTER = 100;

const sampleMode = Boolean($('#sample-record'));
const state = {
  semesters: [],
  settings: { preset: 'legacy', includePe: false, includeNstp: false, thresholds: { ...DEFAULT_THRESHOLDS } },
  syncedAt: null,
  source: 'manual',
};
const openSemesters = new Set();
let openStateInitialized = false;
let loginInFlight = false;
let manualIdCounter = 0;
let fullTrendScale = false;
let privacyNoticeShown = false;

function normalizedPresetFlags(preset, includePe, includeNstp) {
  if (preset === 'legacy') return { includePe: false, includeNstp: false };
  if (preset === 'new') return { includePe: true, includeNstp: false };
  return { includePe: includePe === true, includeNstp: includeNstp === true };
}

function semesterKey(semester) {
  return semester.id || `${semester.name}::${semester.year || ''}::${semester.period || ''}`;
}

function resolveNormalized(subject) {
  if (!subject.approved || subject.credited === false) return null;
  return toFinite(subject.completion) ?? toFinite(subject.final);
}

function decoratedSubjects() {
  return state.semesters.flatMap((semester) => semester.subjects.map((subject) => {
    const value = subject.manual ? toFinite(subject.final) : resolveNormalized(subject);
    return applyInclusion({ ...subject, value }, state.settings);
  }));
}

function semesterMetrics(semester) {
  const subjects = semester.subjects.map((subject) => {
    const value = subject.manual ? toFinite(subject.final) : resolveNormalized(subject);
    return applyInclusion({ ...subject, value }, state.settings);
  });
  return { subjects, ...calculateGwa(subjects) };
}

function formatGwa(value) { return Number.isFinite(value) ? value.toFixed(3) : '—'; }

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>'"]/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' })[character]);
}

function showToast(message) {
  const toast = $('#toast');
  toast.textContent = message;
  toast.hidden = false;
  clearTimeout(showToast.timer);
  showToast.timer = setTimeout(() => { toast.hidden = true; }, 2600);
}

function setPasswordVisibility(visible) {
  const field = $('#password');
  const toggle = $('#show-password');
  const isVisible = Boolean(visible);
  field.type = isVisible ? 'text' : 'password';
  toggle.setAttribute('aria-label', isVisible ? 'Hide password' : 'Show password');
  toggle.setAttribute('aria-pressed', isVisible ? 'true' : 'false');
}

function syncTopActions() {
  const dashboardVisible = !$('#dashboard').hidden;
  const isVsu = state.source === 'vsu';
  document.querySelectorAll('.dashboard-only').forEach((element) => { element.hidden = !dashboardVisible; });
  $('#refresh-all').hidden = !dashboardVisible || !isVsu;
  $('#logout span').textContent = sampleMode ? 'Exit preview' : isVsu ? 'Log out' : 'Exit calculator';
}

function syncSettingsUi() {
  const presetInput = document.querySelector(`input[name="preset"][value="${state.settings.preset}"]`);
  if (presetInput) presetInput.checked = true;
  $('#include-pe').checked = state.settings.includePe === true;
  $('#include-nstp').checked = state.settings.includeNstp === true;
  $('#custom-rules').hidden = state.settings.preset !== 'custom';
  $('#summa-threshold').value = state.settings.thresholds.summa.toFixed(3);
  $('#magna-threshold').value = state.settings.thresholds.magna.toFixed(3);
  $('#cum-threshold').value = state.settings.thresholds.cum.toFixed(3);
}

function showDashboard() {
  $('#username').value = '';
  $('#welcome').hidden = true;
  $('#dashboard').hidden = false;
  render();
  $('#dashboard-title').focus({ preventScroll: true });
  window.scrollTo({ top: 0, behavior: 'instant' });
}

function showPrivacyNotice() {
  if (privacyNoticeShown || location.protocol === 'file:' || $('#welcome').hidden) return;
  const dialog = $('#privacy-dialog');
  try {
    if (sessionStorage.getItem(PRIVACY_NOTICE_KEY) === 'seen') return;
    sessionStorage.setItem(PRIVACY_NOTICE_KEY, 'seen');
  } catch { /* When storage is blocked, remember only for this page. */ }
  privacyNoticeShown = true;
  dialog.addEventListener('close', () => {
    if (dialog.returnValue === 'manual') openManualMode();
  }, { once: true });
  dialog.showModal();
}

function openManualMode() {
  if (loginInFlight) return;
  $('#password').value = '';
  setPasswordVisibility(false);
  state.source = 'manual';
  showDashboard();
}

function resetApp({ refresh = false } = {}) {
  if (sampleMode) {
    location.href = '/';
    return;
  }
  selectView('records');
  setFilter();
  $('#exports').open = false;
  state.semesters = [];
  state.syncedAt = null;
  state.source = 'manual';
  openSemesters.clear();
  openStateInitialized = false;
  $('#login-form').reset();
  $('#login-status').textContent = '';
  $('#remaining-units').value = '';
  const updatingSaved = refresh && $('#remember-snapshot').checked;
  $('#refresh-save').hidden = !updatingSaved;
  $('#refresh-remember').checked = updatingSaved;
  $('#remember-snapshot').checked = false;
  $('#semester-list').replaceChildren();
  $('#history-chart').replaceChildren();
  fullTrendScale = false;
  $('#calculation-detail').textContent = '';
  setPasswordVisibility(false);
  $('#dashboard').hidden = true;
  $('#welcome').hidden = false;
  closeSettings();
  syncTopActions();
  $('#welcome-title').focus({ preventScroll: true });
  window.scrollTo({ top: 0, behavior: 'instant' });
  showPrivacyNotice();
}

async function login(event) {
  event.preventDefault();
  if (loginInFlight || location.protocol === 'file:') return;
  const button = $('#login-button');
  const manualButton = $('#manual-mode');
  const status = $('#login-status');
  const username = $('#username').value.trim();
  const passwordInput = $('#password');
  let password = passwordInput.value;
  let requestBody = JSON.stringify({ username, password });
  password = null;
  passwordInput.value = '';
  loginInFlight = true;
  button.disabled = true;
  manualButton.disabled = true;
  button.textContent = 'Loading semesters…';
  status.textContent = '';
  try {
    const response = await fetch('/api/grades', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      cache: 'no-store',
      body: requestBody,
    });
    requestBody = null;
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload.error || 'Unable to load your grades.');
    state.semesters = Array.isArray(payload.semesters) ? payload.semesters : [];
    state.syncedAt = payload.syncedAt;
    state.source = 'vsu';
    $('#remember-snapshot').checked = $('#refresh-remember').checked;
    openSemesters.clear();
    openStateInitialized = false;
    setPasswordVisibility(false);
    showDashboard();
  } catch (error) {
    status.textContent = error.message;
  } finally {
    password = null;
    requestBody = null;
    passwordInput.value = '';
    loginInFlight = false;
    button.disabled = false;
    manualButton.disabled = false;
    button.textContent = 'Load my grades';
  }
}

function selectView(view) {
  $('#overview-card').dataset.view = view;
  for (const button of document.querySelectorAll('.view-switch button')) {
    button.setAttribute('aria-pressed', String(button.dataset.view === view));
  }
}

function sourceLabel() {
  if (sampleMode) return 'Preview · Sample grades';
  if (state.source === 'manual') return 'Manual entry';
  const date = state.syncedAt && new Date(state.syncedAt);
  if (!date || Number.isNaN(date.getTime())) return 'Imported from the student portal';
  const stamp = date.toLocaleString('en-PH', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  return 'Student portal · ' + stamp;
}

function showCalculation() {
  const totals = calculateGwa(decoratedSubjects());
  $('#calculation-detail').textContent = totals.units
    ? `${Number(totals.points.toFixed(4))} grade points ÷ ${totals.units} units = ${formatGwa(totals.gwa)} GWA`
    : 'Add a final grade to see your weighted average.';
  const { includePe, includeNstp } = state.settings;
  $('#batch-note').textContent = `Your grade settings ${includePe ? 'include' : 'exclude'} PE and ${includeNstp ? 'include' : 'exclude'} NSTP. Pending grades stay out of the calculation.`;
  $('#calculation-dialog').showModal();
}

function trendGuides({ summa, magna, cum }, ceiling, trendY) {
  const grades = [[1], [summa, 'Summa'], [magna, 'Magna'], [cum, 'Cum Laude'], [2]];
  for (const grade of [2.5, 3, 4, 5]) {
    if (grade <= ceiling) grades.push([grade]);
  }
  let previous = Infinity;
  return grades.map(([grade, honor]) => {
    const y = trendY(grade);
    // Custom cutoffs can be just .001 apart. Shift labels only, never the lines.
    const labelY = Math.min(y, previous - 17);
    previous = labelY;
    const style = honor ? 'guide-honor' : grade === 5 ? 'guide-limit' : grade === 3 ? 'guide-three' : '';
    const label = honor ? honor + ' ' + formatGwa(grade) : grade.toFixed(2);
    return { grade, y, labelY, style, label };
  });
}

function renderTrend() {
  const chart = $('#history-chart');
  if (!chart.clientWidth || $('#dashboard').hidden) return;
  const terms = state.semesters.map((term, index) => ({
    index, name: term.name, year: term.year, period: term.period, gwa: semesterMetrics(term).gwa,
  })).filter(term => term.gwa !== null);
  $('#trend-note').hidden = true;
  $('#trend-key').hidden = !terms.length;
  const scaleButton = $('#trend-scale');
  scaleButton.hidden = true;
  if (!terms.length) {
    chart.innerHTML = '<p class="trend-empty">Your chart will appear when a semester has counted grades.</p>';
    return;
  }
  // Preserve entry order for undated manual records. Imported terms can arrive newest first.
  if (terms.every(term => /^\d{4}/.test(term.year) && Number.isFinite(Number(term.period)))) {
    terms.sort((a, b) => parseInt(a.year, 10) - parseInt(b.year, 10) || a.period - b.period);
  }
  // Keep all honors cutoffs visible and omit unused rows above the grades.
  const highestNumber = Math.max(...terms.map(term => term.gwa));
  const fit = [2, 2.5, 3, 5].find(limit => highestNumber <= limit) ?? 5;
  const ceiling = fullTrendScale ? 5 : fit;
  scaleButton.hidden = fit === 5;
  scaleButton.textContent = fullTrendScale ? 'Fit grades' : 'Full scale';
  $('#trend-compression').hidden = ceiling !== 5;
  // The full scale reserves 40px for 3–5. Smaller ranges use the entire plot.
  const trendY = gwa => ceiling === 5
    ? 64 - (gwa - 3) * (gwa > 3 ? 20 : 90)
    : 244 - (gwa - 1) * 220 / (ceiling - 1);
  const axisWidth = 112;
  // Show whole semesters at either end of the scroll area.
  const available = Math.max(50, chart.clientWidth - axisWidth);
  const visible = Math.min(terms.length, Math.floor(available / 50));
  const step = available / visible;
  const width = step * terms.length;
  const compact = step < 74;
  const points = terms.map(({ gwa }, i) => [step * (i + .5), trendY(gwa)]);
  const path = 'M' + points.map(([x,y]) => x + ',' + y).join(' L');
  const guides = trendGuides(state.settings.thresholds, ceiling, trendY);
  const axis = guides.map(({ label, labelY, y, style }) =>
    `<g class="${style}"><text x="${axisWidth - 12}" y="${labelY}" dy=".34em">${label}</text>
      <path d="M${axisWidth - 9} ${labelY} L${axisWidth} ${y}"/></g>`).join('');
  const lines = guides.map(({ grade, y, style }) =>
    `<line class="${style}" data-grade="${grade}" x1="0" x2="${width}" y1="${y}" y2="${y}"/>`).join('');
  const markers = terms.map(({ name, year, period, gwa, index }, i) => {
    const [x, y] = points[i];
    const label = String(period) === '1' ? (compact ? '1st' : '1st Sem')
      : String(period) === '2' ? (compact ? '2nd' : '2nd Sem') : name;
    const limit = compact ? 6 : 10;
    const short = label.length > limit ? label.slice(0, limit - 1) + '…' : label;
    const shortYear = String(year || '').replace(/^(\d{4})\s*[-–/]\s*\d{2}(\d{2})$/, '$1–$2');
    const title = escapeHtml(`${name} ${year || ''}, GWA ${formatGwa(gwa)}`);
    return `<a href="#term-${index}" data-jump="${index}" class="${gwa > 3 ? 'above-three' : ''}" aria-label="View ${title}">
      <title>${title}</title>
      <rect x="${x - step / 2}" y="0" width="${step}" height="290" fill="transparent"/>
      <circle cx="${x}" cy="${y}" r="5"/>
      <text class="plot-value" x="${x}" y="${y - 11}">${formatGwa(gwa)}</text>
      <text x="${x}" y="266">${escapeHtml(short)}</text>
      <text class="plot-year" x="${x}" y="282">${escapeHtml(compact ? shortYear.slice(-5) : shortYear.slice(0, 10))}</text>
    </a>`;
  }).join('');
  chart.innerHTML = `<svg class="plot-axis" width="${axisWidth}" height="290" role="group" aria-label="GWA and honors cutoffs">${axis}</svg>
    <div class="plot-scroll"><svg class="${compact ? 'compact' : ''}" width="${width}" height="290" role="group" aria-label="Select a semester to see its subjects">
      ${ceiling === 5 ? `<rect class="plot-danger" y="${trendY(5)}" width="${width}" height="${trendY(3) - trendY(5)}"/>` : ''}
      ${lines}
      <path d="${path}" stroke="#13664d" fill="none" stroke-width="2.6" stroke-linejoin="round"/>
      ${markers}</svg></div>`;
  const scroll = chart.querySelector('.plot-scroll');
  $('#trend-note').hidden = scroll.scrollWidth <= scroll.clientWidth;
  scroll.scrollLeft = scroll.scrollWidth;
}

function setFilter(filter = 'all') {
  $('#subject-search').value = '';
  $('#record-filter').value = filter;
  filterSubjects();
}

function filterSubjects() {
  const query = $('#subject-search').value.trim().toLowerCase();
  const filter = $('#record-filter').value;
  const active = Boolean(query || filter !== 'all');
  let count = 0;
  for (const term of document.querySelectorAll('#semester-list .semester')) {
    let matches = 0;
    for (const row of term.querySelectorAll('tbody tr')) {
      const text = row.querySelector('.subject-code').textContent + ' ' + row.querySelector('.subject-title').textContent;
      row.hidden = !text.toLowerCase().includes(query) || (filter !== 'all' && !row.classList.contains(filter));
      if (!row.hidden) matches++;
    }
    count += matches;
    term.hidden = active && !matches;
    term.open = active ? matches > 0 : openSemesters.has(term.dataset.semesterKey);
  }
  $('#filter-summary').hidden = !active;
  $('#match-count').textContent = active ? `${count} match${count === 1 ? '' : 'es'} · Totals unchanged` : '';
  $('#no-results').hidden = !active || count !== 0;
}

function render(options = {}) {
  const all = decoratedSubjects();
  const totals = calculateGwa(all);
  const pending = all.filter((subject) => !Number.isFinite(subject.value)).reduce((sum, subject) => sum + (toFinite(subject.units) ?? 0), 0);
  const band = honorBand(totals.gwa, state.settings.thresholds);
  const eligibility = evaluateEligibility(state.semesters.flatMap((semester) => semester.subjects));
  $('#cumulative-gwa').textContent = formatGwa(totals.gwa);
  $('#honor-standing').textContent = band.label.replace('GPA', 'GWA');
  $('#pending-link').disabled = pending === 0;
  $('#pending-link').title = pending ? 'View pending subjects' : 'No pending subjects';
  $('#counted-units').textContent = String(totals.units);
  $('#pending-units').textContent = String(pending);
  $('#record-count').textContent = String(state.semesters.length);
  $('#eligibility-status').dataset.state = eligibility.status;
  $('#eligibility-label').textContent = eligibility.status === 'clear' ? 'No grade issues flagged' : eligibility.label;
  $('#eligibility-detail').textContent = eligibility.detail;
  $('#sync-note').textContent = sourceLabel();
  $('#review-grades').hidden = !eligibility.affectedIds.length;
  $('.eligibility-icon').textContent = eligibility.status === 'clear' ? '✓' : eligibility.status === 'pending' ? '–' : '!';
  $('#overview-card').classList.toggle('flagged', eligibility.affectedIds.length > 0);
  $('#record-tools').hidden = !all.length;
  $('#exports').hidden = !all.length;
  renderTrend();
  syncTopActions();
  renderTargets(totals);
  renderSemesters(options);
  if (!all.length) setFilter();
  else filterSubjects();
  maybeSaveSnapshot();
}

function describeTarget(totals, futureUnits, target) {
  if (!totals.units) return { state: 'empty', value: '—' };
  if (!futureUnits) return totals.gwa <= target
    ? { state: 'within', value: 'Meets cutoff' }
    : { state: 'outside', value: 'Above cutoff' };
  const result = requiredFutureGwa({ currentPoints: totals.points, currentUnits: totals.units, futureUnits, target });
  if (result.status === 'impossible') return { state: 'impossible', value: 'Not reachable' };
  if (result.status === 'secured' || result.value > 3) return { state: 'passing', value: '3.000 or better is enough' };
  // A rounded-up average can miss the cutoff. Ignore floating-point noise at exact thousandths.
  const safeAverage = Math.floor(result.value * 1000 + 1e-9) / 1000;
  return { state: 'reachable', value: `${safeAverage.toFixed(3)} or better` };
}

function renderTargets(totals) {
  const remaining = $('#remaining-units');
  $('#planner-help').textContent = !totals.units ? 'Add a graded subject to start planning for Latin honors.'
    : Number(remaining.value) > 0 ? 'Aim for these averages or lower across your remaining units.'
    : 'Enter the units you have left to see the average you’ll need for each honor.';
  if (!remaining.validity.valid) {
    $('#target-cards').textContent = 'Enter 0 to 300 units in half-unit steps.';
    return;
  }
  const futureUnits = toFinite(remaining.value) ?? 0;
  const targets = [
    ['Summa Cum Laude', state.settings.thresholds.summa],
    ['Magna Cum Laude', state.settings.thresholds.magna],
    ['Cum Laude', state.settings.thresholds.cum],
  ];
  $('#target-cards').innerHTML = targets.map(([label, target]) => {
    const info = describeTarget(totals, futureUnits, target);
    return `<article class="target" data-state="${info.state}">
      <svg class="ranking" viewBox="0 0 24 28" aria-hidden="true"><path d="m6 15-2 12 8-4 8 4-2-12" fill="currentColor"/>
        <circle cx="12" cy="11" r="10" fill="currentColor" stroke="white" stroke-width="1.5"/>
        <path d="m12 5 1.8 3.8 4.2.6-3 3 .7 4.2-3.7-2-3.7 2 .7-4.2-3-3 4.2-.6Z" fill="white"/>
      </svg>
      <span>${label}<small>GWA ≤ ${target.toFixed(3)}</small></span>
      <strong>${info.value}</strong></article>`;
  }).join('');
}

function focusAfterRemoval(semesterIndex, subjectIndex, semesterRemoved) {
  const sections = document.querySelectorAll('details.semester');
  const section = sections[Math.min(semesterIndex, sections.length - 1)];
  const rows = section?.querySelectorAll('tbody tr');
  const row = !semesterRemoved && rows?.[Math.min(subjectIndex, rows.length - 1)];
  const next = (row && row.querySelector('.remove-subject, .subject-include:not(:disabled)'))
    || section?.querySelector('summary') || $('#add-subject-open');
  next.focus();
}

function removeManualSubject(semesterIndex, subjectIndex) {
  const semester = state.semesters[semesterIndex];
  const subject = semester?.subjects?.[subjectIndex];
  if (!subject?.manual) return;
  const key = semesterKey(semester);
  semester.subjects.splice(subjectIndex, 1);
  let semesterRemoved = false;
  if (!semester.subjects.length && String(semester.id).startsWith('manual-')) {
    state.semesters.splice(semesterIndex, 1);
    openSemesters.delete(key);
    semesterRemoved = true;
    if (!state.semesters.length && $('#remember-snapshot').checked) localStorage.removeItem(SNAPSHOT_KEY);
  }
  render(semesterRemoved ? {} : { ensureOpen: key });
  focusAfterRemoval(semesterIndex, subjectIndex, semesterRemoved);
}

function renderSemesters({ ensureOpen = null } = {}) {
  const container = $('#semester-list');
  if (ensureOpen) {
    openSemesters.add(ensureOpen);
    openStateInitialized = true;
  }
  if (!openStateInitialized && state.semesters.length) {
    openSemesters.add(semesterKey(state.semesters[0]));
    openStateInitialized = true;
  }
  $('#empty-record').hidden = state.semesters.some((semester) => semester.subjects.length);
  container.innerHTML = state.semesters.map((semester, index) => {
    const key = semesterKey(semester);
    const isOpen = openSemesters.has(key);
    const metrics = semesterMetrics(semester);
    const pending = metrics.subjects.filter((subject) => !Number.isFinite(subject.value)).length;
    const rows = metrics.subjects.map((subject, subjectIndex) => {
      const grade = Number.isFinite(subject.value) ? subject.value.toFixed(3) : 'Pending';
      const status = Number.isFinite(subject.value) ? (subject.statusLabel || 'Approved') : (subject.statusLabel || 'Pending / not posted');
      const eligibility = evaluateEligibility([subject]);
      const risk = eligibility.status === 'likely-ineligible'
        ? '<span class="row-risk failed">Failed-grade signal</span>'
        : eligibility.status === 'review'
          ? '<span class="row-risk review">Registrar review</span>'
          : '';
      const removeLabel = semester.name
        ? `Remove ${subject.code} from ${semester.name}`
        : `Remove ${subject.code}`;
      const removeButton = subject.manual
        ? `<button class="remove-subject" type="button" data-semester="${index}" data-subject="${subjectIndex}" aria-label="${escapeHtml(removeLabel)}">Remove</button>`
        : '';
      const rowState = !Number.isFinite(subject.value) ? 'pending' : subject.included ? 'counted' : 'excluded';
      const statusText = rowState === 'excluded' ? 'Excluded' : status;
      return `<tr class="${rowState}${risk ? ' review' : ''}">
        <td><span class="subject-code">${escapeHtml(subject.code)}</span><span class="subject-title">${escapeHtml(subject.title)}</span>${removeButton}</td>
        <td data-label="Units">${escapeHtml(subject.units)}</td>
        <td data-label="Grade" class="${Number.isFinite(subject.value) ? '' : 'grade-pending'}">${grade}</td>
        <td data-label="Status"><span class="row-status">${escapeHtml(statusText)}</span>${risk}</td>
        <td><input class="include-box subject-include" type="checkbox" ${Number.isFinite(subject.value) ? '' : 'disabled'} data-semester="${index}" data-subject="${subjectIndex}" aria-label="Include ${escapeHtml(subject.code)} in GWA" ${subject.included ? 'checked' : ''}></td>
      </tr>`;
    }).join('');
    const stateLabel = semester.status === 'error' ? 'Needs retry' : pending ? `${pending} pending` : 'Complete';
    return `<details id="term-${index}" class="semester" data-semester-key="${escapeHtml(key)}" ${isOpen ? 'open' : ''}>
      <summary>
        <svg class="icon chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg>
        <span class="semester-title"><strong>${escapeHtml(semester.name)}</strong><small>${semester.year ? escapeHtml(semester.year) + ' · ' : ''}${metrics.subjects.length} subject${metrics.subjects.length === 1 ? '' : 's'} · ${metrics.units} counted units</small></span>
        <span class="status-pill ${semester.status === 'error' ? 'error' : pending ? 'waiting' : ''}">${stateLabel}</span>
        <span class="semester-gwa">GWA <strong>${formatGwa(metrics.gwa)}</strong></span>
      </summary>
      ${semester.status === 'error' ? `<p class="form-status">${escapeHtml(semester.message)}</p>` : ''}
      <table class="subject-table"><thead><tr><th>Subject</th><th>Units</th><th>Grade</th><th>Status</th><th>Count</th></tr></thead><tbody>${rows}</tbody></table>
    </details>`;
  }).join('');

  container.querySelectorAll('details.semester').forEach((details) => details.addEventListener('toggle', (event) => {
    if (!event.currentTarget.isConnected || !$('#filter-summary').hidden) return;
    const key = event.currentTarget.dataset.semesterKey;
    if (!key) return;
    if (event.currentTarget.open) openSemesters.add(key);
    else openSemesters.delete(key);
  }));

  container.querySelectorAll('.subject-include').forEach((checkbox) => checkbox.addEventListener('change', (event) => {
    const semesterIndex = Number(event.currentTarget.dataset.semester);
    const subjectIndex = Number(event.currentTarget.dataset.subject);
    const semester = state.semesters[semesterIndex];
    const subject = semester?.subjects?.[subjectIndex];
    if (!subject) return;
    subject.override = event.currentTarget.checked;
    render({ ensureOpen: semesterKey(semester) });
    const restored = container.querySelector(`.subject-include[data-semester="${semesterIndex}"][data-subject="${subjectIndex}"]`);
    if (restored?.getClientRects().length) restored.focus();
    else $('#record-filter').focus();
  }));

  container.querySelectorAll('.remove-subject').forEach((button) => button.addEventListener('click', (event) => {
    const semesterIndex = Number(event.currentTarget.dataset.semester);
    const subjectIndex = Number(event.currentTarget.dataset.subject);
    removeManualSubject(semesterIndex, subjectIndex);
  }));
}

function openSettings() {
  $('header').inert = true;
  $('main').inert = true;
  $('#settings-panel').hidden = false;
  $('#settings-scrim').hidden = false;
  $('#settings-toggle').setAttribute('aria-expanded', 'true');
  $('#settings-close').focus();
}
function closeSettings({ restoreFocus = false } = {}) {
  $('header').inert = false;
  $('main').inert = false;
  $('#settings-panel').hidden = true;
  $('#settings-scrim').hidden = true;
  $('#settings-toggle').setAttribute('aria-expanded', 'false');
  if (restoreFocus && !$('#dashboard').hidden) $('#settings-toggle').focus();
}

function updateSettings() {
  const limits = ['summa', 'magna', 'cum'].map(key => $('#' + key + '-threshold'));
  const [summa, magna, cum] = limits.map(input => input.valueAsNumber);
  if (limits.some(input => !input.validity.valid) || !(summa < magna && magna < cum)) {
    syncSettingsUi();
    showToast('Use increasing GWA cutoffs between 1.000 and 2.000.');
    return;
  }
  const preset = document.querySelector('input[name="preset"]:checked').value;
  const flags = normalizedPresetFlags(preset, $('#include-pe').checked, $('#include-nstp').checked);
  state.settings.preset = preset;
  state.settings.includePe = flags.includePe;
  state.settings.includeNstp = flags.includeNstp;
  state.settings.thresholds = { summa, magna, cum };
  $('#include-pe').checked = flags.includePe;
  $('#include-nstp').checked = flags.includeNstp;
  $('#custom-rules').hidden = state.settings.preset !== 'custom';
  render();
}

function addManualSubject(event) {
  event.preventDefault();
  const selected = state.semesters[$('#existing-term').value];
  const semesterName = selected?.name || $('#manual-semester').value.trim();
  const code = $('#manual-code').value.trim();
  const units = toFinite($('#manual-units').value);
  if (!semesterName || !code || !units || units <= 0) return;
  let semester = selected ?? state.semesters.find(item => !item.year && item.name.toLowerCase() === semesterName.toLowerCase());
  if (!semester) {
    semester = { id: `manual-${Date.now()}-${++manualIdCounter}`, name: semesterName, year: '', period: '', status: 'ok', subjects: [] };
    state.semesters.push(semester);
  }
  const final = toFinite($('#manual-grade').value);
  semester.subjects.push({
    id: `manual-subject-${Date.now()}-${++manualIdCounter}`,
    code,
    title: $('#manual-title').value.trim(),
    units,
    academic: true,
    credited: true,
    final,
    completion: null,
    approved: final !== null,
    pending: final === null,
    statusLabel: final !== null ? 'Manual grade' : 'Pending',
    manual: true,
  });
  setFilter();
  render({ ensureOpen: semesterKey(semester) });
  $('#subject-dialog').close();
  jumpToTerm(state.semesters.indexOf(semester));
}

function safeSnapshot() {
  return { semesters: state.semesters, settings: state.settings, syncedAt: state.syncedAt, source: state.source };
}

function boundedText(value, maxLength = 200) {
  return typeof value === 'string' && value.length <= maxLength ? value : '';
}

function normalizeSnapshot(saved) {
  if (!saved || !Array.isArray(saved.semesters) || saved.semesters.length > MAX_SNAPSHOT_SEMESTERS) return null;
  const presets = new Set(['legacy', 'new', 'custom']);
  const preset = presets.has(saved.settings?.preset) ? saved.settings.preset : 'legacy';
  const flags = normalizedPresetFlags(preset, saved.settings?.includePe, saved.settings?.includeNstp);
  const [summa, magna, cum] = ['summa', 'magna', 'cum'].map(key => toFinite(saved.settings?.thresholds?.[key]));
  const thresholds = 1 <= summa && summa < magna && magna < cum && cum <= 2
    ? { summa, magna, cum } : { ...DEFAULT_THRESHOLDS };
  const semesters = [];
  for (const semester of saved.semesters) {
    if (!semester || !Array.isArray(semester.subjects) || semester.subjects.length > MAX_SUBJECTS_PER_SEMESTER) return null;
    const subjects = semester.subjects.map((subject) => ({
      id: boundedText(subject?.id, 120),
      code: boundedText(subject?.code, 80),
      title: boundedText(subject?.title, 240),
      units: Math.max(0, Math.min(20, toFinite(subject?.units) ?? 0)),
      academic: subject?.academic !== false,
      credited: subject?.credited !== false,
      final: toFinite(subject?.final),
      completion: toFinite(subject?.completion),
      remark: boundedText(subject?.remark, 120),
      approved: subject?.approved === true,
      pending: subject?.pending === true,
      statusLabel: boundedText(subject?.statusLabel, 120),
      updatedAt: boundedText(subject?.updatedAt, 80) || null,
      manual: subject?.manual === true,
      override: typeof subject?.override === 'boolean' ? subject.override : undefined,
    }));
    semesters.push({
      id: boundedText(semester.id, 120),
      name: boundedText(semester.name, 160),
      year: boundedText(semester.year, 40),
      period: boundedText(semester.period, 40),
      status: semester.status === 'error' ? 'error' : 'ok',
      message: boundedText(semester.message, 240),
      subjects,
    });
  }
  return {
    semesters,
    settings: {
      preset,
      includePe: flags.includePe,
      includeNstp: flags.includeNstp,
      thresholds,
    },
    syncedAt: boundedText(saved.syncedAt, 80) || null,
    source: saved.source === 'vsu' ? 'vsu' : 'manual',
  };
}

function maybeSaveSnapshot() {
  if (sampleMode || !$('#remember-snapshot').checked) return;
  if (state.semesters.length) localStorage.setItem(SNAPSHOT_KEY, JSON.stringify(safeSnapshot()));
}
function loadSnapshot() {
  try {
    const saved = normalizeSnapshot(JSON.parse(localStorage.getItem(SNAPSHOT_KEY)));
    if (!saved) return;
    Object.assign(state, saved);
    openSemesters.clear();
    openStateInitialized = false;
    $('#remember-snapshot').checked = true;
    syncSettingsUi();
    showDashboard();
  } catch {
    // A blocked storage API must not prevent the sign-in screen from loading.
    try { localStorage.removeItem(SNAPSHOT_KEY); } catch { /* Storage unavailable. */ }
  }
}

function download(name, type, content) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}
function csvCell(value) {
  const text = String(value ?? '');
  const safe = /^(?:[\t\r]|\s*[=+\-@])/.test(text) ? `'${text}` : text;
  return `"${safe.replaceAll('"', '""')}"`;
}
function exportJson() { download('vsu-laude-lens.json', 'application/json', JSON.stringify(safeSnapshot(), null, 2)); }
function exportCsv() {
  const rows = [['Semester', 'Year', 'Code', 'Title', 'Units', 'Grade', 'Included']];
  for (const semester of state.semesters) {
    for (const subject of semesterMetrics(semester).subjects) rows.push([semester.name, semester.year, subject.code, subject.title, subject.units, subject.value ?? 'Pending', subject.included ? 'Yes' : 'No']);
  }
  download('vsu-laude-lens.csv', 'text/csv', rows.map((row) => row.map(csvCell).join(',')).join('\n'));
}

function jumpToTerm(index) {
  selectView('records');
  setFilter();
  const term = $('#term-' + index);
  if (!term) return;
  term.open = true;
  openSemesters.add(term.dataset.semesterKey);
  term.querySelector('summary').focus({ preventScroll: true });
  term.scrollIntoView({ block: 'start' });
}

for (const button of document.querySelectorAll('.view-switch button')) {
  button.addEventListener('click', () => selectView(button.dataset.view));
}
$('#subject-search').addEventListener('input', filterSubjects);
$('#record-filter').addEventListener('change', filterSubjects);
$('#clear-filters').addEventListener('click', () => { setFilter(); $('#subject-search').focus(); });
$('#explain-gwa').addEventListener('click', showCalculation);
$('#explain-honors').addEventListener('click', showCalculation);
$('#pending-link').addEventListener('click', () => {
  selectView('records');
  setFilter('pending');
  $('#record-filter').focus();
});
$('#review-grades').addEventListener('click', () => {
  selectView('records');
  setFilter('review');
  $('#record-filter').focus();
});
$('#trend-scale').addEventListener('click', () => {
  fullTrendScale = !fullTrendScale;
  renderTrend();
});
$('#history-chart').addEventListener('click', event => {
  const link = event.target.closest('[data-jump]');
  if (!link) return;
  event.preventDefault();
  jumpToTerm(Number(link.dataset.jump));
});
new ResizeObserver(renderTrend).observe($('#history-chart'));
document.addEventListener('click', event => {
  const menu = $('#exports');
  if (!menu.contains(event.target) || event.target.closest('button')) menu.open = false;
});
$('#exports').addEventListener('keydown', event => {
  if (event.key === 'Escape') {
    $('#exports').open = false;
    $('#exports summary').focus();
  }
});

$('#login-form').addEventListener('submit', login);
$('#show-password').addEventListener('click', () => {
  setPasswordVisibility($('#password').type === 'password');
});
$('#manual-mode').addEventListener('click', openManualMode);
$('#logout').addEventListener('click', () => resetApp());
$('#refresh-all').addEventListener('click', () => { resetApp({ refresh: true }); $('#username').focus(); });
$('#settings-toggle').addEventListener('click', openSettings);
$('#settings-close').addEventListener('click', () => closeSettings({ restoreFocus: true }));
$('#settings-scrim').addEventListener('click', () => closeSettings({ restoreFocus: true }));
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && !$('#settings-panel').hidden) closeSettings({ restoreFocus: true });
});
$('#remaining-units').addEventListener('input', () => renderTargets(calculateGwa(decoratedSubjects())));
function toggleNewTerm() {
  const existing = $('#existing-term').value !== '';
  $('#new-term').hidden = existing;
  $('#manual-semester').disabled = existing;
}
$('#existing-term').addEventListener('change', toggleNewTerm);
$('#add-subject-open').addEventListener('click', () => {
  const picker = $('#existing-term');
  picker.replaceChildren();
  const imported = state.source !== 'manual' && state.semesters.length > 0;
  if (imported) {
    state.semesters.forEach((term, index) => {
      picker.add(new Option([term.name, term.year].filter(Boolean).join(' · '), String(index)));
    });
  }
  picker.add(new Option('New semester', ''));
  $('#term-picker').hidden = !imported;
  toggleNewTerm();
  $('#subject-dialog').showModal();
  (imported ? picker : $('#manual-semester')).focus();
});
document.querySelectorAll('#subject-form button[value="cancel"]').forEach((button) => {
  button.addEventListener('click', () => $('#subject-dialog').close());
});
$('#subject-dialog').addEventListener('close', () => $('#subject-form').reset());
$('#subject-form').addEventListener('submit', addManualSubject);
document.querySelectorAll('input[name="preset"], #include-pe, #include-nstp, #summa-threshold, #magna-threshold, #cum-threshold').forEach((element) => element.addEventListener('change', updateSettings));
$('#remember-snapshot').addEventListener('change', () => { if (!$('#remember-snapshot').checked) localStorage.removeItem(SNAPSHOT_KEY); else maybeSaveSnapshot(); });
$('#clear-data').addEventListener('click', () => { localStorage.removeItem(SNAPSHOT_KEY); $('#remember-snapshot').checked = false; showToast('Local snapshot cleared'); });
$('#export-json').addEventListener('click', exportJson);
$('#export-csv').addEventListener('click', exportCsv);
setPasswordVisibility(false);
syncSettingsUi();
syncTopActions();
$('#login-button').disabled = false;
if (location.protocol === 'file:') {
  $('.login-card').classList.add('offline');
  $('.login-card h2').textContent = 'Try the calculator';
  $('.login-card .muted').textContent = 'Enter grades manually here. To import grades from the CumulusOne MyVSU Student Portal, use the live site.';
  $('#username').disabled = true;
  $('#password').disabled = true;
  $('#show-password').disabled = true;
  $('#login-button').type = 'button';
  $('#login-button').textContent = 'Open live site';
  $('#login-button').addEventListener('click', () => { location.href = HOSTED_APP; });
}
if (sampleMode) {
  state.semesters = JSON.parse($('#sample-record').content.textContent);
  state.source = 'sample';
  $('#storage-settings').hidden = true;
  $('#remaining-units').value = '36';
  showDashboard();
} else {
  loadSnapshot();
  showPrivacyNotice();
}
