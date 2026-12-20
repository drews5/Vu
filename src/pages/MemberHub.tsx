import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import {
  ArrowUpRight, CalendarDays, Clock,
  FileText, Headphones, LayoutGrid, LockKeyhole, MapPin, Music2, Repeat2, Search, Star, ChevronRight,
  Pencil, ShieldCheck,
} from 'lucide-react';
import { Link, Navigate, useLocation, useSearchParams } from 'react-router-dom';
import { Seo } from '../components/Seo';
import { isStandaloneApp } from '../utils/standaloneApp';
import { isListedEventUpcoming } from '../utils/eventDate';
import { formatTime, matchesSong, resetCatalog, songPracticeUrl, type Song } from '../rehearsal/catalog';
import { defaultPartForMember, isUsageStatsRole } from '../rehearsal/memberPart';
import { nextTargetRehearsal, parseRehearsalTargets, targetPracticeUrl } from '../rehearsal/targets';
import { normalizeRecentSongs } from '../rehearsal/usage';
import {
  HubError, endSession, httpsLink, linkPreview, passwordSignIn, readHub,
  readHubMdSong, readRoster, resetPassword,
  setMemberView, writeHub, type HubState, type PracticeData,
  type RecommendedSongInfo, type Rehearsal, type RosterEntry, type RunAction,
} from '../memberHub/api';
import { readMemberSession, saveMemberSession, watchSession } from '../memberHub/session';
import { useHubData } from '../memberHub/useHubData';
import { rehearsalType } from '../memberHub/rehearsalTypes';
import { mergeQuickLinks, Officers, ResourceForm, type QuickLinkEntry } from '../memberHub/Officers';
import { FormsView, OpenForms } from '../memberHub/FormBanners';
import { UsageStatsCard } from '../memberHub/UsageStatsCard';
import { AccountMenu } from '../memberHub/AccountMenu';
import { centralDate, type HubEvent } from '../memberHub/upcomingEvents';
import '../styles/member-hub.css';

const HubDemos = lazy(() => import('../memberHub/Demos').then(m => ({ default: m.HubDemos })));
const Rehearsals = lazy(() => import('../memberHub/Rehearsals').then(m => ({ default: m.Rehearsals })));

const hubDescription = 'Practice tracks, rehearsal schedule, forms, and member links for Vocal U.';
const formsPath = '/s?view=forms';
const dateChipMonthFmt = new Intl.DateTimeFormat('en-US', { month: 'short', timeZone: 'UTC' });
const dateChipDayFmt = new Intl.DateTimeFormat('en-US', { day: 'numeric', timeZone: 'UTC' });
const dateFullFmt = new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });

function summarizeRehearsalLine(item: Rehearsal): string {
  const clean = item.targets.replace(/\s+/g, ' ').trim();
  if (!clean) return 'Regular rehearsal';
  return clean.length > 68 ? `${clean.slice(0, 65)}…` : clean;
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
          <Headphones size={15} aria-hidden="true" /> Try the rehearsal sample
        </Link>
      </div>
    </section>
  );
}

function NextEventCard({ events }: { events: HubEvent[] }) {
  const upcoming = events.filter(event => isListedEventUpcoming(event.slug, new Date(event.timestamp)));
  const nextEvent = upcoming[0];
  const moreEvents = upcoming.slice(1, 4);

  return (
    <section className="vu-hub-event" aria-labelledby="vu-hub-event-heading">
      <div className="vu-hub-card-head vu-hub-event-head">
        <div>
          <h2 id="vu-hub-event-heading">{nextEvent ? 'Next event' : 'Events'}</h2>
        </div>
        <Link to="/events" className="vu-hub-inline-link">All events</Link>
      </div>

      {nextEvent ? (
        <>
          <div className="vu-hub-event-primary">
            <h3>{nextEvent.title}</h3>
            <p className="vu-hub-event-meta">
              <span><CalendarDays size={14} aria-hidden="true" /> {nextEvent.dateLabel} · {nextEvent.displayTime}</span>
              <span><MapPin size={14} aria-hidden="true" /> {nextEvent.location}</span>
            </p>
            <div className="vu-hub-actions vu-hub-top-gap">
              <Link className="vu-hub-secondary" to={nextEvent.path}>Event details</Link>
            </div>
          </div>

          {moreEvents.length > 0 && (
            <div className="vu-hub-event-upcoming">
              <span className="vu-hub-sublabel">Upcoming</span>
              <ul className="vu-hub-mini-list">
                {moreEvents.map(ev => (
                  <li key={ev.id}>
                    <Link to={ev.path}>
                      <div>
                        <strong>{ev.title}</strong>
                        <span>{ev.dateLabel} · {ev.location}</span>
                      </div>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      ) : (
        <div className="vu-hub-event-primary">
          <p className="vu-hub-note">No upcoming events posted.</p>
          <div className="vu-hub-actions vu-hub-top-gap">
            <Link className="vu-hub-secondary" to="/events">View past events</Link>
          </div>
        </div>
      )}
    </section>
  );
}

function GuestSchedulePreview({ events }: { events: HubEvent[] }) {
  return (
    <div className="vu-hub-guest-side">
      <NextEventCard events={events} />
    </div>
  );
}

function SongDirectory({ songs, practice }: { songs: Song[]; practice: PracticeData | null }) {
  const [search, setSearch] = useState('');
  const [favorites, setFavorites] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const starred = (song: Song) => practice?.settings['star:' + song.id] === true;
  const matches = songs.filter(song => (!favorites || starred(song)) && matchesSong(song, search));
  const limited = !search && !expanded && !favorites;
  return (
    <div className="vu-hub-quick-songs">
      <div className="vu-hub-filters">
        <label><Search size={16} aria-hidden="true" />
          <input type="search" aria-label="Search the song library" placeholder="Song, collection or part" value={search}
            onChange={event => setSearch(event.target.value)} />
        </label>
        <button type="button" aria-pressed={favorites} aria-label="Starred songs" title="Starred songs"
          onClick={() => setFavorites(value => !value)}><Star size={17} fill={favorites ? 'currentColor' : 'none'} /></button>
      </div>
      <nav className="vu-hub-song-pills" aria-label="Song library">
        {(limited ? matches.slice(0, 4) : matches).map(song => (
          <Link key={song.id} to={songPracticeUrl(song, songs)} className="vu-hub-song-pill">
            {starred(song) && <Star aria-label="Starred" size={13} fill="currentColor" />}
            <span>{song.title}</span>
            {songs.some(other => other.id !== song.id && other.title === song.title) && <small>{song.collection}</small>}
          </Link>
        ))}
      </nav>
      {!search && !favorites && matches.length > 4 && (
        <button type="button" aria-expanded={expanded} className="vu-hub-text-link" onClick={() => setExpanded(!expanded)}>
          {expanded ? 'Show fewer songs' : 'All ' + matches.length + ' songs'}
        </button>
      )}
      {!matches.length && <p role="status" className="vu-hub-note">
        {favorites && !search ? 'Star a song in the practice room to find it here.' : 'No matching songs.'}
        {' '}<button type="button" className="vu-hub-text-link" onClick={() => { setSearch(''); setFavorites(false); }}>Show all</button>
      </p>}
    </div>
  );
}

function Overview({
  token, hub, signIn, songs, rehearsals, practice, events, mdRecommended, loadingSongs, loadingSchedule, failed,
  onSetMdRecommended, officer, canViewStats, run, memberView, toggleMemberView, busy,
}: {
  token: string;
  hub: HubState | null;
  signIn: ReactNode;
  songs: Song[];
  loadingSongs: boolean;
  loadingSchedule: boolean;
  failed: string[];
  rehearsals: Rehearsal[];
  practice: PracticeData | null;
  events: HubEvent[];
  mdRecommended: RecommendedSongInfo | null;
  onSetMdRecommended: (songId: string) => Promise<void>;
  officer: boolean;
  canViewStats: boolean;
  run: RunAction;
  memberView: boolean;
  toggleMemberView: () => void;
  busy: boolean;
}) {
  const [editingLinks, setEditingLinks] = useState(false);
  const [editingResource, setEditingResource] = useState<QuickLinkEntry | 'new' | null>(null);
  const [pickingRecommended, setPickingRecommended] = useState(false);

  const today = centralDate();
  const nextRehearsal = useMemo(() => nextTargetRehearsal(rehearsals, today), [rehearsals, today]);
  const nextTargets = useMemo(() => parseRehearsalTargets(nextRehearsal, songs), [nextRehearsal, songs]);
  const upcomingPreview = useMemo(() => {
    return rehearsals
      .filter(item => item.day >= today && item.id !== nextRehearsal?.id)
      .sort((a, b) => a.day.localeCompare(b.day))
      .slice(0, 4);
  }, [rehearsals, today, nextRehearsal?.id]);

  const rawSavedPart = typeof practice?.settings?.part === 'string' ? practice.settings.part : '';
  const savedPart = rawSavedPart === 'Full mix' ? 'Full' : rawSavedPart;
  const detectedPart = hub ? defaultPartForMember(hub.member.name) : undefined;
  const activePart = savedPart || detectedPart || 'Full';

  const lastSongId = typeof practice?.settings?.['last-song'] === 'string' ? practice.settings['last-song'] : '';

  const recommendedSong = songs.find(song => song.id === mdRecommended?.songId);
  const recentIds = [
    lastSongId,
    ...normalizeRecentSongs(practice?.settings?.['recent-songs']),
    ...normalizeRecentSongs(practice?.settings?.['score-part:recent-songs']),
  ];
  const lastSong = recentIds.map(id => songs.find(song => song.id === id)).find(Boolean);
  const resumeSong = lastSong ?? nextTargets[0]?.song ?? recommendedSong;
  const lastTime = Number(practice?.settings?.['time:' + lastSongId]);
  const remainingTargetLines = nextRehearsal?.targets.trim();

  if (!hub) {
    return (
      <div className="vu-hub-guest-grid">
        {signIn}
        <GuestSchedulePreview events={events} />
      </div>
    );
  }

  const quickLinks = mergeQuickLinks(hub.resources);

  return (
    <div className="vu-hub-dashboard">
      <h1 className="sr-only">Member Hub</h1>
      {memberView && (
        <button type="button" className="vu-hub-preview-chip" disabled={busy} onClick={toggleMemberView}>
          Member preview on · Exit
        </button>
      )}

      <div className="vu-hub-dashboard-grid">
        <section className="vu-hub-card vu-hub-spotlight" aria-labelledby="vu-next-rehearsal-heading">
          <div className="vu-hub-card-head">
            <div>
              <h2 id="vu-next-rehearsal-heading">{nextRehearsal?.day === today ? 'Today’s rehearsal' : 'Next rehearsal'}</h2>
            </div>
            <Link className="vu-hub-inline-link" to={nextRehearsal ? '/s?view=rehearsals&day=' + nextRehearsal.day : '/s?view=rehearsals'}>
              Schedule <ChevronRight size={14} aria-hidden="true" />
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
                    <Clock size={13} aria-hidden="true" /> {nextRehearsal.time || 'Time TBD'}
                    {nextRehearsal.room && <> · <MapPin size={13} aria-hidden="true" /> {nextRehearsal.room}</>}
                  </p>
                </div>
              </div>

              {nextTargets.length > 0 && (
                <div className="vu-hub-target-chips" aria-label="Practice for this rehearsal">
                  {nextTargets.map(target => (
                    <div className="vu-hub-target-chip" key={target.id}>
                      <Link className="vu-hub-target-main" to={targetPracticeUrl(target)}>
                        <Music2 size={16} aria-hidden="true" />
                        <span><strong>{target.songLabel}</strong><small>{target.label}</small></span>
                      </Link>
                      <Link className="vu-hub-target-loop" to={targetPracticeUrl(target, true)}
                        aria-label={'Loop ' + target.songLabel + ' ' + target.label} title="Loop this section">
                        <Repeat2 size={18} aria-hidden="true" />
                      </Link>
                    </div>
                  ))}
                </div>
              )}
              {remainingTargetLines && (nextTargets.length || remainingTargetLines.length > 180 ? (
                <details className="vu-hub-notes">
                  <summary>Rehearsal notes</summary>
                  <p className="vu-hub-targets-preview">{remainingTargetLines}</p>
                </details>
              ) : <p className="vu-hub-targets-preview">{remainingTargetLines}</p>)}

              {upcomingPreview.length > 0 && (
                <details className="vu-hub-upcoming-preview">
                  <summary>Coming up</summary>
                  <ul className="vu-hub-mini-list">
                    {upcomingPreview.map(item => {
                      const kind = rehearsalType(item);
                      return (
                        <li key={item.id}>
                          <Link to={'/s?view=rehearsals&day=' + item.day}>
                            <div>
                              <strong>
                                {dateFullFmt.format(new Date(item.day + 'T00:00:00Z'))}
                                {(kind === 'Dress' || kind === 'Tentative' || kind === 'Due date') && (
                                  <span className="vu-calendar-kind" data-type={kind === 'Due date' ? 'due' : kind.toLowerCase()}>{kind}</span>
                                )}
                              </strong>
                              <span>
                                {[item.time, item.room, summarizeRehearsalLine(item)].filter(Boolean).join(' · ')}
                              </span>
                            </div>
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                </details>
              )}
            </div>
          ) : (
            <div className="vu-hub-rehearsal-fallback">
              <p className="vu-hub-note" role="status">{failed.includes('rehearsals') ? 'Schedule unavailable.' : loadingSchedule ? 'Loading schedule…' : 'No upcoming rehearsals posted yet.'}</p>
            </div>
          )}
        </section>

        <section className="vu-hub-card vu-hub-practice-card" aria-labelledby="vu-practice-heading">
          <div className="vu-hub-card-head">
            <h2 id="vu-practice-heading">Practice room</h2>
            <Link className="vu-hub-inline-link" to="/rehearsal">Open room <ChevronRight size={14} aria-hidden="true" /></Link>
          </div>
          {resumeSong && (
            <Link to={songPracticeUrl(resumeSong, songs)} className="vu-hub-resume-card">
              <span className="vu-hub-resume-icon"><Headphones size={21} aria-hidden="true" /></span>
              <div className="vu-hub-resume-copy">
                <span className="vu-hub-sublabel">{lastSong ? 'Continue practicing' : 'Start practicing'}</span>
                <strong>{resumeSong.title}</strong>
                <small>{activePart}{lastSong && resumeSong.id === lastSongId && lastTime > 0 && Number.isFinite(lastTime) ? ' · ' + formatTime(lastTime) : ''}
                  {recommendedSong === resumeSong && ' · Director’s pick'}</small>
              </div>
              <ChevronRight size={18} aria-hidden="true" />
            </Link>
          )}
          {recommendedSong && recommendedSong !== resumeSong && (
            <Link to={songPracticeUrl(recommendedSong, songs)} className="vu-hub-md-pick-card">
              <span className="vu-hub-md-pick-icon"><Music2 size={18} aria-hidden="true" /></span>
              <div className="vu-hub-md-pick-copy">
                <span className="vu-hub-sublabel">Director’s pick</span>
                <strong>{recommendedSong.title}</strong>
              </div>
              <ChevronRight size={18} aria-hidden="true" />
            </Link>
          )}
          {officer && songs.length > 0 && (
            <div className="vu-hub-md-pick-edit">
              {!pickingRecommended ? (
                <button type="button" className="vu-hub-text-link" onClick={() => setPickingRecommended(true)}>
                  {recommendedSong ? 'Change director’s pick' : 'Choose a director’s pick'}
                </button>
              ) : (
                <select autoFocus aria-label="Choose music director pick" value={recommendedSong?.id ?? ''} disabled={busy}
                  onChange={event => {
                    setPickingRecommended(false);
                    void onSetMdRecommended(event.target.value);
                  }}
                  onBlur={() => setPickingRecommended(false)}>
                  <option value="" disabled>Choose a song</option>
                  {songs.map(song => <option key={song.id} value={song.id}>{song.title} · {song.collection}</option>)}
                </select>
              )}
            </div>
          )}
          {songs.length ? <SongDirectory songs={songs} practice={practice} /> :
            <p className="vu-hub-note" role="status">{failed.includes('songs') ? 'Library unavailable.' : loadingSongs ? 'Loading songs…' : 'No songs posted yet.'}</p>}
        </section>

        <NextEventCard events={events} />

        <section className="vu-hub-card vu-hub-links" aria-labelledby="vu-hub-links-label">
          <div className="vu-hub-card-head">
            <div>
              <h2 id="vu-hub-links-label">Quick links</h2>
            </div>
            {officer && (
              <button
                type="button"
                className="vu-hub-secondary vu-hub-compact-btn"
                onClick={() => {
                  setEditingLinks(v => !v);
                  setEditingResource(null);
                }}
              >
                <Pencil size={13} aria-hidden="true" /> {editingLinks ? 'Done' : 'Edit'}
              </button>
            )}
          </div>

          {officer && editingLinks ? (
            <div className="vu-hub-links-editor">
              <ul className="vu-hub-list">
                {quickLinks.map(resource => (
                  <li key={resource.id} className="vu-hub-review-row">
                    <span>
                      <strong>{resource.label}</strong>
                      <small>{linkPreview(resource.url)}</small>
                    </span>
                    <div className="vu-hub-actions">
                      <button type="button" className="vu-hub-secondary" disabled={busy} onClick={() => setEditingResource(resource)}>
                        Edit
                      </button>
                      {!resource.isDefault && (
                        <button
                          type="button"
                          className="vu-hub-secondary"
                          disabled={busy}
                          onClick={() => void run('removeResource', { id: resource.id }).catch(() => {})}
                        >
                          Remove
                        </button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
              {editingResource ? (
                <ResourceForm
                  key={editingResource === 'new' ? 'new' : editingResource.id}
                  resource={editingResource === 'new' ? undefined : editingResource}
                  run={run}
                  busy={busy}
                  close={() => setEditingResource(null)}
                />
              ) : (
                <button type="button" className="vu-hub-secondary vu-live-top" onClick={() => setEditingResource('new')} disabled={busy}>
                  Add link
                </button>
              )}
            </div>
          ) : (
            <ul className="vu-hub-link-list">
              {quickLinks.map(resource => {
                const url = httpsLink(resource.url);
                return url && (
                  <li key={resource.id}>
                    <a href={url} target="_blank" rel="noreferrer">
                      <div>
                        <strong>{resource.label}</strong>
                        <span>{linkPreview(url)}</span>
                      </div>
                      <ArrowUpRight size={16} className="vu-hub-ext" aria-hidden="true" />
                    </a>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {canViewStats && (
          <UsageStatsCard
            token={token}
            songs={songs}
            memberId={hub.member.id}
            memberName={hub.member.name}
            personalUsageRaw={practice?.settings?.['score-part:usage-v1']}
          />
        )}
      </div>
    </div>
  );
}

export function MemberHub() {
  const [query] = useSearchParams();
  const { state } = useLocation();
  const rehearsalSearch = state?.rehearsalSearch;
  const forRehearsal = typeof rehearsalSearch === 'string' && (rehearsalSearch === '' || rehearsalSearch.startsWith('?'));
  const rehearsalAppSignIn = forRehearsal && isStandaloneApp();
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
      saveMemberSession('');
      setHub(null);
      resetCatalog();
    }
    setError(problem instanceof HubError ? problem.message : 'Couldn’t reach the Member Hub. Try again.');
  }, []);

  const {
    songs, rehearsals, practice, events, recommended: mdRecommended, setMdRecommended,
    setRehearsals, loadingSongs, failed, failedLabels, retryData, invalidateAccount,
  } = useHubData(hub && !forRehearsal ? code : '', forRehearsal ? 'signin' : view, working, setHub, handleError);
  useEffect(() => watchSession(code), [code]);
  useEffect(() => { window.scrollTo(0, 0); }, [view]);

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
      try { setHub(await readHub(code)); }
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

  const signInPanel = !hub && (busy && Boolean(code)
    ? <div className="vu-hub-card vu-hub-signin" role="status">Checking member access…</div>
    : code ? <div className="vu-hub-card vu-hub-signin">
      <p>Couldn’t load your session.</p>
      <div className="vu-hub-actions">
        <button className="vu-hub-button" onClick={() => void retrySession()}>Retry</button>
        <button className="vu-hub-secondary" onClick={signOut}>Sign out</button>
      </div>
    </div> : <SignIn busy={busy} submit={signIn} forRehearsal={forRehearsal} />);

  if (forRehearsal && hub) {
    return <Navigate to={{ pathname: '/rehearsal', search: rehearsalSearch }} replace />;
  }

  if (rehearsalAppSignIn) {
    return (
      <div className="vu-hub vu-hub-rehearsal-signin">
        <Seo title="Practice | Vocal U" description="Member sign-in for Vocal U Practice." path="/s" image={null} noindex />
        <div className="vu-hub-container">
          <div className="vu-hub-guest-hero">
            <img src="/favicon.png" width={40} height={40} alt="Vocal U" />
            <h1>Practice</h1>
          </div>
          {error && <div className="vu-hub-banner" role="alert">{error}</div>}
          {signInPanel}
        </div>
      </div>
    );
  }

  const rawSavedPart = hub && typeof practice?.settings?.part === 'string' ? practice.settings.part : '';
  const detectedPart = hub
    ? (rawSavedPart === 'Full mix' ? 'Full' : rawSavedPart) || defaultPartForMember(hub.member.name) || ''
    : '';

  return (
    <div className="vu-hub" data-signed-in={Boolean(hub)}>
      <Seo title="Member Hub | Vocal U" description={hubDescription} path="/s" image={null} noindex />

      <header className="vu-hub-top">
        <div className="vu-hub-top-inner">
          <div className="vu-hub-top-left">
            <Link className="vu-hub-brand" to="/s" aria-label="Vocal U Member Hub">
              <img src="/favicon.png" width={30} height={30} alt="Vocal U" />
              <span>Member Hub</span>
            </Link>
          </div>

          {hub && (
            <nav className="vu-hub-desktop-nav" aria-label="Member Hub">
              <Link to="/s" aria-current={view === 'overview' ? 'page' : undefined}>Overview</Link>
              <Link to="/s?view=rehearsals" aria-current={view === 'rehearsals' ? 'page' : undefined}>Schedule</Link>
              <Link to={formsPath} aria-current={view === 'forms' ? 'page' : undefined}>Forms</Link>
              {officer && <Link to="/s?view=officers" aria-current={view === 'officers' ? 'page' : undefined}>Officers</Link>}
              {officer && <Link to="/s?view=demos" aria-current={view === 'demos' ? 'page' : undefined}>Demos</Link>}
              <Link to="/rehearsal" className="vu-hub-nav-rehearse">
                <Headphones size={14} aria-hidden="true" /> Practice
              </Link>
            </nav>
          )}

          <div className="vu-hub-top-right">
            {hub && (
              <AccountMenu
                name={hub.member.name}
                staff={staff}
                detectedPart={detectedPart}
                memberView={memberView}
                busy={busy}
                onToggleMemberView={() => void toggleMemberView()}
                onSignOut={signOut}
              />
            )}
          </div>
        </div>
      </header>

      <div className="vu-hub-container vu-hub-body">
        {!hub && (
          <section className="vu-hub-guest-hero" aria-labelledby="vu-hub-heading">
            <h1 id="vu-hub-heading">Member Hub</h1>
            <p className="vu-hub-note">Practice tracks, rehearsal schedule, and forms.</p>
          </section>
        )}

        <OpenForms token={hub ? code : ''} hidden={view === 'forms'} />
        {error && <div className="vu-hub-banner" role="alert">{error}</div>}

        {hub && failed.length > 0 && (
          <div className="vu-hub-banner vu-hub-retry" role="alert">
            Couldn’t refresh {failedLabels}.
            <button type="button" className="vu-hub-secondary" onClick={retryData}>Retry</button>
          </div>
        )}
        <Suspense fallback={<div className="vu-hub-card" role="status">Loading {view === 'rehearsals' ? 'schedule' : view}…</div>}>
        {view === 'overview' && (
          <Overview
            token={code}
            hub={hub}
            signIn={signInPanel}
            songs={songs}
            rehearsals={rehearsals ?? []}
            loadingSongs={loadingSongs}
            loadingSchedule={rehearsals === null}
            failed={failed}
            practice={practice}
            events={events}
            mdRecommended={mdRecommended}
            onSetMdRecommended={handleSetMdRecommended}
            officer={officer}
            canViewStats={canViewStats}
            run={run}
            memberView={memberView}
            toggleMemberView={() => void toggleMemberView()}
            busy={busy}
          />
        )}
        {view === 'forms' && (hub ? <FormsView token={code} officer={officer} /> : signInPanel)}
        {view === 'rehearsals' && (
          hub ? <Rehearsals focusDay={query.get('day') ?? undefined} token={code} songs={songs} items={rehearsals} onItemsChange={setRehearsals} events={events} /> : signInPanel
        )}
        {hub && view === 'demos' && <HubDemos />}
        {hub && view === 'officers' && (
          <div className="vu-hub-officers">
            <section className="vu-hub-card">
              <div className="vu-hub-card-head">
                <div><h2>Officer tools</h2></div>
                <div className="vu-hub-actions">
                  <Link to="/rehearsal?upload=1" className="vu-hub-button">Upload song</Link>
                  <Link to={formsPath} className="vu-hub-secondary">Manage forms</Link>
                  <Link to="/s?view=demos" className="vu-hub-secondary">Demos</Link>
                </div>
              </div>
            </section>
            <Rehearsals token={code} edit songs={songs} items={rehearsals} onItemsChange={setRehearsals} />
            <Officers hub={hub} run={run} busy={busy} resetMember={resetMember} />
          </div>
        )}
        </Suspense>
      </div>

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
            <Headphones size={19} aria-hidden="true" />
            <span>Rehearse</span>
          </Link>
          <Link to={formsPath} aria-current={view === 'forms' ? 'page' : undefined}>
            <FileText size={19} aria-hidden="true" />
            <span>Forms</span>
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
