import { useEffect, useMemo, useState } from 'react';
import { ArrowUpRight, ListMusic, Play, Repeat2, Search, Star } from 'lucide-react';
import { Link } from 'react-router-dom';
import altos from '../assets/season-2026-27/altos.webp';
import basses from '../assets/season-2026-27/basses-fun.webp';
import mezzos from '../assets/season-2026-27/mezzos.webp';
import sopranos from '../assets/season-2026-27/sopranos.webp';
import tenors from '../assets/season-2026-27/tenors.webp';
import everyone from '../assets/about-group.webp';
import { SongArt } from '../rehearsal/SongArt';
import { formatTime, matchesSong, songPracticeUrl, type Song } from '../rehearsal/catalog';
import { cleanQueue } from '../rehearsal/practiceQueue';
import { readyKey, readyLabel, readyLevel } from '../rehearsal/readiness';
import { nextTargetRehearsal, parseRehearsalTargets, targetPracticeUrl, upcomingRehearsals } from '../rehearsal/targets';
import { isListedEventUpcoming } from '../utils/eventDate';
import { httpsLink, readPracticeData, type PracticeData, type RecommendedSongInfo, type Rehearsal, type Resource } from './api';
import { DateTile } from './DateTile';
import { personalMusic } from './hubMusic';
import { planNotes } from './planNotes';
import { mergeQuickLinks } from './quickLinks';
import { rehearsalType } from './rehearsalTypes';
import { centralDate, type HubEvent } from './upcomingEvents';
import './hub-home.css';

type Props = {
  token: string; songs: Song[]; rehearsals: Rehearsal[] | null; practice: PracticeData | null;
  events: HubEvent[]; activePart: string; recommended: RecommendedSongInfo | null;
  resources: Resource[]; loadingSongs: boolean; failed: string[]; officer: boolean; busy: boolean;
  onSetRecommended: (id: string) => Promise<void>;
};
type Music = ReturnType<typeof personalMusic>;
type Ready = { level: (id: string) => number; cycle: (song: Song) => void };

const longDay = new Intl.DateTimeFormat('en-US', { weekday: 'long', timeZone: 'UTC' });
const shortDate = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const fullDate = new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
const weekday = new Intl.DateTimeFormat('en-US', { weekday: 'short', timeZone: 'UTC' });
const asDate = (day: string) => new Date(day + 'T00:00:00Z');
const schedule = (day?: string) => '/s?view=rehearsals' + (day ? '&day=' + day : '');
const room = '/rehearsal';

// People think "Sunday", not "December 27", until it's more than a week out.
function spokenDay(day: string, today: string) {
  const days = Math.round((asDate(day).getTime() - asDate(today).getTime()) / 86400000);
  return days === 0 ? 'Today' : days === 1 ? 'Tomorrow' : days < 7 ? longDay.format(asDate(day)) : shortDate.format(asDate(day));
}

// Open on the member's own section.
function sectionPhoto(part: string) {
  if (/sopr/i.test(part)) return { src: sopranos, alt: 'The sopranos' };
  if (/mezz/i.test(part)) return { src: mezzos, alt: 'The mezzos' };
  if (/alto/i.test(part)) return { src: altos, alt: 'The altos' };
  if (/tenor/i.test(part)) return { src: tenors, alt: 'The tenors' };
  if (/bass|bari/i.test(part)) return { src: basses, alt: 'The basses' };
  return { src: everyone, alt: 'Vocal U together' };
}

export function ReadyMeter({ level }: { level: number }) {
  return <span className="vh-meter" data-level={level} aria-hidden="true"><i /><i /><i /></span>;
}

function NextRehearsal({ item, today, targets, status, part, ready }: {
  item?: Rehearsal; today: string; targets: ReturnType<typeof parseRehearsalTargets>; status: string;
  part: string; ready: Ready;
}) {
  const kind = item && rehearsalType(item);
  const headline = kind === 'Tentative' ? 'Tentative rehearsal' : kind === 'Dress' ? 'Dress rehearsal' : 'Next rehearsal';
  const notes = item && planNotes(item.targets.trim(), targets);
  const day = item && spokenDay(item.day, today);
  const photo = sectionPhoto(part);
  const planned = [...new Set(targets.flatMap(target => target.song?.id ?? []))];
  const known = planned.filter(id => ready.level(id) >= 2).length;
  return <section className="vh-next" aria-labelledby="vh-next-title">
    <img src={photo.src} alt={photo.alt} width={1100} height={733} />
    <div className="vh-next-body">
      <h2 id="vh-next-title">{headline}</h2>
      {item ? <Link className="vh-next-day" to={schedule(item.day)}>
        <time dateTime={item.day}>{day}</time>
        <span>{[day === 'Today' || day === 'Tomorrow' ? fullDate.format(asDate(item.day))
          : day === shortDate.format(asDate(item.day)) ? longDay.format(asDate(item.day)) : shortDate.format(asDate(item.day)),
          item.time || 'Time TBD', item.room].filter(Boolean).join(' · ')}</span>
      </Link> : <p role="status">{status}</p>}
      {item && targets.length > 0 && <>
        {planned.length > 0 && <p className="vh-next-progress">
          {planned.every(id => !ready.level(id)) ? 'Tap the dots to track what you know'
            : known === planned.length ? 'You know everything on the list.'
            : known + ' of ' + planned.length + (planned.length === 1 ? ' song' : ' songs') + ' ready'}
        </p>}
        <ol aria-label="Practice order">
          {targets.map(target => <li key={target.id}>
            {/* A listed passage is there to be drilled, so open it looping. */}
            <Link to={targetPracticeUrl(target, Boolean(target.startMeasure))}>
              <SongArt title={target.songLabel} />
              <span><strong>{target.songLabel}</strong>
                <small>{target.startMeasure ? <><Repeat2 size={14} aria-hidden="true" /> {target.label}</> : 'Full song'}</small></span>
            </Link>
            {target.song && <button type="button" className="vh-ready" onClick={() => ready.cycle(target.song!)}
              aria-label={target.songLabel + ': ' + readyLabel(ready.level(target.song.id)) + '. Change'}>
              <ReadyMeter level={ready.level(target.song.id)} />{readyLabel(ready.level(target.song.id))}
            </button>}
          </li>)}
        </ol>
      </>}
      {item && notes && (!targets.length && notes.length <= 180 ? <p className="vh-notes">{notes}</p> :
        <details key={item.id}><summary>Rehearsal notes</summary><p className="vh-notes">{notes}</p></details>)}
      {item && targets.length > 0 && <Link className="vh-go" to={room + '?plan=' + encodeURIComponent(item.id)}>
        <Play size={18} fill="currentColor" aria-hidden="true" />Practice for {day?.toLowerCase() === 'today' || day === 'Tomorrow' ? day.toLowerCase() : day}
      </Link>}
    </div>
  </section>;
}

function JumpBackIn({ songs, recommended, officer, busy, onSetRecommended, practice, loadingSongs, failed,
  music, fallback }: Omit<Props, 'events' | 'rehearsals' | 'resources' | 'token'> & { music: Music; fallback?: Song }) {
  const pick = songs.find(song => song.id === recommended?.songId);
  const first = music.last ?? fallback ?? pick ?? songs[0];
  const queue = cleanQueue(practice?.settings['score-part:queue'], songs);
  const shelf = [...new Set([first, ...(pick ? [pick] : []), ...music.recent])].filter(Boolean).slice(0, 6) as Song[];
  return <section className="vh-block" aria-labelledby="vh-jump-label">
    <div className="vh-block-head">
      <h2 id="vh-jump-label">{music.last ? 'Jump back in' : 'Start here'}</h2>
      {queue.length > 0 && <Link to={room + '?queue=1'}><ListMusic size={18} aria-hidden="true" />Queue ({queue.length})</Link>}
    </div>
    {shelf.length ? <ul className="vh-shelf" aria-label="Your songs">
      {shelf.map((song, i) => {
        const resume = i === 0 && music.last === song;
        return <li key={song.id}>
          <Link to={songPracticeUrl(song, songs) + (resume && music.position ? '&t=' + music.position : '')}>
            <SongArt title={song.title} cover />
            <small>{resume ? 'Resume' + (music.position ? ' at ' + formatTime(music.position) : '')
              : song === pick ? 'Director’s pick' : song.collection}</small>
          </Link>
        </li>;
      })}
    </ul> : <p className="vu-hub-note" role="status">{failed.includes('songs') ? 'Library unavailable'
      : loadingSongs ? 'Checking your library…' : 'No songs posted yet'}</p>}
    {officer && songs.length > 0 && <label className="vh-pick">Director’s pick
      <select aria-label="Choose music director pick" value={pick?.id ?? ''} disabled={busy}
        onChange={event => { void onSetRecommended(event.target.value); }}>
        <option value="" disabled>Choose a song</option>
        {songs.map(song => <option key={song.id} value={song.id}>{song.title} · {song.collection}</option>)}
      </select>
    </label>}
  </section>;
}

type Filter = 'All' | 'Recent' | 'Starred' | 'Bookmarks';
function SongLibrary({ songs, music, ready, featured }: { songs: Song[]; music: Music; ready: Ready; featured: Set<string> }) {
  const [filter, setFilter] = useState<Filter>('All');
  const [query, setQuery] = useState('');
  const [expanded, setExpanded] = useState(false);
  const q = query.trim();
  const bookmarks = music.bookmarks.filter(item => !q || matchesSong(item.song, q) || item.title.toLowerCase().includes(q.toLowerCase()));
  const matches = (filter === 'Recent' ? music.recent : songs)
    .filter(song => (filter !== 'Starred' || music.starred(song)) && (!q || matchesSong(song, q)));
  // Sets, not the alphabet. The one being rehearsed next comes first.
  const sets = new Map<string, Song[]>();
  if (filter === 'All' && !q) for (const song of songs) {
    const name = song.collection || 'Other songs';
    sets.set(name, [...(sets.get(name) ?? []), song]);
  }
  const groups = [...sets].sort(([, a], [, b]) =>
    Number(b.some(song => featured.has(song.id))) - Number(a.some(song => featured.has(song.id))));
  const covers = (list: Song[], label: string) => <ul className="vh-covers" aria-label={label}>
    {list.map(song => <li key={song.id}>
      <Link to={songPracticeUrl(song, songs)}>
        <SongArt title={song.title} cover />
        {(ready.level(song.id) > 0 || music.starred(song)) && <small>
          {ready.level(song.id) > 0 && <><ReadyMeter level={ready.level(song.id)} />{readyLabel(ready.level(song.id))}</>}
          {music.starred(song) && <Star size={14} fill="currentColor" aria-label="Starred" />}
        </small>}
      </Link>
    </li>)}
  </ul>;
  const empty = filter === 'Bookmarks' ? !bookmarks.length : !matches.length;
  return <section className="vh-block vh-music" aria-labelledby="vh-songs-label">
    <div className="vh-block-head">
      <h2 id="vh-songs-label">Songs</h2>
      <label className="vh-music-find">
        <Search size={18} aria-hidden="true" />
        <input type="search" aria-label="Search the song library" placeholder="Find a song" value={query}
          onChange={event => setQuery(event.target.value)} />
      </label>
    </div>
    <div className="vh-filter" role="group" aria-label="Library filters">
      {(['All', 'Recent', 'Starred', 'Bookmarks'] as const).map(tab => <button type="button" key={tab}
        onClick={() => setFilter(tab)} aria-pressed={filter === tab}>{tab}</button>)}
    </div>
    {empty ? <p className="vu-hub-note" role="status">
      {q ? 'No matches in this view.' : filter === 'Starred' ? 'Star a song in the practice room to keep it here.'
        : filter === 'Bookmarks' ? 'Bookmark a measure while practicing to jump back to it.' : 'No recent songs yet.'}
      {' '}<button type="button" className="vh-text-button" onClick={() => { setFilter('All'); setQuery(''); }}>Show all songs</button>
    </p> : filter === 'Bookmarks' ? <ul className="vh-marks" aria-label="Recent bookmarks">
      {bookmarks.map((item, i) => <li key={item.path + i}><Link to={item.path}>
        <SongArt title={item.song.title} />
        <span><strong>{item.title}</strong><small>{item.song.title} · {item.position}</small></span>
      </Link></li>)}
    </ul> : groups.length > 1 ? <>
      {(expanded ? groups : groups.slice(0, 2)).map(([name, list]) => <div className="vh-set" key={name}>
        <h3>{name}</h3>{covers(list, name)}
      </div>)}
      {groups.length > 2 && <button type="button" className="vh-text-button" aria-expanded={expanded}
        onClick={() => setExpanded(!expanded)}>{expanded ? 'Show fewer' : 'Show all ' + songs.length + ' songs'}</button>}
    </> : covers(matches, 'Songs')}
  </section>;
}

function Upcoming({ dates, events }: { dates: Rehearsal[]; events: HubEvent[] }) {
  const scheduled = dates.map(item => {
    const kind = rehearsalType(item);
    const due = kind === 'Due date';
    const notes = item.targets.replace(/\s+/g, ' ').trim();
    const title = due ? notes.replace(/^due[: ]+/i, '') || 'Deadline' : kind === 'Tentative' ? 'Tentative rehearsal' :
      kind === 'Dress' ? 'Dress rehearsal' : kind;
    return { id: 'date:' + item.id, day: item.day, title: due ? title.charAt(0).toUpperCase() + title.slice(1) : title,
      kind: due ? 'due' as const : 'rehearsal' as const, path: schedule(item.day), summary: due ? '' : notes,
      info: [due ? 'Due' : '', weekday.format(asDate(item.day)), item.time, due ? '' : item.room].filter(Boolean).join(' · ') };
  });
  const shows = events.filter(item => isListedEventUpcoming(item.slug, new Date(item.timestamp)))
    .map(item => ({ id: 'event:' + item.id, day: item.day, title: item.title, path: item.path,
      kind: 'event' as const, summary: '', info: [item.displayTime, item.location].filter(Boolean).join(' · ') }));
  const items = [...scheduled.slice(0, 4), ...shows.slice(0, 1)].sort((a, b) => a.day.localeCompare(b.day));
  return <section className="vh-block vh-upcoming" aria-labelledby="vh-up-label">
    <div className="vh-block-head">
      <h2 id="vh-up-label">Coming up</h2>
      <Link to={schedule()}>Full schedule</Link>
    </div>
    {items.length ? <ul>{items.map(item => <li key={item.id}>
      <Link to={item.path}>
        <DateTile day={item.day} kind={item.kind} />
        <span>
          <strong>{item.title}</strong>
          <small>{item.info}</small>
          {item.summary && <small className="vh-note-snippet">{item.summary}</small>}
        </span>
      </Link>
    </li>)}</ul> : <p className="vu-hub-note">No other dates posted yet.</p>}
  </section>;
}

export function HubHome(props: Props) {
  const { token, songs, rehearsals, practice, events, resources, failed, officer, activePart } = props;
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const refresh = () => { if (!document.hidden) setNow(Date.now()); };
    const timer = window.setInterval(refresh, 60000);
    document.addEventListener('visibilitychange', refresh);
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', refresh); };
  }, []);
  const today = centralDate(new Date(now));
  const item = useMemo(() => nextTargetRehearsal(rehearsals ?? [], today, now), [rehearsals, today, now]);
  const targets = useMemo(() => parseRehearsalTargets(item, songs), [item, songs]);
  const dates = useMemo(() => upcomingRehearsals(rehearsals ?? [], today, now).filter(date => date.id !== item?.id),
    [rehearsals, item, today, now]);
  const music = useMemo(() => personalMusic(songs, practice), [songs, practice]);
  const featured = useMemo(() => new Set(targets.flatMap(target => target.song?.id ?? [])), [targets]);

  const [changed, setChanged] = useState<Record<string, number>>({});
  const [saveFailed, setSaveFailed] = useState(false);
  const level = (id: string) => changed[id] ?? readyLevel(practice?.settings[readyKey(id)]);
  const ready: Ready = {
    level,
    cycle: song => {
      const before = level(song.id);
      const next = (before + 1) % 4;
      setSaveFailed(false);
      setChanged(current => ({ ...current, [song.id]: next }));
      readPracticeData(token, { [readyKey(song.id)]: next }).catch(() => {
        setChanged(current => current[song.id] === next ? { ...current, [song.id]: before } : current);
        setSaveFailed(true);
      });
    },
  };

  return <div className="vh-home">
    <NextRehearsal item={item} today={today} targets={targets} part={activePart} ready={ready}
      status={failed.includes('rehearsals') ? 'Schedule unavailable.' : !rehearsals ? 'Checking dates…' : 'Nothing scheduled yet.'} />
    {saveFailed && <p className="vu-hub-error vh-save-error" role="alert">That didn’t save. Check your connection and tap it again.</p>}
    <div className="vh-main">
      <JumpBackIn {...props} music={music} fallback={targets[0]?.song} />
      {songs.length > 0 && <SongLibrary songs={songs} music={music} ready={ready} featured={featured} />}
    </div>
    <div className="vh-side">
      <Upcoming dates={dates} events={events} />
      <section className="vh-block" aria-labelledby="vh-links-label">
        <div className="vh-block-head">
          <h2 id="vh-links-label">Links</h2>
          {officer && <Link to="/s?view=officers&tool=links">Edit</Link>}
        </div>
        <ul className="vh-links">{mergeQuickLinks(resources).map(link => {
          const url = httpsLink(link.url);
          return url && <li key={link.id}>
            <a href={url} target="_blank" rel="noreferrer">
              <span>{link.label}{link.detail && <small>{link.detail}</small>}</span><ArrowUpRight size={16} aria-hidden="true" />
            </a>
          </li>;
        })}</ul>
      </section>
    </div>
  </div>;
}
