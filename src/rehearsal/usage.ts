import { logHubUsage, type UsageReport } from '../memberHub/api';
import { readSetting, saveSetting } from './catalog';

export const DEFAULT_MD_PICK_SONG_ID = '2acf9ac9-23b6-4bad-86fe-fb1f70c96a1e'; // Body

export type PersonalSongUsage = {
  totalSeconds: number;
  audioSeconds: number;
  scrollSeconds: number;
  sessions: number;
  lastPart?: string;
  lastAt: number;
};

export type PersonalUsageStore = {
  memberName?: string;
  songs: Record<string, PersonalSongUsage>;
};

export function normalizeRecentSongs(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((item): item is string => typeof item === 'string' && item.trim().length > 0).slice(0, 12);
}

export function pushRecentSongList(current: unknown, songId: string): string[] {
  const existing = normalizeRecentSongs(current);
  return [songId, ...existing.filter(id => id !== songId)].slice(0, 10);
}

export function readPersonalUsage(): PersonalUsageStore {
  const raw = readSetting<PersonalUsageStore | null>('usage-v1', null);
  if (!raw || typeof raw !== 'object' || !raw.songs || typeof raw.songs !== 'object') {
    return { songs: {} };
  }
  return { memberName: raw.memberName, songs: raw.songs };
}

export function recordPersonalUsage(
  songId: string,
  seconds: number,
  mode: 'audio' | 'scroll',
  part: string | undefined,
  newSession: boolean,
  memberName?: string,
  token?: string,
  syncSave?: (key: string, value: unknown) => void,
) {
  const addSecs = Math.max(0, Math.round(seconds));
  const store = readPersonalUsage();
  const prev = store.songs[songId] ?? { totalSeconds: 0, audioSeconds: 0, scrollSeconds: 0, sessions: 0, lastAt: 0 };
  const updated: PersonalUsageStore = {
    memberName: memberName || store.memberName,
    songs: {
      ...store.songs,
      [songId]: {
        totalSeconds: prev.totalSeconds + addSecs,
        audioSeconds: prev.audioSeconds + (mode === 'audio' ? addSecs : 0),
        scrollSeconds: prev.scrollSeconds + (mode === 'scroll' ? addSecs : 0),
        sessions: prev.sessions + (newSession ? 1 : 0),
        lastPart: part || prev.lastPart,
        lastAt: Date.now(),
      },
    },
  };
  saveSetting('usage-v1', updated);
  syncSave?.('score-part:usage-v1', updated);
  if (token) {
    void logHubUsage(token, songId, addSecs, mode, part, newSession).catch(() => {});
  }
}

export function buildLocalFallbackUsageReport(
  memberId: string,
  memberName: string,
  personalRaw?: unknown,
): UsageReport {
  const stored = (personalRaw && typeof personalRaw === 'object' && 'songs' in (personalRaw as object))
    ? (personalRaw as PersonalUsageStore)
    : readPersonalUsage();

  const entries = Object.entries(stored.songs ?? {});
  let totalSeconds = 0;
  let audioSeconds = 0;
  let scrollSeconds = 0;
  let totalSessions = 0;
  let lastPart: string | null = null;
  let lastSongId: string | null = null;
  let latestAt = 0;

  const bySong = entries
    .map(([songId, item]) => {
      totalSeconds += item.totalSeconds || 0;
      audioSeconds += item.audioSeconds || 0;
      scrollSeconds += item.scrollSeconds || 0;
      totalSessions += item.sessions || 0;
      if ((item.lastAt || 0) >= latestAt) {
        latestAt = item.lastAt || 0;
        lastPart = item.lastPart ?? null;
        lastSongId = songId;
      }
      return {
        songId,
        totalSeconds: item.totalSeconds || 0,
        audioSeconds: item.audioSeconds || 0,
        scrollSeconds: item.scrollSeconds || 0,
        sessions: item.sessions || 0,
        memberCount: item.totalSeconds > 0 || item.sessions > 0 ? 1 : 0,
        lastPracticedAt: item.lastAt ? new Date(item.lastAt).toISOString() : null,
      };
    })
    .sort((a, b) => b.totalSeconds - a.totalSeconds || b.sessions - a.sessions);

  const hasUsage = totalSeconds > 0 || totalSessions > 0;
  return {
    totalSeconds,
    audioSeconds,
    scrollSeconds,
    totalSessions,
    activeMembers: hasUsage ? 1 : 0,
    activeThisWeek: hasUsage && Date.now() - latestAt < 7 * 86400 * 1000 ? 1 : 0,
    bySong,
    byMember: hasUsage ? [{
      memberId,
      memberName: stored.memberName || memberName,
      totalSeconds,
      audioSeconds,
      scrollSeconds,
      sessions: totalSessions,
      lastPart,
      lastSongId,
      lastPracticedAt: latestAt ? new Date(latestAt).toISOString() : null,
    }] : [],
  };
}

export function formatDurationCompact(totalSeconds: number): string {
  const secs = Math.max(0, Math.round(totalSeconds));
  if (secs < 60) return `${secs}s`;
  const mins = Math.round(secs / 60);
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  const remMins = mins % 60;
  return remMins ? `${hrs}h ${remMins}m` : `${hrs}h`;
}
