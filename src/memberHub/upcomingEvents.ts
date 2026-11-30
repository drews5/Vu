import currentShowcase from '../data/currentShowcase.json';
import { isListedEventUpcoming } from '../utils/eventDate';
import {
  getEventDatePresentation,
  getEventDisplayTime,
  getEventDisplayTitle,
  getEventPath,
  localEventsCatalog,
  mergeWithLocalEvents,
} from '../utils/eventRoutes';
import { loadSupabase } from '../utils/loadSupabase';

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

function chicagoDayIso(date: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Chicago',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

function toHubEvent(row: RawEventRow): HubEvent | null {
  const fullDate = new Date(row.date);
  if (Number.isNaN(fullDate.getTime()) || !isListedEventUpcoming(row.slug, fullDate)) {
    return null;
  }
  const isShowcase = row.slug === currentShowcase.slug;
  const presentation = getEventDatePresentation(row.slug, fullDate);
  return {
    id: row.id ?? row.slug,
    slug: row.slug,
    title: isShowcase ? currentShowcase.title : getEventDisplayTitle(row.slug, row.title),
    day: isShowcase ? currentShowcase.date.slice(0, 10) : chicagoDayIso(fullDate),
    dateLabel: isShowcase ? currentShowcase.dateLabel : presentation.full,
    displayTime: isShowcase
      ? currentShowcase.display_time
      : getEventDisplayTime(row.slug, row.display_time || fullDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })),
    location: row.location,
    address: row.address,
    description: row.description,
    path: getEventPath(row.slug),
    timestamp: fullDate.getTime(),
    isShowcase,
  };
}

export function getLocalUpcomingEvents(): HubEvent[] {
  return localEventsCatalog
    .map(toHubEvent)
    .filter((event): event is HubEvent => Boolean(event))
    .sort((a, b) => a.timestamp - b.timestamp);
}

export async function fetchUpcomingHubEvents(signal?: AbortSignal): Promise<HubEvent[]> {
  try {
    const client = await loadSupabase();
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
    return getLocalUpcomingEvents();
  }
}
