import { createContext, useContext } from 'react';
import { readPracticeData, type PracticeData } from '../memberHub/api';
import { readSetting, saveSetting } from './catalog';

type Settings = { read: typeof readSetting; save: typeof saveSetting };
type Values = Record<string, unknown>;
type Cached = { values: Values; pending: Values };

export const PracticeSettings = createContext<Settings>({ read: readSetting, save: saveSetting });
export const usePracticeSettings = () => useContext(PracticeSettings);

const shared = /^(?:part|speed|last-song|recent-songs|music-on|follow-score|highlight-part|count-in|volume-boost|measure-slider|(?:bookmarks|score-part|sync|cues|offset|star|loop|drawings|note-spots):.+)$/;

function sameSetting(left: unknown, right: unknown): boolean {
  if (left === right) return true;
  if (!left || !right || typeof left !== 'object' || typeof right !== 'object' ||
      Array.isArray(left) !== Array.isArray(right)) return false;
  const entries = Object.entries(left);
  const other = right as Values;
  return entries.length === Object.keys(other).length &&
    entries.every(([key, value]) => Object.hasOwn(other, key) && sameSetting(value, other[key]));
}

export function createPracticeSettings(token: string, profile: PracticeData) {
  const scope = 'account:' + profile.memberId;
  const cache = readSetting<Cached>(scope, { values: {}, pending: {} });
  const pending = cache.pending;
  const skipped = new Map<string, unknown>();
  const values = { ...cache.values, ...profile.settings, ...pending };
  let sending = false;

  // Import old device settings once, while preserving anything already saved to the account.
  if (!readSetting('imported-account', '')) {
    try {
      for (const storageKey of Object.keys(localStorage)) {
        if (!storageKey.startsWith('vu-rehearsal:')) continue;
        const key = storageKey.slice('vu-rehearsal:'.length);
        if (!(shared.test(key) || key.startsWith('time:')) || Object.hasOwn(values, key)) continue;
        const value = readSetting<unknown>(key, undefined);
        if (value === undefined) continue;
        values[key] = value;
        if (shared.test(key)) pending[key] = value;
      }
      saveSetting('imported-account', profile.memberId);
    } catch { /* Browser storage may be unavailable. */ }
  }

  const persist = () => saveSetting(scope, { values, pending });
  persist();

  async function flush() {
    if (sending || !navigator.onLine) return;
    const batch = Object.entries(pending)
      .filter(([key, value]) => !skipped.has(key) || !Object.is(skipped.get(key), value)).slice(0, 5);
    if (!batch.length) return;
    sending = true;
    let accepted = false;
    try {
      const changes: Values = JSON.parse(JSON.stringify(Object.fromEntries(batch)));
      const { settings } = await readPracticeData(token, changes);
      for (const [key, value] of batch) {
        if (!Object.is(pending[key], value)) continue;
        if (Object.hasOwn(changes, key) && Object.hasOwn(settings, key) && sameSetting(settings[key], changes[key])) delete pending[key];
        else skipped.set(key, value);
      }
      persist();
      accepted = true;
    } catch { /* Keep changes locally and send them on a later retry. */ }
    finally { sending = false; }
    if (accepted) void flush();
  }

  return {
    read<T>(key: string, fallback: T): T {
      return (values[key] as T | undefined) ?? fallback;
    },
    save<T>(key: string, value: T) {
      if (Object.is(values[key], value)) return;
      values[key] = value;
      if (shared.test(key)) {
        pending[key] = value;
        skipped.delete(key);
      }
      persist();
      void flush();
    },
    flush,
  };
}
