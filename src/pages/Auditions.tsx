import { motion } from 'motion/react';
import { Calendar, Instagram, Mail, Music, Sparkles } from 'lucide-react';
import { Link } from 'react-router-dom';
import { PageTransition, childVariants } from '../components/PageTransition';
import { ExploreMore } from '../components/ExploreMore';
import { Seo, toAbsoluteUrl } from '../components/Seo';
import { fontYearbook } from '../styles/fonts';
import { newbiesPhoto } from '../data/seasonPhotos';

const fontInter = { fontFamily: 'Inter, sans-serif' };

export function Auditions() {
  const auditionsDescription =
    'Learn about Vocal U auditions at the University of Minnesota. Fall 2026 auditions have concluded and auditions for Fall 2027 open in August.';

  return (
    <PageTransition className="pb-8 md:pb-16">
      <Seo
        title="Auditions | Vocal U A Cappella"
        description={auditionsDescription}
        path="/auditions"
        image="/og-image.jpg"
        keywords={['Vocal U auditions', 'UMN a cappella auditions', 'Minnesota college singing group']}
        breadcrumbs={[
          { name: 'Home', path: '/' },
          { name: 'Auditions', path: '/auditions' },
        ]}
        schema={{
          '@context': 'https://schema.org',
          '@type': 'WebPage',
          name: 'Vocal U Auditions',
          description: auditionsDescription,
          url: toAbsoluteUrl('/auditions'),
          about: { '@id': toAbsoluteUrl('/#organization') },
        }}
      />

      {/* Hero Banner */}
      <motion.section variants={childVariants} style={{ marginTop: '25px', marginBottom: '28px' }}>
        <div
          className="vu-page-hero relative flex min-h-[210px] md:min-h-[280px] flex-col items-center justify-center overflow-hidden bg-[#2B4C6F] px-4 py-12 text-center"
          style={{ borderRadius: '16px' }}
        >
          <img
            src={newbiesPhoto}
            alt=""
            aria-hidden="true"
            className="vu-photo absolute inset-0 h-full w-full object-cover opacity-20"
            style={{ objectPosition: 'center 25%' }}
          />
          <h1
            className="relative z-[3] text-white font-yearbook"
            style={{ ...fontYearbook, fontSize: 'clamp(40px, 8vw, 76px)', letterSpacing: '0.05em' }}
          >
            Auditions
          </h1>
          <p className="relative z-[3] mt-2 max-w-2xl text-sm text-white/90 md:text-base" style={fontInter}>
            Fall 2026 auditions have wrapped up &mdash; next auditions open in August 2027!
          </p>
        </div>
      </motion.section>

      {/* Main Content */}
      <motion.section
        variants={childVariants}
        className="vu-panel grid grid-cols-1 items-center gap-8 border border-[#8FA8C8]/30 bg-white p-6 md:grid-cols-12 md:p-10"
        style={{ borderRadius: '16px' }}
      >
        <div className="space-y-6 md:col-span-7">
          <div className="inline-flex items-center gap-2 rounded-full bg-[#EDF2F8] px-3.5 py-1.5 text-xs font-semibold tracking-wider text-[#2B4C6F] uppercase" style={fontInter}>
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            Fall 2026 Recap
          </div>

          <h2 className="text-[#2B4C6F] font-yearbook" style={{ ...fontYearbook, fontSize: 'clamp(28px, 5vw, 44px)', lineHeight: 1.15 }}>
            Welcome to our 9 Fall 2026 Newbies!
          </h2>

          <p className="text-[#2B4C6F] leading-relaxed" style={{ ...fontInter, fontSize: '17px', lineHeight: 1.7 }}>
            Thank you to everyone who came out and sang with us this fall! We welcomed nine incredible new voices
            into the Vocal U family for the 2026&ndash;27 season.
          </p>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="rounded-2xl border border-[#8FA8C8]/25 bg-[#F8FAFC] p-5">
              <div className="mb-2 flex items-center gap-2 text-[#2B4C6F] font-semibold" style={fontInter}>
                <Calendar className="h-4 w-4 text-[#486488]" aria-hidden="true" />
                When is next?
              </div>
              <p className="text-sm leading-relaxed text-[#486488]" style={fontInter}>
                Auditions for Fall 2027 open in August right around Welcome Week at UMN.
              </p>
            </div>
            <div className="rounded-2xl border border-[#8FA8C8]/25 bg-[#F8FAFC] p-5">
              <div className="mb-2 flex items-center gap-2 text-[#2B4C6F] font-semibold" style={fontInter}>
                <Music className="h-4 w-4 text-[#486488]" aria-hidden="true" />
                What to expect
              </div>
              <p className="text-sm leading-relaxed text-[#486488]" style={fontInter}>
                Prepare about 60 seconds of a contemporary song (verse and chorus), plus a quick warm-up range check.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-3 pt-2">
            <a
              href="https://www.instagram.com/vocal_u"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 rounded-xl bg-[#2B4C6F] px-6 py-3 text-white transition-colors hover:bg-[#486488]"
              style={{ ...fontYearbook, fontSize: '16px', letterSpacing: '0.04em' }}
            >
              <Instagram className="h-4 w-4" aria-hidden="true" />
              Follow @vocal_u
            </a>
            <Link
              to="/contact"
              className="inline-flex items-center gap-2 rounded-xl border border-[#8FA8C8] bg-white px-6 py-3 text-[#2B4C6F] transition-colors hover:bg-[#EDF2F8]"
              style={{ ...fontYearbook, fontSize: '16px', letterSpacing: '0.04em' }}
            >
              <Mail className="h-4 w-4" aria-hidden="true" />
              Questions? Contact Us
            </Link>
          </div>
        </div>

        <div className="md:col-span-5">
          <div className="vu-image-frame overflow-hidden border border-[#8FA8C8]/25 bg-[#EDF2F8]">
            <img
              src={newbiesPhoto}
              alt="Vocal U's nine newest Fall 2026 members posing together on steps"
              className="vu-photo w-full aspect-[4/5] object-cover"
              style={{ objectPosition: 'center 25%' }}
              loading="lazy"
            />
          </div>
        </div>
      </motion.section>

      <ExploreMore currentPath="/auditions" className="mt-16" />
    </PageTransition>
  );
}
