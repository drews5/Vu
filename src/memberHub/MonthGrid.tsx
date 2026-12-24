import type { Rehearsal } from './api';
import { rehearsalCategory, rehearsalType, type CalendarCategory } from './rehearsalTypes';
import type { HubEvent } from './upcomingEvents';
import './month-grid.css';

const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const monthLabel = new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
export const dateLabel = new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
export const fromIso = (value: string) => new Date(value + 'T00:00:00Z');
export const toIso = (date: Date) => date.toISOString().slice(0, 10);
/** Step whole months from a YYYY-MM key. */
export function stepMonth(month: string, delta: number) {
  const start = fromIso(month + '-01');
  return toIso(new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + delta, 1))).slice(0, 7);
}

export type Entry = Rehearsal | HubEvent;
export type ScheduleDay = { rows: Entry[]; categories: CalendarCategory[]; labels: string[] };
const priority: CalendarCategory[] = ['showcase', 'event', 'due', 'rehearsal'];

export function eventCategory(event: HubEvent): 'showcase' | 'event' {
  return event.isShowcase || /\bshowcase\b/i.test(event.title) ? 'showcase' : 'event';
}

/** What a date is called wherever it's listed: a deadline is named by its task. */
export function entryTitle(entry: Entry) {
  if (!('targets' in entry)) return entry.title;
  const kind = rehearsalType(entry);
  if (kind === 'Due date') {
    const task = entry.targets.replace(/\s+/g, ' ').trim().replace(/^due[: ]+/i, '');
    return task ? task.charAt(0).toUpperCase() + task.slice(1) : 'Deadline';
  }
  return kind === 'Tentative' ? 'Tentative rehearsal' : kind === 'Dress' ? 'Dress rehearsal' : kind;
}

export function entryCategory(entry: Entry): CalendarCategory {
  return 'targets' in entry ? rehearsalCategory(entry) : eventCategory(entry);
}

export function buildSchedule(items: Rehearsal[], events: HubEvent[]) {
  const byDay = new Map<string, ScheduleDay>();
  const entries: Entry[] = [...items, ...events].sort((a, b) => a.day.localeCompare(b.day));
  for (const entry of entries) {
    if (!byDay.has(entry.day)) byDay.set(entry.day, { rows: [], categories: [], labels: [] });
    const day = byDay.get(entry.day)!;
    const category = entryCategory(entry);
    day.rows.push(entry);
    if (!day.categories.includes(category)) {
      day.categories.push(category);
      day.categories.sort((a, b) => priority.indexOf(a) - priority.indexOf(b));
    }
    day.labels.push('targets' in entry ? rehearsalType(entry) : entry.title);
  }
  return { byDay, dates: [...byDay.keys()], entries };
}

/** One month as a real calendar, the same on Home and Schedule. */
export function MonthGrid({ month, byDay, today, selected, choose }: {
  month: string; byDay: Map<string, ScheduleDay>; today: string; selected?: string; choose: (day: string) => void;
}) {
  const start = fromIso(month + '-01');
  const blanks = start.getUTCDay();
  const length = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 0)).getUTCDate();
  const tail = (7 - (blanks + length) % 7) % 7;
  return <div className="vh-month" role="group" aria-label={monthLabel.format(start)}>
    {weekdays.map(day => <div key={day} className="vh-month-weekday" aria-hidden="true">{day}</div>)}
    {Array.from({ length: blanks }, (_, i) => <div key={'before-' + i} className="vh-day" data-outside aria-hidden="true" />)}
    {Array.from({ length }, (_, i) => {
      const iso = month + '-' + String(i + 1).padStart(2, '0');
      const day = byDay.get(iso);
      const attributes = {
        className: 'vh-day', 'data-past': iso < today || undefined,
        'aria-current': iso === today ? 'date' as const : undefined,
      };
      if (!day) return <div key={iso} {...attributes}><b>{i + 1}</b></div>;
      const more = day.rows.length - 2;
      return <button key={iso} type="button" {...attributes} aria-pressed={selected === undefined ? undefined : selected === iso}
        aria-label={dateLabel.format(fromIso(iso)) + ', ' + day.labels.join(', ')} onClick={() => choose(iso)}>
        <b>{i + 1}</b>
        {day.rows.slice(0, 2).map(entry => {
          const rehearsal = 'targets' in entry;
          const tentative = rehearsal && rehearsalType(entry) === 'Tentative';
          const time = rehearsal ? entry.time : entry.displayTime;
          return <span key={entry.id} className="vh-chip" data-category={entryCategory(entry)} data-tentative={tentative || undefined}>
            <span>{tentative ? 'Tentative' : entryTitle(entry)}</span>
            {time && !/tb[ad]/i.test(time) && <small>{time.replace(/\s*CT$/, '')}</small>}
          </span>;
        })}
        {more > 0 && <span className="vh-chip-more">{more} more</span>}
      </button>;
    })}
    {Array.from({ length: tail }, (_, i) => <div key={'after-' + i} className="vh-day" data-outside aria-hidden="true" />)}
  </div>;
}
