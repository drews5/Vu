import { loadMemberDatabase } from '../utils/loadMemberDatabase';

export type Person = { id: string; name: string; role: 'member' | 'officer' };
export type Resource = { id: string; label: string; detail: string; url: string };
export type HubState = {
  member: Person & { canManageRoster: boolean; memberView: boolean };
  resources: Resource[];
  people: (Person & { active: boolean })[] | null;
};

type Action =
  | ['addResource' | 'editResource', Omit<Resource, 'id'> & { id?: string }]
  | ['removeResource' | 'rotate' | 'revoke', { id: string }]
  | ['invite', { name: string; role: Person['role'] }]
  | ['editMember', { id: string; name: string; role: Person['role'] }];

export type RunAction = (...args: Action) => Promise<{ issuedCode: string | null }>;

export class HubError extends Error {
  constructor(public code: string, message: string) {
    super(code === 'PGRST202' ? 'Member sign-in is being set up. Try again later.'
      : code === '23505' ? 'That name is already on the roster.'
      : /^PT4\d\d$/.test(code) ? message : 'Couldn’t reach the Member Hub. Try again.');
  }
}

// Bound reads on unreliable venue Wi-Fi. Do not automatically replay writes.
function timedRead<T extends { abortSignal(signal: AbortSignal): unknown }>(query: T): T {
  if (typeof AbortSignal.timeout === 'function') query.abortSignal(AbortSignal.timeout(15000));
  return query;
}

export async function readHub(code: string): Promise<HubState> {
  const client = await loadMemberDatabase();
  const { data, error } = await timedRead(client.rpc('vu_hub_state', { p_code: code }));
  if (error) throw new HubError(error.code, error.message);
  return data;
}

export async function writeHub(code: string, [action, payload]: Action) {
  const client = await loadMemberDatabase();
  const { data, error } = await client.rpc('vu_hub_action', { p_code: code, p_action: action, p_data: payload });
  if (error) throw new HubError(error.code, error.message);
  return data as { issuedCode: string | null };
}

export function httpsLink(value: string | null) {
  if (!value) return undefined;
  const trimmed = value.trim();
  const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const url = new URL(candidate);
    return url.protocol === 'https:' && !url.username && !url.password && url.hostname.includes('.') ? url.href : undefined;
  } catch { return undefined; }
}

export function linkPreview(rawUrl: string): string {
  try {
    const url = new URL(rawUrl);
    const host = url.hostname.replace(/^www\./i, '');
    const path = url.pathname === '/' ? '' : url.pathname.replace(/\/+$/, '');
    const shortPath = path.length > 34 ? `${path.slice(0, 31)}…` : path;
    return `${host}${shortPath}`;
  } catch {
    return rawUrl;
  }
}

export type RosterEntry = { id: string; name: string; claimed: boolean; requiresSetup: boolean };
export type Rehearsal = { id: string; day: string; time: string; room: string; targets: string };

const WEDNESDAY_MOVE_DAY = '2026-11-30';
export function normalizeRehearsalRoom(item: Rehearsal): Rehearsal {
  if (item.day >= WEDNESDAY_MOVE_DAY && item.room === 'Ferguson 123') {
    const weekday = new Date(item.day + 'T00:00:00Z').getUTCDay();
    if (weekday === 3) return { ...item, room: 'Ferguson 105' };
  }
  return item;
}

export async function readRoster(): Promise<RosterEntry[]> {
  const client = await loadMemberDatabase();
  const { data, error } = await timedRead(client.rpc('vu_hub_roster'));
  if (error) throw new HubError(error.code, error.message);
  return data;
}

export async function passwordSignIn(member: RosterEntry, password: string, setup: string) {
  const client = await loadMemberDatabase();
  const { data, error } = await client.rpc('vu_hub_sign_in', {
    p_member: member.id, p_password: password, p_create: !member.claimed, p_setup: setup.trim() || null,
  });
  if (error) throw new HubError(error.code, error.message);
  if (!data.token) throw new HubError('PT400', data.error || 'Couldn’t sign in.');
  return data.token as string;
}

export async function endSession(token: string) {
  const client = await loadMemberDatabase();
  const { error } = await client.rpc('vu_hub_sign_out', { p_token: token });
  if (error) throw new HubError(error.code, error.message);
}

export async function resetPassword(token: string, id: string) {
  const client = await loadMemberDatabase();
  const { error } = await client.rpc('vu_hub_reset_password', { p_token: token, p_id: id });
  if (error) throw new HubError(error.code, error.message);
}

export async function readRehearsals(token: string, action = 'list', fields: Partial<Rehearsal> = {}): Promise<Rehearsal[]> {
  const client = await loadMemberDatabase();
  const query = client.rpc('vu_hub_rehearsals', { p_token: token, p_action: action, p_data: fields });
  const { data, error } = await (action === 'list' ? timedRead(query) : query);
  if (error) throw new HubError(error.code, error.message);
  return (data as Rehearsal[]).map(normalizeRehearsalRoom);
}

export async function appendRecap(token: string, id: string, text: string) {
  const client = await loadMemberDatabase();
  const { error } = await client.rpc('vu_hub_append_recap', { p_token: token, p_id: id, p_text: text });
  if (error) throw new HubError(error.code, error.message);
}

export type PracticeData = { memberId: string; settings: Record<string, unknown> };

export async function readPracticeData(token: string, changes?: Record<string, unknown>, hubOnly = false): Promise<PracticeData> {
  const client = await loadMemberDatabase();
  const query = client.rpc('vu_hub_practice', {
    p_token: token,
    p_changes: hubOnly ? { __hubOnly: true } : changes ? { ...changes, __ackOnly: true } : null,
  });
  const { data, error } = await timedRead(query);
  if (error) throw new HubError(error.code, error.message);
  return data;
}

export async function setMemberView(token: string, enabled: boolean) {
  const client = await loadMemberDatabase();
  const { error } = await client.rpc('vu_hub_set_member_view', { p_token: token, p_enabled: enabled });
  if (error) throw new HubError(error.code, error.message);
}

export type FormBanner = { id: string; label: string; url: string; open: boolean };
export async function readFormBanners(
  token: string,
  fields?: Partial<FormBanner>,
  action: 'list' | 'save' | 'remove' = fields ? 'save' : 'list',
): Promise<FormBanner[]> {
  const client = await loadMemberDatabase();
  const query = client.rpc('vu_hub_forms', { p_token: token, p_action: action, p_data: fields ?? {} });
  const { data, error } = await (action === 'list' ? timedRead(query) : query);
  if (error) throw new HubError(error.code, error.message);
  return data;
}

export type RecommendedSongInfo = {
  songId: string;
  songTitle?: string;
  note?: string;
  updatedBy?: string;
};

export async function readHubMdSong(
  token: string,
  action: 'get' | 'recommend' | 'saveSong' = 'get',
  songId?: string,
  data?: Record<string, unknown>,
): Promise<{ recommendedSong: RecommendedSongInfo | null; mdData: unknown }> {
  const client = await loadMemberDatabase();
  const query = client.rpc('vu_hub_md_song', {
    p_token: token,
    p_action: action,
    p_song: songId ?? null,
    p_data: data ?? {},
  });
  const { data: result, error } = await (action === 'get' ? timedRead(query) : query);
  if (error) throw new HubError(error.code, error.message);
  return result;
}

export type ProblemMeasureStat = {
  measure: number;
  flags: number;
  circles: number;
  total: number;
};

export type ProblemSpotCoord = {
  page: number;
  x: number;
  y: number;
  measure?: number | null;
};

export type ProblemAreasResult = {
  measures: ProblemMeasureStat[];
  spots: ProblemSpotCoord[];
  memberCount: number;
};

export async function readProblemAreas(token: string, songId: string): Promise<ProblemAreasResult> {
  const client = await loadMemberDatabase();
  const { data, error } = await client.rpc('vu_hub_problem_areas', { p_token: token, p_song: songId });
  if (error) throw new HubError(error.code, error.message);
  return data;
}

export type SongUsageStat = {
  songId: string;
  totalSeconds: number;
  audioSeconds: number;
  scrollSeconds: number;
  sessions: number;
  memberCount: number;
  lastPracticedAt: string | null;
};

export type MemberUsageStat = {
  memberId: string;
  memberName: string;
  totalSeconds: number;
  audioSeconds: number;
  scrollSeconds: number;
  sessions: number;
  lastPart: string | null;
  lastSongId: string | null;
  lastPracticedAt: string | null;
};

export type UsageReport = {
  totalSeconds: number;
  audioSeconds: number;
  scrollSeconds: number;
  totalSessions: number;
  activeMembers: number;
  activeThisWeek: number;
  bySong: SongUsageStat[];
  byMember: MemberUsageStat[];
};

export async function readUsageReport(token: string): Promise<UsageReport> {
  const client = await loadMemberDatabase();
  const { data, error } = await timedRead(client.rpc('vu_hub_usage_report', { p_token: token }));
  if (error) throw new HubError(error.code, error.message);
  return data;
}
