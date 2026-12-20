import { useState, type FormEvent } from 'react';
import { ArrowUpRight, ChevronDown, Plus } from 'lucide-react';
import { httpsLink, linkPreview, type HubState, type Person, type RunAction } from './api';
import { mergeQuickLinks, type QuickLinkEntry } from './quickLinks';

type Props = {
  hub: HubState; run: RunAction; busy: boolean; resetMember: (id: string) => Promise<boolean>;
  section: 'links' | 'roster';
};

function ResourceForm({ resource, run, busy, close }: Pick<Props, 'run' | 'busy'> & {
  resource?: QuickLinkEntry; close: (saved?: string) => void;
}) {
  const [error, setError] = useState('');
  const [input, setInput] = useState(resource?.url ?? '');
  const url = httpsLink(input);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const label = String(fields.get('label')).trim();
    if (!label) { setError('Enter a link name.'); return; }
    if (!url || url.length > 1000) { setError('Enter a valid HTTPS link up to 1,000 characters.'); return; }
    setError('');
    try {
      const action = resource && !resource.isDefault ? 'editResource' : 'addResource';
      await run(action, {
        id: resource && !resource.isDefault ? resource.id : undefined, label,
        detail: String(fields.get('detail')).trim(), url,
      });
      close(label);
    } catch { /* The hub displays the request error. */ }
  }

  return <form className="vu-hub-form vh-edit" onSubmit={submit}>
    {(resource?.isDefault || resource?.replaces) && <p className="vu-hub-note">
      Keep the original name or URL to replace a default. Changing both adds a separate link.
    </p>}
    <label>Link name<input name="label" autoFocus required maxLength={80} defaultValue={resource?.label} /></label>
    <label>URL<input name="url" type="text" inputMode="url" autoCapitalize="none" autoCorrect="off" spellCheck={false}
      required maxLength={1000} placeholder="https://…" value={input} onChange={event => setInput(event.target.value)} /></label>
    <label>Description (optional)<input name="detail" maxLength={160} defaultValue={resource?.detail} /></label>
    {error && <p role="alert" className="vu-hub-error">{error}</p>}
    <div className="vu-hub-actions">
      <button className="vu-hub-button" disabled={busy}>{resource ? 'Save link' : 'Add link'}</button>
      <button type="button" className="vu-hub-secondary" disabled={busy} onClick={() => close()}>Cancel</button>
      {url && <a className="vu-hub-secondary" href={url} rel="noreferrer" target="_blank">
        Test link <ArrowUpRight size={15} aria-hidden="true" /></a>}
    </div>
  </form>;
}

function ConfirmAction({ label, message, busy, confirm }: { label: string; message: string; busy: boolean; confirm: () => void }) {
  const [asking, setAsking] = useState(false);
  return asking ? <span className="vu-hub-confirm">
    <span>{message}</span>
    <button type="button" className="vu-hub-button" disabled={busy} onClick={() => { setAsking(false); confirm(); }}>{label}</button>
    <button type="button" className="vu-hub-secondary" disabled={busy} onClick={() => setAsking(false)}>Keep as is</button>
  </span> : <button type="button" className="vu-hub-secondary" disabled={busy} onClick={() => setAsking(true)}>{label}</button>;
}

function ResourceList({ hub, run, busy }: Props) {
  const [editing, setEditing] = useState<QuickLinkEntry | 'new' | null>(null);
  const [message, setMessage] = useState('');
  const links = mergeQuickLinks(hub.resources);
  function close(label?: string) {
    setMessage(label ? 'Saved ' + label + '.' : '');
    setEditing(null);
  }
  return <section className="vu-hub-card">
    <div className="vu-hub-section-heading">
      <h2>Quick links</h2>
      {!editing && <button className="vu-hub-button" onClick={() => setEditing('new')} disabled={busy}>
        <Plus size={16} aria-hidden="true" />Add link</button>}
    </div>
    {message && !editing && <p className="vu-hub-note" role="status">{message}</p>}
    {editing === 'new' && <ResourceForm run={run} busy={busy} close={close} />}
    <ul className="vu-hub-list">
      {links.map(resource => <li key={resource.id} className="vu-hub-review-row">
        {editing !== 'new' && editing?.id === resource.id ?
          <ResourceForm resource={resource} run={run} busy={busy} close={close} /> : <>
          <span><strong>{resource.label}</strong><small>{resource.isDefault && 'Default · '}{linkPreview(resource.url)}</small></span>
          <div className="vu-hub-actions">
            <button className="vu-hub-secondary" disabled={busy || !!editing} onClick={() => setEditing(resource)}
              aria-label={'Edit ' + resource.label}>Edit</button>
            {!resource.isDefault && (
              <ConfirmAction label={resource.replaces ? 'Use default' : 'Remove'} busy={busy || !!editing}
                message={resource.replaces ? 'Restore the original ' + resource.replaces + ' link?' : 'Remove ' + resource.label + ' from the Member Hub?'}
                confirm={() => void run('removeResource', { id: resource.id }).then(() => {
                  setMessage(resource.replaces ? 'Restored ' + resource.replaces + '.' : 'Removed ' + resource.label + '.');
                }).catch(() => {})} />
            )}
          </div>
        </>}
      </li>)}
    </ul>
  </section>;
}

function Roster({ hub, run, busy, resetMember }: Props) {
  const [editing, setEditing] = useState<Person | 'new' | null>(null);
  const [message, setMessage] = useState('');
  const [filter, setFilter] = useState('');
  const [access, setAccess] = useState<string>();
  const [scope, setScope] = useState('all');
  const people = hub.people ?? [];
  const filtered = people.filter(person => person.name.toLowerCase().includes(filter.trim().toLowerCase())
    && (scope === 'all' || (scope === 'officers' ? person.role === 'officer' && person.active : !person.active)));
  const current = editing === 'new' ? null : editing;

  async function saveMember(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const name = String(fields.get('name')).trim();
    const role = fields.get('role') === 'officer' ? 'officer' : 'member';
    if (!name) { setMessage('Enter a name.'); return; }
    try {
      if (current) await run('editMember', { id: current.id, name, role });
      else await run('invite', { name, role });
      setMessage(current ? 'Saved ' + name + '.' : name + ' can set a password.');
      setEditing(null);
      if (!current) { setScope('all'); setFilter(''); }
    } catch { /* The hub displays the request error. */ }
  }

  function editor() {
    return <form className="vu-hub-form vh-edit" onSubmit={saveMember}>
      <div className="vu-hub-fields">
        <label>Member name<input name="name" maxLength={80} autoFocus required defaultValue={current?.name} /></label>
        <label>Access<select name="role" defaultValue={current?.role ?? 'member'}>
          <option value="member">Member</option><option value="officer">Officer</option>
        </select></label>
      </div>
      <div className="vu-hub-actions">
        <button className="vu-hub-button" disabled={busy}>{current ? 'Save member' : 'Add to roster'}</button>
        <button type="button" className="vu-hub-secondary" disabled={busy} onClick={() => setEditing(null)}>Cancel</button>
      </div>
    </form>;
  }

  return <section className="vu-hub-card">
    <div className="vu-hub-section-heading">
      <div><h2>Roster</h2><p className="vu-hub-note">{people.filter(p => p.active).length} active</p></div>
      {!editing && <button className="vu-hub-button" disabled={busy} onClick={() => { setAccess(undefined); setEditing('new'); setMessage(''); }}>
        <Plus size={16} aria-hidden="true" /> Add member
      </button>}
    </div>
    {editing === 'new' && editor()}
    <div className="vu-hub-fields">
      <input disabled={!!editing} type="search" placeholder="Search members" aria-label="Search members"
        value={filter} onChange={event => { setAccess(undefined); setFilter(event.target.value); }} />
      <select disabled={!!editing} aria-label="Filter roster" value={scope} onChange={event => { setAccess(undefined); setScope(event.target.value); }}>
        <option value="all">Full roster</option><option value="officers">Active officers</option><option value="off">Access off</option>
      </select>
    </div>
    <p role="status" className="vu-hub-note">{message}</p>
    {!filtered.length && <p className="vu-hub-note">No members match these filters.</p>}
    <ul className="vu-hub-list">
      {filtered.map(person => <li key={person.id} className="vu-hub-review-row">
        {current?.id === person.id ? editor() : <>
          <span><strong>{person.name}</strong><small>{person.id === hub.member.id
            ? 'Roster admin · You' : person.role === 'officer' ? 'Officer' : 'Member'}{!person.active ? ' · Access off' : ''}</small></span>
          {person.id !== hub.member.id && <div className="vu-hub-actions">
            <button className="vu-hub-secondary" type="button" disabled={busy || !!editing}
              onClick={() => { setAccess(undefined); setEditing(person); setMessage(''); }} aria-label={'Edit ' + person.name}>Edit</button>
            <button className="vu-hub-secondary" type="button" aria-expanded={access === person.id}
              aria-label={'Manage access for ' + person.name} disabled={busy || !!editing}
              onClick={() => { setAccess(access === person.id ? undefined : person.id); setMessage(''); }}>
              Access <ChevronDown size={16} aria-hidden="true" />
            </button>
          </div>}
          {access === person.id && person.id !== hub.member.id && (
            <div className="vu-hub-actions vu-access-actions" role="group" aria-label={'Access for ' + person.name}>
            {person.active && <ConfirmAction label="Reset password" message={'Let ' + person.name + ' set a new password?'} busy={busy || !!editing}
              confirm={() => void resetMember(person.id).then(ok => { if (ok) setMessage(person.name + ' can set a new password.'); })} />}
            {!person.active && <ConfirmAction label="Restore access" message={'Restore access for ' + person.name + '?'} busy={busy || !!editing}
              confirm={() => void run('rotate', { id: person.id }).then(() => setMessage('Restored access for ' + person.name + '.')).catch(() => {})} />}
            {person.active && <ConfirmAction label="Turn off access" message={'Turn off access for ' + person.name + '?'} busy={busy || !!editing}
              confirm={() => void run('revoke', { id: person.id }).then(() => setMessage('Turned off access for ' + person.name + '.')).catch(() => {})} />}
            </div>
          )}
        </>}
      </li>)}
    </ul>
  </section>;
}

export function Officers(props: Props) {
  if (props.section === 'links') return <ResourceList {...props} />;
  return props.hub.member.canManageRoster ? <Roster {...props} /> : null;
}
