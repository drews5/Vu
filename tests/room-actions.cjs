// Optional additional cases for the member-smoke harness.
// Run ROOM_EXTENDED=1 node tests/member-smoke.cjs all against a production build.
const assert = require('node:assert/strict');

module.exports = async function roomActions({
  screen, officer, page, origin, visible, heading, check, button, account, controls, stats, data, songs,
}) {
  await page.goto(origin + '/rehearsal?song=body');
  await visible(heading('Body'));
  const search = page.locator('.vu-song-search input:visible').first();
  await page.keyboard.press('/');
  await visible(search);
  await page.waitForFunction(() => document.activeElement?.type === 'search');
  await search.fill('Body');
  await search.press('ArrowDown');
  assert.equal(await page.evaluate(() => document.activeElement?.querySelector('strong')?.textContent), 'Body');
  await page.keyboard.press('ArrowUp');
  assert.equal(await page.evaluate(() => document.activeElement?.type), 'search');
  await check('keyboard');
  await search.clear();
  await page.keyboard.press('Escape');
  await search.waitFor({ state: 'hidden' });

  // Begin with the two sections from queue(). The full-song addition
  // should survive starting the same rehearsal again by explicit ID.
  await page.goto(origin + '/rehearsal?library=1');
  await visible(search);
  await visible(heading('Body'));
  await button('Add Yellow to queue').click();
  await button('Undo').click();
  await visible(button('Add Yellow to queue'));
  await check('undo-add');
  await button('Add Yellow to queue').click();
  await page.getByRole('group', { name: 'Library view' }).getByRole('button', { name: /Queue/ }).click();
  const rows = page.locator('.vu-queue-row:visible');
  assert.equal(await rows.count(), 3);
  await button('Clear queue').click();
  await button('Clear').click();
  assert.equal(await rows.count(), 0);
  await button('Undo').click();
  assert.equal(await rows.count(), 3);
  await check('undo-clear');
  await button('Remove Yellow from queue').click();
  await button('Undo').click();
  assert.equal(await rows.count(), 3);
  await check('undo-remove');
  await page.goto(origin + '/rehearsal?plan=r1');
  await visible(heading('Body'));
  if (await button('Practice queue').getAttribute('aria-expanded') !== 'true') await button('Practice queue').click();
  await visible(rows);
  assert.equal(await rows.count(), 3);
  assert.match(await rows.last().innerText(), /Yellow/);
  await button('Loop Body m. 3–5').click();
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
    await account();
    await page.getByRole('menuitemcheckbox').click();
    await page.waitForFunction(() => !document.querySelector('.vu-add-song'));
    await check('preview-on');
    await account();
    await page.getByRole('menuitemcheckbox').click();
    await page.waitForFunction(() => !!document.querySelector('.vu-add-song'));
    await check('preview-off');
  }
  if (screen !== 'small') return;

  // Stress long names and a full queue on either side of each breakpoint.
  const size = page.viewportSize();
  const { settings, memberId } = data.practice;
  const name = data.state.member.name;
  const keys = ['part', 'score-part:queue', 'score-part:queue-active'];
  const prefixed = keys.map(key => 'vu-practice-v2:' + encodeURIComponent(memberId) + ':' + key);
  await page.waitForFunction(list => list.every(key => JSON.parse(localStorage.getItem(key))?.state !== 'pending'), prefixed);
  const previous = Object.fromEntries(keys.map(key => [key, settings[key]]));
  const local = await page.evaluate(list => list.map(key => [key, localStorage.getItem(key)]), prefixed);
  try {
    data.state.member.name = 'Alexandria-with-an-extremely-long-first-name Example';
    settings.part = 'An unusually long part name for testing';
    settings['score-part:queue'] = Array.from({ length: 100 }, (_, i) => ({ id: songs[0].id, start: i + 1, end: i + 5 }));
    settings['score-part:queue'][99].id = songs[3].id;
    settings['score-part:queue-active'] = songs[0].id + ':99:103';
    await page.goto(origin + '/rehearsal?queue=1');
    await visible(rows);
    assert.equal(await rows.count(), 100);
    const widths = [320, 342, 360, 366, 370, 385, 390, 401, 414, 416, 438, 499, 503, 569, 611, 701,
      768, 844, 929, 980, 1054, 1081, 1119, 1161, 1351, 1441, 1680, 1920];
    for (const width of widths) {
      await page.setViewportSize({ width, height: width < 600 ? 745 : 825 });
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true)))));
      const errors = await page.evaluate(() => {
        const [left, center, right] = [...document.querySelectorAll('.vu-rehearsal-bar > div')].map(e => e.getBoundingClientRect());
        const frame = document.querySelector('.vu-rehearsal-bar').getBoundingClientRect();
        const oversized = [...document.querySelectorAll('.vu-rehearsal-bar > div, .vu-library, .vu-library-scroll')]
          .filter(e => e.scrollWidth > e.clientWidth + 1).map(e => e.className);
        for (const link of document.querySelectorAll('.vu-rehearsal-bar .vu-bar-right > a')) {
          const bounds = link.getBoundingClientRect();
          for (const child of link.children) {
            const box = child.getBoundingClientRect();
            if (box.width && (box.left < bounds.left || box.right > bounds.right)) oversized.push(link.className);
          }
        }
        if (left.right > center.left + 1 || center.right > right.left + 1) oversized.push('overlap');
        if (left.left < 0 || right.right > frame.right) oversized.push('offscreen');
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
