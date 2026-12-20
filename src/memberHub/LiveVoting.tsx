import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { choices, liveSource, pollVisible, clipLink, timeLabel, type LiveCommand, type LiveItem,
  type LiveSession, type LiveSong, type LiveSource, type LiveState, type Totals } from './liveApi';

import { Check, Copy, Music2, Radio, Timer } from 'lucide-react';
import { copyText } from '../utils/clipboard';
import { SongForm, hasNewDraft } from './SongForm';
import './live-voting.css';

const ClipPlayback = lazy(() => import('./ClipPlayback').then(module => ({ default: module.ClipPlayback })));
const label = (choice: string) => choice.charAt(0).toUpperCase() + choice.slice(1);
type Run = (...command: LiveCommand) => Promise<boolean>;

function ClipLinks({ song }: { song: LiveSong }) {
  return <div className="vu-live-links">
    {song.artist}
    {[song.clipOne, song.clipTwo].map((start, i) => <a key={i} target="_blank" rel="noreferrer"
      href={clipLink(song.videoId, start)}>Clip {i + 1} · {timeLabel(start)}</a>)}
  </div>;
}

function Submissions({ state, host, run, busy, demo }: { state: LiveState; host: boolean; run: Run; busy: boolean; demo?: boolean }) {
  const session = state.session!;
  const songs = state.mine ?? [];
  const [edit, setEdit] = useState<LiveSong | 'new' | null>(null);
  const [confirm, setConfirm] = useState<'start' | 'finish' | null>(null);
  const [withdrawing, setWithdrawing] = useState('');
  const [hasDraft, setHasDraft] = useState(() => hasNewDraft(session.id, demo));
  const [feedback, setFeedback] = useState('');
  return <div className="vu-hub-officers">
    <section className="vu-hub-card">
      <p className="vu-live-kicker"><Music2 size={16} aria-hidden="true" /> Song submissions</p>
      <h2>{session.title}</h2>
      <p className="vu-hub-note">{songs.length} of {session.limit} submissions used · Edit until voting starts</p>
      {!edit && feedback && <p role="status" className="vu-live-saved">{feedback}</p>}
      {songs.length > 0 && <ul className="vu-hub-list">
        {songs.map(song => <li key={song.id} className="vu-live-submission">
          <div><strong>{song.title}</strong><ClipLinks song={song} /></div>
          <div className="vu-hub-actions">
            <button type="button" className="vu-hub-secondary" disabled={busy || !!edit} onClick={() => { setEdit(song); setConfirm(null); setWithdrawing(''); }}>Edit</button>
            {withdrawing === song.id ? <>
              <button type="button" className="vu-hub-button" disabled={busy} onClick={() => {
                void run('withdraw', { sessionId: session.id, id: song.id }).then(ok => {
                  if (ok) { setEdit(null); setWithdrawing(''); setFeedback('Song withdrawn.'); }
                });
              }}>Confirm withdraw</button>
              <button type="button" className="vu-hub-secondary" disabled={busy} onClick={() => setWithdrawing('')}>Keep</button>
            </> : (
              <button type="button" className="vu-hub-secondary" disabled={busy || !!edit} onClick={() => setWithdrawing(song.id)}>Withdraw</button>
            )}
          </div>
        </li>)}
      </ul>}
      {edit ? <SongForm key={edit === 'new' ? 'new' : edit.id} sessionId={session.id} song={edit === 'new' ? undefined : edit}
        run={run} busy={busy} demo={demo} close={saved => {
          setHasDraft(hasNewDraft(session.id, demo));
          setFeedback(saved ? edit === 'new' ? 'Song submitted.' : 'Changes saved.' : '');
          setEdit(null);
        }} />
        : songs.length < session.limit && <button type="button" className="vu-hub-button vu-live-top" disabled={busy}
          onClick={() => { setEdit('new'); setWithdrawing(''); setConfirm(null); }}>
          {hasDraft ? 'Resume song draft' : 'Submit a song'}
        </button>}
    </section>
    {host && <section className="vu-hub-card">
      <h2>Run the vote</h2>
      <p>{session.submitted} songs from {session.submitters} {session.submitters === 1 ? 'member' : 'members'}</p>
      {state.songs?.length ? <details><summary>Review submissions</summary><ul className="vu-hub-list">
        {state.songs.map(song => <li key={song.id}>
          <div><strong>{song.title}</strong><ClipLinks song={song} />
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
          <button className="vu-hub-button" disabled={busy || !!edit || !session.submitted} onClick={() => setConfirm('start')}>Start live vote</button>
          <button className="vu-hub-secondary" disabled={busy || !!edit} onClick={() => setConfirm('finish')}>Close submissions</button>
        </>}
      </div>
    </section>}
  </div>;
}

function Scores({ totals }: { totals: Totals }) {
  const total = totals.yes + totals.no + totals.maybe;
  return <>
    <h3>Results · {total} {total === 1 ? 'vote' : 'votes'}</h3>
    <dl className="vu-live-scores">
      {choices.map(choice => <div key={choice} data-choice={choice}>
        <dt>{label(choice)}</dt>
        <dd>{totals[choice]}</dd>
        <dd aria-hidden="true"><span style={{ width: (total ? totals[choice] / total * 100 : 0) + '%' }} /></dd>
      </div>)}
    </dl>
  </>;
}

function Results({ songs }: { songs: LiveSong[] }) {
  const [feedback, setFeedback] = useState('');
  const piles = choices.map(choice => ({ name: label(choice), entries: songs.filter(song => song.pile === choice) }));
  const count = songs.filter(song => song.pile).length;
  async function copy() {
    const message = piles.map(pile => [pile.name, ...pile.entries.map(song => song.title + ' — ' + song.artist)]
      .join('\n')).join('\n\n');
    const ok = await copyText(message).catch(() => false);
    setFeedback(ok ? 'Results copied.' : 'Clipboard unavailable. Select the results to copy them.');
  }
  return <section className="vu-hub-card">
    <div className="vu-hub-section-heading">
      <h3>Results</h3>
      {!!count && <button className="vu-hub-secondary" type="button" onClick={() => void copy()}>
        <Copy size={15} aria-hidden="true" /> Copy results
      </button>}
    </div>
    {feedback && <p role="status" className="vu-hub-note">{feedback}</p>}
    {count ? <div className="vu-live-piles">{piles.map(({ name, entries }) => <div key={name}>
      <h4>{name} · {entries.length}</h4>
      {entries.map(song => <p key={song.id}>{song.title}<small>{song.artist}</small></p>)}
    </div>)}</div> : <p className="vu-hub-note">No songs were sorted in this session.</p>}
  </section>;
}

function RoundSelection({ session, songs, run, busy, demo }: {
  session: LiveSession; songs: LiveSong[]; run: Run; busy: boolean; demo?: boolean;
}) {
  // Remember explicit changes while making songs added between rounds ready to include.
  const [overrides, setOverrides] = useState<Record<string, boolean>>({});
  const [adding, setAdding] = useState(false);
  const [confirmFinish, setConfirmFinish] = useState(false);
  const selected = songs.filter(song => overrides[song.id] ?? (song.pile === 'maybe' || !song.pile)).map(song => song.id);
  const locked = busy || adding || confirmFinish;
  return <>
    <h2>Round {session.round} complete</h2>
    <p className="vu-hub-note">Choose songs for another round. Maybe and new songs start checked.</p>
    <div className="vu-live-piles">
      {(['maybe', 'yes', 'no', null] as const).map(pile => {
        const entries = songs.filter(song => song.pile === pile);
        return !!entries.length && <section key={pile ?? 'new'}>
          <h4>{pile ? label(pile) : 'New'} · {entries.length}</h4>
          {entries.map(song => <label key={song.id}>
            <input type="checkbox" disabled={locked} checked={selected.includes(song.id)} onChange={event => {
              const checked = event.target.checked;
              setOverrides(current => ({ ...current, [song.id]: checked }));
            }} />
            <span>{song.title}<small>{song.artist}</small></span>
          </label>)}
        </section>;
      })}
    </div>
    {adding ? <SongForm sessionId={session.id} run={run} busy={busy} close={() => setAdding(false)} add demo={demo} />
      : <div className="vu-hub-actions vu-live-top">
        {confirmFinish ? <>
          <span>Finish live voting for this session?</span>
          <button className="vu-hub-button" disabled={busy} onClick={() => void run('finish', { sessionId: session.id })}>Confirm finish</button>
          <button className="vu-hub-secondary" disabled={busy} onClick={() => setConfirmFinish(false)}>Cancel</button>
        </> : <>
          <span role="status">{selected.length} selected</span>
          <button className="vu-hub-button" disabled={busy || !selected.length} onClick={() => void run('round', {
            sessionId: session.id, ids: selected,
          })}>Start round {session.round + 1}</button>
          <button className="vu-hub-secondary" disabled={busy} onClick={() => setAdding(true)}>Add a new song</button>
          <button className="vu-hub-secondary" disabled={busy} onClick={() => setConfirmFinish(true)}>Finish voting</button>
        </>}
      </div>}
  </>;
}

function Ballot({ item, session, host, remaining, busy, run }: {
  item: LiveItem; session: LiveSession; host: boolean; remaining: number | null; busy: boolean; run: Run;
}) {
  const [confirm, setConfirm] = useState(false);
  const [sending, setSending] = useState('');
  const context = { sessionId: session.id, itemId: item.id };
  const open = remaining === null || remaining > 0;
  const ballot = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const box = ballot.current;
    if (!box || document.hidden || document.activeElement?.matches('input,textarea,select')) return;
    const bounds = box.getBoundingClientRect();
    if (bounds.top < 62 || bounds.bottom > window.innerHeight - 72) box.scrollIntoView({ block: 'center' });
  }, []);

  return <div className="vu-ballot" ref={ballot}>
    <div className="vu-ballot-heading">
      <h3>{open ? 'Vote for this song' : 'Voting closed'}</h3>
      {open && remaining !== null && <span role="timer" data-ending={remaining <= 5}>
        <Timer size={19} aria-hidden="true" />{remaining}s left
      </span>}
    </div>
    {remaining !== null && <div className="vu-ballot-clock" aria-hidden="true">
      <span data-ending={remaining <= 5} style={{ width: Math.min(100, 100 * remaining / session.votingSeconds) + '%' }} />
    </div>}
    <div className="vu-live-choices" role="group" aria-label="Your vote">
      {choices.map(choice => <button className="vu-hub-secondary" key={choice} data-choice={choice} aria-pressed={item.choice === choice}
        disabled={busy || !open} onClick={() => {
          if (item.choice === choice) return;
          setSending(label(choice));
          void run('vote', { ...context, choice }).finally(() => setSending(''));
        }}>
        {item.choice === choice && <Check size={17} aria-hidden="true" />}{label(choice)}
      </button>)}
    </div>
    <p className="vu-live-saved" role="status">
      {sending ? 'Saving ' + sending + '…' : item.choice ? 'Saved · ' + label(item.choice) + '.' : open ? 'Tap a choice to vote.' : 'No vote recorded.'}
      {open && item.choice && !sending && ' You can change your vote until time runs out.'}
    </p>
    {host && open && <div className="vu-hub-actions vu-live-top">
      {confirm ? <>
        <span>End voting early for everyone?</span>
        <button className="vu-hub-button" disabled={busy} onClick={() => void run('close', context)}>Close now</button>
        <button className="vu-hub-secondary" disabled={busy} onClick={() => setConfirm(false)}>Cancel</button>
      </> : <button className="vu-hub-secondary" disabled={busy} onClick={() => setConfirm(true)}>Close voting now</button>}
    </div>}
  </div>;
}

function Tally({ item, session, run, busy }: { item: LiveItem; session: LiveSession; run: Run; busy: boolean }) {
  const context = { sessionId: session.id, itemId: item.id };
  return <div className="vu-live-top">
    {item.totals && <Scores totals={item.totals} />}
    {item.previous.length > 0 && <details className="vu-live-extra"><summary>Earlier rounds for this song</summary>
      {item.previous.map(result => <p key={result.round}>Round {result.round} · {result.totals.yes} Yes · {result.totals.no} No · {result.totals.maybe} Maybe
        {result.decision && ` · Sorted into ${label(result.decision)}`}</p>)}
    </details>}
    <h3>Sort this song</h3>
    {item.decision && <p role="status" className="vu-live-saved">Sorted into {label(item.decision)}</p>}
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
    {host ? <RoundSelection key={session.round} session={session} songs={state.songs ?? []} run={run} busy={busy} demo={demo} />
      : <><h2>Round {session.round} complete</h2><p>Waiting for the host to choose what’s next.</p>{takeover}</>}
  </section>;

  const context = { sessionId: session.id, itemId: item.id };
  return <section className="vu-hub-card vu-live-stage">
    <p className="vu-live-kicker"><Radio size={17} aria-hidden="true" /> Round {session.round} · Song {item.position} of {item.queueSize}</p>
    <h2>{item.song.title}</h2>
    <p className="vu-live-artist">{item.song.artist}</p>
    {item.song.pitch && item.phase !== 'voting' && item.phase !== 'tallied' && <p className="vu-live-pitch">{item.song.pitch}</p>}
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
    {item.phase === 'voting' && <Ballot key={item.id} item={item} session={session} host={host} remaining={remaining} busy={busy} run={run} />}
    {item.phase === 'tallied' && (host ? <Tally item={item} session={session} run={run} busy={busy} />
      : <p className="vu-live-top">Voting closed.{item.choice && ` Your vote was ${label(item.choice)}.`} Waiting for the host.</p>)}
    {item.song.pitch && (item.phase === 'voting' || item.phase === 'tallied') &&
      <details key={'pitch-' + item.id} className="vu-live-extra"><summary>Why this song?</summary><p className="vu-live-pitch">{item.song.pitch}</p></details>}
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
  const previousInterval = useRef(12000);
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

  useEffect(() => {
    // A new cadence follows a fresh snapshot, so wait one interval before the next read.
    const changed = previousInterval.current !== interval;
    previousInterval.current = interval;
    return pollVisible(interval, async signal => {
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
    }, !changed);
  }, [source, interval, accept, officer, retry]);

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
  return <div className="vu-hub-officers vu-live-panel" style={hideEmptyForMember && showEmpty ? { order: 1 } : undefined}>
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
    {state && session?.phase === 'submissions' && <Submissions key={session.id} state={state} host={officer} run={run} busy={busy} demo={demo} />}
    {state && session?.phase === 'live' && <RehearsalVote state={state} hostMode={officer}
      run={run} busy={busy} remaining={remaining} demo={demo} />}
    {state && session?.phase === 'finished' && officer && <Results songs={state.songs ?? []} />}
  </div>;
}
