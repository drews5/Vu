import { useEffect, useState, type FormEvent } from 'react';
import { ArrowLeft, ArrowRight, CalendarDays, Eye, EyeOff, Headphones } from 'lucide-react';
import { Link } from 'react-router-dom';
import photo from '../assets/icca-2025.webp';
import { readRoster, type RosterEntry } from './api';
import { getLocalHubEvents } from './upcomingEvents';
import { isListedEventUpcoming } from '../utils/eventDate';
import './hub-entry.css';

function MemberForm({ submit, busy }: {
  submit: (member: RosterEntry, password: string, setup: string) => Promise<boolean>; busy: boolean;
}) {
  const [members, setMembers] = useState<RosterEntry[]>([]);
  const [id, setId] = useState('');
  const [error, setError] = useState('');
  const [show, setShow] = useState(false);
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
    if (!member || busy || loading) return;
    const data = new FormData(event.currentTarget);
    setShow(false);
    const saved = await submit(member, String(data.get('password')), String(data.get('setup') ?? ''));
    // A first-time setup can succeed even if the next account read fails.
    if (!saved && !member.claimed) void load();
  }

  if (error) return <div className="vu-hub-retry">
    <p className="vu-hub-error" role="alert">{error}</p>
    <button type="button" className="vu-hub-secondary" onClick={() => void load()}>Retry</button>
  </div>;

  return <form className="vu-hub-form" onSubmit={onSubmit}>
    <label>Your name
      <select name="username" required value={id} disabled={loading || busy} autoComplete="username"
        onChange={event => { setId(event.target.value); setShow(false); }}>
        <option value="">{loading ? 'Loading roster…' : 'Choose your name'}</option>
        {members.map(entry => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
      </select>
    </label>
    <div key={id} className="vh-password">
      <label htmlFor="vh-password">{member && !member.claimed ? 'Create a password' : 'Password'}</label>
      <div>
        <input id="vh-password" name="password" type={show ? 'text' : 'password'} minLength={8}
          maxLength={72} disabled={!member || busy} required autoComplete={member && !member.claimed ? 'new-password' : 'current-password'} />
        <button type="button" aria-label={show ? 'Hide password' : 'Show password'} disabled={!member || busy}
          onClick={() => setShow(value => !value)}>
          {show ? <EyeOff size={18} /> : <Eye size={18} />}
        </button>
      </div>
      {member && !member.claimed && <p className="vu-hub-note">Use at least 8 characters.</p>}
    </div>
    {member && !member.claimed && member.requiresSetup && <label key={id + '-setup'}>Officer setup code
      <input name="setup" type="password" autoComplete="off" maxLength={32} required />
    </label>}
    <button className="vu-hub-button vu-hub-full" disabled={!member || busy || loading}>
      {busy ? 'Signing in…' : member && !member.claimed ? 'Set password' : 'Sign in'}
      <ArrowRight size={17} aria-hidden="true" />
    </button>
    <p className="vu-hub-note">Missing from the list or forgot your password? Ask an officer.</p>
  </form>;
}

export default function HubSignIn({ busy, submit, remembered, retrySession, signOut, forRehearsal, error }: {
  busy: boolean; submit: (member: RosterEntry, password: string, setup: string) => Promise<boolean>;
  remembered: boolean; retrySession: () => Promise<void>; signOut: () => void; forRehearsal: boolean; error: string;
}) {
  const next = getLocalHubEvents().find(event => isListedEventUpcoming(event.slug, new Date(event.timestamp)));
  return <div className="vh-door">
    <div className="vh-performance">
      <img src={photo} alt="Vocal U performing at the ICCA" />
      <Link to="/"><ArrowLeft size={16} aria-hidden="true" /> Vocal U website</Link>
    </div>
    <section className="vh-credentials">
      <div className="vh-identity">
        <img src="/app-icon-192.png" width={48} height={48} alt="" />
        <span>Vocal U A Cappella</span>
      </div>
      <h1>{forRehearsal ? 'Practice room' : 'Member Hub'}</h1>
      {error && <div className="vu-hub-banner" role="alert">{error}</div>}
      {remembered ? <div className="vu-hub-actions">
        <button className="vu-hub-button" onClick={() => void retrySession()}>Retry</button>
        <button className="vu-hub-secondary" onClick={signOut}>Sign out</button>
      </div> : <MemberForm busy={busy} submit={submit} />}
      <div className="vh-guest-links">
        <Link to="/alumni/all-for-us"><Headphones size={17} aria-hidden="true" />Try the practice room</Link>
        <Link to={next?.path ?? '/events'}><CalendarDays size={17} aria-hidden="true" />
          {next ? next.title + ' · ' + next.dateLabel : 'Public events'}</Link>
      </div>
    </section>
  </div>;
}
