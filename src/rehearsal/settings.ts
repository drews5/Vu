import { createContext, useContext } from 'react';
import { readPracticeData, type PracticeData } from '../memberHub/api';
import { readSetting, saveSetting } from './catalog';

type Settings = { read: typeof readSetting; save: typeof saveSetting };
type Values = Record<string, unknown>;
type Cached = { values: Values; pending: Values };

export const PracticeSettings = createContext<Settings>({ read: readSetting, save: saveSetting });
export const usePracticeSettings = () => useContext(PracticeSettings);

const shared = /^(?:part|speed|last-song|recent-songs|music-on|follow-score|highlight-part|count-in|volume-boost|measure-slider|(?:bookmarks|score-part|sync|cues|offset|star|loop|drawings|note-spots):.+)$/;

export function createPracticeSettings(token: string, profile: PracticeData) {
  const scope = 'account:' + profile.memberId;
  const cache = readSetting<Cached>(scope, { values: {}, pending: {} });
  const pending = cache.pending;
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
    if (sending || !Object.keys(pending).length || !navigator.onLine) return;
    const changes = Object.fromEntries(Object.entries(pending).slice(0, 5));
    sending = true;
    let accepted = false;
    try {
      await readPracticeData(token, changes);
      for (const [key, value] of Object.entries(changes)) {
        if (Object.is(pending[key], value)) delete pending[key];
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
      if (shared.test(key)) pending[key] = value;
      persist();
      void flush();
    },
    flush,
  };
}
