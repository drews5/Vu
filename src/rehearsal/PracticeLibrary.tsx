import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { SongArt } from './SongArt';
import {
  Check, ChevronDown, ChevronUp, ListPlus, Menu, Pencil, Repeat2, Search, Star, X,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import type { Rehearsal } from '../memberHub/api';
import { formatPartLabel, formatTime, matchesSong, type Song } from './catalog';
import { usePracticeSettings } from './settings';
import { normalizeRecentSongs } from './usage';
import { parseRehearsalTargets, type RehearsalTargetItem } from './targets';
import { preloadScore } from './scoreCache';
import {
  cleanQueue, moveInQueue, queueItem, queueKey, queueLimit, rangeName,
  type QueueItem, type QueueRow,
} from './practiceQueue';

type View = 'songs' | 'queue';
type Filter = 'all' | 'recent' | 'starred' | 'part' | 'upcoming';
const noSubscription = () => () => {};
const sameQueue = (a: QueueItem[], b: QueueItem[]) =>
  a.length === b.length && a.every((row, index) => queueKey(row) === queueKey(b[index]));
const dateFormat = new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });

function hasPart(song: Song, part: string) {
  return song.files.some(f => f.kind === 'audio' && f.variant !== 'guide' &&
    formatPartLabel(f.label).toLowerCase() === part.toLowerCase());
}

function description(song: Song, part: string, seconds: number) {
  const hasScore = song.files.some(f => f.kind === 'score' || f.kind === 'source');
  const hasAudio = song.files.some(f => f.kind === 'audio');
  const track = hasPart(song, part) ? part === 'Full' ? 'Full mix' : part : hasAudio ? 'Audio' : '';
  const position = seconds > 0 && Number.isFinite(seconds) ? formatTime(seconds) : '';
  const files = [track, hasScore ? 'Score' : ''].filter(Boolean).join(' · ') || 'No files';
  // A whole shelf of identical part names obscures the songs. Keep file
  // availability in the description, and show only useful cues in the list.
  return { files, detail: position || (hasScore ? '' : hasAudio ? 'Audio' : 'No files') };
}

export function PracticeMenu({
  name, preferredPart, staff, memberView, busy, onToggleMemberView, onSignOut, onOpen,
  rows, current, select, openQueue, queueOpen,
}: {
  name: string;
  preferredPart: string;
  staff: boolean;
  memberView: boolean;
  busy?: boolean;
  onToggleMemberView?: () => void;
  onSignOut?: () => void;
  onOpen: () => void;
  rows: QueueRow[];
  current: number;
  select: (row: QueueRow) => void;
  openQueue: (trigger: HTMLButtonElement) => void;
  queueOpen: boolean;
}) {
  const [open, setOpen] = useState(false);
  const host = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const last = useRef(false);
  const choices = () => Array.from(host.current?.querySelectorAll<HTMLElement>('[role^=menuitem]:not(:disabled)') ?? []);

  useEffect(() => {
    if (!open) return;
    choices().at(last.current ? -1 : 0)?.focus({ preventScroll: true });
    function outside(event: PointerEvent) {
      if (!host.current?.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [open]);

  function show(fromEnd = false) {
    last.current = fromEnd;
    onOpen();
    setOpen(true);
  }

  function close() {
    setOpen(false);
    trigger.current?.focus({ preventScroll: true });
  }

  return <div className="vu-room-menu" ref={host}
    onBlur={event => { if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setOpen(false); }}>
    <button type="button" className="vu-room-menu-trigger" ref={trigger} aria-label="Practice menu" aria-describedby="vu-practice-account"
      aria-expanded={open} aria-haspopup="menu" aria-controls={open ? 'vu-room-menu' : undefined}
      title="Practice menu" onClick={() => open ? close() : show()}
      onKeyDown={event => {
        if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
        event.preventDefault();
        show(event.key === 'ArrowUp');
      }}>
      <Menu size={18} aria-hidden="true" /><span>Menu</span>
      <span className="sr-only" id="vu-practice-account">{name}</span>
    </button>
    {open && <div className="vu-room-menu-panel" role="menu" id="vu-room-menu" aria-label="Practice"
      onKeyDown={event => {
        if (event.key === 'Tab') { setOpen(false); return; }
        event.stopPropagation();
        if (event.key === 'Escape') { event.preventDefault(); close(); return; }
        if (!['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return;
        event.preventDefault();
        const entries = choices();
        const index = entries.indexOf(event.target as HTMLElement);
        const next = event.key === 'ArrowDown' ? (index + 1) % entries.length : event.key === 'ArrowUp'
          ? index - 1 : event.key === 'Home' ? 0 : -1;
        entries.at(next)?.focus();
      }}>
      <Link to="/s" role="menuitem" tabIndex={-1}>Member Hub</Link>
      <Link to="/s?view=rehearsals" role="menuitem" tabIndex={-1}>Schedule</Link>
      <hr role="separator" />
      <button type="button" tabIndex={-1} role="menuitem" aria-label="Practice queue" aria-expanded={queueOpen}
        aria-controls="vu-library" onClick={() => {
          close();
          if (trigger.current) openQueue(trigger.current);
        }}>
        Practice queue
        <span>{current >= 0 ? (current + 1) + ' of ' + rows.length : rows.length}</span>
      </button>
      {rows.length > 0 && ([-1, 1] as const).map(step => {
        const row = rows[current + step];
        const label = step < 0 ? 'Previous' : 'Next';
        const shortcut = step < 0 ? '[' : ']';
        return <button type="button" key={step} role="menuitem" tabIndex={-1} disabled={!row}
          aria-label={label + ' in queue'} aria-keyshortcuts={shortcut}
          title={row ? row.song.title + ' · ' + rangeName(row) : undefined}
          onClick={() => { close(); select(row); }}>
          {label}<span>{row?.song.title}</span><kbd>{shortcut}</kbd>
        </button>;
      })}
      <hr role="separator" />
      <div role="presentation" className="vu-room-member">
        {name}<span>{[memberView ? 'Member preview' : staff ? 'Officer' : 'Member', preferredPart].filter(Boolean).join(' · ')}</span>
      </div>
      {staff && onToggleMemberView && <button type="button" tabIndex={-1} role="menuitemcheckbox"
        aria-checked={memberView} disabled={busy} onClick={() => { close(); onToggleMemberView(); }}>
        {memberView ? 'Exit member preview' : 'Preview as member'}
      </button>}
      {onSignOut && <button type="button" tabIndex={-1} role="menuitem" disabled={busy}
        onClick={() => { close(); onSignOut(); }}>Sign out</button>}
    </div>}
    <span className="sr-only" role="status">{current >= 0
      ? 'Queue item ' + (current + 1) + ' of ' + rows.length + ', ' + rows[current].song.title + ', ' + rangeName(rows[current])
      : rows.length + ' items in queue'}</span>
  </div>;
}

export function PracticeLibrary({
  songs, selected, preferredPart, canAddSong, openSong, openUpload, onEditSong, close, loading, error,
  reload, upcoming, targets, rehearsals, mobileOpen, expanded, view, onView, rows, current, update, select, startPlan,
}: {
  songs: Song[];
  selected?: string;
  preferredPart: string;
  canAddSong: boolean;
  openSong: (id: string) => void;
  openUpload: () => void;
  onEditSong?: (song: Song) => void;
  close: () => void;
  loading: boolean;
  error: string;
  reload: () => void;
  upcoming?: Rehearsal;
  targets: RehearsalTargetItem[];
  rehearsals: Rehearsal[];
  mobileOpen: boolean;
  expanded: boolean;
  view: View;
  onView: (view: View) => void;
  rows: QueueRow[];
  current: number;
  update: (items: QueueItem[], restoreKey?: string) => void;
  select: (item: QueueItem, loop?: boolean) => void;
  startPlan: (items: RehearsalTargetItem[]) => void;
}) {
  const { read, save, sync } = usePracticeSettings();
  const [filter, setFilter] = useState<Filter>('all');
  const [search, setSearch] = useState('');
  const stars = useSyncExternalStore(sync?.subscribe ?? noSubscription, () =>
    songs.map(({ id }) => read('star:' + id, false) ? '1' : '0').join(''));
  const favorites = useMemo(() => new Set(songs.filter((_, index) => stars[index] === '1').map(song => song.id)), [songs, stars]);
  const [clear, setClear] = useState(false);
  const [showAllTargets, setShowAllTargets] = useState(false);
  const [notice, setNotice] = useState('');
  const [undo, setUndo] = useState<{ before: QueueItem[]; after: QueueItem[]; activeKey: string }>();
  const scroller = useRef<HTMLDivElement>(null);
  const library = useRef<HTMLElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const starred = (id: string) => favorites.has(id);
  const queueKeys = new Set(rows.map(queueKey));
  const recent = normalizeRecentSongs(read('recent-songs', read('score-part:recent-songs', [])));
  const currentAndRecent = [...new Set([selected, ...recent])];
  const starCount = favorites.size;
  const sections = new Map<string, Song[]>();
  // Only parse the rest of the semester when a singer asks for Upcoming.
  // Group a repeated song by its earliest rehearsal so it appears once.
  const assignments = useMemo(() => {
    const result = new Map<string, { event: Rehearsal; plan: RehearsalTargetItem[]; first: QueueItem; order: number }>();
    if (filter !== 'upcoming') return result;
    for (const event of rehearsals) {
      const plan = parseRehearsalTargets(event, songs);
      for (const target of plan) {
        const first = queueItem(target);
        if (first && !result.has(first.id)) result.set(first.id, { event, plan, first, order: result.size });
      }
    }
    return result;
  }, [filter, rehearsals, songs]);
  const matching = songs.filter(song => {
    if (filter === 'upcoming' && !assignments.has(song.id)) return false;
    if (filter === 'starred' && !starred(song.id)) return false;
    if (filter === 'recent' && !currentAndRecent.includes(song.id)) return false;
    if (filter === 'part' && !hasPart(song, preferredPart)) return false;
    return !search.trim() || matchesSong(song, search);
  });
  if (filter === 'recent') matching.sort((a, b) => currentAndRecent.indexOf(a.id) - currentAndRecent.indexOf(b.id));
  if (filter === 'upcoming') matching.sort((a, b) => assignments.get(a.id)!.order - assignments.get(b.id)!.order);
  for (const song of matching) {
    const name = filter === 'recent' ? 'Recently opened'
      : filter === 'upcoming' ? assignments.get(song.id)!.event.id
      : song.collection || 'Other songs';
    const list = sections.get(name) ?? [];
    list.push(song);
    sections.set(name, list);
  }
  const groups = [...sections];
  if (filter !== 'upcoming' && filter !== 'recent') {
    const relevant = new Set(targets.map(target => target.song?.collection));
    groups.sort(([a], [b]) => Number(relevant.has(b)) - Number(relevant.has(a)) || a.localeCompare(b));
  }
  const agenda = useMemo(() => targets.filter(target => target.song), [targets]);
  const filters: { id: Filter; name: string; label?: string }[] = [
    { id: 'all', name: 'All' }, { id: 'recent', name: 'Recent' },
    { id: 'starred', name: 'Starred', label: 'Starred songs' },
    { id: 'upcoming', name: 'Upcoming', label: 'Upcoming songs' },
    { id: 'part', name: preferredPart === 'Full' ? 'Full mix' : /^vocal percussion$/i.test(preferredPart) ? 'VP' : preferredPart,
      label: preferredPart + ' tracks' },
  ];
  useEffect(() => {
    setClear(false);
    library.current?.scrollTo(0, 0);
    scroller.current?.scrollTo(0, 0);
  }, [view, filter, search, mobileOpen]);
  useEffect(() => {
    // Keep the active item visible when stepping through a long queue.
    if (!expanded || view !== 'queue' || current < 0) return;
    const item = scroller.current?.querySelector<HTMLElement>('[aria-current=step]');
    if (item?.getClientRects().length) item.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [view, current, mobileOpen, expanded]);
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => { setNotice(''); setUndo(undefined); }, undo ? 6500 : 2800);
    return () => window.clearTimeout(timer);
  }, [notice, undo]);

  function toggleStar(id: string) {
    const next = !starred(id);
    save('star:' + id, next);
  }

  // A different tab can edit this queue. Don't let Undo clobber a newer order.
  function changeQueue(next: QueueItem[], message: string) {
    setUndo({ before: rows, after: next, activeKey: read('score-part:queue-active', '') });
    setNotice(message);
    update(next);
  }

  function toggleQueue(song: Song, item: QueueItem) {
    const index = rows.findIndex(row => queueKey(row) === queueKey(item));
    if (index !== -1) {
      changeQueue(rows.filter((_, i) => i !== index), 'Removed ' + song.title);
    } else if (rows.length >= queueLimit) {
      setUndo(undefined);
      setNotice('Your queue is full. Remove an item to add another.');
    } else {
      changeQueue([...rows, item], 'Queued ' + song.title);
    }
  }

  function addFavorites() {
    const toAdd = songs.filter(song => starred(song.id)).map(song => ({ id: song.id }));
    const next = cleanQueue([...rows, ...toAdd], songs);
    const amount = next.length - rows.length;
    if (amount) changeQueue(next, 'Added ' + amount + (amount === 1 ? ' song' : ' songs'));
    else {
      setUndo(undefined);
      setNotice(rows.length === queueLimit ? 'Your queue is full.' : 'All starred songs are already queued.');
    }
  }

  function resetFilters() { setFilter('all'); setSearch(''); }
  function openResult(song: Song) {
    const assignment = assignments.get(song.id);
    if (assignment) select(assignment.first);
    else openSong(song.id);
  }

  return <aside ref={library} className="vu-song-list vu-library" id="vu-library" aria-label="Song library"
    role={mobileOpen ? 'dialog' : undefined} aria-modal={mobileOpen || undefined}
    onKeyDown={event => {
      if (event.defaultPrevented || event.nativeEvent.isComposing || event.altKey || event.ctrlKey || event.metaKey) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        if (search && event.target === searchInput.current) setSearch('');
        else if (clear) setClear(false);
        else close();
        return;
      }
      if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
      if (!(event.target instanceof HTMLElement)) return;
      const entries = Array.from(scroller.current?.querySelectorAll<HTMLButtonElement>(
        '.vu-song-entry > button:first-child, .vu-queue-row > button:first-child') ?? []);
      const index = entries.findIndex(entry => entry === event.target);
      if (index < 0 && event.target !== searchInput.current) return;
      if (!entries.length) return;
      event.preventDefault();
      if (event.key === 'ArrowDown') entries[Math.min(index + 1, entries.length - 1)].focus();
      else if (index === 0 && searchInput.current) searchInput.current.focus();
      else entries[index === -1 ? entries.length - 1 : Math.max(0, index - 1)].focus();
    }}>
    <div className="vu-library-top">
      <div className="vu-library-tabs" role="group" aria-label="Library view">
        <button type="button" aria-pressed={view === 'songs'} onClick={() => onView('songs')}>
          Songs
        </button>
        <button type="button" aria-pressed={view === 'queue'} onClick={() => onView('queue')}>
          Queue {rows.length > 0 && <span>{rows.length}</span>}
        </button>
      </div>
      <button type="button" className="vu-icon vu-close-list" aria-label="Close library" title="Close library" onClick={close}>
        <X size={18} />
      </button>
    </div>
    {view === 'songs' && <div className="vu-library-search">
      <label className="vu-song-search">
        <Search size={18} aria-hidden="true" />
        <input ref={searchInput} type="search" aria-label="Search songs" aria-keyshortcuts="/"
          placeholder="Search songs or parts" value={search}
          autoComplete="off" enterKeyHint="search" onChange={event => setSearch(event.target.value)}
          onKeyDown={event => {
            if (event.key !== 'Enter' || event.nativeEvent.isComposing || matching.length !== 1) return;
            // The drawer restores focus to its opener. Prevent Enter's default
            // activation from immediately opening the drawer again.
            event.preventDefault();
            openResult(matching[0]);
          }} />
        <kbd aria-hidden="true">/</kbd>
      </label>
      <div className="vu-library-filters" role="group" aria-label="Filter songs">
        {filters.map(item => <button key={item.id} type="button" aria-pressed={item.id === filter}
          aria-label={item.label} title={item.label || item.name} className={item.id === 'starred' ? 'vu-star-filter' : undefined}
          onClick={() => setFilter(filter === item.id ? 'all' : item.id)}>
          {item.id === 'starred' ? <Star size={18} fill={filter === 'starred' ? 'currentColor' : 'none'} /> : item.name}
        </button>)}
      </div>
    </div>}

    <div className="vu-library-scroll" ref={scroller}>
      {loading && <div className="vu-library-pending" role="status" aria-label="Opening song library" />}
      {error && <div className="vu-list-error" role="alert"><p>{error}</p><button type="button" onClick={reload}>Try again</button></div>}
      {view === 'songs' ? <>
        {upcoming && agenda.length > 0 && !search.trim() && filter === 'all' &&
          <section className="vu-library-plan" aria-label="Next rehearsal targets">
            <div className="vu-library-caption">
              <Link to={'/s?view=rehearsals&day=' + upcoming.day} title="Rehearsal schedule">
                {dateFormat.format(new Date(upcoming.day + 'T00:00:00Z'))}
              </Link>
              <button type="button" onClick={() => startPlan(targets)}>Start plan</button>
            </div>
            <p>{[upcoming.time, upcoming.room].filter(Boolean).join(' · ')}</p>
            {(showAllTargets ? agenda : agenda.slice(0, 3)).map(target => {
              const value = queueItem(target);
              return value && <div key={target.id} className="vu-library-target">
                <button type="button" className="vu-target-open" onClick={() => select(value)}>
                  <SongArt title={target.songLabel} /><strong>{target.songLabel}</strong><span>{target.label === 'Rehearse' ? 'Full song' : target.label}</span>
                </button>
                <button type="button" className="vu-target-loop" aria-label={'Loop ' + target.songLabel + ' ' + target.label}
                  title="Loop this section" onClick={() => select(value, true)}><Repeat2 size={18} /></button>
              </div>;
            })}
            {agenda.length > 3 && <button className="vu-expand-targets" type="button" aria-expanded={showAllTargets}
              onClick={() => setShowAllTargets(value => !value)}>
              {showAllTargets ? 'Show fewer' : 'Show all ' + agenda.length + ' sections'}
              {showAllTargets ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
            </button>}
          </section>}
        <nav aria-label="Songs" className="vu-library-songs">
          <span className="sr-only" role="status">{matching.length} matching songs</span>
          {groups.map(([name, list]) => {
            const group = assignments.get(list[0].id);
            return <section key={name} className="vu-library-group">
              {group ? <div className="vu-library-caption">
                <Link to={'/s?view=rehearsals&day=' + group.event.day} title="Rehearsal schedule">
                  {dateFormat.format(new Date(group.event.day + 'T00:00:00Z'))}
                </Link>
                <button type="button" onClick={() => startPlan(group.plan)}>Start plan</button>
              </div> : <h3>{name}</h3>}
              {list.map(song => {
                const active = selected === song.id;
                const item = assignments.get(song.id)?.first ?? { id: song.id };
                const queued = queueKeys.has(queueKey(item));
                const label = item.start ? song.title + ' ' + rangeName(item) : song.title;
                const action = queued ? 'Remove ' + label + ' from queue' : 'Add ' + label + ' to queue';
                const { files, detail } = description(song, preferredPart, read('time:' + song.id, 0));
                return <div className="vu-song-entry" key={song.id} data-selected={active}>
                  <button type="button" aria-current={active ? 'true' : undefined} title={song.title + ' · ' + files}
                    aria-description={files} onClick={() => openResult(song)}
                    onPointerDown={event => { if (event.pointerType === 'mouse' && !event.button) preloadScore(song); }}>
                    <SongArt title={song.title} /><strong>{song.title}</strong>
                    {(group || detail) && <small>{group ? rangeName(item) : detail}</small>}
                  </button>
                  {canAddSong && onEditSong && !active && <button type="button" className="vu-star-song" aria-label={'Edit ' + song.title}
                    title="Edit song" onClick={() => onEditSong(song)}><Pencil size={18} /></button>}
                  <button type="button" className="vu-star-song" aria-pressed={starred(song.id)}
                    aria-label={'Star ' + song.title} title={starred(song.id) ? 'Unstar' : 'Star'} onClick={() => toggleStar(song.id)}>
                    <Star size={18} fill={starred(song.id) ? 'currentColor' : 'none'} />
                  </button>
                  <button type="button" className="vu-star-song vu-library-add" aria-label={action}
                    title={action} aria-pressed={queued} onClick={() => toggleQueue(song, item)}>
                    {queued ? <Check size={18} /> : <ListPlus size={18} />}
                  </button>
                </div>;
              })}
            </section>;
          })}
        </nav>
        {!matching.length && !loading && (!error || songs.length > 0) && <div className="vu-library-empty" role="status">
          <p>{search ? 'No matching songs' : filter === 'starred' ? 'Star a song to keep it here'
            : filter === 'upcoming' ? 'No songs in the upcoming rehearsal notes'
            : filter === 'part' ? 'No tracks labeled ' + preferredPart : filter === 'recent' ? 'Open a song to see it here' : 'No songs yet'}</p>
          {(search || filter !== 'all') && <button type="button" className="vu-outline" onClick={resetFilters}>Show all songs</button>}
        </div>}
      </> : <>
        <section aria-label="Up next" className="vu-queue">
          <div className="vu-library-caption">
            <span>{current >= 0 ? (current + 1) + ' of ' + rows.length : 'Practice queue'}</span>
            {rows.length > 0 && !clear && <button type="button" onClick={() => setClear(true)}>Clear queue</button>}
          </div>
          {clear && rows.length > 0 && <div className="vu-queue-confirm">
            <p>Clear your practice queue?</p>
            <button className="vu-outline" type="button" onClick={() => setClear(false)}>Cancel</button>
            <button className="vu-primary" type="button" onClick={() => { changeQueue([], 'Queue cleared'); setClear(false); }}>Clear</button>
          </div>}
          {!rows.length && !loading && <p className="vu-library-empty">
            Use <ListPlus size={18} aria-label="Add to queue" /> beside a song to add it here
          </p>}
          <ol>
            {rows.map((row, index) => <li className="vu-queue-row" key={queueKey(row)} data-selected={current === index}>
              <button type="button" aria-current={current === index ? 'step' : undefined} onClick={() => select(row)}>
                <SongArt title={row.song.title} />
                <strong>{row.song.title}</strong>
                <small>{rangeName(row)}</small>
              </button>
              {row.start && <button className="vu-icon" type="button" title="Loop this section"
                aria-label={'Loop ' + row.song.title + ' ' + rangeName(row)}
                onClick={() => select(row, true)}><Repeat2 size={18} /></button>}
              {([-1, 1] as const).map(step => {
                const title = row.start ? row.song.title + ' ' + rangeName(row) : row.song.title;
                const label = 'Move ' + title + (step === -1 ? ' up' : ' down');
                return <button key={step} type="button" className="vu-icon" aria-label={label} title={label}
                  disabled={!rows[index + step]} onClick={() => {
                    changeQueue(moveInQueue(rows, index, step), 'Moved ' + row.song.title + ' to position ' + (index + step + 1));
                  }}>{step === -1 ? <ChevronUp size={18} /> : <ChevronDown size={18} />}</button>;
              })}
              <button type="button" className="vu-icon" aria-label={'Remove ' + row.song.title + (row.start ? ' ' + rangeName(row) : '') + ' from queue'}
                title="Remove from queue" onClick={() => {
                  changeQueue(rows.filter((_, i) => index !== i), 'Removed ' + row.song.title);
                }}><X size={18} /></button>
            </li>)}
          </ol>
          <div className="vu-queue-actions">
            <button type="button" className="vu-outline" onClick={() => { resetFilters(); onView('songs'); }}>Browse songs</button>
            {starCount > 0 && <button type="button" className="vu-outline" onClick={addFavorites}>Add starred</button>}
            {agenda.length > 0 && <button type="button" className="vu-primary" onClick={() => startPlan(targets)}>Start next plan</button>}
          </div>
        </section>
      </>}
    </div>
    <div className="vu-library-notice" role="status">{notice && <>
      <span>{notice}</span>
      {undo && sameQueue(rows, undo.after) && <button type="button" onClick={() => {
        update(undo.before, undo.activeKey);
        setUndo(undefined);
        setNotice('Queue restored');
      }}>Undo</button>}
    </>}</div>
    {canAddSong && view === 'songs' && <button type="button" className="vu-add-song" onClick={openUpload}>Add song</button>}
  </aside>;
}
