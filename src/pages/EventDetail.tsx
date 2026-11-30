import { useEffect, useState } from 'react';
import { Calendar, MapPin, Clock, Share2, Navigation, Copy, ArrowLeft } from 'lucide-react';
import { useParams, Link } from 'react-router-dom';
import { motion } from 'motion/react';
import { PageTransition, childVariants } from '../components/PageTransition';
import { ExploreMore } from '../components/ExploreMore';
import { loadSupabase } from '../utils/loadSupabase';
import { getEventImage, getEventImageFit, getEventImagePosition } from '../utils/eventImages';
import {
    findLocalEvent,
    getEventDatePresentation,
    getEventDescription,
    getEventDisplayTime,
    isEventScheduleConfirmed,
} from '../utils/eventRoutes';
import { Seo, toAbsoluteUrl } from '../components/Seo';
import { fontYearbook } from '../styles/fonts';
import { copyText } from '../utils/clipboard';
import { getGoogleCalendarUrl, isEventUpcoming, isListedEventUpcoming } from '../utils/eventDate';
import { getSafeExternalUrl } from '../utils/safeUrl';
import currentShowcase from '../data/currentShowcase.json';

const fontInter = { fontFamily: 'Inter, sans-serif' };
interface EventData {
    slug: string;
    title: string;
    date: string;
    time: string;
    location: string;
    address: string;
    description: string;
    ticketLink?: string;
    imageUrl?: string;
    fullDate?: Date;
    status?: string;
}
export function EventDetail({ showcase = false }: { showcase?: boolean }) {
    const { eventId } = useParams();
    const detailPath = showcase ? currentShowcase.path : eventId ? `/event/${eventId}` : '/events';
    const fallbackDescription =
        'View details for an upcoming Vocal U performance, showcase, or appearance in Minneapolis and around the University of Minnesota.';
    const [fetchedEvent, setEvent] = useState<EventData | null>(null);
    const [loading, setLoading] = useState(true);
    const [loadError, setLoadError] = useState(false);
    const event: EventData | null = showcase ? {
        slug: currentShowcase.slug,
        title: currentShowcase.title,
        date: currentShowcase.dateLabel,
        time: currentShowcase.display_time,
        location: currentShowcase.location,
        address: currentShowcase.address,
        description: currentShowcase.description,
        imageUrl: currentShowcase.image_url,
        fullDate: new Date(currentShowcase.date),
        status: isListedEventUpcoming(currentShowcase.slug, new Date(currentShowcase.date)) ? 'Upcoming' : 'Previous',
    } : fetchedEvent;
    useEffect(() => {
        if (!eventId) {
            setLoading(false);
            return;
        }
        let cancelled = false;
        const controller = new AbortController();
        async function fetchEventDetail() {
            const localSeed = eventId ? findLocalEvent(eventId) : undefined;
            try {
                const supabase = await loadSupabase();
                const { data, error } = await supabase
                    .from('events')
                    .select('slug, title, date, display_time, location, address, description, ticket_link, image_url')
                    .eq('slug', eventId)
                    .abortSignal(controller.signal)
                    .maybeSingle();
                if (error) {
                    throw error;
                }
                if (!data) {
                    if (!cancelled && localSeed) {
                        const d = new Date(localSeed.date);
                        setEvent({
                            slug: localSeed.slug,
                            title: localSeed.title,
                            date: getEventDatePresentation(localSeed.slug, d).full,
                            time: getEventDisplayTime(localSeed.slug, localSeed.display_time),
                            location: localSeed.location,
                            address: localSeed.address,
                            description: getEventDescription(localSeed.slug, localSeed.description),
                            ticketLink: getSafeExternalUrl(localSeed.ticket_link),
                            imageUrl: getEventImage(localSeed.slug, localSeed.image_url),
                            fullDate: d,
                            status: isEventUpcoming(d) ? 'Upcoming' : 'Previous',
                        });
                        setLoadError(false);
                    } else if (!cancelled) {
                        setEvent(null);
                    }
                    return;
                }
                if (cancelled) return;
                const d = new Date(data.date);

                setEvent({
                    slug: data.slug,
                    title: data.title,
                    date: getEventDatePresentation(data.slug, d).full,
                    time: getEventDisplayTime(data.slug, data.display_time || d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })),
                    location: data.location,
                    address: data.address,
                    description: getEventDescription(data.slug, data.description),
                    ticketLink: getSafeExternalUrl(data.ticket_link),
                    imageUrl: getEventImage(data.slug, data.image_url),
                    fullDate: d,
                    status: isEventUpcoming(d) ? 'Upcoming' : 'Previous',
                });
                setLoadError(false);
            } catch (error) {
                if (!cancelled) {
                    console.error('Error fetching event detail:', error);
                    setLoadError(true);
                }
            } finally {
                if (!cancelled) setLoading(false);
            }
        }
        void fetchEventDetail();
        return () => {
            cancelled = true;
            controller.abort();
        };
    }, [eventId]);
    const [copied, setCopied] = useState(false);
    const handleCopyInfo = async () => {
        if (!event) return;
        const eventLink = window.location.href;
        const info = `Come see Vocal U at ${event.title} on ${event.date} at ${event.time} at ${event.location}! ${eventLink}`;
        if (await copyText(info)) {
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
        }
    };
    const handleShare = async () => {
        if (!event) return;
        const shareUrl = window.location.href;
        const shareTitle = event.title;
        const shareText = `Check out ${event.title} by Vocal U!`;
        if (navigator.share) {
            try {
                await navigator.share({
                    title: shareTitle,
                    text: shareText,
                    url: shareUrl,
                });
            } catch (err) {
                if ((err as Error).name !== 'AbortError') {
                    console.error('Error sharing:', err);
                    if (await copyText(shareUrl)) alert('Link copied to clipboard!');
                }
            }
        } else {
            try {
                if (await copyText(shareUrl)) {
                    alert('Link copied to clipboard!');
                } else {
                    throw new Error('Clipboard unavailable');
                }
            } catch (err) {
                console.error('Clipboard error:', err);
                alert('Could not copy link. Please copy the URL from your browser.');
            }
        }
    };
    const getCalendarUrl = () => {
        if (!event || !event.fullDate) return '#';
        return getGoogleCalendarUrl({
            title: event.title,
            start: event.fullDate,
            description: event.description,
            location: `${event.location} ${event.address}`,
        });
    };
    const getNavigationUrl = () => {
        if (!event) return '#';
        const query = encodeURIComponent(`${event.location} ${event.address}`);
        return `https://www.google.com/maps/search/?api=1&query=${query}`;
    };
    if (loading && !showcase) {
        return (
            <>
                <Seo
                    title="Event Details"
                    description={fallbackDescription}
                    path={detailPath}
                    keywords={['Vocal U event details', 'UMN a cappella event']}
                    breadcrumbs={[
                        { name: 'Home', path: '/' },
                        { name: 'Events', path: '/events' },
                    ]}
                />
                <div className="flex justify-center py-24"><div className="animate-spin rounded-full h-12 w-12 border-b-2 border-[#8FA8C8]" /></div>
            </>
        );
    }
    if (!event) {
        if (loadError) {
            return (
                <div className="py-24 text-center" role="alert">
                    <h1 className="text-3xl text-[#2B4C6F]" style={fontYearbook}>Unable to Load Event</h1>
                    <p className="mt-3 text-[#2B4C6F]/70">Please refresh the page or try again shortly.</p>
                    <Link to="/events" className="mt-5 inline-block text-[#8FA8C8]">Back to Events</Link>
                </div>
            );
        }
        return (
            <>
                <Seo
                    title="Event Not Found"
                    description="The requested Vocal U event could not be found."
                    path={detailPath}
                    noindex
                    breadcrumbs={[
                        { name: 'Home', path: '/' },
                        { name: 'Events', path: '/events' },
                    ]}
                />
                <div className="text-center py-24"><h1 style={fontYearbook}>Event Not Found</h1><Link to="/events" className="text-[#8FA8C8]">Back to Events</Link></div>
            </>
        );
    }
    const isUpcoming = event.status === 'Upcoming';
    const hasConfirmedSchedule = isEventScheduleConfirmed(event.slug);
    const locationAddress = event.address
        ? {
            '@type': 'PostalAddress',
            streetAddress: event.address,
            addressLocality: 'Minneapolis',
            addressRegion: 'MN',
            addressCountry: 'US',
        }
        : undefined;
    const eventDescription =
        event.description.length > 160
            ? `${event.description.slice(0, 157).trimEnd()}...`
            : event.description;
    const eventSchema = {
        '@context': 'https://schema.org',
        '@type': 'MusicEvent',
        name: event.title,
        description: event.description,
        url: toAbsoluteUrl(detailPath),
        image: event.imageUrl ? [toAbsoluteUrl(event.imageUrl)] : undefined,
        startDate: showcase ? currentShowcase.date : event.fullDate?.toISOString(),
        endDate: showcase ? currentShowcase.endDate : undefined,
        eventStatus: isUpcoming
            ? 'https://schema.org/EventScheduled'
            : 'https://schema.org/EventCompleted',
        eventAttendanceMode: 'https://schema.org/OfflineEventAttendanceMode',
        location: {
            '@type': 'Place',
            name: event.location,
            address: locationAddress,
        },
        performer: showcase
            ? [
                { '@id': toAbsoluteUrl('/#organization') },
                { '@type': 'PerformingGroup', name: currentShowcase.guest },
            ]
            : { '@id': toAbsoluteUrl('/#organization') },
        organizer: {
            '@id': toAbsoluteUrl('/#organization'),
        },
        offers: event.ticketLink
            ? {
                '@type': 'Offer',
                url: event.ticketLink,
                availability: isUpcoming
                    ? 'https://schema.org/InStock'
                    : 'https://schema.org/SoldOut',
            }
            : undefined,
    };

    return (
        <PageTransition className="pb-16 md:pb-24">
            <Seo
                title={`${event.title} | Vocal U Events`}
                description={eventDescription}
                path={detailPath}
                image={showcase ? event.imageUrl : undefined}
                keywords={[event.title, 'Vocal U event', 'UMN performance']}
                breadcrumbs={[
                    { name: 'Home', path: '/' },
                    { name: 'Events', path: '/events' },
                    { name: event.title, path: detailPath },
                ]}
                schema={eventSchema}
            />
            <motion.section variants={childVariants} style={{ marginTop: '25px', marginBottom: '25px' }}>
                <div className="bg-white border border-gray-100 overflow-hidden" style={{ borderRadius: '16px' }}>
                    {/* Back Button */}
                    <div className="p-6 md:p-8 pb-0">
                        <div className="inline-block hover:-translate-x-1 transition-transform duration-200">
                            <Link to="/events" className="inline-flex items-center gap-2 text-[#486488] hover:text-[#2B4C6F] transition-colors duration-200 text-sm font-medium tracking-wider cursor-pointer" style={fontInter}>
                                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                                Back to Events
                            </Link>
                        </div>
                    </div>
                    <div className="max-w-5xl mx-auto p-6 md:p-12">
                        <div className="flex flex-col gap-8">
                            {/* Header Info */}
                            <motion.div variants={childVariants}>
                                <div className="flex justify-start mb-2 relative">
                                    <button type="button" onClick={handleCopyInfo} className="flex items-center gap-2 text-[#486488] hover:text-[#2B4C6F] transition-colors duration-200 text-xs font-semibold tracking-widest cursor-pointer group/copy relative" style={fontInter}>
                                        <Copy className="w-4 h-4" /> Copy Event Info
                                        <span className={`ml-2 bg-[#2B4C6F] text-white text-[10px] px-2 py-1 rounded transition-opacity pointer-events-none font-bold whitespace-nowrap ${copied ? 'opacity-100' : 'opacity-0'}`}>
                                            COPIED!
                                        </span>
                                    </button>
                                </div>
                                <h1 className="text-[#2B4C6F] mb-4 leading-tight" style={{ ...fontYearbook, fontSize: 'clamp(40px, 8vw, 72px)' }}>
                                    {event.title}
                                </h1>
                                <div className="flex flex-wrap gap-6 text-[#2B4C6F]/75" style={fontInter}>
                                    <div className="flex items-center gap-2"><Calendar className="w-5 h-5 text-[#486488]" /><span>{event.date}</span></div>
                                    <div className="flex items-center gap-2"><Clock className="w-5 h-5 text-[#486488]" /><span>{event.time}{showcase ? ' CT' : ''}</span></div>
                                </div>
                                {showcase && (
                                    <p className="mt-4 text-[#2B4C6F] leading-relaxed text-lg" style={fontInter}>
                                        {event.description}
                                    </p>
                                )}
                            </motion.div>
                            {/* Main Content Grid */}
                            <div className="grid grid-cols-1 lg:grid-cols-3 gap-12">
                                {/* Left Column: Image and Description */}
                                <div className="lg:col-span-2 space-y-8">
                                    {event.imageUrl && (
                                        <motion.div variants={childVariants} className={`relative rounded-2xl overflow-hidden border border-gray-100 bg-[#27316B] ${showcase ? 'aspect-[4/5]' : 'aspect-video'}`}>
                                            <img src={event.imageUrl} alt={showcase ? `${event.title} poster with the Vocal U group photo` : event.title} className={`w-full h-full object-cover ${showcase || getEventImageFit(event.slug) === 'contain' ? '' : 'vu-photo'}`} style={{ objectFit: getEventImageFit(event.slug), objectPosition: getEventImagePosition(event.slug) }} />
                                            {isUpcoming && !showcase && (
                                                <div className="absolute top-6 left-6">
                                                    <span className="bg-[#8FA8C8] text-white px-6 py-2 rounded-full text-xs tracking-widest" style={fontYearbook}>Upcoming</span>
                                                </div>
                                            )}
                                        </motion.div>
                                    )}
                                    {!showcase && <motion.div variants={childVariants} className="prose prose-lg max-w-none">
                                        <p className="whitespace-pre-wrap text-[#2B4C6F] leading-relaxed text-lg" style={fontInter}>{event.description}</p>
                                    </motion.div>}
                                </div>
                                {/* Right Column: Actions and Location */}
                                <motion.div variants={childVariants} className={showcase ? 'order-first flex flex-col-reverse gap-6 lg:order-none' : 'space-y-6'}>
                                    {/* Action Buttons */}
                                    <div className="flex flex-col gap-3">
                                        {event.ticketLink && (
                                            <a href={event.ticketLink} target="_blank" rel="noreferrer" className="w-full bg-[#8FA8C8] text-white py-5 rounded-2xl text-center border border-[#8FA8C8] hover:bg-[#2B4C6F] hover:border-[#2B4C6F] hover:-translate-y-0.5 active:scale-[0.97] transition-all duration-200 cursor-pointer block" style={fontYearbook}>
                                                GET TICKETS
                                            </a>
                                        )}
                                        {isUpcoming && hasConfirmedSchedule && (
                                            <a href={getCalendarUrl()} target="_blank" rel="noopener noreferrer" className="w-full bg-white text-[#2B4C6F] border border-gray-200 py-4 rounded-2xl flex items-center justify-center gap-3 hover:border-[#8FA8C8] hover:-translate-y-0.5 active:scale-[0.97] transition-all duration-200 cursor-pointer" style={fontInter}>
                                                <Calendar className="w-5 h-5 text-[#8FA8C8]" /> Add to Calendar
                                            </a>
                                        )}
                                        {isUpcoming && (
                                            <a href={getNavigationUrl()} target="_blank" rel="noopener noreferrer" className="w-full bg-white text-[#2B4C6F] border border-gray-200 py-4 rounded-2xl flex items-center justify-center gap-3 hover:border-[#8FA8C8] hover:translate-x-0.5 active:scale-[0.97] transition-all duration-200 cursor-pointer" style={fontInter}>
                                                <Navigation className="w-5 h-5 text-[#8FA8C8]" /> Navigate to Venue
                                            </a>
                                        )}
                                        <button onClick={handleShare} className="w-full bg-white text-[#2B4C6F] border border-gray-200 py-4 rounded-2xl flex items-center justify-center gap-3 hover:border-[#8FA8C8] hover:-translate-y-0.5 active:scale-[0.97] transition-all duration-200 cursor-pointer" style={fontInter}>
                                            <Share2 className="w-5 h-5 text-[#8FA8C8]" /> Share Event
                                        </button>
                                    </div>
                                    {/* Location Card */}
                                    <div className="bg-gray-50 p-6 rounded-2xl space-y-4 border border-gray-100">
                                        <div className="flex items-start gap-3">
                                            <MapPin className="w-6 h-6 text-[#486488] shrink-0 mt-1" />
                                            <div>
                                                <h4 className="font-bold text-[#2B4C6F]" style={fontInter}>Location</h4>
                                                <p className="text-[#2B4C6F]/85 text-sm leading-relaxed" style={fontInter}>{event.location}</p>
                                                <p className="text-[#486488] text-xs leading-relaxed mt-1" style={fontInter}>{event.address}</p>
                                            </div>
                                        </div>
                                    </div>
                                </motion.div>
                            </div>
                        </div>
                    </div>
                </div>
            </motion.section>
            <ExploreMore currentPath="/events" className="mt-20" />
        </PageTransition>
    );
}
