import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Pencil, Plus, Search, Star, X } from 'lucide-react';
import type { Rehearsal } from '../memberHub/api';
import { matchesSong, type Song } from './catalog';
import { ratingKey, readRating } from './rating';
import { preloadScore } from './scoreCache';
import { usePracticeSettings } from './settings';
import type { RehearsalTargetItem } from './targets';

const noSubscription = () => () => {};
const dayName = new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'short', day: 'numeric', timeZone: 'UTC' });

/** Every song, opened from the title. This is the only place to switch songs. */
export function SongPicker({ songs, selected, upcoming, targets, loading, error, reload, openSong, openTarget, onAdd, onEdit, close }: {
  songs: Song[]; selected?: string; upcoming?: Rehearsal; targets: RehearsalTargetItem[];
  loading: boolean; error: string; reload: () => void;
  openSong: (id: string) => void; openTarget: (target: RehearsalTargetItem) => void;
  onAdd?: () => void; onEdit?: (song: Song) => void; close: () => void;
}) {
  const { read, save, sync } = usePracticeSettings();
  const [tab, setTab] = useState<'all' | 'favorites'>('all');
  const [search, setSearch] = useState('');
  const host = useRef<HTMLElement>(null);
  const field = useRef<HTMLInputElement>(null);
  // A snapshot of stars and ratings, so changes on another device show here.
  const marks = useSyncExternalStore(sync?.subscribe ?? noSubscription, () =>
    songs.map(({ id }) => (read('star:' + id, false) ? 'f' : '-') + readRating(read<unknown>(ratingKey(id), 0))).join(''));
  const favorite = (index: number) => marks[index * 2] === 'f';
  const rows = songs.map((song, index) => ({ song, favorite: favorite(index), rating: Number(marks[index * 2 + 1]) }))
    .filter(row => (tab === 'all' || row.favorite) && (!search.trim() || matchesSong(row.song, search)));
  const sets = new Map<string, typeof rows>();
  for (const row of rows) {
    const name = row.song.collection || 'Other songs';
    sets.set(name, [...(sets.get(name) ?? []), row]);
  }
  const planned = new Set(targets.map(target => target.song?.collection));
  const groups = [...sets].sort(([a], [b]) => Number(planned.has(b)) - Number(planned.has(a)) || a.localeCompare(b));
  const plan = targets.filter(target => target.song);

  useEffect(() => {
    // A phone keyboard would cover half the list, so only focus it with a mouse.
    if (window.matchMedia('(pointer: fine)').matches) field.current?.focus();
    else host.current?.focus();
    host.current?.querySelector('[aria-current=true]')?.scrollIntoView({ block: 'nearest' });
    function outside(event: PointerEvent) {
      const target = event.target as Element;
      if (!host.current?.contains(target) && !target.closest?.('.vu-title-trigger')) close();
    }
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
    // Opens once per mount.
  }, []);

  return <aside ref={host} id="vu-songs" className="vu-songs" role="dialog" aria-label="Songs" tabIndex={-1}
    onKeyDown={event => {
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(); return; }
      if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
      const entries = [...host.current?.querySelectorAll<HTMLElement>('.vu-songs-open') ?? []];
      const index = entries.indexOf(event.target as HTMLElement);
      event.preventDefault();
      if (event.key === 'ArrowUp' && index <= 0) field.current?.focus();
      else entries[Math.min(entries.length - 1, index + (event.key === 'ArrowDown' ? 1 : -1))]?.focus();
    }}>
    <div className="vu-songs-top">
      <label>
        <Search size={18} aria-hidden="true" />
        <input ref={field} type="search" aria-label="Search songs" placeholder="Search songs" value={search} autoComplete="off"
          enterKeyHint="search" onChange={event => setSearch(event.target.value)}
          onKeyDown={event => {
            if (event.key !== 'Enter' || event.nativeEvent.isComposing || rows.length !== 1) return;
            event.preventDefault();
            openSong(rows[0].song.id);
          }} />
      </label>
      <button type="button" className="vu-songs-icon" aria-label="Close songs" onClick={close}><X size={20} aria-hidden="true" /></button>
    </div>
    <div className="vu-songs-tabs" role="group" aria-label="Show">
      <button type="button" aria-pressed={tab === 'all'} onClick={() => setTab('all')}>All songs</button>
      <button type="button" aria-pressed={tab === 'favorites'} onClick={() => setTab('favorites')}>Favorites</button>
    </div>
    <div className="vu-songs-list">
      {error && <p role="alert">{error} <button type="button" className="vu-songs-text" onClick={reload}>Try again</button></p>}
      {loading && !songs.length && <p role="status">Loading songs…</p>}
      {upcoming && plan.length > 0 && tab === 'all' && !search.trim() && <section aria-label="Next rehearsal">
        <h3>{dayName.format(new Date(upcoming.day + 'T00:00:00Z'))}</h3>
        {plan.map(target => <div className="vu-songs-row" key={target.id}>
          <button type="button" className="vu-songs-open" onClick={() => openTarget(target)}>
            <strong>{target.songLabel}</strong><small>{target.startMeasure ? target.label : 'Full song'}</small>
          </button>
        </div>)}
      </section>}
      {groups.map(([name, list]) => <section key={name} aria-label={name}>
        <h3>{name}</h3>
        {list.map(({ song, favorite: starred, rating }) => <div className="vu-songs-row" key={song.id} data-selected={selected === song.id || undefined}>
          <button type="button" className="vu-songs-open" aria-current={selected === song.id || undefined} onClick={() => openSong(song.id)}
            onPointerDown={event => { if (event.pointerType === 'mouse' && !event.button) preloadScore(song); }}>
            <strong>{song.title}</strong>{rating > 0 && <small aria-label={'You rated it ' + rating + ' out of 5'}>{rating}/5</small>}
          </button>
          {onEdit && <button type="button" className="vu-songs-icon vu-songs-edit" aria-label={'Edit ' + song.title} onClick={() => onEdit(song)}>
            <Pencil size={18} aria-hidden="true" /></button>}
          <button type="button" className="vu-songs-icon" aria-pressed={starred} aria-label={'Favorite ' + song.title}
            title={starred ? 'Remove from favorites' : 'Add to favorites'} onClick={() => save('star:' + song.id, !starred)}>
            <Star size={18} fill={starred ? 'currentColor' : 'none'} aria-hidden="true" /></button>
        </div>)}
      </section>)}
      {!rows.length && !loading && !error && <p role="status">{search ? 'No songs match.' : tab === 'favorites'
        ? 'Tap the star beside a song to keep it here.' : 'No songs posted yet.'}</p>}
    </div>
    {onAdd && <button type="button" className="vu-songs-add" onClick={onAdd}><Plus size={18} aria-hidden="true" />Add a song</button>}
  </aside>;
}
