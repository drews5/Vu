import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Clock, ExternalLink, MapPin, Plus, Repeat2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import { fetchSongs, type Song } from '../rehearsal/catalog';
import { nextTargetRehearsal, parseRehearsalTargets, targetPracticeUrl } from '../rehearsal/targets';
import { RehearsalCalendar, rehearsalCategory, rehearsalType } from './RehearsalCalendar';
import { readRehearsals, type Rehearsal } from './api';
import { fetchHubEvents, getLocalHubEvents, type HubEvent } from './upcomingEvents';

const central = 'America/Chicago';
const dateLabel = new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });

export function centralDate() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: central, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}

export type RehearsalSource = (action?: 'list' | 'save' | 'remove', fields?: Partial<Rehearsal>) => Promise<Rehearsal[]>;

type RehearsalProps = {
  edit?: boolean;
  songs?: Song[];
  items?: Rehearsal[] | null;
  onItemsChange?: (items: Rehearsal[]) => void;
  loadError?: string;
  onRetry?: () => void;
  events?: HubEvent[];
} & ({ token: string; source?: never } | { source: RehearsalSource; token?: never });

export function Rehearsals({
  token, edit = false, source, songs: songsProp, items: itemsProp, onItemsChange, loadError, onRetry, events: eventsProp,
}: RehearsalProps) {
  const controlled = itemsProp !== undefined;
  const [localItems, setLocalItems] = useState<Rehearsal[] | null>(null);
  const [localSongs, setLocalSongs] = useState<Song[]>([]);
  const [localEvents, setLocalEvents] = useState<HubEvent[]>(() => (edit || source ? [] : getLocalHubEvents()));
  const [editing, setEditing] = useState<Rehearsal | 'new' | null>(null);
  const [remove, setRemove] = useState('');
  const [past, setPast] = useState(false);
  const [all, setAll] = useState(false);
  const [layout, setLayout] = useState<'month' | 'semester' | 'list'>('month');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const today = centralDate();
  const record = editing && editing !== 'new' ? editing : undefined;

  const items = controlled ? itemsProp : localItems;
  const songs = songsProp ?? localSongs;
  const events = eventsProp ?? localEvents;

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
      setRemove('');
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'Couldn’t update rehearsal.');
    } finally {
      setBusy(false);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(event.currentTarget)) as Record<'day' | 'time' | 'room' | 'targets', string>;
    void change('save', { id: record?.id, ...values });
  }

  const nextUpcomingId = useMemo(
    () => (items ? nextTargetRehearsal(items, today)?.id : undefined),
    [items, today],
  );

  const matching = useMemo(
    () => items
      ?.filter(item => (past ? item.day < today : item.day >= today))
      .sort((a, b) => (past ? b.day.localeCompare(a.day) : a.day.localeCompare(b.day))),
    [items, past, today],
  );
  const visible = all || edit || past ? matching : matching?.slice(0, 8);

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
            {isNextUp && <span className="vu-calendar-kind" data-type="next">Next up</span>}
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
        </div>

        {edit && (
          <div className="vu-hub-actions">
            <button className="vu-hub-secondary" type="button" disabled={busy} onClick={() => { setEditing(item); setRemove(''); }}>Edit</button>
            <button
              className="vu-hub-secondary"
              type="button"
              disabled={busy}
              onClick={() => {
                if (remove === item.id) void change('remove', { id: item.id });
                else setRemove(item.id);
              }}
            >
              {remove === item.id ? 'Confirm removal' : 'Remove'}
            </button>
            {remove === item.id && (
              <button className="vu-hub-secondary" type="button" onClick={() => setRemove('')}>Keep</button>
            )}
          </div>
        )}
      </>
    );
  }

  return (
    <section className="vu-hub-card vu-hub-schedule">
      <div className="vu-hub-section-heading">
        <div>
          <h2>{source ? 'Rehearsal demo' : edit ? 'Edit rehearsals' : 'Rehearsal schedule'}</h2>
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
            <button type="button" className="vu-hub-button" onClick={() => setEditing('new')}>
              <Plus size={15} aria-hidden="true" /> Add rehearsal
            </button>
          </div>
        )}
      </div>

      {error && <p className="vu-hub-error" role="alert">{error}</p>}
      {loadError && <div className="vu-hub-actions">
        <p className="vu-hub-error" role="alert">{loadError}</p>
        {onRetry && <button type="button" className="vu-hub-secondary" onClick={onRetry}>Retry</button>}
      </div>}

      {editing && (
        <form className="vu-hub-form vu-hub-schedule-form" key={record?.id || 'new'} onSubmit={submit}>
          <div className="vu-hub-fields">
            <label>Date<input name="day" type="date" required defaultValue={record?.day ?? today} /></label>
            <label>Time<input name="time" maxLength={80} placeholder="6–8 PM or 11:59 PM" defaultValue={record?.time} /></label>
          </div>
          <label>Room or label<input name="room" maxLength={100} placeholder="Ferguson 105 (or Due)" defaultValue={record?.room} /></label>
          <label>Notes / targets<textarea name="targets" rows={5} maxLength={3500} placeholder="All For Us m. 24–39 · or Due: Song submissions due" defaultValue={record?.targets} /></label>
          <div className="vu-hub-actions">
            <button className="vu-hub-button" disabled={busy}>Save date</button>
            <button className="vu-hub-secondary" type="button" disabled={busy} onClick={() => setEditing(null)}>Cancel</button>
          </div>
        </form>
      )}

      {!items && !error && !loadError && <p className="vu-hub-note" role="status">Loading rehearsal schedule…</p>}

      {items && (
        <>
          <div className="vu-calendar-controls">
            <div className="vu-calendar-view" role="group" aria-label="Schedule view">
              <button type="button" className="vu-hub-secondary" aria-pressed={layout === 'month'} onClick={() => setLayout('month')}>Month</button>
              <button type="button" className="vu-hub-secondary" aria-pressed={layout === 'semester'} onClick={() => setLayout('semester')}>Semester</button>
              <button type="button" className="vu-hub-secondary" aria-pressed={layout === 'list'} onClick={() => setLayout('list')}>Agenda</button>
            </div>
            {layout === 'list' && items.some(item => item.day < today) && (
              <div className="vu-calendar-view" role="group" aria-label="Date range">
                <button type="button" className="vu-hub-secondary" aria-pressed={!past} onClick={() => setPast(false)}>Upcoming</button>
                <button type="button" className="vu-hub-secondary" aria-pressed={past} onClick={() => setPast(true)}>Past</button>
              </div>
            )}
          </div>

          {layout !== 'list' ? (
            <RehearsalCalendar
              items={items}
              today={today}
              details={details}
              events={events}
              edit={edit}
              mode={layout}
              onChangeMode={next => setLayout(next)}
            />
          ) : (
            <>
              {visible?.length ? (
                <ul className="vu-hub-list vu-hub-dates">
                  {visible.map(item => <li key={item.id}>{details(item)}</li>)}
                </ul>
              ) : (
                <p className="vu-hub-note">{past ? 'No past rehearsals.' : 'No upcoming rehearsals posted.'}</p>
              )}
              {!edit && !past && (matching?.length ?? 0) > 8 && (
                <div className="vu-hub-actions vu-live-top">
                  <button className="vu-hub-secondary" type="button" onClick={() => setAll(value => !value)}>
                    {all ? 'Show fewer dates' : `Show all ${matching!.length} dates`}
                  </button>
                </div>
              )}
            </>
          )}
        </>
      )}
    </section>
  );
}
