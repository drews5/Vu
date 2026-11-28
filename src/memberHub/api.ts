import { loadSupabase } from '../utils/loadSupabase';

export type Phase = 'suggestions' | 'voting' | 'closed' | 'published';
export type Person = { id: string; name: string; role: 'member' | 'officer' };
export type Resource = { id: string; label: string; detail: string; url: string };
export type Song = {
  id: string;
  title: string;
  artist: string;
  url: string | null;
  accepted: boolean | null;
  votes: number | null;
  suggestedBy: string | null;
};
export type Round = {
  id: string;
  title: string;
  phase: Phase;
  maxPicks: number;
  songs: Song[];
  picks: string[];
  ballotCount: number | null;
};
export type HubState = {
  member: Person;
  resources: Resource[];
  people: (Person & { active: boolean })[] | null;
  archive: Pick<Round, 'id' | 'title'>[];
  round: Round | null;
};

type Action =
  | ['suggest', { roundId: string; title: string; artist: string; url: string }]
  | ['vote', { roundId: string; picks: string[] }]
  | ['createRound', { title: string; maxPicks: number }]
  | ['review', { roundId: string; id: string; accepted: boolean }]
  | ['phase', { roundId: string; phase: Phase | 'cancelled' }]
  | ['addResource' | 'editResource', Omit<Resource, 'id'> & { id?: string }]
  | ['removeResource' | 'rotate' | 'revoke', { id: string }]
  | ['invite', { name: string; role: Person['role'] }];

export type RunAction = (...args: Action) => Promise<{ issuedCode: string | null }>;

export class HubError extends Error {
  constructor(public code: string, message: string) {
    super(code === 'PGRST202' ? 'Member sign-in is being set up. Try again later.'
      : /^PT4\d\d$/.test(code) ? message : 'Couldn’t reach the member hub. Try again.');
  }
}

export async function readHub(code: string, roundId?: string): Promise<HubState> {
  const client = await loadSupabase();
  const { data, error } = await client.rpc('vu_hub_state', { p_code: code, p_round: roundId ?? null });
  if (error) throw new HubError(error.code, error.message);
  return data;
}

export async function writeHub(code: string, [action, payload]: Action) {
  const client = await loadSupabase();
  const { data, error } = await client.rpc('vu_hub_action', { p_code: code, p_action: action, p_data: payload });
  if (error) throw new HubError(error.code, error.message);
  return data as { issuedCode: string | null };
}

export function httpsLink(value: string | null) {
  if (!value) return undefined;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : undefined;
  } catch { return undefined; }
}
