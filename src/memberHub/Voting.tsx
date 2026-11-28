import { useState, type FormEvent } from 'react';
import { Check, CircleCheck, ListMusic, Music2, Plus, Vote } from 'lucide-react';
import { httpsLink, type HubState, type Round, type RunAction, type Song } from './api';

export const phaseLabel = {
  suggestions: 'Taking suggestions',
  voting: 'Voting open',
  closed: 'Voting closed',
  published: 'Results posted',
};

export function SongName({ song }: { song: Song }) {
  const link = httpsLink(song.url);
  return <div className="vu-hub-song-name">
    <strong>{song.title}</strong>
    <span>{song.artist}{link && <> · <a href={link} target="_blank" rel="noreferrer" aria-label={`Listen to ${song.title} (opens in a new tab)`}>Listen</a></>}</span>
  </div>;
}

export function SongFields() {
  return <>
    <div className="vu-hub-fields">
      <label>Song title<input name="title" required maxLength={100} /></label>
      <label>Artist<input name="artist" required maxLength={100} /></label>
    </div>
    <label>Listening link <span>(optional)</span>
      <input name="url" type="url" inputMode="url" placeholder="https://" pattern="https://.+" maxLength={1000} />
    </label>
  </>;
}

export function SuggestionForm({ roundId, run, busy, done }: {
  roundId: string; run: RunAction; busy: boolean; done?: () => void;
}) {
  const [status, setStatus] = useState('');
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = new FormData(form);
    const url = String(fields.get('url') ?? '').trim();
    if (url && !httpsLink(url)) {
      setStatus('Enter a valid HTTPS listening link.');
      return;
    }
    setStatus('');
    try {
      await run('suggest', { roundId, title: String(fields.get('title')), artist: String(fields.get('artist')), url });
      form.reset();
      setStatus('Suggestion sent.');
      done?.();
    } catch { /* The hub displays the request error. */ }
  }

  return <form className="vu-hub-form" onSubmit={submit}>
    <SongFields />
    <div className="vu-hub-actions">
      <button className="vu-hub-button" disabled={busy}><Plus size={17} /> Add song</button>
      <span role="status">{status}</span>
    </div>
  </form>;
}

function SongBallot({ round, run, busy }: { round: Round; run: RunAction; busy: boolean }) {
  const [picks, setPicks] = useState(round.picks);
  const [saved, setSaved] = useState(round.picks);
  const [status, setStatus] = useState('');
  const limit = Math.min(round.maxPicks, round.songs.length);
  const unchanged = picks.length === saved.length && picks.every(id => saved.includes(id));

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    try {
      await run('vote', { roundId: round.id, picks });
      setSaved(picks);
      setStatus(picks.length ? 'Ballot saved.' : 'Ballot withdrawn.');
    } catch { /* The hub displays the request error. */ }
  }

  return <form onSubmit={submit} className="vu-hub-form">
    <fieldset>
      <legend>{limit === 1 ? 'Choose one song' : `Choose up to ${limit} songs`}</legend>
      <p className="vu-hub-note">You can change your picks until voting closes.</p>
      <ul className="vu-hub-list vu-hub-ballot-list">
        {round.songs.map(song => {
          const picked = picks.includes(song.id);
          const link = httpsLink(song.url);
          return <li key={song.id} className={picked ? 'is-selected' : ''}>
            <label className="vu-hub-check">
              <input type="checkbox" aria-label={`Vote for ${song.title} by ${song.artist}`}
                checked={picked} disabled={busy || (!picked && picks.length >= limit)}
                onChange={() => {
                  setStatus('');
                  setPicks(current => picked ? current.filter(id => id !== song.id) : [...current, song.id]);
                }} />
              <span className="vu-hub-song-name"><strong>{song.title}</strong><span>{song.artist}</span></span>
            </label>
            {link && <a className="vu-hub-listen" href={link} target="_blank" rel="noreferrer"
              aria-label={`Listen to ${song.title} (opens in a new tab)`}>Listen</a>}
          </li>;
        })}
      </ul>
    </fieldset>
    <div className="vu-hub-actions vu-hub-ballot-actions">
      <span aria-live="polite">{picks.length} of {limit} selected</span>
      <button className="vu-hub-button" disabled={unchanged || busy}>
        <Check size={17} /> {picks.length === 0 && saved.length > 0 ? 'Withdraw ballot' : 'Save ballot'}
      </button>
      <span role="status">{status || (unchanged && saved.length > 0 ? 'Ballot saved.' : '')}</span>
    </div>
  </form>;
}

export function Voting({ hub, round, run, busy, selected, select }: {
  hub: HubState; round: Round | null; run: RunAction; busy: boolean;
  selected: string; select: (id: string) => void;
}) {
  const archive = selected && hub.round?.phase === 'published' ? [hub.round, ...hub.archive] : hub.archive;
  const options = round && selected ? [round, ...archive] : archive;
  const top = round?.songs[0]?.votes ?? 0;
  return <section className="vu-hub-card vu-hub-vote" aria-labelledby="vu-hub-vote-title">
    <div className="vu-hub-section-heading">
      <div className="vu-hub-icon"><Vote size={21} /></div>
      <h2 id="vu-hub-vote-title">Song voting</h2>
      {options.length > 0 && <label className="vu-hub-archive">
        <span>Round</span>
        <select value={selected} onChange={event => select(event.target.value)} disabled={busy}>
          <option value="">{hub.round?.phase === 'published' ? 'Latest results' : 'Current round'}</option>
          {options.filter((item, index) => options.findIndex(other => other.id === item.id) === index)
            .map(item => <option key={item.id} value={item.id}>{item.title}</option>)}
        </select>
      </label>}
    </div>

    {!round ? <div className="vu-hub-empty"><ListMusic size={26} /><p>No song vote is open right now.</p></div> : <>
      <div className="vu-hub-round-heading">
        <h3>{round.title}</h3><span className="vu-hub-phase">{phaseLabel[round.phase]}</span>
      </div>
      {round.phase === 'suggestions' && <>
        <p className="vu-hub-note">What should we sing? Officers review suggestions before putting them on the ballot.</p>
        <SuggestionForm key={round.id} roundId={round.id} run={run} busy={busy} />
        {round.songs.length > 0 && <div className="vu-hub-suggestions">
          <h4>Suggestions</h4>
          <ul className="vu-hub-list">
            {round.songs.map(song => <li key={song.id}><Music2 size={17} /><SongName song={song} />
              <span>{song.accepted === true ? 'On ballot' : song.accepted === false ? 'Passed' : 'In review'}</span>
            </li>)}
          </ul>
        </div>}
      </>}
      {round.phase === 'voting' && <SongBallot key={round.id} round={round} run={run} busy={busy} />}
      {round.phase === 'closed' && <div className="vu-hub-empty"><CircleCheck size={26} />
        <p>{round.picks.length > 0 ? 'Your ballot was saved. ' : ''}Results will appear here when officers post them.</p>
      </div>}
      {round.phase === 'published' && <>
        <p className="vu-hub-note">{round.ballotCount} {round.ballotCount === 1 ? 'ballot' : 'ballots'} submitted</p>
        <ol className="vu-hub-list vu-hub-tallies">
          {round.songs.map(song => <li key={song.id}>
            <div className="vu-hub-tally"><SongName song={song} /><strong>{song.votes} {song.votes === 1 ? 'vote' : 'votes'}</strong></div>
            <div className="vu-hub-bar" aria-hidden="true"><span style={{ width: top ? `${Number(song.votes) / top * 100}%` : '0%' }} /></div>
          </li>)}
        </ol>
      </>}
    </>}
  </section>;
}
