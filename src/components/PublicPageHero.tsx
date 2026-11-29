import type { ReactNode } from 'react';
import { motion } from 'motion/react';
import type { SitePhoto } from '../data/seasonPhotos';
import { childVariants } from './PageTransition';

type PublicPageHeroProps = {
  title: string;
  description: string;
  photo?: SitePhoto;
  children?: ReactNode;
};

export function PublicPageHero({ title, description, photo, children }: PublicPageHeroProps) {
  return (
    <motion.section className="vu-public-hero" data-photo={Boolean(photo)} variants={childVariants}>
      <div className="vu-public-hero-copy">
        <h1 className="font-yearbook">{title}</h1>
        <p>{description}</p>
        {children}
      </div>
      {photo && (
        <img
          {...photo}
          sizes={photo.srcSet ? '(min-width: 1440px) 730px, (min-width: 768px) 55vw, 100vw' : undefined}
          className="vu-public-hero-photo"
          data-portrait={photo.height > photo.width}
          decoding="async"
        />
      )}
    </motion.section>
  );
}
