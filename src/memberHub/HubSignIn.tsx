import { useEffect, useState, type FormEvent } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { Link } from 'react-router-dom';
import { readRoster, type RosterEntry } from './api';
import { getLocalHubEvents } from './upcomingEvents';
import { isListedEventUpcoming } from '../utils/eventDate';
import groupPhoto from '../assets/group-photo.webp';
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
        <option value="">Choose your name</option>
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
          {show ? <EyeOff size={18} strokeWidth={1.5} /> : <Eye size={18} strokeWidth={1.5} />}
        </button>
      </div>
      {member && !member.claimed && <p className="vu-hub-note">Use at least 8 characters</p>}
    </div>
    {member && !member.claimed && member.requiresSetup && <label key={id + '-setup'}>Officer setup code
      <input name="setup" type="password" autoComplete="off" maxLength={32} required />
    </label>}
    <button className="vu-hub-button vu-hub-full" disabled={!member || busy || loading}>
      {busy ? 'Signing in…' : member && !member.claimed ? 'Set password' : 'Sign in'}
    </button>
    <p className="vu-hub-note">Ask an officer for roster or password help.</p>
  </form>;
}

export default function HubSignIn({ busy, submit, remembered, retrySession, signOut, forRehearsal, error }: {
  busy: boolean; submit: (member: RosterEntry, password: string, setup: string) => Promise<boolean>;
  remembered: boolean; retrySession: () => Promise<void>; signOut: () => void; forRehearsal: boolean; error: string;
}) {
  const next = getLocalHubEvents().find(event => isListedEventUpcoming(event.slug, new Date(event.timestamp)));
  return <><img className="vh-entry-photo" src={groupPhoto} width={1400} height={880} alt="Members of Vocal U" />
  <section className="vh-credentials">
    <Link className="vh-site" to="/" aria-label="Vocal U website">Vocal U A Cappella</Link>
    <h1>{forRehearsal ? 'Practice room' : 'Member Hub'}</h1>
    {error && <div className="vu-hub-banner" role="alert">{error}</div>}
    {remembered ? <div className="vu-hub-actions">
      <button className="vu-hub-button" onClick={() => void retrySession()}>Retry</button>
      <button className="vu-hub-secondary" onClick={signOut}>Sign out</button>
    </div> : <MemberForm busy={busy} submit={submit} />}
    <div className="vh-guest-links">
      <Link to="/alumni/all-for-us">Try the practice room</Link>
      <Link to={next?.path ?? '/events'}>
        {next ? next.title + ' · ' + next.dateLabel : 'Public events'}</Link>
    </div>
  </section></>;
}
