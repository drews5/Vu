import type { Rehearsal } from '../memberHub/api';
import { formatTime, songSlug, type Song } from './catalog';

export type PracticeBookmark = {
  time: number;
  label: string;
  measure?: number;
  section?: string;
  note?: string;
};

export function normalizeBookmarks(raw: unknown): PracticeBookmark[] {
  if (!Array.isArray(raw)) return [];
  const items: PracticeBookmark[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue;
    const item = entry as Partial<PracticeBookmark>;
    if (typeof item.time !== 'number' || !Number.isFinite(item.time) || item.time < 0) continue;
    items.push({
      time: item.time,
      label: typeof item.label === 'string' && item.label.trim() ? item.label.trim() : formatTime(item.time),
      measure: typeof item.measure === 'number' && Number.isInteger(item.measure) && item.measure > 0 ? item.measure : undefined,
      section: typeof item.section === 'string' && item.section.trim() ? item.section.trim() : undefined,
      note: typeof item.note === 'string' && item.note.trim() ? item.note.trim() : undefined,
    });
  }
  return items.sort((a, b) => a.time - b.time);
}

export type RehearsalTargetItem = {
  id: string;
  song?: Song;
  songLabel: string;
  startMeasure?: number;
  endMeasure?: number;
  fullSong: boolean;
  label: string;
};

const songAliases: [RegExp, string][] = [
  [/\bsuat\b/i, 'shut up and teeth'],
  [/\bunderneath\b/i, 'underneath the tree'],
  [/\bhypothetical\b/i, 'hypotheticals'],
];

function normalizeTitle(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function findMatchingSong(text: string, songs: Song[]): Song | undefined {
  const normalized = normalizeTitle(text);
  if (!normalized) return undefined;
  for (const song of songs) {
    const title = normalizeTitle(song.title);
    if (title && normalized.includes(title)) return song;
  }
  for (const [pattern, targetTitle] of songAliases) {
    if (pattern.test(text)) {
      const match = songs.find(song => normalizeTitle(song.title).includes(targetTitle));
      if (match) return match;
    }
  }
  return undefined;
}

export function nextTargetRehearsal(rehearsals: Rehearsal[], todayIso: string): Rehearsal | undefined {
  const upcoming = rehearsals
    .filter(item => item.day >= todayIso)
    .sort((a, b) => a.day.localeCompare(b.day));
  return upcoming.find(item => item.targets.trim().length > 0) ?? upcoming[0];
}

export function parseRehearsalTargets(rehearsal: Rehearsal | undefined, songs: Song[]): RehearsalTargetItem[] {
  if (!rehearsal?.targets.trim()) return [];
  const blocks = rehearsal.targets
    .split(/\n\s*\n+/)
    .flatMap(block => block.split(/\s*&\s*/))
    .map(chunk => chunk.replace(/\s+/g, ' ').trim())
    .filter(Boolean);

  const items: RehearsalTargetItem[] = [];
  const seen = new Set<string>();

  for (let i = 0; i < blocks.length; i++) {
    const block = blocks[i];
    const song = findMatchingSong(block, songs);
    if (!song) continue;

    const rangeMatch = block.match(/\bm\.?\s*(\d+)(?:\s*[-–]\s*(\d+|end))?/i);
    const startMeasure = rangeMatch ? Number(rangeMatch[1]) : undefined;
    const endRaw = rangeMatch?.[2]?.toLowerCase();
    const endMeasure = endRaw && endRaw !== 'end' ? Number(endRaw) : undefined;
    const fullSong = /\bfull song\b/i.test(block);
    const label = startMeasure
      ? endMeasure ? `m. ${startMeasure}–${endMeasure}`
      : endRaw === 'end' ? `m. ${startMeasure}–end`
      : `m. ${startMeasure}`
      : fullSong ? 'Full song' : 'Rehearse';

    const dedupeKey = `${song.id}:${startMeasure ?? ''}:${endMeasure ?? ''}:${fullSong}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    items.push({
      id: `${rehearsal.id}-${i}-${song.id}`,
      song,
      songLabel: song.title,
      startMeasure,
      endMeasure,
      fullSong,
      label,
    });
  }

  return items;
}

export function targetPracticeUrl(target: RehearsalTargetItem, autoLoop = false): string {
  if (!target.song) return '/rehearsal';
  const params = new URLSearchParams({ song: songSlug(target.song.title) || target.song.id });
  if (target.startMeasure) params.set('m', String(target.startMeasure));
  if (target.endMeasure) params.set('end', String(target.endMeasure));
  if (autoLoop) params.set('loop', '1');
  return `/rehearsal?${params.toString()}`;
}
