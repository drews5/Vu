import currentShowcase from '../data/currentShowcase.json';
import { eventTimeZone } from './eventDate';

export const springShowcaseSlug = 'spring-showcase-2026';
export const springShowcasePath = `/event/${springShowcaseSlug}`;
export const springShowcaseTitle = 'Vocal U Spring Showcase';
const auditionsSlug = 'fall-auditions-2026';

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

  if (slug === 'umn-homecoming-2026') {
    return '';
  }

  return displayTime;
}

export function getEventDescription(slug: string, description: string) {
  if (slug === 'minnesota-state-fair-2026') {
    return 'Vocal U performed at the Minnesota State Fair on the University of Minnesota Outdoor Stage.';
  }

  if (slug === auditionsSlug) {
    return 'Fall auditions for the 2026–27 Vocal U roster.';
  }

  if (slug === 'umn-homecoming-2026') {
    return 'Homecoming week at the University of Minnesota Twin Cities.';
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

  const timeZone = eventTimeZone;
  return {
    full: date.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone }),
    short: date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone }),
    year: date.toLocaleDateString('en-US', { year: 'numeric', timeZone }),
  };
}

export const fallAuditionsSlug = auditionsSlug;
