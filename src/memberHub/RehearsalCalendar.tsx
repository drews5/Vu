import { useState, type ReactNode } from 'react';
import { CalendarDays, CalendarPlus, ChevronLeft, ChevronRight, MapPin, Sparkles } from 'lucide-react';
import { Link } from 'react-router-dom';
import { getGoogleCalendarUrl, parseEventDate } from '../utils/eventDate';
import type { Rehearsal } from './api';

const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const monthLabel = new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const dateLabel = new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
const fromIso = (value: string) => new Date(value + 'T00:00:00Z');
const toIso = (date: Date) => date.toISOString().slice(0, 10);

export type CalendarShowcase = {
  title: string;
  day: string;
  date: string;
  dateLabel: string;
  display_time: string;
  location: string;
  address: string;
  description: string;
  path: string;
};

export function rehearsalType(item: Rehearsal) {
  if (/^tentative\b/i.test(item.targets)) return 'Tentative';
  if (/^dress rehearsal\b/i.test(item.targets)) return 'Dress';
  return item.targets ? 'Targets' : 'Rehearsal';
}

export function RehearsalCalendar({ items, today, details, showcase, edit = false }: {
  items: Rehearsal[];
  today: string;
  details: (item: Rehearsal) => ReactNode;
  showcase?: CalendarShowcase | null;
  edit?: boolean;
}) {
  const nextUpcoming = items.find(item => item.day >= today)?.day;
  const firstDay = nextUpcoming ?? today;
  const [month, setMonth] = useState(firstDay.slice(0, 7));
  const [selected, setSelected] = useState(firstDay);

  const beginning = fromIso(month + '-01');
  const firstWeekday = (beginning.getUTCDay() + 6) % 7;
  const monthLength = new Date(Date.UTC(beginning.getUTCFullYear(), beginning.getUTCMonth() + 1, 0)).getUTCDate();
  const monthItems = items.filter(item => item.day.startsWith(month));
  const showInMonth = !edit && showcase && showcase.day.startsWith(month) ? showcase : null;

  const hasValidSelection =
    monthItems.some(item => item.day === selected) || (showInMonth?.day === selected);
  const activeDay = hasValidSelection ? selected : (monthItems[0]?.day ?? showInMonth?.day ?? '');
  const visible = monthItems.filter(item => item.day === activeDay);
  const showActive = Boolean(showInMonth && showInMonth.day === activeDay);

  function move(delta: number) {
    const next = toIso(new Date(Date.UTC(beginning.getUTCFullYear(), beginning.getUTCMonth() + delta, 1)));
    const nextMonth = next.slice(0, 7);
    setMonth(nextMonth);
    const candidate = items.find(item => item.day.startsWith(nextMonth))?.day
      ?? (!edit && showcase?.day.startsWith(nextMonth) ? showcase.day : '');
    setSelected(candidate);
  }

  function jumpToNext() {
    setMonth(firstDay.slice(0, 7));
    setSelected(firstDay);
  }

  const awayFromFocus = month !== firstDay.slice(0, 7) || activeDay !== firstDay;

  return (
    <div className="vu-calendar-layout">
      <div className="vu-calendar-month">
        <div className="vu-calendar-heading">
          <h3 aria-live="polite">{monthLabel.format(beginning)}</h3>
          <div className="vu-calendar-nav">
            {awayFromFocus && (
              <button type="button" className="vu-hub-secondary vu-cal-jump" onClick={jumpToNext}>
                {nextUpcoming ? 'Next up' : 'Today'}
              </button>
            )}
            <div className="vu-cal-arrows" role="group" aria-label="Change month">
              <button type="button" className="vu-hub-icon-btn" onClick={() => move(-1)} aria-label="Previous month" title="Previous month">
                <ChevronLeft size={18} aria-hidden="true" />
              </button>
              <button type="button" className="vu-hub-icon-btn" onClick={() => move(1)} aria-label="Next month" title="Next month">
                <ChevronRight size={18} aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>

        <div className="vu-calendar-grid" aria-label={monthLabel.format(beginning)}>
          {days.map(day => <div key={day} className="vu-calendar-weekday">{day}</div>)}
          {Array.from({ length: firstWeekday }, (_, i) => <div key={'blank-' + i} aria-hidden="true" className="vu-calendar-blank" />)}
          {Array.from({ length: monthLength }, (_, i) => {
            const number = i + 1;
            const iso = month + '-' + String(number).padStart(2, '0');
            const rehearsals = monthItems.filter(item => item.day === iso);
            const hasShow = Boolean(showInMonth && showInMonth.day === iso);
            const primaryType = rehearsals[0] ? rehearsalType(rehearsals[0]) : hasShow ? 'Show' : null;

            return primaryType ? (
              <button
                type="button"
                className="vu-calendar-day"
                key={iso}
                data-type={primaryType.toLowerCase()}
                data-has-show={hasShow || undefined}
                aria-label={`${dateLabel.format(fromIso(iso))}, ${
                  rehearsals.length
                    ? (rehearsals.length === 1 ? primaryType : `${rehearsals.length} rehearsals`)
                    : showInMonth!.title
                }`}
                aria-pressed={activeDay === iso}
                aria-current={iso === today ? 'date' : undefined}
                onClick={() => setSelected(iso)}
              >
                <div className="vu-cal-day-top">
                  <strong>{number}</strong>
                  {rehearsals.length > 1 && <span className="vu-cal-count">+{rehearsals.length - 1}</span>}
                </div>
                <span className="vu-cal-tag">{primaryType}</span>
                <span className="vu-cal-dots" aria-hidden="true">
                  <i data-dot={primaryType.toLowerCase()} />
                  {hasShow && rehearsals.length > 0 && <i data-dot="show" />}
                </span>
              </button>
            ) : (
              <div key={iso} className="vu-calendar-day" data-empty aria-current={iso === today ? 'date' : undefined}>
                <strong>{number}</strong>
              </div>
            );
          })}
        </div>

        <ul className="vu-calendar-legend" aria-label="Calendar key">
          <li>Rehearsal</li>
          <li>Targets posted</li>
          <li>Dress rehearsal</li>
          <li>Tentative</li>
          {showInMonth && <li>Showcase</li>}
        </ul>
      </div>

      <div className="vu-calendar-details" aria-live="polite">
        {visible.length > 0 || showActive ? (
          <>
            {visible.map(item => <div key={item.id} className="vu-calendar-detail">{details(item)}</div>)}
            {showActive && showInMonth && (
              <div className="vu-calendar-detail vu-calendar-show-detail">
                <div className="vu-calendar-detail-title">
                  <strong><Sparkles size={15} aria-hidden="true" /> {showInMonth.title}</strong>
                  <span className="vu-calendar-kind" data-type="show">Showcase</span>
                </div>
                <p className="vu-hub-note">
                  <CalendarDays size={13} aria-hidden="true" /> {showInMonth.dateLabel} · {showInMonth.display_time}
                </p>
                <p className="vu-hub-note">
                  <MapPin size={13} aria-hidden="true" /> {showInMonth.location}
                </p>
                <div className="vu-hub-actions vu-cal-detail-actions">
                  <Link className="vu-hub-button" to={showInMonth.path}>Show details</Link>
                  <a
                    className="vu-hub-secondary"
                    href={getGoogleCalendarUrl({
                      title: showInMonth.title,
                      start: parseEventDate(showInMonth.date, showInMonth.display_time),
                      description: showInMonth.description,
                      location: `${showInMonth.location} ${showInMonth.address}`,
                    })}
                    target="_blank"
                    rel="noreferrer"
                  >
                    <CalendarPlus size={14} aria-hidden="true" /> Google Calendar
                  </a>
                </div>
              </div>
            )}
          </>
        ) : (
          <div className="vu-cal-empty-detail">
            <p className="vu-hub-note">No rehearsals posted for {monthLabel.format(beginning)}.</p>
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
