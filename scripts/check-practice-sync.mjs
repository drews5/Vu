// No real member data, network calls, or wall-clock waits.
import assert from 'node:assert/strict';
import { createServer } from 'vite';

class Storage {
  #writes = 0;
  #full = false;
  get writes() { return this.#writes; }
  set full(value) { this.#full = value; }
  getItem(key) { return Object.hasOwn(this, key) ? this[key] : null; }
  setItem(key, value) {
    if (this.#full) throw Error('Quota exceeded');
    this.#writes++;
    this[key] = String(value);
  }
  removeItem(key) { delete this[key]; }
}
const timers = new Map();
let timerId = 0;
const browser = Object.assign(new EventTarget(), {
  setTimeout: (fn, delay) => {
    timers.set(++timerId, { fn, delay });
    return timerId;
  },
  clearTimeout: id => timers.delete(id),
});
function device() {
  const storage = new Storage();
  Object.defineProperty(globalThis, 'localStorage', { value: storage, configurable: true });
  Object.defineProperty(globalThis, 'navigator', { value: { onLine: true }, configurable: true });
  globalThis.window = browser;
  timers.clear();
  return storage;
}
const profile = (settings = {}, memberId = 'member-one') => ({ memberId, settings });
const requests = [];
const accept = async changes => {
  requests.push(changes);
  return profile(JSON.parse(JSON.stringify(changes)));
};
const current = () => true;

const vite = await createServer({
  configFile: false,
  server: { middlewareMode: true, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true },
  appType: 'custom',
});
try {
  const { createPracticeSync: store, withDeviceSettings: dashboard } =
    await vite.ssrLoadModule('/src/rehearsal/practiceSync.ts');
  const { compactStroke, mergeInk } = await vite.ssrLoadModule('/src/rehearsal/ink.tsx');
  const { normalizeDrawStrokes } = await vite.ssrLoadModule('/src/rehearsal/director.ts');

  // Independently added and erased strokes survive interleaved edits.
  const stroke = id => ({
    id, page: 1, tool: 'pen', color: '#101010', width: 2.8, aspect: 1,
    points: [[0.25, 0.5], [0.125, 1]], weights: 'ab', shape: 'line',
  });
  const [a, b, c, d] = ['a', 'b', 'c', 'd'].map(stroke);
  assert.deepEqual(mergeInk([a, b], [a, c], [b, d]), [d, c]);
  assert.deepEqual(mergeInk([a, b], [], [a, b, d]), [d]);
  assert.deepEqual(mergeInk([a], [a, c], [a, c, d]), [a, c, d]);
  assert.equal(compactStroke(a), compactStroke(a));
  assert.deepEqual(normalizeDrawStrokes({ strokes: [compactStroke(a)] }), [a]);
  const marked = Array.from({ length: 400 }, (_, i) => stroke(String(i)));
  const saved = { strokes: marked.map(compactStroke) };
  assert.ok(JSON.stringify(saved).length > 28500);
  assert.deepEqual(normalizeDrawStrokes(JSON.parse(JSON.stringify(saved))), marked);

  // Preserve unsent edits during migration. Don't show another singer's
  // settings, old director stats or drawings on the dashboard.
  const legacy = device();
  const oldKey = 'vu-rehearsal:account:member-one';
  legacy.setItem(oldKey, JSON.stringify({
    values: { part: 'Bass', 'time:one': 42, speed: 0.75 },
    pending: { part: 'Tenor', 'last-song': 'one', 'cues:one': { strokes: [] } },
  }));
  legacy.setItem('vu-rehearsal:score-part:usage-v1', '{"member":"Other"}');
  legacy.setItem('vu-rehearsal:blend-level', '0.33');
  legacy.setItem('vu-rehearsal:count-in', 'true');
  assert.deepEqual(dashboard(profile({ part: 'Alto' })).settings, {
    part: 'Tenor', 'last-song': 'one', 'time:one': 42,
  });
  const migrated = store(profile({ part: 'Alto', speed: 1 }), accept, current);
  assert.equal(legacy.getItem(oldKey), null);
  assert.equal(migrated.read('speed'), 1);
  assert.equal(migrated.read('part'), 'Tenor');
  assert.equal(migrated.read('blend-level'), 0.33);
  assert.equal(migrated.read('score-part:usage-v1'), undefined);
  await migrated.flush();
  assert.equal(Object.assign({}, ...requests)['count-in'], true);
  assert.equal(Object.assign({}, ...requests)['time:one'], undefined);
  assert.equal(migrated.sync.status(), '');
  const second = store(profile({}, 'member-two'), accept, current);
  assert.equal(second.read('part'), undefined);
  assert.equal(second.read('blend-level'), undefined);
  assert.equal(second.read('count-in'), undefined);
  assert.deepEqual(dashboard(profile({}, 'member-two')).settings, {});

  // A hundred slider events become one journal write and one network
  // value, even when the user leaves before the debounce timer fires.
  const disk = device();
  requests.length = 0;
  const settings = store(profile({ 'cues:one': { strokes: ['note'.repeat(25000)] } }), accept, current);
  const before = disk.writes;
  for (let i = 0; i < 100; i++) settings.save('volume-boost', i);
  assert.equal(disk.writes, before);
  assert.equal(settings.read('volume-boost'), 99);
  assert.equal(timers.size, 2);
  await settings.flush();
  assert.equal(timers.size, 0);
  assert.equal(disk.writes, before + 2); // durable edit, then acknowledgement
  assert.deepEqual(requests, [{ 'volume-boost': 99 }]);
  settings.save('time:one', 92);
  settings.save('time:one', 92);
  await settings.flush();
  assert.equal(disk.writes, before + 3);
  assert.equal(requests.length, 1);
  assert.ok(Object.entries(disk).find(([key]) => key.endsWith('time:one'))[1].length < 100);

  // Reopening offline preserves queue order, bookmarks and resume time.
  device();
  requests.length = 0;
  navigator.onLine = false;
  const offline = store(profile(), accept, current);
  const queue = [{ id: 'one' }, { id: 'two', start: 4, end: 8 }];
  offline.save('last-song', 'one');
  offline.save('time:one', 29);
  offline.save('score-part:queue', queue);
  offline.save('score-part:queue-active', null);
  offline.save('bookmarks:one', [12]);
  offline.save('star:one', true);
  offline.save('count-in', false);
  await offline.flush();
  assert.equal(offline.sync.status(), 'offline');
  assert.deepEqual(requests, []);
  const recovered = store(profile({ 'last-song': 'old', 'score-part:queue': [] }), accept, current);
  const home = dashboard(profile({ 'last-song': 'old', 'score-part:queue': [] })).settings;
  assert.equal(home['last-song'], 'one');
  assert.equal(home['time:one'], 29);
  assert.deepEqual(home['score-part:queue'], queue);
  assert.equal(home['bookmarks:one'], undefined);
  assert.deepEqual(recovered.read('bookmarks:one'), [12]);
  navigator.onLine = true;
  await recovered.flush();
  assert.deepEqual(requests.map(batch => Object.keys(batch).length), [5, 1]);
  assert.equal(Object.assign({}, ...requests)['score-part:queue-active'], null);
  assert.equal(recovered.sync.status(), '');
  // The initial tab's stale queue must not be resent.
  await offline.flush();
  assert.equal(requests.length, 2);

  // Dashboard transitions should reflect yet-to-sync marks and deletions
  // instantly. Never include note text or open unrelated account records.
  device();
  navigator.onLine = false;
  const journal = store(profile(), accept, current);
  const cloud = profile({
    'last-song': 'two', 'recent-songs': ['one', 'two', 'three', 'four', 'five'],
    'bookmarks:two': [{ time: 4, label: 'Old' }],
  });
  journal.save('last-song', 'one');
  journal.save('bookmarks:one', [{ time: 0, measure: 1, label: 'A', note: 'personal text' }, ...Array(9).fill({ time: 12 })]);
  journal.save('bookmarks:two', []);
  for (const id of ['three', 'four', 'five']) journal.save('bookmarks:' + id, [{ time: 2 }]);
  const compact = dashboard(cloud).settings;
  assert.equal(compact['bookmarks:one'].length, 8);
  assert.deepEqual(compact['bookmarks:one'][0], { time: 0, measure: 1, label: 'A' });
  assert.equal(compact['bookmarks:two'], undefined);
  assert.equal(compact['bookmarks:five'], undefined);
  assert.equal(dashboard(profile({}, 'member-two')).settings['bookmarks:one'], undefined);
  assert.equal(cloud.settings['bookmarks:two'][0].label, 'Old');

  // A new engraving has its own coordinates. Saving its markings must
  // leave both the old two-system view and the one-system view intact.
  device();
  requests.length = 0;
  const variants = store(profile({
    'cues:one:musescore:1': { strokes: [compactStroke(a)] },
    'cues:one:musescore:2': { strokes: [compactStroke(b)] },
  }), accept, current);
  variants.save('cues:one:musescore:2:v2', saved);
  variants.save('offset:one:musescore:2:v2', [{ id: 'spot', page: 1, x: 0.1, y: 0.55 }]);
  await variants.flush();
  assert.equal(variants.sync.status(), '');
  assert.deepEqual(requests.map(Object.keys), [['cues:one:musescore:2:v2'], ['offset:one:musescore:2:v2']]);
  const restored = store(profile(), accept, current);
  assert.deepEqual(normalizeDrawStrokes(restored.read('cues:one:musescore:2:v2')), marked);
  assert.deepEqual(normalizeDrawStrokes(restored.read('cues:one:musescore:1')), [a]);
  assert.deepEqual(normalizeDrawStrokes(restored.read('cues:one:musescore:2')), [b]);

  // A change arriving in flight must outlast the first acknowledgement.
  device();
  const writes = [];
  let finish;
  const delayed = store(profile(), changes => {
    writes.push(changes);
    if (writes.length === 1) return new Promise(resolve => { finish = () => resolve(profile(changes)); });
    return Promise.resolve(profile(changes));
  }, current);
  delayed.save('part', 'Tenor');
  const saving = delayed.flush();
  assert.equal(delayed.sync.status(), '');
  [...timers.values()].find(timer => timer.delay === 2000).fn();
  assert.equal(delayed.sync.status(), 'saving');
  delayed.save('part', 'Alto');
  finish();
  await saving;
  assert.equal(delayed.sync.status(), '');
  assert.deepEqual(writes, [{ part: 'Tenor' }, { part: 'Alto' }]);

  // Fast return to the hub: a snapshot starts with old settings, then the
  // write lands before the hub consumes it. Prefer the newer edit once.
  device();
  const returning = store(profile(), accept, current);
  returning.save('last-song', 'second');
  returning.save('bookmarks:second', [{ time: 12, measure: 3, note: 'private' }]);
  const obsolete = { ...profile({ 'last-song': 'first' }), requestedAt: Date.now() };
  await returning.flush();
  assert.equal(dashboard(obsolete).settings['last-song'], 'second');
  assert.deepEqual(dashboard(obsolete).settings['bookmarks:second'], [{ time: 12, measure: 3 }]);
  assert.equal(store(obsolete, accept, current).read('last-song'), 'second');
  const newer = { ...profile({ 'last-song': 'third' }), requestedAt: Date.now() + 1 };
  assert.equal(dashboard(newer).settings['last-song'], 'third');
  assert.equal(store(newer, accept, current).read('last-song'), 'third');

  // Two tabs, one account. A delayed reply cannot erase the newer value.
  device();
  requests.length = 0;
  const slow = store(profile(), changes => {
    requests.push(changes);
    if (requests.length === 1) return new Promise(resolve => { finish = () => resolve(profile(changes)); });
    return Promise.resolve(profile(changes));
  }, current);
  const fast = store(profile(), accept, current);
  slow.save('speed', 0.5);
  const old = slow.flush();
  fast.save('speed', 0.8);
  finish();
  await old;
  await fast.flush();
  assert.deepEqual(requests, [{ speed: 0.5 }, { speed: 0.8 }]);
  assert.equal(slow.read('speed'), 0.8);

  // Simulate an older browser without locks where the first network
  // request reaches the server last. The newest value must still win.
  device();
  let remote;
  const firstTab = store(profile(), changes => {
    if (remote) {
      remote = changes;
      return Promise.resolve(profile(changes));
    }
    return new Promise(resolve => { finish = () => { remote = changes; resolve(profile(changes)); }; });
  }, current);
  const otherTab = store(profile(), async changes => { remote = changes; return profile(changes); }, current);
  firstTab.save('part', 'Tenor');
  const paused = firstTab.flush();
  otherTab.save('part', 'Soprano');
  await otherTab.flush();
  finish();
  await paused;
  assert.equal(remote.part, 'Soprano');

  // With Web Locks both tabs can flush at once without duplicate writes.
  const lockedDisk = device();
  requests.length = 0;
  let lock = Promise.resolve();
  navigator.locks = { request: (_, run) => (lock = lock.then(run)) };
  const leader = store(profile(), accept, current);
  leader.save('part', 'Bass');
  const follower = store(profile(), accept, current);
  await Promise.all([leader.flush(), follower.flush()]);
  assert.deepEqual(requests, [{ part: 'Bass' }]);
  let notices = 0;
  const unsubscribe = follower.sync.subscribe(() => notices++);
  leader.save('part', 'Alto');
  window.dispatchEvent(Object.assign(new Event('storage'), {
    key: Object.keys(lockedDisk).find(key => key.endsWith(':part')),
  }));
  assert.equal(follower.read('part'), 'Alto');
  window.dispatchEvent(new Event('offline'));
  unsubscribe();
  window.dispatchEvent(new Event('online'));
  assert.equal(notices, 2);

  // Browser restrictions may deny the lock. Fall back to revision checks
  // only before sending, never replay an attempted network write.
  device();
  requests.length = 0;
  navigator.locks = { request: () => Promise.reject(new DOMException('Blocked', 'SecurityError')) };
  const restricted = store(profile(), accept, current);
  restricted.save('part', 'Alto');
  await restricted.flush();
  assert.deepEqual(requests, [{ part: 'Alto' }]);
  assert.equal(restricted.sync.status(), '');
  navigator.locks = { request: (_, run) => run() };
  const denied = store(profile(), async changes => {
    requests.push(changes);
    throw new DOMException('Blocked', 'SecurityError');
  }, current);
  denied.save('part', 'Bass');
  await denied.flush();
  assert.deepEqual(requests, [{ part: 'Alto' }, { part: 'Bass' }]);
  assert.equal(denied.sync.status(), 'retry');

  // Rejections and stale echoes must remain recoverable. Don't loop on
  // rejected keys. Manual retries drain just those keys, preserving nulls.
  device();
  let allow = false;
  const edits = [];
  const partial = store(profile(), async changes => {
    edits.push(changes);
    return profile(allow ? changes : { 'star:song': true, speed: 1 });
  }, current);
  partial.save('bookmarks:song', [4]);
  partial.save('speed', 0.75);
  partial.save('star:song', true);
  await partial.flush();
  await partial.flush();
  assert.equal(edits.length, 1);
  assert.equal(partial.sync.status(), 'rejected');
  assert.deepEqual(store(profile({ 'bookmarks:song': [] }), accept, current).read('bookmarks:song'), [4]);
  allow = true;
  await partial.sync.retry();
  assert.deepEqual(edits.at(-1), { 'bookmarks:song': [4], speed: 0.75 });
  assert.equal(partial.sync.status(), '');

  // jsonb can reorder object properties. Optional fields disappear over JSON.
  device();
  const ordered = store(profile(), async () => profile({ 'score-part:queue': [{ start: 4, id: 'one' }] }), current);
  ordered.save('score-part:queue', [{ id: 'one', start: 4, end: undefined }]);
  await ordered.flush();
  assert.equal(ordered.sync.status(), '');

  // Count UTF-8 bytes and jsonb spacing. Send large ink alone. Keep
  // over-limit records intact on the device without blocking other saves.
  device();
  requests.length = 0;
  const ink = store(profile(), accept, current);
  const dense = { strokes: ['p'.repeat(120000)] };
  const oversize = { strokes: ['p'.repeat(180000)] };
  ink.save('speed', 1);
  ink.save('cues:one', dense);
  ink.save('cues:two', oversize);
  ink.save('bookmarks:one', ['🎶'.repeat(8000)]);
  ink.save('bookmarks:two', Array(10001).fill(1));
  ink.save('part', 'Bass');
  await ink.flush();
  assert.deepEqual(requests, [{ speed: 1 }, { 'cues:one': dense }, { part: 'Bass' }]);
  assert.equal(ink.sync.status(), 'large');
  const reopened = store(profile({ 'cues:two': { strokes: [] } }), accept, current);
  assert.deepEqual(reopened.read('cues:two'), oversize);
  assert.equal(reopened.sync.status(), 'large');
  reopened.save('cues:two', dense);
  reopened.save('bookmarks:one', []);
  reopened.save('bookmarks:two', []);
  await reopened.flush();
  assert.equal(reopened.sync.status(), '');

  // Reconnect by refreshing the account before replaying pending edits.
  device();
  let online = false;
  const attempts = [];
  const fallback = store(profile(), async changes => {
    attempts.push(changes);
    if (!online) throw Error('unavailable');
    return profile(changes ?? { speed: 1, part: 'Alto' });
  }, current, true);
  assert.equal(fallback.sync.status(), 'fallback');
  fallback.save('part', 'Tenor');
  await fallback.flush();
  assert.equal(fallback.sync.status(), 'retry');
  online = true;
  await fallback.sync.retry();
  assert.deepEqual(attempts, [undefined, undefined, { part: 'Tenor' }]);
  assert.equal(fallback.read('speed'), 1);
  assert.equal(fallback.read('part'), 'Tenor');
  assert.equal(fallback.sync.status(), '');

  // Do not send through an expired session or accept another member's reply.
  device();
  requests.length = 0;
  const switched = store(profile(), accept, () => false);
  switched.save('speed', 0.7);
  await switched.flush();
  assert.deepEqual(requests, []);
  const expired = store(profile(), async () => { throw Object.assign(Error(), { code: 'PT401' }); }, current);
  await expired.flush();
  assert.equal(expired.sync.status(), 'auth');
  const wrong = store(profile(), async changes => profile(changes, 'member-two'), current);
  await wrong.flush();
  assert.equal(wrong.sync.status(), 'auth');
  await store(profile(), accept, current).flush();
  assert.deepEqual(requests, [{ speed: 0.7 }]);

  // Quota errors stay visible. The in-memory edit can still sync and can
  // be checkpointed by hand once the user frees disk space.
  const full = device();
  const memory = store(profile(), accept, current);
  full.full = true;
  memory.save('part', 'Alto');
  await memory.flush();
  assert.equal(memory.sync.status(), 'storage');
  assert.equal(memory.read('part'), 'Alto');
  full.full = false;
  await memory.sync.retry();
  assert.equal(memory.sync.status(), '');
  assert.equal(store(profile(), accept, current).read('part'), 'Alto');
  console.log('Practice sync checks passed.');
} finally {
  await vite.close();
}
