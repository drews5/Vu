import { useState, type ReactNode } from 'react';
import type { Rehearsal } from './api';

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

export function RehearsalCalendar({ items, today, details }: {
  items: Rehearsal[];
  today: string;
  details: (item: Rehearsal) => ReactNode;
}) {
  const firstDay = items.find(item => item.day >= today)?.day ?? today;
  const [month, setMonth] = useState(firstDay.slice(0, 7));
  const [selected, setSelected] = useState(firstDay);
  const beginning = fromIso(month + '-01');
  const firstWeekday = (beginning.getUTCDay() + 6) % 7;
  const monthLength = new Date(Date.UTC(beginning.getUTCFullYear(), beginning.getUTCMonth() + 1, 0)).getUTCDate();
  const monthItems = items.filter(item => item.day.startsWith(month));
  const activeDay = monthItems.some(item => item.day === selected) ? selected : monthItems[0]?.day;
  const visible = monthItems.filter(item => item.day === activeDay);

  function move(delta: number) {
    const next = toIso(new Date(Date.UTC(beginning.getUTCFullYear(), beginning.getUTCMonth() + delta, 1)));
    setMonth(next.slice(0, 7));
    setSelected(items.find(item => item.day.startsWith(next.slice(0, 7)))?.day ?? '');
  }

  return <div className="vu-calendar-layout">
    <div className="vu-calendar-month">
      <div className="vu-calendar-heading">
        <h3 aria-live="polite">{monthLabel.format(beginning)}</h3>
        <div className="vu-hub-actions">
          <button type="button" className="vu-hub-secondary" onClick={() => move(-1)} aria-label="Previous month">Previous</button>
          <button type="button" className="vu-hub-secondary" onClick={() => move(1)} aria-label="Next month">Next</button>
        </div>
      </div>
      <div className="vu-calendar-grid" aria-label={monthLabel.format(beginning)}>
        {days.map(day => <div key={day} className="vu-calendar-weekday">{day}</div>)}
        {Array.from({ length: firstWeekday }, (_, i) => <div key={'blank-' + i} aria-hidden="true" className="vu-calendar-blank" />)}
        {Array.from({ length: monthLength }, (_, i) => {
          const number = i + 1;
          const iso = month + '-' + String(number).padStart(2, '0');
          const rehearsals = monthItems.filter(item => item.day === iso);
          const type = rehearsals[0] && rehearsalType(rehearsals[0]);
          return type
            ? <button type="button" className="vu-calendar-day" key={iso} data-type={type.toLowerCase()}
                aria-label={`${dateLabel.format(fromIso(iso))}, ${rehearsals.length === 1 ? type : rehearsals.length + ' rehearsals'}`}
                aria-pressed={activeDay === iso} aria-current={iso === today ? 'date' : undefined} onClick={() => setSelected(iso)}>
                <strong>{number}</strong><span>{type}</span>
              </button>
            : <div key={iso} className="vu-calendar-day" data-empty aria-current={iso === today ? 'date' : undefined}>{number}</div>;
        })}
      </div>
      <ul className="vu-calendar-legend" aria-label="Calendar key">
        <li>Rehearsal</li><li>Targets posted</li><li>Dress rehearsal</li><li>Tentative</li>
      </ul>
    </div>
    <div className="vu-calendar-details" aria-live="polite">
      {visible.length > 0 ? visible.map(item => <div key={item.id} className="vu-calendar-detail">{details(item)}</div>)
        : <p>No rehearsals on the calendar this month.</p>}
    </div>
  </div>;
}
