import type { Song } from './catalog';
import type { RehearsalTargetItem } from './targets';

// Keep only stable song IDs and measure numbers. Never cache a file URL or
// a song title in the queue, since directors can edit or unpublish a song.
export type QueueItem = { id: string; start?: number; end?: number };
export type QueueRow = QueueItem & { song: Song };
export const queueLimit = 100;
export const queueKey = (item: QueueItem) => [item.id, item.start, item.end].join(':');

export function queueItem(target: RehearsalTargetItem): QueueItem | undefined {
  return target.song && { id: target.song.id, start: target.startMeasure, end: target.endMeasure };
}

function measure(value: unknown) {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : undefined;
}

export function cleanQueue(raw: unknown, songs: Song[], limit = queueLimit): QueueRow[] {
  if (!Array.isArray(raw)) return [];
  const catalog = new Map(songs.map(song => [song.id, song]));
  const seen = new Set<string>();
  const rows: QueueRow[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const song = catalog.get(item.id);
    if (!song) continue;
    const start = measure(item.start);
    const end = measure(item.end);
    const row = { id: song.id, song, start, end: start && end && end >= start ? end : undefined };
    const key = queueKey(row);
    if (seen.has(key)) continue;
    seen.add(key);
    rows.push(row);
    if (rows.length >= limit) break;
  }
  return rows;
}

export function serializeQueue(rows: QueueItem[]): QueueItem[] {
  return rows.map(({ id, start, end }) => ({ id, start, end }));
}

// A plan moves matching entries to the front in rehearsal order. Preserve
// personal additions, even at the size limit, so a link cannot clear a queue.
export function prependPlan(rows: QueueRow[], targets: RehearsalTargetItem[], songs: Song[]) {
  const plan = cleanQueue(targets.map(queueItem), songs, queueLimit + 1);
  if (!plan.length) return [];
  const keys = new Set(plan.map(queueKey));
  const next = [...plan, ...rows.filter(row => !keys.has(queueKey(row)))];
  return next.length <= queueLimit ? next : [];
}

export function moveInQueue(rows: QueueRow[], index: number, shift: -1 | 1) {
  if (!rows[index] || !rows[index + shift]) return rows;
  const next = rows.slice();
  next.splice(index + shift, 0, ...next.splice(index, 1));
  return next;
}

export function rangeName(item: QueueItem) {
  if (!item.start) return 'Full song';
  return item.end ? 'm. ' + item.start + '–' + item.end : 'From m. ' + item.start;
}
