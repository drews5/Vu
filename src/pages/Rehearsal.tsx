import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import {
  ArrowLeft, PanelLeftClose, PanelLeftOpen, X,
} from 'lucide-react';
import { Link, Navigate, useLocation, useSearchParams } from 'react-router-dom';
import { Seo } from '../components/Seo';
import { isStandaloneApp } from '../utils/standaloneApp';
import { alumniSong, fetchSongs, findSongByParam, formatPartLabel, resetCatalog, songParam, songSlug, type Song } from '../rehearsal/catalog';
import { appendRecap, endSession, HubError, readHub, readPracticeData, readRehearsals, setMemberView as updateMemberView, type Rehearsal as RehearsalEvent } from '../memberHub/api';
import { centralDate } from '../memberHub/upcomingEvents';
import { readMemberId, readMemberSession, saveMemberSession, watchSession } from '../memberHub/session';
import { PracticeSettings, createPracticeSettings, usePracticeSettings } from '../rehearsal/settings';
import type { MemberDirectorInfo } from '../rehearsal/Player';
import { defaultPartForMember, isMusicDirectorRole, isUsageStatsRole, officerTitleForMember } from '../rehearsal/memberPart';
import { upcomingRehearsals, parseRehearsalTargets, type RehearsalTargetItem } from '../rehearsal/targets';
import { rehearsalCategory } from '../memberHub/rehearsalTypes';
import { readHubBootstrap } from '../memberHub/bootstrap';
import { PracticeSyncStatus } from '../rehearsal/PracticeSyncStatus';
import { RoomOpening } from '../rehearsal/RoomOpening';
import { acceptOpenings, preloadScore, requestedOpenings } from '../rehearsal/scoreCache';
import { PracticeLibrary, PracticeMenu } from '../rehearsal/PracticeLibrary';
import { cleanQueue, prependPlan, queueKey, queueLimit, serializeQueue, type QueueItem } from '../rehearsal/practiceQueue';
import '../styles/rehearsal.css';
import '../rehearsal/room.css';

export const loadPlayer = () => import('../rehearsal/Player').then(module => ({ default: module.Player }));
const Player = lazy(loadPlayer);
const Upload = lazy(() => import('../rehearsal/Upload').then(module => ({ default: module.Upload })));

type FullscreenDocument = Document & {
  webkitFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => void;
};

function fullscreenElement() {
  return document.fullscreenElement ?? (document as FullscreenDocument).webkitFullscreenElement;
}

function startLibrary(token: string, signal: AbortSignal) {
  // Fetch the media catalog in parallel with the member snapshot. Older
  // installations can still serve these reads individually during rollout.
  const layout = requestedOpenings(token);
  const bootstrap = readHubBootstrap(token, signal, 'practice', layout).then(snapshot => {
    if (!signal.aborted) acceptOpenings(token, layout, snapshot.openings);
    return snapshot;
  });
  const songs = fetchSongs(signal, bootstrap.then(data => data.removedSongIds));
  function missingSnapshot(error: unknown) {
    return !signal.aborted && error instanceof HubError && error.code === 'PGRST202';
  }
  const agenda = bootstrap.then(data => data.rehearsals).catch(error => {
    if (!missingSnapshot(error)) throw error;
    return readRehearsals(token);
  });
  const account = bootstrap.then(({ practice, hub }) => [practice, hub] as const).catch(error => {
    if (!missingSnapshot(error)) throw error;
    return Promise.all([readPracticeData(token), readHub(token)]).then(([practice, hub]) => {
      if (!practice.memberId || practice.memberId !== hub?.member?.id) {
        throw new HubError('INVALID_BOOTSTRAP', 'Couldn’t read this account.');
      }
      return [practice, hub] as const;
    });
  });
  // Auth may finish after a media failure or a route change. Workspace
  // handles the original promises as soon as access is established.
  void songs.catch(() => {});
  void agenda.catch(() => {});
  void loadPlayer().catch(() => {});
  void import('../rehearsal/pianoSamples').then(module => module.warmPiano()).catch(() => {});
  void import('../rehearsal/Score').catch(() => {});
  return { songs, agenda, account };
}

const emptyQueue: QueueItem[] = [];
const noSubscription = () => () => {};

function Workspace({
  alumni, token, library, memberDefaultPart, memberInfo, accountStaff = false, memberView = false,
  onToggleMemberView, accountBusy, onSignOut, fullscreen, toggleFullscreen,
}: {
  alumni: boolean;
  token?: string;
  library?: ReturnType<typeof startLibrary>;
  memberDefaultPart?: string;
  memberInfo?: MemberDirectorInfo;
  accountStaff?: boolean;
  memberView?: boolean;
  accountBusy?: boolean;
  onToggleMemberView?: () => void;
  onSignOut?: () => void;
  fullscreen: boolean;
  toggleFullscreen: () => void;
}) {
  const [params, setParams] = useSearchParams();
  const { read: readSetting, save: saveSetting, sync } = usePracticeSettings();
  const [songs, setSongs] = useState<Song[]>([]);
  const [rehearsals, setRehearsals] = useState<RehearsalEvent[]>([]);
  const [loading, setLoading] = useState(!alumni);
  const [error, setError] = useState('');
  const [scheduleFailed, setScheduleFailed] = useState(false);
  const [agendaReady, setAgendaReady] = useState(alumni);
  const [planError, setPlanError] = useState('');
  const [view, setView] = useState<'songs' | 'queue'>(() => params.get('queue') === '1' ? 'queue' : 'songs');
  // An account may finish recovering after the player first mounts. Read
  // the latest queue before editing, including changes from another tab.
  const items = useSyncExternalStore(sync?.subscribe ?? noSubscription,
    () => alumni ? emptyQueue : readSetting('score-part:queue', emptyQueue));
  const activeKey = useSyncExternalStore(sync?.subscribe ?? noSubscription,
    () => alumni ? '' : readSetting<string>('score-part:queue-active', ''));
  const rows = useMemo(() => cleanQueue(items, songs), [items, songs]);
  const [reload, setReload] = useState(0);
  const [upload, setUpload] = useState(false);
  const [editingSong, setEditingSong] = useState<Song | null>(null);
  const [compact, setCompact] = useState(() => window.matchMedia('(max-width: 900px)').matches);
  const linkedDrawer = params.get('queue') === '1' || params.get('library') === '1';
  const [mobileList, setMobileList] = useState(!alumni && compact && linkedDrawer);
  const [desktopSidebarOpen, setDesktopSidebarOpen] = useState(() => linkedDrawer || readSetting<boolean>('sidebar-open', true));
  const storedPart = readSetting<unknown>('part', '');
  const savedPart = formatPartLabel((typeof storedPart === 'string' && storedPart) || memberDefaultPart || 'Full');
  const [preferredPart, setPreferredPart] = useState(() => savedPart);
  const [pendingTarget, setPendingTarget] = useState<{
    songId: string;
    nonce: number;
    startTime?: number;
    startMeasure?: number;
    endMeasure?: number;
    autoLoop?: boolean;
  }>();
  const listButton = useRef<HTMLButtonElement>(null);
  const opener = useRef<HTMLButtonElement | null>(null);
  const restoreFocus = useCallback(() => {
    (opener.current?.isConnected ? opener.current : listButton.current)?.focus();
    opener.current = null;
  }, []);
  useEffect(() => {
    const query = window.matchMedia('(max-width: 900px)');
    function changed() { setCompact(query.matches); setMobileList(false); }
    query.addEventListener('change', changed);
    return () => query.removeEventListener('change', changed);
  }, []);

  useEffect(() => {
    if (alumni || fullscreen || upload) return;
    let frame = 0;
    function shortcut(event: KeyboardEvent) {
      if (event.key !== '/' || event.repeat || event.defaultPrevented || event.isComposing ||
        event.metaKey || event.ctrlKey || event.altKey || document.querySelector('dialog[open]') ||
        (event.target instanceof Element && event.target.closest('input, textarea, select, [contenteditable], [role=dialog]:not(#vu-library)'))) return;
      event.preventDefault();
      opener.current ??= listButton.current;
      setView('songs');
      if (compact) setMobileList(true);
      else setDesktopSidebarOpen(true);
      frame = window.requestAnimationFrame(() => {
        const search = document.querySelector<HTMLInputElement>('#vu-library input[type=search]');
        search?.focus();
        search?.select();
      });
    }
    window.addEventListener('keydown', shortcut);
    return () => { window.removeEventListener('keydown', shortcut); window.cancelAnimationFrame(frame); };
  }, [alumni, compact, fullscreen, upload]);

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
      if (!controller.signal.aborted) setError(navigator.onLine
        ? 'Couldn’t reach the song library. Try again in a moment.'
        : 'You’re offline. Connect to load the song library.');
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
    }).catch(() => { if (active) setScheduleFailed(true); })
      .finally(() => { if (active) setAgendaReady(true); });
    return () => { active = false; };
  }, [alumni, token, library]);

  useEffect(() => {
    if (!mobileList) return;
    const drawer = document.getElementById('vu-library');
    if (!drawer?.contains(document.activeElement)) drawer?.querySelector<HTMLButtonElement>('.vu-close-list')?.focus();
    function exit(event: KeyboardEvent) {
      if (event.defaultPrevented || document.querySelector('dialog[open]')) return;
      if (event.key === 'Escape') {
        setMobileList(false);
        restoreFocus();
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
  }, [mobileList, restoreFocus]);

  useEffect(() => {
    if (alumni || (params.get('queue') !== '1' && params.get('library') !== '1')) return;
    setView(params.get('queue') === '1' ? 'queue' : 'songs');
    if (compact) setMobileList(true);
    else {
      setDesktopSidebarOpen(true);
      if (params.get('library') === '1') document.querySelector<HTMLInputElement>('#vu-library input[type=search]')?.focus();
    }
    const next = new URLSearchParams(params);
    next.delete('queue');
    next.delete('library');
    setParams(next, { replace: true });
  }, [params, setParams, compact, alumni]);

  const planId = params.get('plan');
  // An edit in another tab may update the saved queue or last-song setting.
  // Keep this tab's active score in place until the singer navigates.
  const [lastSong] = useState(() => readSetting<unknown>('last-song', ''));
  const requested = params.get('song') ?? (typeof lastSong === 'string' ? lastSong : '');
  const matched = findSongByParam(songs, requested);
  const missingLink = !alumni && Boolean(params.get('song')) && !matched && songs.length > 0;
  const song = alumni ? alumniSong : missingLink || planId ? undefined : matched ?? songs[0];
  useLayoutEffect(() => { if (song) preloadScore(song); }, [song]);
  const exact = rows.findIndex(row => row.id === song?.id && queueKey(row) === activeKey);
  const current = exact >= 0 ? exact : rows.findIndex(row => row.id === song?.id && !row.start);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (alumni) return;
    const refresh = () => { if (!document.hidden) setNow(Date.now()); };
    const timer = window.setInterval(refresh, 60000);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [alumni]);
  const today = centralDate(new Date(now));
  const semester = (Number(today.slice(5, 7)) <= 6 ? 'Spring ' : 'Fall ') + today.slice(0, 4);
  const collections = [...new Set([semester, ...songs.map(item => item.collection).filter(Boolean)])];
  const planned = useMemo(() => upcomingRehearsals(rehearsals, today, now)
    .filter(item => rehearsalCategory(item) === 'rehearsal'), [rehearsals, today, now]);
  const upcoming = planned[0];
  const targets = useMemo(() => parseRehearsalTargets(upcoming, songs), [upcoming, songs]);
  const consumedUrlTarget = useRef('');

  useEffect(() => {
    if (alumni || !song) return;
    const urlSong = params.get('song');
    if (urlSong && urlSong !== song.id && songSlug(urlSong) !== songSlug(song.title)) return;
    const m = Number(params.get('m'));
    const end = Number(params.get('end'));
    const loop = params.get('loop') === '1';
    const hasMeasure = Number.isSafeInteger(m) && m > 0;
    const seconds = Number(params.get('t'));
    const hasTime = !hasMeasure && Boolean(params.get('t')?.trim()) && Number.isFinite(seconds) && seconds >= 0;
    if (!hasMeasure && !hasTime && !loop) { consumedUrlTarget.current = ''; return; }
    const endMeasure = Number.isSafeInteger(end) && end >= (hasMeasure ? m : 1) ? end : undefined;
    const key = `${song.id}:${hasMeasure ? m : hasTime ? 't' + seconds : ''}:${endMeasure ?? ''}:${loop}`;
    if (consumedUrlTarget.current === key) return;
    consumedUrlTarget.current = key;
    setPendingTarget({
      songId: song.id,
      nonce: Date.now(),
      startTime: hasTime ? seconds : undefined,
      startMeasure: hasMeasure ? m : undefined,
      endMeasure,
      autoLoop: loop,
    });
  }, [alumni, params, song]);

  function updateQueue(next: QueueItem[], restoreKey?: string) {
    saveSetting('score-part:queue', serializeQueue(next));
    if (activeKey && !next.some(item => queueKey(item) === activeKey)) saveSetting('score-part:queue-active', '');
    if (restoreKey && !activeKey && next.some(item => item.id === song?.id && queueKey(item) === restoreKey)) {
      saveSetting('score-part:queue-active', restoreKey);
    }
  }

  function openSong(id: string, available = songs, entry?: QueueItem, replace = false) {
    setPlanError('');
    const target = findSongByParam(available, id);
    const paramValue = target ? songParam(target, available) : id;
    const key = queueKey(entry ?? { id: target?.id ?? id });
    if (entry || activeKey) saveSetting('score-part:queue-active', key);
    saveSetting('last-song', target?.id ?? id);
    if (!entry) setPendingTarget(undefined);
    setParams({ song: paramValue }, { replace });
    if (mobileList) restoreFocus();
    setMobileList(false);
  }

  function select(entry: QueueItem, autoLoop = false, replace = false) {
    setPendingTarget({
      songId: entry.id,
      nonce: Date.now(),
      startMeasure: entry.start,
      startTime: !entry.start && !autoLoop ? 0 : undefined,
      endMeasure: entry.end,
      autoLoop,
    });
    openSong(entry.id, songs, entry, replace);
  }

  function startPlan(plan: RehearsalTargetItem[], replace = false) {
    const next = prependPlan(rows, plan, songs);
    if (!next.length) {
      setPlanError(scheduleFailed ? 'Rehearsal notes unavailable. Try again from Songs.'
        : plan.length > queueLimit ? 'This plan has too many sections for your queue. Open a section from Songs.'
        : plan.length ? 'Make room in your queue before starting this plan.'
        : 'No available songs matched this rehearsal. Choose a song from the library.');
      if (replace) {
        const remaining = new URLSearchParams(params);
        remaining.delete('plan');
        setParams(remaining, { replace: true });
      }
      setView(plan.length ? 'queue' : 'songs');
      if (compact) setMobileList(true);
      else setDesktopSidebarOpen(true);
      return;
    }
    updateQueue(next);
    setView('queue');
    if (!compact) setDesktopSidebarOpen(true);
    select(next[0], false, replace);
  }

  useEffect(() => {
    if (alumni || !planId || loading || error || !agendaReady) return;
    const requestedPlan = planId === 'next' ? upcoming : rehearsals.find(item => item.id === planId);
    startPlan(parseRehearsalTargets(requestedPlan, songs), true);
  }, [alumni, planId, loading, error, agendaReady, upcoming, rehearsals, songs]);

  const clearPendingTarget = useCallback(() => {
    setPendingTarget(undefined);
    if (params.has('t') || params.has('m') || params.has('end') || params.has('loop')) {
      const next = new URLSearchParams(params);
      next.delete('t');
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

  function showLibrary(tab: 'songs' | 'queue', button: HTMLButtonElement) {
    setView(tab);
    opener.current = button;
    if (compact) setMobileList(true);
    else {
      setDesktopSidebarOpen(true);
      saveSetting('sidebar-open', true);
    }
  }

  function closeLibrary() {
    if (compact) {
      setMobileList(false);
    } else {
      setDesktopSidebarOpen(false);
      saveSetting('sidebar-open', false);
    }
    restoreFocus();
  }

  const sidebarExpanded = compact ? mobileList : desktopSidebarOpen;
  const queueShortcut = useRef(select);
  queueShortcut.current = select;
  useEffect(() => {
    if (!rows.length || upload || fullscreen || mobileList) return;
    function navigate(event: KeyboardEvent) {
      if (!['[', ']'].includes(event.key) || event.repeat || event.defaultPrevented || event.isComposing ||
        event.altKey || event.ctrlKey || event.metaKey || document.querySelector('dialog[open], [role=dialog], [role=menu]') ||
        (event.target instanceof Element && event.target.closest('input, textarea, select, [contenteditable]'))) return;
      const row = rows[current + (event.key === ']' ? 1 : -1)];
      if (row) {
        event.preventDefault();
        queueShortcut.current(row);
      }
    }
    window.addEventListener('keydown', navigate);
    return () => window.removeEventListener('keydown', navigate);
  }, [current, rows, upload, fullscreen, mobileList]);

  return <>
    <header className="vu-rehearsal-bar" hidden={fullscreen}>
      <div className="vu-bar-left">
        {alumni ? <Link to="/media" className="vu-show-list" aria-label="Back to Vocal U Media">
          <ArrowLeft size={18} aria-hidden="true" /><span>Media</span>
        </Link> : <button
          ref={listButton}
          type="button"
          className="vu-show-list"
          aria-controls="vu-library"
          aria-expanded={sidebarExpanded}
          aria-label={sidebarExpanded ? 'Hide song library' : 'Show song library'}
          aria-keyshortcuts="/"
          title="Song library (/ to search)"
          onClick={event => sidebarExpanded ? closeLibrary() : showLibrary('songs', event.currentTarget)}
        >
          {sidebarExpanded ? <PanelLeftClose size={18} /> : <PanelLeftOpen size={18} />}
          <span>Library</span>
        </button>}
      </div>
      <div id="vu-song-slot" />
      <div className="vu-bar-right">
        {alumni ? <Link to="/rehearsal" className="vu-room-menu-trigger" aria-label="Song library" title="Song library">
          <PanelLeftOpen size={18} aria-hidden="true" /><span>Library</span>
        </Link> : <PracticeMenu
          name={memberInfo?.name ?? 'Member'} preferredPart={preferredPart} staff={accountStaff}
          memberView={memberView} busy={accountBusy} onToggleMemberView={onToggleMemberView} onSignOut={onSignOut}
          rows={rows} current={current} select={select} onOpen={() => setMobileList(false)}
          openQueue={button => showLibrary('queue', button)} queueOpen={sidebarExpanded && view === 'queue'}
        />}
      </div>
    </header>

    {planError && <div role="alert" className="vu-room-warning">
      <span>{planError}</span>
      <button type="button" aria-label="Dismiss message" onClick={() => setPlanError('')}><X size={17} /></button>
    </div>}
    <div
      className="vu-rehearsal-workspace"
      data-alumni={alumni}
      data-focus={fullscreen}
      data-list={mobileList}
      data-sidebar={desktopSidebarOpen ? 'open' : 'closed'}
    >
      {!alumni && <>
        {mobileList && <button type="button" className="vu-list-backdrop" tabIndex={-1} onClick={closeLibrary} aria-label="Close songs" />}
        <PracticeLibrary
          songs={songs}
          selected={song?.id}
          mobileOpen={mobileList}
          expanded={sidebarExpanded && !fullscreen}
          canAddSong={canManageSongs}
          openSong={openSong}
          preferredPart={preferredPart}
          targets={targets}
          rehearsals={planned}
          view={view}
          onView={setView}
          rows={rows}
          current={current}
          update={updateQueue}
          select={select}
          startPlan={plan => startPlan(plan)}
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
              setPlanError('');
            }).catch(() => {});
          }}
          upcoming={upcoming}
        />
      </>}
      {song ? (
        <Suspense fallback={<RoomOpening stage />}>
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
      ) : !error && (loading || planId) ? <RoomOpening stage /> : (
        <div className="vu-empty-song">
          <h1>Practice</h1>
          {error ? <><p>{error}</p><button type="button" className="vu-outline" onClick={() => setReload(value => value + 1)}>Try again</button></> :
            missingLink ? <><p>This song isn’t in the library anymore.</p>
              <button className="vu-primary" type="button" onClick={() => { setView('songs'); setDesktopSidebarOpen(true); setMobileList(compact); }}>Choose a song</button></> :
            canManageSongs ? <button type="button" className="vu-primary" onClick={() => setUpload(true)}>Add a song</button> :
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
  const [accountBusy, setAccountBusy] = useState(false);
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
    const controller = new AbortController();
    const requests = startLibrary(token, controller.signal);
    setLibrary(requests);
    requests.account.then(([profile, hub]) => {
      if (!active || token !== readMemberSession()) return;
      saveMemberSession(token, profile.memberId);
      const memberName = hub.member.name;
      const defaultMd = isMusicDirectorRole(memberName);
      const isOfficer = hub.member.role === 'officer';
      setAccountStaff(isOfficer);
      setMemberView(Boolean(hub.member.memberView));
      setMemberDefaultPart(defaultPartForMember(memberName));
      setMemberInfo({
        id: profile.memberId,
        name: memberName,
        roleTitle: isOfficer ? (officerTitleForMember(memberName) ?? 'Officer') : undefined,
        directorCapable: isOfficer,
        defaultDirectorOn: isOfficer && defaultMd,
        canUploadSongs: isOfficer,
        canViewUsageStats: isOfficer && isUsageStatsRole(memberName),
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
        if (id && !navigator.onLine && !(problem instanceof HubError && /^PT4|^INVALID_/.test(problem.code))) {
          setPractice(createPracticeSettings(token, { memberId: id, settings: {} }, true));
        }
        else {
          setPractice(null);
          setPracticeError(true);
        }
      }
    }).finally(() => { if (active) setLoadingPractice(false); });
    return () => { active = false; controller.abort(); };
  }, [alumni, retry, token]);

  useEffect(() => {
    if (!token || alumni || memberInfo || loadingPractice) return;
    const reconnect = () => setRetry(value => value + 1);
    window.addEventListener('online', reconnect);
    return () => window.removeEventListener('online', reconnect);
  }, [token, alumni, memberInfo, loadingPractice]);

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
    if (!token || accountBusy) return;
    const next = !memberView;
    try {
      setViewError(false);
      setAccountBusy(true);
      await updateMemberView(token, next);
      setMemberView(next);
    } catch { setViewError(true); }
    finally { setAccountBusy(false); }
  }, [token, memberView, accountBusy]);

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
        <PracticeSyncStatus />
        <Workspace alumni={alumni} token={token} library={library} memberDefaultPart={memberDefaultPart} memberInfo={memberInfo}
          accountStaff={accountStaff} memberView={memberView} accountBusy={accountBusy}
          onToggleMemberView={() => void handleToggleMemberView()} onSignOut={handleSignOut}
          fullscreen={fullscreen} toggleFullscreen={() => void toggleFullscreen()} />
      </PracticeSettings.Provider>
      : loadingPractice ? <RoomOpening />
      : practiceError ? <div className="vu-rehearsal-gate"><section className="vu-gate-card">
        <h1>Practice</h1>
        <p role="alert">Couldn’t open your practice room. Check your connection and try again.</p>
        <div className="vu-gate-actions">
          <button type="button" className="vu-primary" onClick={() => setRetry(value => value + 1)}>Retry</button>
          <button type="button" className="vu-outline" onClick={handleSignOut}>Sign out</button>
        </div>
      </section></div>
      : <Navigate to="/s" replace state={{ rehearsalSearch: search }} />}
  </div>;
}
