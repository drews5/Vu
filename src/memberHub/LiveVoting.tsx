import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { choices, liveSource, pollVisible, timestamp, timeLabel, youtubeId, type LiveCommand, type LiveItem,
  type LiveSession, type LiveSong, type LiveSource, type LiveState, type Totals } from './liveApi';

const ClipPlayback = lazy(() => import('./ClipPlayback').then(module => ({ default: module.ClipPlayback })));
const label = (choice: string) => choice.charAt(0).toUpperCase() + choice.slice(1);
type Run = (...command: LiveCommand) => Promise<boolean>;

function SongForm({ sessionId, song, run, busy, close, add }: {
  sessionId: string; song?: LiveSong; run: Run; busy: boolean; close: () => void; add?: boolean;
}) {
  const [error, setError] = useState('');
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const field = (name: string) => String(data.get(name) ?? '').trim();
    const videoId = youtubeId(field('youtube'));
    const clipOne = timestamp(field('first'));
    const clipTwo = timestamp(field('second'));
    if (!videoId) { setError('Paste a YouTube link to a single video.'); return; }
    if (clipOne === null || clipTwo === null || clipOne === clipTwo) {
      setError('Enter two different start times, such as 0:45 and 1:30.'); return;
    }
    if (!field('title') || !field('artist')) { setError('Enter the song title and artist.'); return; }
    setError('');
    if (await run(add ? 'add' : 'submit', { sessionId, id: song?.id, title: field('title'), artist: field('artist'),
      videoId, clipOne, clipTwo, pitch: field('pitch'), lyricsOne: field('lyrics1'), lyricsTwo: field('lyrics2') })) close();
  }
  return <form className="vu-hub-form vu-live-form" onSubmit={submit}>
    <div className="vu-hub-fields">
      <label>Song title<input name="title" maxLength={100} required defaultValue={song?.title} /></label>
      <label>Artist<input name="artist" maxLength={100} required defaultValue={song?.artist} /></label>
    </div>
    <label>YouTube link<input name="youtube" type="url" maxLength={500} required
      defaultValue={song && `https://www.youtube.com/watch?v=${song.videoId}`} /></label>
    <div className="vu-hub-fields">
      <label>Clip 1 starts at<input name="first" placeholder="0:45" required defaultValue={song && timeLabel(song.clipOne)} /></label>
      <label>Clip 2 starts at<input name="second" placeholder="1:30" required defaultValue={song && timeLabel(song.clipTwo)} /></label>
    </div>
    <p className="vu-hub-note">Each clip plays for 15 seconds.</p>
    <label>Why this song? (optional)<textarea name="pitch" maxLength={400} rows={3} defaultValue={song?.pitch} /></label>
    <details className="vu-live-extra" open={song?.lyricsOne || song?.lyricsTwo ? true : undefined}>
      <summary>Clip lyrics (optional)</summary>
      <div className="vu-hub-fields">
        <label>Clip 1 lyrics<textarea name="lyrics1" rows={3} maxLength={500} defaultValue={song?.lyricsOne} /></label>
        <label>Clip 2 lyrics<textarea name="lyrics2" rows={3} maxLength={500} defaultValue={song?.lyricsTwo} /></label>
      </div>
    </details>
    {error && <p className="vu-hub-error" role="alert">{error}</p>}
    <div className="vu-hub-actions">
      <button className="vu-hub-button" disabled={busy}>{song ? 'Save changes' : 'Add song'}</button>
      <button type="button" className="vu-hub-secondary" disabled={busy} onClick={close}>Cancel</button>
    </div>
  </form>;
}

function Submissions({ state, host, run, busy }: { state: LiveState; host: boolean; run: Run; busy: boolean }) {
  const session = state.session!;
  const songs = state.mine ?? [];
  const [edit, setEdit] = useState<LiveSong | 'new' | null>(null);
  const [confirm, setConfirm] = useState<'start' | 'finish' | null>(null);
  const [withdrawing, setWithdrawing] = useState('');
  return <div className="vu-hub-officers">
    <section className="vu-hub-card">
      <h2>{session.title}</h2>
      <p className="vu-hub-note">{songs.length} of {session.limit} submissions used</p>
      {songs.length > 0 && <ul className="vu-hub-list">
        {songs.map(song => <li key={song.id} className="vu-live-submission">
          <div><strong>{song.title}</strong><p className="vu-hub-note">{song.artist} · {timeLabel(song.clipOne)} and {timeLabel(song.clipTwo)}</p></div>
          <div className="vu-hub-actions">
            <button type="button" className="vu-hub-secondary" disabled={busy} onClick={() => { setEdit(song); setWithdrawing(''); }}>Edit</button>
            {withdrawing === song.id ? <>
              <button type="button" className="vu-hub-button" disabled={busy} onClick={() => {
                void run('withdraw', { sessionId: session.id, id: song.id }).then(ok => {
                  if (ok) { setEdit(null); setWithdrawing(''); }
                });
              }}>Confirm withdraw</button>
              <button type="button" className="vu-hub-secondary" disabled={busy} onClick={() => setWithdrawing('')}>Keep</button>
            </> : (
              <button type="button" className="vu-hub-secondary" disabled={busy} onClick={() => setWithdrawing(song.id)}>Withdraw</button>
            )}
          </div>
        </li>)}
      </ul>}
      {edit ? <SongForm key={edit === 'new' ? 'new' : edit.id} sessionId={session.id} song={edit === 'new' ? undefined : edit}
        run={run} busy={busy} close={() => setEdit(null)} />
        : songs.length < session.limit && <button type="button" className="vu-hub-button vu-live-top" onClick={() => setEdit('new')}>Submit a song</button>}
    </section>
    {host && <section className="vu-hub-card">
      <h2>Run the vote</h2>
      <p>{session.submitted} songs from {session.submitters} {session.submitters === 1 ? 'member' : 'members'}</p>
      {state.songs?.length ? <details><summary>Review submissions</summary><ul className="vu-hub-list">
        {state.songs.map(song => <li key={song.id}>
          <div><strong>{song.title}</strong><p className="vu-hub-note">{song.artist} · {timeLabel(song.clipOne)} and {timeLabel(song.clipTwo)}</p>
            {song.pitch && <p>{song.pitch}</p>}</div>
        </li>)}
      </ul></details> : null}
      <div className="vu-hub-actions vu-live-top">
        {confirm ? <>
          <span>{confirm === 'start' ? 'Start now and close submissions?' : 'Close this session without a vote?'}</span>
          <button className="vu-hub-button" disabled={busy} onClick={() => void run(confirm, { sessionId: session.id }).then(ok => { if (ok) setConfirm(null); })}>
            {confirm === 'start' ? 'Start now' : 'Close session'}
          </button>
          <button className="vu-hub-secondary" onClick={() => setConfirm(null)}>Cancel</button>
        </> : <>
          <button className="vu-hub-button" disabled={busy || !session.submitted} onClick={() => setConfirm('start')}>Start live vote</button>
          <button className="vu-hub-secondary" disabled={busy} onClick={() => setConfirm('finish')}>Close submissions</button>
        </>}
      </div>
    </section>}
  </div>;
}

function Scores({ totals }: { totals: Totals }) {
  return <dl className="vu-live-scores">
    {choices.map(choice => <div key={choice} data-choice={choice}><dt>{label(choice)}</dt><dd>{totals[choice]}</dd></div>)}
  </dl>;
}

function RoundSelection({ session, songs, run, busy }: { session: LiveSession; songs: LiveSong[]; run: Run; busy: boolean }) {
  const [checked, setChecked] = useState(() => songs.filter(song => song.pile === 'maybe').map(song => song.id));
  const [adding, setAdding] = useState(false);
  const [confirmFinish, setConfirmFinish] = useState(false);
  return <>
    <h2>Round {session.round} complete</h2>
    <h3>Pick songs for the next round</h3>
    <p className="vu-hub-note">Maybe songs are preselected. Add or remove any song.</p>
    <div className="vu-live-piles">
      {(['maybe', 'yes', 'no', null] as const).map(pile => <section key={pile ?? 'new'}>
        <h4>{pile ? label(pile) : 'New'}</h4>
        {songs.filter(song => song.pile === pile).map(song => <label key={song.id}>
          <input type="checkbox" checked={checked.includes(song.id)} onChange={event => setChecked(current => event.target.checked ?
            [...current, song.id] : current.filter(id => id !== song.id))} />
          <span>{song.title}<small>{song.artist}</small></span>
        </label>)}
      </section>)}
    </div>
    {adding && <SongForm sessionId={session.id} run={run} busy={busy} close={() => setAdding(false)} add />}
    <div className="vu-hub-actions vu-live-top">
      {!adding && <button className="vu-hub-secondary" onClick={() => setAdding(true)}>Add a new song</button>}
      <button className="vu-hub-button" disabled={busy || !checked.length} onClick={() => void run('round', {
        sessionId: session.id, ids: songs.filter(song => checked.includes(song.id)).map(song => song.id),
      })}>Start round {session.round + 1}</button>
      {confirmFinish ? <>
        <span>Finish live voting for this session?</span>
        <button className="vu-hub-button" disabled={busy} onClick={() => void run('finish', { sessionId: session.id }).then(ok => { if (ok) setConfirmFinish(false); })}>Confirm finish</button>
        <button className="vu-hub-secondary" disabled={busy} onClick={() => setConfirmFinish(false)}>Cancel</button>
      </> : (
        <button className="vu-hub-secondary" disabled={busy} onClick={() => setConfirmFinish(true)}>Finish voting</button>
      )}
    </div>
  </>;
}

function Tally({ item, session, run, busy }: { item: LiveItem; session: LiveSession; run: Run; busy: boolean }) {
  const context = { sessionId: session.id, itemId: item.id };
  return <div className="vu-live-top">
    {item.totals && <>
      <h3>Results</h3><Scores totals={item.totals} />
    </>}
    {item.previous.length > 0 && <details className="vu-live-extra"><summary>Earlier rounds for this song</summary>
      {item.previous.map(result => <p key={result.round}>Round {result.round} · {result.totals.yes} Yes · {result.totals.no} No · {result.totals.maybe} Maybe
        {result.decision && ` · Sorted into ${label(result.decision)}`}</p>)}
    </details>}
    <h3>Sort this song</h3>
    <div className="vu-live-choices">
      {choices.map(choice => <button className="vu-hub-secondary" data-choice={choice} key={choice} aria-pressed={item.decision === choice}
        disabled={busy} onClick={() => void run('assign', { ...context, choice })}>{label(choice)}</button>)}
    </div>
    <button className="vu-hub-button vu-live-top" disabled={busy || !item.decision} onClick={() => void run('advance', context)}>
      {item.position === item.queueSize ? 'Finish round' : 'Next song'}
    </button>
  </div>;
}

function RehearsalVote({ state, hostMode, run, busy, remaining, demo }: {
  state: LiveState; hostMode: boolean; run: Run; busy: boolean; remaining: number | null; demo?: boolean;
}) {
  const session = state.session!;
  const item = state.item;
  const [confirmHost, setConfirmHost] = useState(false);
  const host = hostMode && session.isHost;
  const takeover = hostMode && !host && <div className="vu-hub-actions vu-live-top">
    {confirmHost ? <>
      <span>Switch the host controls to this account?</span>
      <button className="vu-hub-button" disabled={busy} onClick={() => void run('takeover', { sessionId: session.id }).then(ok => { if (ok) setConfirmHost(false); })}>Take over</button>
      <button className="vu-hub-secondary" onClick={() => setConfirmHost(false)}>Cancel</button>
    </> : <button className="vu-hub-secondary" onClick={() => setConfirmHost(true)}>Take over as host</button>}
  </div>;
  if (!item) return <section className="vu-hub-card">
    {host ? <RoundSelection key={session.round} session={session} songs={state.songs ?? []} run={run} busy={busy} />
      : <><h2>Round {session.round} complete</h2><p>Waiting for the host to choose what’s next.</p>{takeover}</>}
  </section>;

  const context = { sessionId: session.id, itemId: item.id };
  const canVote = item.phase === 'voting' && (remaining === null || remaining > 0);
  return <section className="vu-hub-card vu-live-stage">
    <p className="vu-hub-note">Round {session.round} · Song {item.position} of {item.queueSize}</p>
    <h2>{item.song.title}</h2>
    <p className="vu-live-artist">{item.song.artist}</p>
    {item.song.pitch && <p className="vu-live-pitch">{item.song.pitch}</p>}
    {host && (item.phase === 'queued' || item.phase === 'listening') && <>
      <Suspense fallback={<p role="status">Loading clips…</p>}>
        <ClipPlayback key={item.id} song={item.song} started={item.phase === 'listening'} demo={demo}
          onStart={() => run('play', context)} onComplete={() => {}} />
      </Suspense>
      <button className="vu-hub-button vu-live-top" disabled={busy} onClick={() => void run('open', context)}>Open voting</button>
    </>}
    {!host && (item.phase === 'queued' || item.phase === 'listening') && <div className="vu-live-top">
      <p>{item.phase === 'listening' ? 'Listen on the host’s screen. Voting opens after both clips.' : 'Waiting for the host to play the clips.'}</p>
      {item.phase === 'listening' && (item.song.lyricsOne || item.song.lyricsTwo) && <div className="vu-hub-fields">
        {[item.song.lyricsOne, item.song.lyricsTwo].map((line, index) => line && <div key={index}>
          <strong>Clip {index + 1}</strong><p className="vu-live-lyrics">{line}</p>
        </div>)}
      </div>}
    </div>}
    {item.phase === 'voting' && <div className="vu-live-top">
      <h3>{canVote ? 'Vote for this song' : 'Voting closed'}</h3>
      {remaining !== null && remaining > 0 && <p className="vu-live-clock">{remaining}s left</p>}
      <div className="vu-live-choices">
        {choices.map(choice => <button className="vu-hub-secondary" key={choice} data-choice={choice} aria-pressed={item.choice === choice}
          disabled={busy || !canVote} onClick={() => void run('vote', { ...context, choice })}>{label(choice)}</button>)}
      </div>
      {item.choice && <p className="vu-hub-note" role="status">Saved · {label(item.choice)}</p>}
      {host && canVote && <button className="vu-hub-secondary vu-live-top" disabled={busy}
        onClick={() => void run('close', context)}>Close voting now</button>}
    </div>}
    {item.phase === 'tallied' && (host ? <Tally item={item} session={session} run={run} busy={busy} />
      : <p className="vu-live-top">Voting closed.{item.choice && ` Your vote was ${label(item.choice)}.`} Waiting for the host.</p>)}
    {takeover}
  </section>;
}

export function LiveVoting({ token, officer, source: demoSource, demo = false, hideEmptyForMember = false, onPhaseChange }: {
  token?: string;
  officer: boolean;
  source?: LiveSource;
  demo?: boolean;
  hideEmptyForMember?: boolean;
  onPhaseChange?: (phase: string | null) => void;
}) {
  const source = useMemo(() => demoSource ?? liveSource(token ?? ''), [demoSource, token]);
  const [state, setState] = useState<LiveState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [loadError, setLoadError] = useState('');
  const [retry, setRetry] = useState(0);
  const [clock, setClock] = useState(Date.now);
  const working = useRef(false);
  const requestId = useRef(0);
  const [offset, setOffset] = useState(0);
  const phase = state?.session?.phase;
  const interval = phase === 'live' ? 950 : phase === 'submissions' ? 4000 : 12000;
  const deadline = state?.item?.phase === 'voting' && state.item.closesAt
    ? Date.parse(state.item.closesAt) - offset : null;

  const accept = useCallback((next: LiveState, sent: number) => {
    const received = Date.now();
    // Use the midpoint of the round trip to estimate server time on each device.
    if (next.item?.phase === 'voting') {
      setOffset(next.serverNow ? Date.parse(next.serverNow) - Math.round((sent + received) / 2) : 0);
      setClock(received);
    }
    setState(next);
    setLoadError('');
    onPhaseChange?.(next.session?.phase ?? null);
  }, [onPhaseChange]);

  useEffect(() => () => { requestId.current++; }, [source]);

  useEffect(() => pollVisible(interval, async signal => {
    if (working.current) return;
    const current = ++requestId.current;
    const sent = Date.now();
    try {
      const next = await source.read(signal);
      if (!signal.aborted && current === requestId.current) accept(next, sent);
    } catch (problem) {
      if (signal.aborted || current !== requestId.current) return;
      setLoadError(problem instanceof Error ? problem.message : 'Couldn’t load voting.');
    }
  }), [source, interval, accept, officer, retry]);

  // Only wake the clock at displayed second boundaries during an open ballot.
  useEffect(() => {
    if (!deadline) return;
    let timer: number | undefined;
    function tick() {
      window.clearTimeout(timer);
      if (document.hidden || !deadline) return;
      const now = Date.now();
      const ms = deadline - now;
      setClock(now);
      if (ms > 0) timer = window.setTimeout(tick, (ms - 1) % 1000 + 1);
    }
    tick();
    document.addEventListener('visibilitychange', tick);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', tick);
    };
  }, [deadline]);

  const run: Run = async (...command) => {
    if (working.current) return false;
    const current = ++requestId.current;
    working.current = true;
    setBusy(true);
    setError('');
    const sent = Date.now();
    try {
      const next = await source.act(...command);
      if (current !== requestId.current) return false;
      accept(next, sent);
      return true;
    } catch (problem) {
      if (current === requestId.current) {
        setError(problem instanceof Error ? problem.message : 'Couldn’t save that change.');
        setRetry(value => value + 1);
      }
      return false;
    } finally { working.current = false; setBusy(false); }
  };

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    await run('create', { title: String(data.get('title')).trim(), limit: Number(data.get('limit')), votingSeconds: Number(data.get('seconds')) });
  }

  const session = state?.session;
  const remaining = deadline ? Math.max(0, Math.ceil((deadline - clock) / 1000)) : null;
  const showEmpty = !session || session.phase === 'finished';
  if (hideEmptyForMember && !officer && state && showEmpty && !loadError && !error) return null;
  return <div className="vu-hub-officers" style={hideEmptyForMember && phase === 'live' ? { order: -1 } : undefined}>
    {error && <p className="vu-hub-banner" role="alert">{error}</p>}
    {loadError && <div className="vu-hub-actions">
      <p className="vu-hub-error" role="alert">{loadError}</p>
      <button type="button" className="vu-hub-secondary" disabled={busy}
        onClick={() => setRetry(value => value + 1)}>Retry</button>
    </div>}
    {!state && !loadError && <p role="status">Checking song selection…</p>}
    {state && showEmpty && <section className="vu-hub-card">
      <h2>Song vote</h2>
      <p>{session ? `${session.title} has ended.` : 'No song vote is active.'}</p>
      {officer && <form className="vu-hub-form vu-live-top" onSubmit={create}>
        <label>Session name<input required maxLength={100} name="title" placeholder="Spring song selection" /></label>
        <div className="vu-hub-fields">
          <label>Songs per member<input name="limit" type="number" min="1" max="20" required defaultValue="3" /></label>
          <label>Seconds to vote per song<input name="seconds" type="number" min="5" max="90" required defaultValue="15" /></label>
        </div>
        <button className="vu-hub-button" disabled={busy}>Open song submissions</button>
      </form>}
    </section>}
    {state && session?.phase === 'submissions' && <Submissions key={session.id} state={state} host={officer} run={run} busy={busy} />}
    {state && session?.phase === 'live' && <RehearsalVote state={state} hostMode={officer}
      run={run} busy={busy} remaining={remaining} demo={demo} />}
    {state && session?.phase === 'finished' && officer && <section className="vu-hub-card">
      <h3>Results</h3>
      <div className="vu-live-piles">{choices.map(choice => <div key={choice}><h4>{label(choice)}</h4>
        {(state.songs ?? []).filter(song => song.pile === choice).map(song => <p key={song.id}>{song.title}</p>)}
      </div>)}</div>
    </section>}
  </div>;
}
