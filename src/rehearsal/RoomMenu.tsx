import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { Menu } from 'lucide-react';
import { Link } from 'react-router-dom';

/** The room's one menu: actions for the open song, then the way out. */
export function RoomMenu({ name, detail, staff, memberView, busy, onToggleMemberView, onSignOut, onOpen, songSlot }: {
  name?: string; detail?: string; staff?: boolean; memberView?: boolean; busy?: boolean;
  onToggleMemberView?: () => void; onSignOut?: () => void; onOpen: () => void;
  /** The player fills this with actions for its song. */
  songSlot: (node: HTMLDivElement | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const host = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const items = () => [...panel.current?.querySelectorAll<HTMLElement>('[role^=menuitem]:not(:disabled)') ?? []];

  useEffect(() => {
    if (!open) return;
    const node = panel.current;
    requestAnimationFrame(() => items()[0]?.focus({ preventScroll: true }));
    const outside = (event: PointerEvent) => { if (!host.current?.contains(event.target as Node)) setOpen(false); };
    // The song's actions are drawn by the player, so React events from them
    // never pass through this component. Listen to the page itself.
    const keys = (event: KeyboardEvent) => {
      if (event.key === 'Tab') { setOpen(false); return; }
      event.stopPropagation();
      if (event.key === 'Escape') { event.preventDefault(); setOpen(false); trigger.current?.focus(); return; }
      if (!['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return;
      event.preventDefault();
      const list = items();
      const index = list.indexOf(event.target as HTMLElement);
      list.at(event.key === 'ArrowDown' ? (index + 1) % list.length : event.key === 'ArrowUp' ? index - 1 : event.key === 'Home' ? 0 : -1)?.focus();
    };
    const chosen = (event: MouseEvent) => {
      // Close after the item's own handler has run. Closing first removes it from the page.
      if ((event.target as Element).closest('[role=menuitem], [role=menuitemcheckbox]')) window.setTimeout(() => setOpen(false));
    };
    document.addEventListener('pointerdown', outside);
    node?.addEventListener('keydown', keys);
    node?.addEventListener('click', chosen);
    return () => {
      document.removeEventListener('pointerdown', outside);
      node?.removeEventListener('keydown', keys);
      node?.removeEventListener('click', chosen);
    };
  }, [open]);

  const show = () => { onOpen(); setOpen(true); };
  return <div className="vu-room-menu" ref={host}>
    <button type="button" className="vu-room-menu-trigger" ref={trigger} aria-label="Menu" aria-expanded={open} aria-haspopup="menu"
      onClick={() => open ? setOpen(false) : show()}
      onKeyDown={(event: ReactKeyboardEvent) => { if (event.key === 'ArrowDown') { event.preventDefault(); show(); } }}>
      <Menu size={20} aria-hidden="true" />
    </button>
    {open && <div className="vu-room-menu-panel" role="menu" aria-label="Practice" ref={panel}>
      <div ref={songSlot} role="presentation" className="vu-room-menu-song" />
      {name ? <>
        <Link to="/s" role="menuitem" tabIndex={-1}>Member Hub</Link>
        <Link to="/s?view=rehearsals" role="menuitem" tabIndex={-1}>Schedule</Link>
        <hr role="separator" />
        <div role="presentation" className="vu-room-member">{name}{detail && <span>{detail}</span>}</div>
        {staff && onToggleMemberView && <button type="button" tabIndex={-1} role="menuitemcheckbox" aria-checked={Boolean(memberView)}
          disabled={busy} onClick={onToggleMemberView}>{memberView ? 'Exit member preview' : 'Preview as member'}</button>}
        {onSignOut && <button type="button" tabIndex={-1} role="menuitem" disabled={busy} onClick={onSignOut}>Sign out</button>}
      </> : <>
        <Link to="/media" role="menuitem" tabIndex={-1}>Vocal U media</Link>
        <Link to="/rehearsal" role="menuitem" tabIndex={-1}>Member practice room</Link>
      </>}
    </div>}
  </div>;
}
