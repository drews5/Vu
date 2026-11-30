import { useState, type FormEvent, type ReactNode } from 'react';
import { httpsLink, linkPreview, type HubState, type Person, type Resource, type RunAction } from './api';

export const DEFAULT_QUICK_LINKS: Omit<Resource, 'id'>[] = [
  { label: 'Main site', detail: '', url: 'https://www.vocalu.org' },
  { label: 'Vocal U Drive', detail: '', url: 'https://drive.google.com/drive/folders/1whktwFavjbr8B3g6mcBTUxl_olFeNT3x' },
  { label: 'GopherLink', detail: '', url: 'https://gopherlink.umn.edu/organization/vocalu' },
  {
    label: 'Anonymous feedback form',
    detail: '',
    url: 'https://docs.google.com/forms/d/e/1FAIpQLSdAybxoPSKkR7z3fq6JLU3IhciXOwM54ozL5Bg8lh2EwhE2Ww/viewform?usp=sharing&ouid=118017240614601886398',
  },
];

export type QuickLinkEntry = Resource & { isDefault?: boolean };

function normalizeResourceUrl(raw: string): string {
  try {
    const u = new URL(raw);
    return `${u.hostname.replace(/^www\./i, '').toLowerCase()}${u.pathname.replace(/\/+$/, '')}${u.search}`;
  } catch {
    return raw.trim().toLowerCase();
  }
}

export function mergeQuickLinks(resources: Resource[]): QuickLinkEntry[] {
  const seen = new Set(resources.map(r => normalizeResourceUrl(r.url)));
  const missingDefaults: QuickLinkEntry[] = DEFAULT_QUICK_LINKS
    .filter(def => !seen.has(normalizeResourceUrl(def.url)))
    .map((def, index) => ({ ...def, id: `default-${index}`, isDefault: true }));
  return [...missingDefaults, ...resources];
}

function OfficerSection({ title, children }: { title: string; children: ReactNode }) {
  return <section className="vu-hub-card">
    <div className="vu-hub-section-heading"><h2>{title}</h2></div>
    {children}
  </section>;
}

export function ResourceForm({ resource, run, busy, close }: {
  resource?: QuickLinkEntry;
  run: RunAction;
  busy: boolean;
  close: () => void;
}) {
  const [error, setError] = useState('');
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const url = httpsLink(String(fields.get('url')));
    if (!url) { setError('Enter a valid HTTPS link.'); return; }
    setError('');
    try {
      const action = resource && !resource.isDefault ? 'editResource' : 'addResource';
      await run(action, {
        id: resource && !resource.isDefault ? resource.id : undefined,
        label: String(fields.get('label')).trim(),
        detail: '',
        url,
      });
      close();
    } catch { /* The hub displays the request error. */ }
  }

  return <form className="vu-hub-form" onSubmit={submit}>
    <label>Link name<input name="label" required maxLength={80} defaultValue={resource?.label} /></label>
    <label>URL<input name="url" type="text" inputMode="url" required maxLength={1000} placeholder="https://…" defaultValue={resource?.url} /></label>
    {error && <p role="alert" className="vu-hub-error">{error}</p>}
    <div className="vu-hub-actions">
      <button className="vu-hub-button" disabled={busy}>{resource ? 'Save link' : 'Add link'}</button>
      <button type="button" className="vu-hub-secondary" onClick={close}>Cancel</button>
    </div>
  </form>;
}

function ConfirmAction({ label, message, busy, confirm }: { label: string; message: string; busy: boolean; confirm: () => void }) {
  const [asking, setAsking] = useState(false);
  return asking ? <span className="vu-hub-confirm">
    <span>{message}</span>
    <button type="button" className="vu-hub-button" disabled={busy} onClick={() => { setAsking(false); confirm(); }}>{label}</button>
    <button type="button" className="vu-hub-secondary" disabled={busy} onClick={() => setAsking(false)}>Keep as is</button>
  </span> : <button className="vu-hub-secondary" disabled={busy} onClick={() => setAsking(true)}>{label}</button>;
}

export function Officers({ hub, run, busy, resetMember }: {
  hub: HubState; run: RunAction; busy: boolean; resetMember: (id: string) => Promise<boolean>;
}) {
  const [editResource, setEditResource] = useState<QuickLinkEntry | 'new' | null>(null);
  const [editMember, setEditMember] = useState<Person | null>(null);
  const [accessStatus, setAccessStatus] = useState('');
  const quickLinks = mergeQuickLinks(hub.resources);

  async function saveMember(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = new FormData(form);
    const name = String(fields.get('name')).trim();
    const role = fields.get('role') === 'officer' ? 'officer' : 'member';
    try {
      if (editMember) await run('editMember', { id: editMember.id, name, role });
      else await run('invite', { name, role });
      setAccessStatus(editMember ? `Saved changes for ${name}.` : `${name} can set a password.`);
      setEditMember(null);
      form.reset();
    } catch { /* The hub displays the request error. */ }
  }

  return <div className="vu-hub-officers">
    <OfficerSection title="Quick links">
      <ul className="vu-hub-list">
        {quickLinks.map(resource => <li key={resource.id} className="vu-hub-review-row">
          <span><strong>{resource.label}</strong><small>{linkPreview(resource.url)}</small></span>
          <div className="vu-hub-actions">
            <button className="vu-hub-secondary" disabled={busy} onClick={() => setEditResource(resource)} aria-label={`Edit ${resource.label}`}>Edit</button>
            {!resource.isDefault && (
              <ConfirmAction label="Remove" message={`Remove ${resource.label} from the Member Hub?`} busy={busy}
                confirm={() => void run('removeResource', { id: resource.id }).then(() => {
                  if (editResource !== 'new' && editResource?.id === resource.id) setEditResource(null);
                }).catch(() => {})} />
            )}
          </div>
        </li>)}
      </ul>
      {editResource ? <ResourceForm key={editResource === 'new' ? 'new' : editResource.id}
        resource={editResource === 'new' ? undefined : editResource} run={run} busy={busy} close={() => setEditResource(null)} />
        : <button className="vu-hub-secondary" onClick={() => setEditResource('new')} disabled={busy}>Add link</button>}
    </OfficerSection>

    {hub.member.canManageRoster && <OfficerSection title="Roster">
      <form className="vu-hub-form" key={editMember?.id ?? 'new'} onSubmit={saveMember}>
        <div className="vu-hub-fields">
          <label>Member name<input name="name" maxLength={80} required defaultValue={editMember?.name} /></label>
          <label>Access<select name="role" defaultValue={editMember?.role ?? 'member'}>
            <option value="member">Member</option><option value="officer">Officer</option>
          </select></label>
        </div>
        <div className="vu-hub-actions">
          <button className="vu-hub-button" disabled={busy}>{editMember ? 'Save member' : 'Add to roster'}</button>
          {editMember && <button className="vu-hub-secondary" type="button" onClick={() => setEditMember(null)}>Cancel</button>}
        </div>
      </form>
      <p role="status" className="vu-hub-note">{accessStatus}</p>
      <ul className="vu-hub-list">
        {hub.people?.map(person => <li key={person.id} className="vu-hub-review-row">
          <span><strong>{person.name}</strong><small>{person.id === hub.member.id
            ? 'Roster admin · You' : person.role === 'officer' ? 'Officer' : 'Member'}{!person.active ? ' · Access off' : ''}</small></span>
          {person.id !== hub.member.id && <div className="vu-hub-actions">
            <button className="vu-hub-secondary" type="button" disabled={busy} onClick={() => setEditMember(person)} aria-label={`Edit ${person.name}`}>Edit</button>
            {person.active && <ConfirmAction label="Reset password" message={`Let ${person.name} set a new password?`} busy={busy}
              confirm={() => void resetMember(person.id).then(ok => { if (ok) setAccessStatus(`${person.name} can set a new password.`); })} />}
            {!person.active && <ConfirmAction label="Restore access" message={`Restore access for ${person.name}?`} busy={busy}
              confirm={() => void run('rotate', { id: person.id }).then(() => setAccessStatus(`Access restored for ${person.name}.`)).catch(() => {})} />}
            {person.active && <ConfirmAction label="Turn off access" message={`Turn off access for ${person.name}?`} busy={busy}
              confirm={() => void run('revoke', { id: person.id }).catch(() => {})} />}
          </div>}
        </li>)}
      </ul>
    </OfficerSection>}
  </div>;
}
