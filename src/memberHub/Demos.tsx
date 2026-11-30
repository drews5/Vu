import { useCallback, useRef, useState } from 'react';
import { LiveVoting } from './LiveVoting';
import { centralDate, Rehearsals, type RehearsalSource } from './Rehearsals';
import { choices, type Choice, type LiveItem, type LiveSource, type LiveState, type LiveSong } from './liveApi';
import type { Rehearsal } from './api';

function demoVoting(): LiveSource {
  let songs: LiveSong[] = [
    { id: 'song-one', title: 'Sample opener', artist: 'Vocal U demo', videoId: 'dQw4w9WgXcQ',
      clipOne: 12, clipTwo: 50, pitch: 'Try a solo over a soft chord, then bring the group in at the chorus.',
      lyricsOne: 'Sample lyrics for clip one', lyricsTwo: 'Sample lyrics for clip two', pile: null },
    { id: 'song-two', title: 'Sample closer', artist: 'Vocal U demo', videoId: 'dQw4w9WgXcQ',
      clipOne: 23, clipTwo: 70, pitch: '', lyricsOne: '', lyricsTwo: '', pile: null },
  ];
  let session: NonNullable<LiveState['session']> = {
    id: 'demo', title: 'Repertoire vote demo', phase: 'submissions', limit: 3, votingSeconds: 15,
    round: 0, isHost: true, submitted: songs.length, submitters: 2,
  };
  let queue: LiveSong[] = [];
  let position = 0;
  let item: LiveItem | null = null;
  let history: Record<string, LiveItem['previous']> = {};
  let mine: string[] = [];

  function snapshot(): LiveState {
    if (item?.phase === 'voting' && item.closesAt && Date.parse(item.closesAt) <= Date.now()) tally();
    return { session: { ...session, submitted: songs.length }, songs: [...songs],
      mine: songs.filter(song => mine.includes(song.id)), item: item && { ...item }, serverNow: new Date().toISOString() };
  }
  function prepare() {
    const song = queue[position];
    item = song ? { id: crypto.randomUUID(), phase: 'queued', position: position + 1, queueSize: queue.length, decision: null,
      closesAt: null, song, choice: null, totals: null, previous: history[song.id] ?? [] } : null;
  }
  function tally() {
    if (!item) return;
    const votes: Choice[] = ['yes', 'yes', 'no', 'maybe', 'maybe'];
    if (item.choice) votes.push(item.choice);
    item = { ...item, phase: 'tallied', totals: { yes: votes.filter(v => v === 'yes').length,
      no: votes.filter(v => v === 'no').length, maybe: votes.filter(v => v === 'maybe').length } };
  }

  return {
    async read() { return snapshot(); },
    async act(action, fields) {
      if (action === 'create') {
        session = { ...session, ...fields, phase: 'submissions', round: 0, submitters: 0 };
        songs = []; mine = []; history = {}; item = null;
      }
      if (action === 'submit' || action === 'add') {
        const song: LiveSong = { ...fields, id: fields.id ?? crypto.randomUUID(), pile: null };
        songs = [...songs.filter(existing => existing.id !== song.id), song];
        if (action === 'submit' && !mine.includes(song.id)) mine = [...mine, song.id];
      }
      if (action === 'withdraw') { songs = songs.filter(song => song.id !== fields.id); mine = mine.filter(id => id !== fields.id); }
      if (action === 'start' || action === 'round') {
        session = { ...session, phase: 'live', round: session.round + 1 };
        queue = action === 'round' ? fields.ids.map(id => songs.find(song => song.id === id)!) : [...songs];
        position = 0;
        prepare();
      }
      if (item) {
        if (action === 'play') item = { ...item, phase: 'listening' };
        if (action === 'open') item = { ...item, phase: 'voting',
          closesAt: new Date(Date.now() + session.votingSeconds * 1000).toISOString() };
        if (action === 'vote' && item.phase === 'voting') item = { ...item, choice: fields.choice };
        if (action === 'close') tally();
        if (action === 'assign' && choices.includes(fields.choice)) {
          const updated = { ...item.song, pile: fields.choice };
          songs = songs.map(song => song.id === updated.id ? updated : song);
          item = { ...item, decision: fields.choice, song: updated };
        }
        if (action === 'advance') {
          if (item.totals) history[item.song.id] = [...item.previous, { round: session.round, totals: item.totals, decision: item.decision }];
          position++;
          prepare();
        }
      }
      if (action === 'finish') { session = { ...session, phase: 'finished' }; item = null; }
      return snapshot();
    },
  };
}

function DemoRehearsals() {
  const records = useRef<Rehearsal[]>([
    { id: 'demo-date', day: centralDate(), time: '7–9 PM', room: 'Ferguson 105', targets: 'Warm-up\nRun measures 18–32\nRecord the full set' },
  ]);
  const source = useCallback<RehearsalSource>(async (action = 'list', fields = {}) => {
    if (action === 'save' && fields.day) {
      const item: Rehearsal = {
        id: fields.id ?? crypto.randomUUID(), day: fields.day, time: fields.time ?? '', room: fields.room ?? '', targets: fields.targets ?? '',
      };
      records.current = [...records.current.filter(record => record.id !== item.id), item].sort((a, b) => a.day.localeCompare(b.day));
    }
    if (action === 'remove') records.current = records.current.filter(record => record.id !== fields.id);
    return records.current;
  }, []);
  return <Rehearsals source={source} edit />;
}

export function HubDemos() {
  const [view, setView] = useState<'voting' | 'rehearsals'>('voting');
  const [source, setSource] = useState(demoVoting);
  const [asHost, setAsHost] = useState(true);
  const [revision, setRevision] = useState(0);
  return <section className="vu-hub-officers" aria-labelledby="vu-hub-demo-title">
    <div className="vu-hub-demo-header">
      <h2 id="vu-hub-demo-title">Demos</h2>
      <p className="vu-hub-note">Try the controls here. Changes stay in the demo.</p>
      <div role="group" aria-label="Choose a demo" className="vu-hub-actions">
        <button type="button" className="vu-hub-secondary" aria-pressed={view === 'voting'} onClick={() => setView('voting')}>Voting</button>
        <button type="button" className="vu-hub-secondary" aria-pressed={view === 'rehearsals'} onClick={() => setView('rehearsals')}>Rehearsals</button>
      </div>
    </div>
    {view === 'voting' ? <>
      <div className="vu-hub-actions">
        <button className="vu-hub-secondary" aria-pressed={!asHost} onClick={() => setAsHost(!asHost)}>{asHost ? 'Show member screen' : 'Show host screen'}</button>
        <button className="vu-hub-secondary" onClick={() => {
          setSource(() => demoVoting()); setAsHost(true); setRevision(value => value + 1);
        }}>Reset voting demo</button>
      </div>
      <LiveVoting key={revision} officer={asHost} source={source} demo />
    </> : <DemoRehearsals />}
  </section>;
}
