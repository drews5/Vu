import { lazy, Suspense, useEffect, useRef, useState, type FormEvent } from 'react';
import { ArrowUpRight, Check, Copy, ExternalLink, Plus, Share2, Trash2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import { copyText } from '../utils/clipboard';
import { merchIsOpen } from '../utils/merchSubmission';
import { httpsLink, linkPreview, readFormBanners, type FormBanner } from './api';
import { liveSource, pollVisible } from './liveApi';
import { readMemberId } from './session';

const LiveVoting = lazy(() => import('./LiveVoting').then(module => ({ default: module.LiveVoting })));

function readDoneForms(key: string): Set<string> {
  try {
    const raw = JSON.parse(localStorage.getItem(key) ?? '[]');
    return new Set(Array.isArray(raw) ? raw.filter((v): v is string => typeof v === 'string') : []);
  } catch {
    return new Set();
  }
}

function useDoneForms() {
  const [key] = useState(() => {
    const memberId = readMemberId();
    return memberId ? `vu-forms-done:${memberId}` : 'vu-forms-done';
  });
  const [doneIds, setDoneIds] = useState(() => readDoneForms(key));
  useEffect(() => {
    const sync = (event: StorageEvent) => {
      if (event.key === key || event.key === null) setDoneIds(readDoneForms(key));
    };
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, [key]);

  function setFormDoneState(formId: string, done: boolean) {
    const next = new Set(doneIds);
    if (done) next.add(formId);
    else next.delete(formId);
    setDoneIds(next);
    try { localStorage.setItem(key, JSON.stringify([...next])); }
    catch { /* Keep the change on this screen if storage is unavailable. */ }
  }
  return { doneIds, setFormDoneState };
}

export function OpenForms({ token, hidden = false }: { token: string; hidden?: boolean }) {
  // The Forms screen already follows both feeds. Unmount these reads while it's open.
  if (hidden || (!token && !merchIsOpen())) return null;
  return <FormNotices key={token ? readMemberId() || 'member' : 'guest'} token={token} />;
}

function FormNotices({ token }: { token: string }) {
  const [forms, setForms] = useState<FormBanner[]>([]);
  const [songKey, setSongKey] = useState('');
  const { doneIds, setFormDoneState } = useDoneForms();

  useEffect(() => {
    if (!token) return;
    const source = liveSource(token);
    return pollVisible(12000, async signal => {
      try {
        const { session } = await source.read(signal);
        if (signal.aborted) return;
        // A submission dismissal must never hide the live vote or a later session.
        setSongKey(session && session.phase !== 'finished' ? `songs:${session.id}:${session.phase}` : '');
      } catch { /* Keep the last notice until the next refresh. */ }
    });
  }, [token]);

  useEffect(() => {
    if (!token) return;
    return pollVisible(30000, async signal => {
      try {
        const list = await readFormBanners(token);
        if (!signal.aborted) setForms(list.filter(form => form.open));
      } catch { /* Refresh on return or at the next interval. */ }
    });
  }, [token]);

  const visibleSongs = Boolean(songKey) && !doneIds.has(songKey);
  const merchOpen = merchIsOpen();
  const visibleMerch = merchOpen && !doneIds.has('__merch__');
  const visibleForms = forms.filter(form => !doneIds.has(form.id));

  if (!visibleMerch && !visibleSongs && !visibleForms.length) return null;
  return (
    <section className="vu-open-forms" aria-label="Open forms">
      {visibleSongs && (
        <div className="vu-open-form-row">
          <Link to="/s?view=forms">{songKey.endsWith(':live') ? 'Join live voting' : 'Submit a song'} <strong>Open forms</strong></Link>
          <button type="button" className="vu-open-form-done" title="Mark as done" onClick={() => setFormDoneState(songKey, true)}>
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
  const { doneIds, setFormDoneState } = useDoneForms();
  const [loadError, setLoadError] = useState('');
  const [retry, setRetry] = useState(0);
  const [removing, setRemoving] = useState('');
  const writing = useRef(false);
  const revision = useRef(0);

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
  }), [token, retry]);

  async function save(fields: Partial<FormBanner>, action: 'save' | 'remove' = 'save'): Promise<boolean> {
    if (writing.current) return false;
    writing.current = true;
    // A list request started before this edit cannot overwrite its result.
    revision.current++;
    setError('');
    setBusy(true);
    try {
      setForms(await readFormBanners(token, fields, action));
      setLoadError('');
      setRemoving('');
      if (action === 'save' || (editing !== 'new' && editing?.id === fields.id)) setEditing(null);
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

        {loadError && <div className="vu-hub-actions">
          <p className="vu-hub-error" role="alert">{loadError}</p>
          <button type="button" className="vu-hub-secondary" disabled={busy || loading}
            onClick={() => { setLoading(true); setRetry(value => value + 1); }}>Retry</button>
        </div>}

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
        ) : loadError ? null : hasAnyOpen ? (
          <p className="vu-hub-note">{livePhase === 'live' ? 'Live voting is open above.' : 'Submit a song below.'}</p>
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
                  {removing === form.id ? <>
                    <button type="button" className="vu-hub-button" disabled={busy}
                      onClick={() => void save({ id: form.id }, 'remove')}>Confirm delete</button>
                    <button type="button" className="vu-hub-secondary" disabled={busy}
                      onClick={() => setRemoving('')}>Keep</button>
                  </> : (
                    <button type="button" className="vu-hub-secondary" disabled={busy} aria-label={`Delete ${form.label}`} onClick={() => setRemoving(form.id)}>
                      <Trash2 size={14} aria-hidden="true" />
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      <Suspense fallback={<p className="vu-hub-note" role="status">Checking song selection…</p>}>
        <LiveVoting token={token} officer={officer} hideEmptyForMember onPhaseChange={setLivePhase} />
      </Suspense>
    </div>
  );
}
