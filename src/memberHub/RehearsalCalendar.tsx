import { useState, type ReactNode } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight, MapPin } from 'lucide-react';
import { Link } from 'react-router-dom';
import type { Rehearsal } from './api';
import type { HubEvent } from './upcomingEvents';

const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const monthLabel = new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const dateLabel = new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
const fromIso = (value: string) => new Date(value + 'T00:00:00Z');
const toIso = (date: Date) => date.toISOString().slice(0, 10);

export function rehearsalType(item: Rehearsal) {
  if (/^tentative\b/i.test(item.targets)) return 'Tentative';
  if (/^dress rehearsal\b/i.test(item.targets)) return 'Dress';
  return item.targets ? 'Targets' : 'Rehearsal';
}

export function RehearsalCalendar({ items, today, details, events = [], edit = false }: {
  items: Rehearsal[];
  today: string;
  details: (item: Rehearsal) => ReactNode;
  events?: HubEvent[];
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
  const monthEvents = !edit ? events.filter(ev => ev.day.startsWith(month)) : [];

  const hasValidSelection =
    monthItems.some(item => item.day === selected) || monthEvents.some(ev => ev.day === selected);
  const activeDay = hasValidSelection ? selected : (monthItems[0]?.day ?? monthEvents[0]?.day ?? '');
  const visible = monthItems.filter(item => item.day === activeDay);
  const visibleEvents = monthEvents.filter(ev => ev.day === activeDay);

  function move(delta: number) {
    const next = toIso(new Date(Date.UTC(beginning.getUTCFullYear(), beginning.getUTCMonth() + delta, 1)));
    const nextMonth = next.slice(0, 7);
    setMonth(nextMonth);
    const candidate = items.find(item => item.day.startsWith(nextMonth))?.day
      ?? (!edit ? events.find(ev => ev.day.startsWith(nextMonth))?.day ?? '' : '');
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
            const dayEvents = monthEvents.filter(ev => ev.day === iso);
            const hasEvent = dayEvents.length > 0;
            const primaryType = rehearsals[0] ? rehearsalType(rehearsals[0]) : hasEvent ? 'Event' : null;

            return primaryType ? (
              <button
                type="button"
                className="vu-calendar-day"
                key={iso}
                data-type={primaryType.toLowerCase()}
                data-has-show={hasEvent || undefined}
                aria-label={`${dateLabel.format(fromIso(iso))}, ${
                  rehearsals.length
                    ? (rehearsals.length === 1 ? primaryType : `${rehearsals.length} rehearsals`)
                    : dayEvents[0].title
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
                  {hasEvent && rehearsals.length > 0 && <i data-dot="event" />}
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
          {monthEvents.length > 0 && <li>Event</li>}
        </ul>
      </div>

      <div className="vu-calendar-details" aria-live="polite">
        {visible.length > 0 || visibleEvents.length > 0 ? (
          <>
            {visible.map(item => <div key={item.id} className="vu-calendar-detail">{details(item)}</div>)}
            {visibleEvents.map(ev => (
              <div key={ev.id} className="vu-calendar-detail vu-calendar-show-detail">
                <div className="vu-calendar-detail-title">
                  <strong>{ev.title}</strong>
                  <span className="vu-calendar-kind" data-type="event">Event</span>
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
            ))}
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
