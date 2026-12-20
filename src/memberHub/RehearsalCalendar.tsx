import { useMemo, useRef, useState, type ReactNode } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight, MapPin } from 'lucide-react';
import { Link } from 'react-router-dom';
import type { Rehearsal } from './api';
import type { HubEvent } from './upcomingEvents';
import { rehearsalCategory, rehearsalType, type CalendarCategory } from './rehearsalTypes';

export { rehearsalCategory, rehearsalType, type CalendarCategory };

const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const daysShort = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
const monthLabel = new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const shortMonthLabel = new Intl.DateTimeFormat('en-US', { month: 'long', timeZone: 'UTC' });
const dateLabel = new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
const compactDate = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const fromIso = (value: string) => new Date(value + 'T00:00:00Z');
const toIso = (date: Date) => date.toISOString().slice(0, 10);

export function eventCategory(ev: HubEvent): 'showcase' | 'event' {
  return ev.isShowcase || /\bshowcase\b/i.test(ev.title) ? 'showcase' : 'event';
}

type Entry = Rehearsal | HubEvent;
type Details = (item: Rehearsal) => ReactNode;

const priority: CalendarCategory[] = ['showcase', 'event', 'due', 'rehearsal'];
const noEvents: HubEvent[] = [];

function buildSchedule(items: Rehearsal[], events: HubEvent[]) {
  const byDay = new Map<string, { rows: Entry[]; categories: CalendarCategory[]; labels: string[] }>();
  const entries = [...items, ...events].sort((a, b) => a.day.localeCompare(b.day));
  for (const entry of entries) {
    if (!byDay.has(entry.day)) byDay.set(entry.day, { rows: [], categories: [], labels: [] });
    const day = byDay.get(entry.day)!;
    const category = 'targets' in entry ? rehearsalCategory(entry) : eventCategory(entry);
    day.rows.push(entry);
    if (!day.categories.includes(category)) {
      day.categories.push(category);
      day.categories.sort((a, b) => priority.indexOf(a) - priority.indexOf(b));
    }
    day.labels.push('targets' in entry ? rehearsalType(entry) : entry.title);
  }
  return { byDay, dates: [...byDay.keys()], entries };
}

function tagLabel(category: CalendarCategory, rows: Entry[]) {
  if (category === 'showcase') return 'Showcase';
  if (category === 'event') return 'Event';
  if (category === 'due') return 'Due';
  const rehearsal = rows.find((row): row is Rehearsal => 'targets' in row);
  return rehearsal ? rehearsalType(rehearsal) : 'Rehearsal';
}

function eventDetails(event: HubEvent) {
  const category = eventCategory(event);
  return (
    <div className="vu-cal-detail-body">
      <div className="vu-calendar-detail-title">
        <strong>{event.title}</strong>
        <span className="vu-calendar-kind" data-type={category}>{category === 'showcase' ? 'Showcase' : 'Event'}</span>
      </div>
      <p className="vu-hub-note vu-cal-meta">
        <span><CalendarDays size={14} aria-hidden="true" /> {event.dateLabel} · {event.displayTime}</span>
        {event.location && <span><MapPin size={14} aria-hidden="true" /> {event.location}</span>}
      </p>
      <Link className="vu-hub-secondary" to={event.path}>Event details</Link>
    </div>
  );
}

function entryKey(entry: Entry) {
  return ('targets' in entry ? 'rehearsal-' : 'event-') + entry.id;
}

const pageSize = 8;

function Agenda({ entries, today, details }: { entries: Entry[]; today: string; details: Details }) {
  const [past, setPast] = useState(false);
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(pageSize);
  const search = query.trim().toLowerCase();
  const matches = useMemo(() => {
    const result = entries.filter(entry => {
      if ((entry.day < today) !== past) return false;
      if (!search) return true;
      const fields = 'targets' in entry
        ? [rehearsalType(entry), entry.time, entry.room, entry.targets]
        : [entry.title, entry.displayTime, entry.location, eventCategory(entry)];
      const date = fromIso(entry.day);
      return [entry.day, compactDate.format(date), dateLabel.format(date), ...fields].join(' ').toLowerCase().includes(search);
    });
    return past ? result.reverse() : result;
  }, [entries, today, past, search]);

  return (
    <>
      <div className="vu-agenda-filters">
        <div className="vu-calendar-view" role="group" aria-label="Date range">
          {[false, true].map(showPast => (
            <button key={String(showPast)} type="button" className="vu-hub-secondary" aria-pressed={past === showPast}
              onClick={() => { setPast(showPast); setLimit(pageSize); }}>{showPast ? 'Past' : 'Upcoming'}</button>
          ))}
        </div>
        <input type="search" aria-label="Search agenda" placeholder="Search songs, rooms or dates"
          value={query} onChange={event => { setQuery(event.currentTarget.value); setLimit(pageSize); }} />
      </div>
      <p className={matches.length ? 'sr-only' : 'vu-hub-note'} role="status">
        {matches.length ? `${matches.length} items` : search ? 'No matches in this date range.' : past ? 'No past dates.' : 'No upcoming dates posted.'}
      </p>
      <ul className="vu-hub-list vu-hub-dates">
        {matches.slice(0, limit).map(entry => (
          <li key={entryKey(entry)}>{'targets' in entry ? details(entry) : eventDetails(entry)}</li>
        ))}
      </ul>
      {matches.length > limit && (
        <button type="button" className="vu-hub-secondary" onClick={() => setLimit(limit + pageSize)}>
          Show {Math.min(matches.length - limit, pageSize)} more
        </button>
      )}
    </>
  );
}

type SemesterTerm = {
  year: number;
  term: 'spring' | 'fall';
};

function termFromMonth(monthIso: string): SemesterTerm {
  const [yStr, mStr] = monthIso.split('-');
  const year = Number(yStr);
  const month = Number(mStr);
  return month <= 6 ? { year, term: 'spring' } : { year, term: 'fall' };
}

function stepTerm(current: SemesterTerm, delta: number): SemesterTerm {
  const idx = current.year * 2 + (current.term === 'fall' ? 1 : 0) + delta;
  const year = Math.floor(idx / 2);
  const term = idx % 2 === 0 ? 'spring' : 'fall';
  return { year, term };
}

function semesterMonths(term: SemesterTerm): string[] {
  const list = term.term === 'spring' ? ['01', '02', '03', '04', '05', '06'] : ['07', '08', '09', '10', '11', '12'];
  return list.map(m => `${term.year}-${m}`);
}

function formatSemesterTitle(term: SemesterTerm): string {
  return `${term.term === 'spring' ? 'Spring' : 'Fall'} ${term.year}`;
}

export function RehearsalCalendar({
  items, today, details, events = noEvents, edit = false, mode = 'month', onChangeMode, focusDay,
}: {
  items: Rehearsal[];
  today: string;
  details: (item: Rehearsal) => ReactNode;
  events?: HubEvent[];
  edit?: boolean;
  focusDay?: string;
  mode?: 'month' | 'semester' | 'list';
  onChangeMode?: (nextMode: 'month' | 'semester') => void;
}) {
  // Build once per data refresh instead of scanning both arrays for each day cell.
  const { byDay, dates, entries } = useMemo(
    () => buildSchedule(items, edit ? noEvents : events), [items, events, edit],
  );
  const [cursor, setCursor] = useState<string | null>(null);
  const panel = useRef<HTMLDivElement>(null);
  const grid = useRef<HTMLDivElement>(null);
  if (mode === 'list') return <Agenda entries={entries} today={today} details={details} />;

  const nextUpcoming = dates.find(day => day >= today);
  const firstDay = nextUpcoming ?? today;
  const selected = cursor ?? (focusDay && byDay.has(focusDay) ? focusDay : firstDay);
  const month = selected.slice(0, 7);
  const semester = termFromMonth(month);
  const beginning = fromIso(month + '-01');
  const firstWeekday = beginning.getUTCDay();
  const monthLength = new Date(Date.UTC(beginning.getUTCFullYear(), beginning.getUTCMonth() + 1, 0)).getUTCDate();
  const semesterMonthKeys = semesterMonths(semester);
  const scope = mode === 'semester' ? semesterMonthKeys : [month];
  const activeDay = byDay.has(selected) ? selected : dates.find(day => scope.includes(day.slice(0, 7)));
  const visible = activeDay ? byDay.get(activeDay)?.rows : undefined;

  function move(delta: number) {
    const months = mode === 'semester'
      ? semesterMonths(stepTerm(semester, delta))
      : [toIso(new Date(Date.UTC(beginning.getUTCFullYear(), beginning.getUTCMonth() + delta, 1))).slice(0, 7)];
    const matching = dates.filter(day => months.includes(day.slice(0, 7)));
    setCursor(matching.find(day => day >= today) ?? matching[0] ?? months[0] + '-01');
  }

  function jumpToNext() {
    setCursor(firstDay);
  }

  function chooseDay(day: string) {
    setCursor(day);
    // In a single-column semester layout the details can be several screens away.
    if (window.matchMedia('(max-width: 960px)').matches) {
      requestAnimationFrame(() => panel.current?.scrollIntoView({ block: 'nearest' }));
    }
  }

  const awayFromFocus = nextUpcoming ? activeDay !== nextUpcoming : !scope.includes(today.slice(0, 7));

  return (
    <div className="vu-calendar-layout">
      <div className="vu-calendar-month" ref={grid}>
        <div className="vu-calendar-heading">
          <h3 aria-live="polite">
            {mode === 'semester' ? formatSemesterTitle(semester) : monthLabel.format(beginning)}
          </h3>
          <div className="vu-calendar-nav">
            {awayFromFocus && (
              <button type="button" className="vu-hub-secondary vu-cal-jump" onClick={jumpToNext}>
                {nextUpcoming ? 'Next up' : 'Today'}
              </button>
            )}
            <div className="vu-cal-arrows" role="group" aria-label={mode === 'semester' ? 'Change semester' : 'Change month'}>
              <button
                type="button"
                className="vu-hub-icon-btn"
                onClick={() => move(-1)}
                aria-label={mode === 'semester' ? 'Previous semester' : 'Previous month'}
                title={mode === 'semester' ? 'Previous semester' : 'Previous month'}
              >
                <ChevronLeft size={18} aria-hidden="true" />
              </button>
              <button
                type="button"
                className="vu-hub-icon-btn"
                onClick={() => move(1)}
                aria-label={mode === 'semester' ? 'Next semester' : 'Next month'}
                title={mode === 'semester' ? 'Next semester' : 'Next month'}
              >
                <ChevronRight size={18} aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>

        {mode === 'month' ? (
          <div className="vu-calendar-grid" aria-label={monthLabel.format(beginning)}>
            {days.map(day => <div key={day} className="vu-calendar-weekday">{day}</div>)}
            {Array.from({ length: firstWeekday }, (_, i) => <div key={'blank-' + i} aria-hidden="true" className="vu-calendar-blank" />)}
            {Array.from({ length: monthLength }, (_, i) => {
              const number = i + 1;
              const iso = month + '-' + String(number).padStart(2, '0');
              const day = byDay.get(iso);
              const primaryCat = day?.categories[0];
              return day && primaryCat ? (
                <button
                  type="button"
                  className="vu-calendar-day"
                  key={iso}
                  data-category={primaryCat}
                  aria-label={`${dateLabel.format(fromIso(iso))}, ${day.labels.join(', ')}`}
                  aria-pressed={activeDay === iso}
                  aria-current={iso === today ? 'date' : undefined}
                  onClick={() => chooseDay(iso)}
                >
                  <div className="vu-cal-day-top">
                    <strong>{number}</strong>
                    {day.rows.length > 1 && (
                      <span className="vu-cal-count">+{day.rows.length - 1}</span>
                    )}
                  </div>
                  <span className="vu-cal-tag">{tagLabel(primaryCat, day.rows)}</span>
                  <span className="vu-cal-dots" aria-hidden="true">
                    {day.categories.map(c => <i key={c} data-dot={c} />)}
                  </span>
                </button>
              ) : (
                <div key={iso} className="vu-calendar-day" data-empty aria-current={iso === today ? 'date' : undefined}>
                  <strong>{number}</strong>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="vu-semester-grid" aria-label={formatSemesterTitle(semester)}>
            {semesterMonthKeys.map(mKey => {
              const mStart = fromIso(mKey + '-01');
              const mFirstWeekday = mStart.getUTCDay();
              const mLength = new Date(Date.UTC(mStart.getUTCFullYear(), mStart.getUTCMonth() + 1, 0)).getUTCDate();
              return (
                <div className="vu-semester-month" key={mKey}>
                  <button
                    type="button"
                    className="vu-semester-month-head"
                    onClick={() => {
                      setCursor(activeDay?.startsWith(mKey) ? activeDay : mKey + '-01');
                      onChangeMode?.('month');
                    }}
                  >
                    {shortMonthLabel.format(mStart)}
                  </button>
                  <div className="vu-semester-mini-grid">
                    {daysShort.map((d, idx) => <span key={idx} className="vu-semester-wd">{d}</span>)}
                    {Array.from({ length: mFirstWeekday }, (_, i) => <span key={'b-' + i} />)}
                    {Array.from({ length: mLength }, (_, i) => {
                      const num = i + 1;
                      const iso = mKey + '-' + String(num).padStart(2, '0');
                      const day = byDay.get(iso);
                      const primary = day?.categories[0];
                      return day && primary ? (
                        <button
                          key={iso}
                          type="button"
                          className="vu-semester-day is-marked"
                          data-category={primary}
                          aria-pressed={activeDay === iso}
                          aria-current={iso === today ? 'date' : undefined}
                          aria-label={`${dateLabel.format(fromIso(iso))}, ${day.labels.join(', ')}`}
                          onClick={() => chooseDay(iso)}
                        >
                          {num}
                        </button>
                      ) : (
                        <span key={iso} className="vu-semester-day" aria-current={iso === today ? 'date' : undefined}>
                          {num}
                        </span>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        <ul className="vu-calendar-legend" aria-label="Calendar legend">
          <li data-cat="rehearsal">Rehearsal</li>
          <li data-cat="due">Due dates</li>
          <li data-cat="event">Event</li>
          <li data-cat="showcase">Showcase</li>
        </ul>
      </div>

      <div className="vu-calendar-details" aria-live="polite" ref={panel}>
        {visible?.length ? (
          <>
            {mode === 'semester' && activeDay && onChangeMode && (
              <div className="vu-semester-detail-nav">
                <span>{dateLabel.format(fromIso(activeDay))}</span>
                <button
                  type="button"
                  className="vu-hub-secondary vu-cal-open-month"
                  onClick={() => {
                    setCursor(activeDay);
                    onChangeMode('month');
                  }}
                >
                  Open month
                </button>
              </div>
            )}
            {visible.map(entry => (
              <div key={entryKey(entry)} className="vu-calendar-detail">
                {'targets' in entry ? details(entry) : eventDetails(entry)}
              </div>
            ))}
            {mode === 'semester' && (
              <button type="button" className="vu-hub-secondary vu-semester-return" onClick={() => {
                const button = grid.current?.querySelector<HTMLButtonElement>('button[aria-pressed="true"]');
                button?.focus({ preventScroll: true });
                button?.scrollIntoView({ block: 'center' });
              }}>Back to semester</button>
            )}
          </>
        ) : (
          <div className="vu-cal-empty-detail">
            <p className="vu-hub-note">
              No dates posted for {mode === 'semester' ? formatSemesterTitle(semester) : monthLabel.format(beginning)}.
            </p>
            {nextUpcoming && (
              <button type="button" className="vu-hub-secondary" onClick={jumpToNext}>
                Next scheduled date
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
