import { useCallback, useEffect, useRef, useState } from 'react';
import { readPracticeData, type PracticeData } from './api';

export type HubSettings = {
  /** False until the account's saved settings have arrived. */
  ready: boolean;
  get: (key: string) => unknown;
  set: (changes: Record<string, unknown>) => void;
  failed: boolean;
};

// Favorites, ratings and finished reminders all belong to the account. A tap
// shows at once, and goes back only if the account couldn't save it.
export function useHubSettings(token: string, practice: PracticeData | null, unavailable: boolean): HubSettings {
  const [local, setLocal] = useState<Record<string, unknown>>({});
  const [failed, setFailed] = useState(false);
  const values = useRef<Record<string, unknown>>({});
  const saves = useRef<Promise<unknown>>(Promise.resolve());
  values.current = { ...practice?.settings, ...local };
  useEffect(() => { setLocal({}); setFailed(false); }, [token]);

  const set = useCallback((changes: Record<string, unknown>) => {
    const before = Object.fromEntries(Object.keys(changes).map(key => [key, values.current[key]]));
    setFailed(false);
    setLocal(current => ({ ...current, ...changes }));
    // One at a time, so quick taps on the same song are saved in order.
    saves.current = saves.current.then(() => readPracticeData(token, changes)).catch(() => {
      setFailed(true);
      setLocal(current => {
        const next = { ...current };
        for (const key of Object.keys(changes)) if (next[key] === changes[key]) next[key] = before[key];
        return next;
      });
    });
  }, [token]);

  return { ready: practice !== null || unavailable, get: key => values.current[key], set, failed };
}
