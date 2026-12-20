// Exercise the same TypeScript helpers as the player without member data.
import assert from 'node:assert/strict';
import { createServer } from 'vite';

const vite = await createServer({
  configFile: false,
  server: { middlewareMode: true, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true },
  appType: 'custom',
});
try {
  const { nextPass, validRange, savedRanges, suggestedRange, restoreLoop, emptyLoop, formatLoopTime } = await vite.ssrLoadModule('/src/rehearsal/loopPlan.ts');
  const { getLoopRange } = await vite.ssrLoadModule('/src/rehearsal/chart.ts');
  const bars = (start, end) => ({ unit: 'measures', start, end });
  const seconds = (start, end) => ({ unit: 'seconds', start, end });

  // A phrase is inclusive of both measures, even at the end of a chart.
  const score = { times: [0, 1.7, 4, 5.1, 8.8] };
  assert.deepEqual(getLoopRange(score, 1, 4), [0, 8.8]);
  assert.deepEqual(getLoopRange(score, 4, 4), [5.1, 8.8]);
  assert.equal(validRange(bars(1, 4), 4), true);
  assert.equal(validRange(bars(4, 4), 4), true);
  for (const range of [
    bars(0, 4), bars(2, 5), bars(2, 1), bars(1.5, 2), bars(1, 2.5), bars(1, Infinity), bars(NaN, 2),
    seconds(-1, 1), seconds(0, 0.39), seconds(3, 4.1), { start: 1, end: 2, unit: 'bars' },
  ]) assert.equal(validRange(range, 4), false);
  assert.equal(validRange(bars(1, 4), NaN), false);
  assert.equal(validRange(seconds(0, 0.4), 0.4), true);
  assert.equal(formatLoopTime(10.4), '0:10.4');
  assert.equal(formatLoopTime(59.99), '1:00');
  assert.equal(validRange(seconds(3.6, 4), 4), true);

  assert.deepEqual(suggestedRange('measures', 4.9, 10), bars(4, 7));
  assert.deepEqual(suggestedRange('measures', 12, 10, 8), bars(10, 10));
  assert.deepEqual(suggestedRange('measures', -1, 10, 1), bars(1, 1));
  assert.deepEqual(suggestedRange('seconds', 6, 30), seconds(6, 16));
  assert.deepEqual(suggestedRange('seconds', 12.67, 12.67), seconds(12.2, 12.6));
  assert.deepEqual(suggestedRange('seconds', 2.55, 15.49, 5), seconds(2.5, 7.5));

  // Playback should finish after exactly N passes and preserve the starting
  // speed for "Repeat drill". Reaching 100% stops the ramp, not the loop.
  const plan = Object.freeze({ ...bars(2, 4), passes: 3, speed: 0.8, countIn: true, ramp: true, alternate: false });
  const first = Object.freeze({ plan, pass: 1, speed: 0.8 });
  const second = nextPass(first);
  const third = nextPass(second);
  assert.deepEqual(second, { plan, pass: 2, speed: 0.85 });
  assert.deepEqual(third, { plan, pass: 3, speed: 0.9 });
  assert.equal(nextPass(third), null);
  assert.equal(third.plan.speed, first.speed);
  assert.equal(nextPass({ ...first, speed: 0.98 }).speed, 1);
  assert.equal(nextPass({ ...first, speed: 1.2 }).speed, 1.2);
  assert.equal(nextPass({ ...first, plan: { ...plan, ramp: false } }).speed, 0.8);
  let continuous = { ...first, plan: { ...plan, passes: 0, alternate: true } };
  for (let i = 0; i < 1000; i++) continuous = nextPass(continuous);
  assert.equal(continuous.pass, 1001);
  assert.equal(continuous.speed, 1);
  assert.equal(continuous.plan.alternate, true);

  // Local profile garbage must never turn into an unsafe seek. A short
  // duration in score time can be longer than 0.4s on a slow recording.
  const active = { a: 0, b: 1.25, enabled: true };
  assert.deepEqual(restoreLoop(active), active);
  assert.deepEqual(restoreLoop({ ...active, enabled: 'false' }), { ...active, enabled: false });
  assert.deepEqual(restoreLoop({ ...active, b: null }), { a: 0, b: null, enabled: false });
  for (const bad of [null, true, '', {}, { a: 'start' }, { a: -1, b: 5 }, { a: 6, b: 3 }, { a: 0, b: Infinity }]) {
    assert.deepEqual(restoreLoop(bad), emptyLoop);
  }
  assert.deepEqual(savedRanges({}), []);
  assert.deepEqual(savedRanges(null), []);
  assert.deepEqual(savedRanges([
    null, false, 17, 'bad', {}, bars(0, 5), seconds(1, 0), seconds(NaN, 3),
    { ...bars(1, 2), extra: 'drop' }, seconds(0, 0.2),
  ]), [bars(1, 2), seconds(0, 0.2)]);
  const many = Array.from({ length: 24 }, (_, i) => bars(i + 1, i + 2));
  assert.deepEqual(savedRanges(many), many.slice(0, 20));
  console.log('Loop bounds, timing, presets, pass counts, tempo, saved ranges and profile recovery checks passed.');
} finally {
  await vite.close();
}
