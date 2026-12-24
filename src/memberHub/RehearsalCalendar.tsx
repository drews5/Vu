import { useMemo, useRef, useState, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Link } from 'react-router-dom';
import type { Rehearsal } from './api';
import { DateTile } from './DateTile';
import { buildSchedule, dateLabel, eventCategory, fromIso, MonthGrid, monthLabel, stepMonth, type Entry } from './MonthGrid';
import type { HubEvent } from './upcomingEvents';
import { rehearsalType } from './rehearsalTypes';

const daysShort = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
const shortMonthLabel = new Intl.DateTimeFormat('en-US', { month: 'long', timeZone: 'UTC' });
const scheduleDate = new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
const compactDate = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

type Details = (item: Rehearsal) => ReactNode;
const noEvents: HubEvent[] = [];

function eventDetails(event: HubEvent) {
  return (
    <div className="vu-cal-detail-body">
      <DateTile day={event.day} kind="event" />
      <div className="vu-cal-when">
        <Link className="vu-cal-event" to={event.path}>{event.title}</Link>
        <p className="vu-cal-meta">{[scheduleDate.format(fromIso(event.day)), event.displayTime, event.location].filter(Boolean).join(' · ')}</p>
      </div>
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
            <button key={String(showPast)} type="button" aria-pressed={past === showPast}
              onClick={() => { setPast(showPast); setLimit(pageSize); }}>{showPast ? 'Past' : 'Upcoming'}</button>
          ))}
        </div>
        <input type="search" aria-label="Search agenda" placeholder="Search agenda"
          value={query} onChange={event => { setQuery(event.currentTarget.value); setLimit(pageSize); }} />
      </div>
      <p className={matches.length ? 'sr-only' : 'vu-hub-note'} role="status">
        {matches.length ? `${matches.length} items` : search ? 'No matches in this date range' : past ? 'No past dates' : 'No upcoming dates posted'}
      </p>
      <ul className="vu-hub-dates">
        {matches.slice(0, limit).map((entry, i) => (
          <li key={entryKey(entry)} data-next={!past && !search && i === 0 || undefined}>{'targets' in entry ? details(entry) : eventDetails(entry)}</li>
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
  const semesterMonthKeys = semesterMonths(semester);
  const scope = mode === 'semester' ? semesterMonthKeys : [month];
  const activeDay = byDay.has(selected) ? selected : dates.find(day => scope.includes(day.slice(0, 7)));
  const visible = activeDay ? byDay.get(activeDay)?.rows : undefined;

  function move(delta: number) {
    const months = mode === 'semester'
      ? semesterMonths(stepTerm(semester, delta))
      : [stepMonth(month, delta)];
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
              <button type="button" className="vu-cal-jump" onClick={jumpToNext}>
                {nextUpcoming ? 'Next up' : 'Today'}
              </button>
            )}
            <div className="vu-cal-arrows" role="group" aria-label={mode === 'semester' ? 'Change semester' : 'Change month'}>
              <button
                type="button"
                className="vu-cal-arrow"
                onClick={() => move(-1)}
                aria-label={mode === 'semester' ? 'Previous semester' : 'Previous month'}
                title={mode === 'semester' ? 'Previous semester' : 'Previous month'}
              >
                <ChevronLeft size={18} aria-hidden="true" />
              </button>
              <button
                type="button"
                className="vu-cal-arrow"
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
          <MonthGrid month={month} byDay={byDay} today={today} selected={activeDay ?? ''} choose={chooseDay} />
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

      </div>

      <div className="vu-calendar-details" aria-live="polite" ref={panel}>
        {visible?.length ? (
          <>
            {mode === 'semester' && activeDay && onChangeMode && (
              <div className="vu-semester-detail-nav">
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
              No dates posted for {mode === 'semester' ? formatSemesterTitle(semester) : monthLabel.format(beginning)}
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
