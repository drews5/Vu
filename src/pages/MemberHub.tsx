import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import {
  ArrowUpRight, CalendarDays, ChevronDown, Clock,
  FileText, Headphones, LayoutGrid, LockKeyhole, LogOut, MapPin, Mic2,
  Pencil, Repeat2, ShieldCheck, UserCheck,
} from 'lucide-react';
import { Link, Navigate, useLocation, useSearchParams } from 'react-router-dom';
import { Seo } from '../components/Seo';
import { fetchSongs, readSetting, type Song } from '../rehearsal/catalog';
import { defaultPartForMember, isUsageStatsRole } from '../rehearsal/memberPart';
import { nextTargetRehearsal, parseRehearsalTargets, targetPracticeUrl } from '../rehearsal/targets';
import { DEFAULT_MD_PICK_SONG_ID, normalizeRecentSongs } from '../rehearsal/usage';
import {
  HubError, endSession, httpsLink, linkPreview, passwordSignIn, readHub,
  readHubMdSong, readPracticeData, readRehearsals, readRoster, resetPassword,
  setMemberView, writeHub, type HubState, type PracticeData,
  type RecommendedSongInfo, type Rehearsal, type RosterEntry, type RunAction,
} from '../memberHub/api';
import { readMemberSession, saveMemberSession } from '../memberHub/session';
import { centralDate, Rehearsals } from '../memberHub/Rehearsals';
import { rehearsalType } from '../memberHub/RehearsalCalendar';
import { HubDemos } from '../memberHub/Demos';
import { mergeQuickLinks, Officers, ResourceForm, type QuickLinkEntry } from '../memberHub/Officers';
import { FormsView, OpenForms } from '../memberHub/FormBanners';
import { UsageStatsCard } from '../memberHub/UsageStatsCard';
import { fetchUpcomingHubEvents, getLocalUpcomingEvents, type HubEvent } from '../memberHub/upcomingEvents';
import '../styles/member-hub.css';

const hubDescription = 'Practice tracks, rehearsal schedule, forms, and member links for Vocal U.';
const formsPath = '/s?view=forms';
const dateChipMonthFmt = new Intl.DateTimeFormat('en-US', { month: 'short', timeZone: 'UTC' });
const dateChipDayFmt = new Intl.DateTimeFormat('en-US', { day: 'numeric', timeZone: 'UTC' });
const dateFullFmt = new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });

function memberInitials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return 'VU';
  return parts.length === 1 ? parts[0].slice(0, 2).toUpperCase() : (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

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
          <p className="vu-hub-note">
            {forRehearsal
              ? 'Sign in to open practice tracks and scores.'
              : 'Pick your name to sign in.'}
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
          <Headphones size={15} aria-hidden="true" /> Try Alumni Sample (All For Us)
        </Link>
      </div>
    </section>
  );
}

function NextEventCard({ events }: { events: HubEvent[] }) {
  const nextEvent = events[0];
  const moreEvents = events.slice(1, 4);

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

function Overview({
  token, hub, signIn, songs, rehearsals, practice, events, mdRecommended,
  onSetMdRecommended, officer, canViewStats, run, memberView, toggleMemberView, busy,
}: {
  token: string;
  hub: HubState | null;
  signIn: ReactNode;
  songs: Song[];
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

  const recommendedSong = useMemo(() => {
    if (!songs.length) return undefined;
    const explicit = mdRecommended?.songId ? songs.find(s => s.id === mdRecommended.songId) : undefined;
    if (explicit) return explicit;
    const bodyDefault = songs.find(s => s.id === DEFAULT_MD_PICK_SONG_ID || /^body$/i.test(s.title.trim()));
    if (bodyDefault) return bodyDefault;
    return nextTargets[0]?.song ?? songs[0];
  }, [songs, mdRecommended?.songId, nextTargets]);

  const resumeSong = useMemo(() => {
    if (!songs.length) return undefined;
    const byId = new Map(songs.map(s => [s.id, s]));
    const orderedIds = [
      lastSongId,
      ...normalizeRecentSongs(practice?.settings?.['score-part:recent-songs']),
      ...normalizeRecentSongs(practice?.settings?.['recent-songs']),
      ...readSetting<string[]>('recent-songs', []),
    ].filter(Boolean);

    const seen = new Set<string>();
    const recentSongs: Song[] = [];
    for (const id of orderedIds) {
      if (seen.has(id)) continue;
      seen.add(id);
      const found = byId.get(id);
      if (found) recentSongs.push(found);
    }

    const candidates = [
      ...recentSongs,
      ...nextTargets.map(t => t.song).filter((s): s is Song => Boolean(s)),
      ...songs,
    ];
    if (songs.length === 1) return songs[0];
    return candidates.find(s => s.id !== recommendedSong?.id) ?? songs[0];
  }, [songs, lastSongId, practice?.settings, nextTargets, recommendedSong?.id]);

  const remainingTargetLines = useMemo(() => {
    if (!nextRehearsal?.targets) return '';
    return nextRehearsal.targets.trim();
  }, [nextRehearsal?.targets]);

  if (!hub) {
    return (
      <div className="vu-hub-guest-grid">
        {signIn}
        <GuestSchedulePreview events={events} />
      </div>
    );
  }

  const firstName = hub.member.name.trim().split(/\s+/)[0] || hub.member.name;
  const resumeHref = resumeSong ? `/rehearsal?song=${encodeURIComponent(resumeSong.id)}` : '/rehearsal';
  const quickLinks = mergeQuickLinks(hub.resources);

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
          {resumeSong ? `Practice ${resumeSong.title}` : 'Open Rehearsal Room'}
        </Link>
      </section>

      <div className="vu-hub-dashboard-grid">
        <section className="vu-hub-card vu-hub-practice-card" aria-labelledby="vu-practice-heading">
          <div className="vu-hub-card-head">
            <div>
              <h2 id="vu-practice-heading">Practice music</h2>
            </div>
          </div>

          <div className="vu-hub-featured-songs">
            <Link to={resumeHref} className="vu-hub-resume-card">
              <div className="vu-hub-resume-copy">
                <span className="vu-hub-sublabel">{lastSongId ? 'Continue practicing' : 'Start practicing'}</span>
                <strong>{resumeSong ? resumeSong.title : 'Open Rehearsal Room'}</strong>
                <small>{activePart}</small>
              </div>
            </Link>

            {recommendedSong && (
              <div className="vu-hub-md-pick-wrap">
                <Link to={`/rehearsal?song=${encodeURIComponent(recommendedSong.id)}`} className="vu-hub-md-pick-card">
                  <div className="vu-hub-md-pick-copy">
                    <span className="vu-hub-sublabel">Music director pick</span>
                    <strong>{recommendedSong.title}</strong>
                    <small>{recommendedSong.collection}</small>
                  </div>
                </Link>
                {officer && songs.length > 1 && (
                  <div className="vu-hub-md-pick-edit">
                    {!pickingRecommended ? (
                      <button type="button" className="vu-hub-text-link" onClick={() => setPickingRecommended(true)}>
                        Change MD pick
                      </button>
                    ) : (
                      <select
                        aria-label="Choose music director pick"
                        value={recommendedSong.id}
                        disabled={busy}
                        onChange={event => {
                          const val = event.target.value;
                          setPickingRecommended(false);
                          void onSetMdRecommended(val);
                        }}
                        onBlur={() => setPickingRecommended(false)}
                      >
                        {songs.map(song => (
                          <option key={song.id} value={song.id}>{song.title}</option>
                        ))}
                      </select>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          {songs.length > 0 && (
            <div className="vu-hub-quick-songs">
              <span className="vu-hub-sublabel">All songs</span>
              <div className="vu-hub-song-pills">
                {songs.map(song => (
                  <Link key={song.id} to={`/rehearsal?song=${encodeURIComponent(song.id)}`} className="vu-hub-song-pill">
                    <span>{song.title}</span>
                  </Link>
                ))}
              </div>
            </div>
          )}
        </section>

        <section className="vu-hub-card vu-hub-spotlight" aria-labelledby="vu-next-rehearsal-heading">
          <div className="vu-hub-card-head">
            <div>
              <h2 id="vu-next-rehearsal-heading">Up next</h2>
            </div>
            <Link to="/s?view=rehearsals" className="vu-hub-inline-link">Full calendar</Link>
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
                  <span className="vu-hub-sublabel">Targets</span>
                  <div className="vu-hub-target-chips">
                    {nextTargets.map(target => (
                      <div className="vu-hub-target-chip" key={target.id}>
                        <Link className="vu-hub-target-main" to={targetPracticeUrl(target, false)}>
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

              {upcomingPreview.length > 0 && (
                <div className="vu-hub-upcoming-preview">
                  <span className="vu-hub-sublabel">Upcoming rehearsals</span>
                  <ul className="vu-hub-mini-list">
                    {upcomingPreview.map(item => {
                      const kind = rehearsalType(item);
                      return (
                        <li key={item.id}>
                          <Link to="/s?view=rehearsals">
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
                </div>
              )}
            </div>
          ) : (
            <div className="vu-hub-rehearsal-fallback">
              <p className="vu-hub-note">No upcoming rehearsals posted yet.</p>
            </div>
          )}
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
  const [code, setCode] = useState(readMemberSession);
  const [hub, setHub] = useState<HubState | null>(null);
  const [songs, setSongs] = useState<Song[]>([]);
  const [rehearsals, setRehearsals] = useState<Rehearsal[] | null>(null);
  const [practice, setPractice] = useState<PracticeData | null>(null);
  const [events, setEvents] = useState<HubEvent[]>(getLocalUpcomingEvents);
  const [mdRecommended, setMdRecommended] = useState<RecommendedSongInfo | null>(null);
  const [busy, setBusy] = useState(Boolean(code));
  const [error, setError] = useState('');
  const [accountOpen, setAccountOpen] = useState(false);
  const working = useRef(false);
  const accountMenu = useRef<HTMLDivElement>(null);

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
      setRehearsals(null);
      setPractice(null);
    }
    setError(problem instanceof HubError ? problem.message : 'Couldn’t reach the Member Hub. Try again.');
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    fetchUpcomingHubEvents(controller.signal).then(list => {
      if (!controller.signal.aborted) setEvents(list);
    }).catch(() => {});
    return () => controller.abort();
  }, []);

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

  const syncCompanionData = useCallback(async (token: string, signal?: AbortSignal) => {
    const [hubRes, songsRes, rehearsalsRes, practiceRes, eventsRes, mdRes] = await Promise.allSettled([
      readHub(token),
      fetchSongs(signal),
      readRehearsals(token),
      readPracticeData(token),
      fetchUpcomingHubEvents(signal),
      readHubMdSong(token, 'get'),
    ]);
    if (signal?.aborted) return;
    if (hubRes.status === 'fulfilled') {
      setHub(hubRes.value);
      saveMemberSession(token, hubRes.value.member.id);
    } else if (hubRes.reason instanceof HubError && hubRes.reason.code === 'PT401') {
      handleError(hubRes.reason);
      return;
    }
    if (songsRes.status === 'fulfilled') setSongs(songsRes.value);
    if (rehearsalsRes.status === 'fulfilled') setRehearsals(rehearsalsRes.value);
    if (practiceRes.status === 'fulfilled') setPractice(practiceRes.value);
    if (eventsRes.status === 'fulfilled') setEvents(eventsRes.value);
    if (mdRes.status === 'fulfilled') setMdRecommended(mdRes.value.recommendedSong ?? null);
  }, [handleError]);

  // Initial load + automatic background sync on focus, visibility change, and interval
  useEffect(() => {
    if (!hub || !code) return;
    const controller = new AbortController();
    void syncCompanionData(code, controller.signal);

    const onRefresh = () => {
      if (document.visibilityState === 'hidden' || working.current) return;
      void syncCompanionData(code, controller.signal);
    };
    const timer = window.setInterval(onRefresh, 20000);
    window.addEventListener('focus', onRefresh);
    document.addEventListener('visibilitychange', onRefresh);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      window.removeEventListener('focus', onRefresh);
      document.removeEventListener('visibilitychange', onRefresh);
    };
  }, [hub?.member.id, code, syncCompanionData]);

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

  async function retrySession() {
    if (!begin()) return;
    try {
      const next = await readHub(code);
      setHub(next);
      saveMemberSession(code, next.member.id);
      await syncCompanionData(code);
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

  async function handleSetMdRecommended(songId: string) {
    if (!code || !officer) return;
    const picked = songs.find(s => s.id === songId);
    if (!picked) return;
    setMdRecommended({ songId: picked.id, songTitle: picked.title, updatedBy: hub?.member.name });
    try {
      const result = await readHubMdSong(code, 'recommend', picked.id, { songTitle: picked.title });
      setMdRecommended(result.recommendedSong);
    } catch { /* Keep local selection if migration hasn't been applied yet. */ }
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

  const rawSavedPart = hub && typeof practice?.settings?.part === 'string' ? practice.settings.part : '';
  const detectedPart = hub
    ? (rawSavedPart === 'Full mix' ? 'Full' : rawSavedPart) || defaultPartForMember(hub.member.name) || ''
    : '';
  const firstName = hub ? (hub.member.name.trim().split(/\s+/)[0] || hub.member.name) : '';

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
                <Headphones size={14} aria-hidden="true" /> Rehearsal Room
              </Link>
            </nav>
          )}

          <div className="vu-hub-top-right">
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
            <p className="vu-hub-note">Practice tracks, rehearsal schedule, and forms.</p>
          </section>
        )}

        <OpenForms token={hub ? code : ''} hidden={view === 'forms'} />
        {error && <div className="vu-hub-banner" role="alert">{error}</div>}

        {view === 'overview' && (
          <Overview
            token={code}
            hub={hub}
            signIn={signInPanel}
            songs={songs}
            rehearsals={rehearsals ?? []}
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
          hub ? <Rehearsals token={code} songs={songs} items={rehearsals} onItemsChange={setRehearsals} events={events} /> : signInPanel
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
