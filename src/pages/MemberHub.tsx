import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import {
  CalendarDays, ChevronRight, ClipboardList, ExternalLink, Headphones, House, KeyRound, Link2, RefreshCw, Vote,
} from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import { Seo } from '../components/Seo';
import logo from '../assets/d4630c01b543cc75980f0b293230859d29654fbb.png';
import performance from '../assets/icca-2026.webp';
import showcase from '../data/currentShowcase.json';
import { HubError, httpsLink, readHub, writeHub, type HubState, type RunAction, type Round } from '../memberHub/api';
import { Officers } from '../memberHub/Officers';
import { Voting, phaseLabel } from '../memberHub/Voting';
import '../styles/member-hub.css';

const storageKey = 'vocal-u-member-code';
const hubDescription = 'Practice tracks, song voting, and member links for Vocal U.';
const votingPath = '/s?view=voting';

function storedCode() {
  try { return sessionStorage.getItem(storageKey) ?? localStorage.getItem(storageKey) ?? ''; }
  catch { return ''; }
}

function saveCode(code: string, remember: boolean) {
  try {
    sessionStorage.removeItem(storageKey);
    localStorage.removeItem(storageKey);
    if (code) (remember ? localStorage : sessionStorage).setItem(storageKey, code);
  } catch { /* Storage can be disabled without blocking sign-in. */ }
}

function SignIn({ submit, busy }: { submit: (code: string, remember: boolean) => Promise<void>; busy: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  const [showCode, setShowCode] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    await submit(String(data.get('code')).toLowerCase().trim(), data.has('remember'));
  }

  return <section className="vu-hub-card vu-hub-signin" aria-labelledby="vu-hub-signin-label">
    <div className="vu-hub-section-heading">
      <div className="vu-hub-icon"><KeyRound size={21} /></div><h2 id="vu-hub-signin-label">Member sign-in</h2>
    </div>
    <form className="vu-hub-form" onSubmit={onSubmit}>
      <label htmlFor="vu-hub-code">Personal member code</label>
      <div className="vu-hub-code-field">
        <input id="vu-hub-code" ref={input} name="code" type={showCode ? 'text' : 'password'} autoCapitalize="none"
          autoComplete="current-password" spellCheck={false} required maxLength={64} />
        <button type="button" className="vu-hub-secondary" aria-controls="vu-hub-code" onClick={() => {
          setShowCode(value => !value);
          input.current?.focus();
        }}>{showCode ? 'Hide' : 'Show'}</button>
      </div>
      <label className="vu-hub-remember"><input type="checkbox" name="remember" /> Keep me signed in on this device</label>
      <button className="vu-hub-button" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
      <p className="vu-hub-note">Need a code? Ask a Vocal U officer.</p>
    </form>
  </section>;
}

function Overview({ hub, signIn }: { hub: HubState | null; signIn: ReactNode }) {
  const upcoming = Date.now() < Date.parse(showcase.endDate);
  return <div className={`vu-hub-overview ${hub ? 'is-member' : 'is-guest'}`}>
    <section className="vu-hub-card vu-hub-links" aria-labelledby="vu-hub-links-label">
      <div className="vu-hub-section-heading">
        <h2 id="vu-hub-links-label">Quick links</h2>
      </div>
      <ul className="vu-hub-link-list">
        <li><Link to="/rehearsal">
          <div className="vu-hub-icon"><Headphones size={21} /></div>
          <div><strong>Rehearsal room</strong><span>Practice tracks and sheet music</span></div>
          <ChevronRight size={19} aria-hidden="true" />
        </Link></li>
        <li><Link to={votingPath}>
          <div className="vu-hub-icon"><Vote size={21} /></div>
          <div><strong>Song voting</strong><span>{hub?.round ? phaseLabel[hub.round.phase] : 'Suggest songs and cast your ballot'}</span></div>
          <ChevronRight size={19} aria-hidden="true" />
        </Link></li>
        {hub?.resources.map(resource => {
          const url = httpsLink(resource.url);
          return url && <li key={resource.id}><a href={url} target="_blank" rel="noreferrer">
            <div className="vu-hub-icon"><Link2 size={21} /></div>
            <div><strong>{resource.label}<span className="sr-only"> (opens in a new tab)</span></strong>
              {resource.detail && <span>{resource.detail}</span>}</div>
            <ExternalLink size={17} aria-hidden="true" />
          </a></li>;
        })}
      </ul>
    </section>
    {signIn}
    <section className="vu-hub-event" aria-labelledby="vu-hub-event-heading">
      <div className="vu-hub-icon"><CalendarDays size={21} /></div>
      <div>
        <h2 id="vu-hub-event-heading">{upcoming ? 'Next show' : 'Events'}</h2>
        {upcoming && <p><strong>{showcase.title}</strong><br />{showcase.dateLabel} · {showcase.display_time}<br />{showcase.location}</p>}
      </div>
      <Link className="vu-hub-secondary" to={upcoming ? showcase.path : '/events'}>{upcoming ? 'Show details' : 'View events'}</Link>
    </section>
  </div>;
}

export function MemberHub() {
  const [query] = useSearchParams();
  const [code, setCode] = useState(storedCode);
  const [hub, setHub] = useState<HubState | null>(null);
  const [selected, setSelected] = useState('');
  const [archiveRound, setArchiveRound] = useState<Round | null>(null);
  const [busy, setBusy] = useState(Boolean(code));
  const [error, setError] = useState('');
  const working = useRef(false);
  const view = query.get('view') === 'voting' ? 'voting'
    : query.get('view') === 'officers' && hub?.member.role === 'officer' ? 'officers' : 'overview';

  function handleError(problem: unknown) {
    if (problem instanceof HubError && problem.code === 'PT401') {
      setCode('');
      saveCode('', false);
      setHub(null);
      setSelected('');
      setArchiveRound(null);
    }
    setError(problem instanceof HubError ? problem.message : 'Couldn’t reach the member hub. Try again.');
  }

  useEffect(() => {
    const remembered = storedCode();
    if (!remembered) return;
    let cancelled = false;
    working.current = true;
    readHub(remembered).then(next => {
      if (!cancelled) setHub(next);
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

  async function signIn(value: string, remember: boolean) {
    if (!begin()) return;
    try {
      if (!/^[0-9a-f]{32}$/.test(value)) {
        setError('Enter the 32-character code from your Vocal U officer.');
        return;
      }
      const next = await readHub(value);
      setHub(next);
      setCode(value);
      saveCode(value, remember);
    } catch (problem) { handleError(problem); }
    finally { finish(); }
  }

  function signOut() {
    saveCode('', false);
    setCode('');
    setHub(null);
    setSelected('');
    setArchiveRound(null);
    setError('');
  }

  async function refresh() {
    if (!begin()) return;
    try {
      const next = await readHub(code);
      if (selected) setArchiveRound((await readHub(code, selected)).round);
      setHub(next);
    } catch (problem) { handleError(problem); }
    finally { finish(); }
  }

  async function selectRound(id: string) {
    if (!begin()) return;
    try {
      setArchiveRound(id ? (await readHub(code, id)).round : null);
      setSelected(id);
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
    : <SignIn busy={busy} submit={signIn} />);

  return <div className="vu-hub">
    <Seo title="Member Hub | Vocal U" description={hubDescription} path="/s" noindex />
    <header className="vu-hub-top">
      <div className="vu-hub-container">
        <Link to="/s" aria-label="Vocal U member hub"><img src={logo} alt="" /></Link>
        <Link className="vu-hub-website" to="/">Vocal U website <ExternalLink size={15} aria-hidden="true" /></Link>
      </div>
    </header>
    <div className="vu-hub-container vu-hub-body">
      <section className="vu-hub-hero" aria-labelledby="vu-hub-heading">
        <div className="vu-hub-hero-copy">
          <h1 id="vu-hub-heading">Member Hub</h1>
          <p>{hubDescription.replace(' for Vocal U', '')}</p>
        </div>
        <div className="vu-hub-hero-photo">
          <img src={performance} alt="Vocal U performing at ICCA" width="1500" height="1000" />
        </div>
      </section>
      <div className="vu-hub-toolbar">
        <nav aria-label="Member hub">
          <Link to="/s" aria-current={view === 'overview' ? 'page' : undefined}><House size={17} /> Overview</Link>
          <Link to={votingPath} aria-current={view === 'voting' ? 'page' : undefined}><Vote size={17} /> Song voting</Link>
          {hub?.member.role === 'officer' && <Link to="/s?view=officers" aria-current={view === 'officers' ? 'page' : undefined}>
            <ClipboardList size={17} /> Officers
          </Link>}
        </nav>
        {hub && <div className="vu-hub-account">
          <span>{hub.member.name}</span>
          <button type="button" className="vu-hub-secondary" onClick={() => void refresh()} disabled={busy}>
            <RefreshCw size={16} /> Refresh
          </button>
          <button type="button" className="vu-hub-secondary" onClick={signOut} disabled={busy}>Sign out</button>
        </div>}
      </div>
      {error && <div className="vu-hub-banner" role="alert">{error}</div>}
      {view === 'overview' && <Overview hub={hub} signIn={signInPanel} />}
      {view === 'voting' && (hub ? <Voting hub={hub} round={selected ? archiveRound : hub.round} selected={selected}
        select={id => void selectRound(id)} run={run} busy={busy} /> : signInPanel)}
      {hub && view === 'officers' && <Officers hub={hub} run={run} busy={busy} />}
    </div>
  </div>;
}
