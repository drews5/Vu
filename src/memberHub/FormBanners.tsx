import { lazy, Suspense, useEffect, useState } from 'react';
import { ArrowUpRight, Check, ClipboardList, Music2, Radio } from 'lucide-react';
import { Link } from 'react-router-dom';
import { merchIsOpen } from '../utils/merchSubmission';
import { httpsLink, readFormBanners, type FormBanner } from './api';
import { merch, openChecklist, useDoneForms } from './formState';
import { pollVisible, readLiveNotice, type LiveNotice } from './liveApi';
import { readMemberId } from './session';
import './form-notices.css';

type FeedProps = { token: string; initialForms?: FormBanner[] };
type NoticeProps = FeedProps & { initialLiveNotice?: LiveNotice };
const FormsPage = lazy(() => import('./FormsPage'));

export function FormsView(props: FeedProps & { officer: boolean }) {
  return <Suspense fallback={<p className="vu-hub-note" role="status">Loading forms…</p>}>
    <FormsPage key={(readMemberId() || props.token) + ':' + props.officer} {...props} />
  </Suspense>;
}

export function OpenForms({ hidden, ...props }: NoticeProps & { hidden?: boolean }) {
  if (hidden || (!props.token && !merchIsOpen())) return null;
  return <FormNotices key={props.token ? readMemberId() || props.token : 'guest'} {...props} />;
}

function noticeKey(session?: LiveNotice) {
  return session ? ['songs', session.id, session.phase].join(':') : '';
}

function FormNotices({ token, initialForms, initialLiveNotice }: NoticeProps) {
  const [forms, setForms] = useState(initialForms ?? []);
  const seededNotice = initialForms ? initialLiveNotice : undefined;
  const compact = initialLiveNotice !== undefined;
  const [songKey, setSongKey] = useState(() => noticeKey(seededNotice));
  const { doneIds, setFormDoneState } = useDoneForms(!token);
  const [undo, setUndo] = useState('');

  useEffect(() => {
    if (!token) return;
    if (seededNotice !== undefined) setSongKey(noticeKey(seededNotice));
    return pollVisible(12000, async signal => {
      try {
        const notice = await readLiveNotice(token, signal, compact);
        if (!signal.aborted) setSongKey(noticeKey(notice));
      } catch { /* Keep the last notice until the next refresh. */ }
    }, seededNotice === undefined);
  }, [token, compact, seededNotice]);

  useEffect(() => {
    if (!token) return;
    if (initialForms) setForms(initialForms);
    return pollVisible(30000, async signal => {
      try {
        const list = await readFormBanners(token);
        if (!signal.aborted) setForms(list);
      } catch { /* Refresh on return or at the next interval. */ }
    }, !initialForms);
  }, [token, initialForms]);

  useEffect(() => {
    if (!undo) return;
    const timer = window.setTimeout(() => setUndo(''), 6000);
    return () => window.clearTimeout(timer);
  }, [undo]);

  const voting = songKey.endsWith(':live');
  const showSong = songKey && (voting || !doneIds.has(songKey));
  const checklist = openChecklist(token ? forms : []);
  const pending = checklist.filter(form => !doneIds.has(form.id));
  const first = pending[0];
  const canUndo = undo && doneIds.has(undo) && (undo === songKey || checklist.some(form => form.id === undo));
  if (!showSong && !first && !canUndo) return null;

  function doneButton(id: string) {
    return <button type="button" onClick={() => { setFormDoneState(id, true); setUndo(id); }}>
      <Check size={16} aria-hidden="true" /> Done
    </button>;
  }

  return <section className="vu-notices" aria-label="Open forms">
    {showSong && <div className="vu-notice" data-live={voting}>
      <Link to="/s?view=forms">
        {voting ? <Radio size={19} aria-hidden="true" /> : <Music2 size={19} aria-hidden="true" />}
        <span>{voting ? 'Join live voting' : 'Submit a song'}</span>
        <ArrowUpRight size={17} aria-hidden="true" />
      </Link>
      {!voting && doneButton(songKey)}
    </div>}
    {first && <div className="vu-notice">
      {pending.length > 1 ? <Link to="/s?view=forms">
        <ClipboardList size={19} aria-hidden="true" />
        <span>{pending.length} forms to complete</span> View all
      </Link> : <>
        {first.id === merch.id ? <Link to={merch.url}><ClipboardList size={19} aria-hidden="true" /><span>{first.label}</span></Link>
          : <a href={httpsLink(first.url)} target="_blank" rel="noreferrer">
            <ClipboardList size={19} aria-hidden="true" /><span>{first.label}</span><ArrowUpRight size={16} aria-hidden="true" />
          </a>}
        {doneButton(first.id)}
      </>}
    </div>}
    {canUndo && <div className="vu-notice" role="status">
      <span>Reminder dismissed</span>
      <button type="button" onClick={() => { setFormDoneState(undo, false); setUndo(''); }}>Undo</button>
    </div>}
  </section>;
}
