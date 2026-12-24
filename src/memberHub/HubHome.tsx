import { useEffect, useMemo, useState } from 'react';
import { ArrowUpRight, Play, Repeat2, Search, Star, X } from 'lucide-react';
import { Link } from 'react-router-dom';
import { formatTime, matchesSong, songPracticeUrl, type Song } from '../rehearsal/catalog';
import { cleanQueue } from '../rehearsal/practiceQueue';
import { nextTargetRehearsal, parseRehearsalTargets, targetPracticeUrl, upcomingRehearsals } from '../rehearsal/targets';
import { isListedEventUpcoming } from '../utils/eventDate';
import { httpsLink, type PracticeData, type RecommendedSongInfo, type Rehearsal, type Resource } from './api';
import { personalMusic } from './hubMusic';
import { mergeQuickLinks } from './quickLinks';
import { rehearsalType } from './rehearsalTypes';
import { centralDate, type HubEvent } from './upcomingEvents';
import './hub-home.css';

type Props = {
  songs: Song[]; rehearsals: Rehearsal[] | null; practice: PracticeData | null;
  events: HubEvent[]; activePart: string; recommended: RecommendedSongInfo | null;
  resources: Resource[]; loadingSongs: boolean; failed: string[]; officer: boolean; busy: boolean;
  onSetRecommended: (id: string) => Promise<void>;
};

const nextLabel = new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'short', day: 'numeric', timeZone: 'UTC' });
const month = new Intl.DateTimeFormat('en-US', { month: 'short', timeZone: 'UTC' });
const weekday = new Intl.DateTimeFormat('en-US', { weekday: 'short', timeZone: 'UTC' });
const asDate = (day: string) => new Date(day + 'T00:00:00Z');
const schedule = (day?: string) => '/s?view=rehearsals' + (day ? '&day=' + day : '');
const room = '/rehearsal';

// Say how close a rehearsal is, which matters more than its date.
function daysAway(day: string, today: string) {
  const days = Math.round((asDate(day).getTime() - asDate(today).getTime()) / 86400000);
  return days === 1 ? 'tomorrow' : days > 1 && days < 15 ? 'in ' + days + ' days' : '';
}

function RehearsalPlan({ item, today, targets, status }: {
  item?: Rehearsal; today: string; targets: ReturnType<typeof parseRehearsalTargets>; status: string;
}) {
  const kind = item && rehearsalType(item);
  const headline = kind === 'Tentative' ? 'Tentative rehearsal' : kind === 'Dress' ? 'Dress rehearsal'
    : item?.day === today ? 'Today’s rehearsal' : 'Next rehearsal';
  const notes = item?.targets.trim();
  return <section className="vh-plan" aria-labelledby="vh-plan-title">
    <div className="vh-panel-title">
      <h2 id="vh-plan-title">{headline}</h2>
      {item && daysAway(item.day, today) && <span className="vh-when">{daysAway(item.day, today)}</span>}
    </div>
    {item ? <Link className="vh-day" to={schedule(item.day)}>
      <time dateTime={item.day}>{nextLabel.format(asDate(item.day))}</time>
      <span>{[item.time || 'Time TBD', item.room].filter(Boolean).join(' · ')}</span>
    </Link> : <p role="status">{status}</p>}
    {item && (targets.length > 0 || notes) && <div className="vh-plan-body">
      {targets.length > 0 && <ol aria-label="Practice order">
        {targets.map((target, i) => <li key={target.id}>
          <Link to={targetPracticeUrl(target)}>
            <span className="vh-index">{i + 1}</span>
            <strong>{target.songLabel}</strong>
            <span className="vh-measure">{target.label}</span>
          </Link>
          <Link to={targetPracticeUrl(target, true)} title="Loop this section"
            aria-label={'Loop ' + target.songLabel + ' ' + target.label}>
            <Repeat2 size={18} strokeWidth={1.5} aria-hidden="true" />
          </Link>
        </li>)}
      </ol>}
      {notes && (!targets.length && notes.length <= 180 ? <p className="vh-notes">{notes}</p> :
        <details key={item.id}><summary>Rehearsal notes</summary><p className="vh-notes">{notes}</p></details>)}
    </div>}
    {item && targets.length > 0 && <Link className="vh-plan-start" to={room + '?plan=' + encodeURIComponent(item.id)}>
      <Play size={18} fill="currentColor" aria-hidden="true" />Start practice plan
    </Link>}
  </section>;
}

function Practice({ songs, activePart, recommended, officer, busy, onSetRecommended,
  practice, loadingSongs, failed, music, fallback }: Omit<Props, 'events'|'rehearsals'|'resources'> & {
    music: ReturnType<typeof personalMusic>; fallback?: Song;
  }) {
  const [editing, setEditing] = useState(false);
  const choice = songs.find(song => song.id === recommended?.songId);
  const resume = music.last ?? fallback ?? choice ?? songs[0];
  const queue = cleanQueue(practice?.settings['score-part:queue'], songs);
  const jump = music.position ? '&t=' + music.position : '';
  return <section className="vh-panel vh-practice" aria-labelledby="vh-practice-label">
    <div className="vh-panel-title">
      <h2 id="vh-practice-label">Your practice</h2>
    </div>
    {resume ? <Link to={songPracticeUrl(resume, songs) + jump} className="vh-resume">
      <strong>{resume.title}</strong>
      <span>{activePart}{music.position ? ' · ' + formatTime(music.position) : ''}</span>
      <span className="vh-resume-action"><Play size={16} fill="currentColor" aria-hidden="true" />{music.last ? 'Resume' : 'Practice'}</span>
    </Link> : <p className="vu-hub-note" role="status">{failed.includes('songs') ? 'Library unavailable'
      : loadingSongs ? 'Checking your library…' : 'No songs posted yet'}</p>}
    <Link className="vh-subaction" to={room + '?queue=1'}>
      Practice queue
      {queue.length > 0 && <small>{queue.length} {queue.length === 1 ? 'item' : 'items'}</small>}
    </Link>
    {(choice || (officer && songs.length > 0)) && <div className="vh-pick">
      {editing && officer ? <>
        <label>Director’s pick
          <select autoFocus aria-label="Choose music director pick" value={choice?.id ?? ''} disabled={busy}
            onChange={event => {
              setEditing(false);
              void onSetRecommended(event.target.value);
            }}>
            <option value="" disabled>Choose a song</option>
            {songs.map(song => <option key={song.id} value={song.id}>{song.title} · {song.collection}</option>)}
          </select>
        </label>
        <button type="button" aria-label="Cancel pick" onClick={() => setEditing(false)}><X size={18} strokeWidth={1.5} /></button>
      </> : <>
        {choice && <Link to={songPracticeUrl(choice, songs)}>
          <span>Director’s pick</span><small>{choice.title}</small>
        </Link>}
        {officer && <button type="button" aria-label={choice ? 'Change director’s pick' : 'Choose a director’s pick'}
          disabled={busy} onClick={() => setEditing(true)}>
          {choice ? 'Change' : 'Choose a director’s pick'}
        </button>}
      </>}
    </div>}
  </section>;
}

type Filter = 'All' | 'Recent' | 'Starred' | 'Bookmarks';
function SongLibrary({ songs, music }: { songs: Song[]; music: ReturnType<typeof personalMusic> }) {
  const [filter, setFilter] = useState<Filter>('All');
  const [query, setQuery] = useState('');
  const [expanded, setExpanded] = useState(false);
  const q = query.trim();
  const matches = filter === 'Bookmarks' ? music.bookmarks
    .filter(item => !q || matchesSong(item.song, q) || item.title.toLowerCase().includes(q.toLowerCase()))
    .map(item => ({ ...item, info: item.song.title + ' · ' + item.position })) :
    (filter === 'Recent' ? music.recent : songs)
      .filter(song => (filter !== 'Starred' || music.starred(song)) && (!q || matchesSong(song, q)))
      .map(song => ({ song, title: song.title, path: songPracticeUrl(song, songs), info: song.collection }));
  const limit = 5;
  return <section className="vh-panel vh-music" aria-labelledby="vh-songs-label">
    <div className="vh-panel-title">
      <h2 id="vh-songs-label">Song library</h2>
      <label className="vh-music-find">
        <Search size={18} strokeWidth={1.5} aria-hidden="true" />
        <input type="search" aria-label="Search the song library" placeholder="Filter songs" value={query}
          onChange={event => setQuery(event.target.value)} />
      </label>
    </div>
    <div className="vh-filter" role="group" aria-label="Library filters">
      {(['All', 'Recent', 'Starred', 'Bookmarks'] as const).map(tab => <button type="button" key={tab}
        onClick={() => { setFilter(tab); setExpanded(false); }} aria-pressed={filter === tab}>{tab}</button>)}
    </div>
    <ul className="vh-music-results" aria-label={filter === 'Bookmarks' ? 'Recent bookmarks' : 'Songs'}>
      {(q || expanded ? matches : matches.slice(0, limit)).map((item, i) =>
        <li key={item.path + ':' + i}>
          <Link to={item.path}>
            <strong>{item.title}
              {music.starred(item.song) && <Star size={18} strokeWidth={1.5} aria-label="Starred" />}
            </strong>
            <small>{item.info}</small>
          </Link>
        </li>)}
    </ul>
    {!matches.length && <p className="vu-hub-note" role="status">
      {q ? 'No matches in this view.' : filter === 'Starred' ? 'Star a song in the practice room to see it here.'
        : filter === 'Bookmarks' ? 'Add bookmarks while practicing to jump back to recent passages.' : 'No recent songs yet.'}
      {' '}<button type="button" className="vh-text-button" onClick={() => { setFilter('All'); setQuery(''); }}>Show all songs</button>
    </p>}
    {!q && matches.length > limit && <button type="button" className="vh-text-button" aria-expanded={expanded}
      onClick={() => setExpanded(!expanded)}>{expanded ? 'Show fewer' : 'Show all ' + matches.length}</button>}
    {filter === 'Bookmarks' && !!matches.length && <p className="vu-hub-note">Open a song for all its bookmarks</p>}
  </section>;
}

function Upcoming({ dates, events }: { dates: Rehearsal[]; events: HubEvent[] }) {
  const scheduleItems = dates.map(item => {
    const kind = rehearsalType(item);
    const due = kind === 'Due date';
    const notes = item.targets.replace(/\s+/g, ' ').trim();
    const title = due ? notes.replace(/^due[: ]+/i, '') || 'Deadline' : kind === 'Tentative' ? 'Tentative rehearsal' :
      kind === 'Dress' ? 'Dress rehearsal' : kind;
    return { id: 'date:' + item.id, day: item.day, title, due, path: schedule(item.day), summary: due ? '' : notes,
      info: [weekday.format(asDate(item.day)), item.time, due ? '' : item.room].filter(Boolean).join(' · ') };
  });
  const publicEvents = events.filter(item => isListedEventUpcoming(item.slug, new Date(item.timestamp)))
    .map(item => ({ id: 'event:' + item.id, day: item.day, title: item.title, path: item.path,
      due: false, summary: '', info: [item.displayTime, item.location].filter(Boolean).join(' · ') }));
  const items = [...scheduleItems.slice(0, 4), ...publicEvents.slice(0, 1)].sort((a, b) => a.day.localeCompare(b.day));
  return <section className="vh-panel vh-upcoming" aria-labelledby="vh-up-label">
    <div className="vh-panel-title">
      <h2 id="vh-up-label">Coming up</h2>
      <Link to="/events">Public events</Link>
    </div>
    {items.length ? <ul>{items.map(item => <li key={item.id}>
      <Link to={item.path} data-due={item.due}>
        <time dateTime={item.day}>{month.format(asDate(item.day))} {Number(item.day.slice(8))}</time>
        <span>
          <strong>{item.due ? 'Due · ' : ''}{item.title}</strong>
          <small>{item.info}</small>
          {item.summary && <small className="vh-note-snippet">{item.summary}</small>}
        </span>
      </Link>
    </li>)}</ul> : <p className="vu-hub-note">No other dates posted yet.</p>}
  </section>;
}

export function HubHome(props: Props) {
  const { songs, rehearsals, practice, events, resources, failed, officer } = props;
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
  return <div className="vh-home">
    <RehearsalPlan item={item} today={today} targets={targets}
      status={failed.includes('rehearsals') ? 'Schedule unavailable.' : !rehearsals ? 'Checking dates…' : 'No rehearsal scheduled yet.'} />
    <Practice {...props} music={music} fallback={targets[0]?.song} />
    <Upcoming dates={dates} events={events} />
    {songs.length > 0 && <SongLibrary songs={songs} music={music} />}
    <section className="vh-panel vh-resources" aria-labelledby="vh-links-label">
      <div className="vh-panel-title">
        <h2 id="vh-links-label">Quick links</h2>
        {officer && <Link to="/s?view=officers&tool=links">Edit</Link>}
      </div>
      <ul>{mergeQuickLinks(resources).map(link => {
        const url = httpsLink(link.url);
        return url && <li key={link.id}>
          <a href={url} target="_blank" rel="noreferrer">
            <span><strong>{link.label}</strong>{link.detail && <small>{link.detail}</small>}</span>
            <ArrowUpRight size={18} strokeWidth={1.5} aria-hidden="true" />
          </a>
        </li>;
      })}</ul>
    </section>
  </div>;
}
