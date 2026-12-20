import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  CalendarDays, Headphones, LockKeyhole,
  PanelLeftClose, PanelLeftOpen, Pencil, Plus, Repeat2, Search, Star,
} from 'lucide-react';
import { Link, Navigate, useLocation, useSearchParams } from 'react-router-dom';
import { Seo } from '../components/Seo';
import { isStandaloneApp } from '../utils/standaloneApp';
import { alumniSong, fetchSongs, findSongByParam, formatPartLabel, matchesSong, resetCatalog, songParam, songSlug, type Song } from '../rehearsal/catalog';
import { appendRecap, endSession, HubError, readHub, readPracticeData, readRehearsals, setMemberView as updateMemberView, type Rehearsal as RehearsalEvent } from '../memberHub/api';
import { centralDate } from '../memberHub/upcomingEvents';
import { AccountMenu } from '../memberHub/AccountMenu';
import { readMemberId, readMemberSession, saveMemberSession, watchSession } from '../memberHub/session';
import { PracticeSettings, createPracticeSettings, usePracticeSettings } from '../rehearsal/settings';
import type { MemberDirectorInfo } from '../rehearsal/Player';
import { defaultPartForMember, isMusicDirectorRole, isUsageStatsRole, officerTitleForMember } from '../rehearsal/memberPart';
import { nextTargetRehearsal, parseRehearsalTargets, type RehearsalTargetItem } from '../rehearsal/targets';
import '../styles/rehearsal.css';

const loadPlayer = () => import('../rehearsal/Player').then(module => ({ default: module.Player }));
const Player = lazy(loadPlayer);
const Upload = lazy(() => import('../rehearsal/Upload').then(module => ({ default: module.Upload })));

type FullscreenDocument = Document & {
  webkitFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => void;
};

function fullscreenElement() {
  return document.fullscreenElement ?? (document as FullscreenDocument).webkitFullscreenElement;
}

const rehearsalDateFmt = new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
function startLibrary(token: string) {
  // Start the independent reads together, even on a cold deep link. Never
  // display catalog results until the member session has been checked.
  const songs = fetchSongs();
  const agenda = readRehearsals(token);
  void songs.catch(() => {});
  void agenda.catch(() => {});
  void loadPlayer().catch(() => {});
  return { songs, agenda };
}

function SongList({
  songs, selected, canAddSong, openSong, openTarget, openUpload, onEditSong, close, loading, error, reload, upcoming, mobileOpen,
}: {
  songs: Song[];
  selected?: string;
  canAddSong: boolean;
  openSong: (id: string) => void;
  openTarget: (target: RehearsalTargetItem, autoLoop: boolean) => void;
  openUpload: () => void;
  onEditSong?: (song: Song) => void;
  close: () => void;
  loading: boolean;
  error: string;
  reload: () => void;
  upcoming?: RehearsalEvent;
  mobileOpen: boolean;
}) {
  const [search, setSearch] = useState('');
  const [onlyStarred, setOnlyStarred] = useState(false);
  const [stars, setStars] = useState<Record<string, boolean>>({});
  const { read, save } = usePracticeSettings();
  const starred = (id: string) => stars[id] ?? read('star:' + id, false);
  function toggleStar(id: string) {
    const next = !starred(id);
    save('star:' + id, next);
    setStars(current => ({ ...current, [id]: next }));
  }

  const targets = useMemo(() => parseRehearsalTargets(upcoming, songs), [upcoming, songs]);
  const groups = Array.from(new Set(songs.map(song => song.collection))).sort((a, b) =>
    Number(b === 'Fall 2026') - Number(a === 'Fall 2026') || a.localeCompare(b));
  const normalized = search.trim();
  const matches = songs.filter(song => (!onlyStarred || starred(song.id)) && matchesSong(song, normalized));
  const grouped = new Map<string, Song[]>();
  for (const song of matches) {
    const list = grouped.get(song.collection) ?? [];
    list.push(song);
    grouped.set(song.collection, list);
  }

  return <aside className="vu-song-list" id="vu-library" aria-label="Song library"
    role={mobileOpen ? 'dialog' : undefined} aria-modal={mobileOpen || undefined}>
    <div className="vu-list-heading">
      <h2>Songs <span className="vu-library-count">{matches.length}</span></h2>
      <button type="button" className="vu-icon vu-close-list" aria-label="Hide songs" title="Hide songs" onClick={close}>
        <PanelLeftClose size={19} />
      </button>
    </div>

    {upcoming && targets.length > 0 && !normalized && !onlyStarred && (
      <section className="vu-upcoming-box" aria-label="Next rehearsal targets">
        <div className="vu-upcoming-head">
          <span><CalendarDays size={13} /> {rehearsalDateFmt.format(new Date(upcoming.day + 'T00:00:00Z'))}</span>
          <Link to={'/s?view=rehearsals&day=' + upcoming.day}>Schedule</Link>
        </div>
        {(upcoming.time || upcoming.room) && (
          <p className="vu-upcoming-meta">{[upcoming.time, upcoming.room].filter(Boolean).join(' · ')}</p>
        )}
        <div className="vu-target-list">
          {targets.map(target => (
            <div className="vu-target-item" key={target.id}>
              <button type="button" className="vu-target-open" onClick={() => openTarget(target, false)}>
                <strong>{target.songLabel}</strong>
                <span>{target.label}</span>
              </button>
              <button type="button" className="vu-target-loop" title={`Loop ${target.songLabel}`}
                aria-label={`Loop ${target.songLabel} ${target.label}`} onClick={() => openTarget(target, true)}>
                <Repeat2 size={13} />
              </button>
            </div>
          ))}
        </div>
      </section>
    )}

    <div className="vu-library-tools">
      <label className="vu-song-search">
        <Search size={16} aria-hidden="true" />
        <input type="search" aria-label="Search songs" placeholder="Find a song or part" value={search}
          onChange={event => setSearch(event.target.value)}
          onKeyDown={event => {
            if (event.key === 'Enter' && matches.length === 1) openSong(matches[0].id);
          }} />
      </label>
      <button type="button" className="vu-outline vu-star-filter" aria-pressed={onlyStarred}
        title="Starred songs" aria-label="Starred songs" onClick={() => setOnlyStarred(!onlyStarred)}>
        <Star size={17} fill={onlyStarred ? 'currentColor' : 'none'} />
      </button>
    </div>

    <nav className="vu-song-groups" aria-label="Songs">
      {groups.map(collection => {
        const collectionSongs = grouped.get(collection) ?? [];
        return collectionSongs.length > 0 && <div className="vu-song-group" key={collection}>
          <h3>{collection}</h3>
          {collectionSongs.map(song => <div className="vu-song-entry" key={song.id}>
            <button type="button" aria-current={selected === song.id ? 'true' : undefined} onClick={() => openSong(song.id)}>
              <span>{song.title}</span>
            </button>
            {canAddSong && onEditSong && (
              <button className="vu-star-song" type="button" aria-label={`Edit ${song.title}`} title={`Edit ${song.title}`}
                onClick={() => onEditSong(song)}>
                <Pencil size={15} />
              </button>
            )}
            <button className="vu-star-song" type="button" aria-pressed={starred(song.id)}
              aria-label={`Star ${song.title}`} onClick={() => toggleStar(song.id)}>
              <Star size={17} fill={starred(song.id) ? 'currentColor' : 'none'} />
            </button>
          </div>)}
        </div>;
      })}
      {loading && <p role="status">Loading songs…</p>}
      {error && <div className="vu-list-error" role="alert"><p>{error}</p><button type="button" onClick={reload}>Try again</button></div>}
      {!matches.length && !loading && !error && <div className="vu-list-error" role="status">
        <p>{normalized ? 'No matching songs.' : onlyStarred ? 'Star songs to find them here.' : 'No songs yet.'}</p>
        {(normalized || onlyStarred) && <button type="button" onClick={() => { setOnlyStarred(false); setSearch(''); }}>Show all songs</button>}
      </div>}
    </nav>
    {canAddSong && (
      <button type="button" className="vu-add-song" onClick={openUpload}><Plus size={18} /> Add song</button>
    )}
  </aside>;
}

function Workspace({
  alumni, token, library, memberDefaultPart, memberInfo, accountStaff = false, memberView = false,
  onToggleMemberView, onSignOut, fullscreen, toggleFullscreen,
}: {
  alumni: boolean;
  token?: string;
  library?: ReturnType<typeof startLibrary>;
  memberDefaultPart?: string;
  memberInfo?: MemberDirectorInfo;
  accountStaff?: boolean;
  memberView?: boolean;
  onToggleMemberView?: () => void;
  onSignOut?: () => void;
  fullscreen: boolean;
  toggleFullscreen: () => void;
}) {
  const [params, setParams] = useSearchParams();
  const { read: readSetting, save: saveSetting } = usePracticeSettings();
  const [songs, setSongs] = useState<Song[]>([]);
  const [rehearsals, setRehearsals] = useState<RehearsalEvent[]>([]);
  const [loading, setLoading] = useState(!alumni);
  const [error, setError] = useState('');
  const [scheduleFailed, setScheduleFailed] = useState(false);
  const [reload, setReload] = useState(0);
  const [upload, setUpload] = useState(false);
  const [editingSong, setEditingSong] = useState<Song | null>(null);
  const [mobileList, setMobileList] = useState(false);
  const [desktopSidebarOpen, setDesktopSidebarOpen] = useState(() => readSetting('sidebar-open', true));
  const savedPart = formatPartLabel(readSetting('part', '') || memberDefaultPart || 'Full');
  const [preferredPart, setPreferredPart] = useState(() => savedPart);
  const [pendingTarget, setPendingTarget] = useState<{
    songId: string;
    nonce: number;
    startMeasure?: number;
    endMeasure?: number;
    autoLoop?: boolean;
  }>();
  const listButton = useRef<HTMLButtonElement>(null);
  const [compact, setCompact] = useState(() => window.matchMedia('(max-width: 900px)').matches);
  useEffect(() => {
    const query = window.matchMedia('(max-width: 900px)');
    function changed() { setCompact(query.matches); setMobileList(false); }
    query.addEventListener('change', changed);
    return () => query.removeEventListener('change', changed);
  }, []);

  const effectiveMemberInfo = useMemo(() => memberInfo && (memberView ? {
    ...memberInfo,
    roleTitle: undefined,
    directorCapable: false,
    defaultDirectorOn: false,
    canUploadSongs: false,
    canViewUsageStats: false,
  } : memberInfo), [memberInfo, memberView]);
  const canManageSongs = !alumni && !memberView && Boolean(effectiveMemberInfo?.canUploadSongs || effectiveMemberInfo?.directorCapable);

  useEffect(() => {
    if (!canManageSongs) {
      setUpload(false);
      setEditingSong(null);
    }
  }, [canManageSongs]);

  useEffect(() => {
    if (params.get('upload') === '1' && (canManageSongs || memberView)) {
      if (canManageSongs) setUpload(true);
      const next = new URLSearchParams(params);
      next.delete('upload');
      setParams(next, { replace: true });
    }
  }, [canManageSongs, memberView, params, setParams]);

  useEffect(() => {
    if (alumni) return;
    const controller = new AbortController();
    setLoading(true);
    setError('');
    const request = !reload && library ? library.songs : fetchSongs(controller.signal);
    request.then(result => {
      if (!controller.signal.aborted) setSongs(result);
    }).catch(() => {
      if (!controller.signal.aborted) setError('Couldn’t load the song library.');
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [alumni, reload, library]);

  useEffect(() => {
    if (alumni || !token) return;
    let active = true;
    (library?.agenda ?? readRehearsals(token)).then(list => {
      if (active) { setRehearsals(list); setScheduleFailed(false); }
    }).catch(() => { if (active) setScheduleFailed(true); });
    return () => { active = false; };
  }, [alumni, token, library]);

  useEffect(() => {
    if (!mobileList) return;
    const drawer = document.getElementById('vu-library');
    drawer?.querySelector<HTMLButtonElement>('.vu-close-list')?.focus();
    function exit(event: KeyboardEvent) {
      if (document.querySelector('dialog[open]')) return;
      if (event.key === 'Escape') {
        setMobileList(false);
        listButton.current?.focus();
      } else if (event.key === 'Tab' && drawer) {
        const controls = Array.from(drawer.querySelectorAll<HTMLElement>('a[href],button:enabled,input:enabled'));
        const first = controls[0];
        const last = controls[controls.length - 1];
        if (document.activeElement === (event.shiftKey ? first : last)) {
          event.preventDefault();
          (event.shiftKey ? last : first)?.focus();
        }
      }
    }
    window.addEventListener('keydown', exit);
    return () => window.removeEventListener('keydown', exit);
  }, [mobileList]);

  const requested = params.get('song') ?? readSetting('last-song', '');
  const matched = findSongByParam(songs, requested);
  const missingLink = !alumni && Boolean(params.get('song')) && !matched && songs.length > 0;
  const song = alumni ? alumniSong : missingLink ? undefined : matched ?? songs[0];
  const collections = ['Fall 2026', ...new Set(songs.map(item => item.collection).filter(name => name !== 'Fall 2026'))];
  const today = centralDate();
  const upcoming = useMemo(() => nextTargetRehearsal(rehearsals, today), [rehearsals, today]);
  const consumedUrlTarget = useRef('');

  useEffect(() => {
    if (alumni || !song) return;
    const urlSong = params.get('song');
    if (urlSong && urlSong !== song.id && songSlug(urlSong) !== songSlug(song.title)) return;
    const m = Number(params.get('m'));
    const end = Number(params.get('end'));
    const loop = params.get('loop') === '1';
    const hasMeasure = Number.isInteger(m) && m > 0;
    if (!hasMeasure && !loop) { consumedUrlTarget.current = ''; return; }
    const key = `${song.id}:${hasMeasure ? m : ''}:${Number.isInteger(end) && end > 0 ? end : ''}:${loop}`;
    if (consumedUrlTarget.current === key) return;
    consumedUrlTarget.current = key;
    setPendingTarget({
      songId: song.id,
      nonce: Date.now(),
      startMeasure: hasMeasure ? m : undefined,
      endMeasure: Number.isInteger(end) && end > 0 ? end : undefined,
      autoLoop: loop,
    });
  }, [alumni, params, song]);

  function openSong(id: string, available = songs) {
    const target = findSongByParam(available, id);
    const paramValue = target ? songParam(target, available) : id;
    saveSetting('last-song', target?.id ?? id);
    setParams({ song: paramValue }, { replace: false });
    if (mobileList) listButton.current?.focus();
    setMobileList(false);
  }

  function openTarget(target: RehearsalTargetItem, autoLoop: boolean) {
    if (!target.song) return;
    setPendingTarget({
      songId: target.song.id,
      nonce: Date.now(),
      startMeasure: target.startMeasure,
      endMeasure: target.endMeasure,
      autoLoop,
    });
    openSong(target.song.id);
  }

  const clearPendingTarget = useCallback(() => {
    setPendingTarget(undefined);
    if (params.has('m') || params.has('end') || params.has('loop')) {
      const next = new URLSearchParams(params);
      next.delete('m');
      next.delete('end');
      next.delete('loop');
      setParams(next, { replace: true });
    }
  }, [params, setParams]);

  const postRecapToSchedule = useCallback(async (recapText: string) => {
    if (!token || alumni || !canManageSongs) return false;
    if (!upcoming) return false;
    try {
      await appendRecap(token, upcoming.id, recapText);
      return true;
    } catch {
      return false;
    }
  }, [token, alumni, canManageSongs, upcoming]);

  function toggleLibrary() {
    if (compact) {
      setMobileList(open => !open);
    } else {
      const next = !desktopSidebarOpen;
      setDesktopSidebarOpen(next);
      saveSetting('sidebar-open', next);
    }
  }

  function closeLibrary() {
    if (compact) {
      setMobileList(false);
    } else {
      setDesktopSidebarOpen(false);
      saveSetting('sidebar-open', false);
    }
    listButton.current?.focus();
  }

  const sidebarExpanded = compact ? mobileList : desktopSidebarOpen;

  return <>
    {!fullscreen && (
      <header className="vu-rehearsal-bar">
        <div className="vu-bar-left">
          {!alumni && (
            <button
              ref={listButton}
              type="button"
              className="vu-outline vu-show-list"
              aria-controls="vu-library"
              aria-expanded={sidebarExpanded}
              aria-label={sidebarExpanded ? 'Hide songs' : 'Show songs'}
              onClick={toggleLibrary}
            >
              {sidebarExpanded ? <PanelLeftClose size={16} /> : <PanelLeftOpen size={16} />}
              <span>Songs</span>
            </button>
          )}
          <Link to={alumni ? '/media' : '/s'} aria-label={alumni ? 'Back to Vocal U Media' : 'Back to Member Hub'} className="vu-rehearsal-brand">
            <img src="/favicon.png" alt="Vocal U" width={30} height={30} />
            <span>Practice</span>
          </Link>
        </div>
        <div className="vu-bar-right">
          {alumni ? (
            <Link to="/rehearsal" className="vu-outline"><LockKeyhole size={15} /> <span>Song library</span></Link>
          ) : (
            <>
              <Link to="/s?view=rehearsals" className="vu-outline vu-schedule-link" title="Rehearsal schedule">
                <span>Schedule</span>
              </Link>
              <Link to="/s" className="vu-outline vu-hub-back-link"><span>Member Hub</span></Link>
              {memberInfo && onSignOut && (
                <AccountMenu
                  name={memberInfo.name}
                  staff={accountStaff}
                  detectedPart={preferredPart}
                  memberView={memberView}
                  onToggleMemberView={onToggleMemberView}
                  onSignOut={onSignOut}
                />
              )}
            </>
          )}
        </div>
      </header>
    )}

    <div
      className="vu-rehearsal-workspace"
      data-alumni={alumni}
      data-focus={fullscreen}
      data-list={mobileList}
      data-sidebar={desktopSidebarOpen ? 'open' : 'closed'}
    >
      {!alumni && <>
        {mobileList && <button type="button" className="vu-list-backdrop" onClick={closeLibrary} aria-label="Close songs" />}
        <SongList
          songs={songs}
          selected={song?.id}
          mobileOpen={mobileList}
          canAddSong={canManageSongs}
          openSong={openSong}
          openTarget={openTarget}
          openUpload={() => { setMobileList(false); setEditingSong(null); setUpload(true); }}
          onEditSong={canManageSongs ? target => { setMobileList(false); setEditingSong(target); setUpload(true); } : undefined}
          close={closeLibrary}
          loading={loading}
          error={error || (scheduleFailed ? 'Rehearsal notes unavailable.' : '')}
          reload={() => {
            if (error) setReload(value => value + 1);
            if (scheduleFailed && token) void readRehearsals(token).then(list => {
              setRehearsals(list);
              setScheduleFailed(false);
            }).catch(() => {});
          }}
          upcoming={upcoming}
        />
      </>}
      {song ? (
        <Suspense fallback={<div className="vu-empty-song" role="status">Opening {song.title}…</div>}>
        <Player
          key={song.id}
          song={song}
          allSongs={songs}
          preferredPart={preferredPart}
          rememberPart={part => {
            const clean = formatPartLabel(part);
            setPreferredPart(clean);
            saveSetting('part', clean);
          }}
          memberInfo={effectiveMemberInfo}
          onSelectSong={openSong}
          onEditSong={canManageSongs ? () => { setEditingSong(song); setUpload(true); } : undefined}
          onPostRecapToSchedule={canManageSongs && upcoming ? postRecapToSchedule : undefined}
          fullscreen={fullscreen}
          toggleFullscreen={toggleFullscreen}
          initialTarget={pendingTarget?.songId === song.id ? pendingTarget : undefined}
          onConsumedTarget={clearPendingTarget}
        />
        </Suspense>
      ) : (
        <div className="vu-empty-song">
          <Headphones size={28} />
          <h1>Practice</h1>
          {error ? <><p>{error}</p><button type="button" className="vu-outline" onClick={() => setReload(value => value + 1)}>Try again</button></> :
            loading ? <p role="status">Loading songs…</p> :
            missingLink ? <><p>This song isn’t in the library anymore.</p>
              <button className="vu-primary" type="button" onClick={() => { setDesktopSidebarOpen(true); setMobileList(compact); }}>Choose a song</button></> :
            canManageSongs ? <button type="button" className="vu-primary" onClick={() => setUpload(true)}><Plus size={17} /> Add a song</button> :
            <p>No songs posted yet.</p>}
        </div>
      )}
    </div>

    {canManageSongs && upload && <Suspense fallback={<p className="vu-upload-loading" role="status">Opening upload…</p>}>
      <Upload
        collections={collections}
        song={editingSong ?? undefined}
        close={() => { setUpload(false); setEditingSong(null); }}
        published={newSong => {
          const updated = [...songs.filter(item => item.id !== newSong.id), newSong].sort((a, b) => a.title.localeCompare(b.title));
          setSongs(updated);
          setUpload(false);
          setEditingSong(null);
          openSong(newSong.id, updated);
        }}
        deleted={deletedId => {
          const remaining = songs.filter(item => item.id !== deletedId);
          setSongs(remaining);
          setUpload(false);
          setEditingSong(null);
          if (song?.id === deletedId && remaining[0]) openSong(remaining[0].id);
        }}
      />
    </Suspense>}
  </>;
}

export function Rehearsal({ alumni = false }: { alumni?: boolean }) {
  const { search } = useLocation();
  const [standalone] = useState(isStandaloneApp);
  const [token, setToken] = useState(readMemberSession);
  const [loadingPractice, setLoadingPractice] = useState(Boolean(token) && !alumni);
  const [practice, setPractice] = useState<ReturnType<typeof createPracticeSettings> | null>(null);
  const [library, setLibrary] = useState<ReturnType<typeof startLibrary>>();
  useEffect(() => watchSession(token), [token]);
  const [memberDefaultPart, setMemberDefaultPart] = useState<string>();
  const [memberInfo, setMemberInfo] = useState<MemberDirectorInfo>();
  const [accountStaff, setAccountStaff] = useState(false);
  const [memberView, setMemberView] = useState(false);
  const [viewError, setViewError] = useState(false);
  const [practiceError, setPracticeError] = useState(false);
  const [retry, setRetry] = useState(0);
  const [fullscreen, setFullscreen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const wasNativeFullscreen = useRef(false);
  const fillsWindow = standalone || fullscreen;

  useEffect(() => {
    const host = rootRef.current;
    if (!host) return;
    const stopPageZoom = (event: Event) => {
      if (event.type.startsWith('touch') && (event as TouchEvent).touches.length < 2) return;
      if (event.cancelable) event.preventDefault();
    };
    const config = { passive: false, capture: true } as const;
    const isScoreTarget = (target: EventTarget | null) => {
      if (!(target instanceof Element)) return false;
      return !!target.closest('.vu-score-viewport, .vu-notation') &&
        !target.closest('input, textarea, select, [contenteditable=true], a');
    };
    const preventScoreSelection = (event: Event) => {
      if (!isScoreTarget(event.target)) return;
      if (event.cancelable) event.preventDefault();
      window.getSelection()?.removeAllRanges();
    };
    // iOS WebKit can invoke native selection/callout despite pointer capture.
    // Cancel the native events as a second layer alongside CSS.
    for (const name of ['selectstart', 'contextmenu', 'dragstart']) host.addEventListener(name, preventScoreSelection, config);
    for (const name of ['touchstart', 'touchmove', 'gesturestart', 'gesturechange', 'gestureend']) host.addEventListener(name, stopPageZoom, config);
    return () => {
      for (const name of ['touchstart', 'touchmove', 'gesturestart', 'gesturechange', 'gestureend']) host.removeEventListener(name, stopPageZoom, true);
      for (const name of ['selectstart', 'contextmenu', 'dragstart']) host.removeEventListener(name, preventScoreSelection, true);
    };
  }, []);

  useLayoutEffect(() => {
    if (!standalone) return;
    const viewport = document.querySelector<HTMLMetaElement>('meta[name="viewport"]');
    if (!viewport) return;
    const original = viewport.content;
    viewport.content = `${original}, viewport-fit=cover`;
    return () => { viewport.content = original; };
  }, [standalone]);

  useEffect(() => {
    if (alumni || !token) return;
    let active = true;
    setLoadingPractice(true);
    setPracticeError(false);
    const requests = startLibrary(token);
    setLibrary(requests);
    Promise.all([
      readPracticeData(token),
      readHub(token).catch(error => {
        if (error instanceof HubError && error.code === 'PT401') throw error;
        return null;
      }),
    ]).then(([profile, hub]) => {
      if (!active || token !== readMemberSession()) return;
      saveMemberSession(token, profile.memberId);
      const memberName = hub?.member.name ?? 'Member';
      const defaultMd = isMusicDirectorRole(memberName);
      const isOfficer = hub?.member.role === 'officer';
      const memberPreview = Boolean(hub?.member.memberView);
      const canUseOfficerTools = isOfficer && !memberPreview;
      const canDirect = canUseOfficerTools;
      const canSeeUsage = canUseOfficerTools && isUsageStatsRole(memberName);
      const canUpload = canUseOfficerTools;
      setAccountStaff(isOfficer);
      setMemberView(memberPreview);
      setMemberDefaultPart(defaultPartForMember(memberName));
      setMemberInfo({
        id: profile.memberId,
        name: memberName,
        roleTitle: canUseOfficerTools ? (officerTitleForMember(memberName) ?? (isOfficer ? 'Officer' : undefined)) : undefined,
        directorCapable: canDirect,
        defaultDirectorOn: canDirect && defaultMd,
        canUploadSongs: canUpload,
        canViewUsageStats: canSeeUsage,
        token,
      });
      setPractice(createPracticeSettings(token, profile));
    }).catch(problem => {
      if (!active) return;
      setMemberInfo(undefined);
      setAccountStaff(false);
      if (problem instanceof HubError && problem.code === 'PT401') {
        saveMemberSession('');
        resetCatalog();
        setPractice(null);
        setToken('');
      }
      else {
        const id = readMemberId();
        if (id) setPractice(createPracticeSettings(token, { memberId: id, settings: {} }));
        else setPracticeError(true);
      }
    }).finally(() => { if (active) setLoadingPractice(false); });
    return () => { active = false; };
  }, [alumni, retry, token]);

  useEffect(() => {
    if (!practice) return;
    const flush = () => void practice.flush();
    flush();
    const timer = window.setInterval(flush, 15000);
    const hide = () => { if (document.hidden) flush(); };
    window.addEventListener('online', flush);
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', hide);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('online', flush);
      window.removeEventListener('pagehide', flush);
      document.removeEventListener('visibilitychange', hide);
      flush();
    };
  }, [practice]);

  useEffect(() => {
    function onFullscreenChange() {
      if (rootRef.current && fullscreenElement() === rootRef.current) {
        wasNativeFullscreen.current = true;
        setFullscreen(true);
      } else if (wasNativeFullscreen.current) {
        wasNativeFullscreen.current = false;
        setFullscreen(false);
        try { screen.orientation?.unlock?.(); } catch { /* Ignore unsupported browsers. */ }
      }
    }
    document.addEventListener('fullscreenchange', onFullscreenChange);
    document.addEventListener('webkitfullscreenchange', onFullscreenChange);
    return () => {
      document.removeEventListener('fullscreenchange', onFullscreenChange);
      document.removeEventListener('webkitfullscreenchange', onFullscreenChange);
    };
  }, []);

  useLayoutEffect(() => {
    const host = rootRef.current;
    const viewport = window.visualViewport;
    if (!fillsWindow || !host || !viewport) return;

    const fitViewport = () => {
      host.style.setProperty('--rehearsal-view-left', `${viewport.offsetLeft}px`);
      host.style.setProperty('--rehearsal-view-top', `${viewport.offsetTop}px`);
      host.style.setProperty('--rehearsal-view-width', `${viewport.width}px`);
      host.style.setProperty('--rehearsal-view-height', `${viewport.height}px`);
    };

    fitViewport();
    viewport.addEventListener('resize', fitViewport);
    viewport.addEventListener('scroll', fitViewport);
    return () => {
      viewport.removeEventListener('resize', fitViewport);
      viewport.removeEventListener('scroll', fitViewport);
      host.style.removeProperty('--rehearsal-view-left');
      host.style.removeProperty('--rehearsal-view-top');
      host.style.removeProperty('--rehearsal-view-width');
      host.style.removeProperty('--rehearsal-view-height');
    };
  }, [fillsWindow]);

  const toggleFullscreen = useCallback(async () => {
    if (standalone) {
      setFullscreen(expanded => !expanded);
      return;
    }
    const host = rootRef.current as (HTMLDivElement & { webkitRequestFullscreen?: () => void }) | null;
    if (!host) return;
    if (!fullscreen) {
      setFullscreen(true);
      try {
        if (host.requestFullscreen) await host.requestFullscreen({ navigationUI: 'hide' });
        else host.webkitRequestFullscreen?.();
      } catch { /* Keep the score expanded when native fullscreen is unavailable. */ }
      if (fullscreenElement() === host && (window.innerWidth < 900 || navigator.maxTouchPoints > 0)) {
        try {
          const orientation = screen.orientation as ScreenOrientation & { lock?: (mode: string) => Promise<void> };
          await orientation?.lock?.('landscape');
        } catch { /* Some browsers only allow manual rotation. */ }
      }
    } else {
      setFullscreen(false);
      try { screen.orientation?.unlock?.(); } catch { /* Ignore unsupported browsers. */ }
      if (fullscreenElement() === host) {
        try {
          if (document.fullscreenElement) await document.exitFullscreen();
          else (document as FullscreenDocument).webkitExitFullscreen?.();
        } catch { setFullscreen(fullscreenElement() === host); }
      }
    }
  }, [fullscreen, standalone]);

  const handleToggleMemberView = useCallback(async () => {
    if (!token) return;
    const next = !memberView;
    try {
      setViewError(false);
      await updateMemberView(token, next);
      setMemberView(next);
      setRetry(value => value + 1);
    } catch { setViewError(true); }
  }, [token, memberView]);

  const handleSignOut = useCallback(() => {
    if (token) void endSession(token).catch(() => {});
    saveMemberSession('');
    resetCatalog();
    setToken('');
    setPractice(null);
    setLibrary(undefined);
  }, [token]);

  return <div className="vu-rehearsal" data-fullscreen={fullscreen} data-standalone={standalone} ref={rootRef}>
    <Seo title={alumni ? 'All For Us | Vocal U' : 'Practice | Vocal U'} path={alumni ? '/alumni/all-for-us' : '/rehearsal'}
      description={alumni ? 'All For Us tracks and sheet music for Vocal U alumni.' : 'Vocal U practice tracks and sheet music.'} noindex />
    {viewError && <button className="vu-form-error" type="button" role="alert" onClick={() => setViewError(false)}>
      Couldn’t change member view. Tap to dismiss.
    </button>}
    {alumni ? <Workspace alumni fullscreen={fullscreen} toggleFullscreen={() => void toggleFullscreen()} />
      : practice ? <PracticeSettings.Provider value={practice}>
        <Workspace alumni={alumni} token={token} library={library} memberDefaultPart={memberDefaultPart} memberInfo={memberInfo}
          accountStaff={accountStaff} memberView={memberView}
          onToggleMemberView={() => void handleToggleMemberView()} onSignOut={handleSignOut}
          fullscreen={fullscreen} toggleFullscreen={() => void toggleFullscreen()} />
      </PracticeSettings.Provider>
      : loadingPractice ? <div className="vu-empty-song" role="status">Opening practice…</div>
      : practiceError ? <div className="vu-rehearsal-gate"><section className="vu-gate-card">
        <p>Couldn’t load your practice settings.</p><button type="button" className="vu-primary" onClick={() => setRetry(value => value + 1)}>Retry</button>
      </section></div>
      : <Navigate to="/s" replace state={{ rehearsalSearch: search }} />}
  </div>;
}
