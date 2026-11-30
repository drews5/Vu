import { useState } from 'react';
import { Bookmark, Check, MessageSquarePlus, Repeat2, Trash2, X } from 'lucide-react';
import type { PracticeBookmark } from './targets';

export function MeasurePill({
  measure, flag, onToggleBookmark, onRemoveBookmark, onLoop, onClose,
}: {
  measure: number;
  flag?: PracticeBookmark;
  onToggleBookmark: (measure: number, note?: string) => void;
  onRemoveBookmark: (measure: number) => void;
  onLoop: (measure: number) => void;
  onClose: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');

  return (
    <div className="vu-measure-pill" role="region" aria-label={`Measure ${measure} actions`}>
      <span className="vu-measure-pill-label">m. {measure}</span>
      {!editing ? (
        <>
          {flag?.note && <span className="vu-measure-pill-note">“{flag.note}”</span>}
          <button type="button" aria-pressed={Boolean(flag)} onClick={() => onToggleBookmark(measure, flag?.note)}>
            <Bookmark size={14} fill={flag ? 'currentColor' : 'none'} />
            <span>{flag ? 'Bookmarked' : 'Bookmark'}</span>
          </button>
          <button type="button" onClick={() => { setDraft(flag?.note ?? ''); setEditing(true); }}>
            <MessageSquarePlus size={14} />
            <span>{flag?.note ? 'Edit note' : 'Add note'}</span>
          </button>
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
  );
}
