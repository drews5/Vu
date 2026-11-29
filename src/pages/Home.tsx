import { lazy, Suspense, useEffect, useState } from 'react';
import fullLogo from '../assets/6e321558ab9ee06d335e9a166fab86aa46ff5821.png';
import { bridgeAvifSources, bridgePhoto, groupPhoto } from '../data/seasonPhotos';
import siteContent from '../data/siteContent.json';

import { Link } from 'react-router-dom';
import { Instagram, Calendar, MapPin, ChevronLeft, ChevronRight, Copy } from 'lucide-react';
import { motion } from 'motion/react';
import { PageTransition, childVariants } from '../components/PageTransition';
import { loadSupabase } from '../utils/loadSupabase';
import { getEventImage, getEventImageFit, getEventImagePosition } from '../utils/eventImages';
import { getEventDatePresentation, getEventDescription, getEventDisplayTitle, getEventPath } from '../utils/eventRoutes';
import { Seo, toAbsoluteUrl } from '../components/Seo';
import { fontYearbook } from '../styles/fonts';
import { copyText } from '../utils/clipboard';
import { isListedEventUpcoming } from '../utils/eventDate';
import { SiteFaq } from '../components/SiteFaq';
import currentShowcase from '../data/currentShowcase.json';

const fontInter = { fontFamily: 'Inter, sans-serif' };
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
    tag: upcoming ? row.tag || 'UPCOMING' : 'PAST',
    date: getEventDatePresentation(row.slug, fullDate).full,
    title: getEventDisplayTitle(row.slug, row.title),
    location: row.location,
    description: getEventDescription(row.slug, row.description),
    link: getEventPath(row.slug),
    status: upcoming ? 'Upcoming' : 'Previous',
    image: getEventImage(row.slug, row.image_url),
  };
}

const MAX_VISIBLE_EVENT_CARDS = 3;
const MAX_VISIBLE_EVENT_DOTS = 3;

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
    const info = `${event.title} — ${event.date} at ${event.location}. ${eventLink}`;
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
          className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.04]"
          style={{ objectFit: getEventImageFit(event.slug), objectPosition: getEventImagePosition(event.slug) }}
          loading="lazy"
        />
        <div className="absolute top-4 left-4">
          <span
            className={`${event.status === 'Previous' ? 'bg-[#46576a]' : 'bg-[#2B4C6F]'} text-white px-3 py-1 text-xs tracking-wider font-yearbook`}
            style={{ borderRadius: '8px', ...fontYearbook }}
          >
            {event.tag}
          </span>
        </div>
      </div>
      <div className="p-6 flex flex-col flex-grow">
        <div className="flex items-center mb-1">
          <div className="flex items-center gap-2 text-[#486488] text-sm font-semibold" style={fontInter}>
            <Calendar className="w-3.5 h-3.5" />
            {event.date}
          </div>
        </div>
        <h3
          className="text-[#2B4C6F] mb-3 text-xl leading-tight group-hover:text-[#8FA8C8] transition-colors line-clamp-2 font-yearbook"
          style={fontYearbook}
        >
          {event.title}
        </h3>
        <div className="mt-auto flex items-start gap-2 text-[#2B4C6F]/80 text-sm" style={fontInter}>
          <MapPin className="w-3.5 h-3.5 flex-shrink-0" />
          <span>{event.location}</span>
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
        whileHover={{ y: -4 }}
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
        className="group/copy absolute right-3 top-3 z-20 flex h-10 w-10 items-center justify-center rounded-full border border-white/70 bg-white/95 shadow-sm transition-transform duration-200 hover:scale-105 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
        aria-label={copied ? `${event.title} event details copied` : `Copy ${event.title} event details`}
      >
        <span aria-live="polite" className={`absolute -top-8 right-0 rounded bg-[#2B4C6F] px-2 py-1 text-[10px] font-bold text-white transition-opacity pointer-events-none whitespace-nowrap ${copied ? 'opacity-100' : 'opacity-0'}`}>
          {copied ? 'COPIED!' : ''}
        </span>
        <Copy className="h-4 w-4 text-[#8FA8C8] transition-colors group-hover/copy:text-[#2B4C6F]" />
      </button>
    </motion.div>
  );
}

export function Home() {
  const homeDescription =
    'Official site for Vocal U, the University of Minnesota gender-inclusive a cappella group. Explore performances, members, media, auditions, and ways to support the group.';
  const [items, setItems] = useState<FeaturedEvent[]>(() => [formatFeaturedEvent(currentShowcase)]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [visibleCards, setVisibleCards] = useState(1);
  const showcaseUpcoming = isListedEventUpcoming(currentShowcase.slug, new Date(currentShowcase.date));

  useEffect(() => {
    let frameId = 0;

    const handleResize = () => {
      cancelAnimationFrame(frameId);
      frameId = window.requestAnimationFrame(() => {
        setVisibleCards(getVisibleCardCount(window.innerWidth));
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
        const allEvents = [
          currentShowcase,
          ...(eventsData || []).filter((row) => row.slug !== currentShowcase.slug),
        ].sort((a, b) => Date.parse(a.date) - Date.parse(b.date));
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
        image={siteContent.season.shareImage}
        keywords={['Vocal U Minneapolis', 'UMN gender-inclusive a cappella', 'Twin Cities vocal group']}
        schema={homeSchema}
      />

      <section className="vu-home-hero" aria-labelledby="home-heading">
        <picture className="vu-home-hero-photo">
          <source type="image/avif" srcSet={bridgeAvifSources} sizes="100vw" />
          <img {...bridgePhoto} decoding="async" {...({ fetchpriority: 'high' } as Record<string, string>)} />
        </picture>
        <div className="vu-home-hero-brand">
          <h1 id="home-heading">
            <span className="sr-only">Vocal U A Cappella</span>
            <img src={fullLogo} alt="" width={1743} height={862} />
          </h1>
          <p>University of Minnesota</p>
        </div>
        <div className="vu-home-hero-actions">
          <Link to={showcaseUpcoming ? currentShowcase.path : '/events'} className="vu-button vu-button-light">
            <Calendar width={18} height={18} aria-hidden="true" />
            {showcaseUpcoming ? 'Winter Showcase' : 'See our events'}
          </Link>
          <a
            href="https://www.instagram.com/vocal_u/"
            target="_blank"
            rel="noopener noreferrer"
            className="vu-button vu-button-outline-light"
          >
            <Instagram width={18} height={18} aria-hidden="true" />
            Visit our Instagram
          </a>
        </div>
      </section>

      <motion.section id="meet-vocal-u" variants={childVariants} className="vu-home-intro">
        <div className="vu-home-intro-copy">
          <h2 className="font-yearbook">We Are Vocal U</h2>
          <p>{siteContent.home.intro}</p>
          <p>{siteContent.home.community}</p>
          <div className="vu-button-row">
            <Link to="/members" className="vu-button">Meet the group</Link>
            <Link to="/about" className="vu-button vu-button-outline">About Vocal U</Link>
          </div>
        </div>
        <img
          {...groupPhoto}
          sizes="(min-width: 1440px) 688px, (min-width: 1024px) 50vw, 100vw"
          className="vu-home-intro-photo"
          loading="lazy"
          decoding="async"
        />
      </motion.section>

      {/* Events Section */}
      <motion.section
        variants={childVariants}
        className="vu-events-stage relative py-10 md:py-16 px-4 md:px-12"
        style={{
          marginBottom: '25px',
          borderRadius: '16px',
          background: '#2B4C6F',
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
            <p className="text-white/90 text-base" style={fontInter}>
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
                  className={`flex ${showArrows ? 'cursor-grab active:cursor-grabbing' : 'justify-center'}`}
                  style={{ width: '100%' }}
                >
                  {items.map((event, idx) => (
                    <div
                      key={event.slug}
                      ref={(card) => { if (card) card.inert = idx < currentIndex || idx >= currentIndex + visibleCards; }}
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
                  className="absolute left-2 md:-left-6 top-1/2 -translate-y-1/2 bg-white text-[#2B4C6F] flex h-11 w-11 items-center justify-center rounded-full border border-[#8FA8C8]/20 z-20 hover:bg-[#F8FAFC] hover:scale-105 transition-all duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
                  aria-label="Previous event"
                >
                  <ChevronLeft className="w-6 h-6" />
                </button>
                <button
                  onClick={nextSlide}
                  className="absolute right-2 md:-right-6 top-1/2 -translate-y-1/2 bg-white text-[#2B4C6F] flex h-11 w-11 items-center justify-center rounded-full border border-[#8FA8C8]/20 z-20 hover:bg-[#F8FAFC] hover:scale-105 transition-all duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
                  aria-label="Next event"
                >
                  <ChevronRight className="w-6 h-6" />
                </button>
              </>
            )}

            {/* Pagination */}
            {slideCount > 1 && (
              <div className="mt-3 flex justify-center gap-0.5" aria-label="Choose an event">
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
