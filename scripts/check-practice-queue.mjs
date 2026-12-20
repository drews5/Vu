// Run offline against the production TypeScript helpers, without member data.
import assert from 'node:assert/strict';
import { createServer } from 'vite';

const vite = await createServer({
  configFile: false,
  server: { middlewareMode: true, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true },
  appType: 'custom',
});
try {
  const {
    cleanQueue, moveInQueue, prependPlan, queueKey, queueLimit, rangeName, serializeQueue,
  } = await vite.ssrLoadModule('/src/rehearsal/practiceQueue.ts');
  const { parseRehearsalTargets } = await vite.ssrLoadModule('/src/rehearsal/targets.ts');
  const songs = ['One', 'Two', 'Three'].map((title, i) => ({
    id: String(i + 1), title, collection: 'Spring', files: [{ key: 'private-file-' + i }],
  }));

  // A stale profile must never reopen an unpublished score. The same song
  // may appear multiple times when the director assigns different measures.
  const rows = cleanQueue([
    { id: 'removed' }, null, {}, '1', { id: '1', start: 7, end: 11 },
    { id: '2' }, { id: '2' }, { id: '1', start: 5 }, { id: '1', start: -1, end: -5 },
  ], songs);
  const keys = list => list.map(queueKey);
  assert.deepEqual(keys(rows), ['1:7:11', '2::', '1:5:', '1::']);
  assert.deepEqual(rows.map(rangeName), ['m. 7–11', 'Full song', 'From m. 5', 'Full song']);
  assert.deepEqual(keys(cleanQueue([{ id: '1', start: 7, end: 2 }, { id: '2', start: 3, end: 1e50 }], songs)), ['1:7:', '2:3:']);
  for (const value of [undefined, null, {}, '']) assert.deepEqual(cleanQueue(value, songs), []);
  const saved = JSON.parse(JSON.stringify(serializeQueue(rows)));
  assert.deepEqual(saved, [{ id: '1', start: 7, end: 11 }, { id: '2' }, { id: '1', start: 5 }, { id: '1' }]);
  assert.deepEqual(cleanQueue(saved, songs), rows);

  assert.deepEqual(keys(moveInQueue(rows, 1, -1)), ['2::', '1:7:11', '1:5:', '1::']);
  assert.deepEqual(keys(moveInQueue(rows, 1, 1)), ['1:7:11', '1:5:', '2::', '1::']);
  assert.equal(moveInQueue(rows, 0, -1), rows);
  assert.equal(moveInQueue(rows, rows.length - 1, 1), rows);

  // Plans prepend in rehearsal order and keep the singer's own additions.
  const targets = parseRehearsalTargets({
    id: 'rehearsal', targets: 'Two • One m. 2–6 • Three full song • Two\nMD Recap: One m. 9',
  }, songs);
  const next = prependPlan(rows, targets, songs);
  assert.deepEqual(keys(next), ['2::', '1:2:6', '3::', '1:7:11', '1:5:', '1::']);
  assert.deepEqual(prependPlan(next, targets, songs), next);
  assert.deepEqual(prependPlan(next, [{ song: { id: 'removed' } }], songs), []);
  const excess = Array.from({ length: queueLimit + 1 }, (_, i) => ({ id: '1', start: i + 1 }));
  const full = cleanQueue(excess, songs);
  assert.equal(full.length, queueLimit);
  assert.deepEqual(prependPlan(full, targets, songs), []);
  assert.deepEqual(prependPlan([], excess.map(({ start }) => ({ song: songs[0], startMeasure: start })), songs), []);
  assert.deepEqual(keys(rows), ['1:7:11', '2::', '1:5:', '1::']);
  console.log('Practice queue, target order, size limits and profile recovery checks passed.');
} finally {
  await vite.close();
}
