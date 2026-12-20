import { Component, lazy, Suspense, useEffect, useState, type ReactNode } from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { GlobalHaptics } from './components/GlobalHaptics';
import { HelmetProvider } from 'react-helmet-async';
import { springShowcasePath } from './utils/eventRoutes';
import { isStandaloneApp } from './utils/standaloneApp';
import { RoomOpening } from './rehearsal/RoomOpening';
import currentShowcase from './data/currentShowcase.json';

const PublicLayout = lazy(() => import('./components/PublicLayout'));
const Analytics = lazy(() => import('@vercel/analytics/react').then((m) => ({ default: m.Analytics })));
const SpeedInsights = lazy(() => import('@vercel/speed-insights/react').then((m) => ({ default: m.SpeedInsights })));
const Home = lazy(() => import('./pages/Home').then(m => ({ default: m.Home })));
const About = lazy(() => import('./pages/About').then(m => ({ default: m.About })));
const Members = lazy(() => import('./pages/Members').then(m => ({ default: m.Members })));
const Media = lazy(() => import('./pages/Media').then(m => ({ default: m.Media })));
const MemberHub = lazy(() => import('./pages/MemberHub').then(m => ({ default: m.MemberHub })));
const room = () => import('./pages/Rehearsal');
const Rehearsal = lazy(() => room().then(m => ({ default: m.Rehearsal })));
const Program = lazy(() => import('./pages/Program').then(m => ({ default: m.Program })));
const Donate = lazy(() => import('./pages/Donate').then(m => ({ default: m.Donate })));
const Merch = lazy(() => import('./pages/Merch').then(m => ({ default: m.Merch })));
const Sing = lazy(() => import('./pages/Sing').then(m => ({ default: m.Sing })));
const Events = lazy(() => import('./pages/Events').then(m => ({ default: m.Events })));
const EventDetail = lazy(() => import('./pages/EventDetail').then(m => ({ default: m.EventDetail })));
const SpringShowcase = lazy(() => import('./pages/SpringShowcase').then(m => ({ default: m.SpringShowcase })));
const Contact = lazy(() => import('./pages/Contact').then(m => ({ default: m.Contact })));
const Auditions = lazy(() => import('./pages/Auditions').then(m => ({ default: m.Auditions })));
const NotFound = lazy(() => import('./pages/NotFound').then(m => ({ default: m.NotFound })));

class MemberPageBoundary extends Component<{ children: ReactNode }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div role="alert" className="mx-auto flex min-h-[60dvh] max-w-sm flex-col items-center justify-center gap-4 p-6 text-center text-[#2e4c6d]">
        <p>This page couldn’t finish loading. Check your connection and reload to try again.</p>
        <button className="rounded-xl bg-[#2e4c6d] px-5 py-3 text-white" onClick={() => window.location.reload()}>Reload</button>
        <a href="/s" className="underline">Back to Member Hub</a>
      </div>
    );
  }
}

function PageLoader() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => setVisible(true), 1100);
    return () => window.clearTimeout(timer);
  }, []);

  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center gap-2" role="status">
      {visible && (
        <>
          <div className="vu-equalizer" aria-hidden="true">
            <span />
            <span />
            <span />
            <span />
            <span />
          </div>
          <span className="text-xs font-medium tracking-wide text-[#526983]">Warming up</span>
        </>
      )}
    </div>
  );
}

function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);
  return null;
}

function ProductionInstrumentation() {
  const [shouldLoad, setShouldLoad] = useState(false);

  useEffect(() => {
    if (!import.meta.env.PROD) {
      return;
    }

    const timeoutId = window.setTimeout(() => setShouldLoad(true), 1200);
    return () => window.clearTimeout(timeoutId);
  }, []);

  if (!import.meta.env.PROD || !shouldLoad) {
    return null;
  }

  return (
    <Suspense fallback={null}>
      <Analytics />
      <SpeedInsights />
    </Suspense>
  );
}

function AppContent() {
  const location = useLocation();
  const [homeLaunchKey] = useState(() => location.pathname === '/' && isStandaloneApp() ? location.key : null);
  const launchRehearsal = location.pathname === '/' && homeLaunchKey === location.key;
  const path = launchRehearsal ? '/rehearsal' : location.pathname.replace(/\/$/, '');
  const hideHeaderFooter = ['/merch', '/rehearsal', '/alumni/all-for-us', '/s'].includes(path);
  const practice = path === '/rehearsal' || path === '/alumni/all-for-us';

  // An intentional hover, focus or tap on a practice link can download the
  // room UI while the hub is still open. Never prefetch private song data.
  useEffect(() => {
    if (path !== '/s') return;
    const connection = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
    if (connection?.saveData || connection?.effectiveType?.includes('2g')) return;
    const stop = () => {
      document.removeEventListener('pointerdown', warm);
      document.removeEventListener('pointermove', warm);
      document.removeEventListener('focusin', warm);
    };
    function warm(event: Event) {
      if (!(event.target instanceof Element) || !event.target.closest('a[href^="/rehearsal"]')) return;
      stop();
      void room().then(module => module.loadPlayer()).catch(() => {});
    }
    document.addEventListener('pointerdown', warm);
    document.addEventListener('pointermove', warm);
    document.addEventListener('focusin', warm);
    return stop;
  }, [path]);

  const routes = (
    <Routes location={location} key={location.pathname}>
      <Route path="/" element={launchRehearsal ? <Navigate to="/rehearsal" replace /> : <Home />} />
      <Route path="/about" element={<About />} />
      <Route path="/members" element={<Members />} />
      <Route path="/media" element={<Media />} />
      <Route path="/alumni/all-for-us" element={<Rehearsal alumni />} />
      <Route path="/s" element={<MemberHub />} />
      <Route path="/rehearsal" element={<Rehearsal />} />
      <Route path="/program" element={<Program />} />
      <Route path="/p" element={<Navigate to="/program" replace />} />
      <Route path="/donate" element={<Donate />} />
      <Route path="/merch" element={<Merch />} />
      <Route path="/sing" element={<Sing />} />
      <Route path="/birthday" element={<Navigate to="/sing" replace />} />
      <Route path="/birthday.html" element={<Navigate to="/sing" replace />} />
      <Route path="/birthdays" element={<Navigate to="/sing" replace />} />
      <Route path={currentShowcase.path} element={<EventDetail showcase />} />
      <Route path="/showcase" element={<Navigate to={currentShowcase.path} replace />} />
      <Route path="/events" element={<Events />} />
      <Route path={springShowcasePath} element={<SpringShowcase />} />
      <Route path={`/event/${currentShowcase.slug}`} element={<Navigate to={currentShowcase.path} replace />} />
      <Route path="/event/:eventId" element={<EventDetail />} />
      <Route path="/contact" element={<Contact />} />
      <Route path="/auditions" element={<Auditions />} />
      <Route path="*" element={<NotFound />} />
    </Routes>
  );
  const fallback = practice ? <RoomOpening /> : hideHeaderFooter
    ? <div className="grid min-h-[60dvh] place-items-center text-[#2e4c6d]" role="status">Opening {path === '/s' ? 'Member Hub' : 'merch'}…</div>
    : <PageLoader />;

  return (
    <div className="vu-site-shell min-h-screen bg-white">
      <ScrollToTop />
      <GlobalHaptics />
      <ProductionInstrumentation />
      <div className="vu-frame vu-content-shell">
        <Suspense fallback={fallback}>
          {hideHeaderFooter ? (
            <main><MemberPageBoundary key={path}>{routes}</MemberPageBoundary></main>
          ) : (
            <PublicLayout home={location.pathname === '/'} fallback={fallback}>{routes}</PublicLayout>
          )}
        </Suspense>
      </div>
    </div>
  );
}

export default function App() {
  return (
    <HelmetProvider>
      <Router>
        <AppContent />
      </Router>
    </HelmetProvider>
  );
}
