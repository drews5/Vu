import { useRef, useState } from 'react';
import { Bookmark, Check, Crosshair, MessageSquarePlus, Play, Repeat2, Tag, X } from 'lucide-react';
import { MD_MARK_OPTIONS, type DynamicKind, type MeasureDynamicMark } from './director';
import type { PracticeBookmark } from './targets';

export function MeasurePill({
  measure,
  flag,
  mdMark,
  isMoving = false,
  directorMode = false,
  pinningNote = false,
  onStartPinNote,
  onJumpMeasure,
  onToggleBookmark,
  onRemoveBookmark,
  onSetMdMark,
  onRemoveMdMark,
  onLoop,
  onClose,
}: {
  measure: number;
  flag?: PracticeBookmark;
  mdMark?: MeasureDynamicMark;
  isMoving?: boolean;
  directorMode?: boolean;
  pinningNote?: boolean;
  onStartPinNote?: () => void;
  onJumpMeasure?: (measure: number) => void;
  onToggleBookmark: (measure: number, note?: string) => void;
  onRemoveBookmark: (measure: number) => void;
  onSetMdMark?: (measure: number, kind: DynamicKind, label: string, note?: string) => void;
  onRemoveMdMark?: (measure: number) => void;
  onLoop: (measure: number) => void;
  onClose: () => void;
}) {
  const noteButton = useRef<HTMLButtonElement>(null);
  const markButton = useRef<HTMLButtonElement>(null);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const [markOpen, setMarkOpen] = useState(false);

  return (
    <div
      className="vu-measure-pill-inner"
      onKeyDown={event => {
        if (event.key !== 'Escape' || (!editing && !markOpen)) return;
        event.preventDefault();
        event.stopPropagation();
        setEditing(false);
        setMarkOpen(false);
        requestAnimationFrame(() => (editing ? noteButton : markButton).current?.focus());
      }}
      onClick={event => event.stopPropagation()}
      onPointerDown={event => event.stopPropagation()}
      onDoubleClick={event => event.stopPropagation()}
    >
      <div className="vu-measure-pill" role="region" aria-label={`Measure ${measure} actions`}>
        <span className="vu-measure-pill-label">m. {measure}</span>

        {!editing ? (
          <>
            {isMoving && onJumpMeasure && (
              <button
                type="button"
                className="vu-pill-icon-btn"
                onClick={() => onJumpMeasure(measure)}
                title={`Play from measure ${measure}`}
                aria-label={`Play from measure ${measure}`}
              >
                <Play size={18} aria-hidden="true" />
              </button>
            )}

            <button
              type="button"
              className="vu-pill-icon-btn"
              aria-pressed={Boolean(flag)}
              title={flag ? 'Remove bookmark' : 'Bookmark measure'}
              aria-label={flag ? 'Remove bookmark' : 'Bookmark measure'}
              onClick={() => flag ? onRemoveBookmark(measure) : onToggleBookmark(measure)}
            >
              <Bookmark size={18} fill={flag ? 'currentColor' : 'none'} aria-hidden="true" />
            </button>

            <button
              type="button"
              className="vu-pill-icon-btn"
              ref={noteButton}
              aria-pressed={Boolean(flag?.note)}
              title={flag?.note ? 'Edit note' : 'Add note'}
              aria-label={flag?.note ? 'Edit note' : 'Add note'}
              onClick={() => { setDraft(flag?.note ?? ''); setEditing(true); setMarkOpen(false); }}
            >
              <MessageSquarePlus size={18} aria-hidden="true" />
            </button>

            {onStartPinNote && (
              <button
                type="button"
                className="vu-pill-icon-btn"
                aria-pressed={pinningNote}
                onClick={onStartPinNote}
                title={pinningNote ? 'Tap a note on the score to circle it' : 'Circle a note'}
                aria-label={pinningNote ? 'Cancel spot mode' : 'Spot a note'}
              >
                <Crosshair size={18} aria-hidden="true" />
              </button>
            )}

            {directorMode && onSetMdMark && (
              <button
                type="button"
                className="vu-pill-icon-btn"
                ref={markButton}
                aria-expanded={markOpen}
                aria-pressed={Boolean(mdMark)}
                title="Add dynamic or expression mark"
                aria-label="Add dynamic or expression mark"
                onClick={() => setMarkOpen(open => !open)}
              >
                <Tag size={18} aria-hidden="true" />
              </button>
            )}

            <button
              type="button"
              className="vu-pill-icon-btn"
              onClick={() => onLoop(measure)}
              title={`Start loop from m. ${measure}`}
              aria-label={`Start loop from measure ${measure}`}
            >
              <Repeat2 size={18} aria-hidden="true" />
            </button>
          </>
        ) : (
          <form className="vu-measure-note-form" onSubmit={event => {
            event.preventDefault();
            // The bookmark callback is also the remove toggle for equal notes.
            // Submitting an unchanged draft should simply close the editor.
            const text = draft.trim();
            if (text !== (flag?.note ?? '')) onToggleBookmark(measure, text);
            setEditing(false);
            requestAnimationFrame(() => noteButton.current?.focus());
          }}>
            <input type="text" aria-label="Measure note" maxLength={60} autoFocus placeholder={`Note for m. ${measure}…`}
              value={draft} onChange={event => setDraft(event.target.value)} />
            <button type="submit" className="vu-pill-icon-btn" aria-label="Save note" title="Save note">
              <Check size={18} aria-hidden="true" />
            </button>
          </form>
        )}

        <button type="button" className="vu-measure-pill-close" aria-label="Dismiss" title="Dismiss" onClick={onClose}>
          <X size={18} aria-hidden="true" />
        </button>
      </div>

      {!editing && flag?.note && <div className="vu-measure-pill-note">{flag.note}</div>}
      {!editing && mdMark && <div className="vu-measure-pill-md">{mdMark.label}{mdMark.note ? ` · ${mdMark.note}` : ''}</div>}

      {markOpen && directorMode && onSetMdMark && (
        <div className="vu-md-mark-drawer" role="region" aria-label="Add dynamic or expression mark">
          <div className="vu-md-mark-grid">
            {MD_MARK_OPTIONS.map(opt => (
              <button
                key={opt.kind}
                type="button"
                aria-pressed={mdMark?.kind === opt.kind}
                title={opt.label}
                onClick={() => {
                  onSetMdMark(measure, opt.kind, opt.short, mdMark?.note);
                  setMarkOpen(false);
                  markButton.current?.focus();
                }}
              >
                {opt.short}
              </button>
            ))}
            {mdMark && onRemoveMdMark && (
              <button type="button" aria-label="Remove mark" onClick={() => { onRemoveMdMark(measure); setMarkOpen(false); markButton.current?.focus(); }}>
                <X size={18} aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
