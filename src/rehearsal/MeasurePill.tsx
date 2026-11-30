import { useState, type CSSProperties } from 'react';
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
  anchored = false,
  anchorStyle,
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
  anchored?: boolean;
  anchorStyle?: CSSProperties;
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
      className={anchored ? 'vu-measure-pill-wrap is-anchored' : 'vu-measure-pill-wrap'}
      style={anchorStyle}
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
              <button type="button" onClick={() => onJumpMeasure(measure)} title={`Play from measure ${measure}`}>
                <Play size={13} fill="currentColor" />
                <span>Play</span>
              </button>
            )}

            <button type="button" aria-pressed={Boolean(flag)} onClick={() => onToggleBookmark(measure, flag?.note)}>
              <Bookmark size={14} fill={flag ? 'currentColor' : 'none'} />
              <span>{flag ? 'Bookmarked' : 'Bookmark'}</span>
            </button>

            <button type="button" onClick={() => { setDraft(flag?.note ?? ''); setEditing(true); setMarkOpen(false); }}>
              <MessageSquarePlus size={14} />
              <span>{flag?.note ? 'Edit note' : 'Note'}</span>
            </button>

            {onStartPinNote && (
              <button type="button" aria-pressed={pinningNote} onClick={onStartPinNote}
                title="Circle or spot a note in the score">
                <Crosshair size={14} />
                <span>{pinningNote ? 'Tap note…' : 'Spot'}</span>
              </button>
            )}

            {directorMode && onSetMdMark && (
              <button type="button" aria-expanded={markOpen} aria-pressed={Boolean(mdMark)}
                onClick={() => setMarkOpen(open => !open)}>
                <Tag size={14} />
                <span>Mark</span>
              </button>
            )}

            <button type="button" onClick={() => onLoop(measure)} title="Loop this measure" aria-label={`Loop measure ${measure}`}>
              <Repeat2 size={14} />
            </button>

            {flag && (
              <button type="button" aria-label="Remove bookmark" onClick={() => onRemoveBookmark(measure)}>
                <Trash2 size={14} />
              </button>
            )}
          </>
        ) : (
          <form className="vu-measure-note-form" onSubmit={event => {
            event.preventDefault();
            onToggleBookmark(measure, draft.trim());
            setEditing(false);
          }}>
            <input type="text" maxLength={60} autoFocus placeholder={`Note for m. ${measure}…`}
              value={draft} onChange={event => setDraft(event.target.value)} />
            <button type="submit" aria-label="Save note"><Check size={14} /></button>
          </form>
        )}

        <button type="button" className="vu-measure-pill-close" aria-label="Dismiss" onClick={onClose}>
          <X size={14} />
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
                Clear
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
