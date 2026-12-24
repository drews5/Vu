import { useEffect, useRef } from 'react';
import { httpsLink, type FormBanner } from './api';
import { merchIsOpen } from '../utils/merchSubmission';
import type { HubSettings } from './hubSettings';
import { readMemberId } from './session';

export const merch = { id: '__merch__', url: '/merch', label: 'Merch interest form', open: true };

export function openReminders(forms: FormBanner[]) {
  const items = forms.filter(form => form.open && httpsLink(form.url));
  if (merchIsOpen()) items.push(merch);
  return items;
}

// Saved with the member's other settings, so a reminder finished on a phone
// is finished on a laptop too.
const doneKey = (id: string) => 'star:form:' + id;

export type Reminders = {
  ready: boolean;
  isDone: (id: string) => boolean;
  setDone: (id: string, done: boolean) => void;
};

export function useReminders(settings: HubSettings): Reminders {
  const { ready, get, set } = settings;
  const moved = useRef(false);
  // Older checkmarks were kept on one device. Move them to the account once.
  useEffect(() => {
    const member = readMemberId();
    if (!ready || moved.current || !member) return;
    moved.current = true;
    const key = 'vu-forms-done:' + member;
    try {
      const saved: unknown = JSON.parse(localStorage.getItem(key) ?? '[]');
      const changes = Object.fromEntries((Array.isArray(saved) ? saved : [])
        .filter((id): id is string => typeof id === 'string' && get(doneKey(id)) === undefined)
        .map(id => [doneKey(id), true]));
      if (Object.keys(changes).length) set(changes);
      localStorage.removeItem(key);
    } catch { /* Nothing to move. */ }
  }, [ready, get, set]);
  return {
    ready,
    isDone: id => get(doneKey(id)) === true,
    setDone: (id, done) => set({ [doneKey(id)]: done }),
  };
}
