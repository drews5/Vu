import { motion } from 'motion/react';
import { Link } from 'react-router-dom';
import { childVariants } from './PageTransition';
import { fontYearbook } from '../styles/fonts';

const exploreItems = [
  { name: 'About Us', path: '/about' },
  { name: 'Our Members', path: '/members' },
  { name: 'Our Media', path: '/media' },
  { name: 'Support Us', path: '/donate' },
  { name: 'Join Us', path: '/auditions' },
];

export function ExploreMore({ currentPath, className = 'mt-24' }: { currentPath: string; className?: string }) {
  const visibleItems = exploreItems.filter((item) => item.path !== currentPath).slice(0, 4);

  return (
    <motion.section variants={childVariants} className={`${className} border-t border-[#d0deed] pt-8 md:pt-12`}>
      <h2
        className="mb-5 text-[#2B4C6F] font-yearbook"
        style={{ ...fontYearbook, fontSize: 'clamp(28px, 4vw, 36px)' }}
      >
        Explore more
      </h2>
      <nav className="grid grid-cols-2 gap-3 lg:grid-cols-4" aria-label="Explore more pages">
        {visibleItems.map((item) => (
          <Link
            key={item.path}
            to={item.path}
            className="vu-button vu-button-outline justify-center"
          >
            {item.name}
          </Link>
        ))}
      </nav>
    </motion.section>
  );
}
