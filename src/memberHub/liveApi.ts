import { loadMemberDatabase } from '../utils/loadMemberDatabase';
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
export type LiveNotice = { id: string; phase: 'submissions' | 'live' } | null;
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

async function readSnapshot<T>(endpoint: 'vu_hub_live_state' | 'vu_hub_live_notice', token: string, signal?: AbortSignal): Promise<T> {
  const client = await loadMemberDatabase();
  if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
  const controller = new AbortController();
  const abort = () => controller.abort();
  signal?.addEventListener('abort', abort, { once: true });
  const timeout = window.setTimeout(abort, 6000);
  try {
    const { data, error } = await client.rpc(endpoint, { p_token: token }).abortSignal(controller.signal);
    if (error) throw new HubError(error.code, error.message);
    return data;
  } finally {
    window.clearTimeout(timeout);
    signal?.removeEventListener('abort', abort);
  }
}

export async function readLiveNotice(token: string, signal: AbortSignal, compact: boolean): Promise<LiveNotice> {
  if (compact) {
    try {
      const { liveNotice } = await readSnapshot<{ liveNotice: LiveNotice }>('vu_hub_live_notice', token, signal);
      return liveNotice;
    } catch (error) {
      // An older PostgREST cache can briefly lack the new notice endpoint.
      if (!(error instanceof HubError) || error.code !== 'PGRST202') throw error;
    }
  }
  const { session } = await readSnapshot<LiveState>('vu_hub_live_state', token, signal);
  return session && session.phase !== 'finished' ? { id: session.id, phase: session.phase } : null;
}

export function liveSource(token: string): LiveSource {
  return {
    read(signal) { return readSnapshot<LiveState>('vu_hub_live_state', token, signal); },
    async act(action, fields) {
      const client = await loadMemberDatabase();
      const { data, error } = await client.rpc('vu_hub_live_action', { p_token: token, p_action: action, p_data: fields });
      if (error) throw new HubError(error.code, error.message);
      return data;
    },
  };
}

// One in-flight read per feed. Focus and visibility can fire together on mobile.
export function pollVisible(intervalMs: number, refresh: (signal: AbortSignal) => Promise<void>, immediate = true) {
  let pending = false;
  let lastStart = -Infinity;
  const controller = new AbortController();
  async function poll() {
    if (document.hidden || navigator.onLine === false || pending || controller.signal.aborted) return;
    const now = performance.now();
    if (now - lastStart < 350) return;
    lastStart = now;
    pending = true;
    try { await refresh(controller.signal); }
    finally { pending = false; }
  }
  let timer: number | undefined;
  function schedule(read = true) {
    window.clearInterval(timer);
    if (document.hidden) return;
    if (read) void poll();
    timer = window.setInterval(poll, intervalMs);
  }
  const visibility = () => schedule();
  schedule(immediate);
  window.addEventListener('focus', poll);
  window.addEventListener('online', poll);
  document.addEventListener('visibilitychange', visibility);
  return () => {
    controller.abort();
    window.clearInterval(timer);
    window.removeEventListener('focus', poll);
    window.removeEventListener('online', poll);
    document.removeEventListener('visibilitychange', visibility);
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

export function clipLink(videoId: string, seconds: number) {
  return 'https://www.youtube.com/watch?v=' + encodeURIComponent(videoId) + '&t=' + seconds + 's';
}
