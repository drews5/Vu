// Optional additional cases for the member-smoke harness.
// Run ROOM_EXTENDED=1 node tests/member-smoke.cjs all against a production build.
const assert = require('node:assert/strict');

module.exports = async function roomActions({
  screen, officer, page, origin, visible, heading, check, button, controls, stats, data, songs, openPracticeMenu,
}) {
  await page.goto(origin + '/rehearsal?song=body');
  await visible(heading('Body'));
  const list = page.getByRole('dialog', { name: 'Songs' });
  const search = list.getByRole('searchbox', { name: 'Search songs' });
  await page.keyboard.press('/');
  await visible(search);
  await search.focus();
  await search.fill('Body');
  await search.press('ArrowDown');
  assert.equal(await page.evaluate(() => document.activeElement?.querySelector('strong')?.textContent), 'Body');
  await page.keyboard.press('ArrowUp');
  assert.equal(await page.evaluate(() => document.activeElement?.type), 'search');
  await check('keyboard');
  await page.keyboard.press('Escape');
  await list.waitFor({ state: 'hidden' });

  // A passage on the plan opens as a loop, from the list or an old link.
  await page.goto(origin + '/rehearsal?library=1');
  await visible(list);
  await list.locator('section').first().getByRole('button', { name: /Body/ }).click();
  await visible(button('Clear loop'));
  await check('launch-loop');

  const initialCalls = stats.calls.state || 0;
  controls.mismatchedMember = true;
  await page.reload();
  await visible(button('Retry'));
  assert.equal(await page.getByText(/Room 105/).count(), 0);
  assert.equal(await heading('Body').count(), 0);
  assert.equal(stats.calls.state || 0, initialCalls, 'Invalid accounts must never fall back to the legacy endpoint');
  await check('rejected-invalid');
  controls.mismatchedMember = false;
  await button('Retry').click();
  await visible(heading('Body'));
  await check('resumed-session');
  if (officer) {
    const edit = page.getByRole('menuitem', { name: 'Edit Body' });
    for (const [name, count] of [['preview-on', 0], ['preview-off', 1]]) {
      await openPracticeMenu();
      await page.getByRole('menuitemcheckbox').click();
      await visible(heading('Body'));
      await openPracticeMenu();
      await page.waitForFunction(n => [...document.querySelectorAll('[role=menuitem]')]
        .filter(item => /^Edit /.test(item.getAttribute('aria-label') || '')).length === n, count);
      assert.equal(await edit.count(), count);
      await check(name);
      await page.keyboard.press('Escape');
    }
  }
  if (screen !== 'small') return;

  // Stress long names on either side of each breakpoint.
  const size = page.viewportSize();
  const { settings, memberId } = data.practice;
  const name = data.state.member.name;
  const keys = ['part'];
  const prefixed = keys.map(key => 'vu-practice-v2:' + encodeURIComponent(memberId) + ':' + key);
  await page.waitForFunction(list => list.every(key => JSON.parse(localStorage.getItem(key))?.state !== 'pending'), prefixed);
  const previous = Object.fromEntries(keys.map(key => [key, settings[key]]));
  const local = await page.evaluate(list => list.map(key => [key, localStorage.getItem(key)]), prefixed);
  try {
    data.state.member.name = 'Alexandria-with-an-extremely-long-first-name Example';
    settings.part = 'An unusually long part name for testing';
    await page.goto(origin + '/rehearsal?song=' + songs[3].id);
    await visible(heading(songs[3].title));
    const widths = [320, 342, 360, 366, 370, 385, 390, 401, 414, 416, 438, 499, 503, 569, 611, 701,
      768, 844, 929, 980, 1054, 1081, 1119, 1161, 1351, 1441, 1680, 1920];
    for (const width of widths) {
      await page.setViewportSize({ width, height: width < 600 ? 745 : 825 });
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true)))));
      const errors = await page.evaluate(() => {
        const frame = document.querySelector('.vu-rehearsal-bar').getBoundingClientRect();
        const oversized = [...document.querySelectorAll('.vu-rehearsal-bar, .vu-song-main-row, .vu-transport')]
          .filter(e => e.scrollWidth > e.clientWidth + 1).map(e => e.className);
        const parts = [...document.querySelectorAll('.vu-rehearsal-bar button')].map(e => e.getBoundingClientRect())
          .filter(r => r.width > 0).sort((a, b) => a.left - b.left);
        parts.forEach((r, i) => {
          if (parts[i + 1] && r.right > parts[i + 1].left + 1) oversized.push('overlap');
          if (r.left < 0 || r.right > frame.right + 1) oversized.push('offscreen');
        });
        if (document.documentElement.scrollWidth > document.documentElement.clientWidth + 1) oversized.push('page');
        return oversized;
      });
      assert.deepEqual(errors, [], 'Room controls overflow at ' + width + 'px');
      if ([320, 366, 416, 701, 1081, 1161, 1351, 1680].includes(width)) await check('stress-' + width);
    }
  } finally {
    await page.setViewportSize(size);
    data.state.member.name = name;
    Object.assign(settings, previous);
    await page.evaluate(values => {
      for (const [key, value] of values) {
        if (value === null) localStorage.removeItem(key);
        else localStorage.setItem(key, value);
      }
    }, local);
  }
};
