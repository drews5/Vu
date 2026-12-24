import { useEffect, useState } from 'react';
import { httpsLink, type FormBanner } from './api';
import { merchIsOpen } from '../utils/merchSubmission';
import { readMemberId } from './session';

export const merch = { id: '__merch__', url: '/merch', label: 'Merch interest form', open: true };

export function openChecklist(forms: FormBanner[]) {
  const items = forms.filter(form => form.open && httpsLink(form.url));
  if (merchIsOpen()) items.push(merch);
  return items;
}

const changed = 'vu:forms-done';

function readDoneForms(key: string): Set<string> | undefined {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(key) ?? '[]');
    return new Set(Array.isArray(raw) ? raw.filter((v): v is string => typeof v === 'string') : []);
  } catch { return undefined; }
}

// The consuming views are keyed by account. Never store a token or reuse an
// unscoped checklist when the active session has no member id.
export function useDoneForms(guest = false) {
  const [key] = useState(() => {
    const member = guest ? 'guest' : readMemberId();
    return member ? 'vu-forms-done:' + member : '';
  });
  const [doneIds, setDoneIds] = useState(() => (key && readDoneForms(key)) || new Set<string>());
  const [temporary, setTemporary] = useState(!key);
  useEffect(() => {
    if (!key) return;
    const sync = (event: StorageEvent) => {
      if (event.key === key || event.key === null) {
        const saved = readDoneForms(key);
        if (saved) { setDoneIds(saved); setTemporary(false); }
      }
    };
    // Browsers don't send storage events to the tab that wrote the change.
    const local = () => { const saved = readDoneForms(key); if (saved) setDoneIds(saved); };
    window.addEventListener('storage', sync);
    window.addEventListener(changed, local);
    return () => {
      window.removeEventListener('storage', sync);
      window.removeEventListener(changed, local);
    };
  }, [key]);

  function setFormDoneState(formId: string, done: boolean) {
    const next = (!temporary && readDoneForms(key)) || new Set(doneIds);
    if (done) next.add(formId);
    else next.delete(formId);
    setDoneIds(next);
    if (!key) return;
    try {
      localStorage.setItem(key, JSON.stringify([...next]));
      setTemporary(false);
      window.dispatchEvent(new Event(changed));
    } catch { setTemporary(true); }
  }
  return { doneIds, setFormDoneState, temporary };
}
