import { useEffect, useRef, useState } from 'react';
import { timeLabel, type LiveSong } from './liveApi';

type Player = {
  loadVideoById: (settings: { videoId: string; startSeconds: number; endSeconds: number }) => void;
  getCurrentTime: () => number;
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
  const [ready, setReady] = useState(Boolean(demo));
  const [status, setStatus] = useState('');
  const [index, setIndex] = useState<number | null>(null);
  const [blocked, setBlocked] = useState(false);
  const sequence = useRef<{ index: number; start: number; played: boolean }>();
  const after = useRef(onComplete);
  after.current = onComplete;
  const callbacks = useRef({ advance: () => {} });

  function runClip(clip: number) {
    const start = clip === 0 ? song.clipOne : song.clipTwo;
    sequence.current = { index: clip, start, played: false };
    setIndex(clip);
    setBlocked(false);
    setStatus('');
    if (!demo) player.current?.loadVideoById({ videoId: song.videoId, startSeconds: start, endSeconds: start + 15 });
  }

  function advance() {
    const active = sequence.current;
    if (!active) return;
    if (active.index === 0) { runClip(1); return; }
    sequence.current = undefined;
    setIndex(null);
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
        playerVars: { cc_load_policy: 1, playsinline: 1, origin: window.location.origin, rel: 0 },
        events: {
          onReady(event) {
            if (!current) return;
            player.current = event.target;
            setReady(true);
          },
          onStateChange(event) {
            const clip = sequence.current;
            if (!current || !clip) return;
            if (event.data === 1) {
              clip.played = true;
              setBlocked(false);
            }
            if (event.data === 0 && clip.played) {
              if (event.target.getCurrentTime() < clip.start + 14.5) {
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
            setStatus('YouTube can’t play this video here. Try it in YouTube or open voting manually.');
          },
          onAutoplayBlocked() { if (current && sequence.current) setBlocked(true); },
        },
      });
    }).catch(error => { if (current) setStatus(error.message); });

    const timer = window.setInterval(() => {
      const clip = sequence.current;
      if (clip?.played && player.current && player.current.getCurrentTime() >= clip.start + 15) {
        callbacks.current.advance();
      }
    }, 100);
    return () => { current = false; window.clearInterval(timer); instance?.destroy(); player.current = undefined; };
  }, [song.videoId, demo]);

  useEffect(() => {
    if (!demo || index === null) return;
    const timer = window.setTimeout(() => callbacks.current.advance(), 1800);
    return () => window.clearTimeout(timer);
  }, [demo, index]);

  async function start() {
    if (await onStart()) runClip(0);
  }

  const lyrics = index === 0 ? song.lyricsOne : index === 1 ? song.lyricsTwo : '';
  return <div className="vu-live-playback">
    {demo ? <div className="vu-live-sim-player">{index === null ? 'Clip simulator' : `Playing sample clip ${index + 1} of 2`}</div>
      : <div className="vu-live-video" ref={mount} />}
    <div className="vu-hub-actions">
      {index === null && <button className="vu-hub-button" type="button" disabled={!ready} onClick={() => void start()}>
        {started ? 'Replay both clips' : demo ? 'Simulate both clips' : 'Play both clips'}
      </button>}
      {index !== null && <span role="status">Clip {index + 1} of 2 · {timeLabel(index === 0 ? song.clipOne : song.clipTwo)}</span>}
      {index !== null && blocked && <button type="button" className="vu-hub-button" onClick={() => player.current?.playVideo()}>Resume playback</button>}
      {!demo && <a className="vu-hub-secondary" href={`https://www.youtube.com/watch?v=${song.videoId}`} target="_blank" rel="noreferrer">Open in YouTube</a>}
    </div>
    {lyrics && <p className="vu-live-lyrics">{lyrics}</p>}
    {status && <p className="vu-hub-error" role="alert">{status}</p>}
  </div>;
}
