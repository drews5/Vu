import type { Rehearsal } from '../memberHub/api';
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
  const params = new URLSearchParams({ song: target.song.id });
  if (target.startMeasure) params.set('m', String(target.startMeasure));
  if (target.endMeasure) params.set('end', String(target.endMeasure));
  if (autoLoop) params.set('loop', '1');
  return `/rehearsal?${params.toString()}`;
}

function to24Hour(hour: number, meridiem?: string): number {
  if (!meridiem) return hour >= 1 && hour <= 7 ? hour + 12 : hour;
  const upper = meridiem.toUpperCase();
  if (upper === 'PM' && hour < 12) return hour + 12;
  if (upper === 'AM' && hour === 12) return 0;
  return hour;
}

function formatClock(hour: number, minute: number) {
  return `${String(hour).padStart(2, '0')}${String(minute).padStart(2, '0')}00`;
}

function parseRehearsalHours(dayIso: string, rawTime: string) {
  const isSunday = new Date(dayIso + 'T00:00:00Z').getUTCDay() === 0;
  const defaultStart = isSunday ? 18 : 19;
  const rangeMatch = rawTime.match(/(\d{1,2})(?::(\d{2}))?\s*(AM|PM)?\s*[–—-]\s*(\d{1,2})(?::(\d{2}))?\s*(AM|PM)?/i);
  if (rangeMatch) {
    const endMeridiem = rangeMatch[6];
    const startMeridiem = rangeMatch[3] || endMeridiem;
    const startH = to24Hour(Number(rangeMatch[1]), startMeridiem);
    const startM = Number(rangeMatch[2] || '0');
    const endH = to24Hour(Number(rangeMatch[4]), endMeridiem || startMeridiem);
    const endM = Number(rangeMatch[5] || '0');
    return { start: formatClock(startH, startM), end: formatClock(endH, endM) };
  }
  const singleMatch = rawTime.match(/(\d{1,2})(?::(\d{2}))?\s*(AM|PM)?/i);
  if (singleMatch) {
    const startH = to24Hour(Number(singleMatch[1]), singleMatch[3]);
    const startM = Number(singleMatch[2] || '0');
    const endH = Math.min(23, startH + 2);
    return { start: formatClock(startH, startM), end: formatClock(endH, startM) };
  }
  return { start: formatClock(defaultStart, 0), end: formatClock(defaultStart + 2, 0) };
}

export function rehearsalGoogleCalendarUrl(item: Rehearsal): string {
  const dateCompact = item.day.replace(/-/g, '');
  const { start, end } = parseRehearsalHours(item.day, item.time);
  const summary = item.targets
    ? `Vocal U Rehearsal · ${item.targets.split('\n')[0].slice(0, 60)}`
    : 'Vocal U Rehearsal';
  const params = new URLSearchParams({
    action: 'TEMPLATE',
    text: summary,
    dates: `${dateCompact}T${start}/${dateCompact}T${end}`,
    ctz: 'America/Chicago',
    location: item.room || 'Ferguson Hall, UMN',
    details: item.targets ? `Targets:\n${item.targets}\n\nOpen Rehearsal Room: https://vocalu.org/rehearsal` : 'Open Rehearsal Room: https://vocalu.org/rehearsal',
  });
  return `https://www.google.com/calendar/render?${params.toString()}`;
}

function escapeIcsText(value: string) {
  return value.replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/,/g, '\\,').replace(/;/g, '\\;');
}

export function downloadRehearsalIcs(item: Rehearsal) {
  const dateCompact = item.day.replace(/-/g, '');
  const { start, end } = parseRehearsalHours(item.day, item.time);
  const summary = /^dress rehearsal\b/i.test(item.targets) ? 'Vocal U Dress Rehearsal' : 'Vocal U Rehearsal';
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Vocal U//Member Hub//EN',
    'BEGIN:VEVENT',
    `UID:vu-rehearsal-${item.id}@vocalu`,
    `DTSTART;TZID=America/Chicago:${dateCompact}T${start}`,
    `DTEND;TZID=America/Chicago:${dateCompact}T${end}`,
    `SUMMARY:${escapeIcsText(summary)}`,
    `LOCATION:${escapeIcsText(item.room || 'Ferguson Hall, UMN')}`,
    `DESCRIPTION:${escapeIcsText(item.targets || 'Weekly Vocal U rehearsal')}`,
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n');
  const blob = new Blob([lines], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `vocal-u-rehearsal-${item.day}.ics`;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
