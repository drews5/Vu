import currentShowcase from '../data/currentShowcase.json';
import {
  getEventDatePresentation,
  getEventDisplayTime,
  getEventDisplayTitle,
  getEventPath,
  localEventsCatalog,
  mergeWithLocalEvents,
} from '../utils/eventRoutes';
import { loadMemberDatabase } from '../utils/loadMemberDatabase';

export type HubEvent = {
  id: string;
  slug: string;
  title: string;
  day: string;
  dateLabel: string;
  displayTime: string;
  location: string;
  address?: string;
  description: string;
  path: string;
  timestamp: number;
  isShowcase: boolean;
};

type RawEventRow = {
  id?: string;
  slug: string;
  title: string;
  date: string;
  display_time?: string | null;
  location: string;
  address?: string;
  description: string;
};

const central = 'America/Chicago';
const centralDay = new Intl.DateTimeFormat('en-US', {
  timeZone: central, year: 'numeric', month: '2-digit', day: '2-digit',
});
const centralTime = new Intl.DateTimeFormat('en-US', {
  timeZone: central, hour: 'numeric', minute: '2-digit',
});

export function centralDate(date = new Date()): string {
  // en-CA can produce MM/DD/YYYY on some devices. Keep day keys sortable everywhere.
  const parts = Object.fromEntries(centralDay.formatToParts(date).map(part => [part.type, part.value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}

function toHubEvent(row: RawEventRow): HubEvent | null {
  // A date without a time is a calendar day, not a UTC midnight.
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(row.date);
  const fullDate = new Date(dateOnly ? row.date + 'T12:00:00Z' : row.date);
  if (Number.isNaN(fullDate.getTime())) {
    return null;
  }
  const isShowcase = row.slug === currentShowcase.slug;
  const presentation = getEventDatePresentation(row.slug, fullDate);
  return {
    id: row.id ?? row.slug,
    slug: row.slug,
    title: isShowcase ? currentShowcase.title : getEventDisplayTitle(row.slug, row.title),
    day: isShowcase ? currentShowcase.date.slice(0, 10) : centralDate(fullDate),
    dateLabel: isShowcase ? currentShowcase.dateLabel : presentation.full,
    displayTime: isShowcase
      ? currentShowcase.display_time
      : getEventDisplayTime(row.slug, row.display_time || (dateOnly ? 'Time TBD' : centralTime.format(fullDate) + ' CT')),
    location: row.location,
    address: row.address,
    description: row.description,
    path: getEventPath(row.slug),
    timestamp: fullDate.getTime(),
    isShowcase,
  };
}

export function getLocalHubEvents(): HubEvent[] {
  return localEventsCatalog
    .map(toHubEvent)
    .filter((event): event is HubEvent => Boolean(event))
    .sort((a, b) => a.timestamp - b.timestamp);
}

export async function fetchHubEvents(signal?: AbortSignal): Promise<HubEvent[]> {
  try {
    const client = await loadMemberDatabase();
    let query = client
      .from('events')
      .select('id, slug, date, display_time, title, location, address, description')
      .order('date', { ascending: true });
    if (signal) query = query.abortSignal(signal);
    const { data, error } = await query;
    if (error) throw error;
    return mergeWithLocalEvents(data ?? [])
      .map(toHubEvent)
      .filter((event): event is HubEvent => Boolean(event))
      .sort((a, b) => a.timestamp - b.timestamp);
  } catch {
    return getLocalHubEvents();
  }
}
