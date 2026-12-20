import { useEffect, useId, useRef, useState } from 'react';
import { ChevronDown, CircleUserRound, LogOut, UserCheck } from 'lucide-react';
import '../styles/account-menu.css';

export function AccountMenu({
  name,
  staff,
  detectedPart,
  memberView = false,
  busy = false,
  onToggleMemberView,
  onSignOut,
}: {
  name: string;
  staff: boolean;
  detectedPart?: string;
  memberView?: boolean;
  busy?: boolean;
  onToggleMemberView?: () => void;
  onSignOut: () => void;
}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const fromEnd = useRef(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const items = () => [...menuRef.current?.querySelectorAll<HTMLButtonElement>('.vu-account-item:enabled') ?? []];
    items().at(fromEnd.current ? -1 : 0)?.focus({ preventScroll: true });
    function onPointer(event: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) setOpen(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setOpen(false);
        trigger.current?.focus();
      }
      const choices = items();
      if (!choices.length || !menuRef.current?.contains(event.target as Node)) return;
      const active = choices.indexOf(document.activeElement as HTMLButtonElement);
      let next: number;
      if (event.key === 'ArrowDown') next = (active + 1) % choices.length;
      else if (event.key === 'ArrowUp') next = active <= 0 ? choices.length - 1 : active - 1;
      else if (event.key === 'Home') next = 0;
      else if (event.key === 'End') next = choices.length - 1;
      else return;
      event.preventDefault();
      choices[next].focus();
    }
    window.addEventListener('mousedown', onPointer);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onPointer);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const firstName = name.trim().split(/\s+/)[0] || name;

  return (
    <div className="vu-account-wrap" ref={menuRef}
      onBlur={event => { if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setOpen(false); }}>
      <button
        type="button"
        className="vu-account-pill"
        ref={trigger}
        aria-label={name + ' account menu'}
        aria-controls={open ? id : undefined}
        aria-expanded={open}
        aria-haspopup="menu"
        onClick={() => { fromEnd.current = false; setOpen(v => !v); }}
        onKeyDown={event => {
          if (open || !['ArrowDown', 'ArrowUp'].includes(event.key)) return;
          event.preventDefault();
          fromEnd.current = event.key === 'ArrowUp';
          setOpen(true);
        }}
      >
        <CircleUserRound size={17} aria-hidden="true" />
        <span className="vu-account-name">{firstName}</span>
        {detectedPart && <span className="vu-account-part">{detectedPart}</span>}
        <ChevronDown size={14} aria-hidden="true" />
      </button>
      {open && (
        <div className="vu-account-popover" id={id} role="menu" aria-label="Account">
          <div className="vu-account-info">
            <strong>{name}</strong>
            <span>{staff && !memberView ? 'Officer' : 'Member'}{detectedPart ? ` · ${detectedPart}` : ''}</span>
          </div>
          {staff && onToggleMemberView && (
            <button
              type="button"
              className="vu-account-item"
              role="menuitemcheckbox"
              aria-checked={memberView}
              disabled={busy}
              onClick={() => {
                setOpen(false);
                trigger.current?.focus();
                onToggleMemberView();
              }}
            >
              <UserCheck size={15} aria-hidden="true" />
              <span>{memberView ? 'Exit member preview' : 'Preview as member'}</span>
            </button>
          )}
          <button
            type="button"
            className="vu-account-item is-danger"
            role="menuitem"
            disabled={busy}
            onClick={() => {
              setOpen(false);
              onSignOut();
            }}
          >
            <LogOut size={15} aria-hidden="true" />
            <span>Sign out</span>
          </button>
        </div>
      )}
    </div>
  );
}
