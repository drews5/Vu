import { useState, type ReactNode } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight, MapPin } from 'lucide-react';
import { Link } from 'react-router-dom';
import type { Rehearsal } from './api';
import type { HubEvent } from './upcomingEvents';

export type CalendarCategory = 'rehearsal' | 'due' | 'event' | 'showcase';

const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const daysShort = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
const monthLabel = new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const shortMonthLabel = new Intl.DateTimeFormat('en-US', { month: 'long', timeZone: 'UTC' });
const dateLabel = new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
const fromIso = (value: string) => new Date(value + 'T00:00:00Z');
const toIso = (date: Date) => date.toISOString().slice(0, 10);

export function rehearsalType(item: Rehearsal) {
  if (/^(?:due(?:\s+date)?|deadline)\b/i.test(item.targets) || /\b(?:due|deadline|closes?|submit\s+by|payment\s+due)\b/i.test(item.targets) || /^due\b/i.test(item.room)) {
    return 'Due date';
  }
  if (/\bshowcase\b/i.test(item.targets)) return 'Showcase';
  if (/^tentative\b/i.test(item.targets)) return 'Tentative';
  if (/^dress rehearsal\b/i.test(item.targets)) return 'Dress';
  return 'Rehearsal';
}

export function eventCategory(ev: HubEvent): 'showcase' | 'event' {
  return ev.isShowcase || /\bshowcase\b/i.test(ev.title) ? 'showcase' : 'event';
}

export function rehearsalCategory(item: Rehearsal): CalendarCategory {
  const t = rehearsalType(item);
  if (t === 'Due date') return 'due';
  if (t === 'Showcase') return 'showcase';
  return 'rehearsal';
}

function dayCategories(rehearsals: Rehearsal[], events: HubEvent[]): CalendarCategory[] {
  const set = new Set<CalendarCategory>();
  for (const ev of events) set.add(eventCategory(ev));
  for (const r of rehearsals) set.add(rehearsalCategory(r));
  const order: CalendarCategory[] = ['showcase', 'event', 'due', 'rehearsal'];
  return order.filter(c => set.has(c));
}

function categoryDisplayLabel(cat: CalendarCategory, dayRehearsals: Rehearsal[]): string {
  if (cat === 'showcase') return 'Showcase';
  if (cat === 'event') return 'Event';
  if (cat === 'due') return 'Due';
  const r = dayRehearsals[0];
  if (r) {
    const t = rehearsalType(r);
    if (t === 'Dress') return 'Dress';
    if (t === 'Tentative') return 'Tentative';
  }
  return 'Rehearsal';
}

type SemesterTerm = {
  year: number;
  term: 'spring' | 'fall';
};

function termFromMonth(monthIso: string): SemesterTerm {
  const [yStr, mStr] = monthIso.split('-');
  const year = Number(yStr) || 2026;
  const month = Number(mStr) || 9;
  return month <= 6 ? { year, term: 'spring' } : { year, term: 'fall' };
}

function stepTerm(current: SemesterTerm, delta: number): SemesterTerm {
  let idx = current.year * 2 + (current.term === 'fall' ? 1 : 0) + delta;
  const year = Math.floor(idx / 2);
  const term = idx % 2 === 0 ? 'spring' : 'fall';
  return { year, term };
}

function semesterMonths(term: SemesterTerm): string[] {
  const list = term.term === 'spring' ? ['01', '02', '03', '04', '05'] : ['08', '09', '10', '11', '12'];
  return list.map(m => `${term.year}-${m}`);
}

function formatSemesterTitle(term: SemesterTerm): string {
  return `${term.term === 'spring' ? 'Spring' : 'Fall'} ${term.year}`;
}

export function RehearsalCalendar({
  items, today, details, events = [], edit = false, mode = 'month', onChangeMode,
}: {
  items: Rehearsal[];
  today: string;
  details: (item: Rehearsal) => ReactNode;
  events?: HubEvent[];
  edit?: boolean;
  mode?: 'month' | 'semester';
  onChangeMode?: (nextMode: 'month' | 'semester') => void;
}) {
  const nextUpcoming = items.find(item => item.day >= today)?.day;
  const firstDay = nextUpcoming ?? today;
  const [month, setMonth] = useState(firstDay.slice(0, 7));
  const [selected, setSelected] = useState(firstDay);
  const [semester, setSemester] = useState<SemesterTerm>(() => termFromMonth(firstDay.slice(0, 7)));

  const beginning = fromIso(month + '-01');
  const firstWeekday = (beginning.getUTCDay() + 6) % 7;
  const monthLength = new Date(Date.UTC(beginning.getUTCFullYear(), beginning.getUTCMonth() + 1, 0)).getUTCDate();
  const monthItems = items.filter(item => item.day.startsWith(month));
  const monthEvents = !edit ? events.filter(ev => ev.day.startsWith(month)) : [];

  const semesterMonthKeys = semesterMonths(semester);
  const semesterItems = items.filter(item => semesterMonthKeys.some(m => item.day.startsWith(m)));
  const semesterEvents = !edit ? events.filter(ev => semesterMonthKeys.some(m => ev.day.startsWith(m))) : [];

  const activeScopeItems = mode === 'semester' ? semesterItems : monthItems;
  const activeScopeEvents = mode === 'semester' ? semesterEvents : monthEvents;

  const hasValidSelection =
    activeScopeItems.some(item => item.day === selected) || activeScopeEvents.some(ev => ev.day === selected);
  const activeDay = hasValidSelection ? selected : (activeScopeItems[0]?.day ?? activeScopeEvents[0]?.day ?? '');
  const visible = activeScopeItems.filter(item => item.day === activeDay);
  const visibleEvents = activeScopeEvents.filter(ev => ev.day === activeDay);

  function moveMonth(delta: number) {
    const next = toIso(new Date(Date.UTC(beginning.getUTCFullYear(), beginning.getUTCMonth() + delta, 1)));
    const nextMonth = next.slice(0, 7);
    setMonth(nextMonth);
    setSemester(termFromMonth(nextMonth));
    const candidate = items.find(item => item.day.startsWith(nextMonth))?.day
      ?? (!edit ? events.find(ev => ev.day.startsWith(nextMonth))?.day ?? '' : '');
    setSelected(candidate);
  }

  function moveSemester(delta: number) {
    const nextTerm = stepTerm(semester, delta);
    setSemester(nextTerm);
    const months = semesterMonths(nextTerm);
    setMonth(months[0]);
    const candidate = items.find(item => months.some(m => item.day.startsWith(m)))?.day
      ?? (!edit ? events.find(ev => months.some(m => ev.day.startsWith(m)))?.day ?? '' : '');
    setSelected(candidate);
  }

  function jumpToNext() {
    const focusMonth = firstDay.slice(0, 7);
    setMonth(focusMonth);
    setSemester(termFromMonth(focusMonth));
    setSelected(firstDay);
  }

  const focusTerm = termFromMonth(firstDay.slice(0, 7));
  const awayFromFocus = mode === 'semester'
    ? (semester.year !== focusTerm.year || semester.term !== focusTerm.term || activeDay !== firstDay)
    : (month !== firstDay.slice(0, 7) || activeDay !== firstDay);

  return (
    <div className="vu-calendar-layout">
      <div className="vu-calendar-month">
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
                onClick={() => (mode === 'semester' ? moveSemester(-1) : moveMonth(-1))}
                aria-label={mode === 'semester' ? 'Previous semester' : 'Previous month'}
                title={mode === 'semester' ? 'Previous semester' : 'Previous month'}
              >
                <ChevronLeft size={18} aria-hidden="true" />
              </button>
              <button
                type="button"
                className="vu-hub-icon-btn"
                onClick={() => (mode === 'semester' ? moveSemester(1) : moveMonth(1))}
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
              const dayRehearsals = monthItems.filter(item => item.day === iso);
              const dayEvents = monthEvents.filter(ev => ev.day === iso);
              const cats = dayCategories(dayRehearsals, dayEvents);
              const primaryCat = cats[0] ?? null;

              return primaryCat ? (
                <button
                  type="button"
                  className="vu-calendar-day"
                  key={iso}
                  data-category={primaryCat}
                  aria-label={`${dateLabel.format(fromIso(iso))}, ${
                    dayEvents[0]?.title ?? (dayRehearsals.length === 1 ? rehearsalType(dayRehearsals[0]) : `${dayRehearsals.length} rehearsals`)
                  }`}
                  aria-pressed={activeDay === iso}
                  aria-current={iso === today ? 'date' : undefined}
                  onClick={() => setSelected(iso)}
                >
                  <div className="vu-cal-day-top">
                    <strong>{number}</strong>
                    {dayRehearsals.length + dayEvents.length > 1 && (
                      <span className="vu-cal-count">+{dayRehearsals.length + dayEvents.length - 1}</span>
                    )}
                  </div>
                  <span className="vu-cal-tag">{categoryDisplayLabel(primaryCat, dayRehearsals)}</span>
                  <span className="vu-cal-dots" aria-hidden="true">
                    {cats.map(c => <i key={c} data-dot={c} />)}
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
              const mFirstWeekday = (mStart.getUTCDay() + 6) % 7;
              const mLength = new Date(Date.UTC(mStart.getUTCFullYear(), mStart.getUTCMonth() + 1, 0)).getUTCDate();
              return (
                <div className="vu-semester-month" key={mKey}>
                  <button
                    type="button"
                    className="vu-semester-month-head"
                    onClick={() => {
                      setMonth(mKey);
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
                      const dayRehearsals = semesterItems.filter(item => item.day === iso);
                      const dayEvents = semesterEvents.filter(ev => ev.day === iso);
                      const cats = dayCategories(dayRehearsals, dayEvents);
                      const primary = cats[0];
                      return primary ? (
                        <button
                          key={iso}
                          type="button"
                          className="vu-semester-day is-marked"
                          data-category={primary}
                          aria-pressed={activeDay === iso}
                          aria-current={iso === today ? 'date' : undefined}
                          aria-label={dateLabel.format(fromIso(iso))}
                          onClick={() => {
                            setMonth(mKey);
                            setSelected(iso);
                          }}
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

      <div className="vu-calendar-details" aria-live="polite">
        {visible.length > 0 || visibleEvents.length > 0 ? (
          <>
            {mode === 'semester' && activeDay && onChangeMode && (
              <div className="vu-semester-detail-nav">
                <span>{dateLabel.format(fromIso(activeDay))}</span>
                <button
                  type="button"
                  className="vu-hub-secondary vu-cal-open-month"
                  onClick={() => {
                    setMonth(activeDay.slice(0, 7));
                    onChangeMode('month');
                  }}
                >
                  Open month
                </button>
              </div>
            )}
            {visible.map(item => <div key={item.id} className="vu-calendar-detail">{details(item)}</div>)}
            {visibleEvents.map(ev => {
              const cat = eventCategory(ev);
              return (
                <div key={ev.id} className="vu-calendar-detail vu-calendar-show-detail">
                  <div className="vu-calendar-detail-title">
                    <strong>{ev.title}</strong>
                    <span className="vu-calendar-kind" data-type={cat}>{cat === 'showcase' ? 'Showcase' : 'Event'}</span>
                  </div>
                  <p className="vu-hub-note">
                    <CalendarDays size={13} aria-hidden="true" /> {ev.dateLabel} · {ev.displayTime}
                  </p>
                  <p className="vu-hub-note">
                    <MapPin size={13} aria-hidden="true" /> {ev.location}
                  </p>
                  <div className="vu-hub-actions vu-cal-detail-actions">
                    <Link className="vu-hub-button" to={ev.path}>Event details</Link>
                  </div>
                </div>
              );
            })}
          </>
        ) : (
          <div className="vu-cal-empty-detail">
            <p className="vu-hub-note">
              No dates posted for {mode === 'semester' ? formatSemesterTitle(semester) : monthLabel.format(beginning)}.
            </p>
            {nextUpcoming && (
              <button type="button" className="vu-hub-secondary" onClick={jumpToNext}>
                Jump to next rehearsal
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
