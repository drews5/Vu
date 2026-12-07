import { useEffect, useState, type FormEvent } from 'react';
import { ArrowUpRight, Check, Copy, ExternalLink, Plus, Share2, Trash2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import { copyText } from '../utils/clipboard';
import { merchIsOpen } from '../utils/merchSubmission';
import { httpsLink, linkPreview, readFormBanners, type FormBanner } from './api';
import { liveSource } from './liveApi';
import { LiveVoting } from './LiveVoting';
import { readMemberId } from './session';

function doneFormsKey() {
  const memberId = readMemberId();
  return memberId ? `vu-forms-done:${memberId}` : 'vu-forms-done';
}

function readDoneForms(): Set<string> {
  try {
    const raw = JSON.parse(localStorage.getItem(doneFormsKey()) ?? '[]');
    return new Set(Array.isArray(raw) ? raw.filter((v): v is string => typeof v === 'string') : []);
  } catch {
    return new Set();
  }
}

function setFormDoneState(formId: string, done: boolean) {
  const next = readDoneForms();
  if (done) next.add(formId);
  else next.delete(formId);
  try {
    localStorage.setItem(doneFormsKey(), JSON.stringify([...next]));
  } catch { /* Ignore storage errors. */ }
  window.dispatchEvent(new Event('vu:forms-changed'));
}

export function OpenForms({ token, hidden = false }: { token: string; hidden?: boolean }) {
  const [forms, setForms] = useState<FormBanner[]>([]);
  const [songsOpen, setSongsOpen] = useState(false);
  const [merchOpen, setMerchOpen] = useState(merchIsOpen);
  const [doneIds, setDoneIds] = useState<Set<string>>(readDoneForms);

  useEffect(() => {
    if (hidden) return;
    let active = true;
    let loading = false;
    function refresh() {
      if (document.hidden) return;
      setMerchOpen(merchIsOpen());
      setDoneIds(readDoneForms());
      if (!token || loading) return;
      loading = true;
      void Promise.allSettled([
        liveSource(token).read().then(data => {
          if (active) setSongsOpen(data.session?.phase === 'submissions' || data.session?.phase === 'live');
        }),
        readFormBanners(token).then(data => { if (active) setForms(data.filter(form => form.open)); }),
      ]).finally(() => { loading = false; });
    }
    if (!token) { setSongsOpen(false); setForms([]); }
    refresh();
    const timer = window.setInterval(refresh, 12000);
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('vu:forms-changed', refresh);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('vu:forms-changed', refresh);
    };
  }, [token, hidden]);

  const visibleSongs = songsOpen && !doneIds.has('__songs__');
  const visibleMerch = merchOpen && !doneIds.has('__merch__');
  const visibleForms = forms.filter(form => !doneIds.has(form.id));

  if (hidden || (!visibleMerch && !visibleSongs && !visibleForms.length)) return null;
  return (
    <section className="vu-open-forms" aria-label="Open forms">
      {visibleSongs && (
        <div className="vu-open-form-row">
          <Link to="/s?view=forms">Song selection is open <strong>Open forms</strong></Link>
          <button type="button" className="vu-open-form-done" title="Mark as done" onClick={() => setFormDoneState('__songs__', true)}>
            <Check size={14} aria-hidden="true" /> Done
          </button>
        </div>
      )}
      {visibleMerch && (
        <div className="vu-open-form-row">
          <Link to="/merch">Merch interest form is open <strong>Open form</strong></Link>
          <button type="button" className="vu-open-form-done" title="Mark as done" onClick={() => setFormDoneState('__merch__', true)}>
            <Check size={14} aria-hidden="true" /> Done
          </button>
        </div>
      )}
      {visibleForms.map(form => {
        const url = httpsLink(form.url);
        return url && (
          <div key={form.id} className="vu-open-form-row">
            <a href={url} target="_blank" rel="noreferrer">{form.label} <strong>Open form</strong></a>
            <button type="button" className="vu-open-form-done" title="Mark as done" onClick={() => setFormDoneState(form.id, true)}>
              <Check size={14} aria-hidden="true" /> Done
            </button>
          </div>
        );
      })}
    </section>
  );
}

function FormEditor({
  record, busy, onSave, onCancel,
}: {
  record?: FormBanner;
  busy: boolean;
  onSave: (fields: Partial<FormBanner>) => Promise<boolean>;
  onCancel: () => void;
}) {
  const [error, setError] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const label = String(fields.get('label') ?? '').trim();
    const url = httpsLink(String(fields.get('url') ?? ''));
    if (!label) { setError('Enter a form name.'); return; }
    if (!url) { setError('Enter a valid HTTPS link.'); return; }
    setError('');
    await onSave({ id: record?.id, label, url, open: fields.has('open') });
  }

  return (
    <form className="vu-hub-form vu-form-editor" key={record?.id ?? 'new'} onSubmit={submit}>
      <label>
        Form name
        <input name="label" defaultValue={record?.label} maxLength={90} placeholder="Winter Showcase availability" required />
      </label>
      <div className="vu-form-link-field">
        <label>
          Form link
          <input name="url" type="text" inputMode="url" defaultValue={record?.url} maxLength={1000} placeholder="https://docs.google.com/forms/..." required />
        </label>
        <a
          className="vu-hub-secondary vu-form-blank-link"
          href="https://docs.google.com/forms/create"
          target="_blank"
          rel="noreferrer"
        >
          <ExternalLink size={14} aria-hidden="true" /> New Google Form
        </a>
      </div>
      <label className="vu-form-open">
        <input name="open" type="checkbox" defaultChecked={record?.open ?? true} />
        Make live for members right away
      </label>
      {error && <p className="vu-hub-error" role="alert">{error}</p>}
      <div className="vu-hub-actions">
        <button className="vu-hub-button" disabled={busy}>{record ? 'Save form' : 'Create form'}</button>
        <button type="button" className="vu-hub-secondary" onClick={onCancel} disabled={busy}>Cancel</button>
      </div>
    </form>
  );
}

export function FormsView({ token, officer }: { token: string; officer: boolean }) {
  const [forms, setForms] = useState<FormBanner[]>([]);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<FormBanner | 'new' | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [copiedId, setCopiedId] = useState('');
  const [livePhase, setLivePhase] = useState<string | null>(null);
  const [merchOpen] = useState(merchIsOpen);
  const [doneIds, setDoneIds] = useState<Set<string>>(readDoneForms);

  useEffect(() => {
    const syncDone = () => setDoneIds(readDoneForms());
    window.addEventListener('vu:forms-changed', syncDone);
    return () => window.removeEventListener('vu:forms-changed', syncDone);
  }, []);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const list = await readFormBanners(token);
        if (active) setForms(list);
      } catch (problem) {
        if (active) setError(problem instanceof Error ? problem.message : 'Couldn’t load forms.');
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    const timer = window.setInterval(() => void load(), 15000);
    const onFocus = () => void load();
    window.addEventListener('focus', onFocus);
    window.addEventListener('vu:forms-changed', onFocus);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('vu:forms-changed', onFocus);
    };
  }, [token]);

  async function save(fields: Partial<FormBanner>): Promise<boolean> {
    setError('');
    setBusy(true);
    try {
      setForms(await readFormBanners(token, fields, 'save'));
      setEditing(null);
      window.dispatchEvent(new Event('vu:forms-changed'));
      return true;
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'Couldn’t save the form.');
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function remove(form: FormBanner) {
    setError('');
    setBusy(true);
    try {
      setForms(await readFormBanners(token, { id: form.id }, 'remove'));
      if (editing !== 'new' && editing?.id === form.id) setEditing(null);
      window.dispatchEvent(new Event('vu:forms-changed'));
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'Couldn’t delete the form yet.');
    } finally {
      setBusy(false);
    }
  }

  async function copyShare(key: string, text: string) {
    if (await copyText(text)) {
      setCopiedId(key);
      window.setTimeout(() => setCopiedId(current => (current === key ? '' : current)), 2200);
    }
  }

  async function shareForm(form: FormBanner) {
    if (typeof navigator.share !== 'function') return;
    try {
      await navigator.share({
        title: form.label,
        text: `Please fill out ${form.label}:`,
        url: form.url,
      });
    } catch { /* User cancelled share sheet. */ }
  }

  const openForms = forms.filter(form => form.open && !doneIds.has(form.id));
  const completedForms = forms.filter(form => form.open && doneIds.has(form.id));
  const showMerch = merchOpen && !doneIds.has('__merch__');
  const merchCompleted = merchOpen && doneIds.has('__merch__');
  const closedForms = forms.filter(form => !form.open);
  const songSessionActive = livePhase === 'submissions' || livePhase === 'live';
  const hasAnyOpen = openForms.length > 0 || showMerch || songSessionActive;
  const canNativeShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  return (
    <div className="vu-hub-officers">
      <section className="vu-hub-card">
        <div className="vu-hub-section-heading">
          <h2>Forms</h2>
          {officer && !editing && (
            <button type="button" className="vu-hub-button" onClick={() => setEditing('new')}>
              <Plus size={15} aria-hidden="true" /> Create form
            </button>
          )}
        </div>

        {error && <p className="vu-hub-error" role="alert">{error}</p>}

        {officer && editing && (
          <FormEditor
            record={editing === 'new' ? undefined : editing}
            busy={busy}
            onSave={save}
            onCancel={() => setEditing(null)}
          />
        )}

        {loading ? (
          <p className="vu-hub-note" role="status">Loading forms…</p>
        ) : (openForms.length > 0 || showMerch) ? (
          <ul className="vu-hub-form-list">
            {openForms.map(form => {
              const url = httpsLink(form.url);
              if (!url) return null;
              return (
                <li key={form.id} className="vu-hub-form-item">
                  <div className="vu-hub-form-main">
                    <a className="vu-hub-form-open-link" href={url} target="_blank" rel="noreferrer">
                      <div>
                        <strong>{form.label}</strong>
                        <span>{linkPreview(url)}</span>
                      </div>
                      <span className="vu-hub-form-go">Open <ArrowUpRight size={15} aria-hidden="true" /></span>
                    </a>
                  </div>
                  <div className="vu-hub-form-tools">
                    <button
                      type="button"
                      className="vu-hub-secondary"
                      onClick={() => setFormDoneState(form.id, true)}
                    >
                      <Check size={14} aria-hidden="true" /> Mark done
                    </button>
                    {officer && (
                      <>
                        <button
                          type="button"
                          className="vu-hub-secondary"
                          onClick={() => void copyShare(`msg-${form.id}`, `Hey everyone! Fill out ${form.label} here: ${url}`)}
                        >
                          {copiedId === `msg-${form.id}` ? <><Check size={14} aria-hidden="true" /> Copied message</> : <><Copy size={14} aria-hidden="true" /> Copy message</>}
                        </button>
                        <button
                          type="button"
                          className="vu-hub-secondary"
                          onClick={() => void copyShare(`url-${form.id}`, url)}
                        >
                          {copiedId === `url-${form.id}` ? <><Check size={14} aria-hidden="true" /> Copied link</> : <><Copy size={14} aria-hidden="true" /> Copy link</>}
                        </button>
                        {canNativeShare && (
                          <button type="button" className="vu-hub-secondary" onClick={() => void shareForm(form)}>
                            <Share2 size={14} aria-hidden="true" /> Share
                          </button>
                        )}
                        <button type="button" className="vu-hub-secondary" disabled={busy} onClick={() => setEditing(form)}>Edit</button>
                        <button type="button" className="vu-hub-secondary" disabled={busy} onClick={() => void save({ ...form, open: false })}>Close</button>
                      </>
                    )}
                  </div>
                </li>
              );
            })}

            {showMerch && (
              <li className="vu-hub-form-item">
                <div className="vu-hub-form-main">
                  <Link className="vu-hub-form-open-link" to="/merch">
                    <div>
                      <strong>Merch interest form</strong>
                      <span>vocalu.org/merch</span>
                    </div>
                    <span className="vu-hub-form-go">Open <ArrowUpRight size={15} aria-hidden="true" /></span>
                  </Link>
                </div>
                <div className="vu-hub-form-tools">
                  <button
                    type="button"
                    className="vu-hub-secondary"
                    onClick={() => setFormDoneState('__merch__', true)}
                  >
                    <Check size={14} aria-hidden="true" /> Mark done
                  </button>
                </div>
              </li>
            )}
          </ul>
        ) : hasAnyOpen ? (
          <p className="vu-hub-note">Song selection is open below.</p>
        ) : (
          <p className="vu-hub-note">No forms to complete right now.</p>
        )}
      </section>

      {(completedForms.length > 0 || merchCompleted) && (
        <section className="vu-hub-card">
          <div className="vu-hub-section-heading">
            <h2>Completed</h2>
          </div>
          <ul className="vu-hub-list">
            {completedForms.map(form => (
              <li key={form.id} className="vu-hub-review-row">
                <span>
                  <strong>{form.label}</strong>
                  <small>{linkPreview(form.url)}</small>
                </span>
                <div className="vu-hub-actions">
                  <button type="button" className="vu-hub-secondary" onClick={() => setFormDoneState(form.id, false)}>Undo</button>
                </div>
              </li>
            ))}
            {merchCompleted && (
              <li className="vu-hub-review-row">
                <span>
                  <strong>Merch interest form</strong>
                  <small>vocalu.org/merch</small>
                </span>
                <div className="vu-hub-actions">
                  <button type="button" className="vu-hub-secondary" onClick={() => setFormDoneState('__merch__', false)}>Undo</button>
                </div>
              </li>
            )}
          </ul>
        </section>
      )}

      {officer && closedForms.length > 0 && (
        <section className="vu-hub-card">
          <div className="vu-hub-section-heading">
            <h2>Closed forms</h2>
          </div>
          <ul className="vu-hub-list">
            {closedForms.map(form => (
              <li key={form.id} className="vu-hub-review-row">
                <span>
                  <strong>{form.label}</strong>
                  <small>{linkPreview(form.url)}</small>
                </span>
                <div className="vu-hub-actions">
                  <button type="button" className="vu-hub-secondary" disabled={busy} onClick={() => void save({ ...form, open: true })}>Reopen</button>
                  <button type="button" className="vu-hub-secondary" disabled={busy} onClick={() => setEditing(form)}>Edit</button>
                  <button type="button" className="vu-hub-secondary" disabled={busy} aria-label={`Delete ${form.label}`} onClick={() => void remove(form)}>
                    <Trash2 size={14} aria-hidden="true" />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      <LiveVoting token={token} officer={officer} hideEmptyForMember onPhaseChange={setLivePhase} />
    </div>
  );
}
