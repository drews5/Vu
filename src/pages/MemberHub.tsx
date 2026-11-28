import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { CalendarDays, Music2 } from 'lucide-react';
import { Link, Navigate, useLocation, useSearchParams } from 'react-router-dom';
import { Seo } from '../components/Seo';
import logo from '../assets/d4630c01b543cc75980f0b293230859d29654fbb.png';
import showcase from '../data/currentShowcase.json';
import { HubError, endSession, httpsLink, passwordSignIn, readHub, readRoster, resetPassword, setMemberView, writeHub, type HubState, type RosterEntry, type RunAction } from '../memberHub/api';
import { readMemberSession, saveMemberSession } from '../memberHub/session';
import { Rehearsals } from '../memberHub/Rehearsals';
import { HubDemos } from '../memberHub/Demos';
import { Officers } from '../memberHub/Officers';
import { LiveVoting } from '../memberHub/LiveVoting';
import { FormBannerEditor, OpenForms } from '../memberHub/FormBanners';
import '../styles/member-hub.css';

const hubDescription = 'Practice tracks, song voting, and member links for Vocal U.';
const votingPath = '/s?view=voting';

function SignIn({ submit, busy, forRehearsal }: {
  submit: (member: RosterEntry, password: string, setup: string) => Promise<boolean>; busy: boolean; forRehearsal: boolean;
}) {
  const [members, setMembers] = useState<RosterEntry[]>([]);
  const [id, setId] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const member = members.find(entry => entry.id === id);

  async function load() {
    setLoading(true);
    setError('');
    try { setMembers(await readRoster()); }
    catch (problem) { setError(problem instanceof Error ? problem.message : 'Couldn’t load the roster.'); }
    finally { setLoading(false); }
  }

  useEffect(() => { void load(); }, []);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!member) return;
    const data = new FormData(event.currentTarget);
    const saved = await submit(member, String(data.get('password')), String(data.get('setup') ?? ''));
    if (!saved) void load();
  }

  return <section className="vu-hub-card vu-hub-signin" aria-labelledby="vu-hub-signin-label">
    <div className="vu-hub-section-heading"><h2 id="vu-hub-signin-label">{forRehearsal ? 'Sign in to rehearse' : 'Sign in'}</h2></div>
    {error ? <><p className="vu-hub-error" role="alert">{error}</p>
      <button type="button" className="vu-hub-secondary" onClick={() => void load()}>Retry</button></>
      : <form className="vu-hub-form" onSubmit={onSubmit}>
        <label>Your name
          <select required value={id} onChange={event => setId(event.target.value)} disabled={loading || busy} autoComplete="username">
            <option value="">{loading ? 'Loading roster…' : 'Choose your name'}</option>
            {members.map(entry => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
          </select>
        </label>
        {member && <div className="vu-hub-form" key={member.id}>
          <label>{member.claimed ? 'Password' : 'Create a password'}
            <input name="password" type="password" minLength={8} maxLength={72} required
              autoComplete={member.claimed ? 'current-password' : 'new-password'} />
          </label>
          {!member.claimed && <p className="vu-hub-note">Use at least 8 characters.</p>}
          {!member.claimed && member.requiresSetup && <label>Officer setup code
            <input name="setup" type="password" autoComplete="off" maxLength={32} required />
          </label>}
          <button className="vu-hub-button" disabled={busy}>{busy ? 'Signing in…' : member.claimed ? 'Sign in' : 'Set password'}</button>
        </div>}
        <p className="vu-hub-note">Missing from the list or forgot your password? Ask an officer.</p>
      </form>}
    {forRehearsal && <Link className="vu-hub-secondary vu-live-top" to="/alumni/all-for-us">Alumni practice</Link>}
  </section>;
}

function Overview({ hub, signIn }: { hub: HubState | null; signIn: ReactNode }) {
  const upcoming = Date.now() < Date.parse(showcase.endDate);
  return <div className={`vu-hub-overview ${hub ? 'is-member' : 'is-guest'}`}>
    <nav className="vu-hub-practice-menu" aria-label="Practice">
      <Link to="/rehearsal"><Music2 size={23} aria-hidden="true" /> Rehearse</Link>
      <Link to="/s?view=rehearsals"><CalendarDays size={23} aria-hidden="true" /> Schedule</Link>
    </nav>
    {signIn}
    <section className="vu-hub-event" aria-labelledby="vu-hub-event-heading">
      <div>
        <h2 id="vu-hub-event-heading">{upcoming ? 'Next show' : 'Events'}</h2>
        {upcoming && <p><strong>{showcase.title}</strong><br />{showcase.dateLabel} · {showcase.display_time}<br />{showcase.location}</p>}
      </div>
      <Link className="vu-hub-secondary" to={upcoming ? showcase.path : '/events'}>{upcoming ? 'Show details' : 'View events'}</Link>
    </section>
    {hub && <section className="vu-hub-card vu-hub-links" aria-labelledby="vu-hub-links-label">
      <div className="vu-hub-section-heading"><h2 id="vu-hub-links-label">Quick links</h2></div>
      <ul className="vu-hub-link-list">
        <li><a href="https://drive.google.com/drive/folders/1whktwFavjbr8B3g6mcBTUxl_olFeNT3x" target="_blank" rel="noreferrer"><strong>Vocal U Drive</strong></a></li>
        {hub.resources.map(resource => {
          const url = httpsLink(resource.url);
          return url && <li key={resource.id}><a href={url} target="_blank" rel="noreferrer">
            <div><strong>{resource.label}</strong>{resource.detail && <span>{resource.detail}</span>}</div>
          </a></li>;
        })}
      </ul>
    </section>}
  </div>;
}

export function MemberHub() {
  const [query] = useSearchParams();
  const { state } = useLocation();
  const rehearsalSearch = state?.rehearsalSearch;
  const forRehearsal = typeof rehearsalSearch === 'string' && (rehearsalSearch === '' || rehearsalSearch.startsWith('?'));
  const [code, setCode] = useState(readMemberSession);
  const [hub, setHub] = useState<HubState | null>(null);
  const [busy, setBusy] = useState(Boolean(code));
  const [error, setError] = useState('');
  const working = useRef(false);
  const staff = hub?.member.role === 'officer';
  const memberView = Boolean(hub?.member.memberView);
  const officer = staff && !memberView;
  const view = query.get('view') === 'demos' && officer ? 'demos'
    : query.get('view') === 'rehearsals' ? 'rehearsals'
    : query.get('view') === 'voting' ? 'voting'
    : query.get('view') === 'officers' && officer ? 'officers' : 'overview';

  function handleError(problem: unknown) {
    if (problem instanceof HubError && problem.code === 'PT401') {
      setCode('');
      saveMemberSession('');
      setHub(null);
    }
    setError(problem instanceof HubError ? problem.message : 'Couldn’t reach the member hub. Try again.');
  }

  useEffect(() => {
    const remembered = readMemberSession();
    if (!remembered) return;
    let cancelled = false;
    working.current = true;
    readHub(remembered).then(next => {
      if (!cancelled) {
        setHub(next);
        saveMemberSession(remembered, next.member.id);
      }
    }).catch(problem => {
      if (!cancelled) handleError(problem);
    }).finally(() => {
      if (!cancelled) {
        working.current = false;
        setBusy(false);
      }
    });
    return () => { cancelled = true; };
  }, []);

  function begin() {
    if (working.current) return false;
    working.current = true;
    setBusy(true);
    setError('');
    return true;
  }

  function finish() {
    working.current = false;
    setBusy(false);
  }

  async function signIn(member: RosterEntry, password: string, setup: string) {
    if (!begin()) return false;
    try {
      const token = await passwordSignIn(member, password, setup);
      const next = await readHub(token);
      setHub(next);
      setCode(token);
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
    setError('');
  }

  async function resetMember(id: string) {
    if (!begin()) return false;
    try { await resetPassword(code, id); return true; }
    catch (problem) { handleError(problem); return false; }
    finally { finish(); }
  }

  async function refresh() {
    if (!begin()) return;
    try {
      const next = await readHub(code);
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
      setHub(current => current && ({ ...current, member: { ...current.member, memberView: enabled } }));
    } catch (problem) { handleError(problem); }
    finally { finish(); }
  }

  const run: RunAction = async (...action) => {
    if (!begin()) throw new Error('Another action is in progress.');
    try {
      const result = await writeHub(code, action);
      try { setHub(await readHub(code)); }
      catch (problem) {
        if (problem instanceof HubError && problem.code === 'PT401') handleError(problem);
        else setError('Saved. Select Refresh to reload the latest changes.');
      }
      return result;
    } catch (problem) {
      handleError(problem);
      throw problem;
    } finally { finish(); }
  };

  const signInPanel = !hub && (busy && Boolean(code)
    ? <div className="vu-hub-card vu-hub-signin" role="status">Checking member access…</div>
    : code ? <div className="vu-hub-card vu-hub-signin">
      <p>Couldn’t load your session.</p><button className="vu-hub-button" onClick={() => void refresh()}>Retry</button>
    </div> : <SignIn busy={busy} submit={signIn} forRehearsal={forRehearsal} />);

  if (forRehearsal && hub) {
    return <Navigate to={{ pathname: '/rehearsal', search: rehearsalSearch }} replace />;
  }

  return <div className="vu-hub">
    <Seo title="Member Hub | Vocal U" description={hubDescription} path="/s" image={null} noindex />
    <header className="vu-hub-top">
      <div className="vu-hub-container">
        <Link className="vu-hub-brand" to="/s" aria-label="Vocal U member hub"><img src={logo} width={46} height={40} alt="Vocal U" /></Link>
        <Link className="vu-hub-website" to="/">Vocal U website</Link>
      </div>
    </header>
    <div className="vu-hub-container vu-hub-body">
      <OpenForms token={hub ? code : ''} />
      <section className="vu-hub-hero" aria-labelledby="vu-hub-heading">
        <div className="vu-hub-hero-copy">
          <h1 id="vu-hub-heading">Member Hub</h1>
        </div>
      </section>
      <div className="vu-hub-toolbar">
        <nav aria-label="Member hub">
          <Link to="/s" aria-current={view === 'overview' ? 'page' : undefined}>Overview</Link>
          <Link to="/s?view=rehearsals" aria-current={view === 'rehearsals' ? 'page' : undefined}>Rehearsals</Link>
          <Link to={votingPath} aria-current={view === 'voting' ? 'page' : undefined}>Song voting</Link>
          {officer && <Link to="/s?view=officers" aria-current={view === 'officers' ? 'page' : undefined}>
            Officers
          </Link>}
          {officer && <Link to="/s?view=demos" aria-current={view === 'demos' ? 'page' : undefined}>Demos</Link>}
        </nav>
        {hub && <div className="vu-hub-account">
          <span>{hub.member.name}</span>
          {staff && <button type="button" className="vu-hub-secondary" aria-pressed={memberView} disabled={busy}
            onClick={() => void toggleMemberView()}>{memberView ? 'Exit member view' : 'Member view'}</button>}
          <button type="button" className="vu-hub-secondary" onClick={() => void refresh()} disabled={busy}>
            Refresh
          </button>
          <button type="button" className="vu-hub-secondary" onClick={signOut} disabled={busy}>Sign out</button>
        </div>}
      </div>
      {error && <div className="vu-hub-banner" role="alert">{error}</div>}
      {view === 'overview' && <Overview hub={hub} signIn={signInPanel} />}
      {view === 'voting' && (hub ? <LiveVoting token={code} officer={officer} /> : signInPanel)}
      {view === 'rehearsals' && (hub ? <Rehearsals token={code} /> : signInPanel)}
      {hub && view === 'demos' && <HubDemos />}
      {hub && view === 'officers' && <div className="vu-hub-officers">
        <section className="vu-hub-card"><h2>Song voting</h2><Link to={votingPath} className="vu-hub-button vu-live-top">Open voting controls</Link></section>
        <FormBannerEditor token={code} />
        <Rehearsals token={code} edit />
        <Officers hub={hub} run={run} busy={busy} resetMember={resetMember} />
      </div>}
    </div>
  </div>;
}
