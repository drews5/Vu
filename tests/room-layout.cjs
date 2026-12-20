// SCORE_LAYOUT=1 node tests/member-smoke.cjs all
// Measure the same prepared arrangement at rest, with the library closed.
const assert = require('node:assert/strict');
// Measured with these exact fixtures in the pre-redesign production build.
const before = { desktop: [618, 26], phone: [562, 23], small: [286, 23], landscape: [153, 24] };

module.exports = async function roomLayout({ page, origin, stats, data, preparedSong, check, waitForSheet, baseline }) {
  stats.layout = {};
  for (const [variant, title] of [
    ['short', 'Arrangement'],
    ['long', 'Across the Very Long Bridge in Minneapolis (UninterruptedExtendedRehearsalVersion)'],
  ]) {
    const song = preparedSong(title);
    data.songs = { songs: [song] };
    await page.goto(origin + '/rehearsal?song=' + song.id);
    await waitForSheet();
    if (baseline) await page.getByRole('heading', { name: title, exact: true }).first().waitFor();
    else await page.getByRole('button', { name: 'Song options: ' + title, exact: true }).waitFor();
    const close = page.getByRole('button', { name: 'Hide song library', exact: true });
    if (await close.isVisible()) await close.click();
    await page.locator('.vu-song-search input:visible').first().waitFor({ state: 'hidden' });
    await check('layout-' + variant);
    const result = await page.evaluate(() => {
      const viewport = document.querySelector('.vu-score-viewport').getBoundingClientRect();
      const transport = document.querySelector('.vu-transport').getBoundingClientRect();
      const top = Math.max(0, viewport.top);
      const bottom = Math.min(innerHeight, viewport.bottom, transport.top);
      const errors = [];
      const names = [];
      // Count exposed controls, regardless of enabled state. Measure hit
      // regions on the music itself are part of the score, not its toolbar.
      for (const el of document.querySelectorAll('button, input, select, a[href], [role="slider"]')) {
        if (el.closest('.vu-score-page')) continue;
        const r = el.getBoundingClientRect();
        if (r.width < 8 || r.height < 8 || !el.checkVisibility({ opacityProperty: !el.matches('select'), visibilityProperty: true })) continue;
        const label = el.getAttribute('aria-label') || el.title || el.innerText?.trim() || el.className;
        if (r.left < -1 || r.right > innerWidth + 1) errors.push('clipped ' + label);
        if (r.bottom <= 0 || r.top >= innerHeight) continue;
        const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        if (el.contains(hit) || el.disabled) names.push(label);
        else if (getComputedStyle(el).pointerEvents !== 'none') errors.push('obscured ' + label);
      }
      for (const row of document.querySelectorAll('.vu-rehearsal-bar, #vu-song-slot, .vu-song-main-row, .vu-score-tools, .vu-transport')) {
        if (row.clientWidth && row.scrollWidth > row.clientWidth + 1) errors.push('overflow ' + (row.id || row.className));
      }
      const height = Math.round(bottom - top);
      return { height, percent: Math.round(1000 * height / innerHeight) / 10,
        controls: names.length, errors, names };
    });
    if (!process.env.TRACE_CONTROLS) delete result.names;
    stats.layout[variant] = result;
    if (baseline) continue;
    assert.deepEqual(result.errors, [], 'Controls must remain visible at ' + stats.screen + ' width');
    const [height, controls] = before[stats.screen];
    assert(result.height > height, 'More score space should be available than before');
    assert(result.controls < controls, 'The permanent controls should be reduced');
    if (variant === 'long') {
      assert.equal(result.controls, stats.layout.short.controls, 'Long titles must not hide controls');
      assert(result.height >= stats.layout.short.height - 1, 'Long titles must not reduce score space');
    }
  }
};
