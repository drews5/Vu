import ichsaPhoto from '../assets/ichsa-quarterfinal.webp';
import showcasePhoto from '../assets/spring-showcase.jpg';
import icca2026Photo from '../assets/icca-2026.webp';
import icca2025Photo from '../assets/icca-2025.webp';
import icca2027Photo from '../assets/icca-2027.webp';
import winterShowcasePhoto from '../assets/winter-showcase.webp';
import nightSongsPhoto from '../assets/night-songs.webp';
import groupPhoto from '../assets/group-photo.webp';
import newbiesPhoto from '../assets/season-2026-27/newbies.webp';
import minnesotaStateFairPhoto from '../assets/minnesota-state-fair.webp';
import homecomingPhoto from '../assets/umn-homecoming.webp';
import icca2027Card from '../assets/cards/icca-2027.webp';
import icca2026Card from '../assets/cards/icca-2026.webp';
import icca2025Card from '../assets/cards/icca-2025.webp';
import winterShowcase2025Card from '../assets/cards/winter-showcase-2025.webp';
import winterShowcase2026Card from '../assets/cards/winter-showcase-2026.webp';
import springShowcaseCard from '../assets/cards/spring-showcase-2026.webp';
import ichsaCard from '../assets/cards/ichsa-quarterfinal.webp';
import newbiesCard from '../assets/cards/newbies.webp';
import currentShowcase from '../data/currentShowcase.json';

const eventImageBySlug: Record<string, string> = {
  'ichsa-quarterfinal-4-2026': ichsaPhoto,
  'spring-showcase-2026': showcasePhoto,
  'icca-quarterfinal-2027': icca2027Photo,
  'icca-quarterfinal-2026': icca2026Photo,
  'icca-quarterfinal-2025': icca2025Photo,
  'winter-showcase-2025': winterShowcasePhoto,
  'night-songs': nightSongsPhoto,
  'minnesota-state-fair-2026': minnesotaStateFairPhoto,
  'fall-auditions-2026': newbiesPhoto,
  'umn-homecoming-2026': homecomingPhoto,
};

const eventImagePositionBySlug: Record<string, string> = {
  'minnesota-state-fair-2026': 'center center',
  'umn-homecoming-2026': 'center 38%',
  'fall-auditions-2026': 'center 25%',
  'icca-quarterfinal-2027': 'center 42%',
};

// Smaller copies for lists and carousels. Event pages use the full photos.
const eventCardImageBySlug: Record<string, string> = {
  'icca-quarterfinal-2027': icca2027Card,
  'icca-quarterfinal-2026': icca2026Card,
  'icca-quarterfinal-2025': icca2025Card,
  'winter-showcase-2025': winterShowcase2025Card,
  'winter-showcase-2026': winterShowcase2026Card,
  'spring-showcase-2026': springShowcaseCard,
  'ichsa-quarterfinal-4-2026': ichsaCard,
  'fall-auditions-2026': newbiesCard,
};

export function getEventCardImage(slug: string, fallbackImage: string) {
  return eventCardImageBySlug[slug] || getEventImage(slug, fallbackImage);
}

export function getEventImage(slug: string, fallbackImage: string) {
  return eventImageBySlug[slug] || fallbackImage || groupPhoto;
}

export function getEventImagePosition(slug: string) {
  return eventImagePositionBySlug[slug] || 'center center';
}

export function getEventImageFit(slug: string) {
  return slug === 'minnesota-state-fair-2026' || slug === currentShowcase.slug ? 'contain' : 'cover';
}
