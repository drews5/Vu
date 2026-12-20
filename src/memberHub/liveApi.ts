import { loadSupabase } from '../utils/loadSupabase';
import { HubError } from './api';

export const choices = ['yes', 'no', 'maybe'] as const;
export type Choice = typeof choices[number];
export type Totals = Record<Choice, number>;
export type LiveSong = {
  id: string; title: string; artist: string; videoId: string; clipOne: number; clipTwo: number;
  pitch: string; lyricsOne: string; lyricsTwo: string; pile: Choice | null;
};
export type LiveItem = {
  id: string; phase: 'queued' | 'listening' | 'voting' | 'tallied'; position: number; queueSize: number;
  decision: Choice | null; closesAt: string | null; song: LiveSong; choice: Choice | null; totals: Totals | null;
  previous: Array<{ round: number; totals: Totals; decision: Choice | null }>;
};
export type LiveSession = {
  id: string; title: string; phase: 'submissions' | 'live' | 'finished'; limit: number; votingSeconds: number;
  round: number; isHost: boolean; submitted: number; submitters: number;
};
export type LiveState = {
  session: LiveSession | null; item?: LiveItem | null; songs?: LiveSong[]; mine?: LiveSong[]; serverNow?: string;
};
type Submission = Omit<LiveSong, 'id' | 'pile'> & { id?: string };
export type LiveCommand =
  | ['create', { title: string; limit: number; votingSeconds: number }]
  | ['submit' | 'add', { sessionId: string } & Submission]
  | ['withdraw', { sessionId: string; id: string }]
  | ['start' | 'takeover' | 'finish', { sessionId: string }]
  | ['play' | 'open' | 'close' | 'advance', { sessionId: string; itemId: string }]
  | ['vote' | 'assign', { sessionId: string; itemId: string; choice: Choice }]
  | ['round', { sessionId: string; ids: string[] }];
export type LiveSource = {
  read: (signal?: AbortSignal) => Promise<LiveState>;
  act: (...command: LiveCommand) => Promise<LiveState>;
};

export function liveSource(token: string): LiveSource {
  return {
    async read(signal) {
      const client = await loadSupabase();
      const controller = new AbortController();
      const abort = () => controller.abort();
      if (signal?.aborted) abort();
      else signal?.addEventListener('abort', abort, { once: true });
      const timeout = window.setTimeout(abort, 6000);
      try {
        const { data, error } = await client.rpc('vu_hub_live_state', { p_token: token })
          .abortSignal(controller.signal);
        if (error) throw new HubError(error.code, error.message);
        return data;
      } finally {
        window.clearTimeout(timeout);
        signal?.removeEventListener('abort', abort);
      }
    },
    async act(action, fields) {
      const client = await loadSupabase();
      const { data, error } = await client.rpc('vu_hub_live_action', { p_token: token, p_action: action, p_data: fields });
      if (error) throw new HubError(error.code, error.message);
      return data;
    },
  };
}

// One in-flight read per feed. Focus and visibility can fire together on mobile.
export function pollVisible(intervalMs: number, refresh: (signal: AbortSignal) => Promise<void>) {
  let pending = false;
  let lastStart = -Infinity;
  const controller = new AbortController();
  async function poll() {
    if (document.hidden || pending || controller.signal.aborted) return;
    const now = performance.now();
    if (now - lastStart < 350) return;
    lastStart = now;
    pending = true;
    try { await refresh(controller.signal); }
    finally { pending = false; }
  }
  void poll();
  const timer = window.setInterval(poll, intervalMs);
  window.addEventListener('focus', poll);
  window.addEventListener('online', poll);
  document.addEventListener('visibilitychange', poll);
  return () => {
    controller.abort();
    window.clearInterval(timer);
    window.removeEventListener('focus', poll);
    window.removeEventListener('online', poll);
    document.removeEventListener('visibilitychange', poll);
  };
}

export function youtubeId(input: string) {
  try {
    const url = new URL(input.trim());
    if (url.protocol !== 'https:' || url.username || url.password) return null;
    const host = url.hostname.toLowerCase();
    const [kind, id, extra] = url.pathname.split('/').filter(Boolean);
    const result = host === 'youtu.be' && !id ? kind
      : ['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com'].includes(host)
        ? kind === 'watch' && !id ? url.searchParams.get('v')
          : ['shorts', 'embed', 'live'].includes(kind) && !extra ? id : null
        : null;
    return result && /^[A-Za-z0-9_-]{11}$/.test(result) ? result : null;
  } catch { return null; }
}

export function timestamp(input: string) {
  const parts = input.trim().split(':');
  if (parts.length > 3 || !parts.every((part, i) => /^\d+$/.test(part) &&
    (i === 0 || part.length === 2 && Number(part) < 60))) return null;
  const amount = parts.reduce((seconds, part) => seconds * 60 + Number(part), 0);
  return amount <= 86385 ? amount : null;
}

export function timeLabel(seconds: number) {
  const hour = Math.floor(seconds / 3600);
  const minutes = Math.floor(seconds / 60) % 60;
  const suffix = String(seconds % 60).padStart(2, '0');
  return hour ? `${hour}:${String(minutes).padStart(2, '0')}:${suffix}` : `${minutes}:${suffix}`;
}
