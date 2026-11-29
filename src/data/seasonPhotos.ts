import officersPhoto from '../assets/season-2026-27/officers.webp';
import newbiesPhoto from '../assets/season-2026-27/newbies.webp';
import sopranosPhoto from '../assets/season-2026-27/sopranos.webp';
import sopranosHeartPhoto from '../assets/season-2026-27/sopranos-heart.webp';
import mezzosPhoto from '../assets/season-2026-27/mezzos.webp';
import altosPhoto from '../assets/season-2026-27/altos.webp';
import tenorsPhoto from '../assets/season-2026-27/tenors.webp';
import bassesPhoto from '../assets/season-2026-27/basses.webp';
import bassesFunPhoto from '../assets/season-2026-27/basses-fun.webp';
import freshmenPhoto from '../assets/season-2026-27/freshmen.webp';
import sophomoresPhoto from '../assets/season-2026-27/sophomores.webp';
import juniorsPhoto from '../assets/season-2026-27/juniors.webp';
import seniorsPhoto from '../assets/season-2026-27/seniors.webp';
import groupPlazaPhoto from '../assets/group-photo.webp';
import bridgeWalkPhoto from '../assets/about-group.webp';
import birthdayBridgePhoto from '../assets/birthday-group.webp';

export type SeasonPhotoCategory = 'sections' | 'classes' | 'leadership' | 'group';

export interface SeasonPhoto {
  id: string;
  src: string;
  title: string;
  subtitle: string;
  alt: string;
  category: SeasonPhotoCategory;
  aspect?: 'landscape' | 'portrait';
  objectPosition?: string;
}

export const seasonPhotos: SeasonPhoto[] = [
  {
    id: 'officers',
    src: officersPhoto,
    title: '2026–27 Exec Board',
    subtitle: 'Officers · Drew, Sophia, Elise, Maddie & Gabriel',
    alt: 'Vocal U 2026–27 officers posing together on stone steps',
    category: 'leadership',
    aspect: 'portrait',
    objectPosition: 'center 22%',
  },
  {
    id: 'newbies',
    src: newbiesPhoto,
    title: 'Fall 2026 Newbies',
    subtitle: '9 new voices joining Vocal U this year',
    alt: 'Nine new Vocal U members posing together on the steps',
    category: 'leadership',
    aspect: 'portrait',
    objectPosition: 'center 25%',
  },
  {
    id: 'sopranos',
    src: sopranosPhoto,
    title: 'Sopranos',
    subtitle: 'Maddie & Erin',
    alt: 'Vocal U Sopranos Maddie Olsen and Erin Moore sitting on a park bench',
    category: 'sections',
    aspect: 'landscape',
    objectPosition: 'center 30%',
  },
  {
    id: 'mezzos',
    src: mezzosPhoto,
    title: 'Mezzos',
    subtitle: 'Sophia & Audrey',
    alt: 'Vocal U Mezzos Sophia Lancaster and Audrey Sternberg near the Stone Arch Bridge',
    category: 'sections',
    aspect: 'landscape',
    objectPosition: 'center 25%',
  },
  {
    id: 'altos',
    src: altosPhoto,
    title: 'Altos',
    subtitle: 'Elise, Vivian & Fiona',
    alt: 'Vocal U Altos Elise Clay, Vivian Kahn, and Fiona Meaney smiling together',
    category: 'sections',
    aspect: 'landscape',
    objectPosition: 'center 25%',
  },
  {
    id: 'tenors',
    src: tenorsPhoto,
    title: 'Tenors',
    subtitle: 'Drew, Gabriel, Alex N. & Dominic G.',
    alt: 'Vocal U Tenors standing by the Stone Arch Bridge',
    category: 'sections',
    aspect: 'landscape',
    objectPosition: 'center 28%',
  },
  {
    id: 'basses',
    src: bassesPhoto,
    title: 'Baritones & Basses',
    subtitle: 'Alex B., Logan, Hunter & Ayden',
    alt: 'Vocal U Baritones and Basses standing near autumn foliage',
    category: 'sections',
    aspect: 'landscape',
    objectPosition: 'center 25%',
  },
  {
    id: 'basses-fun',
    src: bassesFunPhoto,
    title: 'Bass Section Energy',
    subtitle: 'Lifting spirits (and fellow low voices)',
    alt: 'Vocal U basses lifting Alex Buhl playfully for the camera',
    category: 'sections',
    aspect: 'landscape',
    objectPosition: 'center 28%',
  },
  {
    id: 'sopranos-heart',
    src: sopranosHeartPhoto,
    title: 'Soprano Harmony',
    subtitle: 'Bridge-side heart hands',
    alt: 'Vocal U Sopranos making a giant heart together with their arms',
    category: 'sections',
    aspect: 'portrait',
    objectPosition: 'center 22%',
  },
  {
    id: 'seniors',
    src: seniorsPhoto,
    title: 'Class of 2027 · Seniors',
    subtitle: 'Sophia, Elise, Drew & Gabriel',
    alt: 'Vocal U Senior class posing on stone stairs',
    category: 'classes',
    aspect: 'portrait',
    objectPosition: 'center 24%',
  },
  {
    id: 'juniors',
    src: juniorsPhoto,
    title: 'Class of 2028 · Juniors',
    subtitle: 'Vivian, Dominic G. & Alex B.',
    alt: 'Vocal U Junior class posing along the railing',
    category: 'classes',
    aspect: 'portrait',
    objectPosition: 'center 24%',
  },
  {
    id: 'sophomores',
    src: sophomoresPhoto,
    title: 'Class of 2029 · Sophomores',
    subtitle: 'Maddie, Alex N. & Ayden',
    alt: 'Vocal U Sophomore group posing on steps',
    category: 'classes',
    aspect: 'portrait',
    objectPosition: 'center 24%',
  },
  {
    id: 'freshmen',
    src: freshmenPhoto,
    title: 'Class of 2030 · Freshmen',
    subtitle: 'Erin, Audrey, Fiona, Logan, Hunter & Dominic D.',
    alt: 'Vocal U Freshman class sitting together on the steps',
    category: 'classes',
    aspect: 'portrait',
    objectPosition: 'center 24%',
  },
  {
    id: 'group-plaza',
    src: groupPlazaPhoto,
    title: 'Full Ensemble',
    subtitle: 'Mill City Plaza · November 2026',
    alt: 'All 16 members of Vocal U standing together in brick plaza rows',
    category: 'group',
    aspect: 'landscape',
    objectPosition: 'center 35%',
  },
  {
    id: 'bridge-walk',
    src: bridgeWalkPhoto,
    title: 'Stone Arch Stride',
    subtitle: 'Walking off-beat, singing on-pitch',
    alt: 'Vocal U members walking and laughing together across a bridge in autumn',
    category: 'group',
    aspect: 'landscape',
    objectPosition: 'center center',
  },
  {
    id: 'birthday-bridge',
    src: birthdayBridgePhoto,
    title: 'Bridge Portraits',
    subtitle: 'Vocal U · 2026–27 Season',
    alt: 'All 16 Vocal U singers strolling beneath iron bridge trusses',
    category: 'group',
    aspect: 'landscape',
    objectPosition: 'center center',
  },
];

export { newbiesPhoto, officersPhoto, bridgeWalkPhoto, groupPlazaPhoto };
