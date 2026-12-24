const month = new Intl.DateTimeFormat('en-US', { month: 'short', timeZone: 'UTC' });

/** The same date block on Home and Schedule. Color says what kind of day it is. */
export function DateTile({ day, kind }: { day: string; kind: 'rehearsal' | 'due' | 'event' }) {
  return <time className="vh-date" data-kind={kind} dateTime={day}>
    <span>{month.format(new Date(day + 'T00:00:00Z'))}</span> <b>{Number(day.slice(8))}</b>
  </time>;
}
