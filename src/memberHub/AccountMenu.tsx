import { useEffect, useRef, useState } from 'react';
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
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function onPointer(event: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) setOpen(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape') setOpen(false);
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
    <div className="vu-account-wrap" ref={menuRef}>
      <button
        type="button"
        className="vu-account-pill"
        aria-expanded={open}
        aria-haspopup="menu"
        onClick={() => setOpen(v => !v)}
      >
        <CircleUserRound size={17} aria-hidden="true" />
        <span className="vu-account-name">{firstName}</span>
        {detectedPart && <span className="vu-account-part">{detectedPart}</span>}
        <ChevronDown size={14} aria-hidden="true" />
      </button>
      {open && (
        <div className="vu-account-popover" role="menu">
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
