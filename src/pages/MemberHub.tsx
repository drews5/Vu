import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import {
  ArrowRight, Bookmark, CalendarDays, CalendarPlus, ChevronDown, Clock, Download,
  ExternalLink, FolderOpen, LayoutGrid, LockKeyhole, LogOut, MapPin, Mic2,
  Music2, Play, RefreshCw, Repeat2, ShieldCheck, Star, UserCheck, Vote,
} from 'lucide-react';
import { Link, Navigate, useLocation, useSearchParams } from 'react-router-dom';
import { Seo } from '../components/Seo';
import showcase from '../data/currentShowcase.json';
import { fetchSongs, type Song } from '../rehearsal/catalog';
import { defaultPartForMember } from '../rehearsal/memberPart';
import {
  downloadRehearsalIcs, nextTargetRehearsal, normalizeBookmarks,
  parseRehearsalTargets, rehearsalGoogleCalendarUrl, targetPracticeUrl,
} from '../rehearsal/targets';
import { getGoogleCalendarUrl, parseEventDate } from '../utils/eventDate';
import {
  HubError, endSession, httpsLink, passwordSignIn, readHub, readPracticeData,
  readRehearsals, readRoster, resetPassword, setMemberView, writeHub,
  type HubState, type PracticeData, type Rehearsal, type RosterEntry, type RunAction,
} from '../memberHub/api';
import { readMemberSession, saveMemberSession } from '../memberHub/session';
import { centralDate, Rehearsals } from '../memberHub/Rehearsals';
import { HubDemos } from '../memberHub/Demos';
import { Officers } from '../memberHub/Officers';
import { LiveVoting } from '../memberHub/LiveVoting';
import { FormBannerEditor, OpenForms } from '../memberHub/FormBanners';
import '../styles/member-hub.css';

const hubDescription = 'Practice tracks, rehearsal schedule, song voting, and member links for Vocal U.';
const votingPath = '/s?view=voting';
const dateChipMonthFmt = new Intl.DateTimeFormat('en-US', { month: 'short', timeZone: 'UTC' });
const dateChipDayFmt = new Intl.DateTimeFormat('en-US', { day: 'numeric', timeZone: 'UTC' });
const dateFullFmt = new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });

function memberInitials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return 'VU';
  return parts.length === 1 ? parts[0].slice(0, 2).toUpperCase() : (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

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

  return (
    <section className="vu-hub-card vu-hub-signin" aria-labelledby="vu-hub-signin-label">
      <div className="vu-hub-signin-head">
        <span className="vu-hub-icon-badge" aria-hidden="true"><LockKeyhole size={20} /></span>
        <div>
          <h2 id="vu-hub-signin-label">{forRehearsal ? 'Sign in to rehearse' : 'Member sign in'}</h2>
          <p className="vu-hub-note">
            {forRehearsal
              ? 'Unlock Rehearsal Room part tracks, synced scores, and your bookmarks.'
              : 'Pick your name to open practice tracks, schedule targets, and voting.'}
          </p>
        </div>
      </div>

      {error ? (
        <div className="vu-hub-retry-box">
          <p className="vu-hub-error" role="alert">{error}</p>
          <button type="button" className="vu-hub-secondary" onClick={() => void load()}>Retry</button>
        </div>
      ) : (
        <form className="vu-hub-form" onSubmit={onSubmit}>
          <label>Your name
            <select required value={id} onChange={event => setId(event.target.value)} disabled={loading || busy} autoComplete="username">
              <option value="">{loading ? 'Loading roster…' : 'Choose your name'}</option>
              {members.map(entry => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
            </select>
          </label>
          {member && (
            <div className="vu-hub-form" key={member.id}>
              <label>{member.claimed ? 'Password' : 'Create a password'}
                <input name="password" type="password" minLength={8} maxLength={72} required
                  autoComplete={member.claimed ? 'current-password' : 'new-password'} />
              </label>
              {!member.claimed && <p className="vu-hub-note">Use at least 8 characters.</p>}
              {!member.claimed && member.requiresSetup && (
                <label>Officer setup code
                  <input name="setup" type="password" autoComplete="off" maxLength={32} required />
                </label>
              )}
              <button className="vu-hub-button vu-hub-full" disabled={busy}>
                {busy ? 'Signing in…' : member.claimed ? 'Sign in' : 'Set password'}
              </button>
            </div>
          )}
          <p className="vu-hub-note">Missing from the list or forgot your password? Ask an officer.</p>
        </form>
      )}

      <div className="vu-hub-signin-foot">
        <Link className="vu-hub-secondary vu-hub-full" to="/alumni/all-for-us">
          <Music2 size={15} aria-hidden="true" /> Try Alumni Sample (All For Us)
        </Link>
      </div>
    </section>
  );
}

function GuestSchedulePreview() {
  const upcomingShow = Date.now() < Date.parse(showcase.endDate);
  const showCalendarUrl = upcomingShow
    ? getGoogleCalendarUrl({
      title: showcase.title,
      start: parseEventDate(showcase.date, showcase.display_time),
      description: showcase.description,
      location: `${showcase.location} ${showcase.address}`,
    })
    : '';

  return (
    <div className="vu-hub-guest-side">
      <section className="vu-hub-card">
        <div className="vu-hub-section-heading">
          <h2>Weekly rehearsals</h2>
          <span className="vu-hub-pill-muted">Central Time</span>
        </div>
        <div className="vu-hub-regular-chips">
          <div className="vu-hub-regular-chip">
            <strong>Sunday</strong>
            <span>6–8 PM · Ferguson 105</span>
          </div>
          <div className="vu-hub-regular-chip">
            <strong>Wednesday</strong>
            <span>7–9 PM · Ferguson 123</span>
          </div>
        </div>
        <p className="vu-hub-note vu-hub-top-gap">Sign in to see measure targets, direct track links, dress rehearsals, and calendar exports.</p>
      </section>

      <section className="vu-hub-event" aria-labelledby="vu-hub-event-heading">
        <div>
          <span className="vu-hub-eyebrow">{upcomingShow ? 'Next showcase' : 'Events'}</span>
          <h2 id="vu-hub-event-heading">{upcomingShow ? showcase.title : 'Vocal U Events'}</h2>
          {upcomingShow && (
            <p className="vu-hub-event-meta">
              <span><CalendarDays size={14} aria-hidden="true" /> {showcase.dateLabel} · {showcase.display_time}</span>
              <span><MapPin size={14} aria-hidden="true" /> {showcase.location}</span>
            </p>
          )}
        </div>
        <div className="vu-hub-actions">
          <Link className="vu-hub-secondary" to={upcomingShow ? showcase.path : '/events'}>
            {upcomingShow ? 'Show details' : 'View events'}
          </Link>
          {upcomingShow && (
            <a className="vu-hub-secondary" href={showCalendarUrl} target="_blank" rel="noreferrer">
              <CalendarPlus size={15} aria-hidden="true" /> Add to calendar
            </a>
          )}
        </div>
      </section>
    </div>
  );
}

function Overview({
  hub, signIn, songs, rehearsals, practice, memberView, toggleMemberView, busy,
}: {
  hub: HubState | null;
  signIn: ReactNode;
  songs: Song[];
  rehearsals: Rehearsal[];
  practice: PracticeData | null;
  memberView: boolean;
  toggleMemberView: () => void;
  busy: boolean;
}) {
  const upcomingShow = Date.now() < Date.parse(showcase.endDate);
  const today = centralDate();
  const nextRehearsal = useMemo(() => nextTargetRehearsal(rehearsals, today), [rehearsals, today]);
  const nextTargets = useMemo(() => parseRehearsalTargets(nextRehearsal, songs), [nextRehearsal, songs]);

  const savedPart = typeof practice?.settings?.part === 'string' ? practice.settings.part : '';
  const detectedPart = hub ? defaultPartForMember(hub.member.name) : undefined;
  const activePart = savedPart || detectedPart || 'Full mix';

  const lastSongId = typeof practice?.settings?.['last-song'] === 'string' ? practice.settings['last-song'] : '';
  const resumeSong = songs.find(song => song.id === lastSongId) ?? nextTargets[0]?.song ?? songs[0];

  const starredSongs = useMemo(() => {
    const settings = practice?.settings;
    if (!settings) return [];
    return songs.filter(song => settings['star:' + song.id] === true).slice(0, 4);
  }, [practice?.settings, songs]);

  const bookmarkCountForResume = useMemo(() => {
    if (!resumeSong || !practice?.settings) return 0;
    return normalizeBookmarks(practice.settings['bookmarks:' + resumeSong.id]).length;
  }, [practice?.settings, resumeSong]);

  const remainingTargetLines = useMemo(() => {
    if (!nextRehearsal?.targets) return '';
    return nextRehearsal.targets.trim();
  }, [nextRehearsal?.targets]);

  const showCalendarUrl = upcomingShow
    ? getGoogleCalendarUrl({
      title: showcase.title,
      start: parseEventDate(showcase.date, showcase.display_time),
      description: showcase.description,
      location: `${showcase.location} ${showcase.address}`,
    })
    : '';

  if (!hub) {
    return (
      <div className="vu-hub-guest-grid">
        {signIn}
        <GuestSchedulePreview />
      </div>
    );
  }

  const firstName = hub.member.name.trim().split(/\s+/)[0] || hub.member.name;
  const quickSongs = starredSongs.length > 0 ? starredSongs : songs.slice(0, 4);
  const resumeHref = resumeSong ? `/rehearsal?song=${encodeURIComponent(resumeSong.id)}` : '/rehearsal';

  return (
    <div className="vu-hub-dashboard">
      <section className="vu-hub-welcome" aria-labelledby="vu-hub-greeting">
        <div className="vu-hub-welcome-copy">
          <h1 id="vu-hub-greeting">Welcome back, {firstName}</h1>
          <div className="vu-hub-welcome-meta">
            <span className="vu-hub-part-tag"><Mic2 size={13} aria-hidden="true" /> {activePart}</span>
            {memberView && (
              <button type="button" className="vu-hub-preview-chip" disabled={busy} onClick={toggleMemberView}>
                Member preview on · Exit
              </button>
            )}
          </div>
        </div>
        <Link to={resumeHref} className="vu-hub-button vu-hub-welcome-cta">
          <Play size={16} aria-hidden="true" />
          {resumeSong ? `Practice ${resumeSong.title}` : 'Open Rehearsal Room'}
        </Link>
      </section>

      <div className="vu-hub-dashboard-grid">
        <section className="vu-hub-card vu-hub-spotlight" aria-labelledby="vu-next-rehearsal-heading">
          <div className="vu-hub-card-head">
            <div>
              <span className="vu-hub-eyebrow">Up next</span>
              <h2 id="vu-next-rehearsal-heading">Next rehearsal</h2>
            </div>
            <Link to="/s?view=rehearsals" className="vu-hub-inline-link">
              Full calendar <ArrowRight size={14} aria-hidden="true" />
            </Link>
          </div>

          {nextRehearsal ? (
            <div className="vu-hub-rehearsal-spotlight">
              <div className="vu-hub-date-header">
                <div className="vu-hub-date-badge" aria-hidden="true">
                  <span>{dateChipMonthFmt.format(new Date(nextRehearsal.day + 'T00:00:00Z'))}</span>
                  <strong>{dateChipDayFmt.format(new Date(nextRehearsal.day + 'T00:00:00Z'))}</strong>
                </div>
                <div className="vu-hub-date-info">
                  <strong>
                    <time dateTime={nextRehearsal.day}>{dateFullFmt.format(new Date(nextRehearsal.day + 'T00:00:00Z'))}</time>
                  </strong>
                  <p className="vu-hub-note">
                    <Clock size={13} aria-hidden="true" /> {nextRehearsal.time || 'Evening'}
                    {nextRehearsal.room && <> · <MapPin size={13} aria-hidden="true" /> {nextRehearsal.room}</>}
                  </p>
                </div>
              </div>

              {nextTargets.length > 0 && (
                <div className="vu-hub-target-group" aria-label="Rehearsal target songs">
                  <span className="vu-hub-sublabel">Jump straight into Rehearsal Room</span>
                  <div className="vu-hub-target-chips">
                    {nextTargets.map(target => (
                      <div className="vu-hub-target-chip" key={target.id}>
                        <Link className="vu-hub-target-main" to={targetPracticeUrl(target, false)}>
                          <Music2 size={14} aria-hidden="true" />
                          <span><strong>{target.songLabel}</strong> <small>{target.label}</small></span>
                        </Link>
                        <Link
                          className="vu-hub-target-loop"
                          to={targetPracticeUrl(target, true)}
                          title={`Loop ${target.songLabel} (${target.label})`}
                          aria-label={`Loop ${target.songLabel} ${target.label}`}
                        >
                          <Repeat2 size={14} aria-hidden="true" />
                        </Link>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {remainingTargetLines && (
                <p className="vu-hub-targets-preview">{remainingTargetLines}</p>
              )}

              <div className="vu-hub-card-actions">
                <a className="vu-hub-secondary" href={rehearsalGoogleCalendarUrl(nextRehearsal)} target="_blank" rel="noreferrer">
                  <CalendarPlus size={15} aria-hidden="true" /> Google Calendar
                </a>
                <button type="button" className="vu-hub-secondary" onClick={() => downloadRehearsalIcs(nextRehearsal)}>
                  <Download size={15} aria-hidden="true" /> Save .ics
                </button>
              </div>
            </div>
          ) : (
            <div className="vu-hub-rehearsal-fallback">
              <div className="vu-hub-regular-chips">
                <div className="vu-hub-regular-chip"><strong>Sunday</strong><span>6–8 PM · Ferguson 105</span></div>
                <div className="vu-hub-regular-chip"><strong>Wednesday</strong><span>7–9 PM · Ferguson 123</span></div>
              </div>
              <p className="vu-hub-note vu-hub-top-gap">No special rehearsal dates posted yet.</p>
            </div>
          )}
        </section>

        <section className="vu-hub-card vu-hub-practice-card" aria-labelledby="vu-practice-heading">
          <div className="vu-hub-card-head">
            <div>
              <span className="vu-hub-eyebrow">Rehearsal Room</span>
              <h2 id="vu-practice-heading">Your music</h2>
            </div>
            <Link to="/rehearsal" className="vu-hub-inline-link">
              All songs <ArrowRight size={14} aria-hidden="true" />
            </Link>
          </div>

          <Link to={resumeHref} className="vu-hub-resume-card">
            <span className="vu-hub-resume-icon" aria-hidden="true"><Play size={18} /></span>
            <div className="vu-hub-resume-copy">
              <span className="vu-hub-sublabel">{lastSongId ? 'Continue practicing' : 'Start practicing'}</span>
              <strong>{resumeSong ? resumeSong.title : 'Open song library'}</strong>
              <small>
                {activePart}
                {bookmarkCountForResume > 0 && <> · <Bookmark size={12} aria-hidden="true" /> {bookmarkCountForResume} saved</>}
              </small>
            </div>
            <ArrowRight size={16} aria-hidden="true" />
          </Link>

          {quickSongs.length > 0 && (
            <div className="vu-hub-quick-songs">
              <span className="vu-hub-sublabel">
                {starredSongs.length > 0 ? <><Star size={12} aria-hidden="true" /> Starred songs</> : 'Current library'}
              </span>
              <div className="vu-hub-song-pills">
                {quickSongs.map(song => (
                  <Link key={song.id} to={`/rehearsal?song=${encodeURIComponent(song.id)}`} className="vu-hub-song-pill">
                    <Music2 size={13} aria-hidden="true" />
                    <span>{song.title}</span>
                  </Link>
                ))}
              </div>
            </div>
          )}
        </section>

        <section className="vu-hub-event" aria-labelledby="vu-hub-event-heading">
          <div>
            <span className="vu-hub-eyebrow">{upcomingShow ? 'Next showcase' : 'Events'}</span>
            <h2 id="vu-hub-event-heading">{upcomingShow ? showcase.title : 'Upcoming performances'}</h2>
            {upcomingShow && (
              <p className="vu-hub-event-meta">
                <span><CalendarDays size={14} aria-hidden="true" /> {showcase.dateLabel} · {showcase.display_time}</span>
                <span><MapPin size={14} aria-hidden="true" /> {showcase.location}</span>
              </p>
            )}
          </div>
          <div className="vu-hub-actions">
            <Link className="vu-hub-secondary" to={upcomingShow ? showcase.path : '/events'}>
              {upcomingShow ? 'Show details' : 'View events'}
            </Link>
            {upcomingShow && (
              <a className="vu-hub-secondary" href={showCalendarUrl} target="_blank" rel="noreferrer">
                <CalendarPlus size={15} aria-hidden="true" /> Add to calendar
              </a>
            )}
          </div>
        </section>

        <section className="vu-hub-card vu-hub-links" aria-labelledby="vu-hub-links-label">
          <div className="vu-hub-card-head">
            <div>
              <span className="vu-hub-eyebrow">Resources</span>
              <h2 id="vu-hub-links-label">Quick links</h2>
            </div>
          </div>
          <ul className="vu-hub-link-list">
            <li>
              <a href="https://drive.google.com/drive/folders/1whktwFavjbr8B3g6mcBTUxl_olFeNT3x" target="_blank" rel="noreferrer">
                <span className="vu-hub-link-icon" aria-hidden="true"><FolderOpen size={17} /></span>
                <div><strong>Vocal U Drive</strong><span>Sheet music PDFs, forms & shared folders</span></div>
                <ExternalLink size={15} className="vu-hub-ext" aria-hidden="true" />
              </a>
            </li>
            {hub.resources.map(resource => {
              const url = httpsLink(resource.url);
              return url && (
                <li key={resource.id}>
                  <a href={url} target="_blank" rel="noreferrer">
                    <span className="vu-hub-link-icon" aria-hidden="true"><ExternalLink size={16} /></span>
                    <div><strong>{resource.label}</strong>{resource.detail && <span>{resource.detail}</span>}</div>
                    <ExternalLink size={15} className="vu-hub-ext" aria-hidden="true" />
                  </a>
                </li>
              );
            })}
          </ul>
        </section>
      </div>
    </div>
  );
}

export function MemberHub() {
  const [query] = useSearchParams();
  const { state } = useLocation();
  const rehearsalSearch = state?.rehearsalSearch;
  const forRehearsal = typeof rehearsalSearch === 'string' && (rehearsalSearch === '' || rehearsalSearch.startsWith('?'));
  const [code, setCode] = useState(readMemberSession);
  const [hub, setHub] = useState<HubState | null>(null);
  const [songs, setSongs] = useState<Song[]>([]);
  const [rehearsals, setRehearsals] = useState<Rehearsal[] | null>(null);
  const [practice, setPractice] = useState<PracticeData | null>(null);
  const [busy, setBusy] = useState(Boolean(code));
  const [error, setError] = useState('');
  const [accountOpen, setAccountOpen] = useState(false);
  const working = useRef(false);
  const accountMenu = useRef<HTMLDivElement>(null);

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
      setRehearsals(null);
      setPractice(null);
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

  // Load companion practice & schedule data smoothly once signed in
  useEffect(() => {
    if (!hub || !code) return;
    const controller = new AbortController();
    let active = true;
    fetchSongs(controller.signal).then(result => {
      if (active) setSongs(result);
    }).catch(() => {});
    readRehearsals(code).then(result => {
      if (active) setRehearsals(result);
    }).catch(() => {});
    readPracticeData(code).then(result => {
      if (active) setPractice(result);
    }).catch(() => {});
    return () => {
      active = false;
      controller.abort();
    };
  }, [hub, code]);

  // Dismiss account popover on outside tap or Escape
  useEffect(() => {
    if (!accountOpen) return;
    function onPointer(event: MouseEvent) {
      if (accountMenu.current && !accountMenu.current.contains(event.target as Node)) setAccountOpen(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape') setAccountOpen(false);
    }
    window.addEventListener('mousedown', onPointer);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onPointer);
      window.removeEventListener('keydown', onKey);
    };
  }, [accountOpen]);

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
    setAccountOpen(false);
    void endSession(code).catch(() => {});
    saveMemberSession('');
    setCode('');
    setHub(null);
    setRehearsals(null);
    setPractice(null);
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
      const [nextRehearsals, nextPractice] = await Promise.all([
        readRehearsals(code).catch(() => null),
        readPracticeData(code).catch(() => null),
      ]);
      if (nextRehearsals) setRehearsals(nextRehearsals);
      if (nextPractice) setPractice(nextPractice);
      setAccountOpen(false);
    } catch (problem) { handleError(problem); }
    finally { finish(); }
  }

  async function toggleMemberView() {
    if (!hub || !begin()) return;
    try {
      const enabled = !memberView;
      await setMemberView(code, enabled);
      setHub(current => current && ({ ...current, member: { ...current.member, memberView: enabled } }));
      setAccountOpen(false);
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
      <p>Couldn’t load your session.</p>
      <div className="vu-hub-actions">
        <button className="vu-hub-button" onClick={() => void refresh()}>Retry</button>
        <button className="vu-hub-secondary" onClick={signOut}>Sign out</button>
      </div>
    </div> : <SignIn busy={busy} submit={signIn} forRehearsal={forRehearsal} />);

  if (forRehearsal && hub) {
    return <Navigate to={{ pathname: '/rehearsal', search: rehearsalSearch }} replace />;
  }

  const detectedPart = hub
    ? (typeof practice?.settings?.part === 'string' && practice.settings.part) || defaultPartForMember(hub.member.name) || ''
    : '';
  const firstName = hub ? (hub.member.name.trim().split(/\s+/)[0] || hub.member.name) : '';

  return (
    <div className="vu-hub" data-signed-in={Boolean(hub)}>
      <Seo title="Member Hub | Vocal U" description={hubDescription} path="/s" image={null} noindex />

      <header className="vu-hub-top">
        <div className="vu-hub-top-inner">
          <div className="vu-hub-top-left">
            <Link className="vu-hub-brand" to="/s" aria-label="Vocal U member hub">
              <img src="/favicon.png" width={30} height={30} alt="Vocal U" />
              <span>Member Hub</span>
            </Link>
          </div>

          {hub && (
            <nav className="vu-hub-desktop-nav" aria-label="Member hub">
              <Link to="/s" aria-current={view === 'overview' ? 'page' : undefined}>Overview</Link>
              <Link to="/s?view=rehearsals" aria-current={view === 'rehearsals' ? 'page' : undefined}>Schedule</Link>
              <Link to={votingPath} aria-current={view === 'voting' ? 'page' : undefined}>Song voting</Link>
              {officer && <Link to="/s?view=officers" aria-current={view === 'officers' ? 'page' : undefined}>Officers</Link>}
              {officer && <Link to="/s?view=demos" aria-current={view === 'demos' ? 'page' : undefined}>Demos</Link>}
              <Link to="/rehearsal" className="vu-hub-nav-rehearse">
                <Music2 size={14} aria-hidden="true" /> Rehearsal Room
              </Link>
            </nav>
          )}

          <div className="vu-hub-top-right">
            <Link className="vu-hub-ghost" to="/" aria-label="Vocal U website" title="Vocal U website">
              <ExternalLink size={14} aria-hidden="true" /> <span>Public site</span>
            </Link>
            {hub && (
              <div className="vu-account-wrap" ref={accountMenu}>
                <button
                  type="button"
                  className="vu-account-pill"
                  aria-expanded={accountOpen}
                  aria-haspopup="menu"
                  onClick={() => setAccountOpen(open => !open)}
                >
                  <span className="vu-account-avatar" aria-hidden="true">{memberInitials(hub.member.name)}</span>
                  <span className="vu-account-name">{firstName}</span>
                  {detectedPart && <span className="vu-account-part">{detectedPart}</span>}
                  <ChevronDown size={14} aria-hidden="true" />
                </button>
                {accountOpen && (
                  <div className="vu-account-popover" role="menu">
                    <div className="vu-account-info">
                      <strong>{hub.member.name}</strong>
                      <span>{staff ? 'Officer' : 'Member'}{detectedPart ? ` · ${detectedPart}` : ''}</span>
                    </div>
                    {staff && (
                      <button type="button" className="vu-account-item" role="menuitemcheckbox" aria-checked={memberView}
                        disabled={busy} onClick={() => void toggleMemberView()}>
                        <UserCheck size={15} aria-hidden="true" />
                        <span>{memberView ? 'Exit member preview' : 'Preview as member'}</span>
                      </button>
                    )}
                    <button type="button" className="vu-account-item" role="menuitem" disabled={busy} onClick={() => void refresh()}>
                      <RefreshCw size={15} aria-hidden="true" />
                      <span>Refresh hub data</span>
                    </button>
                    <button type="button" className="vu-account-item is-danger" role="menuitem" disabled={busy} onClick={signOut}>
                      <LogOut size={15} aria-hidden="true" />
                      <span>Sign out</span>
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </header>

      <main className="vu-hub-container vu-hub-body">
        {!hub && (
          <section className="vu-hub-guest-hero" aria-labelledby="vu-hub-heading">
            <h1 id="vu-hub-heading">Member Hub</h1>
            <p className="vu-hub-note">Rehearsal tracks, calendar targets, and song voting in one place.</p>
          </section>
        )}

        <OpenForms token={hub ? code : ''} />
        {error && <div className="vu-hub-banner" role="alert">{error}</div>}

        {view === 'overview' && (
          <Overview
            hub={hub}
            signIn={signInPanel}
            songs={songs}
            rehearsals={rehearsals ?? []}
            practice={practice}
            memberView={memberView}
            toggleMemberView={() => void toggleMemberView()}
            busy={busy}
          />
        )}
        {view === 'voting' && (hub ? <LiveVoting token={code} officer={officer} /> : signInPanel)}
        {view === 'rehearsals' && (
          hub ? <Rehearsals token={code} songs={songs} items={rehearsals} onItemsChange={setRehearsals} /> : signInPanel
        )}
        {hub && view === 'demos' && <HubDemos />}
        {hub && view === 'officers' && (
          <div className="vu-hub-officers">
            <section className="vu-hub-card">
              <div className="vu-hub-card-head">
                <div><h2>Officer controls</h2><p className="vu-hub-note">Manage song voting sessions, hub announcements, schedule, and roster.</p></div>
                <div className="vu-hub-actions">
                  <Link to={votingPath} className="vu-hub-button">Open voting controls</Link>
                  <Link to="/s?view=demos" className="vu-hub-secondary">Interactive demos</Link>
                </div>
              </div>
            </section>
            <FormBannerEditor token={code} />
            <Rehearsals token={code} edit songs={songs} items={rehearsals} onItemsChange={setRehearsals} />
            <Officers hub={hub} run={run} busy={busy} resetMember={resetMember} />
          </div>
        )}
      </main>

      {hub && (
        <nav className="vu-hub-mobile-nav" aria-label="Member navigation">
          <Link to="/s" aria-current={view === 'overview' ? 'page' : undefined}>
            <LayoutGrid size={19} aria-hidden="true" />
            <span>Home</span>
          </Link>
          <Link to="/s?view=rehearsals" aria-current={view === 'rehearsals' ? 'page' : undefined}>
            <CalendarDays size={19} aria-hidden="true" />
            <span>Schedule</span>
          </Link>
          <Link to="/rehearsal" className="is-rehearse">
            <Music2 size={19} aria-hidden="true" />
            <span>Rehearse</span>
          </Link>
          <Link to={votingPath} aria-current={view === 'voting' ? 'page' : undefined}>
            <Vote size={19} aria-hidden="true" />
            <span>Voting</span>
          </Link>
          {officer && (
            <Link to="/s?view=officers" aria-current={view === 'officers' || view === 'demos' ? 'page' : undefined}>
              <ShieldCheck size={19} aria-hidden="true" />
              <span>Officers</span>
            </Link>
          )}
        </nav>
      )}
    </div>
  );
}
