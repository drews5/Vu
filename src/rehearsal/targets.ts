import type { Rehearsal } from '../memberHub/api';
import { rehearsalCategory } from '../memberHub/rehearsalTypes';
import { rehearsalRange } from '../memberHub/rehearsalCalendarFile';
import { formatTime, type Song } from './catalog';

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

// Use the calendar's Central time conversion, including DST. A free-form time
// such as "TBD" must stay visible for the whole day. Handle two practices on
// one day in time order even if the director entered them in reverse.
export function upcomingRehearsals(rehearsals: Rehearsal[], todayIso: string, now = Date.now()): Rehearsal[] {
  return rehearsals
    .filter(item => item.day >= todayIso)
    .map(item => ({ item, range: rehearsalRange(item) }))
    .filter(({ item, range }) => item.day !== todayIso || !range || range.end.getTime() > now)
    .sort((a, b) => a.item.day.localeCompare(b.item.day) ||
      (a.range?.start.getTime() ?? Number.MAX_SAFE_INTEGER) - (b.range?.start.getTime() ?? Number.MAX_SAFE_INTEGER))
    .map(row => row.item);
}

export function nextTargetRehearsal(rehearsals: Rehearsal[], todayIso: string, now = Date.now()): Rehearsal | undefined {
  return upcomingRehearsals(rehearsals, todayIso, now).find(item => rehearsalCategory(item) === 'rehearsal');
}

export function parseRehearsalTargets(rehearsal: Rehearsal | undefined, songs: Song[]): RehearsalTargetItem[] {
  if (!rehearsal?.targets.trim() || !songs.length) return [];
  const names = new Map<string, Song>();
  for (const song of songs) {
    const title = normalizeTitle(song.title);
    if (title && !names.has(title)) names.set(title, song);
  }
  // Match longer names first so "Body" won't swallow "Body Language".
  const patterns = Array.from(names.keys()).sort((a, b) => b.length - a.length)
    .map(name => name.replace(/ /g, '[^a-z0-9]+'));
  for (const [pattern, title] of songAliases) {
    if (names.has(title)) patterns.push(pattern.source);
  }
  if (!patterns.length) return [];
  const matcher = new RegExp('\\b(?:' + patterns.join('|') + ')\\b', 'gi');
  const items: RehearsalTargetItem[] = [];
  const seen = new Set<string>();
  const notes = rehearsal.targets.split(/(?:^|\n)\s*MD Recap:/i)[0];
  const matches = [...notes.matchAll(matcher)];
  for (const [i, match] of matches.entries()) {
    const title = normalizeTitle(match[0]);
    const alias = songAliases.find(([pattern]) => pattern.test(title));
    const song = names.get(title) ?? (alias && names.get(alias[1]));
    if (!song) continue;
    const block = notes.slice(match.index! + match[0].length, matches[i + 1]?.index);
    const ranges = [...block.matchAll(/\b(?:mm?|measures?|bars?)\.?\s*(\d{1,4})\b(?:\s*(?:[-–—]|to|through)\s*(\d{1,4}|end)\b)?/gi)];
    for (const range of ranges.length ? ranges : [undefined]) {
      const startMeasure = Number(range?.[1]) || undefined;
      const end = Number(range?.[2]);
      const endMeasure = startMeasure && end >= startMeasure ? end : undefined;
      const fullSong = !startMeasure && /\bfull song\b/i.test(block);
      const label = startMeasure
        ? 'm. ' + startMeasure + (endMeasure ? '–' + endMeasure : range?.[2]?.toLowerCase() === 'end' ? '–end' : '')
        : fullSong ? 'Full song' : 'Rehearse';
      const key = [song.id, startMeasure, endMeasure].join(':');
      if (seen.has(key)) continue;
      seen.add(key);
      items.push({
        id: rehearsal.id + '-' + key, song, songLabel: song.title,
        startMeasure, endMeasure, fullSong, label,
      });
    }
  }
  return items;
}

export function targetPracticeUrl(target: RehearsalTargetItem, autoLoop = false): string {
  if (!target.song) return '/rehearsal';
  const params = new URLSearchParams({ song: target.song.id });
  if (target.startMeasure) params.set('m', String(target.startMeasure));
  if (target.endMeasure) params.set('end', String(target.endMeasure));
  if (autoLoop) params.set('loop', '1');
  return `/rehearsal?${params.toString()}`;
}
