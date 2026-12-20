import { toCalendarTimestamp } from '../utils/eventDate';
import type { Rehearsal } from './api';

const clock = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'America/Chicago', hourCycle: 'h23', hour: '2-digit', minute: '2-digit',
});

function centralInstant(day: string, hour: string, minute: string, period: string) {
  const hh = Number(hour) % 12 + (period === 'PM' ? 12 : 0);
  const time = String(hh).padStart(2, '0') + ':' + (minute || '00');
  // Cross-check both offsets. Reject skipped or repeated local times on DST transition days.
  const candidates = ['-05:00', '-06:00']
    .map(offset => new Date(day + 'T' + time + ':00' + offset))
    .filter(value => Number.isFinite(value.getTime()) && clock.format(value) === time);
  return candidates.length === 1 ? candidates[0] : null;
}

export function rehearsalRange(item: Rehearsal) {
  // Time is free text. Only offer an export for unambiguous, same-day time ranges.
  const match = item.time.trim().toUpperCase().match(
    /^(1[0-2]|0?[1-9])(?::([0-5]\d))?\s*(AM|PM)?\s*[-–—]\s*(1[0-2]|0?[1-9])(?::([0-5]\d))?\s*(AM|PM)(?:\s*CT)?$/,
  );
  if (!match) return null;
  const [, h1, m1, p1, h2, m2, p2] = match;
  const start = centralInstant(item.day, h1, m1, p1 || p2);
  const end = centralInstant(item.day, h2, m2, p2);
  return start && end && end > start ? { start, end } : null;
}

function field(value: string) {
  return value.replace(/[\\;,]/g, '\\$&').replace(/\r\n?|\n/g, '\\n');
}

// RFC 5545 lines are folded at 75 UTF-8 octets, never inside a character.
function fold(line: string) {
  const encoder = new TextEncoder();
  let result = '';
  let bytes = 0;
  for (const char of line) {
    const size = encoder.encode(char).length;
    if (bytes + size > 75) {
      result += '\r\n ';
      bytes = 1;
    }
    result += char;
    bytes += size;
  }
  return result;
}

export function rehearsalFile(item: Rehearsal, range: { start: Date; end: Date }, dress: boolean) {
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Vocal U//Member Hub//EN',
    'BEGIN:VEVENT',
    'UID:' + field(item.id) + '@vocalu.org',
    'DTSTAMP:' + toCalendarTimestamp(new Date()),
    'DTSTART:' + toCalendarTimestamp(range.start),
    'DTEND:' + toCalendarTimestamp(range.end),
    'SUMMARY:Vocal U ' + (dress ? 'dress rehearsal' : 'rehearsal'),
    'LOCATION:' + field(item.room),
    'DESCRIPTION:' + field(item.targets),
    'CLASS:PRIVATE',
    'END:VEVENT',
    'END:VCALENDAR',
    '',
  ].map(fold).join('\r\n');
}
