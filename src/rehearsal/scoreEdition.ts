import type { Chart } from './chart';
import type { MusicFile } from './catalog';
import type { PracticeAudioRequest } from './practiceAudio';
import type { SystemsPerPage } from './rehearsalArrangement';
import { readMemberId, readMemberSession } from '../memberHub/session';
import { loadMemberDatabase } from '../utils/loadMemberDatabase';

// A prepared edition contains the original vector PDF, its matching measure
// geometry and the performance used by the piano. No member annotations.
// Bump the version if the engraving, geometry or playback format changes.
export type Edition = { pdf: Blob; chart: Chart; tracks?: PracticeAudioRequest['tracks'] };
const version = 1;
const maxBytes = 3 * 1024 * 1024;
const sourcePattern = /^[0-9a-f-]{36}\/[0-9a-f-]{36}\.msc[xz]$/;
const pending = new Map<string, Promise<Edition | undefined>>();
const cacheKey = (id: string, key: string, layout: SystemsPerPage) =>
  [version, id, key, layout].join(':');

export async function encodeEdition({ pdf, chart, tracks }: Edition) {
  const json = new Blob([JSON.stringify({ chart, tracks })]);
  if (json.size > 12 * 1024 * 1024) throw new Error('Arrangement exceeds cache size.');
  const compressed = await new Response(json.stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer();
  if (pdf.size + compressed.byteLength + 8 > maxBytes) throw new Error('Score exceeds cache size.');
  const header = new Uint8Array([86, 85, 69, 49, 0, 0, 0, 0]);
  new DataView(header.buffer).setUint32(4, compressed.byteLength);
  const bytes = new Uint8Array(await new Blob([header, compressed, pdf]).arrayBuffer());
  let text = '';
  for (let i = 0; i < bytes.length; i += 16384) text += String.fromCharCode(...bytes.subarray(i, i + 16384));
  return btoa(text);
}

export async function decodeEdition(data: string): Promise<Edition> {
  if (typeof data !== 'string' || data.length > maxBytes * 4 / 3) throw new Error('Invalid edition size.');
  const binary = atob(data);
  if (!binary.startsWith('VUE1')) throw new Error('Unsupported edition.');
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < bytes.length; i++) bytes[i] = binary.charCodeAt(i);
  const offset = 8 + new DataView(bytes.buffer).getUint32(4);
  if (binary.slice(offset, offset + 5) !== '%PDF-') throw new Error('Missing score pages.');
  const stream = new Blob([bytes.subarray(8, offset)]).stream().pipeThrough(new DecompressionStream('gzip'));
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let json = '';
  let total = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > 12 * 1024 * 1024) {
      void reader.cancel();
      throw new Error('Invalid score data.');
    }
    json += decoder.decode(value, { stream: true });
  }
  const { chart, tracks } = JSON.parse(json + decoder.decode()) as Omit<Edition, 'pdf'>;
  if (!Array.isArray(chart?.times) || chart.times.length < 2 ||
    !chart.times.every((n, i) => Number.isFinite(n) && n >= 0 && (!i || n > chart.times[i - 1])) ||
    !Array.isArray(chart.systems) || !chart.systems.length || !Array.isArray(chart.parts) ||
    !Array.isArray(chart.sections) || !Array.isArray(chart.tempos) || !chart.lyrics || !chart.notes ||
    !chart.systems.every(s => s.page >= 1 && s.first >= 1 && Array.isArray(s.x) && s.x.length >= 2 &&
      s.y?.length === 2 && s.staffs && s.x.every(Number.isFinite) && s.y.every(Number.isFinite))) {
    throw new Error('Invalid score map.');
  }
  return { chart, tracks, pdf: new Blob([bytes.subarray(offset)], { type: 'application/pdf' }) };
}

// Keep a bounded on-device cache scoped to the signed-in account. All scores
// are addressed by immutable upload keys. Storage failure never blocks reading.
type Stored = { key: string; at: number; edition: Edition };
let database: Promise<IDBDatabase> | undefined;
function openCache() {
  return database ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('vu-sheet-cache', 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore('scores', { keyPath: 'key' }).createIndex('age', 'at');
    };
    request.onblocked = request.onerror = () => reject(new Error('No device cache'));
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => { db.close(); database = undefined; };
      resolve(db);
    };
  });
}
async function lookup(key: string) {
  const db = await openCache();
  return new Promise<Edition | undefined>((resolve, reject) => {
    const req = db.transaction('scores').objectStore('scores').get(key);
    req.onerror = () => reject(req.error);
    req.onsuccess = () => {
      const cached = req.result as Stored | undefined;
      resolve(cached && Date.now() - cached.at < 14 * 86400000 && cached.edition?.pdf instanceof Blob
        ? cached.edition : undefined);
    };
  });
}
async function store(key: string, edition: Edition) {
  if (edition.pdf.size > maxBytes) return;
  const db = await openCache();
  const tx = db.transaction('scores', 'readwrite');
  const scores = tx.objectStore('scores');
  scores.put({ key, edition, at: Date.now() });
  const cursor = scores.index('age').openKeyCursor(null, 'prev');
  let count = 0;
  cursor.onsuccess = () => {
    const row = cursor.result;
    if (!row) return;
    if (++count > 12 || Number(row.key) < Date.now() - 14 * 86400000) scores.delete(row.primaryKey);
    row.continue();
  };
}

function remember(key: string, item: Promise<Edition | undefined>) {
  pending.delete(key);
  pending.set(key, item);
  while (pending.size > 4) pending.delete(pending.keys().next().value!);
}

async function editionRpc(token: string, key: string, layout: SystemsPerPage, data?: string) {
  const client = await loadMemberDatabase();
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), data ? 20000 : 5000);
  try {
    const response = await client.rpc('vu_hub_score_edition', {
      p_token: token, p_source: key, p_layout: layout, p_version: version, p_data: data ?? null,
    }).abortSignal(controller.signal);
    if (response.error || token !== readMemberSession()) return;
    return response.data as string | null;
  } finally { window.clearTimeout(timer); }
}

export function readEdition(source: MusicFile, layout: SystemsPerPage): Promise<Edition | undefined> {
  const id = readMemberId();
  const token = readMemberSession();
  if (!id || !token || !sourcePattern.test(source.key)) return Promise.resolve(undefined);
  const key = cacheKey(id, source.key, layout);
  const previous = pending.get(key);
  if (previous) return previous;
  const run = async () => {
    const cached = await Promise.race([lookup(key).catch(() => undefined),
      new Promise<undefined>(resolve => window.setTimeout(resolve, 90))]);
    if (token !== readMemberSession()) return;
    if (cached) return cached;
    const data = await editionRpc(token, source.key, layout);
    if (!data) return;
    const edition = await decodeEdition(data);
    if (token !== readMemberSession()) return;
    void store(key, edition).catch(() => {});
    return edition;
  };
  const request = run().catch(() => undefined);
  remember(key, request);
  void request.then(value => {
    if (!value && pending.get(key) === request) pending.delete(key);
  });
  return request;
}

export function saveLocalEdition(source: MusicFile, layout: SystemsPerPage, edition: Edition) {
  const id = readMemberId();
  if (!id || !readMemberSession() || !sourcePattern.test(source.key)) return;
  const key = cacheKey(id, source.key, layout);
  remember(key, Promise.resolve(edition));
  void store(key, edition).catch(() => {});
}

// Older shared editions have no hairpins. Keep them on this device once read.
export async function addToLocalEdition(source: MusicFile, layout: SystemsPerPage, fields: Partial<Chart>) {
  const edition = await readEdition(source, layout);
  if (edition) saveLocalEdition(source, layout, { ...edition, chart: { ...edition.chart, ...fields } });
}

// Called only by the officer publishing a new source, after the catalog save.
export async function publishEditions(source: MusicFile, file?: File) {
  if (!sourcePattern.test(source.key)) return;
  const token = readMemberSession();
  const { rehearsalArrangement, arrangeRehearsalPdf } = await import('./rehearsalArrangement');
  if (!token || token !== readMemberSession()) return;
  const arrangement = await rehearsalArrangement(source, 2, file && { file });
  for (const layout of [2, 1] as const) {
    if (!token || token !== readMemberSession()) return;
    try {
      const result = await arrangeRehearsalPdf(source, layout);
      if (token !== readMemberSession()) return;
      const edition = { ...result, tracks: arrangement.tracks };
      saveLocalEdition(source, layout, edition);
      const data = await encodeEdition(edition);
      if (token !== readMemberSession()) return;
      if (await editionRpc(token, source.key, layout, data) !== 'ready') continue;
      // An unavailable preview service must not block the second layout.
      void import('./publishOpening').then(m => m.publishOpening(token, source.key, layout, edition.pdf)).catch(() => {});
    } catch { /* The original remains usable even if one layout cannot be prepared. */ }
  }
}
