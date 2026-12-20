import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { ArrowUpRight, CalendarPlus, Plus, Repeat2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import { fetchSongs, type Song } from '../rehearsal/catalog';
import { parseRehearsalTargets, targetPracticeUrl, type RehearsalTargetItem } from '../rehearsal/targets';
import { RehearsalCalendar, rehearsalType, scheduleDate as dateLabel } from './RehearsalCalendar';
import { readRehearsals, type Rehearsal } from './api';
import { centralDate, fetchHubEvents, getLocalHubEvents, type HubEvent } from './upcomingEvents';
import { rehearsalFile, rehearsalRange } from './rehearsalCalendarFile';
import { TargetEditor } from './TargetEditor';
import './schedule.css';

export { centralDate };

type Layout = 'month' | 'semester' | 'list';

function initialLayout(): Layout {
  try {
    const saved = localStorage.getItem('vu:schedule-view');
    if (saved === 'month' || saved === 'semester' || saved === 'list') return saved;
  } catch { /* Private browsers can block storage. */ }
  return 'list';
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
    <button type="button" className="vu-calendar-save" title="Add to calendar" onClick={download}
      aria-label={`Add ${dateLabel.format(new Date(item.day + 'T00:00:00Z'))} rehearsal to calendar (.ics)`}>
      <CalendarPlus size={18} aria-hidden="true" />
    </button>
  );
}

// Only omit notes already shown verbatim by the linked passages. Keep custom
// instructions, alternate titles and the director's recap intact.
function planNotes(text: string, targets: RehearsalTargetItem[]) {
  if (!targets.length) return text;
  const normalize = (line: string) => line.toLowerCase().replace(/[–—]/g, '-')
    .replace(/[·+,;\s]+/g, ' ').trim();
  const lines = targets.map(t => normalize(t.songLabel + (t.label === 'Rehearse' ? '' : ' ' + t.label)));
  const recap = text.search(/(?:^|\n)\s*MD Recap:/i);
  const prefix = recap < 0 ? text : text.slice(0, recap);
  const rest = normalize(prefix) === lines.join(' ') ? ''
    : prefix.split('\n').filter(line => !lines.includes(normalize(line))).join('\n');
  return [rest, recap < 0 ? '' : text.slice(recap)].join('\n').trim();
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

  function details(item: Rehearsal) {
    const kind = rehearsalType(item);
    const targets = !edit && !source && songs.length ? parseRehearsalTargets(item, songs) : [];
    const notes = planNotes(item.targets, targets);
    const room = kind === 'Due date' && /^due$/i.test(item.room.trim()) ? '' : item.room;
    const reminder = item.day === today ? 'Today' : '';
    const time = item.time && !/\b(?:[CEPM][SD]?T|UTC)\b/i.test(item.time) && /\d/.test(item.time) ? item.time + ' CT' : item.time;
    const category = kind === 'Rehearsal' || (kind === 'Due date' && /^due\b/i.test(notes)) ? '' : kind;
    const single = targets.length === 1 && !targets[0].startMeasure;
    // Keep short, custom song instructions with the title they describe.
    const linkedNote = single && notes.length <= 96 && !notes.includes('\n') &&
      notes.toLowerCase().startsWith(targets[0].songLabel.toLowerCase());
    return (
      <div className="vu-cal-detail-body">
        <div className="vu-cal-when">
          <div className="vu-calendar-detail-title">
            <time dateTime={item.day}>{dateLabel.format(new Date(item.day + 'T00:00:00Z'))}</time>
            {reminder && <span>{reminder}</span>}
            {!edit && !source && item.day >= today && (kind === 'Rehearsal' || kind === 'Dress') &&
              <CalendarDownload item={item} dress={kind === 'Dress'} />}
          </div>
          {(item.time || room || category) && (
            <p className="vu-cal-meta">{[category, time, room].filter(Boolean).join(' · ')}</p>
          )}
        </div>
        <div className="vu-cal-plan">
          {targets.length > 0 && (
            <div className="vu-cal-targets" role="group" aria-label="Rehearsal target links">
              {targets.map(target => (
                <div className="vu-cal-passage" key={target.id}>
                  <Link to={targetPracticeUrl(target, false)}>
                    <span>{linkedNote ? notes : target.songLabel}</span>
                    {target.label !== 'Rehearse' && !linkedNote && <span>{target.label}</span>}
                  </Link>
                  {target.startMeasure && <Link
                    to={targetPracticeUrl(target, true)}
                    title={`Loop ${target.songLabel} (${target.label})`}
                    aria-label={`Loop ${target.songLabel} ${target.label}`}
                  >
                    <Repeat2 size={18} aria-hidden="true" />
                  </Link>}
                </div>
              ))}
            </div>
          )}
          {notes && !linkedNote && <p className="vu-cal-notes">{notes}</p>}
        </div>
        {targets.length > 0 && !single &&
          <Link className="vu-cal-start" to={'/rehearsal?plan=' + encodeURIComponent(item.id)}>Start plan</Link>}
        {edit && !editing && (
          <DateActions busy={busy} edit={() => { setEditing(item); setError(''); }}
            remove={() => void change('remove', { id: item.id })} />
        )}
      </div>
    );
  }

  return (
    <section className="vu-hub-schedule" aria-label={edit ? 'Edit rehearsals' : 'Rehearsals'}>
      <div className="vu-calendar-controls">
        {items && <div className="vu-calendar-view" role="group" aria-label="Schedule view">
          {(['list', 'month', 'semester'] as const).map(mode =>
            <button type="button" key={mode} aria-pressed={layout === mode} onClick={() => changeLayout(mode)}>
              {mode === 'list' ? 'Agenda' : mode === 'month' ? 'Month' : 'Semester'}
            </button>)}
        </div>}
        {!edit && !source && (
          <a className="vu-calendar-doc" aria-label="Calendar doc" title="Calendar doc"
            href="https://docs.google.com/document/d/1QkHRktAzkO4Z6T9qjxq0HkXpqjGz_lR0dCdra5MXSTM/edit" target="_blank" rel="noreferrer">
            <span>Calendar doc</span> <ArrowUpRight size={18} aria-hidden="true" />
          </a>
        )}
        {edit && !editing && (
          <button type="button" className="vu-hub-button" disabled={busy} onClick={() => { setEditing('new'); setError(''); }}>
            <Plus size={18} aria-hidden="true" /> Add rehearsal
          </button>
        )}
      </div>

      {error && <p className="vu-hub-error" role="alert">{error}</p>}

      {editing && (
        <form ref={form} className="vu-hub-form vu-hub-schedule-form" key={record?.id || 'new'} onSubmit={submit}>
          <div className="vu-hub-fields">
            <label>Date<input name="day" type="date" required defaultValue={record?.day ?? today} /></label>
            <label>Time<input name="time" maxLength={80} placeholder="6–8 PM or 11:59 PM" defaultValue={record?.time} /></label>
          </div>
          <label>Room or label<input name="room" maxLength={100} placeholder="Ferguson 105" defaultValue={record?.room} /></label>
          <TargetEditor initial={record?.targets} songs={songs} />
          <div className="vu-hub-actions">
            <button className="vu-hub-button" disabled={busy}>{busy ? 'Saving…' : 'Save date'}</button>
            <button className="vu-hub-secondary" type="button" disabled={busy} onClick={() => { setEditing(null); setError(''); }}>Cancel</button>
          </div>
        </form>
      )}

      {!items && !error && <p className="vu-hub-note" role="status">Loading dates…</p>}

      {items && (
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
      )}
    </section>
  );
}
