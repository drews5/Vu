import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ArrowUpRight, Check, Copy, ExternalLink, Plus, Share2, Trash2, Undo2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import { copyText } from '../utils/clipboard';
import { httpsLink, linkPreview, readFormBanners, type FormBanner } from './api';
import { merch, openChecklist, useDoneForms } from './formState';
import { LiveVoting } from './LiveVoting';
import { pollVisible } from './liveApi';
import './forms-page.css';

type SaveForm = (fields: Partial<FormBanner>, action?: 'save' | 'remove') => Promise<boolean>;

function FormEditor({ record, busy, conflict, onSave, onCancel }: {
  record?: FormBanner; busy: boolean; conflict: boolean; onSave: SaveForm; onCancel: () => void;
}) {
  const [error, setError] = useState('');
  const [link, setLink] = useState(record?.url ?? '');
  const url = httpsLink(link);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { input.current?.focus(); }, []);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const label = String(fields.get('label') ?? '').trim();
    if (!label) { setError('Enter a form name.'); return; }
    if (!url) { setError('Enter a valid HTTPS link.'); return; }
    if (conflict) return;
    setError('');
    void onSave({ id: record?.id, label, url, open: fields.has('open') });
  }

  return <form className="vu-hub-form vu-form-editor" onSubmit={submit}>
    <h3>{record ? 'Edit form' : 'Add a form link'}</h3>
    <label>
      Form name
      <input ref={input} name="label" defaultValue={record?.label} maxLength={90} placeholder="Winter Showcase availability" required />
    </label>
    <div className="vu-form-link-field">
      <label>
        Form link
        <input name="url" inputMode="url" autoCapitalize="none" autoCorrect="off" spellCheck={false}
          value={link} onChange={event => setLink(event.target.value)} maxLength={1000} placeholder="https://docs.google.com/forms/..." required />
      </label>
      <div className="vu-hub-actions">
        {url && <a className="vu-hub-secondary" href={url} target="_blank" rel="noreferrer">
          <ExternalLink size={15} aria-hidden="true" /> Test link
        </a>}
        <a className="vu-hub-secondary" href="https://docs.google.com/forms/create" target="_blank" rel="noreferrer">
          <Plus size={15} aria-hidden="true" /> New Google Form
        </a>
      </div>
    </div>
    <label className="vu-form-open">
      <input name="open" type="checkbox" defaultChecked={record?.open ?? true} />
      Show this link to members
    </label>
    <p className="vu-hub-note">Closing a link hides it here. Manage responses in the original form.</p>
    {conflict && <p className="vu-hub-error" role="alert">Another officer changed this form. Copy your edits, then cancel and reopen the form.</p>}
    {error && <p className="vu-hub-error" role="alert">{error}</p>}
    <div className="vu-hub-actions">
      <button className="vu-hub-button" disabled={busy || conflict}>{busy ? 'Saving…' : record ? 'Save form' : 'Create form'}</button>
      <button type="button" className="vu-hub-secondary" onClick={onCancel} disabled={busy}>Cancel</button>
    </div>
  </form>;
}

function ManageForm({ form, busy, edit, save }: { form: FormBanner; busy: boolean; edit: () => void; save: SaveForm }) {
  const [removing, setRemoving] = useState(false);
  const [feedback, setFeedback] = useState('');
  const url = httpsLink(form.url);
  useEffect(() => {
    if (!feedback) return;
    const timer = window.setTimeout(() => setFeedback(''), 3000);
    return () => window.clearTimeout(timer);
  }, [feedback]);

  async function copy(message: string, success: string) {
    const ok = await copyText(message).catch(() => false);
    setFeedback(ok ? success : 'Clipboard unavailable. Open the form and copy its address.');
  }

  async function share() {
    if (!url) return;
    try {
      await navigator.share({ title: form.label, text: 'Please fill out ' + form.label, url });
    } catch (error) {
      if (!(error instanceof Error && error.name === 'AbortError')) setFeedback('Sharing failed. Try Copy link.');
    }
  }

  return <details className="vu-form-tools" onToggle={event => { if (!event.currentTarget.open) setRemoving(false); }}>
    <summary>Manage form</summary>
    <div className="vu-hub-actions">
      {url && <>
        <button type="button" className="vu-hub-secondary" onClick={() => void copy(url, 'Copied link')}>
          <Copy size={15} aria-hidden="true" /> Copy link
        </button>
        <button type="button" className="vu-hub-secondary"
          onClick={() => void copy('Hey everyone! Fill out ' + form.label + ' here: ' + url, 'Copied message')}>
          <Copy size={15} aria-hidden="true" /> Copy message
        </button>
        {typeof navigator.share === 'function' && <button type="button" className="vu-hub-secondary" onClick={() => void share()}>
          <Share2 size={15} aria-hidden="true" /> Share
        </button>}
      </>}
      <button type="button" className="vu-hub-secondary" disabled={busy} onClick={edit}>Edit</button>
      <button type="button" className="vu-hub-secondary" disabled={busy || (!form.open && !url)}
        onClick={() => void save({ ...form, open: !form.open })}>{form.open ? 'Close' : 'Reopen'}</button>
      {!form.open && (removing ? <>
        <button type="button" className="vu-hub-button" disabled={busy} onClick={() => void save({ id: form.id }, 'remove')}>Confirm delete</button>
        <button type="button" className="vu-hub-secondary" disabled={busy} onClick={() => setRemoving(false)}>Keep</button>
      </> : <button type="button" className="vu-hub-secondary" disabled={busy} onClick={() => setRemoving(true)}>
        <Trash2 size={15} aria-hidden="true" /> Delete
      </button>)}
    </div>
    {feedback && <p className="vu-hub-note" role="status">{feedback}</p>}
  </details>;
}

export default function FormsPage({ token, officer, initialForms }: { token: string; officer: boolean; initialForms?: FormBanner[] }) {
  const [forms, setForms] = useState(initialForms ?? []);
  const [loading, setLoading] = useState(!initialForms);
  const [editing, setEditing] = useState<FormBanner | 'new' | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const { doneIds, setFormDoneState, temporary } = useDoneForms();
  const [loadError, setLoadError] = useState('');
  const [retry, setRetry] = useState(0);
  const writing = useRef(false);
  const revision = useRef(0);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(''), 5500);
    return () => window.clearTimeout(timer);
  }, [notice]);

  useEffect(() => {
    if (initialForms && !writing.current) {
      setForms(initialForms);
      setLoading(false);
    }
  }, [initialForms]);

  useEffect(() => pollVisible(30000, async signal => {
    if (writing.current) return;
    const snapshot = revision.current;
    try {
      const list = await readFormBanners(token);
      if (signal.aborted || snapshot !== revision.current) return;
      setForms(list);
      setLoadError('');
    } catch (problem) {
      if (signal.aborted || snapshot !== revision.current) return;
      setLoadError(problem instanceof Error ? problem.message : 'Couldn’t load forms.');
    } finally {
      if (!signal.aborted && snapshot === revision.current) setLoading(false);
    }
  }, !initialForms || retry > 0), [token, retry, initialForms]);

  async function save(fields: Partial<FormBanner>, action: 'save' | 'remove' = 'save'): Promise<boolean> {
    if (writing.current) return false;
    writing.current = true;
    revision.current++;
    setError('');
    setNotice('');
    setBusy(true);
    try {
      setForms(await readFormBanners(token, fields, action));
      setLoadError('');
      setEditing(null);
      setNotice(action === 'remove' ? 'Form link deleted.' : fields.open ? 'Form saved and visible to members.' : 'Form saved in Closed forms.');
      return true;
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'Couldn’t update the form.');
      return false;
    } finally {
      writing.current = false;
      setBusy(false);
      setLoading(false);
    }
  }

  const checklist = openChecklist(forms);
  const open = checklist.filter(form => !doneIds.has(form.id));
  const completed = checklist.filter(form => doneIds.has(form.id));
  const closed = forms.filter(form => !form.open || !httpsLink(form.url));
  const record = editing && editing !== 'new' ? editing : undefined;
  const conflict = !!record && !forms.some(form => form.id === record.id && form.label === record.label &&
    form.url === record.url && form.open === record.open);

  function rows(items: FormBanner[]) {
    return <ul className="vu-hub-form-list">
      {items.map(form => {
        const done = doneIds.has(form.id);
        const internal = form.id === merch.id;
        const url = internal ? merch.url : httpsLink(form.url);
        const content = <>
          <div>
            <strong>{form.label}</strong>
            <span>{internal ? 'vocalu.org/merch' : linkPreview(form.url)}</span>
          </div>
          <span className="vu-hub-form-go">{form.open ? 'Open' : 'Preview'} <ArrowUpRight size={15} aria-hidden="true" /></span>
        </>;
        return <li key={form.id} className="vu-hub-form-item">
          <div className="vu-form-row">
            {internal ? <Link className="vu-hub-form-open-link" to={merch.url}>{content}</Link>
              : url ? <a className="vu-hub-form-open-link" href={url} target="_blank" rel="noreferrer">{content}</a>
                : <strong>{form.label} · Edit to fix this link</strong>}
            {url && form.open && <button type="button" className="vu-hub-secondary" onClick={() => {
              setFormDoneState(form.id, !done);
              setNotice(form.label + (done ? ' is back on your list.' : ' moved to Completed.'));
            }}>
              {done ? <><Undo2 size={15} aria-hidden="true" /> Undo</> : <><Check size={15} aria-hidden="true" /> Mark done</>}
            </button>}
          </div>
          {officer && !internal && <ManageForm form={form} busy={busy || !!editing} save={save}
            edit={() => { setNotice(''); setError(''); setEditing(form); }} />}
        </li>;
      })}
    </ul>;
  }

  return <div className="vu-hub-officers vu-forms-page">
    <LiveVoting token={token} officer={officer} hideEmptyForMember />
    <section className="vu-hub-card">
      <div className="vu-hub-section-heading">
        <h2>Forms</h2>
        {officer && !editing && <button type="button" className="vu-hub-button" disabled={busy}
          onClick={() => { setNotice(''); setError(''); setEditing('new'); }}>
          <Plus size={16} aria-hidden="true" /> Create form
        </button>}
      </div>
      {officer && editing && <FormEditor record={record} busy={busy} conflict={conflict} onSave={save} onCancel={() => setEditing(null)} />}
      {error && <p className="vu-hub-error" role="alert">{error}</p>}
      {loadError && <div className="vu-hub-actions">
        <p className="vu-hub-error" role="alert">{loadError}</p>
        <button type="button" className="vu-hub-secondary" disabled={busy || loading}
          onClick={() => { setLoading(true); setRetry(value => value + 1); }}>Retry</button>
      </div>}
      {loading && <p className="vu-hub-note" role="status">Loading forms…</p>}
      {!!checklist.length && <div className="vu-form-progress">
        <strong>{completed.length} of {checklist.length} done</strong>
        <progress aria-label="Forms completed" value={completed.length} max={checklist.length} />
        <p className="vu-hub-note">Submit each form using its link. Mark done updates your checklist {temporary ? 'until you leave this page' : 'on this device'}.</p>
      </div>}
      {notice && <p role="status" className="vu-form-feedback">{notice}</p>}
      {!!open.length ? rows(open) : !loading && !loadError && <p className="vu-hub-note">
        {completed.length ? 'You’re all caught up.' : 'No forms to complete right now.'}
      </p>}
    </section>
    {!!completed.length && <section className="vu-hub-card">
      <div className="vu-hub-section-heading"><h2>Completed</h2></div>
      {rows(completed)}
    </section>}
    {officer && !!closed.length && <section className="vu-hub-card">
      <div className="vu-hub-section-heading"><h2>Closed forms</h2></div>
      {rows(closed)}
    </section>}
  </div>;
}
