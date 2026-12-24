// Fullscreen as a music stand: page turns, pedals, controls and director tools.
// Build first, then run node tests/music-stand.cjs. All data is synthetic.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { chromium } = require('playwright');
const { intercept, fixture, preparedScore, preparedSong, songs, origin, token, sessionKey, memberKey, memberId } = require('./member-smoke.cjs');

const shots = process.env.SHOTS;
const screens = {
  phone: { width: 390, height: 844, touch: true, spread: 0 },
  tablet: { width: 820, height: 1180, touch: true, spread: 1 },
  laptop: { width: 1366, height: 820, touch: false, spread: 2 },
};

async function run(browser, name, director) {
  const { width, height, touch, spread } = screens[name];
  const ctx = await browser.newContext({ viewport: { width, height }, hasTouch: touch, isMobile: touch,
    serviceWorkers: 'block', reducedMotion: 'reduce', timezoneId: 'America/Chicago' });
  ctx.setDefaultTimeout(8000);
  const errors = [];
  ctx.on('weberror', event => errors.push(String(event.error()?.stack || event.error())));
  const data = fixture(true);
  data.state.member.role = director ? 'officer' : 'member';
  data.practice.settings['director-mode'] = director;
  data.songs = { songs: [preparedSong('Arrangement'), ...songs.slice(1)] };
  await intercept(ctx, data, { calls: {}, errors, pdfRequests: 0 }, new Set(), {});
  await ctx.route('**/vu_hub_score_edition', route => route.fulfill({
    json: preparedScore(route.request().postDataJSON().p_layout, true, undefined, 6), headers: { 'access-control-allow-origin': '*' },
  }));
  const page = await ctx.newPage();
  await page.addInitScript(({ token, sessionKey, memberKey, memberId }) => {
    localStorage.setItem(sessionKey, token);
    localStorage.setItem(memberKey, memberId);
    window.wakeLocks = 0;
    Object.defineProperty(navigator, 'wakeLock', { value: { request: async () => {
      window.wakeLocks++;
      return { release: async () => { window.wakeLocks--; } };
    } } });
  }, { token, sessionKey, memberKey, memberId });
  const button = label => page.getByRole('button', { name: label, exact: true }).first();
  const top = () => page.locator('.vu-score-viewport').evaluate(el => Math.round(el.scrollTop));
  const position = () => page.locator('[aria-label="Playback position"]').inputValue().then(Number);
  const tap = async across => { await page.mouse.click(width * across, height * .5); await page.waitForTimeout(120); };
  const shot = label => shots && page.screenshot({ path: shots + '/stand-' + name + '-' + label + '.jpg', quality: 80 });

  await page.goto(origin + '/rehearsal?song=arrangement');
  await page.locator('.vu-transport[data-source=piano]').waitFor();
  await page.waitForFunction(() => document.querySelectorAll('.vu-score-page').length === 6);
  assert.equal(await page.locator('.listen-pitch').count(), director ? 1 : 0, 'Only directors get the pitch button');
  await button('Fullscreen').click();
  await button('Show song controls').waitFor();
  await page.waitForTimeout(300);
  assert.equal(await page.evaluate(() => window.wakeLocks), 1, 'The screen stays on while the score is open');
  assert.equal(await page.locator('.vu-transport').isVisible(), false);
  const view = await page.locator('.vu-score-viewport').boundingBox();
  assert.deepEqual([view.y, Math.round(view.height)], [0, height], 'Only the page is left on screen');
  await shot('open');

  // Whole pages when they fit, otherwise the next line that was cut off.
  const pages = await page.locator('.vu-score-page').evaluateAll(els => els.map(el => el.getBoundingClientRect()).map(r => [r.left, r.top, r.height]));
  if (spread) assert(pages.every(([, , h]) => h <= height + 1), 'A page fits the screen');
  assert.equal(pages.filter(([, y]) => Math.abs(y - pages[0][1]) < 2).length, Math.max(1, spread), 'Pages side by side');
  const visited = [await top()];
  for (let turn = 0; turn < 12; turn++) {
    await (turn % 2 ? page.keyboard.press('PageDown').then(() => page.waitForTimeout(120)) : tap(.92));
    const now = await top();
    if (now === visited.at(-1)) break;
    visited.push(now);
  }
  assert(visited.length >= (spread === 2 ? 3 : 5), 'Turned through the score: ' + visited);
  const end = await page.locator('.vu-score-viewport').evaluate(el => el.scrollHeight - el.clientHeight - el.scrollTop);
  assert(end < 4, 'The last turn reaches the end');
  // No line may be skipped: each one is fully seen at some stop.
  const lines = await page.locator('.vu-score-viewport').evaluate(el => [...el.querySelectorAll('.vu-score-page')].flatMap(p => {
    const y = p.getBoundingClientRect().top - el.getBoundingClientRect().top + el.scrollTop;
    return [56, 408].map(line => [y + line / 792 * p.offsetHeight, y + (line + 292) / 792 * p.offsetHeight]);
  }));
  for (const [from, to] of lines) assert(visited.some(y => y <= from + 1 && y + height >= to - 1), 'Skipped a line at ' + from + ' in ' + visited);
  await shot('end');
  for (let turn = 0; turn < 14 && await top() > 0; turn++) await (turn % 2 ? page.keyboard.press('ArrowLeft').then(() => page.waitForTimeout(120)) : tap(.08));
  assert.equal(await top(), 0, 'Turning back returns to the first page');
  assert.equal(await position(), 0, 'Turning pages never moves the playback position');

  // Controls lie over the page and leave the music where it was.
  await tap(.92);
  const line = () => page.locator('.vu-score-page').nth(2).evaluate(el => Math.round(el.getBoundingClientRect().top));
  const before = await line();
  await tap(.5);
  await button('Hide song controls').waitFor();
  assert(Math.abs(await line() - before) <= 1, before + ' to ' + await line() + ' at ' + await top() + '. Opening the controls does not move the page');
  await shot('controls');
  await button('Dark page').click();
  await button('Play').click();
  await page.locator('.vu-transport[data-playing]').waitFor({ state: 'attached' });
  await button('Show song controls').waitFor();
  await page.locator('.vu-stand-progress').waitFor();
  await shot('playing');
  await page.keyboard.press('k');
  await page.waitForTimeout(150);
  await button('Show song controls').focus();
  await page.keyboard.press('Enter');
  await button('Exit fullscreen').click();
  await button('Fullscreen').waitFor();
  await page.waitForFunction(() => window.wakeLocks === 0);

  // Hear your part, then say how well you know it.
  await page.locator('.vu-part-trigger').first().click();
  await button('Just me').click();
  assert.equal(await button('Just me').getAttribute('aria-pressed'), 'true');
  await button('My part loud').click();
  await page.keyboard.press('Escape');
  await button('Song options: Arrangement').click();
  await button('Off book').click();
  assert.equal(await button('Off book').getAttribute('aria-pressed'), 'true');
  await page.keyboard.press('Escape');
  assert.deepEqual(errors, []);
  await ctx.close();
}

(async () => {
  if (shots) fs.mkdirSync(shots, { recursive: true });
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
  try {
    for (const name of Object.keys(screens)) { await run(browser, name, name === 'laptop'); console.log('ok', name); }
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
