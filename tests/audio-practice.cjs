const assert = require('node:assert/strict');

// Additional practice checks for a recording with no score, measures or
// section timings. The fixture includes a real 90-second synthetic WAV.
module.exports = async function audioPractice({ page, button, visible, check, songs, origin }) {
  await page.goto(origin + '/rehearsal?song=' + songs[3].id + '&t=10');
  const audio = page.getByRole('region', { name: 'Audio practice' });
  await visible(audio);
  await page.waitForFunction(() => Math.abs(document.querySelector('audio')?.currentTime - 10) < .05);
  await audio.getByRole('button', { name: 'Bookmark', exact: true }).click();
  await button('Edit bookmark 0:10').click();
  await audio.getByLabel('Note for 0:10').fill('Come in softly');
  await button('Save note').click();
  await visible(audio.getByText('Come in softly'));
  await button('Skip ahead 5 seconds').click();
  await visible(audio.getByText('0:15', { exact: true }));
  await audio.getByText('Come in softly').click();
  await page.waitForFunction(() => Math.abs(document.querySelector('audio')?.currentTime - 10) < .05);
  await check('audio-bookmark');
  await button('Remove bookmark 0:10').click();
  await button('Keep').click();
  await visible(audio.getByText('Come in softly'));

  await button('Loop from here').click();
  const trainer = page.getByRole('dialog', { name: 'Loop trainer' });
  await visible(trainer);
  assert.equal(await trainer.getByLabel('Start (seconds)', { exact: true }).inputValue(), '10');
  const end = trainer.getByLabel('End (seconds)', { exact: true });
  await end.fill('10.3');
  assert(await button('Start loop').isDisabled());
  await end.fill('10.4');
  await button('Save range').click();
  await button('3 passes').click();
  await check('audio-loop');
  await button('Start loop').click();
  await visible(button('Repeat drill'));
  assert(await page.locator('audio').first().evaluate(el => el.paused));
  await check('audio-drill-complete');
  await button('Clear loop').click();
  await page.reload();
  await visible(audio.getByText('Come in softly'));
  await button('Loop from here').click();
  await visible(trainer.getByRole('group', { name: 'Saved ranges' }));
  await button('Close loop trainer').click();
  await button('Remove bookmark 0:10').click();
  await audio.getByRole('button', { name: 'Remove', exact: true }).click();
  await audio.getByText('Come in softly').waitFor({ state: 'hidden' });
  await check('audio-drill-reloaded');
};
