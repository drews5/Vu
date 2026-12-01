import { useEffect, useMemo, useRef, useState } from 'react';
import { Disc3, Pause, Play, RotateCcw, RotateCw } from 'lucide-react';
import { timeLabel, type LiveSong } from './liveApi';

type Player = {
  loadVideoById: (settings: { videoId: string; startSeconds: number; endSeconds?: number }) => void;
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
  clip: 1 | 2;
  time: number;
  text: string;
};

const CLIP_DURATION = 15;

function parseTimestampPrefix(line: string): { time: number; text: string } | null {
  const match = line.match(/^\[?(\d{1,2}):(\d{2})\]?\s+(.*)$/);
  if (!match) return null;
  const minutes = Number(match[1]);
  const seconds = Number(match[2]);
  if (seconds >= 60) return null;
  return { time: minutes * 60 + seconds, text: match[3].trim() };
}

function buildClipLyrics(raw: string, clipStart: number, clip: 1 | 2): LyricLine[] {
  const lines = raw
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(Boolean);
  if (!lines.length) return [];

  const parsed = lines.map(parseTimestampPrefix);
  if (parsed.every(Boolean)) {
    return parsed.map((entry, idx) => ({
      id: `${clip}-${idx}`,
      clip,
      time: entry!.time,
      text: entry!.text,
    }));
  }

  return lines.map((text, idx) => ({
    id: `${clip}-${idx}`,
    clip,
    time: Math.round(clipStart + (idx * CLIP_DURATION) / lines.length),
    text: parsed[idx]?.text ?? text,
  }));
}

function loadPlayer() {
  const target = window as YouTubeWindow;
  if (target.YT?.Player) return Promise.resolve(target.YT);
  if (!iframeApi) {
    iframeApi = new Promise<YouTube>((resolve, reject) => {
      const script = document.createElement('script');
      const timeout = window.setTimeout(() => {
        script.remove();
        reject(new Error('YouTube did not load.'));
      }, 12000);
      const prior = target.onYouTubeIframeAPIReady;
      target.onYouTubeIframeAPIReady = () => {
        prior?.();
        window.clearTimeout(timeout);
        if (target.YT?.Player) resolve(target.YT);
        else reject(new Error('YouTube did not load.'));
      };
      script.src = 'https://www.youtube.com/iframe_api';
      script.async = true;
      script.onerror = () => {
        window.clearTimeout(timeout);
        script.remove();
        reject(new Error('YouTube did not load.'));
      };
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

  const [ready, setReady] = useState(Boolean(demo));
  const [status, setStatus] = useState('');
  const [index, setIndex] = useState<number | null>(null);
  const [playing, setPlaying] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const [currentTime, setCurrentTime] = useState(song.clipOne);
  const [duration, setDuration] = useState(() => Math.max(song.clipTwo + 30, 180));
  const [scrubbing, setScrubbing] = useState(false);

  const sequence = useRef<{ index: number; start: number; played: boolean }>();
  const after = useRef(onComplete);
  after.current = onComplete;
  const callbacks = useRef({ advance: () => {} });

  const allLyrics = useMemo<LyricLine[]>(() => [
    ...buildClipLyrics(song.lyricsOne, song.clipOne, 1),
    ...buildClipLyrics(song.lyricsTwo, song.clipTwo, 2),
  ], [song.lyricsOne, song.clipOne, song.lyricsTwo, song.clipTwo]);

  const activeLyricId = useMemo(() => {
    if (!allLyrics.length) return null;
    const sorted = [...allLyrics].sort((a, b) => a.time - b.time);
    let current: LyricLine | undefined;
    for (const line of sorted) {
      if (line.time <= currentTime + 0.35) current = line;
      else break;
    }
    return current?.id ?? null;
  }, [allLyrics, currentTime]);

  useEffect(() => {
    if (!activeLyricId || !activeLyricRef.current || !lyricListRef.current) return;
    const row = activeLyricRef.current.getBoundingClientRect();
    const box = lyricListRef.current.getBoundingClientRect();
    if (row.top < box.top + 16 || row.bottom > box.bottom - 16) {
      activeLyricRef.current.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }
  }, [activeLyricId]);

  function runClip(clip: number) {
    const start = clip === 0 ? song.clipOne : song.clipTwo;
    sequence.current = { index: clip, start, played: false };
    setIndex(clip);
    setCurrentTime(start);
    setBlocked(false);
    setStatus('');
    if (!demo) {
      player.current?.loadVideoById({ videoId: song.videoId, startSeconds: start, endSeconds: start + CLIP_DURATION });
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
    setPlaying(false);
    player.current?.pauseVideo();
    after.current();
  }
  callbacks.current.advance = advance;

  useEffect(() => {
    if (demo) return;
    let current = true;
    let instance: Player | undefined;
    loadPlayer().then(api => {
      if (!current || !mount.current) return;
      const child = document.createElement('div');
      mount.current.replaceChildren(child);
      instance = new api.Player(child, {
        videoId: song.videoId,
        playerVars: { cc_load_policy: 0, controls: 0, disablekb: 1, modestbranding: 1, playsinline: 1, origin: window.location.origin, rel: 0 },
        events: {
          onReady(event) {
            if (!current) return;
            player.current = event.target;
            const total = event.target.getDuration();
            if (Number.isFinite(total) && total > 0) setDuration(total);
            setReady(true);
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
                setStatus('This clip ended early. Check the timestamp or open voting manually.');
                setIndex(null);
              } else callbacks.current.advance();
            }
          },
          onError() {
            if (!current) return;
            sequence.current = undefined;
            setIndex(null);
            setPlaying(false);
            setStatus('YouTube can’t play this video here. Try it in YouTube or open voting manually.');
          },
          onAutoplayBlocked() { if (current && sequence.current) setBlocked(true); },
        },
      });
    }).catch(error => { if (current) setStatus(error.message); });

    const timer = window.setInterval(() => {
      if (!player.current) return;
      const t = player.current.getCurrentTime();
      if (Number.isFinite(t) && !scrubbing) setCurrentTime(t);
      const total = player.current.getDuration();
      if (Number.isFinite(total) && total > 0) setDuration(total);
      const clip = sequence.current;
      if (clip?.played && t >= clip.start + CLIP_DURATION) {
        callbacks.current.advance();
      }
    }, 150);
    return () => { current = false; window.clearInterval(timer); instance?.destroy(); player.current = undefined; };
  }, [song.videoId, demo, scrubbing]);

  useEffect(() => {
    if (!demo || index === null) return;
    const timer = window.setTimeout(() => callbacks.current.advance(), 1800);
    return () => window.clearTimeout(timer);
  }, [demo, index]);

  async function start() {
    if (await onStart()) runClip(0);
  }

  function seekToTime(seconds: number, autoPlay = true) {
    const clamped = Math.max(0, Math.min(duration || 600, seconds));
    // Exit 15s auto-cutoff sequence so user can freely scrub/listen to any part
    sequence.current = undefined;
    setIndex(null);
    setCurrentTime(clamped);
    setBlocked(false);
    if (demo) {
      if (autoPlay) setPlaying(true);
      return;
    }
    if (!player.current) return;
    player.current.seekTo(clamped, true);
    if (autoPlay) player.current.playVideo();
  }

  function togglePlayPause() {
    if (demo) {
      setPlaying(p => !p);
      return;
    }
    if (!player.current) return;
    if (playing) {
      player.current.pauseVideo();
    } else {
      player.current.playVideo();
    }
  }

  const clip1Pct = duration > 0 ? Math.min(100, Math.max(0, (song.clipOne / duration) * 100)) : 0;
  const clip2Pct = duration > 0 ? Math.min(100, Math.max(0, (song.clipTwo / duration) * 100)) : 0;
  const progressPct = duration > 0 ? Math.min(100, Math.max(0, (currentTime / duration) * 100)) : 0;

  return (
    <div className="vu-live-playback">
      <div className="vu-live-audio-stage">
        {/* Keep YouTube player mounted and active underneath so audio loads & plays without visual distraction */}
        {!demo && <div className="vu-live-video-hidden" ref={mount} aria-hidden="true" />}

        <div className="vu-live-audio-overlay">
          <div className="vu-live-audio-header">
            <div className="vu-live-audio-art" data-playing={playing || undefined} aria-hidden="true">
              <Disc3 size={24} />
            </div>
            <div className="vu-live-audio-meta">
              <strong>{song.title}</strong>
              <span>{song.artist}</span>
            </div>
            <span className="vu-live-audio-badge">
              {index !== null ? `Clip ${index + 1} of 2` : playing ? 'Playing audio' : 'Audio only'}
            </span>
          </div>

          <div className="vu-live-lyrics-box" ref={lyricListRef} aria-label="Song lyrics">
            {allLyrics.length > 0 ? (
              <div className="vu-live-lyrics-lines">
                {allLyrics.map((line, i) => {
                  const prevClip = i > 0 ? allLyrics[i - 1].clip : null;
                  const showDivider = prevClip !== line.clip;
                  const isActive = activeLyricId === line.id;
                  return (
                    <div key={line.id} className="vu-live-lyric-group">
                      {showDivider && (
                        <button
                          type="button"
                          className="vu-live-clip-tag"
                          onClick={() => seekToTime(line.clip === 1 ? song.clipOne : song.clipTwo)}
                        >
                          Clip {line.clip} · {timeLabel(line.clip === 1 ? song.clipOne : song.clipTwo)}
                        </button>
                      )}
                      <button
                        type="button"
                        ref={isActive ? activeLyricRef : undefined}
                        className="vu-live-lyric-line"
                        data-active={isActive || undefined}
                        onClick={() => seekToTime(line.time)}
                        title={`Jump to ${timeLabel(line.time)}`}
                      >
                        <span className="vu-live-lyric-time">{timeLabel(line.time)}</span>
                        <span>{line.text}</span>
                      </button>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="vu-live-lyrics-empty">
                <p>No lyrics submitted for this song. Jump to a clip or scrub below:</p>
                <div className="vu-live-clip-jumps">
                  <button type="button" className="vu-live-clip-tag" onClick={() => seekToTime(song.clipOne)}>
                    Clip 1 · {timeLabel(song.clipOne)}
                  </button>
                  <button type="button" className="vu-live-clip-tag" onClick={() => seekToTime(song.clipTwo)}>
                    Clip 2 · {timeLabel(song.clipTwo)}
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className="vu-live-audio-controls">
            <div className="vu-live-scrub-row">
              <span className="vu-live-time">{timeLabel(Math.floor(currentTime))}</span>
              <div className="vu-live-scrub-track">
                <div className="vu-live-scrub-fill" style={{ width: `${progressPct}%` }} />
                <span className="vu-live-scrub-marker" style={{ left: `${clip1Pct}%` }} title={`Clip 1 (${timeLabel(song.clipOne)})`} />
                <span className="vu-live-scrub-marker" style={{ left: `${clip2Pct}%` }} title={`Clip 2 (${timeLabel(song.clipTwo)})`} />
                <input
                  type="range"
                  aria-label="Seek song position"
                  min={0}
                  max={Math.max(1, Math.floor(duration))}
                  step={1}
                  value={Math.min(Math.floor(duration), Math.floor(currentTime))}
                  onPointerDown={() => setScrubbing(true)}
                  onPointerUp={() => setScrubbing(false)}
                  onChange={event => {
                    const next = Number(event.target.value);
                    setCurrentTime(next);
                    seekToTime(next, playing);
                  }}
                />
              </div>
              <span className="vu-live-time">{timeLabel(Math.floor(duration))}</span>
            </div>

            <div className="vu-live-transport-row">
              <div className="vu-live-transport-left">
                <button type="button" className="vu-live-jump-btn" onClick={() => seekToTime(song.clipOne)} title={`Jump to Clip 1 (${timeLabel(song.clipOne)})`}>
                  Clip 1
                </button>
                <button type="button" className="vu-live-jump-btn" onClick={() => seekToTime(song.clipTwo)} title={`Jump to Clip 2 (${timeLabel(song.clipTwo)})`}>
                  Clip 2
                </button>
              </div>
              <div className="vu-live-transport-center">
                <button type="button" className="vu-live-icon-ctl" aria-label="Back 5 seconds" disabled={!ready} onClick={() => seekToTime(currentTime - 5, playing)}>
                  <RotateCcw size={16} />
                </button>
                <button type="button" className="vu-live-play-ctl" aria-label={playing ? 'Pause' : 'Play'} disabled={!ready} onClick={togglePlayPause}>
                  {playing ? <Pause size={18} /> : <Play size={18} />}
                </button>
                <button type="button" className="vu-live-icon-ctl" aria-label="Forward 5 seconds" disabled={!ready} onClick={() => seekToTime(currentTime + 5, playing)}>
                  <RotateCw size={16} />
                </button>
              </div>
              <div className="vu-live-transport-right">
                {index === null && (
                  <button className="vu-live-sequence-btn" type="button" disabled={!ready} onClick={() => void start()}>
                    {started ? 'Replay clips' : demo ? 'Simulate clips' : 'Play both clips'}
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      {index !== null && blocked && (
        <div className="vu-hub-actions">
          <button type="button" className="vu-hub-button" onClick={() => player.current?.playVideo()}>Resume playback</button>
        </div>
      )}
      {status && <p className="vu-hub-error" role="alert">{status}</p>}
    </div>
  );
}
