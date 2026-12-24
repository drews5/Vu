import { useEffect, useState, type FormEvent } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { Link } from 'react-router-dom';
import { readRoster, type RosterEntry } from './api';
import './hub-entry.css';

const lastMember = 'vu-last-member';
function readLastMember() {
  try { return localStorage.getItem(lastMember) ?? ''; } catch { return ''; }
}

type Submit = (member: RosterEntry, password: string) => Promise<boolean>;

// Pick a name, type a password, done. A name nobody has claimed yet makes the
// account with that password. After that the same two things sign in anywhere,
// and this device stays signed in.
function MemberForm({ submit, busy }: { submit: Submit; busy: boolean }) {
  const [members, setMembers] = useState<RosterEntry[]>([]);
  const [joining, setJoining] = useState(false);
  const [id, setId] = useState('');
  const [error, setError] = useState('');
  const [show, setShow] = useState(false);
  const [loading, setLoading] = useState(true);
  const list = members.filter(entry => entry.claimed !== joining);
  const member = list.find(entry => entry.id === id);

  async function load(first = false) {
    setLoading(true);
    setError('');
    try {
      const roster = await readRoster();
      setMembers(roster);
      if (first) {
        const known = roster.find(entry => entry.claimed && entry.id === readLastMember());
        setId(known?.id ?? '');
        // On a device that has never signed in, start with unclaimed names while there are any.
        setJoining(!known && roster.some(entry => !entry.claimed));
      }
    }
    catch (problem) { setError(problem instanceof Error ? problem.message : 'Couldn’t load the names.'); }
    finally { setLoading(false); }
  }
  useEffect(() => { void load(true); }, []);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!member || busy || loading) return;
    const data = new FormData(event.currentTarget);
    setShow(false);
    try { localStorage.setItem(lastMember, member.id); } catch { /* optional */ }
    const saved = await submit(member, String(data.get('password')));
    // The account can be made even if the next read fails, so check again.
    if (!saved && joining) void load();
  }

  function change(next: boolean) {
    setJoining(next);
    setId('');
    setShow(false);
  }

  if (error) return <div className="vu-hub-retry">
    <p className="vu-hub-error" role="alert">{error}</p>
    <button type="button" className="vu-hub-secondary" onClick={() => void load(true)}>Retry</button>
  </div>;

  return <form className="vu-hub-form" onSubmit={onSubmit}>
    <div className="vh-entry-tabs" role="group" aria-label="Account">
      <button type="button" aria-pressed={joining} disabled={busy || loading} onClick={() => change(true)}>First time here</button>
      <button type="button" aria-pressed={!joining} disabled={busy || loading} onClick={() => change(false)}>Sign in</button>
    </div>
    <label>Your name
      <select name="username" required value={id} disabled={loading || busy} autoComplete="username"
        onChange={event => { setId(event.target.value); setShow(false); }}>
        <option value="">{loading ? 'Loading names…' : list.length ? 'Choose your name' : 'Everyone already has an account'}</option>
        {list.map(entry => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
      </select>
    </label>
    <div className="vh-password">
      <label htmlFor="vh-password">{joining ? 'Choose a password' : 'Password'}</label>
      <div>
        <input key={String(joining)} id="vh-password" name="password" type={show ? 'text' : 'password'} minLength={8}
          maxLength={72} disabled={busy} required autoComplete={joining ? 'new-password' : 'current-password'}
          placeholder={joining ? 'At least 8 characters' : undefined} />
        <button type="button" aria-label={show ? 'Hide password' : 'Show password'} disabled={busy}
          onClick={() => setShow(value => !value)}>
          {show ? <EyeOff size={18} strokeWidth={1.5} /> : <Eye size={18} strokeWidth={1.5} />}
        </button>
      </div>
    </div>
    <button className="vu-hub-button vu-hub-full" disabled={busy || loading}>{busy ? 'Signing in…' : 'Sign in'}</button>
    <p className="vu-hub-note">{joining ? 'You’ll stay signed in on this device.' : 'Forgot your password? Ask an officer to reset it.'}</p>
  </form>;
}

export default function HubSignIn({ busy, submit, remembered, retrySession, signOut, forRehearsal, error }: {
  busy: boolean; submit: Submit;
  remembered: boolean; retrySession: () => Promise<void>; signOut: () => void; forRehearsal: boolean; error: string;
}) {
  return <section className="vh-credentials">
    <Link className="vh-site" to="/" aria-label="Vocal U website">Vocal U</Link>
    <h1>{forRehearsal ? 'Sign in to practice' : 'Member Hub'}</h1>
    {error && <div className="vu-hub-banner" role="alert">{error}</div>}
    {remembered ? <div className="vu-hub-actions">
      <button className="vu-hub-button" onClick={() => void retrySession()}>Retry</button>
      <button className="vu-hub-secondary" onClick={signOut}>Sign out</button>
    </div> : <MemberForm busy={busy} submit={submit} />}
  </section>;
}
