import type { Rehearsal } from './api';

export type CalendarCategory = 'rehearsal' | 'due' | 'event' | 'showcase';

export function rehearsalType(item: Rehearsal) {
  const notes = item.targets.trim();
  if (/^due\b/i.test(item.room.trim()) || /\b(?:deadline|submit\s+by|closes)\b|\bdue\b(?!\s+to\b)/i.test(notes)) {
    return 'Due date';
  }
  // A dress rehearsal for the showcase is still a rehearsal.
  if (/^tentative\b/i.test(notes)) return 'Tentative';
  if (/\bdress rehearsal\b/i.test(notes)) return 'Dress';
  if (/\bshowcase\b/i.test(notes) && !/\brehearsal\b/i.test(notes)) return 'Showcase';
  return 'Rehearsal';
}

export function rehearsalCategory(item: Rehearsal): CalendarCategory {
  const t = rehearsalType(item);
  if (t === 'Due date') return 'due';
  if (t === 'Showcase') return 'showcase';
  return 'rehearsal';
}
