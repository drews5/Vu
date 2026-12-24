import { useEffect, useState } from 'react';
import { ArrowUpRight, Bell, Check, Radio } from 'lucide-react';
import { Link } from 'react-router-dom';
import { httpsLink, readFormBanners, type FormBanner } from './api';
import { pollVisible, readLiveNotice, type LiveNotice } from './liveApi';
import { merch, openReminders, type Reminders } from './reminders';
import './reminder-strip.css';

const page = '/s?view=reminders';
const shown = 3;

function noticeKey(session?: LiveNotice) {
  return session ? ['songs', session.id, session.phase].join(':') : '';
}

/** Open reminders on Home. "Done" takes one off right away, here and on the Reminders tab. */
export function ReminderStrip({ token, forms, onForms, initialLiveNotice, reminders }: {
  token: string; forms?: FormBanner[]; onForms: (forms: FormBanner[]) => void; initialLiveNotice?: LiveNotice; reminders: Reminders;
}) {
  const seeded = forms !== undefined;
  const seededNotice = seeded ? initialLiveNotice : undefined;
  const compact = initialLiveNotice !== undefined;
  const [songKey, setSongKey] = useState(() => noticeKey(seededNotice));

  useEffect(() => {
    if (seededNotice !== undefined) setSongKey(noticeKey(seededNotice));
    return pollVisible(12000, async signal => {
      try {
        const notice = await readLiveNotice(token, signal, compact);
        if (!signal.aborted) setSongKey(noticeKey(notice));
      } catch { /* Keep the last notice until the next refresh. */ }
    }, seededNotice === undefined);
  }, [token, compact, seededNotice]);

  useEffect(() => pollVisible(30000, async signal => {
    try {
      const list = await readFormBanners(token);
      if (!signal.aborted) onForms(list);
    } catch { /* Refresh on return or at the next interval. */ }
  }, !seeded), [token, seeded, onForms]);

  const voting = songKey.endsWith(':live');
  const showSong = songKey && (voting || reminders.ready && !reminders.isDone(songKey));
  const pending = reminders.ready ? openReminders(forms ?? []).filter(form => !reminders.isDone(form.id)) : [];
  if (!showSong && !pending.length) return null;

  const doneButton = (id: string, label: string) =>
    <button type="button" aria-label={'Done: ' + label} onClick={() => reminders.setDone(id, true)}>
      <Check size={18} aria-hidden="true" />Done
    </button>;

  return <section className="vh-strip" aria-label="Reminders">
    {showSong && <div data-live={voting || undefined}>
      <Link to={page}>{voting ? <Radio size={18} aria-hidden="true" /> : <Bell size={18} aria-hidden="true" />}
        <span>{voting ? 'Join live voting' : 'Submit a song'}</span></Link>
      {!voting && doneButton(songKey, 'Submit a song')}
    </div>}
    {pending.slice(0, shown).map(form => <div key={form.id}>
      {form.id === merch.id ? <Link to={merch.url}><Bell size={18} aria-hidden="true" /><span>{form.label}</span></Link>
        : <a href={httpsLink(form.url)} target="_blank" rel="noreferrer">
          <Bell size={18} aria-hidden="true" /><span>{form.label}</span><ArrowUpRight size={16} aria-hidden="true" />
        </a>}
      {doneButton(form.id, form.label)}
    </div>)}
    {pending.length > shown && <div><Link to={page}><span>{pending.length - shown} more</span></Link></div>}
  </section>;
}
