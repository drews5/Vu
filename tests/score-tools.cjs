const assert = require('node:assert/strict');

// Invoked on the practice-room fixture after resetting zoom to 100%. These
// checks use the actual controls on both touch and mouse viewports.
module.exports = async function scoreTools({ page, button, visible, check }) {
  const zoom = button('Choose zoom percentage');
  await zoom.click();
  const zoomList = page.getByRole('menu', { name: 'Zoom presets' });
  await visible(zoomList);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  assert.equal(await zoom.innerText(), '115%');
  await zoom.click();
  await page.keyboard.press('Escape');
  await zoomList.waitFor({ state: 'hidden' });
  assert(await zoom.evaluate(el => el === document.activeElement));
  await button('Zoom out').click();

  await page.locator('.vu-corner-page').click();
  const pages = page.getByRole('menu', { name: 'Jump to page' });
  await visible(pages);
  await check('page-menu');
  await page.keyboard.press('Escape');
  await pages.waitFor({ state: 'hidden' });

  await page.locator('.vu-corner-measure').click();
  await page.getByLabel('Measure number', { exact: true }).fill('99');
  await visible(page.getByText('Choose a measure from 1 to 33.'));
  assert(await button('Go').isDisabled());
  await check('invalid-measure');
  await page.keyboard.press('Escape');
  await visible(page.locator('.vu-corner-measure'));

  const spacing = await page.locator('.vu-score').evaluate(el => {
    const [left, mid, right, paper] = [
      '.vu-corner-left-bar', '.vu-corner-measure-wrap', '.vu-corner-zoom-wrap', '.vu-score-viewport',
    ].map(selector => el.querySelector(selector).getBoundingClientRect());
    return {
      leftGap: mid.left - left.right,
      rightGap: right.left - mid.right,
      bottomGap: paper.top - Math.max(left.bottom, mid.bottom, right.bottom),
    };
  });
  assert.ok(Object.values(spacing).every(gap => gap >= 0), 'Score toolbar collisions ' + JSON.stringify(spacing));

  // Never touch a user's real clipboard. Test both direct copy and manual
  // selection on browsers that disallow writing from an embedded reader.
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText(text) { window.testPracticeLink = text; } },
    });
  });
  await button('Practice settings').click();
  const settings = page.getByRole('dialog', { name: 'Practice settings' });
  await settings.getByRole('button', { name: 'Markers', exact: true }).click();
  const copy = settings.getByRole('button', { name: /^Copy link to / });
  await copy.click();
  await visible(settings.getByText(/Link copied for/));
  const url = new URL(await page.evaluate(() => window.testPracticeLink));
  assert.equal(url.pathname, '/rehearsal');
  assert.ok(url.searchParams.get('song'));
  assert.ok(Number(url.searchParams.get('m')) > 0);
  for (const key of url.searchParams.keys()) {
    assert.ok(['song', 'm', 'end', 'loop'].includes(key), 'Unexpected private parameter ' + key);
  }
  await page.evaluate(() => {
    navigator.clipboard.writeText = () => { throw new Error('Permission denied'); };
  });
  await copy.click();
  const manual = settings.getByLabel('Practice link to copy');
  await visible(manual);
  assert.equal(await manual.inputValue(), url.href);
  await check('copy-practice-link');
  await button('Close settings').click();
  await page.evaluate(() => { delete navigator.clipboard; delete window.testPracticeLink; });
};
