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
  // Time is free text. Only trust an unambiguous, same-day range.
  const match = item.time.trim().toUpperCase().match(
    /^(1[0-2]|0?[1-9])(?::([0-5]\d))?\s*(AM|PM)?\s*[-–—]\s*(1[0-2]|0?[1-9])(?::([0-5]\d))?\s*(AM|PM)(?:\s*CT)?$/,
  );
  if (!match) return null;
  const [, h1, m1, p1, h2, m2, p2] = match;
  const start = centralInstant(item.day, h1, m1, p1 || p2);
  const end = centralInstant(item.day, h2, m2, p2);
  return start && end && end > start ? { start, end } : null;
}
