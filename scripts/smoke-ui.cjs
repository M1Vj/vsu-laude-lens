// Optional browser regression check against the loopback dev server.
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const sampleSemesters = require('./sample-semesters.cjs');

async function check(page) {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/api/grades', route => route.abort());
  await page.goto('http://127.0.0.1:' + (Number(process.env.PORT) || 3000));
  await page.emulateMedia({ reducedMotion: 'reduce' });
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

  const plotted = await page.locator('#history-chart a[data-jump]').evaluateAll(anchors =>
    anchors.map(anchor => ({
      y: anchor.querySelector('circle').getBoundingClientRect().top,
      gwa: Number(anchor.querySelector('.plot-value').textContent),
    })).sort((a, b) => a.gwa - b.gwa));
  assert.equal(plotted.length, Number(baseline.semesters));
  assert.ok(new Set(plotted.map(point => point.gwa)).size >= 2, 'fixture needs distinct averages');
  plotted.slice(1).forEach((point, i) => {
    if (point.gwa > plotted[i].gwa) assert.ok(plotted[i].y > point.y, 'lower GWA must plot lower');
  });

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

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(5000);
    await check(page);
    await page.close();
    const isolated = await browser.newContext();
    try {
      const signedInPage = await isolated.newPage();
      signedInPage.setDefaultTimeout(5000);
      await checkPopulatedDashboard(signedInPage);
    } finally {
      await isolated.close();
    }
    console.log('Planner UI smoke check passed.');
  } finally {
    await browser.close();
  }
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
