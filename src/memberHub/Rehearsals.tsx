import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { RehearsalCalendar, rehearsalType } from './RehearsalCalendar';
import { readRehearsals, type Rehearsal } from './api';

const central = 'America/Chicago';
const dateLabel = new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });

export function centralDate() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: central, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}

export type RehearsalSource = (action?: 'list' | 'save' | 'remove', fields?: Partial<Rehearsal>) => Promise<Rehearsal[]>;

type RehearsalProps = { edit?: boolean } & ({ token: string; source?: never } | { source: RehearsalSource; token?: never });

export function Rehearsals({ token, edit = false, source }: RehearsalProps) {
  const [items, setItems] = useState<Rehearsal[] | null>(null);
  const [editing, setEditing] = useState<Rehearsal | 'new' | null>(null);
  const [remove, setRemove] = useState('');
  const [past, setPast] = useState(false);
  const [all, setAll] = useState(false);
  const [layout, setLayout] = useState<'month' | 'list'>('month');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const today = centralDate();
  const record = editing && editing !== 'new' ? editing : undefined;

  useEffect(() => {
    let active = true;
    (source ? source() : readRehearsals(token!)).then(value => { if (active) setItems(value); })
      .catch(problem => { if (active) setError(problem.message); });
    return () => { active = false; };
  }, [source, token]);

  async function change(action: 'save' | 'remove', fields: Partial<Rehearsal>) {
    setBusy(true);
    setError('');
    try {
      setItems(await (source ? source(action, fields) : readRehearsals(token!, action, fields)));
      setEditing(null);
      setRemove('');
    } catch (problem) { setError(problem instanceof Error ? problem.message : 'Couldn’t update rehearsal.'); }
    finally { setBusy(false); }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(event.currentTarget)) as Record<'day' | 'time' | 'room' | 'targets', string>;
    void change('save', { id: record?.id, ...values });
  }

  const matching = items?.filter(item => past ? item.day < today : item.day >= today);
  const visible = all || edit || past ? matching : matching?.slice(0, 8);
  function details(item: Rehearsal) {
    const kind = rehearsalType(item);
    return <>
      <div>
        <div className="vu-calendar-detail-title">
          <strong><time dateTime={item.day}>{dateLabel.format(new Date(item.day + 'T00:00:00Z'))}</time></strong>
          {(kind === 'Dress' || kind === 'Tentative') && <span className="vu-calendar-kind" data-type={kind.toLowerCase()}>{kind}</span>}
        </div>
        {(item.time || item.room) && <p className="vu-hub-note">{[item.time, item.room].filter(Boolean).join(' · ')}</p>}
        {item.targets && <p className="vu-hub-targets">{item.targets}</p>}
      </div>
      {edit && <div className="vu-hub-actions">
        <button className="vu-hub-secondary" type="button" disabled={busy} onClick={() => {setEditing(item); setRemove('');}}>Edit</button>
        <button className="vu-hub-secondary" type="button" disabled={busy} onClick={() => {
          if (remove === item.id) void change('remove', { id: item.id }); else setRemove(item.id);
        }}>{remove === item.id ? 'Confirm removal' : 'Remove'}</button>
        {remove === item.id && <button className="vu-hub-secondary" type="button" onClick={() => setRemove('')}>Cancel removal</button>}
      </div>}
    </>;
  }

  return <section className="vu-hub-card vu-hub-schedule">
    <div className="vu-hub-section-heading">
      <h2>{source ? 'Rehearsal demo' : edit ? 'Edit rehearsals' : 'Rehearsal schedule'}</h2>
      {!edit && <div className="vu-hub-actions">
        <a className="vu-hub-secondary" href="https://docs.google.com/document/d/1QkHRktAzkO4Z6T9qjxq0HkXpqjGz_lR0dCdra5MXSTM/edit" target="_blank" rel="noreferrer">Calendar doc</a>
        <Link to="/rehearsal" className="vu-hub-secondary">Practice tracks</Link>
      </div>}
      {edit && !editing && <button type="button" className="vu-hub-secondary" onClick={() => setEditing('new')}>Add rehearsal</button>}
    </div>
    {!edit && <dl className="vu-hub-regular">
      <div><dt>Sunday</dt><dd>6–8 PM · Ferguson 105</dd></div>
      <div><dt>Wednesday</dt><dd>7–9 PM · Ferguson 123</dd></div>
    </dl>}
    {error && <p className="vu-hub-error" role="alert">{error}</p>}
    {editing && <form className="vu-hub-form" key={record?.id || 'new'} onSubmit={submit}>
      <div className="vu-hub-fields">
        <label>Date<input name="day" type="date" required defaultValue={record?.day ?? today} /></label>
        <label>Time<input name="time" maxLength={80} defaultValue={record?.time} /></label>
      </div>
      <label>Room<input name="room" maxLength={100} defaultValue={record?.room} /></label>
      <label>Targets<textarea name="targets" rows={5} maxLength={3500} defaultValue={record?.targets} /></label>
      <div className="vu-hub-actions">
        <button className="vu-hub-button" disabled={busy}>Save rehearsal</button>
        <button className="vu-hub-secondary" type="button" disabled={busy} onClick={() => setEditing(null)}>Cancel</button>
      </div>
    </form>}
    {!items && !error && <p role="status">Loading rehearsal schedule…</p>}
    {items && <>
      <div className="vu-calendar-view" role="group" aria-label="Schedule view">
        <button type="button" className="vu-hub-secondary" aria-pressed={layout === 'month'} onClick={() => setLayout('month')}>Month</button>
        <button type="button" className="vu-hub-secondary" aria-pressed={layout === 'list'} onClick={() => setLayout('list')}>List</button>
      </div>
      {layout === 'month'
        ? <RehearsalCalendar items={items} today={today} details={details} />
        : <>
          {visible?.length ? <ul className="vu-hub-list vu-hub-dates">{visible.map(item => <li key={item.id}>{details(item)}</li>)}</ul>
            : <p className="vu-hub-note">{past ? 'No past rehearsals.' : 'No upcoming rehearsals posted.'}</p>}
          <div className="vu-hub-actions">
            {!edit && !past && (matching?.length ?? 0) > 8 && <button className="vu-hub-secondary" type="button" onClick={() => setAll(value => !value)}>
              {all ? 'Show fewer dates' : 'Show all upcoming dates'}
            </button>}
            {items.some(item => item.day < today) && <button className="vu-hub-secondary" type="button" onClick={() => setPast(value => !value)}>
              {past ? 'Back to upcoming' : 'Past rehearsals'}
            </button>}
          </div>
        </>}
    </>}
  </section>;
}
