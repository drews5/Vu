/// <reference types="vite/client" />
import { useMemo, useState } from 'react';
import { motion } from 'motion/react';
import { Expand } from 'lucide-react';
import { PageTransition, childVariants } from '../components/PageTransition';
import { ExploreMore } from '../components/ExploreMore';
import { PhotoLightbox, type LightboxPhoto } from '../components/PhotoLightbox';
import { Seo, toAbsoluteUrl, type SeoSchema } from '../components/Seo';
import { fontYearbook } from '../styles/fonts';
import memberGroups from '../data/memberGroups.json';
import savedMemberDetails from '../data/memberDetails.json';
import { seasonPhotos, type SeasonPhotoCategory } from '../data/seasonPhotos';
import heroGroupPhoto from '../assets/about-group.webp';

const fontInter = { fontFamily: 'Inter, sans-serif' };
const memberDetails: Record<string, { major: string; year: string; officer?: string; label?: string }> = savedMemberDetails;

const portraitModules = import.meta.glob<string>('../assets/members/*.webp', {
  eager: true,
  import: 'default',
});

const portraitByMemberName = Object.fromEntries(
  Object.entries(portraitModules).map(([path, url]) => {
    const filename = path.split('/').pop() || '';
    const memberName = filename.replace(/\.webp$/i, '');
    return [memberName, url];
  }),
);

const members = memberGroups.flatMap(({ part, members }) => members.map((name) => ({ name, part })));

const galleryTabs: { id: 'all' | SeasonPhotoCategory; label: string }[] = [
  { id: 'all', label: 'All Photos' },
  { id: 'sections', label: 'Voice Sections' },
  { id: 'classes', label: 'Class Years' },
  { id: 'leadership', label: 'Officers & Newbies' },
];

export function Members() {
  const [activeTab, setActiveTab] = useState<'all' | SeasonPhotoCategory>('all');
  const [lightboxState, setLightboxState] = useState<{ photos: LightboxPhoto[]; index: number | null }>({
    photos: [],
    index: null,
  });

  const filteredGallery = useMemo(
    () => (activeTab === 'all' ? seasonPhotos : seasonPhotos.filter((photo) => photo.category === activeTab)),
    [activeTab],
  );

  const rosterLightboxPhotos: LightboxPhoto[] = useMemo(
    () =>
      members.map(({ name, part }) => {
        const details = memberDetails[name];
        const roleText = details?.officer || details?.label || part;
        return {
          src: portraitByMemberName[name] || heroGroupPhoto,
          title: name,
          subtitle: details ? `${roleText} · ${details.major} (${details.year})` : part,
          alt: `${name} portrait — ${roleText}`,
        };
      }),
    [],
  );

  const membersDescription =
    'Meet the current singers of Vocal U, the University of Minnesota gender-inclusive a cappella group.';
  const membersSchema: SeoSchema[] = [
    {
      '@context': 'https://schema.org',
      '@type': 'CollectionPage',
      name: 'Vocal U Members',
      description: membersDescription,
      url: toAbsoluteUrl('/members'),
      about: { '@id': toAbsoluteUrl('/#organization') },
    },
    {
      '@context': 'https://schema.org',
      '@type': 'ItemList',
      name: 'Vocal U Members',
      itemListElement: members.map(({ name, part }, index) => ({
        '@type': 'ListItem',
        position: index + 1,
        item: {
          '@type': 'Person',
          name,
          jobTitle: memberDetails[name]?.officer || memberDetails[name]?.label || part,
        },
      })),
    },
  ];

  return (
    <PageTransition className="pb-8 md:pb-16 px-4 md:px-0">
      <Seo
        title="Vocal U Members"
        description={membersDescription}
        path="/members"
        image="/og-image.jpg"
        keywords={['Vocal U members', 'UMN a cappella members', 'Minnesota student singers']}
        breadcrumbs={[
          { name: 'Home', path: '/' },
          { name: 'Members', path: '/members' },
        ]}
        schema={membersSchema}
      />

      <PhotoLightbox
        photos={lightboxState.photos}
        activeIndex={lightboxState.index}
        onClose={() => setLightboxState((prev) => ({ ...prev, index: null }))}
        onSelectIndex={(index) => setLightboxState((prev) => ({ ...prev, index }))}
      />

      <motion.section variants={childVariants} style={{ marginTop: '25px', marginBottom: '40px' }}>
        <div
          className="vu-page-hero relative flex min-h-[240px] md:min-h-[300px] items-center justify-center overflow-hidden bg-[#2B4C6F] py-12 md:py-20 text-center"
          style={{ borderRadius: '16px' }}
        >
          <img
            src={heroGroupPhoto}
            alt=""
            aria-hidden="true"
            className="vu-photo absolute inset-0 h-full w-full object-cover object-center opacity-25"
          />
          <div className="relative z-[3] px-4">
            <h1
              className="text-white font-yearbook"
              style={{ ...fontYearbook, fontSize: 'clamp(40px, 8vw, 80px)', letterSpacing: '0.05em' }}
            >
              Our Members
            </h1>
            <p className="mx-auto mt-2 max-w-2xl text-sm text-white/90 md:text-base" style={fontInter}>
              Meet the 16 voices of Vocal U for our 2026–27 season.
            </p>
          </div>
        </div>
      </motion.section>

      <div className="grid gap-x-8 gap-y-12 lg:grid-cols-2">
        {memberGroups.map(({ part, members: partMembers }, groupIndex) => (
          <motion.section variants={childVariants} key={part} aria-labelledby={`member-part-${groupIndex}`}>
            <h2
              id={`member-part-${groupIndex}`}
              className="mb-5 border-b-2 border-[#8FA8C8]/25 pb-3 text-center text-[#2B4C6F] font-yearbook"
              style={{ ...fontYearbook, fontSize: '26px', letterSpacing: '0.04em' }}
            >
              {part}
            </h2>
            <ul className="grid grid-cols-1 gap-4 min-[400px]:grid-cols-2 sm:grid-cols-3 lg:grid-cols-2 xl:grid-cols-3">
              {partMembers.map((name) => {
                const [firstName, ...lastName] = name.split(' ');
                const details = memberDetails[name];
                const portrait = portraitByMemberName[name];
                const globalIndex = members.findIndex((item) => item.name === name);
                const roleLabel = details?.officer || details?.label;

                return (
                  <li
                    key={name}
                    className="vu-panel vu-member-card group relative flex h-full w-full flex-col overflow-hidden border border-[#8FA8C8]/65 bg-white p-3 text-center"
                    style={{ borderRadius: '14px' }}
                  >
                    <button
                      type="button"
                      onClick={() =>
                        setLightboxState({ photos: rosterLightboxPhotos, index: Math.max(0, globalIndex) })
                      }
                      className="relative mb-3 block w-full overflow-hidden rounded-[10px] bg-[#EDF2F8] aspect-[4/5] cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2B4C6F]"
                      aria-label={`View full portrait of ${name}`}
                    >
                      {portrait ? (
                        <img
                          src={portrait}
                          alt={`${name} portrait`}
                          className="vu-photo h-full w-full object-cover object-top transition-transform duration-300 group-hover:scale-[1.03]"
                          loading="lazy"
                        />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center text-sm text-[#486488]">
                          {firstName}
                        </div>
                      )}
                      <span className="pointer-events-none absolute right-2 bottom-2 rounded-full bg-white/85 p-1.5 text-[#2B4C6F] opacity-0 shadow-sm transition-opacity duration-200 group-hover:opacity-100">
                        <Expand className="h-3.5 w-3.5" aria-hidden="true" />
                      </span>
                    </button>

                    <h3 className="text-[#2B4C6F] text-xl leading-[1.08] mb-1.5" style={fontYearbook}>
                      <span className="block">{firstName}</span>{' '}
                      <span className="block">{lastName.join(' ')}</span>
                    </h3>

                    {details && (
                      <div className="mt-auto space-y-1 pt-1 leading-snug" style={fontInter}>
                        {roleLabel ? (
                          <span className="inline-block rounded-full bg-[#EDF2F8] px-2.5 py-0.5 text-[11px] font-semibold tracking-wide text-[#2B4C6F]">
                            {roleLabel}
                          </span>
                        ) : (
                          <p className="text-[11px] font-semibold uppercase tracking-wider text-[#486488]">
                            Member
                          </p>
                        )}
                        <p className="text-[13px] font-medium text-[#2B4C6F]/90">{details.major}</p>
                        <p className="text-xs text-[#486488]">{details.year}</p>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </motion.section>
        ))}
      </div>

      {/* Sections, Classes & Leadership Photoshoot Showcase */}
      <motion.section
        variants={childVariants}
        className="mt-16 md:mt-20 rounded-[20px] border border-[#8FA8C8]/30 bg-[#EDF2F8]/65 p-5 sm:p-8 md:p-10"
        aria-labelledby="ensemble-snapshots-heading"
      >
        <div className="mb-8 flex flex-col items-center justify-between gap-5 text-center md:flex-row md:text-left">
          <div>
            <h2
              id="ensemble-snapshots-heading"
              className="text-[#2B4C6F] font-yearbook"
              style={{ ...fontYearbook, fontSize: 'clamp(28px, 4.5vw, 42px)' }}
            >
              Sections, Classes &amp; Leadership
            </h2>
            <p className="mt-1.5 text-sm md:text-base text-[#486488]" style={fontInter}>
              Highlights from our November 2026 Stone Arch Bridge &amp; Mill City photoshoot.
            </p>
          </div>
          <div className="flex flex-wrap justify-center gap-2" role="tablist" aria-label="Filter ensemble photos">
            {galleryTabs.map((tab) => {
              const selected = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => setActiveTab(tab.id)}
                  className={`rounded-full px-4 py-2 text-xs md:text-sm font-semibold transition-all duration-200 cursor-pointer ${
                    selected
                      ? 'bg-[#2B4C6F] text-white shadow-sm'
                      : 'border border-[#8FA8C8]/45 bg-white text-[#2B4C6F] hover:border-[#2B4C6F]'
                  }`}
                  style={fontInter}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {filteredGallery.map((photo, idx) => (
            <button
              key={photo.id}
              type="button"
              onClick={() =>
                setLightboxState({
                  photos: filteredGallery.map(({ src, title, subtitle, alt }) => ({ src, title, subtitle, alt })),
                  index: idx,
                })
              }
              className="vu-card group flex flex-col overflow-hidden border border-[#8FA8C8]/30 bg-white text-left cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2B4C6F]"
              style={{ borderRadius: '16px' }}
            >
              <div className="relative aspect-[4/3] w-full overflow-hidden bg-[#2B4C6F]/10">
                <img
                  src={photo.src}
                  alt={photo.alt}
                  className="vu-photo h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                  style={{ objectPosition: photo.objectPosition || 'center center' }}
                  loading="lazy"
                />
              </div>
              <div className="flex flex-1 flex-col justify-center p-4">
                <h3 className="text-lg text-[#2B4C6F] font-yearbook" style={fontYearbook}>
                  {photo.title}
                </h3>
                <p className="mt-0.5 text-sm text-[#486488]" style={fontInter}>
                  {photo.subtitle}
                </p>
              </div>
            </button>
          ))}
        </div>
      </motion.section>

      <ExploreMore currentPath="/members" />
    </PageTransition>
  );
}
