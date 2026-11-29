import currentShowcase from '../data/currentShowcase.json';
import upcomingEvents from '../data/upcomingEvents.json';

export const springShowcaseSlug = 'spring-showcase-2026';
export const springShowcasePath = `/event/${springShowcaseSlug}`;
export const springShowcaseTitle = 'Vocal U Spring Showcase';
const auditionsSlug = 'fall-auditions-2026';
const icca2027Slug = 'icca-quarterfinal-2027';

export type LocalEventSeed = {
  id: string;
  slug: string;
  title: string;
  date: string;
  display_time: string;
  location: string;
  address: string;
  description: string;
  image_url: string;
  tag?: string;
  ticket_link?: string;
};

export const localEventsCatalog: LocalEventSeed[] = [
  {
    ...currentShowcase,
    id: currentShowcase.slug,
  },
  ...upcomingEvents.map((event) => ({
    ...event,
    id: event.slug,
  })),
];

export function mergeWithLocalEvents<T extends { slug: string }>(remoteRows: T[]): T[] {
  const remoteSlugs = new Set(remoteRows.map((row) => row.slug));
  const localPrioritySlugs = new Set([currentShowcase.slug]);
  const keptRemote = remoteRows.filter((row) => !localPrioritySlugs.has(row.slug));
  const merged = [
    ...(localEventsCatalog.filter(
      (localRow) => localPrioritySlugs.has(localRow.slug) || !remoteSlugs.has(localRow.slug),
    ) as unknown as T[]),
    ...keptRemote,
  ];
  return merged;
}

export function findLocalEvent(slug: string): LocalEventSeed | undefined {
  return localEventsCatalog.find((event) => event.slug === slug);
}

export interface EventDatePresentation {
  full: string;
  short: string;
  year: string;
}

export function getEventPath(slug: string) {
  if (slug === currentShowcase.slug) {
    return currentShowcase.path;
  }

  if (slug === auditionsSlug) {
    return '/auditions';
  }

  return `/event/${slug}`;
}

export function isEventScheduleConfirmed(slug: string) {
  return slug !== auditionsSlug && slug !== 'umn-homecoming-2026';
}

export function getEventDisplayTitle(slug: string, title: string) {
  if (slug === springShowcaseSlug) {
    return springShowcaseTitle;
  }

  return title;
}

export function getEventDisplayTime(slug: string, displayTime: string) {
  if (slug === 'minnesota-state-fair-2026') {
    return '10:00 AM';
  }

  if (slug === auditionsSlug) {
    return 'September 16 & 17, 6:00–9:00 PM';
  }

  return displayTime;
}

export function getEventDescription(slug: string, description: string) {
  if (slug === 'minnesota-state-fair-2026') {
    return 'Vocal U performed at 10:00 AM on the University of Minnesota Outdoor Stage at the 2026 Minnesota State Fair along Dan Patch Avenue.';
  }

  if (slug === auditionsSlug) {
    return 'Vocal U held Fall 2026 auditions on September 16–17 and welcomed 9 new singers to our 2026–27 ensemble. Auditions for Fall 2027 will open in August.';
  }

  if (slug === 'umn-homecoming-2026') {
    return 'Vocal U celebrated a week of Gopher tradition and campus spirit during University of Minnesota Homecoming Week, October 19–24, 2026.';
  }

  return description;
}

export function getEventDatePresentation(slug: string, date: Date): EventDatePresentation {
  if (slug === auditionsSlug) {
    return { full: 'September 16–17, 2026', short: 'Sep 16–17', year: '2026' };
  }

  if (slug === 'umn-homecoming-2026') {
    return { full: 'October 19–24, 2026', short: 'Oct 19–24', year: '2026' };
  }

  // Midwestern events happen in Central Time regardless of the visitor's local time zone.
  const timeZone = slug === currentShowcase.slug || slug === icca2027Slug ? 'America/Chicago' : 'America/Chicago';
  return {
    full: date.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone }),
    short: date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone }),
    year: date.toLocaleDateString('en-US', { year: 'numeric', timeZone }),
  };
}

export const fallAuditionsSlug = auditionsSlug;
