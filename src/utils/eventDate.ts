import currentShowcase from '../data/currentShowcase.json';

const timePattern = /(\d{1,2})(?::(\d{2}))?\s*(AM|PM)/i;

export function parseEventDate(rawDate: string, displayTime?: string | null) {
  const dateParts = rawDate.match(/^(\d{4})-(\d{2})-(\d{2})/);
  const timeParts = displayTime?.match(timePattern);

  if (!dateParts) {
    return new Date(rawDate);
  }

  const [, year, month, day] = dateParts;
  let hours = 12;
  let minutes = 0;

  if (timeParts) {
    hours = Number(timeParts[1]);
    minutes = Number(timeParts[2] || '0');
    const meridiem = timeParts[3].toUpperCase();

    if (meridiem === 'PM' && hours < 12) hours += 12;
    if (meridiem === 'AM' && hours === 12) hours = 0;
  }

  return new Date(Number(year), Number(month) - 1, Number(day), hours, minutes);
}

const chicagoDayFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Chicago',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

export function isEventUpcoming(date: Date, now = new Date()) {
  if (Number.isNaN(date.getTime())) {
    return false;
  }

  return chicagoDayFormatter.format(date) >= chicagoDayFormatter.format(now);
}

export function isListedEventUpcoming(slug: string, date: Date, now = new Date()) {
  return slug === currentShowcase.slug
    ? new Date(currentShowcase.endDate) >= now
    : isEventUpcoming(date, now);
}

export function toCalendarTimestamp(date: Date) {
  return date.toISOString().replace(/-|:|\.\d{3}/g, '');
}

export function getGoogleCalendarUrl({
  title,
  start,
  description,
  location,
  durationHours = 2,
}: {
  title: string;
  start: Date;
  description: string;
  location: string;
  durationHours?: number;
}) {
  const end = new Date(start.getTime() + durationHours * 60 * 60 * 1000);
  const params = new URLSearchParams({
    action: 'TEMPLATE',
    text: title,
    dates: `${toCalendarTimestamp(start)}/${toCalendarTimestamp(end)}`,
    details: description,
    location,
  });

  return `https://www.google.com/calendar/render?${params.toString()}`;
}
