import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { httpsLink, readFormBanners, type FormBanner } from './api';
import { liveSource } from './liveApi';
import { merchIsOpen } from '../utils/merchSubmission';

export function OpenForms({ token }: { token: string }) {
  const [forms, setForms] = useState<FormBanner[]>([]);
  const [songsOpen, setSongsOpen] = useState(false);
  const [merchOpen, setMerchOpen] = useState(merchIsOpen);

  useEffect(() => {
    let active = true;
    function refresh() {
      setMerchOpen(merchIsOpen());
      if (!token) return;
      void liveSource(token).read().then(data => { if (active) setSongsOpen(data.session?.phase === 'submissions'); }).catch(() => {});
      void readFormBanners(token).then(data => { if (active) setForms(data.filter(form => form.open)); }).catch(() => {});
    }
    if (!token) { setSongsOpen(false); setForms([]); }
    refresh();
    const timer = window.setInterval(refresh, 8000);
    window.addEventListener('focus', refresh);
    window.addEventListener('vu:forms-changed', refresh);
    return () => { active = false; window.clearInterval(timer); window.removeEventListener('focus', refresh); window.removeEventListener('vu:forms-changed', refresh); };
  }, [token]);

  if (!merchOpen && !songsOpen && !forms.length) return null;
  return <section className="vu-open-forms" aria-label="Open forms">
    {songsOpen && <Link to="/s?view=voting">Song submissions are open <strong>Submit a song</strong></Link>}
    {merchOpen && <Link to="/merch">Merch interest is open <strong>Merch form</strong></Link>}
    {forms.map(form => {
      const url = httpsLink(form.url);
      return url && <a key={form.id} href={url} target="_blank" rel="noreferrer">{form.label} <strong>Open form</strong></a>;
    })}
  </section>;
}

export function FormBannerEditor({ token }: { token: string }) {
  const [forms, setForms] = useState<FormBanner[]>([]);
  const [editing, setEditing] = useState<FormBanner | 'new' | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    void readFormBanners(token).then(data => { if (active) setForms(data); })
      .catch(problem => { if (active) setError(problem.message); });
    return () => { active = false; };
  }, [token]);

  async function save(fields: Partial<FormBanner>) {
    setError('');
    setBusy(true);
    try {
      setForms(await readFormBanners(token, fields));
      setEditing(null);
      window.dispatchEvent(new Event('vu:forms-changed'));
    }
    catch (problem) { setError(problem instanceof Error ? problem.message : 'Couldn’t save the form.'); }
    finally { setBusy(false); }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const url = httpsLink(String(fields.get('url')));
    if (!url) { setError('Enter a valid HTTPS link.'); return; }
    void save({ id: record?.id, label: String(fields.get('label')).trim(), url, open: fields.has('open') });
  }

  const record = editing && editing !== 'new' ? editing : undefined;
  return <section className="vu-hub-card">
    <h2>Form banners</h2>
    <p className="vu-hub-note">Open forms show at the top of the hub.</p>
    {error && <p className="vu-hub-error" role="alert">{error}</p>}
    {forms.length > 0 && <ul className="vu-hub-list">
      {forms.map(form => <li key={form.id} className="vu-live-submission">
        <span>{form.label} · {form.open ? 'Open' : 'Closed'}</span>
        <div className="vu-hub-actions">
          <button type="button" className="vu-hub-secondary" disabled={busy} onClick={() => setEditing(form)}>Edit</button>
          <button type="button" className="vu-hub-secondary" disabled={busy} onClick={() => void save({ ...form, open: !form.open })}>
            {form.open ? 'Close banner' : 'Open banner'}
          </button>
        </div>
      </li>)}
    </ul>}
    {editing ? <form className="vu-hub-form vu-live-top" key={record?.id ?? 'new'} onSubmit={submit}>
      <label>Form name<input name="label" defaultValue={record?.label} maxLength={90} required /></label>
      <label>Form link<input name="url" type="url" defaultValue={record?.url} maxLength={1000} required /></label>
      <label className="vu-form-open"><input name="open" type="checkbox" defaultChecked={record?.open ?? true} /> Form is open</label>
      <div className="vu-hub-actions">
        <button className="vu-hub-button" disabled={busy}>Save form</button>
        <button type="button" className="vu-hub-secondary" onClick={() => setEditing(null)}>Cancel</button>
      </div>
    </form> : <button type="button" className="vu-hub-secondary vu-live-top" onClick={() => setEditing('new')}>Add a form</button>}
  </section>;
}
