import { useState, type FormEvent } from 'react';
import { ArrowUpRight } from 'lucide-react';
import { clipLink, timestamp, timeLabel, youtubeId, type LiveCommand, type LiveSong } from './liveApi';
import { readMemberId } from './session';

const fields = ['title', 'artist', 'youtube', 'first', 'second', 'pitch', 'lyrics1', 'lyrics2'] as const;
type Draft = Record<typeof fields[number], string>;

function draftKey(sessionId: string, songId: string, demo?: boolean) {
  const member = !demo && readMemberId();
  return member ? ['vu-song-draft', member, sessionId, songId].join(':') : '';
}

export function hasNewDraft(sessionId: string, demo?: boolean) {
  return !!restore(draftKey(sessionId, 'new', demo));
}

function restore(key: string) {
  if (!key) return;
  try {
    const data = JSON.parse(sessionStorage.getItem(key) || 'null');
    if (data && fields.every(name => typeof data[name] === 'string')) return data as Draft;
  } catch { /* Private browsing may disable storage. */ }
}

export function SongForm({ sessionId, song, run, busy, close, add, demo }: {
  sessionId: string; song?: LiveSong; run: (...command: LiveCommand) => Promise<boolean>; busy: boolean;
  close: (saved: boolean) => void; add?: boolean; demo?: boolean;
}) {
  const [storageKey] = useState(() => draftKey(sessionId, song?.id ?? (add ? 'round' : 'new'), demo));
  const [restored] = useState(() => restore(storageKey));
  const [draft, setDraft] = useState<Draft>(() => restored ?? {
    title: song?.title ?? '', artist: song?.artist ?? '',
    youtube: song ? 'https://www.youtube.com/watch?v=' + song.videoId : '',
    first: song ? timeLabel(song.clipOne) : '', second: song ? timeLabel(song.clipTwo) : '',
    pitch: song?.pitch ?? '', lyrics1: song?.lyricsOne ?? '', lyrics2: song?.lyricsTwo ?? '',
  });
  const [saved, setSaved] = useState(!!restored);
  const [changed, setChanged] = useState(false);
  const [error, setError] = useState('');
  const videoId = youtubeId(draft.youtube);
  const clipOne = timestamp(draft.first);
  const clipTwo = timestamp(draft.second);

  function update(event: FormEvent<HTMLFormElement>) {
    const input = event.target as HTMLInputElement | HTMLTextAreaElement;
    if (!input.name) return;
    const next = { ...draft, [input.name]: input.value };
    setChanged(true);
    setDraft(next);
    setError('');
    if (!storageKey) return;
    try {
      sessionStorage.setItem(storageKey, JSON.stringify(next));
      setSaved(true);
    } catch { setSaved(false); }
  }

  function clear() {
    if (!storageKey) return;
    try { sessionStorage.removeItem(storageKey); }
    catch { /* Unavailable in this browser. */ }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!videoId) { setError('Paste a YouTube link to a single video.'); return; }
    if (clipOne === null || clipTwo === null || clipOne === clipTwo) {
      setError('Enter two different start times, such as 0:45 and 1:30.'); return;
    }
    const title = draft.title.trim();
    const artist = draft.artist.trim();
    if (!title || !artist) { setError('Enter the song title and artist.'); return; }
    setError('');
    const ok = await run(add ? 'add' : 'submit', { sessionId, id: song?.id, title, artist, videoId, clipOne, clipTwo,
      pitch: draft.pitch.trim(), lyricsOne: draft.lyrics1.trim(), lyricsTwo: draft.lyrics2.trim() });
    if (ok) { clear(); close(true); }
    else setError('Couldn’t confirm submission. Check your songs before trying again.');
  }

  return <form className="vu-hub-form vu-live-form" onChange={update} onSubmit={submit}>
    <h3>{song ? 'Edit submission' : 'New song'}</h3>
    <div className="vu-hub-fields">
      <label>Song title<input name="title" maxLength={100} required disabled={busy} defaultValue={draft.title} /></label>
      <label>Artist<input name="artist" maxLength={100} required disabled={busy} defaultValue={draft.artist} /></label>
    </div>
    <label>YouTube link<input name="youtube" type="url" autoCapitalize="none" autoCorrect="off" spellCheck={false}
      placeholder="https://youtu.be/…" maxLength={500} required disabled={busy} defaultValue={draft.youtube} /></label>
    <p className="vu-hub-note">Choose two 15-second clips. Enter start times in minutes and seconds, or just seconds.</p>
    <div className="vu-hub-fields vu-live-clips">
      <label>Clip 1 starts at<input name="first" placeholder="0:45" maxLength={8} required disabled={busy} defaultValue={draft.first} /></label>
      <label>Clip 2 starts at<input name="second" placeholder="1:30" maxLength={8} required disabled={busy} defaultValue={draft.second} /></label>
    </div>
    {videoId && (clipOne !== null || clipTwo !== null) && <div className="vu-hub-actions">
      {[clipOne, clipTwo].map((start, i) => start !== null && <a key={i} href={clipLink(videoId, start)}
        target="_blank" rel="noreferrer" className="vu-hub-secondary">
        Clip {i + 1} · {timeLabel(start)}–{timeLabel(start + 15)} <ArrowUpRight size={14} aria-hidden="true" />
      </a>)}
    </div>}
    <label>Why this song? (optional)<textarea name="pitch" maxLength={400} rows={3} disabled={busy} defaultValue={draft.pitch} /></label>
    <details className="vu-live-extra" open={restored?.lyrics1 || restored?.lyrics2 || song?.lyricsOne || song?.lyricsTwo ? true : undefined}>
      <summary>Clip lyrics (optional)</summary>
      <div className="vu-hub-fields">
        <label>Clip 1 lyrics<textarea name="lyrics1" rows={3} maxLength={500} disabled={busy} defaultValue={draft.lyrics1} /></label>
        <label>Clip 2 lyrics<textarea name="lyrics2" rows={3} maxLength={500} disabled={busy} defaultValue={draft.lyrics2} /></label>
      </div>
    </details>
    {error && <p className="vu-hub-error" role="alert">{error}</p>}
    {changed && !saved && !demo && <p role="status" className="vu-hub-note">Draft storage is unavailable. Keep this page open until you submit.</p>}
    {saved && <p role="status" className="vu-hub-note">{changed ? 'Draft saved in this tab.' : 'Restored the draft from this tab.'}</p>}
    <div className="vu-hub-actions">
      <button className="vu-hub-button" disabled={busy}>{busy ? 'Saving…' : song ? 'Save changes' : 'Add song'}</button>
      <button type="button" className="vu-hub-secondary" disabled={busy} onClick={() => close(false)}>{saved ? 'Keep draft' : 'Cancel'}</button>
      {saved && <button type="button" className="vu-hub-secondary" disabled={busy} onClick={() => { clear(); close(false); }}>Discard draft</button>}
    </div>
  </form>;
}
