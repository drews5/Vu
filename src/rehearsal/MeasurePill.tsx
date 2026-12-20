import { useState } from 'react';
import { Bookmark, Check, Crosshair, MessageSquarePlus, Play, Repeat2, Tag, Trash2, X } from 'lucide-react';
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
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const [markOpen, setMarkOpen] = useState(false);

  return (
    <div
      className="vu-measure-pill-inner"
      onClick={event => event.stopPropagation()}
      onPointerDown={event => event.stopPropagation()}
      onDoubleClick={event => event.stopPropagation()}
    >
      <div className="vu-measure-pill" role="region" aria-label={`Measure ${measure} actions`}>
        <span className="vu-measure-pill-label">m. {measure}</span>

        {!editing ? (
          <>
            {flag?.note && <span className="vu-measure-pill-note">“{flag.note}”</span>}
            {mdMark && <span className="vu-measure-pill-md">{mdMark.label}{mdMark.note ? ` · ${mdMark.note}` : ''}</span>}

            {isMoving && onJumpMeasure && (
              <button
                type="button"
                className="vu-pill-icon-btn"
                onClick={() => onJumpMeasure(measure)}
                title={`Play from measure ${measure}`}
                aria-label={`Play from measure ${measure}`}
              >
                <Play size={14} fill="currentColor" aria-hidden="true" />
              </button>
            )}

            <button
              type="button"
              className="vu-pill-icon-btn"
              aria-pressed={Boolean(flag)}
              title={flag ? 'Remove bookmark highlight' : 'Bookmark measure'}
              aria-label={flag ? 'Remove bookmark highlight' : 'Bookmark measure'}
              onClick={() => onToggleBookmark(measure, flag?.note)}
            >
              <Bookmark size={14} fill={flag ? 'currentColor' : 'none'} aria-hidden="true" />
            </button>

            <button
              type="button"
              className="vu-pill-icon-btn"
              aria-pressed={Boolean(flag?.note)}
              title={flag?.note ? 'Edit note' : 'Add note'}
              aria-label={flag?.note ? 'Edit note' : 'Add note'}
              onClick={() => { setDraft(flag?.note ?? ''); setEditing(true); setMarkOpen(false); }}
            >
              <MessageSquarePlus size={14} aria-hidden="true" />
            </button>

            {onStartPinNote && (
              <button
                type="button"
                className="vu-pill-icon-btn"
                aria-pressed={pinningNote}
                onClick={onStartPinNote}
                title={pinningNote ? 'Tap a note on the score to circle it' : 'Spot / circle a note'}
                aria-label={pinningNote ? 'Cancel spot mode' : 'Spot a note'}
              >
                <Crosshair size={14} aria-hidden="true" />
              </button>
            )}

            {directorMode && onSetMdMark && (
              <button
                type="button"
                className="vu-pill-icon-btn"
                aria-expanded={markOpen}
                aria-pressed={Boolean(mdMark)}
                title="Add dynamic or expression mark"
                aria-label="Add dynamic or expression mark"
                onClick={() => setMarkOpen(open => !open)}
              >
                <Tag size={14} aria-hidden="true" />
              </button>
            )}

            <button
              type="button"
              className="vu-pill-icon-btn"
              onClick={() => onLoop(measure)}
              title={`Start loop from m. ${measure}`}
              aria-label={`Start loop from measure ${measure}`}
            >
              <Repeat2 size={14} aria-hidden="true" />
            </button>

            {flag && (
              <button
                type="button"
                className="vu-pill-icon-btn"
                title="Delete bookmark"
                aria-label="Remove bookmark"
                onClick={() => onRemoveBookmark(measure)}
              >
                <Trash2 size={14} aria-hidden="true" />
              </button>
            )}
          </>
        ) : (
          <form className="vu-measure-note-form" onSubmit={event => {
            event.preventDefault();
            // The bookmark callback is also the remove toggle for equal notes.
            // Submitting an unchanged draft should simply close the editor.
            const text = draft.trim();
            if (text !== (flag?.note ?? '')) onToggleBookmark(measure, text);
            setEditing(false);
          }}>
            <input type="text" aria-label="Measure note" maxLength={60} autoFocus placeholder={`Note for m. ${measure}…`}
              value={draft} onChange={event => setDraft(event.target.value)} />
            <button type="submit" className="vu-pill-icon-btn" aria-label="Save note" title="Save note">
              <Check size={14} aria-hidden="true" />
            </button>
          </form>
        )}

        <button type="button" className="vu-measure-pill-close" aria-label="Dismiss" title="Dismiss" onClick={onClose}>
          <X size={14} aria-hidden="true" />
        </button>
      </div>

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
                }}
              >
                {opt.short}
              </button>
            ))}
            {mdMark && onRemoveMdMark && (
              <button type="button" className="is-clear" onClick={() => { onRemoveMdMark(measure); setMarkOpen(false); }}>
                ×
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
