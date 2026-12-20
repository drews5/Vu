import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { CalendarPlus, Clock, ExternalLink, MapPin, Plus, Repeat2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import { fetchSongs, type Song } from '../rehearsal/catalog';
import { nextTargetRehearsal, parseRehearsalTargets, targetPracticeUrl } from '../rehearsal/targets';
import { RehearsalCalendar, rehearsalCategory, rehearsalType } from './RehearsalCalendar';
import { readRehearsals, type Rehearsal } from './api';
import { centralDate, fetchHubEvents, getLocalHubEvents, type HubEvent } from './upcomingEvents';
import { rehearsalFile, rehearsalRange } from './rehearsalCalendarFile';
import { TargetEditor } from './TargetEditor';
import './schedule.css';

export { centralDate };

const dateLabel = new Intl.DateTimeFormat('en-US', {
  weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC',
});

type Layout = 'month' | 'semester' | 'list';

function initialLayout(): Layout {
  try {
    const saved = localStorage.getItem('vu:schedule-view');
    if (saved === 'month' || saved === 'semester' || saved === 'list') return saved;
  } catch { /* Private browsers can block storage. */ }
  return window.matchMedia('(max-width: 610px)').matches ? 'list' : 'month';
}

function CalendarDownload({ item, dress }: { item: Rehearsal; dress: boolean }) {
  const range = useMemo(() => rehearsalRange(item), [item]);
  if (!range) return null;

  function download() {
    if (!range) return;
    const file = new Blob([rehearsalFile(item, range, dress)], { type: 'text/calendar;charset=utf-8' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(file);
    link.download = `vocal-u-${item.day}.ics`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(link.href), 60000);
  }

  return (
    <button type="button" className="vu-hub-secondary vu-calendar-save" onClick={download}
      aria-label={`Add ${dateLabel.format(new Date(item.day + 'T00:00:00Z'))} rehearsal to calendar (.ics)`}>
      <CalendarPlus size={16} aria-hidden="true" /> Add to calendar
    </button>
  );
}

function DateActions({ busy, edit, remove }: { busy: boolean; edit: () => void; remove: () => void }) {
  // Confirmation belongs only to this row and disappears when navigating away.
  const [confirming, setConfirming] = useState(false);
  return (
    <div className="vu-hub-actions vu-date-actions">
      <button className="vu-hub-secondary" type="button" disabled={busy} onClick={() => {
        setConfirming(false);
        edit();
      }}>Edit</button>
      <button className="vu-hub-secondary" type="button" disabled={busy} onClick={() => {
        if (confirming) remove();
        else setConfirming(true);
      }}>{confirming ? 'Confirm removal' : 'Remove'}</button>
      {confirming && (
        <button className="vu-hub-secondary" type="button" disabled={busy} onClick={() => setConfirming(false)}>Keep</button>
      )}
    </div>
  );
}

export type RehearsalSource = (action?: 'list' | 'save' | 'remove', fields?: Partial<Rehearsal>) => Promise<Rehearsal[]>;

type RehearsalProps = {
  edit?: boolean;
  songs?: Song[];
  items?: Rehearsal[] | null;
  onItemsChange?: (items: Rehearsal[]) => void;
  events?: HubEvent[];
  focusDay?: string;
} & ({ token: string; source?: never } | { source: RehearsalSource; token?: never });

export function Rehearsals({
  token, edit = false, source, songs: songsProp, items: itemsProp, onItemsChange, events: eventsProp, focusDay,
}: RehearsalProps) {
  const controlled = itemsProp !== undefined;
  const [localItems, setLocalItems] = useState<Rehearsal[] | null>(null);
  const [localSongs, setLocalSongs] = useState<Song[]>([]);
  const [localEvents, setLocalEvents] = useState<HubEvent[]>(() => (edit || source || eventsProp ? [] : getLocalHubEvents()));
  const [editing, setEditing] = useState<Rehearsal | 'new' | null>(null);
  const [saved, setSaved] = useState<{ day: string; revision: number } | null>(null);
  const form = useRef<HTMLFormElement>(null);
  const [layout, setLayout] = useState<Layout>(() => edit || focusDay ? 'month' : initialLayout());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [now, setNow] = useState(Date.now);
  const today = centralDate(new Date(now));
  const record = editing && editing !== 'new' ? editing : undefined;

  const items = controlled ? itemsProp : localItems;
  const songs = songsProp ?? localSongs;
  const events = eventsProp ?? localEvents;

  function changeLayout(next: Layout) {
    setLayout(next);
    if (!edit) {
      try { localStorage.setItem('vu:schedule-view', next); } catch { /* optional */ }
    }
  }

  useEffect(() => {
    const updateDay = () => { if (!document.hidden) setNow(Date.now()); };
    const timer = window.setInterval(updateDay, 60000);
    document.addEventListener('visibilitychange', updateDay);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', updateDay);
    };
  }, []);

  useEffect(() => {
    if (editing) {
      form.current?.querySelector('input')?.focus({ preventScroll: true });
      form.current?.scrollIntoView({ block: 'nearest' });
    }
  }, [editing]);

  useEffect(() => {
    if (controlled) return;
    let active = true;
    (source ? source() : readRehearsals(token!))
      .then(value => { if (active) setLocalItems(value); })
      .catch(problem => { if (active) setError(problem.message); });
    return () => { active = false; };
  }, [controlled, source, token]);

  useEffect(() => {
    if (songsProp || edit || source) return;
    const controller = new AbortController();
    fetchSongs(controller.signal)
      .then(value => { if (!controller.signal.aborted) setLocalSongs(value); })
      .catch(() => {});
    return () => controller.abort();
  }, [songsProp, edit, source]);

  useEffect(() => {
    if (eventsProp || edit || source) return;
    const controller = new AbortController();
    fetchHubEvents(controller.signal)
      .then(value => { if (!controller.signal.aborted) setLocalEvents(value); })
      .catch(() => {});
    return () => controller.abort();
  }, [eventsProp, edit, source]);

  async function change(action: 'save' | 'remove', fields: Partial<Rehearsal>) {
    setBusy(true);
    setError('');
    try {
      const next = await (source ? source(action, fields) : readRehearsals(token!, action, fields));
      if (controlled) onItemsChange?.(next);
      else setLocalItems(next);
      setEditing(null);
      if (action === 'save' && fields.day) {
        const day = fields.day;
        setSaved(previous => ({ day, revision: (previous?.revision ?? 0) + 1 }));
      }
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'Couldn’t update rehearsal.');
    } finally {
      setBusy(false);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(event.currentTarget)) as Record<'day' | 'time' | 'room' | 'targets', string>;
    if (!busy) void change('save', { id: record?.id, ...values });
  }

  const nextUpcomingId = useMemo(
    () => (items ? nextTargetRehearsal(items, today, now)?.id : undefined),
    [items, today, now],
  );

  function details(item: Rehearsal) {
    const kind = rehearsalType(item);
    const cat = rehearsalCategory(item);
    const isNextUp = !edit && item.id === nextUpcomingId;
    const matchedTargets = !edit && !source && songs.length ? parseRehearsalTargets(item, songs) : [];

    return (
      <>
        <div className="vu-cal-detail-body">
          <div className="vu-calendar-detail-title">
            <strong><time dateTime={item.day}>{dateLabel.format(new Date(item.day + 'T00:00:00Z'))}</time></strong>
            {isNextUp && <span className="vu-calendar-kind" data-type="next">{item.day === today ? 'Today' : 'Next rehearsal'}</span>}
            {cat !== 'rehearsal' ? (
              <span className="vu-calendar-kind" data-type={cat}>{kind}</span>
            ) : (kind === 'Dress' || kind === 'Tentative') && (
              <span className="vu-calendar-kind" data-type={kind.toLowerCase()}>{kind}</span>
            )}
          </div>
          {(item.time || item.room) && (
            <p className="vu-hub-note vu-cal-meta">
              {item.time && <span><Clock size={13} aria-hidden="true" /> {item.time}</span>}
              {item.room && <span><MapPin size={13} aria-hidden="true" /> {item.room}</span>}
            </p>
          )}

          {matchedTargets.length > 0 && (
            <div className="vu-hub-target-chips vu-cal-target-chips" aria-label="Rehearsal target links">
              <Link className="vu-hub-button" to={'/rehearsal?plan=' + encodeURIComponent(item.id)}>Start plan</Link>
              {matchedTargets.map(target => (
                <div className="vu-hub-target-chip" key={target.id}>
                  <Link className="vu-hub-target-main" to={targetPracticeUrl(target, false)}>
                    <span><strong>{target.songLabel}</strong> <small>{target.label}</small></span>
                  </Link>
                  <Link
                    className="vu-hub-target-loop"
                    to={targetPracticeUrl(target, true)}
                    title={`Loop ${target.songLabel} (${target.label})`}
                    aria-label={`Loop ${target.songLabel} ${target.label}`}
                  >
                    <Repeat2 size={14} aria-hidden="true" />
                  </Link>
                </div>
              ))}
            </div>
          )}

          {item.targets && <p className="vu-hub-targets">{item.targets}</p>}
          {!edit && !source && item.day >= today && (kind === 'Rehearsal' || kind === 'Dress') && (
            <CalendarDownload item={item} dress={kind === 'Dress'} />
          )}
        </div>

        {edit && !editing && (
          <DateActions busy={busy} edit={() => { setEditing(item); setError(''); }}
            remove={() => void change('remove', { id: item.id })} />
        )}
      </>
    );
  }

  return (
    <section className="vu-hub-card vu-hub-schedule">
      <div className="vu-hub-section-heading">
        <div>
          <h2>{source ? 'Rehearsal demo' : edit ? 'Edit rehearsals' : 'Rehearsal schedule'}</h2>
          <p className="vu-hub-note">All times Central</p>
        </div>
        {!edit && !source && (
          <div className="vu-hub-actions">
            <a className="vu-hub-secondary" href="https://docs.google.com/document/d/1QkHRktAzkO4Z6T9qjxq0HkXpqjGz_lR0dCdra5MXSTM/edit" target="_blank" rel="noreferrer">
              <ExternalLink size={14} aria-hidden="true" /> Calendar doc
            </a>
            <Link to="/rehearsal" className="vu-hub-button">Practice</Link>
          </div>
        )}
        {edit && !editing && (
          <div className="vu-hub-actions">
            <button type="button" className="vu-hub-button" disabled={busy} onClick={() => { setEditing('new'); setError(''); }}>
              <Plus size={15} aria-hidden="true" /> Add rehearsal
            </button>
          </div>
        )}
      </div>

      {error && <p className="vu-hub-error" role="alert">{error}</p>}

      {editing && (
        <form ref={form} className="vu-hub-form vu-hub-schedule-form" key={record?.id || 'new'} onSubmit={submit}>
          <div className="vu-hub-fields">
            <label>Date<input name="day" type="date" required defaultValue={record?.day ?? today} /></label>
            <label>Time<input name="time" maxLength={80} placeholder="6–8 PM or 11:59 PM" defaultValue={record?.time} /></label>
          </div>
          <label>Room or label<input name="room" maxLength={100} placeholder="Ferguson 105 (or Due)" defaultValue={record?.room} /></label>
          <TargetEditor initial={record?.targets} songs={songs} />
          <div className="vu-hub-actions">
            <button className="vu-hub-button" disabled={busy}>{busy ? 'Saving…' : 'Save date'}</button>
            <button className="vu-hub-secondary" type="button" disabled={busy} onClick={() => { setEditing(null); setError(''); }}>Cancel</button>
          </div>
        </form>
      )}

      {!items && !error && <p className="vu-hub-note" role="status">Loading rehearsal schedule…</p>}

      {items && (
        <>
          <div className="vu-calendar-controls">
            <div className="vu-calendar-view" role="group" aria-label="Schedule view">
              <button type="button" className="vu-hub-secondary" aria-pressed={layout === 'month'} onClick={() => changeLayout('month')}>Month</button>
              <button type="button" className="vu-hub-secondary" aria-pressed={layout === 'semester'} onClick={() => changeLayout('semester')}>Semester</button>
              <button type="button" className="vu-hub-secondary" aria-pressed={layout === 'list'} onClick={() => changeLayout('list')}>Agenda</button>
            </div>
          </div>
          <RehearsalCalendar
            key={layout === 'list' ? 'list' : saved?.revision ?? focusDay ?? 'calendar'}
            items={items}
            today={today}
            details={details}
            events={events}
            edit={edit}
            mode={layout}
            onChangeMode={changeLayout}
            focusDay={saved?.day ?? focusDay}
          />
        </>
      )}
    </section>
  );
}
