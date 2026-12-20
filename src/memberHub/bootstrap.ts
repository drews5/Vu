import { loadMemberDatabase } from '../utils/loadMemberDatabase';
import type { LiveNotice } from './liveApi';
import type { PracticeSnapshot } from '../rehearsal/practiceSync';
import {
  HubError, normalizeRehearsalRoom, type FormBanner, type HubState,
  type RecommendedSongInfo, type Rehearsal,
} from './api';

export type HubBootstrap = {
  hub: HubState;
  practice: PracticeSnapshot;
  rehearsals: Rehearsal[];
  forms: FormBanner[];
  // Missing on older database versions. Null means a confirmed quiet room.
  liveNotice?: LiveNotice;
  recommended: RecommendedSongInfo | null;
  removedSongIds: string[];
  openings?: Record<string, string>;
};

function validSnapshot(result: HubBootstrap | null): result is HubBootstrap {
  const member = result?.hub?.member;
  if (!result || !member || typeof member.id !== 'string' || !member.id
    || typeof member.name !== 'string' || !['member', 'officer'].includes(member.role)
    || typeof member.memberView !== 'boolean' || typeof member.canManageRoster !== 'boolean') return false;
  const { hub, practice, rehearsals, forms, recommended, removedSongIds, liveNotice } = result;
  return practice?.memberId === member.id && !!practice.settings
    && typeof practice.settings === 'object' && !Array.isArray(practice.settings)
    && Array.isArray(hub.resources) && (hub.people === null || Array.isArray(hub.people))
    && Array.isArray(forms) && Array.isArray(rehearsals)
    && (liveNotice == null || typeof liveNotice.id === 'string' && ['submissions', 'live'].includes(liveNotice.phase))
    && (recommended === null || typeof recommended?.songId === 'string')
    && Array.isArray(removedSongIds) && removedSongIds.every(id => typeof id === 'string');
}

// One session check and one consistent DB snapshot. The hub receives only
// dashboard settings. The reader needs the full profile, but no roster.
export async function readHubBootstrap(
  token: string, signal?: AbortSignal, view: 'hub' | 'practice' = 'hub', openings?: 1 | 2,
): Promise<HubBootstrap> {
  if (!token) throw new HubError('PT401', 'Sign in again to continue.');
  if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
  const controller = new AbortController();
  const cancel = () => controller.abort();
  // Bound client initialization and the request together. A canceled route
  // must never start a late read or replace a newer account snapshot.
  const stopped = new Promise<never>((_, reject) => {
    controller.signal.onabort = () => reject(signal?.aborted
      ? new DOMException('Cancelled', 'AbortError') : new HubError('TIMEOUT', 'The member request timed out.'));
  });
  signal?.addEventListener('abort', cancel, { once: true });
  const timeout = globalThis.setTimeout(cancel, 12000);
  try {
    const client = await Promise.race([loadMemberDatabase(), stopped]);
    const requestedAt = Date.now();
    const request = (layout?: number) => client.rpc('vu_hub_bootstrap', {
      p_token: token, p_view: view, ...(layout && { p_openings: layout }),
    }).abortSignal(controller.signal);
    let { data, error } = await Promise.race([request(openings), stopped]);
    if (openings && error?.code === 'PGRST202' && !controller.signal.aborted) {
      ({ data, error } = await Promise.race([request(), stopped]));
    }
    if (error) throw new HubError(error.code, error.message);
    const result = data as HubBootstrap | null;
    if (!validSnapshot(result)) throw new HubError('INVALID_BOOTSTRAP', 'Couldn’t read this account.');
    return { ...result, practice: { ...result.practice, requestedAt }, rehearsals: result.rehearsals.map(normalizeRehearsalRoom) };
  } finally {
    globalThis.clearTimeout(timeout);
    controller.signal.onabort = null;
    signal?.removeEventListener('abort', cancel);
  }
}
