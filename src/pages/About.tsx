import { memo } from 'react';
import { motion } from 'motion/react';
import { Award } from 'lucide-react';
import { PageTransition, childVariants } from '../components/PageTransition';
import { ExploreMore } from '../components/ExploreMore';
import { Seo, toAbsoluteUrl } from '../components/Seo';
import { fontBody, fontYearbook } from '../styles/fonts';
import aboutGroupPhoto from '../assets/about-group.webp';

const repertoire = [
    { title: 'Back to Black', artist: 'Amy Winehouse' },
    { title: 'Body', artist: 'SYML' },
    { title: 'Crazy', artist: 'Gnarls Barkley' },
    { title: 'Dive', artist: 'Olivia Dean' },
    { title: 'Ego Death', artist: 'John K' },
    { title: 'Hypotheticals', artist: 'Lake Street Dive' },
    { title: 'Shut Up and Teeth', artist: 'Rihanna & 5 Seconds of Summer', note: 'Medley' },
    { title: 'Situations', artist: 'Nicolina' },
    { title: 'Underneath the Tree', artist: 'Kelly Clarkson' },
    { title: 'All For Us', artist: 'Labrinth & Zendaya', note: 'Alumni Song' },
];
const SongRow = memo(function SongRow({
    song,
    index,
}: {
    song: { title: string; artist: string; note?: string };
    index: number;
}) {
    return (
        <div className="flex items-baseline justify-between gap-4 py-3.5 px-2 border-b border-[#8FA8C8]/20 last:border-b-0">
            <div className="flex items-baseline gap-3 min-w-0">
                <span className="text-xs font-semibold tabular-nums text-[#8FA8C8] w-5 shrink-0" style={fontBody}>
                    {String(index + 1).padStart(2, '0')}
                </span>
                <div className="min-w-0">
                    <span className="text-[#2B4C6F] font-semibold text-base" style={fontBody}>
                        {song.title}
                    </span>
                    <span className="text-[#486488] text-sm ml-2" style={fontBody}>
                        — {song.artist}
                    </span>
                </div>
            </div>
            {song.note && (
                <span className="shrink-0 text-xs font-medium text-[#2B4C6F] bg-[#EDF2F8] px-2.5 py-0.5 rounded-full" style={fontBody}>
                    {song.note}
                </span>
            )}
        </div>
    );
});
export function About() {
    const aboutDescription =
        'Learn about Vocal U, the University of Minnesota all-gender a cappella group, including our mission, repertoire, and Twin Cities performances.';

    return (
        <PageTransition className="pb-8 md:pb-16">
            <Seo
                title="About Vocal U"
                description={aboutDescription}
                path="/about"
                image="/og-image.jpg"
                keywords={['about Vocal U', 'UMN a cappella group', 'Minnesota student music group']}
                breadcrumbs={[
                    { name: 'Home', path: '/' },
                    { name: 'About', path: '/about' },
                ]}
                schema={{
                    '@context': 'https://schema.org',
                    '@type': 'AboutPage',
                    name: 'About Vocal U',
                    description: aboutDescription,
                    url: toAbsoluteUrl('/about'),
                    about: {
                        '@id': toAbsoluteUrl('/#organization'),
                    },
                }}
            />
            {/* Hero Section */}
            <motion.section variants={childVariants} style={{ marginTop: '25px', marginBottom: '25px' }}>
                <div className="vu-page-hero relative overflow-hidden min-h-[190px] md:min-h-[265px] bg-[#2B4C6F] flex flex-col items-center justify-center text-center px-4" style={{ borderRadius: '16px' }}>
                    <img
                        src={aboutGroupPhoto}
                        alt=""
                        aria-hidden="true"
                        className="vu-photo absolute inset-0 h-full w-full object-cover object-center opacity-25"
                    />
                    <h1 className="relative z-[3] text-white font-yearbook" style={{ ...fontYearbook, fontSize: 'clamp(40px, 8vw, 80px)', letterSpacing: '0.05em' }}>
                        About Us
                    </h1>
                    <p className="relative z-[3] mt-2 text-sm md:text-base text-white/90" style={fontBody}>
                        University of Minnesota all-gender a cappella since 2011 · Music rooted in friendship.
                    </p>
                </div>
            </motion.section>

            {/* Our Mission + Editorial Photo */}
            <motion.section variants={childVariants} style={{ marginBottom: '36px' }}>
                <div className="vu-panel bg-white border border-[#8FA8C8]/25 p-6 md:p-10 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center" style={{ borderRadius: '16px' }}>
                    <div className="lg:col-span-7">
                        <h2 className="text-[#2B4C6F] mb-4 md:mb-6 font-yearbook" style={{ ...fontYearbook, fontSize: 'clamp(32px, 6vw, 48px)' }}>
                            Our Mission
                        </h2>
                        <div className="space-y-4 text-[#2B4C6F] leading-relaxed" style={{ ...fontBody, fontSize: '17px', lineHeight: '1.7' }}>
                            <p>
                                Founded in 2011, Vocal U A Cappella is built on music rooted in friendship — fostering musical growth within our group while sharing our passion for the arts with the community.
                            </p>
                            <p>
                                We embrace our diversity of voices and backgrounds to perform at charity events that resonate with our
                                members, seek to build the University community at U of M events, and spread our harmonies in
                                the surrounding communities, especially the University District and greater Twin Cities area.
                                Our mission is to share the universal language of music through the unique form of a cappella,
                                reaching as many people as we can.
                            </p>
                            <blockquote className="italic text-[#2B4C6F]/85 border-l-4 border-[#8FA8C8] pl-4">
                                "A cappella is a way to unify a huge world of culture with the human voice. By arranging,
                                practicing and performing, we are able to pay unique homage to some of today's greatest hits
                                and yesterday's greatest memories."
                                <footer className="mt-2 not-italic font-semibold text-sm text-[#486488]">— Vocal U A Cappella</footer>
                            </blockquote>
                        </div>
                        <div className="mt-6 flex items-start gap-3 rounded-2xl border border-[#8FA8C8]/30 bg-[#EDF2F8]/75 p-4 text-[#2B4C6F]">
                            <Award className="mt-0.5 h-5 w-5 shrink-0 text-[#2B4C6F]" aria-hidden="true" />
                            <p className="text-sm leading-relaxed" style={fontBody}>
                                <strong className="font-semibold">2026 Tony Diggs Excellence Award Winner:</strong> Honored by the University of Minnesota for Excellence in Event Planning.
                            </p>
                        </div>
                    </div>
                    <div className="lg:col-span-5">
                        <div className="vu-image-frame overflow-hidden border border-[#8FA8C8]/25 bg-[#EDF2F8]">
                            <img
                                src={aboutGroupPhoto}
                                alt="All 16 members of Vocal U walking and laughing together on a bridge during their Fall 2026 photoshoot"
                                className="vu-photo w-full aspect-[3/2] object-cover object-center"
                                loading="lazy"
                            />
                        </div>
                    </div>
                </div>
            </motion.section>

            {/* Our Repertoire */}
            <motion.section variants={childVariants} style={{ marginBottom: '25px' }}>
                <div className="vu-panel bg-white border border-[#8FA8C8]/25 p-6 md:p-10" style={{ borderRadius: '16px' }}>
                    <div className="flex flex-col md:flex-row md:items-end md:justify-between gap-3 mb-6">
                        <div>
                            <h2 className="text-[#2B4C6F] mb-2 font-yearbook" style={{ ...fontYearbook, fontSize: 'clamp(32px, 6vw, 48px)' }}>
                                Our Repertoire
                            </h2>
                            <p className="text-[#2B4C6F]/85 max-w-2xl" style={{ ...fontBody, fontSize: '16px', lineHeight: '1.65' }}>
                                Each semester, Vocal U carries over half of our existing songs and selects new arrangements by a group vote.
                            </p>
                        </div>
                        <span className="text-xs font-semibold uppercase tracking-wider text-[#486488] shrink-0" style={fontBody}>
                            Fall 2026 Setlist
                        </span>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-x-10">
                        <div>
                            {repertoire.slice(0, Math.ceil(repertoire.length / 2)).map((song, i) => (
                                <SongRow key={song.title} song={song} index={i} />
                            ))}
                        </div>
                        <div>
                            {repertoire.slice(Math.ceil(repertoire.length / 2)).map((song, i) => (
                                <SongRow key={song.title} song={song} index={i + Math.ceil(repertoire.length / 2)} />
                            ))}
                        </div>
                    </div>
                </div>
            </motion.section>
            <ExploreMore currentPath="/about" className="mt-20" />
        </PageTransition>
    );
}
