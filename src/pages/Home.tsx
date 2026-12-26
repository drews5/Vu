import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import fullLogo from '../assets/logo-full.webp';
import heroBackground from '../assets/hero-desktop.webp';
import heroBackgroundMobile from '../assets/hero-mobile.webp';
import weAreVocalUPhoto from '../assets/we-are-vocal-u.webp';

import { Link } from 'react-router-dom';
import { Instagram, Calendar, MapPin, ChevronDown, ChevronLeft, ChevronRight, Copy } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { PageTransition, childVariants } from '../components/PageTransition';
import { loadSupabase } from '../utils/loadSupabase';
import { getEventCardImage, getEventImageFit, getEventImagePosition } from '../utils/eventImages';
import {
  getEventDatePresentation,
  getEventDescription,
  getEventDisplayTitle,
  getEventPath,
  localEventsCatalog,
  mergeWithLocalEvents,
} from '../utils/eventRoutes';
import { Seo, toAbsoluteUrl } from '../components/Seo';
import { fontBody, fontYearbook } from '../styles/fonts';
import { copyText } from '../utils/clipboard';
import { isListedEventUpcoming } from '../utils/eventDate';
import { SiteFaq } from '../components/SiteFaq';
import currentShowcase from '../data/currentShowcase.json';

const LazyContactForm = lazy(() => import('../components/ContactForm').then((m) => ({ default: m.ContactForm })));

interface FeaturedEvent {
  slug: string;
  tag: string;
  date: string;
  year?: string;
  title: string;
  location: string;
  description?: string;
  link: string;
  image: string;
  status: 'Upcoming' | 'Previous';
  isInstagram?: boolean;
}

type FeaturedEventRow = Pick<FeaturedEvent, 'slug' | 'title' | 'location'> & {
  date: string;
  description: string;
  image_url: string;
  tag?: string;
};

function formatFeaturedEvent(row: FeaturedEventRow, now = new Date()): FeaturedEvent {
  const fullDate = new Date(row.date);
  const upcoming = isListedEventUpcoming(row.slug, fullDate, now);
  return {
    slug: row.slug,
    tag: upcoming ? row.tag || 'Upcoming' : 'Past',
    date: getEventDatePresentation(row.slug, fullDate).full,
    title: getEventDisplayTitle(row.slug, row.title),
    location: row.location,
    description: getEventDescription(row.slug, row.description),
    link: getEventPath(row.slug),
    status: upcoming ? 'Upcoming' : 'Previous',
    image: getEventCardImage(row.slug, row.image_url),
  };
}

const MAX_VISIBLE_EVENT_CARDS = 3;
const MAX_VISIBLE_EVENT_DOTS = 3;
const HERO_SCROLL_LOCK_MS = 160;
const phoneArrowClass = 'flex h-11 w-11 items-center justify-center rounded-full bg-white text-[#2B4C6F] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white md:hidden';

// A phone held sideways: too short for the tall hero, too wide for the tall photo.
function isShortLandscapeScreen() {
  return typeof window !== 'undefined' && window.innerWidth > window.innerHeight && window.innerHeight <= 500;
}

function getVisibleCardCount(width: number) {
  if (width >= 1024) return MAX_VISIBLE_EVENT_CARDS;
  if (width >= 768) return 2;
  return 1;
}

function getVisibleDotIndices(currentIndex: number, slideCount: number) {
  const visibleCount = Math.min(MAX_VISIBLE_EVENT_DOTS, slideCount);
  const maxStart = Math.max(0, slideCount - visibleCount);
  const centeredStart = currentIndex - Math.floor(visibleCount / 2);
  const start = Math.min(Math.max(0, centeredStart), maxStart);

  return Array.from({ length: visibleCount }, (_, index) => start + index);
}

function EventCard({ event }: { event: FeaturedEvent }) {
  const [copied, setCopied] = useState(false);
  const handleCopyInfo = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const eventLink = `${window.location.origin}${event.link}`;
    const info = `${event.title}: ${event.date} at ${event.location}. ${eventLink}`;
    if (await copyText(info)) {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  const content = (
    <>
      <div className="relative aspect-video overflow-hidden bg-[#27316B]">
        <img
          src={event.image}
          alt={event.title}
          className={`w-full h-full object-cover ${getEventImageFit(event.slug) !== 'contain' ? 'vu-photo' : ''}`}
          style={{ objectFit: getEventImageFit(event.slug), objectPosition: getEventImagePosition(event.slug) }}
          loading="lazy"
        />
        <div className="absolute top-4 left-4">
          <span className="vu-event-label">
            {event.tag}
          </span>
        </div>
      </div>
      <div className="p-6 flex flex-col flex-grow">
        <div className="flex items-center mb-1">
          <div className="flex items-center gap-2 text-[#486488] text-sm font-medium" style={fontBody}>
            <Calendar className="w-3.5 h-3.5 text-[#8FA8C8]" />
            {event.date}
          </div>
        </div>
        <h3
          className="text-[#2B4C6F] mb-3 text-xl leading-tight group-hover:text-[#597AA2] transition-colors line-clamp-2 font-yearbook"
          style={fontYearbook}
        >
          {event.title}
        </h3>
        <div className="mt-auto flex items-center gap-2 text-[#2B4C6F]/75 text-sm" style={fontBody}>
          <MapPin className="w-3.5 h-3.5 shrink-0 text-[#486488]" />
          <span className="truncate">{event.location}</span>
        </div>
      </div>
    </>
  );

  if (event.isInstagram) {
    return (
      <motion.a
        href={event.link}
        target="_blank"
        rel="noopener noreferrer"
        whileTap={{ scale: 0.98 }}
        className="vu-card group bg-white overflow-hidden border border-gray-100 transition-[box-shadow,border-color] duration-300 hover:border-[#8FA8C8] flex flex-col cursor-pointer"
        style={{ borderRadius: '16px' }}
      >
        {content}
      </motion.a>
    );
  }

  return (
    <motion.div
      whileTap={{ scale: 0.98 }}
      className="relative h-full"
    >
      <Link
        to={event.link}
        className="vu-card group bg-white overflow-hidden border border-gray-100 transition-[box-shadow,border-color] duration-300 hover:border-[#8FA8C8] flex flex-col h-full cursor-pointer"
        style={{ borderRadius: '16px' }}
      >
        {content}
      </Link>
      <button
        type="button"
        onClick={handleCopyInfo}
        className="group/copy absolute right-3 top-3 z-20 flex h-10 w-10 items-center justify-center rounded-full border border-white/70 bg-white/95 shadow-sm transition-colors duration-200 hover:bg-[#EDF2F8] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
        aria-label={copied ? `${event.title} event details copied` : `Copy ${event.title} event details`}
      >
        <span aria-live="polite" className={`absolute -top-8 right-0 rounded bg-[#2B4C6F] px-2 py-1 text-[10px] font-bold text-white transition-opacity pointer-events-none whitespace-nowrap ${copied ? 'opacity-100' : 'opacity-0'}`}>
          {copied ? 'Copied' : ''}
        </span>
        <Copy className="h-4 w-4 text-[#8FA8C8] transition-colors group-hover/copy:text-[#2B4C6F]" />
      </button>
    </motion.div>
  );
}

export function Home() {
  const homeDescription =
    'Official site for Vocal U, the University of Minnesota all-gender a cappella group. Explore performances, members, media, auditions, and ways to support the group.';
  const [items, setItems] = useState<FeaturedEvent[]>(() =>
    localEventsCatalog.map((row) => formatFeaturedEvent(row))
  );
  const showcaseIsUpcoming = isListedEventUpcoming(currentShowcase.slug, new Date(currentShowcase.date));
  const [currentIndex, setCurrentIndex] = useState(0);
  const [visibleCards, setVisibleCards] = useState(1);
  const [hasScrolledAtAll, setHasScrolledAtAll] = useState(
    typeof window !== 'undefined' && window.scrollY > 0
  );
  const [isHeroContained, setIsHeroContained] = useState(
    typeof window !== 'undefined' && window.scrollY > 0
  );
  const heroContainedRef = useRef(isHeroContained);
  const heroTransitionLockedRef = useRef(false);
  const [isMobile, setIsMobile] = useState(typeof window !== 'undefined' && window.innerWidth < 768);
  const [isExtraSmall, setIsExtraSmall] = useState(typeof window !== 'undefined' && window.innerWidth <= 468);

  const [isShortLandscape, setIsShortLandscape] = useState(isShortLandscapeScreen);

  // The first downward gesture reveals the contained webpage layout without also
  // moving it underneath the fixed header. Later gestures scroll normally.
  useEffect(() => {
    let unlockTimer = 0;
    let touchStartY: number | null = null;
    let hasEnteredPageScroll = window.scrollY > 0;

    const publishHeroState = (contained: boolean) => {
      document.documentElement.dataset.homeHeroContained = String(contained);
      window.dispatchEvent(new CustomEvent('vu:home-hero-state', { detail: { contained } }));
    };

    const unlockAfterTransition = () => {
      window.clearTimeout(unlockTimer);
      unlockTimer = window.setTimeout(() => {
        heroTransitionLockedRef.current = false;
      }, HERO_SCROLL_LOCK_MS);
    };

    const containHero = () => {
      if (heroContainedRef.current) return;
      heroContainedRef.current = true;
      heroTransitionLockedRef.current = true;
      setIsHeroContained(true);
      setHasScrolledAtAll(true);
      publishHeroState(true);
      unlockAfterTransition();
    };

    const expandHero = () => {
      if (!heroContainedRef.current) return;
      heroContainedRef.current = false;
      heroTransitionLockedRef.current = false;
      setIsHeroContained(false);
      publishHeroState(false);
    };

    // The open phone menu scrolls on its own. Leave its gestures alone.
    const isInMenu = (event: Event) =>
      event.target instanceof Element && Boolean(event.target.closest('[data-nav-panel]'));

    const handleWheel = (event: WheelEvent) => {
      if (isInMenu(event)) return;
      if (window.scrollY > 0 || event.deltaY <= 0) return;
      if (!heroContainedRef.current) {
        event.preventDefault();
        containHero();
        return;
      }
      if (heroTransitionLockedRef.current) {
        event.preventDefault();
      }
    };

    const handleTouchStart = (event: TouchEvent) => {
      touchStartY = event.touches[0]?.clientY ?? null;
    };

    const handleTouchMove = (event: TouchEvent) => {
      if (isInMenu(event)) return;
      const currentY = event.touches[0]?.clientY;
      if (touchStartY === null || currentY === undefined || touchStartY - currentY < 8 || window.scrollY > 0) return;
      if (!heroContainedRef.current || heroTransitionLockedRef.current) {
        event.preventDefault();
        containHero();
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      const isDownwardNavigation = ['ArrowDown', 'PageDown', ' ', 'End'].includes(event.key);
      if (!isDownwardNavigation || window.scrollY > 0 || heroContainedRef.current) return;
      event.preventDefault();
      containHero();
    };

    const handleScroll = () => {
      if (window.scrollY > 0) {
        hasEnteredPageScroll = true;
        setHasScrolledAtAll(true);
        if (!heroContainedRef.current) {
          heroContainedRef.current = true;
          setIsHeroContained(true);
          publishHeroState(true);
        }
      } else if (hasEnteredPageScroll) {
        hasEnteredPageScroll = false;
        expandHero();
      }
    };

    publishHeroState(heroContainedRef.current);
    window.addEventListener('wheel', handleWheel, { passive: false });
    window.addEventListener('touchstart', handleTouchStart, { passive: true });
    window.addEventListener('touchmove', handleTouchMove, { passive: false });
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => {
      window.clearTimeout(unlockTimer);
      delete document.documentElement.dataset.homeHeroContained;
      window.dispatchEvent(new CustomEvent('vu:home-hero-state', { detail: { contained: false } }));
      window.removeEventListener('wheel', handleWheel);
      window.removeEventListener('touchstart', handleTouchStart);
      window.removeEventListener('touchmove', handleTouchMove);
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('scroll', handleScroll);
    };
  }, []);

  useEffect(() => {
    let frameId = 0;

    const handleResize = () => {
      cancelAnimationFrame(frameId);
      frameId = window.requestAnimationFrame(() => {
        const width = window.innerWidth;
        setVisibleCards(getVisibleCardCount(width));
        setIsMobile(width < 768);
        setIsExtraSmall(width <= 468);
        setIsShortLandscape(isShortLandscapeScreen());
      });
    };
    handleResize();
    window.addEventListener('resize', handleResize);
    return () => {
      cancelAnimationFrame(frameId);
      window.removeEventListener('resize', handleResize);
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();

    async function fetchData() {
      try {
        const supabase = await loadSupabase();
        const { data: eventsData, error: eventsError } = await supabase
          .from('events')
          .select('slug, date, title, location, description, image_url, tag')
          .order('date', { ascending: true })
          .abortSignal(controller.signal);

        if (eventsError) {
          if (!cancelled) console.error('Error fetching events:', eventsError);
          return;
        }

        if (cancelled) return;

        const now = new Date();
        const allEvents = mergeWithLocalEvents(eventsData || []).sort(
          (a, b) => Date.parse(a.date) - Date.parse(b.date),
        );
        const formattedEvents = allEvents.map((row) => formatFeaturedEvent(row, now));

        if (cancelled) return;

        setItems(formattedEvents);
        const vCards = getVisibleCardCount(window.innerWidth);
        const firstUpcomingIdx = formattedEvents.findIndex((event) => event.status === 'Upcoming');
        const maxIdx = Math.max(0, formattedEvents.length - vCards);
        setCurrentIndex(firstUpcomingIdx === -1 ? maxIdx : Math.min(firstUpcomingIdx, maxIdx));
      } catch (error) {
        if (!cancelled) console.error('Could not load events:', error);
      }
    }

    void fetchData();
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, []);

  const nextSlide = () => {
    if (items.length === 0) return;
    const finalIndex = Math.max(0, items.length - visibleCards);
    setCurrentIndex((prev) => (prev >= finalIndex ? 0 : prev + 1));
  };

  const prevSlide = () => {
    if (items.length === 0) return;
    const finalIndex = Math.max(0, items.length - visibleCards);
    setCurrentIndex((prev) => (prev <= 0 ? finalIndex : prev - 1));
  };
  const showArrows = items.length > visibleCards;
  const slideCount = Math.max(1, items.length - visibleCards + 1);
  const visibleDotIndices = getVisibleDotIndices(currentIndex, slideCount);

  useEffect(() => {
    const finalIndex = Math.max(0, items.length - visibleCards);
    setCurrentIndex((index) => Math.min(index, finalIndex));
  }, [items.length, visibleCards]);

  const heroStageHeight = isHeroContained
    ? isMobile
      ? 'clamp(480px, 72svh, 576px)'
      : '726px'
    : isShortLandscape
      ? 'max(300px, 100svh)'
      : 'max(560px, min(100svh, 900px))';
  const heroPhotoPosition = isShortLandscape
    ? (isHeroContained ? '48% 53%' : isMobile ? '50% 32%' : '50% 0%')
    : isMobile
      ? (isHeroContained ? 'center 38%' : '52% 45%')
      : (isHeroContained ? '48% 53%' : '48% 52%');
  const heroLogoTop = isHeroContained
    ? (isMobile ? 14 : 18)
    : isShortLandscape
      ? (isMobile ? 12 : 88)
      : (isMobile ? 52 : 124);
  const heroActionBottom = isHeroContained
    ? (isMobile ? '18px' : '26px')
    : isShortLandscape
      ? (isMobile ? '82px' : '20px')
      : (isExtraSmall ? '132px' : '116px');
  const homeSchema = [
    {
      '@context': 'https://schema.org',
      '@type': 'WebPage',
      name: 'Vocal U Home',
      description: homeDescription,
      url: toAbsoluteUrl('/'),
      about: {
        '@id': toAbsoluteUrl('/#organization'),
      },
    },
  ];

  return (
    <PageTransition className="pb-0 relative" delay={0}>
      <Seo
        title="Vocal U A Cappella | University of Minnesota A Cappella Group"
        description={homeDescription}
        path="/"
        keywords={['Vocal U Minneapolis', 'UMN all-gender a cappella', 'Twin Cities vocal group']}
        schema={homeSchema}
      />

      {/* Hero Section */}
      <section
        className="relative left-1/2 mb-[25px] w-screen -translate-x-1/2"
        style={{ zIndex: 1, height: heroStageHeight }}
      >
        <motion.div
          layout
          layoutDependency={isHeroContained}
          initial={false}
          transition={{ layout: { duration: 0.48, ease: [0.22, 1, 0.36, 1] } }}
          className={`absolute overflow-hidden bg-[#2B4C6F] ${
            isHeroContained
              ? 'inset-x-0 top-0 mx-auto w-[calc(100%-24px)] rounded-[18px] border border-white/70 md:top-[134px] md:h-[576px] md:w-[calc(100%-100px)] md:max-w-[1340px]'
              : 'inset-0 h-full w-full rounded-none border border-transparent'
          }`}
          style={isHeroContained && isMobile ? { height: 'clamp(480px, 72svh, 576px)' } : undefined}
        >
          <picture className="block h-full w-full">
            <source media="(max-width: 767px) and (max-aspect-ratio: 1/1)" srcSet={heroBackgroundMobile} />
            <img
              src={heroBackground}
              alt="All 16 members of Vocal U A Cappella standing together for the 2026–27 season"
              className="vu-photo h-full w-full object-cover"
              style={{ objectPosition: heroPhotoPosition }}
              decoding="async"
              {...({ fetchpriority: 'high' } as Record<string, string>)}
            />
          </picture>
          <div
            className="pointer-events-none absolute inset-0"
            style={{
              background: isMobile
                ? 'linear-gradient(180deg, rgba(24,44,68,0.58) 0%, rgba(24,44,68,0.14) 30%, transparent 52%, rgba(24,44,68,0.62) 100%)'
                : 'linear-gradient(180deg, rgba(24,44,68,0.5) 0%, rgba(24,44,68,0.14) 36%, transparent 56%, rgba(24,44,68,0.44) 100%)',
            }}
          />
          <div className="absolute inset-0 flex flex-col items-center px-4 pointer-events-none">
            <motion.div
              className={`flex-shrink-0 pointer-events-auto transition-[width,max-width] duration-500 ease-out ${
                isHeroContained && isMobile
                  ? 'w-[44vw] max-w-[165px]'
                  : isHeroContained
                    ? 'w-[78vw] max-w-[290px] md:w-[225px] md:max-w-[225px]'
                    : isShortLandscape
                      ? 'w-[130px]'
                      : 'w-[56vw] max-w-[215px] md:w-[275px] md:max-w-[275px]'
              }`}
              initial={false}
              animate={{ paddingTop: heroLogoTop }}
              transition={{ duration: 0.48, ease: [0.22, 1, 0.36, 1] }}
            >
              <h1 className="vu-hero-logo-shell cursor-default outline-none select-none">
                <img
                  src={fullLogo}
                  alt="Vocal U - University of Minnesota's A Cappella Group"
                  className="block w-full"
                  style={{ filter: 'drop-shadow(0 3px 8px rgba(15, 32, 52, 0.45))' }}
                />
              </h1>
            </motion.div>

            <div
              className="pointer-events-none absolute inset-x-0 z-20 flex flex-wrap items-center justify-center gap-2.5 md:gap-3 px-4"
              style={{ bottom: heroActionBottom }}
            >
              {showcaseIsUpcoming && (
                <motion.div
                  whileHover={{ scale: 1.04, y: -2 }}
                  whileTap={{ scale: 0.97 }}
                  className="pointer-events-auto"
                >
                  <Link to={currentShowcase.path} className="vu-home-hero-action vu-home-hero-action-primary">
                    <Calendar size={18} aria-hidden="true" />
                    Winter Showcase · Dec 5
                  </Link>
                </motion.div>
              )}
              <motion.a
                href="https://www.instagram.com/vocal_u/"
                target="_blank"
                rel="noopener noreferrer"
                whileHover={{ scale: 1.04, y: -2 }}
                whileTap={{ scale: 0.97 }}
                className="vu-home-hero-action pointer-events-auto"
              >
                <Instagram size={18} aria-hidden="true" />
                Visit our Instagram
              </motion.a>
            </div>
          </div>

          {/* Scroll cue - mobile */}
          <AnimatePresence>
            {!hasScrolledAtAll && isMobile && !isShortLandscape && (
              <motion.button
                type="button"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ delay: 2, duration: 0.3 }}
                onClick={() => document.getElementById('meet-vocal-u')?.scrollIntoView({ behavior: 'smooth' })}
                className="absolute bottom-[96px] left-1/2 z-20 -translate-x-1/2 text-white/95 drop-shadow-[0_2px_3px_rgba(19,43,68,0.65)]"
                aria-label="Scroll to meet Vocal U"
              >
                <motion.span
                  className="block"
                  animate={{ y: [0, 5, 0] }}
                  transition={{ duration: 1.5, repeat: Infinity, ease: 'easeInOut' }}
                >
                  <ChevronDown className="h-7 w-7 stroke-[2.5px]" />
                </motion.span>
              </motion.button>
            )}
          </AnimatePresence>
        </motion.div>
      </section>

      {/* We Are Vocal U Section */}
      <motion.section
        id="meet-vocal-u"
        variants={childVariants}
        className="vu-panel bg-white border border-gray-100 p-6 md:p-12 grid grid-cols-1 lg:grid-cols-2 items-center relative z-10"
        style={{
          gap: '25px',
          marginBottom: '25px',
          borderRadius: '16px'
        }}
      >
        <div>
          <h2 className="mb-6 md:mb-8 whitespace-nowrap">
            <span
              className="text-[#6F8DB1] font-yearbook"
              style={{ ...fontYearbook, fontSize: 'max(min(9.2vw, 32px), min(5.2vw, 56px))' }}
            >
              We Are{' '}
            </span>
            <span
              className="text-[#2B4C6F] font-yearbook"
              style={{ ...fontYearbook, fontSize: 'max(min(9.2vw, 32px), min(5.2vw, 56px))' }}
            >
              Vocal U
            </span>
          </h2>

          <p className="mb-4 text-[#486488] font-semibold" style={fontBody}>Music rooted in friendship.</p>
          <div
            className="space-y-4 text-[#2B4C6F] leading-relaxed mb-6"
            style={{ ...fontBody, fontSize: '17px', fontWeight: '400', lineHeight: '1.7' }}
          >
            <p>
              Vocal U is an all-gender a cappella group at the University of Minnesota, established in
              2011. We are a registered student organization dedicated
              to spreading our music across the Twin Cities and beyond while having a great time doing it.
            </p>
            <p>
              We come from all different majors and backgrounds, united by our love for music and each
              other. More than an a cappella group, Vocal U is a close-knit community that supports and
              pushes every member to be their best, and that connection carries straight onto the stage.
            </p>
          </div>

          <motion.div
            whileHover={{ x: 6 }}
            whileTap={{ scale: 0.97 }}
          >
            <Link
              to="/about"
              className="inline-flex items-center gap-2 bg-[#2B4C6F] text-white px-8 py-3 border border-[#2B4C6F] hover:bg-white hover:text-[#2B4C6F] transition-all duration-300 group cursor-pointer font-yearbook"
              style={{ ...fontYearbook, fontSize: '18px', letterSpacing: '0.05em', borderRadius: '12px' }}
            >
              Learn More
            </Link>
          </motion.div>
        </div>

        <div
          className="vu-image-frame overflow-hidden border border-gray-100"
          style={{ borderRadius: '16px' }}
        >
          <img
            src={weAreVocalUPhoto}
            alt="All 16 members of Vocal U cheering and throwing autumn leaves together outdoors"
            className="vu-photo w-full aspect-[3/2] object-cover object-center"
            loading="lazy"
          />
        </div>
      </motion.section>

      {/* Events Section */}
      <motion.section
        variants={childVariants}
        className="vu-events-stage relative py-12 md:py-16 px-6 md:px-12"
        style={{
          marginBottom: '25px',
          borderRadius: '16px',
          background: '#8FA8C8',
          overflow: 'hidden',
          zIndex: 1,
        }}
      >
        <div className="max-w-6xl mx-auto relative z-10">
          <div className="text-center mb-10">
            <h2
              className="text-white mb-2 font-yearbook"
              style={{
                ...fontYearbook,
                fontSize: 'clamp(48px, 8vw, 80px)',
                letterSpacing: '0.05em',
              }}
            >
              Events
            </h2>
            <p className="text-white/90 font-normal tracking-wide text-sm md:text-base" style={fontBody}>
              Join us for live performances, competitions, and more.
            </p>
          </div>

          <div
            className="relative group/carousel px-0 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white/80"
            role="region"
            aria-label="Featured events carousel"
            tabIndex={0}
            onKeyDown={(event) => {
              if (event.key === 'ArrowLeft') {
                event.preventDefault();
                prevSlide();
              }
              if (event.key === 'ArrowRight') {
                event.preventDefault();
                nextSlide();
              }
            }}
          >
            <div className="overflow-hidden py-8 touch-pan-y">
                <motion.div
                  animate={{ x: `-${currentIndex * (100 / visibleCards)}%` }}
                  transition={{ type: 'spring', stiffness: 300, damping: 30 }}
                  drag="x"
                  dragConstraints={{ left: 0, right: 0 }}
                  dragElastic={0.12}
                  onDragEnd={(_, info) => {
                    if (info.offset.x < -55) nextSlide();
                    if (info.offset.x > 55) prevSlide();
                  }}
                  className="flex cursor-grab active:cursor-grabbing"
                  style={{ width: '100%' }}
                >
                  {items.map((event, idx) => (
                    <div
                      key={idx}
                      className="shrink-0 px-2 md:px-4 flex items-stretch"
                      style={{ width: `${100 / visibleCards}%` }}
                    >
                      <div className="w-full">
                        <EventCard event={event} />
                      </div>
                    </div>
                  ))}
                </motion.div>
              </div>

            {showArrows && (
              <>
                <button
                  onClick={prevSlide}
                  className="absolute left-2 md:-left-6 top-1/2 -translate-y-1/2 bg-white text-[#2B4C6F] hidden md:flex h-11 w-11 items-center justify-center rounded-full border border-[#8FA8C8]/20 z-20 hover:bg-[#F8FAFC] hover:scale-105 transition-all duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
                  aria-label="Previous event"
                >
                  <ChevronLeft className="w-6 h-6" />
                </button>
                <button
                  onClick={nextSlide}
                  className="absolute right-2 md:-right-6 top-1/2 -translate-y-1/2 bg-white text-[#2B4C6F] hidden md:flex h-11 w-11 items-center justify-center rounded-full border border-[#8FA8C8]/20 z-20 hover:bg-[#F8FAFC] hover:scale-105 transition-all duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
                  aria-label="Next event"
                >
                  <ChevronRight className="w-6 h-6" />
                </button>
              </>
            )}

            {/* Pagination */}
            {items.length > 1 && (
              <div className="mt-3 flex items-center justify-center gap-0.5" aria-label="Choose an event">
                {/* On phones the arrows sit beside the dots so they never cover the card text. */}
                {showArrows && (
                  <button type="button" onClick={prevSlide} className={`${phoneArrowClass} mr-3`} aria-label="Previous event">
                    <ChevronLeft className="w-6 h-6" />
                  </button>
                )}
                {visibleDotIndices.map((idx) => (
                  <button
                    key={idx}
                    onClick={() => setCurrentIndex(idx)}
                    className="group/dot flex h-11 w-8 items-center justify-center rounded-full focus-visible:outline-2 focus-visible:outline-white"
                    aria-label={`Show event ${idx + 1} of ${slideCount}`}
                    aria-current={currentIndex === idx ? 'true' : undefined}
                  >
                    <span className={`h-2 rounded-full transition-all duration-300 ${currentIndex === idx ? 'bg-white w-5' : 'bg-white/40 group-hover/dot:bg-white/70 w-2'}`} />
                  </button>
                ))}
                {showArrows && (
                  <button type="button" onClick={nextSlide} className={`${phoneArrowClass} ml-3`} aria-label="Next event">
                    <ChevronRight className="w-6 h-6" />
                  </button>
                )}
              </div>
            )}
          </div>

          <div className="text-center mt-8">
            <motion.div
              whileHover={{ x: 6 }}
              whileTap={{ scale: 0.97 }}
            >
              <Link
                to="/events"
                className="inline-flex items-center gap-3 bg-white text-[#2B4C6F] px-10 py-4 border border-white hover:bg-[#2B4C6F] hover:text-white hover:border-[#2B4C6F] transition-all duration-300 group cursor-pointer font-yearbook"
                style={{ ...fontYearbook, fontSize: '18px', letterSpacing: '0.05em', borderRadius: '12px' }}
              >
                <span>View All Events</span>
              </Link>
            </motion.div>
          </div>
        </div>
      </motion.section>

      <motion.div variants={childVariants} style={{ marginBottom: '25px' }}>
        <SiteFaq />
      </motion.div>

      {/* Contact Form Section */}
      <motion.section variants={childVariants} style={{ marginBottom: '25px', position: 'relative', zIndex: 1 }}>
        <Suspense fallback={null}>
          <LazyContactForm />
        </Suspense>
      </motion.section>
    </PageTransition>
  );
}
