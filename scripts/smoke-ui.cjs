// Optional browser regression check against the loopback dev server.
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const sampleSemesters = require('./sample-semesters.cjs');

async function dismissPrivacyNotice(page, key) {
  await page.waitForSelector('#privacy-dialog');
  if (key) await page.keyboard.press(key);
  else await page.click('#privacy-continue');
  await page.waitForSelector('#privacy-dialog', { state: 'hidden' });
}

async function checkPrivacyNotice(context) {
  const errors = [];
  let gradeRequests = 0;
  context.setDefaultTimeout(5000);
  await context.route('**/api/grades', route => {
    gradeRequests += 1;
    return route.abort();
  });
  const open = async () => {
    const page = await context.newPage();
    page.on('pageerror', error => errors.push(error.message));
    await page.goto('http://127.0.0.1:' + (Number(process.env.PORT) || 3000));
    await page.waitForSelector('#privacy-dialog');
    return page;
  };
  const assertAbsentAfterReload = async page => {
    await page.reload();
    assert.equal(await page.isVisible('#privacy-dialog'), false);
  };

  for (const key of [null, 'Escape']) {
    const page = await open();
    const dialog = page.locator('#privacy-dialog');
    assert.ok(await dialog.evaluate(element => element.matches(':modal')));
    assert.match(await dialog.innerText(), /doesn[’']t save your username or password/i);
    assert.match(await dialog.innerText(), /server forwards both to the CumulusOne MyVSU Student Portal/);
    assert.equal((await page.locator('#privacy-continue').innerText()).trim(), 'Got it');
    await dismissPrivacyNotice(page, key);
    assert.ok(await page.isVisible('#welcome'));
    assert.match(await page.locator('.login-card .muted').innerText(), /CumulusOne MyVSU Student Portal/);
    await assertAbsentAfterReload(page);
    await page.click('#manual-mode');
    await page.click('#logout');
    await page.waitForSelector('#welcome');
    assert.equal(await page.isVisible('#privacy-dialog'), false);
    await page.close();
  }

  const manual = await open();
  await manual.setViewportSize({ width: 320, height: 568 });
  assert.ok(await manual.locator('#privacy-dialog').evaluate(el =>
    el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight));
  await manual.click('#privacy-manual');
  await manual.waitForSelector('#dashboard');
  assert.equal(await manual.isVisible('#privacy-dialog'), false);
  assert.equal(await manual.isVisible('#welcome'), false);
  await manual.click('#logout');
  await assertAbsentAfterReload(manual);
  const restricted = await context.newPage();
  restricted.on('pageerror', error => errors.push(error.message));
  await restricted.addInitScript(() => {
    for (const name of ['localStorage', 'sessionStorage']) {
      Object.defineProperty(window, name, { get() { throw new DOMException('Disabled', 'SecurityError'); } });
    }
  });
  await restricted.goto(manual.url());
  await restricted.click('#privacy-dialog .icon-button');
  await restricted.click('#manual-mode');
  await restricted.click('#logout');
  assert.equal(await restricted.isVisible('#privacy-dialog'), false);
  await restricted.close();
  assert.equal(gradeRequests, 0);
  assert.deepEqual(errors, []);
}

async function check(page) {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/api/grades', route => route.abort());
  await page.goto('http://127.0.0.1:' + (Number(process.env.PORT) || 3000));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await dismissPrivacyNotice(page, 'Escape');
  const read = selector => page.locator(selector).innerText();
  const add = async (code, units, grade, cancel = false) => {
    await page.click('#add-subject-open');
    await page.fill('#manual-semester', 'First semester');
    await page.fill('#manual-code', code);
    await page.fill('#manual-units', units);
    await page.fill('#manual-grade', grade);
    if (cancel) await page.click('#subject-form .secondary-button');
    else await page.press('#manual-grade', 'Enter');
    await page.waitForSelector('#subject-dialog', { state: 'hidden' });
  };
  for (const width of [1440, 820, 390, 320]) {
    await page.setViewportSize({ width, height: 840 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  }
  await page.click('#menu');
  await page.click('a[href="#honors"]');
  assert.equal(await page.getAttribute('#menu', 'aria-expanded'), 'false');
  await page.click('#manual-mode');
  await add('CANCEL', '3', '1', true);
  assert.equal(await page.locator('.semester').count(), 0);
  await add('CS 101', '3', '1.50');
  await add('MATH 101', '2', '2');
  await add('ENG 101', '3', '');
  assert.equal(await read('#cumulative-gwa'), '1.700');
  assert.equal(await read('#pending-units'), '3');
  await page.click('button[data-view="planner"]');
  await page.fill('#remaining-units', '30');
  assert.match(await read('.target:first-child strong'), /1.116 or better/);
  await page.fill('#remaining-units', '5');
  assert.match(await read('.target:last-child strong'), /1.800/);
  await page.click('button[data-view="records"]');
  await page.locator('.subject-include').first().uncheck();
  assert.equal(await read('#cumulative-gwa'), '2.000');
  await page.click('#settings-toggle');
  await page.check('#remember-snapshot');
  await page.keyboard.press('Escape');
  await page.reload();
  assert.equal(await read('#cumulative-gwa'), '2.000');
  await page.locator('.remove-subject').nth(1).click();
  assert.equal(await read('#counted-units'), '0');
  await page.click('#settings-toggle');
  await page.click('#clear-data');
  await page.reload();
  await page.waitForSelector('#welcome');
  assert.equal(await page.isVisible('#privacy-dialog'), false);
  // Intercept every import. The earlier abort route remains a guard against real requests.
  async function mockImport(final) {
    const subjects = [{ code: 'TEST', units: 3, approved: true, credited: true, academic: true, final }];
    await page.route('**/api/grades', route => route.fulfill({
      json: { semesters: [{ id: 'test', name: 'First', subjects }] },
    }), { times: 1 });
    await page.fill('#username', 'synthetic');
    await page.fill('#password', 'synthetic');
    await page.click('#login-button');
    await page.waitForSelector('#dashboard');
    assert.equal(await page.inputValue('#password'), '');
  }
  await mockImport(1.5);
  await page.click('#settings-toggle');
  await page.check('#remember-snapshot');
  await page.click('#settings-close');
  await page.click('#refresh-all');
  assert.ok(await page.isChecked('#refresh-remember'));
  await mockImport(1.25);
  await page.reload();
  assert.equal(await read('#cumulative-gwa'), '1.250');
  await page.click('#logout');
  await page.click('#manual-mode');
  await page.click('#settings-toggle');
  await page.check('#remember-snapshot');
  await page.reload();
  assert.equal(await read('#cumulative-gwa'), '1.250');
  assert.deepEqual(errors, []);
}

async function checkPopulatedDashboard(page) {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/api/grades', route => route.abort());
  await page.goto('http://127.0.0.1:' + (Number(process.env.PORT) || 3000));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await dismissPrivacyNotice(page);

  const read = selector => page.locator(selector).innerText();
  const visibleSemesters = page.locator('#semester-list details.semester:visible');
  const openVisibleSemesters = page.locator('#semester-list details.semester[open]:visible');
  const visibleRows = page.locator('#semester-list details.semester:visible .subject-include:visible');
  const clearFilters = page.locator('#clear-filters');
  const noResults = page.locator('#no-results');

  await page.route('**/api/grades', route => route.fulfill({
    json: { semesters: sampleSemesters, syncedAt: '2026-12-23T08:00:00.000Z' },
  }), { times: 1 });
  await page.fill('#username', 'synthetic');
  await page.fill('#password', 'synthetic');
  await page.click('#login-button');
  await page.waitForSelector('#dashboard');
  assert.equal(await page.inputValue('#password'), '');
  assert.equal(await page.inputValue('#username'), '');

  const baseline = {
    gwa: await read('#cumulative-gwa'),
    counted: await read('#counted-units'),
    pending: await read('#pending-units'),
    semesters: await read('#record-count'),
  };
  assert.equal(baseline.gwa, '1.498');
  assert.equal(baseline.counted, '105');
  assert.equal(baseline.pending, '6');
  assert.equal(baseline.semesters, '6');
  assert.equal(await visibleSemesters.count(), 6);
  assert.equal(await clearFilters.isVisible(), false);
  assert.equal(await noResults.isVisible(), false);

  const assertTotalsUnchanged = async () => {
    assert.equal(await read('#cumulative-gwa'), baseline.gwa);
    assert.equal(await read('#counted-units'), baseline.counted);
    assert.equal(await read('#pending-units'), baseline.pending);
    assert.equal(await read('#record-count'), baseline.semesters);
  };

  for (const width of [320, 390, 820, 1440]) {
    await page.setViewportSize({ width, height: 840 });
    assert.ok(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      `signed-in dashboard overflows horizontally at ${width}px`,
    );
  }

  // ResizeObserver replaces the SVG after switching back from the mobile view.
  await page.waitForSelector('#history-chart circle');
  const plotted = await page.evaluate(() =>
    [...document.querySelectorAll('#history-chart a[data-jump]')].map(anchor => ({
      y: anchor.querySelector('circle').getBoundingClientRect().top,
      gwa: Number(anchor.querySelector('.plot-value').textContent),
    })).sort((a, b) => a.gwa - b.gwa));
  assert.equal(plotted.length, Number(baseline.semesters));
  assert.ok(new Set(plotted.map(point => point.gwa)).size >= 2, 'fixture needs distinct averages');
  plotted.slice(1).forEach((point, i) => {
    if (point.gwa > plotted[i].gwa) assert.ok(plotted[i].y > point.y, 'lower GWA must plot lower');
  });
  const chartLines = () => page.locator('#history-chart line[data-grade]').evaluateAll(
    lines => lines.map(line => Number(line.dataset.grade)),
  );
  const plotHeight = () => page.locator('#history-chart circle').evaluateAll(circles => {
    const positions = circles.map(circle => Number(circle.getAttribute('cy')));
    return Math.max(...positions) - Math.min(...positions);
  });
  assert.deepEqual(await chartLines(), [1, 1.2, 1.45, 1.75, 2]);
  const fitHeight = await plotHeight();
  await page.getByRole('button', { name: 'Full scale' }).click();
  assert.deepEqual(await chartLines(), [1, 1.2, 1.45, 1.75, 2, 2.5, 3, 4, 5]);
  assert.ok(fitHeight > 2 * await plotHeight(), 'fitted view should spread out the sample grades');
  await page.getByRole('button', { name: 'Fit grades' }).click();
  assert.equal(await plotHeight(), fitHeight);
  assert.equal(await page.locator('#history-chart .plot-danger').count(), 0);
  await assertTotalsUnchanged();

  // Search by code across closed older terms.
  await page.fill('#subject-search', 'MATH 10');
  assert.equal(await visibleSemesters.count(), 2);
  assert.equal(await openVisibleSemesters.count(), 2);
  assert.equal(await visibleRows.count(), 2);
  assert.equal(await clearFilters.isVisible(), true);
  assert.equal(await noResults.isVisible(), false);
  await assertTotalsUnchanged();

  // Search by title across terms (case-insensitive).
  await page.fill('#subject-search', 'calculus');
  assert.equal(await visibleSemesters.count(), 2);
  assert.equal(await openVisibleSemesters.count(), 2);
  assert.equal(await visibleRows.count(), 2);
  assert.equal(await clearFilters.isVisible(), true);
  assert.equal(await noResults.isVisible(), false);
  await assertTotalsUnchanged();

  // Empty search shows #no-results and keeps totals unchanged.
  await page.fill('#subject-search', 'ZZZ-NONEXISTENT-999');
  assert.equal(await visibleSemesters.count(), 0);
  assert.equal(await visibleRows.count(), 0);
  assert.equal(await noResults.isVisible(), true);
  assert.equal(await clearFilters.isVisible(), true);
  await assertTotalsUnchanged();

  // Clear restores full list and hides filter reset controls.
  await clearFilters.click();
  assert.equal(await page.inputValue('#subject-search'), '');
  assert.equal(await page.inputValue('#record-filter'), 'all');
  assert.equal(await clearFilters.isVisible(), false);
  assert.equal(await noResults.isVisible(), false);
  assert.equal(await visibleSemesters.count(), 6);
  await assertTotalsUnchanged();

  // Filter: pending (2 pending subjects in newest term).
  await page.selectOption('#record-filter', 'pending');
  assert.equal(await visibleSemesters.count(), 1);
  assert.equal(await openVisibleSemesters.count(), 1);
  assert.equal(await visibleRows.count(), 2);
  assert.equal(await page.locator('#semester-list details.semester:visible .subject-include:disabled:visible').count(), 2);
  assert.equal(await clearFilters.isVisible(), true);
  assert.equal(await noResults.isVisible(), false);
  await assertTotalsUnchanged();

  // Filter: excluded (PE and NSTP excluded under default legacy preset).
  await page.selectOption('#record-filter', 'excluded');
  const excludedTermCount = await visibleSemesters.count();
  assert.ok(excludedTermCount >= 5);
  assert.equal(await openVisibleSemesters.count(), excludedTermCount);
  assert.ok(await visibleRows.count() >= 7);
  assert.equal(await page.locator('#semester-list details.semester:visible .subject-include:checked:visible').count(), 0);
  const excludedText = await read('#semester-list');
  assert.match(excludedText, /PATHFIT 4/);
  assert.match(excludedText, /NSTP 1/);
  assert.doesNotMatch(excludedText, /CMSC 142/);
  assert.equal(await clearFilters.isVisible(), true);
  assert.equal(await noResults.isVisible(), false);
  await assertTotalsUnchanged();

  // Filter: review (fixture has no failures or review flags).
  await page.selectOption('#record-filter', 'review');
  assert.equal(await visibleSemesters.count(), 0);
  assert.equal(await visibleRows.count(), 0);
  assert.equal(await noResults.isVisible(), true);
  assert.equal(await clearFilters.isVisible(), true);
  await assertTotalsUnchanged();

  await clearFilters.click();
  assert.equal(await page.inputValue('#record-filter'), 'all');
  assert.equal(await clearFilters.isVisible(), false);
  assert.equal(await noResults.isVisible(), false);
  assert.equal(await visibleSemesters.count(), 6);

  // Inclusion toggle recalculates GWA and restores on re-check.
  const firstSemester = page.locator('#semester-list details.semester').first();
  if (!(await firstSemester.evaluate(element => element.open))) {
    await firstSemester.locator('summary').click();
  }
  const firstIncluded = firstSemester.locator('.subject-include:enabled').first();
  await firstIncluded.uncheck();
  assert.equal(await read('#cumulative-gwa'), '1.505');
  assert.equal(await read('#counted-units'), '102');
  await firstIncluded.check();
  assert.equal(await read('#cumulative-gwa'), baseline.gwa);
  assert.equal(await read('#counted-units'), baseline.counted);

  await page.click('#history-chart a[data-jump="2"]');
  assert.ok(await page.isVisible('#term-2[open] table'));
  await page.click('#add-subject-open');
  await page.selectOption('#existing-term', '2');
  await page.fill('#manual-code', 'SAMPLE 123');
  await page.fill('#manual-grade', '1.50');
  await page.press('#manual-grade', 'Enter');
  assert.match(await read('#term-2'), /SAMPLE 123/);
  assert.doesNotMatch(await read('#term-0'), /SAMPLE 123/);
  await page.click('#term-2 .remove-subject');
  await assertTotalsUnchanged();
  await page.click('#pending-link');
  assert.equal(await visibleRows.count(), 2);
  await page.click('#clear-filters');
  assert.deepEqual(errors, []);
}

async function checkTrendScale(page) {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const grades = [1, 2, 3, 3.25, 3.5, 5];
  const semesters = grades.map((grade, i) => ({
    id: `scale-${i}`,
    name: `Term ${i + 1}`,
    subjects: [{ code: `TEST ${i}`, units: 3, approved: true, credited: true, academic: true, final: grade }],
  }));
  await page.route('**/api/grades', route => route.fulfill({ json: { semesters } }));
  await page.goto('http://127.0.0.1:' + (Number(process.env.PORT) || 3000));
  await dismissPrivacyNotice(page);
  await page.fill('#username', 'synthetic');
  await page.fill('#password', 'synthetic');
  await page.click('#login-button');
  await page.waitForSelector('#history-chart circle');

  assert.deepEqual(
    await page.locator('#history-chart .plot-value').allTextContents(),
    grades.map(grade => grade.toFixed(3)),
  );
  const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 0.1, `${actual} != ${expected}`);
  const cy = await page.locator('#history-chart a[data-jump] circle')
    .evaluateAll(circles => circles.map(circle => Number(circle.getAttribute('cy'))));
  assert.equal(cy.length, grades.length);
  const [one, two, three, threeQuarter, threeHalf, five] = cy;
  assert.ok(one > three && three > five, 'lower numeric grades must plot lower');
  assert.ok(three - five < one - three, 'grades above 3 must be compressed');
  near(two, (one + three) / 2);
  near(threeQuarter, three + (five - three) * 0.125);
  near(threeHalf, three + (five - three) * 0.25);

  const lines = async () => new Map(await page.locator('#history-chart line[data-grade]').evaluateAll(elements =>
    elements.map(line => [Number(line.getAttribute('data-grade')), Number(line.getAttribute('y1'))]),
  ));
  const assertLines = async thresholds => {
    const positions = await lines();
    near(positions.get(1), one);
    near(positions.get(3), three);
    near(positions.get(5), five);
    for (const grade of thresholds) near(positions.get(grade), one + (three - one) * (grade - 1) / 2);
  };
  await assertLines([1.2, 1.45, 1.75]);

  const danger = page.locator('#history-chart rect.plot-danger');
  const top = Number(await danger.getAttribute('y'));
  near(top, five);
  near(top + Number(await danger.getAttribute('height')), three);

  await page.click('#settings-toggle');
  await page.fill('#cum-threshold', '1.900');
  await page.locator('#cum-threshold').blur();
  await assertLines([1.2, 1.45, 1.9]);
  assert.equal((await lines()).has(1.75), false);
  await page.fill('#cum-threshold', '1.750');
  await page.locator('#cum-threshold').blur();
  await assertLines([1.2, 1.45, 1.75]);
  await page.click('#settings-close');
  await page.setViewportSize({ width: 320, height: 800 });
  await page.click('button[data-view="trend"]');
  await page.waitForFunction(() => document.querySelector('.plot-scroll')?.scrollLeft > 0);
  const axis = page.locator('#history-chart .plot-axis');
  assert.match(await axis.textContent(), /Cum Laude 1\.750/);
  assert.ok(await axis.evaluate(svg => [...svg.querySelectorAll('text')].every(
    label => label.getBBox().x >= 0,
  )), 'guide labels must fit the mobile axis');
  const beforeScroll = await axis.boundingBox();
  await page.locator('.plot-scroll').evaluate(scroller => { scroller.scrollLeft = 0; });
  assert.deepEqual(await axis.boundingBox(), beforeScroll);
  await page.click('#history-chart a[data-jump="0"]');
  assert.ok(await page.isVisible('#term-0[open] table'));
  assert.deepEqual(errors, []);
}

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(5000);
    await check(page);
    await page.close();
    const notice = await browser.newContext();
    try {
      await checkPrivacyNotice(notice);
    } finally {
      await notice.close();
    }
    const isolated = await browser.newContext();
    try {
      const signedInPage = await isolated.newPage();
      signedInPage.setDefaultTimeout(5000);
      await checkPopulatedDashboard(signedInPage);
    } finally {
      await isolated.close();
    }
    const scale = await browser.newContext();
    try {
      const scalePage = await scale.newPage();
      scalePage.setDefaultTimeout(5000);
      await checkTrendScale(scalePage);
    } finally {
      await scale.close();
    }
    console.log('Planner UI smoke check passed.');
  } finally {
    await browser.close();
  }
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
