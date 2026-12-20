import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { ArrowUpRight, Bookmark, CalendarDays, ChevronRight, FileText, Headphones, Link2, ListMusic, Music2, Repeat2, Search, ShieldCheck, X } from 'lucide-react';
import { Link } from 'react-router-dom';
import { matchesSong, songPracticeUrl, type Song } from '../rehearsal/catalog';
import { targetPracticeUrl, upcomingRehearsals } from '../rehearsal/targets';
import { httpsLink, type PracticeData, type Rehearsal, type Resource } from './api';
import { personalMusic } from './hubMusic';
import { mergeQuickLinks } from './quickLinks';
import { rehearsalType } from './rehearsalTypes';
import { centralDate } from './upcomingEvents';
import './hub-search.css';

type Result = { path: string; title: string; detail: string; Icon: typeof Search };

function plain(value: string) {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[’']/g, '');
}

// Handle an explicit range such as “Body m. 12–16”. Index the visible
// catalog only. A title shared by two arrangements must list both versions.
function passages(query: string, songs: Song[], last?: Song): Result[] {
  const range = /^(?:(.*?)\s+)?(?:mm?|measures?|bars?)\.?\s*(\d{1,4})(?:\s*(?:[-–—]|to|through)\s*(\d{1,4}))?$/i.exec(query.trim());
  if (!range) return [];
  const name = plain(range[1] ?? '');
  const start = Number(range[2]);
  const end = range[3] ? Number(range[3]) : undefined;
  if (!start || (end !== undefined && end < start)) return [];
  const exact = songs.filter(song => plain(song.title) === name);
  const matches = name ? (exact.length ? exact : songs.filter(song => matchesSong(song, name))) : (last ? [last] : []);
  return matches.flatMap(song => {
    const label = 'm. ' + start + (end ? '–' + end : '');
    const target = {
      id: song.id, song, songLabel: song.title, startMeasure: start,
      endMeasure: end, fullSong: false, label,
    };
    const detail = [label, song.collection].filter(Boolean).join(' · ');
    return [
      { path: targetPracticeUrl(target), title: 'Open ' + song.title, detail, Icon: Music2 },
      ...(end ? [{ path: targetPracticeUrl(target, true), title: 'Loop ' + song.title, detail, Icon: Repeat2 }] : []),
    ];
  });
}

export default function HubSearch({ songs, resources, rehearsals, officer, practice, close }: {
  songs: Song[]; resources: Resource[]; rehearsals: Rehearsal[]; officer: boolean;
  practice: PracticeData | null; close: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const resultsRef = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState('');
  const music = personalMusic(songs, practice);
  const term = plain(query.trim());
  const matches = (result: Result) => {
    const haystack = plain(result.title + ' ' + result.detail);
    return term.split(/\s+/).every(word => haystack.includes(word));
  };
  const pages: Result[] = [
    { path: '/s?view=rehearsals', title: 'Schedule', detail: 'Calendar and rehearsal notes', Icon: CalendarDays },
    { path: '/s?view=forms', title: 'Forms', detail: 'Open forms and song voting', Icon: FileText },
    { path: '/rehearsal?library=1', title: 'Practice room', detail: 'Song library and scores', Icon: Headphones },
    { path: '/rehearsal?queue=1', title: 'Practice queue', detail: 'Your saved order', Icon: ListMusic },
    ...(officer ? [
      { path: '/s?view=officers', title: 'Officer tools', detail: 'Edit rehearsals', Icon: ShieldCheck },
      { path: '/s?view=officers&tool=links', title: 'Edit links', detail: 'Member resources', Icon: Link2 },
      { path: '/rehearsal?upload=1', title: 'Upload song', detail: 'Practice room', Icon: Music2 },
    ] : []),
  ];
  const cues: Result[] = music.bookmarks.map(mark => ({
    path: mark.path, title: mark.title, detail: mark.song.title + ' · ' + mark.position, Icon: Bookmark,
  }));
  const links: Result[] = mergeQuickLinks(resources).flatMap(link => {
    const path = httpsLink(link.url);
    return path ? [{ path, title: link.label, detail: link.detail || new URL(path).hostname, Icon: Link2 }] : [];
  });
  const dates: Result[] = upcomingRehearsals(rehearsals, centralDate()).map(item => ({
    path: '/s?view=rehearsals&day=' + item.day, title: rehearsalType(item) + ' · ' + new Date(item.day + 'T00:00:00Z')
      .toLocaleDateString('en-US', { month: 'short', day: 'numeric', weekday: 'short', timeZone: 'UTC' }),
    detail: [item.room, item.time, item.targets].filter(Boolean).join(' · '), Icon: CalendarDays,
  }));
  const tracks: Result[] = (term ? songs.filter(song => matchesSong(song, term)) : music.recent.slice(0, 3))
    .map(song => ({ path: songPracticeUrl(song, songs), title: song.title, detail: song.collection, Icon: Music2 }));

  const groups = [
    { label: 'Go to measure', rows: passages(query, songs, music.last) },
    { label: term ? 'Songs' : 'Recent songs', rows: tracks },
    { label: 'Go to', rows: pages.filter(matches) },
    { label: 'Bookmarks', rows: cues.filter(matches) },
    { label: 'Quick links', rows: links.filter(matches) },
    { label: 'Upcoming dates', rows: dates.filter(matches) },
  ];
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    input.current?.focus();
    return () => el.close();
  }, []);

  function navigate(event: KeyboardEvent<HTMLDialogElement>) {
    if (event.nativeEvent.isComposing) return;
    const results = [...event.currentTarget.querySelectorAll('a')];
    if (!results.length) return;
    if (event.key === 'Enter' && event.target === input.current) {
      event.preventDefault();
      results[0].click();
    }
    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
    event.preventDefault();
    const index = results.indexOf(event.target as HTMLAnchorElement);
    const target = event.key === 'ArrowDown' ? index + 1 : index < 0 ? results.length - 1 : index - 1;
    (results[target] ?? input.current)?.focus();
  }

  return <dialog className="vh-search" ref={dialog} onKeyDown={navigate}
    onCancel={close} onClick={event => { if (event.target === dialog.current) close(); }} aria-label="Search the hub">
    <div className="vh-query">
      <Search size={21} aria-hidden="true" />
      <input type="search" value={query} autoComplete="off" ref={input}
        aria-label="Search songs, bookmarks, dates and links" placeholder="Songs, bookmarks, dates, links…"
        onChange={event => { setQuery(event.target.value); resultsRef.current?.scrollTo(0, 0); }} />
      <button type="button" aria-label="Close search" onClick={close}><X size={19} /></button>
    </div>
    <div className="vh-results" ref={resultsRef}>
      {!term && !!songs.length && <p className="vh-search-hint">
        Jump to a passage with “{(music.last ?? songs[0]).title} m. 12–16”.
      </p>}
      {groups.every(group => !group.rows.length) && <p role="status">No matches. Try a song, room or link name.</p>}
      {groups.map(group => group.rows.length > 0 && <section key={group.label}>
        <h2>{group.label}</h2>
        {group.rows.map(({ title, detail, path, Icon }, i) => {
          const outside = path.startsWith('https:');
          const content = <>
            <Icon size={18} aria-hidden="true" /><span><strong>{title}</strong><small>{detail}</small></span>
            {outside ? <ArrowUpRight size={16} aria-hidden="true" /> : <ChevronRight size={16} aria-hidden="true" />}
          </>;
          return outside ? <a key={path + i} onClick={close} href={path} target="_blank" rel="noreferrer">{content}</a> :
            <Link key={path + i} onClick={close} to={path}>{content}</Link>;
        })}
      </section>)}
    </div>
  </dialog>;
}
