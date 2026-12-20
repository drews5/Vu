import type { PracticeData } from '../memberHub/api';

type Values = Record<string, unknown>;
type Entry = {
  value: unknown;
  state: 'local' | 'pending' | 'saved' | 'rejected' | 'large';
  revision: string;
  acknowledgedAt?: number;
};
export type PracticeSnapshot = PracticeData & { requestedAt?: number };
type Request = (changes?: Values) => Promise<PracticeData>;
export type SyncIssue = 'offline' | 'retry' | 'auth' | 'storage' | 'rejected' | 'large' | 'fallback' | 'saving' | '';

const shared = /^(?:part|speed|last-song|recent-songs|music-on|follow-score|highlight-part|count-in|volume-boost|measure-slider|(?:bookmarks|score-part|sync|cues|offset|star|loop|drawings|note-spots):.+)$/;
const deviceControls = /^(?:audio-mode|blend-level|systems-per-page|piano-preference|metronome|show-md-marks)$/;
const hubKeys = /^(?:part|last-song|recent-songs|score-part:(?:queue|queue-active|recent-songs)|star:.+|time:.+)$/;
const slider = /^(?:volume-boost|blend-level|score-part:mixer:.+)$/;
const legacy = 'vu-rehearsal:';
const prefixFor = (id: string) => 'vu-practice-v2:' + encodeURIComponent(id) + ':';
const revision = () => Date.now().toString(36) + '-' + Math.random().toString(36).slice(2);
const dirty = (entry: Entry) => entry.state !== 'local' && entry.state !== 'saved';

// A save can be confirmed while an earlier snapshot is still in flight.
// Only prefer a confirmed device edit for that overlapping request. A later
// read must still be able to discover edits from the singer's other devices.
function preferDevice(entry: Entry, snapshot: PracticeSnapshot) {
  if (dirty(entry)) return true;
  return entry.state === 'saved' && typeof entry.acknowledgedAt === 'number' &&
    snapshot.requestedAt !== undefined && entry.acknowledgedAt >= snapshot.requestedAt &&
    entry.acknowledgedAt <= Date.now();
}

function fromDisk(key: string) {
  try { return JSON.parse(localStorage.getItem(key) ?? 'null'); }
  catch { return null; }
}

function keys() {
  try { return Object.keys(localStorage); }
  catch { return []; }
}

function readEntry(key: string): Entry | undefined {
  const item = fromDisk(key);
  return item && typeof item === 'object' && typeof item.revision === 'string' &&
    Object.hasOwn(item, 'value') && ['local', 'pending', 'saved', 'rejected', 'large'].includes(item.state)
    ? item : undefined;
}

// Avoid opening score data just to render the dashboard. Keep the older
// account cache readable until this member has visited the new practice room.
export function withDeviceSettings(profile: PracticeSnapshot): PracticeData {
  const prefix = prefixFor(profile.memberId);
  const previous = fromDisk(legacy + 'account:' + profile.memberId);
  const settings = { ...profile.settings };
  for (const [key, value] of Object.entries(previous?.pending ?? {})) {
    if (hubKeys.test(key)) settings[key] = value;
  }
  for (const storageKey of keys()) {
    if (!storageKey.startsWith(prefix)) continue;
    const key = storageKey.slice(prefix.length);
    if (!hubKeys.test(key) || key.startsWith('time:')) continue;
    const entry = readEntry(storageKey);
    if (entry && (preferDevice(entry, profile) || !Object.hasOwn(settings, key))) settings[key] = entry.value;
  }
  const song = settings['last-song'];
  if (typeof song === 'string') {
    const key = 'time:' + song;
    const position = readEntry(prefix + key)?.value ?? previous?.values?.[key];
    if (typeof position === 'number' && Number.isFinite(position) && position >= 0) settings[key] = position;
  }
  // A bookmark can precede its network save when returning to the hub.
  // Mirror the small dashboard projection, including erases, without
  // copying the singer's notes or opening every sheet in the library.
  const list = (raw: unknown) => Array.isArray(raw) ? raw.slice(0, 12) : [];
  const recent = new Set([song, ...list(settings['recent-songs']), ...list(settings['score-part:recent-songs'])]);
  let songsWithCues = 0;
  for (const id of recent) {
    if (typeof id !== 'string' || !id || id.length > 200) continue;
    const key = 'bookmarks:' + id;
    const entry = readEntry(prefix + key);
    const raw = entry && preferDevice(entry, profile) ? entry.value : previous?.pending?.[key];
    if (Array.isArray(raw)) {
      const cues = raw.slice(0, 8).filter(cue => Number.isFinite(cue?.time) && cue.time >= 0)
        .map(cue => ({
          time: cue.time,
          ...(typeof cue.label === 'string' ? { label: cue.label.slice(0, 120) } : {}),
          ...(Number.isInteger(cue.measure) && cue.measure > 0 ? { measure: cue.measure } : {}),
        }));
      if (cues.length) settings[key] = cues;
      else delete settings[key];
    }
    if (Array.isArray(settings[key]) && ++songsWithCues > 3) delete settings[key];
  }
  return { ...profile, settings };
}

function same(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && a.every((item, i) => same(item, b[i]));
  if (Array.isArray(b)) return false;
  // Postgres may reorder object keys. JSON omits optional properties.
  const keysOf = (o: Values) => Object.keys(o).filter(k => o[k] !== undefined);
  const left = keysOf(a as Values);
  return left.length === keysOf(b as Values).length &&
    left.every(k => Object.hasOwn(b, k) && same((a as Values)[k], (b as Values)[k]));
}

function settingBytes(value: unknown) {
  // jsonb::text inserts a space after structural commas and colons.
  const json = JSON.stringify(value);
  let bytes = new TextEncoder().encode(json).length;
  let quoted = false;
  for (let i = 0; i < json.length; i++) {
    if (json[i] === '\\') i++;
    else if (json[i] === '"') quoted = !quoted;
    else if (!quoted && (json[i] === ',' || json[i] === ':')) bytes++;
  }
  return bytes;
}

// Each key has its own durable record. Updating playback time doesn't rewrite
// every score and a late response can't clear another tab's newer edit.
export function createPracticeSync(profile: PracticeSnapshot, request: Request, current: () => boolean, fallback = false) {
  const prefix = prefixFor(profile.memberId);
  const entries = new Map<string, Entry>();
  const buffered = new Set<string>();
  const volatile = new Set<string>();
  const listeners = new Set<() => void>();
  let networkIssue: SyncIssue = '';
  let locks: LockManager | undefined;
  try { locks = navigator.locks; } catch { /* Some private browsing modes block Web Locks. */ }
  let syncing: Promise<void> | undefined;
  let slowSave = false;
  let sendTimer: number | undefined;
  let diskTimer: number | undefined;
  const notify = () => listeners.forEach(listener => listener());

  function status(): SyncIssue {
    if (volatile.size) return 'storage';
    if (networkIssue === 'auth') return 'auth';
    if (!navigator.onLine) return 'offline';
    if (slowSave) return 'saving';
    if (networkIssue) return networkIssue;
    if (fallback) return 'fallback';
    let large = false;
    for (const entry of entries.values()) {
      if (entry.state === 'rejected') return 'rejected';
      if (entry.state === 'large') large = true;
    }
    return large ? 'large' : '';
  }

  function persist(key: string, entry: Entry) {
    entries.set(key, entry);
    buffered.delete(key);
    try {
      localStorage.setItem(prefix + key, JSON.stringify(entry));
      volatile.delete(key);
    } catch {
      // Private mode and full devices can still send edits from memory.
      volatile.add(key);
    }
  }

  function drainBuffer() {
    window.clearTimeout(diskTimer);
    for (const key of buffered) persist(key, entries.get(key)!);
  }

  function latest(key: string) {
    const local = entries.get(key);
    if (buffered.has(key) || volatile.has(key)) return local;
    const disk = readEntry(prefix + key);
    if (local && disk?.revision === local.revision && disk.state === local.state) return local;
    if (disk) entries.set(key, disk);
    return disk ?? local;
  }

  function load(server: PracticeSnapshot, initial = false) {
    for (const [key, value] of Object.entries(server.settings)) {
      const entry = initial ? entries.get(key) : latest(key);
      if (entry && (preferDevice(entry, server) || same(entry.value, value))) continue;
      persist(key, { revision: revision(), state: 'saved', value });
    }
  }

  const oldKey = legacy + 'account:' + profile.memberId;
  const old = fromDisk(oldKey);
  const imported = fromDisk(legacy + 'imported-account');
  for (const storageKey of keys()) {
    if (storageKey.startsWith(prefix)) {
      const entry = readEntry(storageKey);
      if (entry) entries.set(storageKey.slice(prefix.length), entry);
    }
  }
  // Preserve unsent edits during upgrades, including edits made while offline.
  for (const [key, value] of Object.entries({ ...old?.values, ...old?.pending })) {
    if (entries.has(key)) continue;
    const state = !shared.test(key) ? 'local' : Object.hasOwn(old?.pending ?? {}, key) ? 'pending' : 'saved';
    persist(key, { revision: revision(), state, value });
  }
  load(profile, true);
  if (!imported || imported === profile.memberId) {
    for (const storageKey of keys()) {
      if (!storageKey.startsWith(legacy)) continue;
      const key = storageKey.slice(legacy.length);
      if (key === 'score-part:usage-v1' || entries.has(key)) continue;
      if (!deviceControls.test(key) && (imported || (!shared.test(key) && !key.startsWith('time:')))) continue;
      const value = fromDisk(storageKey);
      if (value != null) persist(key, { revision: revision(), state: shared.test(key) ? 'pending' : 'local', value });
    }
  }
  try {
    if (!imported) localStorage.setItem(legacy + 'imported-account', JSON.stringify(profile.memberId));
    if (old && !volatile.size) localStorage.removeItem(oldKey);
  } catch { /* A failed upgrade leaves the legacy cache in place. */ }

  function batch() {
    const changes = new Map<string, Entry>();
    for (const [key, cached] of entries) {
      if (cached.state !== 'pending') continue;
      const entry = latest(key);
      if (!entry || entry.state !== 'pending') continue;
      // The server caps each request at 220 KB. Large ink objects must
      // travel on their own. Declined edits remain intact on this device.
      const ink = key.startsWith('cues:') && Array.isArray((entry.value as Values | null)?.strokes);
      if ([...key].length > 480 || settingBytes(entry.value) > (ink ? 180000 : 30000)) {
        persist(key, { ...entry, state: 'large' });
        continue;
      }
      if (ink && changes.size) break;
      changes.set(key, entry);
      if (ink || changes.size === 5) break;
    }
    return changes;
  }

  async function sync() {
    if (fallback && current() && navigator.onLine) {
      const requestedAt = Date.now();
      const server = await request();
      if (server.memberId !== profile.memberId || !current()) { networkIssue = 'auth'; return; }
      load({ ...server, requestedAt });
      fallback = false;
      networkIssue = '';
    }
    while (current() && navigator.onLine) {
      const changes = batch();
      if (!changes.size) { networkIssue = ''; return; }
      const server = await request(Object.fromEntries([...changes].map(([key, entry]) => [key, entry.value])));
      if (server.memberId !== profile.memberId || !current()) { networkIssue = 'auth'; return; }
      for (const [key, sent] of changes) {
        const newest = latest(key);
        if (newest?.revision !== sent.revision) {
          // Without Web Locks a newer edit may already have been sent by
          // another tab. Reassert it in case our older write reached DB last.
          if (!locks && newest?.state === 'saved' && !same(newest.value, sent.value)) {
            persist(key, { ...newest, state: 'pending' });
          }
          continue;
        }
        // A successful HTTP response can still omit oversized or unsupported keys.
        const accepted = Object.hasOwn(server.settings, key) && same(server.settings[key], sent.value);
        persist(key, { ...sent, state: accepted ? 'saved' : 'rejected', acknowledgedAt: accepted ? Date.now() : undefined });
      }
    }
  }

  async function flush() {
    window.clearTimeout(sendTimer);
    drainBuffer();
    if (syncing) return syncing;
    if (!current() || !navigator.onLine || networkIssue === 'auth') { notify(); return; }
    if (!fallback && !networkIssue && ![...entries.values()].some(entry => entry.state === 'pending')) {
      notify();
      return;
    }
    // Serialize network writes across tabs where Web Locks is available.
    // The revision check above also protects browsers without Web Locks.
    const send = async () => {
      if (!locks) return sync();
      let started = false;
      try {
        await locks.request(prefix, () => { started = true; return sync(); });
      } catch (error) {
        // A denied lock must not block cloud saves on restricted devices.
        // A network error inside the callback, however, must not replay a write.
        if (started || !(error instanceof DOMException) ||
            !['SecurityError', 'NotAllowedError'].includes(error.name)) throw error;
        locks = undefined;
        await sync();
      }
    };
    // Stay quiet for quick saves so the score doesn't jump during playback.
    const indicator = window.setTimeout(() => { slowSave = true; notify(); }, 2000);
    syncing = send()
      .catch(error => { networkIssue = error?.code === 'PT401' ? 'auth' : 'retry'; })
      .finally(() => {
        window.clearTimeout(indicator);
        syncing = undefined;
        slowSave = false;
        notify();
      });
    return syncing;
  }

  function retry() {
    for (const [key, entry] of entries) {
      if (entry.state === 'rejected' && latest(key)?.revision === entry.revision) {
        persist(key, { ...entry, state: 'pending' });
      } else if (volatile.has(key)) persist(key, entry);
    }
    return flush();
  }

  function onStorage(event: StorageEvent) {
    if (!event.key?.startsWith(prefix)) return;
    latest(event.key.slice(prefix.length));
    notify();
  }

  return {
    read<T>(key: string, fallbackValue: T): T {
      return (entries.get(key)?.value as T | undefined) ?? fallbackValue;
    },
    save<T>(key: string, value: T) {
      if (value === undefined || same(entries.get(key)?.value, value)) return;
      const state = shared.test(key) ? 'pending' : 'local';
      const entry: Entry = { value, state, revision: revision() };
      if (slider.test(key)) {
        entries.set(key, entry);
        if (!buffered.size) diskTimer = window.setTimeout(() => { drainBuffer(); notify(); }, 120);
        buffered.add(key);
      } else persist(key, entry);
      if (state === 'pending' && !networkIssue && navigator.onLine) {
        window.clearTimeout(sendTimer);
        sendTimer = window.setTimeout(flush, 350);
      }
      notify();
    },
    flush,
    sync: {
      status, retry,
      subscribe(listener: () => void) {
        listeners.add(listener);
        window.addEventListener('storage', onStorage);
        window.addEventListener('offline', notify);
        window.addEventListener('online', notify);
        return () => {
          listeners.delete(listener);
          if (listeners.size) return;
          window.removeEventListener('storage', onStorage);
          window.removeEventListener('offline', notify);
          window.removeEventListener('online', notify);
        };
      },
    },
  };
}
