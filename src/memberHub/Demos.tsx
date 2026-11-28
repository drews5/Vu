import { useCallback, useRef, useState } from 'react';
import { OfficerVoting } from './Officers';
import { Rehearsals, centralDate, type RehearsalSource } from './Rehearsals';
import { Voting } from './Voting';
import type { HubState, Rehearsal, Round, RunAction, Song } from './api';

function demoSong(id: string, title: string, artist: string, suggestedBy = 'Demo singer'): Song {
  return { id, title, artist, suggestedBy, url: null, accepted: null, votes: null };
}

function demoRound(): Round {
  return {
    id: 'demo-round', title: 'Demo repertoire vote', phase: 'suggestions', maxPicks: 2, picks: [], ballotCount: 0,
    songs: [
      demoSong('dog-days', 'Dog Days Are Over', 'Florence + the Machine'),
      demoSong('hard-times', 'Hard Times', 'Paramore'),
      demoSong('silk', 'Silk Chiffon', 'MUNA'),
    ],
  };
}

function VotingDemo() {
  const [round, setRound] = useState<Round | null>(demoRound);
  const [sampleBallots, setSampleBallots] = useState<string[][]>([]);
  const [error, setError] = useState('');

  function reset() {
    setRound(demoRound());
    setSampleBallots([]);
    setError('');
  }

  const run: RunAction = async (...action) => {
    setError('');
    const [kind, fields] = action;
    if (kind === 'createRound') {
      setRound({ ...demoRound(), id: crypto.randomUUID(), title: fields.title, maxPicks: fields.maxPicks, songs: [] });
      setSampleBallots([]);
    } else if (round) {
      switch (kind) {
        case 'suggest': {
          if (round.songs.some(song => song.title.toLowerCase() === fields.title.trim().toLowerCase() &&
            song.artist.toLowerCase() === fields.artist.trim().toLowerCase())) {
            const message = 'That song is already on the list.';
            setError(message);
            throw new Error(message);
          }
          const song = { ...demoSong(crypto.randomUUID(), fields.title.trim(), fields.artist.trim(), 'You'), url: fields.url || null };
          setRound({ ...round, songs: [...round.songs, song] });
          break;
        }
        case 'review':
          setRound({ ...round, songs: round.songs.map(song => song.id === fields.id ? { ...song, accepted: fields.accepted } : song) });
          break;
        case 'vote':
          setRound({ ...round, picks: fields.picks, ballotCount: sampleBallots.length + Number(fields.picks.length > 0) });
          break;
        case 'phase': {
          const phase = fields.phase;
          if (phase === 'cancelled') { setRound(null); setSampleBallots([]); break; }
          const ballots = [...sampleBallots, round.picks].filter(picks => picks.length);
          const songs = round.songs.filter(song => song.accepted);
          setRound({
            ...round, phase, ballotCount: ballots.length,
            songs: phase === 'closed' ? songs.map(song => ({
              ...song, votes: ballots.filter(picks => picks.includes(song.id)).length,
            })).sort((a, b) => b.votes - a.votes || a.title.localeCompare(b.title)) : songs,
          });
          break;
        }
      }
    }
    return { issuedCode: null };
  };

  function addSampleBallots() {
    if (!round || round.phase !== 'voting') return;
    const ids = round.songs.map(song => song.id);
    const ballots = [ids.slice(0, round.maxPicks), ids.slice(-round.maxPicks), ids.slice(0, 1)];
    setSampleBallots(ballots);
    setRound({ ...round, ballotCount: ballots.length + Number(round.picks.length > 0) });
  }

  const hub: HubState = {
    member: { id: 'demo-member', name: 'Demo singer', role: 'member', canManageRoster: false },
    people: null, resources: [], archive: [], round,
  };

  return <>
    <div className="vu-hub-actions">
      <button type="button" className="vu-hub-secondary" onClick={reset}>Reset voting demo</button>
      {round?.phase === 'voting' && <button type="button" className="vu-hub-secondary" onClick={addSampleBallots} disabled={sampleBallots.length > 0}>
        Add three sample ballots
      </button>}
    </div>
    {error && <p className="vu-hub-error" role="alert">{error}</p>}
    <div className="vu-hub-demo-panels">
      <OfficerVoting key={round?.id ?? 'new'} round={round} run={run} busy={false} demo />
      <Voting hub={hub} round={round} run={run} busy={false} selected="" select={() => {}} />
    </div>
  </>;
}

function DemoRehearsals() {
  const records = useRef<Rehearsal[]>([
    { id: 'demo-date', day: centralDate(), time: '7–9 PM', room: 'Ferguson 123', targets: 'Warm-up\nRun measures 18–32\nRecord the full set' },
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
  return <section className="vu-hub-officers" aria-labelledby="vu-hub-demo-title">
    <div className="vu-hub-demo-header">
      <h2 id="vu-hub-demo-title">Demos</h2>
      <p className="vu-hub-note">Try the controls here. Changes stay in the demo.</p>
      <div role="group" aria-label="Choose a demo" className="vu-hub-actions">
        <button type="button" className="vu-hub-secondary" aria-pressed={view === 'voting'} onClick={() => setView('voting')}>Voting</button>
        <button type="button" className="vu-hub-secondary" aria-pressed={view === 'rehearsals'} onClick={() => setView('rehearsals')}>Rehearsals</button>
      </div>
    </div>
    <div hidden={view !== 'voting'} className="vu-hub-demo-view"><VotingDemo /></div>
    <div hidden={view !== 'rehearsals'}><DemoRehearsals /></div>
  </section>;
}
