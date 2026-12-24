import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft } from 'lucide-react';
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
import { RoomMenu } from '../rehearsal/RoomMenu';
import { SongPicker } from '../rehearsal/SongPicker';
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
  const { read: readSetting, save: saveSetting } = usePracticeSettings();
  const [songs, setSongs] = useState<Song[]>([]);
  const [rehearsals, setRehearsals] = useState<RehearsalEvent[]>([]);
  const [loading, setLoading] = useState(!alumni);
  const [error, setError] = useState('');
  const [scheduleFailed, setScheduleFailed] = useState(false);
  const [agendaReady, setAgendaReady] = useState(alumni);
  const [reload, setReload] = useState(0);
  const [upload, setUpload] = useState(false);
  const [editingSong, setEditingSong] = useState<Song | null>(null);
  const [picking, setPicking] = useState(() => !alumni && params.get('library') === '1');
  const [menuSlot, setMenuSlot] = useState<HTMLDivElement | null>(null);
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
  const room = useRef<HTMLElement>(null);
  const closePicker = useCallback(() => {
    setPicking(false);
    room.current?.closest('.vu-rehearsal')?.querySelector<HTMLElement>('.vu-title-trigger')?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    if (alumni || fullscreen || upload) return;
    function shortcut(event: KeyboardEvent) {
      if (event.key !== '/' || event.repeat || event.defaultPrevented || event.isComposing ||
        event.metaKey || event.ctrlKey || event.altKey || document.querySelector('dialog[open]') ||
        (event.target instanceof Element && event.target.closest('input, textarea, select, [contenteditable], [role=dialog]'))) return;
      event.preventDefault();
      setPicking(true);
    }
    window.addEventListener('keydown', shortcut);
    return () => window.removeEventListener('keydown', shortcut);
  }, [alumni, fullscreen, upload]);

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
    if (alumni || !params.has('library')) return;
    setPicking(true);
    const next = new URLSearchParams(params);
    next.delete('library');
    setParams(next, { replace: true });
  }, [params, setParams, alumni]);

  const planId = params.get('plan');
  // Another tab may update the last-song setting.
  // Keep this tab's active score in place until the singer navigates.
  const [lastSong] = useState(() => readSetting<unknown>('last-song', ''));
  const requested = params.get('song') ?? (typeof lastSong === 'string' ? lastSong : '');
  const matched = findSongByParam(songs, requested);
  const missingLink = !alumni && Boolean(params.get('song')) && !matched && songs.length > 0;
  const song = alumni ? alumniSong : missingLink || planId ? undefined : matched ?? songs[0];
  useLayoutEffect(() => { if (song) preloadScore(song); }, [song]);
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

  function openSong(id: string, available = songs, replace = false) {
    const target = findSongByParam(available, id);
    saveSetting('last-song', target?.id ?? id);
    setPendingTarget(undefined);
    setParams({ song: target ? songParam(target, available) : id }, { replace });
    if (picking) closePicker();
  }

  // A listed passage is there to be drilled, so it opens as a loop.
  function openTarget(target: RehearsalTargetItem, replace = false) {
    if (!target.song) return;
    openSong(target.song.id, songs, replace);
    setPendingTarget({
      songId: target.song.id, nonce: Date.now(), startMeasure: target.startMeasure, endMeasure: target.endMeasure,
      startTime: target.startMeasure ? undefined : 0, autoLoop: Boolean(target.startMeasure),
    });
  }

  // Older links open a whole rehearsal plan. Start on its first song.
  useEffect(() => {
    if (alumni || !planId || loading || error || !agendaReady) return;
    const event = planId === 'next' ? upcoming : rehearsals.find(item => item.id === planId);
    const [first] = parseRehearsalTargets(event, songs).filter(target => target.song);
    if (first) openTarget(first, true);
    else setParams({}, { replace: true });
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

  return <>
    <header ref={room} className="vu-rehearsal-bar" hidden={fullscreen}>
      {alumni && <Link to="/media" className="vu-show-list" aria-label="Back to Vocal U Media"><ArrowLeft size={20} aria-hidden="true" /></Link>}
      <div id="vu-song-slot" />
      <RoomMenu songSlot={setMenuSlot} onOpen={() => setPicking(false)} name={alumni ? undefined : memberInfo?.name ?? 'Member'}
        detail={[memberView ? 'Member preview' : accountStaff ? 'Officer' : '', preferredPart].filter(Boolean).join(' · ')}
        staff={accountStaff} memberView={memberView} busy={accountBusy} onToggleMemberView={onToggleMemberView} onSignOut={onSignOut} />
    </header>

    {picking && !alumni && <SongPicker
      songs={songs} selected={song?.id} upcoming={upcoming} targets={targets} loading={loading}
      openSong={openSong} openTarget={openTarget} close={closePicker}
      onAdd={canManageSongs ? () => { setPicking(false); setEditingSong(null); setUpload(true); } : undefined}
      onEdit={canManageSongs ? target => { setPicking(false); setEditingSong(target); setUpload(true); } : undefined}
      error={error || (scheduleFailed ? 'Rehearsal notes unavailable.' : '')}
      reload={() => {
        if (error) setReload(value => value + 1);
        if (scheduleFailed && token) void readRehearsals(token).then(list => {
          setRehearsals(list);
          setScheduleFailed(false);
        }).catch(() => {});
      }} />}
    <div className="vu-rehearsal-workspace">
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
          onPickSong={alumni ? undefined : () => setPicking(open => !open)}
          picking={picking}
          menuSlot={menuSlot}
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
              <button className="vu-primary" type="button" onClick={() => setPicking(true)}>Choose a song</button></> :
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
