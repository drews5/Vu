import { useRef, useState } from 'react';
import {
  Activity, CalendarCheck2, Check, FileText, Radio, Send, Sparkles, Trash2, Users, X,
} from 'lucide-react';
import {
  MD_MARK_OPTIONS, QUICK_CALLOUTS,
  type DynamicKind, type MdRecapEntry, type MeasureDynamicMark,
} from './director';

export function DirectorPanel({
  songTitle,
  measure,
  chartTempo,
  leaderRole,
  broadcasting,
  listenerCount,
  onToggleBroadcast,
  mdMarks,
  songNote,
  recaps,
  hasScheduleAccess,
  onSendCallout,
  onStampMark,
  onRemoveMark,
  onSaveSongNote,
  onAddRecap,
  onRemoveRecap,
  onPostRecapToSchedule,
  onJumpMeasure,
  onApplyTapSpeed,
  onClose,
}: {
  songTitle: string;
  measure: number;
  chartTempo: number;
  leaderRole: string;
  broadcasting: boolean;
  listenerCount: number;
  onToggleBroadcast: () => void;
  mdMarks: MeasureDynamicMark[];
  songNote: string;
  recaps: MdRecapEntry[];
  hasScheduleAccess: boolean;
  onSendCallout: (text: string, kind?: DynamicKind, stampToMeasure?: boolean) => void;
  onStampMark: (measure: number, kind: DynamicKind, label: string, note?: string) => void;
  onRemoveMark: (measure: number) => void;
  onSaveSongNote: (note: string) => void;
  onAddRecap: (text: string) => void;
  onRemoveRecap: (id: string) => void;
  onPostRecapToSchedule?: (text: string) => Promise<boolean>;
  onJumpMeasure: (measure: number) => void;
  onApplyTapSpeed: (ratio: number) => void;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<'live' | 'notes'>('live');
  const [calloutText, setCalloutText] = useState('');
  const [stampOnCallout, setStampOnCallout] = useState(true);
  const [noteDraft, setNoteDraft] = useState(songNote);
  const [noteSaved, setNoteSaved] = useState(false);
  const [recapDraft, setRecapDraft] = useState('');
  const [scheduleStatus, setScheduleStatus] = useState('');
  const [tapBpm, setTapBpm] = useState<number>();
  const tapTimes = useRef<number[]>([]);

  function recordTap() {
    const now = performance.now();
    const recent = tapTimes.current.filter(t => now - t < 2400);
    recent.push(now);
    tapTimes.current = recent.slice(-8);
    if (recent.length >= 2) {
      const diffs: number[] = [];
      for (let i = 1; i < recent.length; i++) diffs.push(recent[i] - recent[i - 1]);
      const avgMs = diffs.reduce((sum, d) => sum + d, 0) / diffs.length;
      const bpm = Math.round(60000 / avgMs);
      if (bpm >= 40 && bpm <= 220) setTapBpm(bpm);
    }
  }

  const tapRatio = tapBpm && chartTempo > 0
    ? Math.max(0.55, Math.min(1.4, Math.round((tapBpm / chartTempo) * 20) / 20))
    : undefined;

  return (
    <div className="vu-popover vu-director-popover" role="dialog" aria-label="Music Director tools">
      <div className="vu-director-head">
        <div>
          <strong>{leaderRole}</strong>
          <span>{songTitle} · m. {measure}</span>
        </div>
        <button type="button" className="vu-icon-btn" aria-label="Close director tools" onClick={onClose}>
          <X size={15} />
        </button>
      </div>

      <div className="vu-director-sync-card">
        <div className="vu-director-sync-info">
          <Radio size={15} className={broadcasting ? 'is-live' : undefined} />
          <div>
            <strong>{broadcasting ? 'Live sync active' : 'Choir sync off'}</strong>
            <small>
              <Users size={11} /> {listenerCount} {listenerCount === 1 ? 'singer' : 'singers'} connected
            </small>
          </div>
        </div>
        <button
          type="button"
          className={broadcasting ? 'vu-director-live-btn is-on' : 'vu-director-live-btn'}
          aria-pressed={broadcasting}
          onClick={onToggleBroadcast}
        >
          {broadcasting ? 'Stop live' : 'Go live'}
        </button>
      </div>

      <div className="vu-mix-segmented vu-director-tabs" role="tablist">
        <button type="button" role="tab" aria-selected={tab === 'live'} onClick={() => setTab('live')}>
          <Sparkles size={13} /> Callouts &amp; Tempo
        </button>
        <button type="button" role="tab" aria-selected={tab === 'notes'} onClick={() => setTab('notes')}>
          <FileText size={13} /> Notes &amp; Recap
        </button>
      </div>

      {tab === 'live' ? (
        <div className="vu-director-section">
          <div className="vu-director-row-head">
            <span className="vu-popover-label">Call out dynamics &amp; cues</span>
            <label className="vu-director-check">
              <input type="checkbox" checked={stampOnCallout} onChange={e => setStampOnCallout(e.target.checked)} />
              <span>Stamp m. {measure}</span>
            </label>
          </div>

          <div className="vu-director-callouts">
            {QUICK_CALLOUTS.map(cue => (
              <button
                key={cue.label}
                type="button"
                className="vu-director-cue-btn"
                onClick={() => onSendCallout(cue.text, cue.kind, stampOnCallout)}
              >
                {cue.label}
              </button>
            ))}
          </div>

          <form className="vu-director-form-row" onSubmit={event => {
            event.preventDefault();
            const text = calloutText.trim();
            if (!text) return;
            onSendCallout(text, 'note', stampOnCallout);
            setCalloutText('');
          }}>
            <input
              type="text"
              maxLength={90}
              placeholder={`Custom cue at m. ${measure}…`}
              value={calloutText}
              onChange={e => setCalloutText(e.target.value)}
            />
            <button type="submit" className="vu-primary" aria-label="Send callout"><Send size={13} /></button>
          </form>

          <div className="vu-director-subbox">
            <div className="vu-director-row-head">
              <span className="vu-popover-label">Quick stamp on m. {measure}</span>
            </div>
            <div className="vu-director-stamp-row">
              {MD_MARK_OPTIONS.map(opt => (
                <button
                  key={opt.kind}
                  type="button"
                  title={opt.label}
                  onClick={() => onStampMark(measure, opt.kind, opt.short)}
                >
                  {opt.short}
                </button>
              ))}
            </div>
          </div>

          <div className="vu-director-subbox">
            <div className="vu-director-row-head">
              <span className="vu-popover-label">Tap live tempo</span>
              {tapBpm && <strong>{tapBpm} BPM</strong>}
            </div>
            <div className="vu-director-tap-row">
              <button type="button" className="vu-outline" onClick={recordTap}>
                <Activity size={14} /> Tap beat
              </button>
              {tapRatio && (
                <button type="button" className="vu-outline" onClick={() => onApplyTapSpeed(tapRatio)}>
                  Use {tapRatio}× ({tapBpm} BPM)
                </button>
              )}
            </div>
          </div>
        </div>
      ) : (
        <div className="vu-director-section">
          <div className="vu-director-subbox">
            <div className="vu-director-row-head">
              <span className="vu-popover-label">Song MD notes</span>
              {noteSaved && <span className="vu-director-saved"><Check size={12} /> Saved</span>}
            </div>
            <textarea
              rows={2}
              maxLength={600}
              placeholder="Pinned dynamics, vowel/breath notes, or octave cues for singers…"
              value={noteDraft}
              onChange={e => { setNoteDraft(e.target.value); setNoteSaved(false); }}
            />
            <button
              type="button"
              className="vu-outline vu-director-save-btn"
              onClick={() => {
                onSaveSongNote(noteDraft.trim());
                setNoteSaved(true);
              }}
            >
              <Check size={13} /> Save &amp; share song notes
            </button>
          </div>

          {mdMarks.length > 0 && (
            <div className="vu-director-subbox">
              <span className="vu-popover-label">Marked dynamics ({mdMarks.length})</span>
              <div className="vu-director-marks-list">
                {mdMarks.map(mark => (
                  <div key={mark.measure} className="vu-director-mark-item">
                    <button type="button" onClick={() => onJumpMeasure(mark.measure)}>
                      <strong>m. {mark.measure}</strong>
                      <span>{mark.label}{mark.note ? ` · ${mark.note}` : ''}</span>
                    </button>
                    <button type="button" aria-label={`Remove mark at measure ${mark.measure}`} onClick={() => onRemoveMark(mark.measure)}>
                      <Trash2 size={12} />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="vu-director-subbox">
            <span className="vu-popover-label">Rehearsal recap</span>
            <form className="vu-director-recap-form" onSubmit={event => {
              event.preventDefault();
              const text = recapDraft.trim();
              if (!text) return;
              onAddRecap(text);
              setRecapDraft('');
              setScheduleStatus('');
            }}>
              <textarea
                rows={2}
                maxLength={500}
                placeholder="Write quick recap or homework for members…"
                value={recapDraft}
                onChange={e => setRecapDraft(e.target.value)}
              />
              <div className="vu-director-recap-actions">
                <button type="submit" className="vu-primary">Save recap</button>
                {hasScheduleAccess && onPostRecapToSchedule && recaps[0] && (
                  <button
                    type="button"
                    className="vu-outline"
                    onClick={async () => {
                      const ok = await onPostRecapToSchedule(`${songTitle}: ${recaps[0].text}`);
                      setScheduleStatus(ok ? 'Added to next rehearsal.' : 'Could not update schedule.');
                    }}
                  >
                    <CalendarCheck2 size={13} /> Post latest to schedule
                  </button>
                )}
              </div>
              {scheduleStatus && <small className="vu-director-saved">{scheduleStatus}</small>}
            </form>

            {recaps.length > 0 && (
              <div className="vu-director-recap-list">
                {recaps.slice(0, 4).map(entry => (
                  <div key={entry.id} className="vu-director-recap-item">
                    <div>
                      <p>{entry.text}</p>
                      <small>{entry.author} · {new Date(entry.createdAt).toLocaleDateString([], { month: 'short', day: 'numeric' })}</small>
                    </div>
                    <button type="button" aria-label="Delete recap" onClick={() => onRemoveRecap(entry.id)}>
                      <Trash2 size={12} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
