import { memo } from 'react';
import { motion } from 'motion/react';
import { Award } from 'lucide-react';
import { PageTransition, childVariants } from '../components/PageTransition';
import { ExploreMore } from '../components/ExploreMore';
import { Seo, toAbsoluteUrl } from '../components/Seo';
import { fontYearbook } from '../styles/fonts';
import aboutGroupPhoto from '../assets/about-group.webp';

const fontInter = { fontFamily: 'Inter, sans-serif' };
const repertoire = [
    { title: 'Back to Black', artist: 'Amy Winehouse' },
    { title: 'Black Horse and the Cherry Tree', artist: 'KT Tunstall' },
    { title: 'Die With A Smile', artist: 'Bruno Mars & Lady Gaga' },
    { title: 'Disturbia', artist: 'Rihanna' },
    { title: 'Dive', artist: 'Olivia Dean' },
    { title: 'Green Light / Ribs', artist: 'Lorde' },
    { title: "Let's Groove", artist: 'Earth, Wind & Fire' },
    { title: 'Oscar Winning Tears', artist: 'RAYE' },
    { title: 'Out My Way', artist: 'Leroy Sanchez' },
    { title: 'Phineas & Ferb Medley', artist: 'Dan Povenmire' },
    { title: 'Santa Baby Tell Me', artist: 'Eartha Kitt & Ariana Grande' },
    { title: 'Shut Up and Drive', artist: 'Rihanna' },
    { title: 'Teeth', artist: '5 Seconds of Summer' },
    { title: 'Wings', artist: 'Little Mix' },
    { title: 'All For Us', artist: 'Labrinth', note: 'Alumni Song' },
];
const SongCard = memo(function SongCard({
    song,
}: {
    song: { title: string; artist: string; note?: string };
}) {
    return (
        <motion.div className="vu-panel vu-song-card bg-white p-6 border border-[#8FA8C8] cursor-default group" style={{ borderRadius: '16px' }}>
            <h3 className="text-[#2B4C6F] mb-1.5 group-hover:text-[#597AA2] transition-colors font-yearbook" style={{ ...fontYearbook, fontSize: '20px' }}>
                {song.title}
            </h3>
            <p className="text-[#486488] font-medium" style={{ ...fontInter, fontSize: '15px' }}>
                {song.artist}
            </p>
            {song.note && (
                <p className="text-[#2B4C6F]/70 text-sm italic mt-1" style={fontInter}>
                    {song.note}
                </p>
            )}
        </motion.div>
    );
});
export function About() {
    const aboutDescription =
        'Learn about Vocal U, the University of Minnesota gender-inclusive a cappella group, including our mission, repertoire, and Twin Cities performances.';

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
                    <p className="relative z-[3] mt-2 text-sm md:text-base text-white/90" style={fontInter}>
                        University of Minnesota gender-inclusive a cappella since 2011.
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
                        <div className="space-y-4 text-[#2B4C6F] leading-relaxed" style={{ ...fontInter, fontSize: '17px', lineHeight: '1.7' }}>
                            <p>
                                Founded in 2011, Vocal U A Cappella is dedicated to fostering musical growth within our group while sharing our passion for the arts with the community.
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
                            <p className="text-sm leading-relaxed" style={fontInter}>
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
                <h2 className="text-[#2B4C6F] mb-3 md:mb-4 px-2 md:px-0 font-yearbook" style={{ ...fontYearbook, fontSize: 'clamp(32px, 6vw, 48px)' }}>
                    Our Repertoire
                </h2>
                <p className="text-[#2B4C6F] mb-6 px-2 md:px-0 max-w-3xl" style={{ ...fontInter, fontSize: '17px', lineHeight: '1.7' }}>
                    Each semester, Vocal U chooses half of our existing songs to carry over and selects new arrangements by a group vote.
                </p>
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3" style={{ gap: '20px' }}>
                    {repertoire.map((song) => (
                        <SongCard key={song.title} song={song} />
                    ))}
                </div>
            </motion.section>
            <ExploreMore currentPath="/about" className="mt-20" />
        </PageTransition>
    );
}
