// Piano controls while music is moving. Build first, then run
// node tests/piano-room.cjs. All member and media responses are synthetic.
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { intercept, fixture, preparedSong, songs, origin, token, sessionKey, memberKey, memberId } = require('./member-smoke.cjs');

const tracks = Object.fromEntries(['Solo', 'Tenor', 'Bass'].map((name, k) => [name,
  Array.from({ length: 32 }, (_, i) => ({ pitch: 67 - k * 7, start: i / 2, end: i / 2 + 0.45, velocity: 0.63 }))]));

async function main() {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
  try {
    const ctx = await browser.newContext({ viewport: { width: 1200, height: 800 }, serviceWorkers: 'block', timezoneId: 'America/Chicago' });
    ctx.setDefaultTimeout(8000);
    stats = { calls: {}, errors: [], pdfRequests: 0 };
    ctx.on('weberror', event => stats.errors.push(String(event.error()?.stack || event.error())));
    const data = fixture(true);
    data.tracks = tracks;
    data.practice.settings['director-mode'] = true;
    data.songs = { songs: [preparedSong('Arrangement'), ...songs.slice(1)] };
    await intercept(ctx, data, stats, new Set(), {});
    const page = await ctx.newPage();
    await page.addInitScript(({ token, sessionKey, memberKey, memberId }) => {
      localStorage.setItem(sessionKey, token);
      localStorage.setItem(memberKey, memberId);
    }, { token, sessionKey, memberKey, memberId });
    const button = name => page.getByRole('button', { name, exact: true }).first();
    const source = name => page.locator('.vu-transport[data-source=' + name + ']').waitFor();
    const position = () => page.getByRole('slider', { name: 'Playback position' }).inputValue().then(Number);
    const pass = page.locator('.vu-pass-count');
    await page.goto(origin + '/rehearsal?song=arrangement');
    await source('piano');

    // Each pass speeds up and every other one drops the singer's part.
    await button('Loop trainer').click();
    const trainer = page.getByRole('dialog', { name: 'Loop trainer' });
    await trainer.getByLabel('First measure', { exact: true }).fill('2');
    await trainer.getByLabel('Last measure', { exact: true }).fill('2');
    await button('3 passes').click();
    await trainer.getByRole('checkbox', { name: /Add 5% each pass/ }).check();
    await trainer.getByRole('checkbox', { name: /Mute Tenor/ }).check();
    await button('Start loop').click();
    for (const text of [/Pass 1\/3 · 80% · With me/, /Pass 2\/3 · 85% · Without me/, /Pass 3\/3 · 90% · With me/]) await pass.filter({ hasText: text }).waitFor();
    await page.getByText(/3 passes complete/).waitFor();
    await button('Play').waitFor();
    assert.equal(await position(), 2, 'A finished drill waits at its first beat');
    await button('Clear loop').click();

    // Seeking, speed and source changes all happen without stopping.
    await button('Play').click();
    await button('Pause').waitFor();
    await page.getByRole('slider', { name: 'Playback position' }).fill('6');
    await page.waitForFunction(() => Number(document.querySelector('[aria-label="Playback position"]').value) > 6.4);
    assert(await position() < 9);
    await button('Practice settings').click();
    await button('Mixer').click();
    await button('Recordings').click();
    await source('recording');
    await page.waitForFunction(() => { const a = document.querySelector('audio'); return a && !a.paused && a.currentTime > 6.5; });
    await button('Piano').click();
    await source('piano');
    await page.locator('.vu-transport[data-playing]').waitFor();
    assert(await position() > 6.5, 'Switching sources keeps the place');
    await button('Close settings').click();
    await button('Pause').click();

    // A cancelled count-in must not start the music later.
    await button('Practice settings').click();
    await button('Playback').click();
    await button('Count-in').click();
    await button('Close settings').click();
    await button('Play').click();
    await button('Cancel count-in').click();
    const held = await position();
    assert.equal(held % 2, 0, 'A count-in leads into a downbeat');
    await page.waitForTimeout(2600);
    await button('Play').waitFor();
    assert.equal(await position(), held);
    await button('Play').click();
    await page.locator('.vu-count').waitFor();
    await page.locator('.vu-transport[data-playing]').waitFor();
    assert.equal(await page.locator('.vu-count').count(), 0);

    // Reaching the end stops, and Play starts over.
    await page.getByRole('slider', { name: 'Playback position' }).fill('15.6');
    await button('Play').waitFor();
    await button('Hear the next Tenor note').click();

    // Leave while playing.
    await button('Play').click();
    await page.locator('.vu-transport[data-playing]').waitFor();
    await page.goto(origin + '/s');
    await page.getByText(/Room 105/).first().waitFor();
    assert.deepEqual(stats.errors, []);
    console.log('PASS piano drills, seeking, source changes, count-in, ending and leaving');
  } catch (error) {
    console.error(stats?.errors ?? '');
    throw error;
  } finally { await browser.close(); }
}
let stats;
main().catch(error => { console.error(error); process.exitCode = 1; });
