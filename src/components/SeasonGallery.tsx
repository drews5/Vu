import { useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import { bridgeWalkPhoto, newMembersPhoto, type SitePhoto } from '../data/seasonPhotos';
import siteContent from '../data/siteContent.json';

const photoRoot = '/photos/2026-27';
export const mediaPhoto: SitePhoto = {
  src: `${photoRoot}/section-5.webp`,
  alt: 'A Vocal U section lifts one of their singers for the photo',
  width: 660,
  height: 440,
};

const galleryHighlights = [
  { ...bridgeWalkPhoto, caption: 'The full group' },
  { ...newMembersPhoto, caption: 'New members' },
  {
    src: `${photoRoot}/officers.webp`,
    alt: 'The Vocal U officers posing on an outdoor staircase',
    width: 620,
    height: 930,
    caption: 'Officers',
  },
];

const sectionPhotos = [
  'Two singers sitting side by side on a bench',
  'Two singers sitting together under fall trees',
  'Three singers gathered by the bridge',
  'Four singers standing together under fall trees',
  mediaPhoto.alt,
];
const classPhotos = [
  'Six Vocal U members on the steps of a brick building',
  'Three Vocal U members on the steps beside an iron railing',
  'Three Vocal U members on a curved staircase',
  'Four Vocal U members on the steps of a brick building',
];
const portraits = [
  '6660', '6680', '6688', '6702', '6709', '6715', '6725', '6739',
  '6757', '6764', '6772', '6787', '6809', '6822', '6831', '6848',
];

export function SeasonGallery() {
  const { hash } = useLocation();
  const gallery = useRef<HTMLElement>(null);

  useEffect(() => {
    if (hash === '#season-photos') {
      const frame = window.requestAnimationFrame(() => gallery.current?.scrollIntoView());
      return () => window.cancelAnimationFrame(frame);
    }
  }, [hash]);

  return (
    <section ref={gallery} id="season-photos" className="vu-photo-gallery" aria-labelledby="season-photos-heading">
      <h2 id="season-photos-heading" className="vu-public-section-title font-yearbook">{siteContent.season.label} Photo Gallery</h2>
      <div className="vu-gallery-groups">
        {galleryHighlights.map(({ caption, ...photo }) => (
          <figure key={caption}>
            <img {...photo} loading="lazy" decoding="async" />
            <figcaption>{caption}</figcaption>
          </figure>
        ))}
      </div>
      <details>
        <summary>Voice sections</summary>
        <ul>
          {sectionPhotos.map((alt, index) => (
            <li key={alt}>
              <img src={`${photoRoot}/section-${index + 1}.webp`} alt={alt} width={660} height={index < 3 ? 441 : 440} loading="lazy" decoding="async" />
            </li>
          ))}
        </ul>
      </details>
      <details>
        <summary>Class years</summary>
        <ul>
          {classPhotos.map((alt, index) => (
            <li key={alt}>
              <img src={`${photoRoot}/class-${index + 1}.webp`} alt={alt} width={440} height={660} loading="lazy" decoding="async" />
            </li>
          ))}
        </ul>
      </details>
      <details>
        <summary>Portraits</summary>
        <ul>
          {portraits.map((id) => (
            <li key={id}>
              <img src={`${photoRoot}/portrait-${id}.webp`} alt="Vocal U member photographed outdoors" width={400} height={600} loading="lazy" decoding="async" />
            </li>
          ))}
        </ul>
      </details>
    </section>
  );
}
