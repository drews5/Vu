import { loadMemberDatabase } from '../utils/loadMemberDatabase';
import { assignSongArt } from './songColors';
import { readMemberSession } from '../memberHub/session';

export type MusicFile = {
  key: string;
  name: string;
  label: string;
  kind: 'audio' | 'score' | 'source';
  tempo: number;
  variant?: 'guide';
  cues?: (number | null)[];
};

export type Song = {
  id: string;
  title: string;
  collection: string;
  files: MusicFile[];
};

const rehearsalCode = 'vu26';
const api = 'https://vocal-u-rehearsal-media.drew5.chatgpt.site';

export function isFullLabel(label?: string): boolean {
  return label === 'Full' || label === 'Full mix';
}

export function formatPartLabel(label?: string): string {
  if (!label || isFullLabel(label)) return 'Full';
  return label;
}

export function songSlug(title: string): string {
  return title.toLowerCase().replace(/[^a-z0-9]+/g, '');
}

export function findSongByParam(songs: Song[], param: string | null | undefined): Song | undefined {
  if (!param) return undefined;
  const slug = songSlug(param);
  return songs.find(song => song.id === param)
    ?? (slug ? songs.find(song => songSlug(song.title) === slug) : undefined);
}

export function songParam(song: Song, songs: Song[]) {
  const slug = songSlug(song.title);
  return slug && songs.filter(s => songSlug(s.title) === slug).length === 1 ? slug : song.id;
}

export function songPracticeUrl(song: Song, songs: Song[]): string {
  return `/rehearsal?song=${encodeURIComponent(songParam(song, songs))}`;
}

export function matchesSong(song: Song, query: string) {
  const simplify = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/['’]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
  const text = simplify(song.title + ' ' + song.collection + ' ' + song.files.map(f => f.label).join(' '));
  return simplify(query).split(' ').every(term => text.includes(term));
}

export const alumniSong: Song = {
  id: 'all-for-us-alumni',
  title: 'All For Us',
  collection: 'Alumni',
  files: [
    ['Full', 'All For Us FINAL.mp3'],
    ['Soprano', 'Soprano Part (All For Us).mp3'],
    ['Mezzo', 'Mezzo Part (All For Us).mp3'],
    ['Alto', 'Alto Part (All For Us).mp3'],
    ['Tenor', 'Tenor Part (All For Us).mp3'],
    ['Bass', 'Bass Part (All For Us).mp3'],
    ['Labrinth solo', 'Labrinth Solo (All For Us).mp3'],
    ['Zendaya solo', 'Zendaya Solo (All For Us).mp3'],
    ['Faster reference', 'All For Us (faster).mp3'],
    ['Full score', 'All For Us FINAL SCORE.pdf'],
    ['Alternate score', 'All_For_Us.pdf'],
  ].map(([label, name]): MusicFile => ({
    key: '/practice/all-for-us/' + encodeURIComponent(name),
    name, label, kind: name.endsWith('.pdf') ? 'score' : 'audio', tempo: 1,
    variant: label === 'Faster reference' ? 'guide' : undefined,
    cues: label === 'Full score' ? [0, 34, 58, 78, 98, 128, 144, 166, 190, 218] : undefined,
  })),
};

export const partNames = ['Full', 'Full mix', 'Soprano', 'Mezzo', 'Alto', 'Tenor', 'Baritone', 'Bass', 'Vocal percussion'];
const parts = /\b(soprano|sop|mezzo|mez|alto|tenor|ten|baritone|bari|bass|vocal percussion|vp|beatbox|percussion)\b/i;

export function inferLabel(name: string) {
  const stem = name.replace(/\.[^.]+$/, '').replace(/[_-]/g, ' ');
  const solo = stem.match(/\bsolo\s*(\d+)?\b/i);
  if (solo) return solo[1] ? 'Solo ' + solo[1] : 'Solo';
  const match = stem.match(parts)?.[1].toLowerCase();
  const labels: Record<string, string> = {
    soprano: 'Soprano', sop: 'Soprano', mezzo: 'Mezzo', mez: 'Mezzo', alto: 'Alto',
    tenor: 'Tenor', ten: 'Tenor', baritone: 'Baritone', bari: 'Baritone', bass: 'Bass',
    'vocal percussion': 'Vocal percussion', vp: 'Vocal percussion', beatbox: 'Vocal percussion', percussion: 'Vocal percussion',
  };
  if (match) return labels[match];
  if (/\b(all|full|mix|ensemble)\b/i.test(stem)) return 'Full';
  return stem.trim();
}

export function sortTracks(a: MusicFile, b: MusicFile) {
  const rank = (file: MusicFile) => {
    const index = partNames.indexOf(file.label);
    return index === -1 ? partNames.length : index;
  };
  return rank(a) - rank(b) || a.label.localeCompare(b.label) || b.tempo - a.tempo;
}

export function fileUrl(key: string) {
  return key.startsWith('/') || key.startsWith('blob:') ? key : api + '/files/' + key;
}

export function readSetting<T>(key: string, fallback: T): T {
  try { return JSON.parse(localStorage.getItem('vu-rehearsal:' + key) ?? 'null') ?? fallback; }
  catch { return fallback; }
}

export function saveSetting<T>(key: string, value: T) {
  try { localStorage.setItem('vu-rehearsal:' + key, JSON.stringify(value)); }
  catch { /* Practice still works with storage disabled. */ }
}

export function formatTime(value: number) {
  const seconds = Math.max(0, Math.floor(value || 0));
  return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers);
  headers.set('X-Rehearsal-Code', rehearsalCode);
  const response = await fetch(api + path, { ...options, headers, cache: 'no-store' });
  const body = await response.json().catch(() => null);
  if (!response.ok) throw new Error(body?.error || 'Could not reach rehearsal storage.');
  return body;
}

// Share the media listing for short hub ↔ practice transitions. Always apply
// the latest account's hidden IDs, even if the catalog itself is still warm.
type Catalog = { token: string; until: number; request: Promise<Song[]>; hidden?: Promise<string[]> };
let catalog: Catalog | undefined;
export function resetCatalog() { catalog = undefined; }

export async function fetchSongs(signal?: AbortSignal, removedIds?: string[] | Promise<string[]>): Promise<Song[]> {
  const token = readMemberSession();
  if (!token) {
    if (removedIds) void Promise.resolve(removedIds).catch(() => {});
    throw new Error('Sign in to open the library.');
  }
  if (!catalog || token !== catalog.token || catalog.until < Date.now()) {
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 15000);
    const pending = request<{ songs: Song[] }>('/songs', { signal: controller.signal })
      .then(result => {
        const songs = result.songs.filter(song => song.collection !== '__deleted__')
          .sort((a, b) => a.title.localeCompare(b.title));
        assignSongArt(songs);
        return songs;
      })
      .catch(error => {
        if (catalog?.request === pending) resetCatalog();
        throw error;
      }).finally(() => window.clearTimeout(timeout));
    catalog = { token, request: pending, until: Date.now() + 30000 };
  }
  const entry = catalog;
  function legacyHidden() {
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 15000);
    return removedSongIds(token, undefined, controller.signal).finally(() => window.clearTimeout(timeout));
  }
  if (removedIds || !entry.hidden) {
    const ids = removedIds ? Promise.resolve(removedIds).catch(error => {
      if (error?.code !== 'PGRST202') throw error;
      return legacyHidden();
    }) : legacyHidden();
    entry.hidden = ids;
    void ids.catch(() => { if (entry.hidden === ids) entry.hidden = undefined; });
  }
  const [songs, removed] = await Promise.all([entry.request, entry.hidden]);
  if (signal?.aborted || token !== readMemberSession()) throw new DOMException('Cancelled', 'AbortError');
  const hidden = new Set(removed);
  return songs.filter(song => !hidden.has(song.id));
}

export function uploadFile(key: string, file: File) {
  return request('/files/' + key, {
    method: 'PUT', body: file, headers: { 'Content-Type': 'application/octet-stream' },
  });
}

export async function publishSong(song: Song) {
  const result = await request<{ song: Song }>('/songs/' + song.id, {
    method: 'PUT', body: JSON.stringify(song), headers: { 'Content-Type': 'application/json' },
  });
  resetCatalog();
  return result.song;
}

async function removedSongIds(token: string, songId?: string, signal?: AbortSignal): Promise<string[]> {
  if (!token) throw new Error('Sign in again to continue.');
  const client = await loadMemberDatabase();
  const query = client.rpc('vu_hub_removed_practice_songs', {
    p_token: token, p_song: songId ?? null,
  });
  const { data, error } = await (signal ? query.abortSignal(signal) : query);
  if (error) throw new Error(error.message || 'Could not update the song library.');
  if (!Array.isArray(data)) throw new Error('Invalid song library response.');
  return data as string[];
}

export async function deleteSong(song: Song) {
  await removedSongIds(readMemberSession(), song.id);
  resetCatalog();
}
