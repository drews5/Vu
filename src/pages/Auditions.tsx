import { Instagram } from 'lucide-react';
import { Link } from 'react-router-dom';
import { PageTransition } from '../components/PageTransition';
import { PublicPageHero } from '../components/PublicPageHero';
import { Seo } from '../components/Seo';
import { newMembersPhoto } from '../data/seasonPhotos';
import siteContent from '../data/siteContent.json';

export function Auditions() {
  const { title, description } = siteContent.auditions;

  return (
    <PageTransition className="pb-8 md:pb-16">
      <Seo
        title={title}
        description={description}
        path="/auditions"
        breadcrumbs={[{ name: 'Home', path: '/' }, { name: title, path: '/auditions' }]}
      />
      <PublicPageHero title={title} description={description} photo={newMembersPhoto}>
        <div className="vu-button-row">
          <a href="https://www.instagram.com/vocal_u/" target="_blank" rel="noopener noreferrer" className="vu-button">
            <Instagram width={18} height={18} aria-hidden="true" />
            Audition updates
          </a>
          <Link to="/contact" className="vu-button vu-button-outline">Ask a question</Link>
        </div>
      </PublicPageHero>
    </PageTransition>
  );
}
