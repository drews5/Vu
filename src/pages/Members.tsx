import { PageTransition, childVariants } from '../components/PageTransition';
import { ExploreMore } from '../components/ExploreMore';
import { Link } from 'react-router-dom';
import { motion } from 'motion/react';
import { PublicPageHero } from '../components/PublicPageHero';
import { Seo, toAbsoluteUrl, type SeoSchema } from '../components/Seo';
import { groupPhoto } from '../data/seasonPhotos';
import siteContent from '../data/siteContent.json';
import memberGroups from '../data/memberGroups.json';
import savedMemberDetails from '../data/memberDetails.json';

const memberDetails: Record<string, { major: string; year: string; officer?: string; label?: string }> = savedMemberDetails;

const members = memberGroups.flatMap(({ part, members }) => members.map((name) => ({ name, part })));

export function Members() {
    const membersDescription =
        `Meet the ${siteContent.season.label} singers of Vocal U, the University of Minnesota gender-inclusive a cappella group.`;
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
                item: { '@type': 'Person', name, jobTitle: memberDetails[name]?.officer || memberDetails[name]?.label || part },
            })),
        },
    ];

    return (
        <PageTransition className="pb-8 md:pb-16">
            <Seo
                title="Vocal U Members"
                description={membersDescription}
                path="/members"
                image={siteContent.season.shareImage}
                keywords={['Vocal U members', 'UMN a cappella members', 'Minnesota student singers']}
                breadcrumbs={[{ name: 'Home', path: '/' }, { name: 'Members', path: '/members' }]}
                schema={membersSchema}
            />
            <PublicPageHero
                title="Our Members"
                description={`Meet the ${siteContent.season.label} Vocal U roster.`}
                photo={groupPhoto}
            >
                <div className="vu-button-row">
                    <Link to="/media#season-photos" className="vu-button vu-button-outline">See the photos</Link>
                </div>
            </PublicPageHero>
            <div className="vu-roster">
                {memberGroups.map(({ part, members }, index) => (
                    <motion.section
                        variants={childVariants}
                        key={part}
                        className="vu-roster-section"
                        aria-labelledby={`member-part-${index}`}
                    >
                        <h2 id={`member-part-${index}`} className="vu-roster-part font-yearbook">{part}</h2>
                        <ul className="vu-roster-list">
                            {members.map((name) => {
                                const details = memberDetails[name];
                                const role = details?.officer || details?.label;
                                return (
                                    <li key={name}>
                                        <h3>{name}</h3>
                                        {role && <p className="vu-roster-role">{role}</p>}
                                        {details && <p>{details.major} · {details.year}</p>}
                                    </li>
                                );
                            })}
                        </ul>
                    </motion.section>
                ))}
            </div>
            <ExploreMore currentPath="/members" />
        </PageTransition>
    );
}
