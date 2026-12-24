import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { ArrowUpRight, ChevronLeft, ChevronRight, Play, Search, Star } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { matchesSong, songPracticeUrl, type Song } from '../rehearsal/catalog';
import { ratingKey, readRating } from '../rehearsal/rating';
import { RatingPicker } from '../rehearsal/RatingPicker';
import { nextTargetRehearsal, parseRehearsalTargets, targetPracticeUrl, upcomingRehearsals } from '../rehearsal/targets';
import { isListedEventUpcoming } from '../utils/eventDate';
import { httpsLink, type Rehearsal, type Resource } from './api';
import type { HubSettings } from './hubSettings';
import { buildSchedule, entryCategory, entryTitle, fromIso, MonthGrid, monthLabel, stepMonth, type Entry } from './MonthGrid';
import { planNotes } from './planNotes';
import { PlanSongs } from './PlanSongs';
import { mergeQuickLinks } from './quickLinks';
import { rehearsalType } from './rehearsalTypes';
import { centralDate, type HubEvent } from './upcomingEvents';
import './hub-home.css';

const longDay = new Intl.DateTimeFormat('en-US', { weekday: 'long', timeZone: 'UTC' });
const monthDay = new Intl.DateTimeFormat('en-US', { month: 'long', day: 'numeric', timeZone: 'UTC' });
const shortDay = new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
const schedule = (day?: string) => '/s?view=rehearsals' + (day ? '&day=' + day : '');

// People think "Sunday", not "December 27", until it's more than a week out.
function spokenDay(day: string, today: string) {
  const days = Math.round((fromIso(day).getTime() - fromIso(today).getTime()) / 86400000);
  return days === 0 ? 'Today' : days === 1 ? 'Tomorrow' : days < 7 ? longDay.format(fromIso(day)) : monthDay.format(fromIso(day));
}

function NextRehearsal({ item, today, targets, status, rating }: {
  item?: Rehearsal; today: string; targets: ReturnType<typeof parseRehearsalTargets>; status: string;
  rating: (song: Song) => ReactNode;
}) {
  const kind = item && rehearsalType(item);
  const headline = kind === 'Tentative' ? 'Tentative rehearsal' : kind === 'Dress' ? 'Dress rehearsal' : 'Next rehearsal';
  const notes = item && planNotes(item.targets.trim(), targets);
  const day = item && spokenDay(item.day, today);
  return <section className="vh-next" aria-labelledby="vh-next-title">
    <h2 id="vh-next-title">{headline}</h2>
    {item ? <Link className="vh-next-day" to={schedule(item.day)}>
      <time dateTime={item.day}>{day}</time>
      <span>{item.time || 'Time TBD'}</span>
      {item.room && <span>{item.room}</span>}
      {day !== monthDay.format(fromIso(item.day)) && <small>{monthDay.format(fromIso(item.day))}</small>}
    </Link> : <p role="status">{status}</p>}
    {item && targets.length > 0 && <div>
      <p className="vh-rate-hint">How does each song feel? 1 is shaky, 5 is ready.</p>
      <PlanSongs targets={targets} rating={rating} />
    </div>}
    {item && notes && (notes.length <= 180 ? <p className="vh-notes">{notes}</p> :
      <details key={item.id}><summary>Rehearsal notes</summary><p className="vh-notes">{notes}</p></details>)}
    {targets[0] && <Link className="vh-go" to={targetPracticeUrl(targets[0], Boolean(targets[0].startMeasure))}>
      <Play size={16} fill="currentColor" aria-hidden="true" />Start practicing
    </Link>}
  </section>;
}

function HomeCalendar({ rehearsals, events, today }: { rehearsals: Rehearsal[]; events: HubEvent[]; today: string }) {
  const [month, setMonth] = useState(today.slice(0, 7));
  const navigate = useNavigate();
  const { byDay } = useMemo(() => buildSchedule(rehearsals, events), [rehearsals, events]);
  return <section className="vh-calendar" aria-labelledby="vh-calendar-title">
    <div className="vh-head">
      <h2 id="vh-calendar-title" aria-live="polite">{monthLabel.format(fromIso(month + '-01'))}</h2>
      {month !== today.slice(0, 7) && <button type="button" className="vh-text" onClick={() => setMonth(today.slice(0, 7))}>Today</button>}
      <button type="button" className="vh-icon" aria-label="Previous month" onClick={() => setMonth(stepMonth(month, -1))}>
        <ChevronLeft size={20} aria-hidden="true" /></button>
      <button type="button" className="vh-icon" aria-label="Next month" onClick={() => setMonth(stepMonth(month, 1))}>
        <ChevronRight size={20} aria-hidden="true" /></button>
    </div>
    <MonthGrid month={month} byDay={byDay} today={today} choose={day => navigate(schedule(day))} />
  </section>;
}

function Upcoming({ items }: { items: Entry[] }) {
  if (!items.length) return null;
  return <section className="vh-upcoming" aria-labelledby="vh-up-label">
    <div className="vh-head"><h2 id="vh-up-label">Coming up</h2><Link className="vh-text" to={schedule()}>Full schedule</Link></div>
    <ul>{items.map(item => <li key={item.day + item.id}>
      <Link to={'targets' in item ? schedule(item.day) : item.path} data-category={entryCategory(item)}>
        <strong>{entryTitle(item)}</strong>
        <small>{[shortDay.format(fromIso(item.day)), 'targets' in item ? item.time : item.displayTime,
          'targets' in item && rehearsalType(item) !== 'Due date' ? item.room : ''].filter(Boolean).join(' · ')}</small>
      </Link>
    </li>)}</ul>
  </section>;
}

const filters = ['All songs', 'Favorites', 'Needs work'] as const;
function Songs({ songs, settings, rating, featured, status }: {
  songs: Song[]; settings: HubSettings; rating: (song: Song) => ReactNode; featured: Set<string>; status: string;
}) {
  const [filter, setFilter] = useState<typeof filters[number]>('All songs');
  const [query, setQuery] = useState('');
  const favorite = (song: Song) => settings.get('star:' + song.id) === true;
  const score = (song: Song) => readRating(settings.get(ratingKey(song.id)));
  const rows = songs.filter(song => (!query.trim() || matchesSong(song, query)) &&
    (filter === 'All songs' || (filter === 'Favorites' ? favorite(song) : score(song) > 0 && score(song) < 4)));
  if (filter === 'Needs work') rows.sort((a, b) => score(a) - score(b));
  // Sets, not the alphabet. The one being rehearsed next comes first.
  const sets = new Map<string, Song[]>();
  for (const song of rows) {
    const name = filter === 'Needs work' ? '' : song.collection || 'Other songs';
    sets.set(name, [...(sets.get(name) ?? []), song]);
  }
  const groups = [...sets].sort(([, a], [, b]) =>
    Number(b.some(song => featured.has(song.id))) - Number(a.some(song => featured.has(song.id))));
  return <section className="vh-songs" aria-labelledby="vh-songs-label">
    <div className="vh-head">
      <h2 id="vh-songs-label">Songs</h2>
      <label className="vh-songs-find"><Search size={18} aria-hidden="true" />
        <input type="search" aria-label="Search songs" placeholder="Search songs" value={query} onChange={event => setQuery(event.target.value)} />
      </label>
    </div>
    <div className="vh-tabs" role="group" aria-label="Show">
      {filters.map(name => <button type="button" key={name} aria-pressed={filter === name} onClick={() => setFilter(name)}>{name}</button>)}
    </div>
    {!rows.length ? <p className="vu-hub-note" role="status">{!songs.length ? status : query.trim() ? 'No songs match.'
      : filter === 'Favorites' ? 'Tap the star beside a song to keep it here.'
      : 'Songs you rate 1, 2 or 3 show up here, lowest first.'}</p>
      : groups.map(([name, list]) => <div className="vh-set" key={name}>
        {name && <h3>{name}</h3>}
        <ul aria-label={name || filter}>{list.map(song => <li key={song.id}>
          <Link to={songPracticeUrl(song, songs)}>{song.title}</Link>
          {rating(song)}
          <button type="button" className="vh-icon vh-star" aria-pressed={favorite(song)} aria-label={'Favorite ' + song.title}
            onClick={() => settings.set({ ['star:' + song.id]: !favorite(song) })}>
            <Star size={20} fill={favorite(song) ? 'currentColor' : 'none'} aria-hidden="true" /></button>
        </li>)}</ul>
      </div>)}
  </section>;
}

export function HubHome({ songs, rehearsals, events, resources, settings, failed, loadingSongs, officer }: {
  songs: Song[]; rehearsals: Rehearsal[] | null; events: HubEvent[]; resources: Resource[];
  settings: HubSettings; failed: string[]; loadingSongs: boolean; officer: boolean;
}) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const refresh = () => { if (!document.hidden) setNow(Date.now()); };
    const timer = window.setInterval(refresh, 60000);
    document.addEventListener('visibilitychange', refresh);
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', refresh); };
  }, []);
  const today = centralDate(new Date(now));
  const dates = rehearsals ?? [];
  const item = useMemo(() => nextTargetRehearsal(rehearsals ?? [], today, now), [rehearsals, today, now]);
  const targets = useMemo(() => parseRehearsalTargets(item, songs), [item, songs]);
  const upcoming = useMemo(() => [
    ...upcomingRehearsals(rehearsals ?? [], today, now).filter(date => date.id !== item?.id),
    ...events.filter(event => isListedEventUpcoming(event.slug, new Date(event.timestamp))),
  ].sort((a, b) => a.day.localeCompare(b.day)).slice(0, 4), [rehearsals, events, item, today, now]);
  const featured = useMemo(() => new Set(targets.flatMap(target => target.song?.id ?? [])), [targets]);
  const rating = (song: Song) => <RatingPicker song={song.title} value={readRating(settings.get(ratingKey(song.id)))}
    onChange={value => settings.set({ [ratingKey(song.id)]: value })} />;

  return <div className="vh-home">
    <div className="vh-main">
      <HomeCalendar rehearsals={dates} events={events} today={today} />
      <Songs songs={songs} settings={settings} rating={rating} featured={featured}
        status={failed.includes('songs') ? 'Songs unavailable.' : loadingSongs ? 'Loading songs…' : 'No songs posted yet.'} />
    </div>
    <div className="vh-side">
      <NextRehearsal item={item} today={today} targets={targets} rating={rating}
        status={failed.includes('rehearsals') ? 'Schedule unavailable.' : !rehearsals ? 'Checking dates…' : 'Nothing scheduled yet.'} />
      <Upcoming items={upcoming} />
    <section className="vh-links" aria-labelledby="vh-links-label">
      <div className="vh-head">
        <h2 id="vh-links-label">Links</h2>
        {officer && <Link className="vh-text" to="/s?view=officers&tool=links">Edit</Link>}
      </div>
      <ul>{mergeQuickLinks(resources).map(link => {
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
