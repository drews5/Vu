import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowUpRight, BarChart3, CalendarDays, FileText, Headphones, House, Link2, LibraryBig,
  PlayCircle, Search, ShieldCheck, Upload, Users,
} from 'lucide-react';
import { Link, Navigate, useLocation, useSearchParams } from 'react-router-dom';
import { Seo } from '../components/Seo';
import { resetCatalog } from '../rehearsal/catalog';
import { defaultPartForMember, isUsageStatsRole } from '../rehearsal/memberPart';
import {
  HubError, endSession, passwordSignIn, readHubMdSong, resetPassword,
  setMemberView, writeHub, type HubState, type RosterEntry, type RunAction,
} from '../memberHub/api';
import { readMemberSession, saveMemberSession, watchSession } from '../memberHub/session';
import type { HubBootstrap } from '../memberHub/bootstrap';
import { openHub, useHubData } from '../memberHub/useHubData';
import { FormsView, OpenForms } from '../memberHub/FormBanners';
import { AccountMenu } from '../memberHub/AccountMenu';
import { HubHome } from '../memberHub/HubHome';
import '../styles/member-hub.css';

const HubDemos = lazy(() => import('../memberHub/Demos').then(m => ({ default: m.HubDemos })));
const Rehearsals = lazy(() => import('../memberHub/Rehearsals').then(m => ({ default: m.Rehearsals })));
const Officers = lazy(() => import('../memberHub/Officers').then(m => ({ default: m.Officers })));
const UsageStatsCard = lazy(() => import('../memberHub/UsageStatsCard').then(m => ({ default: m.UsageStatsCard })));
const HubSignIn = lazy(() => import('../memberHub/HubSignIn'));
const HubSearch = lazy(() => import('../memberHub/HubSearch'));

const formsPath = '/s?view=forms';
const titles = { overview: 'Member Hub', rehearsals: 'Schedule', forms: 'Forms', officers: 'Officer tools', demos: 'Demos' };
const hubDescription = 'Practice tracks, rehearsal schedule, forms, and member links for Vocal U.';

function HubNav({ view, officer }: { view: keyof typeof titles; officer: boolean }) {
  const links = [
    { view: 'overview', label: 'Home', path: '/s', Icon: House },
    { view: 'rehearsals', label: 'Schedule', path: '/s?view=rehearsals', Icon: CalendarDays },
    { view: 'practice', label: 'Practice', path: '/rehearsal', Icon: Headphones },
    { view: 'forms', label: 'Forms', path: formsPath, Icon: FileText },
    ...(officer ? [{ view: 'officers', label: 'Officers', path: '/s?view=officers', Icon: ShieldCheck }] : []),
  ];
  return <nav className="vh-rail" aria-label="Member navigation">
    <Link className="vh-brand" to="/s" aria-label="Vocal U Member Hub">
      <img src="/app-icon-192.png" width={46} height={46} alt="" />
      <span>Member Hub</span>
    </Link>
    <div className="vh-navigation">
      {links.map(({ view: key, label, path, Icon }) => <Link key={key} to={path}
        aria-current={(view === 'demos' ? 'officers' : view) === key ? 'page' : undefined}>
        <Icon size={20} aria-hidden="true" />{label}
      </Link>)}
    </div>
    <Link to="/" className="vh-rail-footer">Vocal U website <ArrowUpRight size={16} aria-hidden="true" /></Link>
  </nav>;
}

function SectionLoading() {
  return <div className="vh-wait" role="status" aria-label="Opening section"><i /><i /><i /></div>;
}

export function MemberHub() {
  const [query] = useSearchParams();
  const { state } = useLocation();
  const rehearsalSearch = state?.rehearsalSearch;
  const forRehearsal = typeof rehearsalSearch === 'string' && (rehearsalSearch === '' || rehearsalSearch.startsWith('?'));
  const [seed, setSeed] = useState<HubBootstrap>();
  const [searching, setSearching] = useState(false);
  const [code, setCode] = useState(readMemberSession);
  const [hub, setHub] = useState<HubState | null>(null);
  const [busy, setBusy] = useState(Boolean(code));
  const [error, setError] = useState('');
  const working = useRef(false);

  const staff = hub?.member.role === 'officer';
  const memberView = Boolean(hub?.member.memberView);
  const officer = staff && !memberView;
  const canViewStats = Boolean(hub && officer && isUsageStatsRole(hub.member.name));
  const rawView = query.get('view');
  const view = rawView === 'demos' && officer ? 'demos'
    : rawView === 'rehearsals' ? 'rehearsals'
    : (rawView === 'forms' || rawView === 'voting') ? 'forms'
    : rawView === 'officers' && officer ? 'officers' : 'overview';

  const handleError = useCallback((problem: unknown) => {
    if (problem instanceof HubError && problem.code === 'PT401') {
      setCode('');
      setSeed(undefined);
      saveMemberSession('');
      setHub(null);
      resetCatalog();
    }
    setError(problem instanceof HubError ? problem.message : 'Couldn’t reach the Member Hub. Try again.');
  }, []);

  const {
    songs, rehearsals, practice, events, forms, liveNotice, recommended: mdRecommended, setMdRecommended,
    setRehearsals, loadingSongs, failed, failedLabels, retryData, invalidateAccount,
  } = useHubData(hub && !forRehearsal ? code : '', seed, forRehearsal ? 'signin' : view, working, setHub, handleError);
  useEffect(() => watchSession(code), [code]);
  const tool = query.get('tool');
  useEffect(() => {
    window.scrollTo(0, 0);
    setSearching(false);
  }, [view, tool]);

  useEffect(() => {
    if (!hub) return;
    function shortcut(event: KeyboardEvent) {
      if (event.defaultPrevented || event.isComposing || document.querySelector('dialog[open]')) return;
      const typing = (event.target as HTMLElement)?.closest('textarea,input,select,[contenteditable]');
      if ((event.key === '/' && !typing && !event.metaKey && !event.ctrlKey && !event.altKey) ||
          ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k')) {
        event.preventDefault();
        setSearching(true);
      }
    }
    window.addEventListener('keydown', shortcut);
    return () => window.removeEventListener('keydown', shortcut);
  }, [hub]);

  useEffect(() => {
    const remembered = readMemberSession();
    if (!remembered) return;
    const controller = new AbortController();
    working.current = true;
    openHub(remembered, controller.signal).then(({ hub: next, seed }) => {
      if (!controller.signal.aborted) {
        setHub(next);
        setSeed(seed);
        saveMemberSession(remembered, next.member.id);
      }
    }).catch(problem => {
      if (!controller.signal.aborted) handleError(problem);
    }).finally(() => {
      if (!controller.signal.aborted) {
        working.current = false;
        setBusy(false);
      }
    });
    return () => { controller.abort(); };
  }, [handleError]);

  function begin() {
    if (working.current) return false;
    invalidateAccount();
    working.current = true;
    setBusy(true);
    setError('');
    return true;
  }

  function finish() {
    invalidateAccount();
    working.current = false;
    setBusy(false);
  }

  async function signIn(member: RosterEntry, password: string, setup: string) {
    if (!begin()) return false;
    try {
      const token = await passwordSignIn(member, password, setup);
      // Keep the successful login if the following snapshot times out. Retry
      // can resume the same session without repeating a password setup.
      setCode(token);
      saveMemberSession(token, member.id);
      const { hub: next, seed } = await openHub(token);
      setSeed(seed);
      setHub(next);
      saveMemberSession(token, next.member.id);
      return true;
    } catch (problem) {
      handleError(problem);
      return false;
    } finally { finish(); }
  }

  function signOut() {
    void endSession(code).catch(() => {});
    saveMemberSession('');
    setCode('');
    setHub(null);
    setSeed(undefined);
    setSearching(false);
    resetCatalog();
    setError('');
  }

  async function resetMember(id: string) {
    if (!begin()) return false;
    try { await resetPassword(code, id); return true; }
    catch (problem) { handleError(problem); return false; }
    finally { finish(); }
  }

  async function retrySession() {
    if (!begin()) return;
    try {
      const { hub: next, seed } = await openHub(code);
      setSeed(seed);
      setHub(next);
      saveMemberSession(code, next.member.id);
    } catch (problem) { handleError(problem); }
    finally { finish(); }
  }

  async function toggleMemberView() {
    if (!hub || !begin()) return;
    try {
      const enabled = !memberView;
      await setMemberView(code, enabled);
      setHub(current => current && ({ ...current, people: null, member: { ...current.member, memberView: enabled } }));
      const next = await openHub(code);
      setSeed(next.seed);
      setHub(next.hub);
    } catch (problem) { handleError(problem); }
    finally { finish(); }
  }

  async function handleSetMdRecommended(songId: string) {
    if (!code || !officer) return;
    const picked = songs.find(s => s.id === songId);
    if (!picked || !begin()) return;
    try {
      const result = await readHubMdSong(code, 'recommend', picked.id, { songTitle: picked.title });
      setMdRecommended(result.recommendedSong);
    } catch (problem) {
      if (problem instanceof HubError && problem.code === 'PT401') handleError(problem);
      else setError('The director pick didn’t save. Try again.');
    } finally { finish(); }
  }

  const run: RunAction = async (...action) => {
    if (!begin()) throw new Error('Another action is in progress.');
    try {
      const result = await writeHub(code, action);
      try { setHub((await openHub(code)).hub); }
      catch (problem) {
        if (problem instanceof HubError && problem.code === 'PT401') handleError(problem);
        else setError('Saved, though the latest view couldn’t reload yet.');
      }
      return result;
    } catch (problem) {
      handleError(problem);
      throw problem;
    } finally { finish(); }
  };

  if (forRehearsal && hub) {
    return <Navigate to={{ pathname: '/rehearsal', search: rehearsalSearch }} replace />;
  }

  if (!hub) return <div className="vu-hub vh-entry">
    <Seo title={forRehearsal ? 'Practice | Vocal U' : 'Member Hub | Vocal U'} description={hubDescription} path="/s" image={null} noindex />
    {code && busy ? <SectionLoading /> : <Suspense fallback={<SectionLoading />}>
      <HubSignIn busy={busy} submit={signIn} error={error} forRehearsal={forRehearsal}
        remembered={Boolean(code)} retrySession={retrySession} signOut={signOut} />
    </Suspense>}
  </div>;

  const rawPart = typeof practice?.settings.part === 'string' ? practice.settings.part : '';
  const activePart = (rawPart === 'Full mix' ? 'Full' : rawPart) || defaultPartForMember(hub.member.name) || '';
  const name = hub.member.name.trim().split(/\s+/)[0];
  const section = tool === 'roster' && hub.member.canManageRoster ? 'roster'
    : tool === 'usage' && canViewStats ? 'usage' : tool === 'links' ? 'links' : 'schedule';
  return (
    <div className="vu-hub vh-shell">
      <Seo title={titles[view] + ' | Vocal U'} description={hubDescription} path="/s" image={null} noindex />
      <a className="vh-skip" href="#vh-content">Skip to content</a>
      <HubNav view={view} officer={officer} />
      <div className="vh-page">
        <header className="vh-bar">
          <Link className="vh-mobile-brand" to="/s" aria-label="Vocal U Member Hub">
            <img src="/app-icon-192.png" width={34} height={34} alt="" />
          </Link>
          <h1>
            <span className="vh-desktop-title">{view === 'overview' ? 'Hi, ' + name :
              view === 'forms' ? 'Forms & voting' : titles[view]}</span>
            <span className="vh-mobile-title">{view === 'officers' ? titles[view] : titles.overview}</span>
          </h1>
          <button type="button" className="vh-find" onClick={() => setSearching(true)}
            aria-label="Search the hub" aria-keyshortcuts="Control+K Meta+K /" aria-haspopup="dialog">
            <Search size={18} aria-hidden="true" /><span>Search the hub</span><kbd>/</kbd>
          </button>
          <AccountMenu name={hub.member.name} staff={staff} detectedPart={activePart}
            memberView={memberView} busy={busy} onToggleMemberView={() => void toggleMemberView()} onSignOut={signOut} />
        </header>

        <div id="vh-content" className="vh-content" tabIndex={-1}>
          {memberView && <div className="vh-preview"><span>Member preview on</span>
            <button type="button" disabled={busy} onClick={() => void toggleMemberView()}>Exit preview</button>
          </div>}
          <OpenForms token={code} hidden={view === 'forms'} initialForms={forms} initialLiveNotice={liveNotice} />
          {error && <div className="vu-hub-banner" role="alert">{error}</div>}
          {failed.length > 0 && (
            <div className="vu-hub-banner vu-hub-retry" role="alert">
              Couldn’t refresh {failedLabels}.
              <button type="button" className="vu-hub-secondary" onClick={retryData}>Retry</button>
            </div>
          )}
          <Suspense fallback={<SectionLoading />}>
            {view === 'overview' && <HubHome
              songs={songs} rehearsals={rehearsals} practice={practice} events={events}
              activePart={activePart || 'Full'} recommended={mdRecommended} resources={hub.resources}
              loadingSongs={loadingSongs} failed={failed} officer={officer} busy={busy}
              onSetRecommended={handleSetMdRecommended} />}
            {view === 'forms' && <FormsView token={code} officer={officer} initialForms={forms} />}
            {view === 'rehearsals' && (
              <Rehearsals focusDay={query.get('day') ?? undefined} token={code} songs={songs}
                items={rehearsals} onItemsChange={setRehearsals} events={events} />
            )}
            {view === 'demos' && <HubDemos />}
            {view === 'officers' && (
              <div className="vu-hub-officers">
                <div className="vh-tools">
                  <nav aria-label="Manage member hub">
                    <Link to="/s?view=officers" aria-current={section === 'schedule' ? 'page' : undefined}>
                      <CalendarDays size={17} aria-hidden="true" /> Rehearsals
                    </Link>
                    <Link to="/s?view=officers&tool=links" aria-current={section === 'links' ? 'page' : undefined}>
                      <Link2 size={17} aria-hidden="true" /> Quick links
                    </Link>
                    {hub.member.canManageRoster && <Link to="/s?view=officers&tool=roster" aria-current={section === 'roster' ? 'page' : undefined}>
                      <Users size={17} aria-hidden="true" /> Roster
                    </Link>}
                    {canViewStats && <Link to="/s?view=officers&tool=usage" aria-current={section === 'usage' ? 'page' : undefined}>
                      <BarChart3 size={17} aria-hidden="true" /> Usage
                    </Link>}
                  </nav>
                  <div className="vh-officer-links">
                    <Link to="/rehearsal?upload=1"><Upload size={16} aria-hidden="true" />Upload song</Link>
                    <Link to={formsPath}><LibraryBig size={16} aria-hidden="true" />Manage forms</Link>
                    <Link to="/s?view=demos"><PlayCircle size={16} aria-hidden="true" />Demos</Link>
                  </div>
                </div>
                <Suspense fallback={<SectionLoading />}>
                  {section === 'schedule' ? <Rehearsals token={code} edit songs={songs} items={rehearsals}
                    onItemsChange={setRehearsals} /> : section === 'usage' ?
                    <UsageStatsCard token={code} songs={songs} memberId={hub.member.id} memberName={hub.member.name}
                      personalUsageRaw={practice?.settings['score-part:usage-v1']} /> :
                    <Officers key={section} section={section} hub={hub} run={run} busy={busy} resetMember={resetMember} />}
                </Suspense>
              </div>
            )}
          </Suspense>
        </div>
      </div>
      {searching && <Suspense fallback={null}>
        <HubSearch officer={officer} songs={songs} rehearsals={rehearsals ?? []}
          resources={hub.resources} practice={practice} close={() => setSearching(false)} />
      </Suspense>}
    </div>
  );
}
