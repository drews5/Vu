import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  CalendarDays, Headphones, LockKeyhole,
  PanelLeftClose, PanelLeftOpen, Pencil, Plus, Repeat2, Search, Star,
} from 'lucide-react';
import { Link, Navigate, useLocation, useSearchParams } from 'react-router-dom';
import { Seo } from '../components/Seo';
import { isStandaloneApp } from '../utils/standaloneApp';
import { alumniSong, fetchSongs, findSongByParam, formatPartLabel, songSlug, type Song } from '../rehearsal/catalog';
import { endSession, HubError, readHub, readPracticeData, readRehearsals, readRoster, setMemberView as updateMemberView, type Rehearsal as RehearsalEvent } from '../memberHub/api';
import { AccountMenu } from '../memberHub/AccountMenu';
import { readMemberId, readMemberSession, saveMemberSession } from '../memberHub/session';
import { PracticeSettings, createPracticeSettings, usePracticeSettings } from '../rehearsal/settings';
import { Player, type MemberDirectorInfo } from '../rehearsal/Player';
import { defaultPartForMember, isMusicDirectorRole, isPresidentRole, isUsageStatsRole, officerTitleForMember } from '../rehearsal/memberPart';
import { nextTargetRehearsal, parseRehearsalTargets, type RehearsalTargetItem } from '../rehearsal/targets';
import '../styles/rehearsal.css';

const Upload = lazy(() => import('../rehearsal/Upload').then(module => ({ default: module.Upload })));

type FullscreenDocument = Document & {
  webkitFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => void;
};

function fullscreenElement() {
  return document.fullscreenElement ?? (document as FullscreenDocument).webkitFullscreenElement;
}

const rehearsalDateFmt = new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
function todayCentral() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}

function SongList({
  songs, selected, canAddSong, openSong, openTarget, openUpload, onEditSong, close, loading, error, reload, upcoming, modal,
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
  modal: boolean;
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
  const normalized = search.trim().toLocaleLowerCase();
  const matches = songs.filter(song => (!onlyStarred || starred(song.id)) && (
    song.title.toLocaleLowerCase().includes(normalized) ||
    (song.collection !== 'Fall 2026' && song.collection.toLocaleLowerCase().includes(normalized))
  ));

  const listRef = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const list = listRef.current;
    if (!modal || !list) return;
    const background = Array.from(list.parentElement?.children ?? []).filter(
      (item): item is HTMLElement => item instanceof HTMLElement && item !== list && !item.classList.contains('vu-list-backdrop'),
    );
    const header = list.parentElement?.previousElementSibling;
    if (header instanceof HTMLElement && header.matches('.vu-rehearsal-bar')) background.push(header);
    const madeInert = background.filter(item => !item.inert);
    for (const item of madeInert) item.inert = true;
    list.querySelector<HTMLButtonElement>('.vu-close-list')?.focus();
    return () => { for (const item of madeInert) item.inert = false; };
  }, [modal]);

  return <aside id="vu-song-library" ref={listRef} className="vu-song-list" aria-label="Song library"
    role={modal ? 'dialog' : undefined} aria-modal={modal || undefined}
    onKeyDown={event => {
      if (!modal) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        close();
      } else if (event.key === 'Tab') {
        const controls = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled]), a[href]'));
        const first = controls[0], last = controls.at(-1);
        if (event.shiftKey && event.target === first) { event.preventDefault(); last?.focus(); }
        else if (!event.shiftKey && event.target === last) { event.preventDefault(); first?.focus(); }
      }
    }}>
    <div className="vu-list-heading">
      <h2>Songs</h2>
      <button type="button" className="vu-icon vu-close-list" aria-label="Hide songs" title="Hide songs" onClick={close}>
        <PanelLeftClose size={19} />
      </button>
    </div>

    {upcoming && targets.length > 0 && !normalized && (
      <section className="vu-upcoming-box" aria-label="Next rehearsal targets">
        <div className="vu-upcoming-head">
          <span><CalendarDays size={13} /> {rehearsalDateFmt.format(new Date(upcoming.day + 'T00:00:00Z'))}</span>
          <Link to="/s?view=rehearsals">Schedule</Link>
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

    <label className="vu-song-search"><Search size={16} aria-hidden="true" /><input aria-label="Search songs" placeholder="Search songs" value={search} onChange={event => setSearch(event.target.value)} /></label>
    <button type="button" className="vu-outline vu-star-filter" aria-pressed={onlyStarred} onClick={() => setOnlyStarred(!onlyStarred)}>
      <Star size={14} fill={onlyStarred ? 'currentColor' : 'none'} /> Starred songs
    </button>

    <nav className="vu-song-groups" aria-label="Songs">
      {groups.map(collection => {
        const collectionSongs = matches.filter(song => song.collection === collection);
        return collectionSongs.length > 0 && <div className="vu-song-group" key={collection}>
          {collection !== 'Fall 2026' && <h3>{collection}</h3>}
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
      {!matches.length && !loading && !error && <p>{normalized ? 'No songs match your search.' : onlyStarred ? 'No starred songs yet.' : 'No songs yet.'}</p>}
    </nav>
    {canAddSong && (
      <button type="button" className="vu-add-song" onClick={openUpload}><Plus size={18} /> Add song</button>
    )}
  </aside>;
}

function Workspace({
  alumni, token, memberDefaultPart, memberInfo, accountStaff = false, memberView = false,
  onToggleMemberView, onSignOut, fullscreen, toggleFullscreen,
}: {
  alumni: boolean;
  token?: string;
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
  const restoreListFocus = useRef(false);
  const [compactLibrary, setCompactLibrary] = useState(() => window.matchMedia('(max-width: 900px)').matches);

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
    fetchSongs(controller.signal).then(result => {
      if (!controller.signal.aborted) setSongs(result);
    }).catch(() => {
      if (!controller.signal.aborted) setError('Couldn’t load the song library.');
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [alumni, reload]);

  useEffect(() => {
    if (alumni || !token) return;
    let active = true;
    readRehearsals(token).then(list => {
      if (active) setRehearsals(list);
    }).catch(() => {});
    return () => { active = false; };
  }, [alumni, token]);

  useEffect(() => {
    const query = window.matchMedia('(max-width: 900px)');
    function update() {
      setCompactLibrary(query.matches);
      if (!query.matches) setMobileList(false);
    }
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);

  useLayoutEffect(() => {
    if (mobileList) restoreListFocus.current = true;
    else if (restoreListFocus.current) {
      restoreListFocus.current = false;
      listButton.current?.focus();
    }
  }, [mobileList]);

  const requested = params.get('song') ?? readSetting('last-song', '');
  const song = alumni ? alumniSong : findSongByParam(songs, requested) ?? songs[0];
  const collections = ['Fall 2026', ...new Set(songs.map(item => item.collection).filter(name => name !== 'Fall 2026'))];
  const upcoming = useMemo(() => nextTargetRehearsal(rehearsals, todayCentral()), [rehearsals]);
  const consumedUrlTarget = useRef('');

  useEffect(() => {
    if (alumni || !song) return;
    const urlSong = params.get('song');
    if (urlSong && urlSong !== song.id && songSlug(urlSong) !== songSlug(song.title)) return;
    const m = Number(params.get('m'));
    const end = Number(params.get('end'));
    const loop = params.get('loop') === '1';
    const hasMeasure = Number.isInteger(m) && m > 0;
    if (!hasMeasure && !loop) return;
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

  function openSong(id: string) {
    const target = songs.find(item => item.id === id) ?? findSongByParam(songs, id);
    const paramValue = target ? (songSlug(target.title) || target.id) : id;
    saveSetting('last-song', target?.id ?? id);
    setParams({ song: paramValue }, { replace: false });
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
    const targetRehearsal = upcoming ?? rehearsals[0];
    if (!targetRehearsal) return false;
    try {
      const stamped = `MD Recap: ${recapText}`;
      const existingTargets = targetRehearsal.targets.trim();
      const updatedTargets = existingTargets
        ? `${existingTargets}\n\n${stamped}`.slice(0, 3500)
        : stamped.slice(0, 3500);
      const updated = await readRehearsals(token, 'save', {
        id: targetRehearsal.id,
        day: targetRehearsal.day,
        time: targetRehearsal.time,
        room: targetRehearsal.room,
        targets: updatedTargets,
      });
      setRehearsals(updated);
      return true;
    } catch {
      return false;
    }
  }, [token, alumni, canManageSongs, upcoming, rehearsals]);

  function toggleLibrary() {
    if (compactLibrary) {
      setMobileList(open => !open);
    } else {
      const next = !desktopSidebarOpen;
      setDesktopSidebarOpen(next);
      saveSetting('sidebar-open', next);
    }
  }

  function closeLibrary() {
    if (compactLibrary) {
      setMobileList(false);
    } else {
      setDesktopSidebarOpen(false);
      saveSetting('sidebar-open', false);
      listButton.current?.focus();
    }
  }

  const sidebarExpanded = compactLibrary ? mobileList : desktopSidebarOpen;

  return <>
    {!fullscreen && (
      <header className="vu-rehearsal-bar">
        <div className="vu-bar-left">
          {!alumni && (
            <button
              ref={listButton}
              type="button"
              className="vu-outline vu-show-list"
              aria-controls="vu-song-library"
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
        {mobileList && <button type="button" tabIndex={-1} className="vu-list-backdrop" onClick={closeLibrary} aria-label="Close songs" />}
        <SongList
          songs={songs}
          selected={song?.id}
          canAddSong={canManageSongs}
          openSong={openSong}
          openTarget={openTarget}
          openUpload={() => { setMobileList(false); setEditingSong(null); setUpload(true); }}
          onEditSong={canManageSongs ? target => { setMobileList(false); setEditingSong(target); setUpload(true); } : undefined}
          close={closeLibrary}
          loading={loading}
          error={error}
          reload={() => setReload(value => value + 1)}
          upcoming={upcoming}
          modal={mobileList}
        />
      </>}
      {song ? (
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
          onPostRecapToSchedule={canManageSongs ? postRecapToSchedule : undefined}
          fullscreen={fullscreen}
          toggleFullscreen={toggleFullscreen}
          initialTarget={pendingTarget?.songId === song.id ? pendingTarget : undefined}
          onConsumedTarget={clearPendingTarget}
        />
      ) : (
        <div className="vu-empty-song">
          <Headphones size={28} />
          <h1>Practice</h1>
          {error ? <><p>{error}</p><button type="button" className="vu-outline" onClick={() => setReload(value => value + 1)}>Try again</button></> :
            loading ? <p role="status">Loading songs…</p> :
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
          setSongs(previous => [...previous.filter(item => item.id !== newSong.id), newSong].sort((a, b) => a.title.localeCompare(b.title)));
          setUpload(false);
          setEditingSong(null);
          openSong(newSong.id);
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
  const [memberDefaultPart, setMemberDefaultPart] = useState<string>();
  const [memberInfo, setMemberInfo] = useState<MemberDirectorInfo>();
  const [accountStaff, setAccountStaff] = useState(false);
  const [memberView, setMemberView] = useState(false);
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
      if (!isScoreTarget(event.target)) return;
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
    Promise.all([
      readPracticeData(token),
      readRoster().catch(() => []),
      readHub(token).catch(() => null),
    ]).then(([profile, roster, hub]) => {
      if (!active) return;
      saveMemberSession(token, profile.memberId);
      const member = roster.find(entry => entry.id === profile.memberId);
      const memberName = hub?.member.name ?? member?.name ?? 'Member';
      const defaultMd = isMusicDirectorRole(memberName);
      const isPresident = isPresidentRole(memberName) || Boolean(hub?.member.canManageRoster) || Boolean((member as { officer?: boolean } | undefined)?.officer);
      const isOfficer = hub?.member.role === 'officer' || isPresident;
      // If the Hub role/preview state cannot be loaded, never grant officer tools.
      const memberPreview = Boolean(hub?.member.memberView);
      const canUseOfficerTools = Boolean(hub) && !memberPreview;
      const canDirect = canUseOfficerTools && (defaultMd || isOfficer);
      const canSeeUsage = canUseOfficerTools && isUsageStatsRole(memberName);
      const canUpload = canUseOfficerTools && (defaultMd || isOfficer);
      setAccountStaff(Boolean(hub) && isOfficer);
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
      if (problem instanceof HubError && problem.code === 'PT401') saveMemberSession('');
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
    window.addEventListener('online', flush);
    return () => { window.clearInterval(timer); window.removeEventListener('online', flush); };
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
      await updateMemberView(token, next);
      setMemberView(next);
      setRetry(value => value + 1);
    } catch { /* Ignore preview toggle errors. */ }
  }, [token, memberView]);

  const handleSignOut = useCallback(() => {
    if (token) void endSession(token).catch(() => {});
    saveMemberSession('');
    setToken('');
    setPractice(null);
  }, [token]);

  return <div className="vu-rehearsal" data-fullscreen={fullscreen} data-standalone={standalone} ref={rootRef}>
    <Seo title={alumni ? 'All For Us | Vocal U' : 'Practice | Vocal U'} path={alumni ? '/alumni/all-for-us' : '/rehearsal'}
      description={alumni ? 'All For Us tracks and sheet music for Vocal U alumni.' : 'Vocal U practice tracks and sheet music.'} noindex />
    {alumni ? <Workspace alumni fullscreen={fullscreen} toggleFullscreen={() => void toggleFullscreen()} />
      : practice ? <PracticeSettings.Provider value={practice}>
        <Workspace alumni={alumni} token={token} memberDefaultPart={memberDefaultPart} memberInfo={memberInfo}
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
