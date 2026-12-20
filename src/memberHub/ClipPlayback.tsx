import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pause, Play, RotateCcw, RotateCw } from 'lucide-react';
import { clipLink, timeLabel, type LiveSong } from './liveApi';
import './clip-playback.css';

type Player = {
  loadVideoById: (settings: { videoId: string; startSeconds: number }) => void;
  seekTo: (seconds: number, allowSeekAhead: boolean) => void;
  getCurrentTime: () => number;
  getDuration: () => number;
  playVideo: () => void;
  pauseVideo: () => void;
  destroy: () => void;
};
type PlayerEvent = { target: Player; data: number };
type PlayerOptions = {
  videoId: string;
  playerVars: Record<string, number | string>;
  events: {
    onReady: (event: PlayerEvent) => void; onStateChange: (event: PlayerEvent) => void;
    onError: (event: PlayerEvent) => void; onAutoplayBlocked: () => void;
  };
};
type YouTube = { Player: new (mount: HTMLElement, settings: PlayerOptions) => Player };
type YouTubeWindow = Window & { YT?: YouTube; onYouTubeIframeAPIReady?: () => void };
let iframeApi: Promise<YouTube> | undefined;

type LyricLine = {
  id: string;
  time: number | null;
  text: string;
};

const CLIP_DURATION = 15;

function parseLrc(lrc: string): LyricLine[] {
  const lines: LyricLine[] = [];
  for (const rawLine of lrc.split(/\r?\n/)) {
    const match = rawLine.match(/^\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]\s*(.*)$/);
    if (!match) continue;
    const text = match[4].trim();
    if (!text) continue;
    const mins = Number(match[1]);
    const secs = Number(match[2]);
    const frac = match[3] ? Number('0.' + match[3]) : 0;
    lines.push({
      id: `${lines.length}-${mins}:${secs}`,
      time: mins * 60 + secs + frac,
      text,
    });
  }
  return lines;
}

async function fetchSyncedLyrics(title: string, artist: string, signal: AbortSignal): Promise<LyricLine[]> {
  const params = new URLSearchParams({ track_name: title.trim(), artist_name: artist.trim() });
  const response = await fetch(`https://lrclib.net/api/search?${params.toString()}`, { signal });
  if (!response.ok) return [];
  const results = (await response.json()) as Array<{ syncedLyrics?: string; plainLyrics?: string }>;
  const synced = results.find(item => item.syncedLyrics?.trim());
  if (synced?.syncedLyrics) {
    const parsed = parseLrc(synced.syncedLyrics);
    if (parsed.length) return parsed;
  }
  const plain = results.find(item => item.plainLyrics?.trim());
  if (plain?.plainLyrics) {
    return plain.plainLyrics
      .split(/\r?\n/)
      .map(t => t.trim())
      .filter(Boolean)
      .map((text, idx) => ({ id: `plain-${idx}`, time: null, text }));
  }
  return [];
}

function loadPlayer() {
  const target = window as YouTubeWindow;
  if (target.YT?.Player) return Promise.resolve(target.YT);
  if (!iframeApi) {
    iframeApi = new Promise<YouTube>((resolve, reject) => {
      const script = document.createElement('script');
      const prior = target.onYouTubeIframeAPIReady;
      function cleanup() {
        window.clearTimeout(timeout);
        if (target.onYouTubeIframeAPIReady === loaded) target.onYouTubeIframeAPIReady = prior;
      }
      function failed() {
        cleanup();
        script.remove();
        reject(new Error('YouTube did not load.'));
      }
      function loaded() {
        cleanup();
        if (target.YT?.Player) resolve(target.YT);
        else failed();
        prior?.();
      }
      const timeout = window.setTimeout(failed, 12000);
      target.onYouTubeIframeAPIReady = loaded;
      script.src = 'https://www.youtube.com/iframe_api';
      script.async = true;
      script.onerror = failed;
      document.head.append(script);
    }).catch(error => {
      iframeApi = undefined;
      throw error;
    });
  }
  return iframeApi;
}

export function ClipPlayback({ song, started, onStart, onComplete, demo }: {
  song: LiveSong; started: boolean; onStart: () => Promise<boolean>; onComplete: () => void; demo?: boolean;
}) {
  const mount = useRef<HTMLDivElement>(null);
  const player = useRef<Player>();
  const lyricListRef = useRef<HTMLDivElement>(null);
  const activeLyricRef = useRef<HTMLButtonElement>(null);
  const scrubTrackRef = useRef<HTMLDivElement>(null);

  const [ready, setReady] = useState(Boolean(demo));
  const [status, setStatus] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [index, setIndex] = useState<number | null>(null);
  const [clipsDone, setClipsDone] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const [currentTime, setCurrentTime] = useState(song.clipOne);
  const [scrubTime, setScrubTime] = useState<number | null>(null);
  const [duration, setDuration] = useState(() => Math.max(song.clipOne + 30, song.clipTwo + 30, 180));
  const [lyrics, setLyrics] = useState<LyricLine[]>([]);
  const [lyricsLoading, setLyricsLoading] = useState(!demo);

  const sequence = useRef<{ index: number; start: number; played: boolean }>();
  const autoStartedRef = useRef(false);
  const scrubbingRef = useRef(false);
  const after = useRef(onComplete);
  after.current = onComplete;
  const onStartRef = useRef(onStart);
  onStartRef.current = onStart;
  const callbacks = useRef({ advance: () => {} });

  // Keep submitted lines usable even when lyrics are slow or unavailable.
  useEffect(() => {
    const fallback: LyricLine[] = [
      { id: 'clip-1', time: song.clipOne, text: song.lyricsOne.trim() },
      { id: 'clip-2', time: song.clipTwo, text: song.lyricsTwo.trim() },
    ].filter(line => line.text);
    setLyrics(fallback);
    setLyricsLoading(!demo && !fallback.length);
    if (demo) return;
    let active = true;
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 8000);
    void fetchSyncedLyrics(song.title, song.artist, controller.signal)
      .then(lines => {
        if (active && lines.length && (!fallback.length || lines.some(line => line.time !== null))) setLyrics(lines);
      })
      .catch(() => { /* Submitted clip text is still available. */ })
      .finally(() => {
        window.clearTimeout(timeout);
        if (active) setLyricsLoading(false);
      });
    return () => {
      active = false;
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [demo, song.title, song.artist, song.lyricsOne, song.lyricsTwo, song.clipOne, song.clipTwo]);

  const displayTime = scrubTime ?? currentTime;

  const timedLines = useMemo(() =>
    lyrics.filter((line): line is LyricLine & { time: number } => line.time !== null)
      .sort((a, b) => a.time - b.time), [lyrics]);

  // Locate the active line without filtering and scanning the full song on every tick.
  let low = 0;
  let high = timedLines.length;
  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    if (timedLines[mid].time <= displayTime + 0.3) low = mid + 1;
    else high = mid;
  }
  const activeLyricId = timedLines[low - 1]?.id;

  useEffect(() => {
    if (!activeLyricId || !activeLyricRef.current || !lyricListRef.current || scrubbingRef.current) return;
    const row = activeLyricRef.current.getBoundingClientRect();
    const box = lyricListRef.current.getBoundingClientRect();
    if (row.top < box.top + 14 || row.bottom > box.bottom - 14) {
      // Scroll just the lyrics pane so the host's controls stay on screen.
      lyricListRef.current.scrollBy({
        top: row.top - box.top + (row.height - box.height) / 2,
        behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
      });
    }
  }, [activeLyricId]);

  function runClip(clip: number) {
    const start = clip === 0 ? song.clipOne : song.clipTwo;
    sequence.current = { index: clip, start, played: false };
    setIndex(clip);
    setClipsDone(false);
    setCurrentTime(start);
    setBlocked(false);
    setStatus('');
    if (!demo) {
      player.current?.loadVideoById({ videoId: song.videoId, startSeconds: start });
      player.current?.playVideo();
    } else {
      setPlaying(true);
    }
  }

  function advance() {
    const active = sequence.current;
    if (!active) return;
    if (active.index === 0) { runClip(1); return; }
    sequence.current = undefined;
    setIndex(null);
    setClipsDone(true);
    setPlaying(false);
    player.current?.pauseVideo();
    after.current();
  }
  callbacks.current.advance = advance;

  useEffect(() => {
    if (demo) return;
    let current = true;
    let instance: Player | undefined;
    let timeout: number | undefined;
    function fail(message: string) {
      if (!current) return;
      current = false;
      window.clearTimeout(timeout);
      sequence.current = undefined;
      setReady(false);
      setBlocked(false);
      setIndex(null);
      setPlaying(false);
      setStatus(message);
    }
    loadPlayer().then(api => {
      if (!current || !mount.current) return;
      const child = document.createElement('div');
      mount.current.replaceChildren(child);
      // A loaded script does not guarantee the video iframe can connect.
      timeout = window.setTimeout(() => fail('The player took too long to connect.'), 10000);
      instance = new api.Player(child, {
        videoId: song.videoId,
        playerVars: { cc_load_policy: 0, controls: 0, disablekb: 1, modestbranding: 1, playsinline: 1, origin: window.location.origin, rel: 0 },
        events: {
          onReady(event) {
            if (!current) return;
            window.clearTimeout(timeout);
            const frame = mount.current?.querySelector('iframe');
            if (frame) frame.tabIndex = -1;
            player.current = event.target;
            const total = event.target.getDuration();
            if (Number.isFinite(total) && total > 0) setDuration(total);
            setReady(true);
            // Autoplay both clips immediately on load
            if (!autoStartedRef.current) {
              autoStartedRef.current = true;
              void (started ? Promise.resolve(true) : onStartRef.current()).then(ok => {
                if (ok && current) runClip(0);
              });
            }
          },
          onStateChange(event) {
            if (!current) return;
            const total = event.target.getDuration();
            if (Number.isFinite(total) && total > 0) setDuration(total);
            setPlaying(event.data === 1);
            const clip = sequence.current;
            if (!clip) return;
            if (event.data === 1) {
              clip.played = true;
              setBlocked(false);
            }
            if (event.data === 0 && clip.played) {
              if (event.target.getCurrentTime() < clip.start + CLIP_DURATION - 0.5) {
                sequence.current = undefined;
                setStatus('This clip ended early. Scrub below or open voting when ready.');
                setIndex(null);
              } else callbacks.current.advance();
            }
          },
          onError() {
            fail('This video can’t play here. Open each clip in YouTube, then return to vote.');
          },
          onAutoplayBlocked() { if (current && sequence.current) setBlocked(true); },
        },
      });
    }).catch(() => fail('YouTube did not load. Check your connection or open the clips directly.'));

    return () => {
      current = false;
      window.clearTimeout(timeout);
      instance?.destroy();
      player.current = undefined;
    };
  }, [song.videoId, demo, attempt]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (demo || !playing) return;
    const timer = window.setInterval(() => {
      if (!player.current || scrubbingRef.current) return;
      const t = player.current.getCurrentTime();
      if (Number.isFinite(t)) setCurrentTime(t);
      const total = player.current.getDuration();
      if (Number.isFinite(total) && total > 0) setDuration(total);
      const clip = sequence.current;
      if (clip?.played && t >= clip.start + CLIP_DURATION) {
        callbacks.current.advance();
      }
    }, 150);
    return () => window.clearInterval(timer);
  }, [demo, playing]);

  useEffect(() => {
    if (!demo) return;
    if (!autoStartedRef.current) {
      autoStartedRef.current = true;
      void (started ? Promise.resolve(true) : onStartRef.current()).then(ok => {
        if (ok) runClip(0);
      });
    }
  }, [demo]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!demo || index === null || !playing) return;
    const timer = window.setTimeout(() => callbacks.current.advance(), 1800);
    return () => window.clearTimeout(timer);
  }, [demo, index, playing]);

  async function replayClips() {
    if (await onStart()) runClip(0);
  }

  const seekToTime = useCallback((seconds: number, autoPlay = true) => {
    const maxSec = duration > 0 ? duration : 600;
    const clamped = Math.max(0, Math.min(maxSec, seconds));
    // Exit auto-cutoff clip sequence so scrubbing/listening works across the whole song
    sequence.current = undefined;
    setIndex(null);
    setClipsDone(false);
    setCurrentTime(clamped);
    setBlocked(false);
    setStatus('');
    if (demo) {
      if (autoPlay) setPlaying(true);
      return;
    }
    if (!player.current) return;
    player.current.seekTo(clamped, true);
    if (autoPlay) player.current.playVideo();
  }, [demo, duration]);

  const lyricRows = useMemo(() => lyrics.map(line => {
    const isActive = activeLyricId === line.id;
    return line.time !== null && ready ? (
      <button
        key={line.id}
        type="button"
        ref={isActive ? activeLyricRef : undefined}
        className="vu-live-lyric-line"
        data-active={isActive || undefined}
        onClick={() => seekToTime(line.time!)}
      >
        <span className="vu-live-lyric-time">{timeLabel(Math.floor(line.time))}</span>
        <span>{line.text}</span>
      </button>
    ) : (
      <div key={line.id} className="vu-live-lyric-static">{line.text}</div>
    );
  }), [lyrics, activeLyricId, ready, seekToTime]);

  function togglePlayPause() {
    if (demo) {
      setPlaying(p => !p);
      return;
    }
    if (!player.current) return;
    if (playing) player.current.pauseVideo();
    else player.current.playVideo();
  }

  function timeFromClientX(clientX: number) {
    const track = scrubTrackRef.current;
    if (!track || !duration) return currentTime;
    const rect = track.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
    return ratio * duration;
  }

  function startScrub(event: React.PointerEvent<HTMLDivElement>) {
    if (!ready || !event.isPrimary || event.button !== 0) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    scrubbingRef.current = true;
    setScrubTime(timeFromClientX(event.clientX));
  }

  function cancelScrub() {
    if (!scrubbingRef.current) return;
    scrubbingRef.current = false;
    setScrubTime(null);
  }

  function playbackLabel() {
    if (!ready) return status ? 'Player unavailable' : 'Connecting to YouTube…';
    if (blocked) return 'Tap Play to start';
    if (index !== null) return (playing ? 'Playing Clip ' : 'Clip ') + (index + 1) + ' of 2';
    if (clipsDone) return 'Clips finished · scrub or open voting';
    return playing ? 'Playing audio' : 'Audio player';
  }

  const failed = !!status && !ready;
  const clipStart = index === 1 ? song.clipTwo : song.clipOne;
  const left = Math.max(0, Math.min(CLIP_DURATION, Math.ceil(clipStart + CLIP_DURATION - currentTime)));
  const clip1Pct = duration > 0 ? Math.min(100, Math.max(0, (song.clipOne / duration) * 100)) : 0;
  const clip2Pct = duration > 0 ? Math.min(100, Math.max(0, (song.clipTwo / duration) * 100)) : 0;
  const progressPct = duration > 0 ? Math.min(100, Math.max(0, (displayTime / duration) * 100)) : 0;

  return (
    <div className="vu-live-playback" data-unavailable={failed || undefined}>
      {status && <p className="vu-hub-error" role="alert">{status}</p>}
      {!demo && (status || blocked) && (
        <div className="vu-hub-actions">
          {!ready && <button className="vu-hub-button" type="button" onClick={() => {
            autoStartedRef.current = false;
            setStatus('');
            setAttempt(value => value + 1);
          }}>Retry player</button>}
          {[song.clipOne, song.clipTwo].map((start, index) => (
            <a key={start} className="vu-hub-secondary" target="_blank" rel="noreferrer"
              onClick={() => player.current?.pauseVideo()}
              href={clipLink(song.videoId, start)}>
              Open clip {index + 1} in YouTube
            </a>
          ))}
        </div>
      )}

      <div className="vu-live-audio-stage">
        {!demo && <div className="vu-live-video-hidden" ref={mount} aria-hidden="true" />}

        <div className="vu-live-audio-overlay">
          <div className="vu-live-audio-header">
            <span className="vu-live-audio-badge" role="status">{playbackLabel()}</span>
            {index !== null && !demo && <span className="vu-live-time" role="timer">{left}s left</span>}
            <div className="vu-live-clip-jumps">
              <button type="button" className="vu-live-jump-btn" disabled={!ready} onClick={() => seekToTime(song.clipOne)}>
                Clip 1 ({timeLabel(song.clipOne)})
              </button>
              <button type="button" className="vu-live-jump-btn" disabled={!ready} onClick={() => seekToTime(song.clipTwo)}>
                Clip 2 ({timeLabel(song.clipTwo)})
              </button>
              {index === null && (
                <button type="button" className="vu-live-jump-btn" disabled={!ready} onClick={() => void replayClips()}>
                  Replay both clips
                </button>
              )}
            </div>
          </div>

          <div className="vu-live-lyrics-box" ref={lyricListRef} aria-label="Song lyrics">
            {lyricsLoading ? (
              <p className="vu-live-lyrics-empty">Loading lyrics…</p>
            ) : lyrics.length > 0 ? (
              <div className="vu-live-lyrics-lines">
                {lyricRows}
              </div>
            ) : failed ? null : (
              <p className="vu-live-lyrics-empty">No synced lyrics found. Use the clip buttons or scrub bar to listen.</p>
            )}
          </div>

          <div className="vu-live-audio-controls">
            <div className="vu-live-scrub-row">
              <span className="vu-live-time">{timeLabel(Math.floor(displayTime))}</span>
              <div
                className="vu-live-scrub-track"
                ref={scrubTrackRef}
                role="slider"
                tabIndex={ready ? 0 : -1}
                aria-disabled={!ready}
                aria-label="Seek song position"
                aria-valuemin={0}
                aria-valuemax={Math.floor(duration)}
                aria-valuenow={Math.floor(Math.min(displayTime, duration))}
                aria-valuetext={timeLabel(Math.floor(displayTime))}
                onPointerDown={startScrub}
                onPointerMove={event => {
                  if (scrubbingRef.current && event.currentTarget.hasPointerCapture(event.pointerId)) {
                    setScrubTime(timeFromClientX(event.clientX));
                  }
                }}
                onPointerUp={event => {
                  if (!scrubbingRef.current || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
                  cancelScrub();
                  seekToTime(timeFromClientX(event.clientX), true);
                }}
                onLostPointerCapture={cancelScrub}
                onPointerCancel={cancelScrub}
                onKeyDown={event => {
                  if (!ready) return;
                  const destinations: Record<string, number> = {
                    ArrowLeft: currentTime - 5, ArrowRight: currentTime + 5,
                    ArrowDown: currentTime - 5, ArrowUp: currentTime + 5,
                    Home: 0, End: duration,
                  };
                  if (Object.hasOwn(destinations, event.key)) {
                    event.preventDefault();
                    seekToTime(destinations[event.key], playing);
                  }
                }}
              >
                <div className="vu-live-scrub-fill" style={{ width: `${progressPct}%` }} />
                <span className="vu-live-scrub-marker" style={{ left: `${clip1Pct}%` }} title={`Clip 1 (${timeLabel(song.clipOne)})`} />
                <span className="vu-live-scrub-marker" style={{ left: `${clip2Pct}%` }} title={`Clip 2 (${timeLabel(song.clipTwo)})`} />
                <span className="vu-live-scrub-thumb" style={{ left: `${progressPct}%` }} />
              </div>
              <span className="vu-live-time">{timeLabel(Math.floor(duration))}</span>
            </div>

            <div className="vu-live-transport-center">
              <button type="button" className="vu-live-icon-ctl" aria-label="Back 5 seconds" disabled={!ready} onClick={() => seekToTime(currentTime - 5, playing)}>
                <RotateCcw size={15} />
              </button>
              <button type="button" className="vu-live-play-ctl" aria-label={playing ? 'Pause' : 'Play'} disabled={!ready} onClick={togglePlayPause}>
                {playing ? <Pause size={17} /> : <Play size={17} />}
              </button>
              <button type="button" className="vu-live-icon-ctl" aria-label="Forward 5 seconds" disabled={!ready} onClick={() => seekToTime(currentTime + 5, playing)}>
                <RotateCw size={15} />
              </button>
              {blocked && (
                <button type="button" className="vu-hub-button" onClick={() => player.current?.playVideo()}>
                  Start audio
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

    </div>
  );
}
