import { useRef, useState } from 'react';
import { Repeat2, Trash2, X } from 'lucide-react';
import type { ProblemMeasureStat } from '../memberHub/api';
import { UsageStatsCard } from '../memberHub/UsageStatsCard';
import './director.css';
import type { Song } from './catalog';
import {
  MD_MARK_OPTIONS, QUICK_CALLOUTS,
  type DynamicKind, type MdRecapEntry, type MeasureDynamicMark,
} from './director';

export function DirectorPanel({
  songTitle,
  allSongs = [],
  measure,
  chartTempo,
  leaderRole,
  broadcasting,
  listenerCount,
  onToggleBroadcast,
  heatmapOn,
  onToggleHeatmap,
  problemMeasures,
  heatmapMemberCount,
  isRecommended,
  onToggleRecommended,
  canViewUsageStats = false,
  usageToken,
  usageMemberId,
  usageMemberName,
  personalUsageRaw,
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
  onLoopMeasure,
  onApplyTapSpeed,
  onClose,
}: {
  songTitle: string;
  allSongs?: Song[];
  measure: number;
  chartTempo: number;
  leaderRole: string;
  broadcasting: boolean;
  listenerCount: number;
  onToggleBroadcast: () => void;
  heatmapOn: boolean;
  onToggleHeatmap: () => void;
  problemMeasures: ProblemMeasureStat[];
  heatmapMemberCount: number;
  isRecommended?: boolean;
  onToggleRecommended?: () => void;
  canViewUsageStats?: boolean;
  usageToken?: string;
  usageMemberId?: string;
  usageMemberName?: string;
  personalUsageRaw?: unknown;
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
  onLoopMeasure?: (measure: number) => void;
  onApplyTapSpeed: (ratio: number) => void;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<'live' | 'heatmap' | 'notes' | 'usage'>('live');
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
        <button type="button" className="vu-icon" aria-label="Close director tools" onClick={onClose}>
          <X size={18} />
        </button>
      </div>

      <div className="vu-director-tabs" role="group" aria-label="Director tools">
        <button type="button" aria-pressed={tab === 'live'} onClick={() => setTab('live')}>
          Cues
        </button>
        <button type="button" aria-pressed={tab === 'heatmap'} onClick={() => setTab('heatmap')}>
          Flags
        </button>
        <button type="button" aria-pressed={tab === 'notes'} onClick={() => setTab('notes')}>
          Notes
        </button>
        {canViewUsageStats && usageToken && (
          <button type="button" aria-pressed={tab === 'usage'} onClick={() => setTab('usage')}>
            Stats
          </button>
        )}
      </div>

      {tab === 'live' ? (
        <div className="vu-director-section">
          <div className="vu-director-sync-card">
            <div className="vu-director-sync-info">
              <strong>{broadcasting ? 'Sharing playback' : 'Share playback'}</strong>
              <small>
                {listenerCount} {listenerCount === 1 ? 'singer' : 'singers'} connected
              </small>
            </div>
            <button
              type="button"
              className={broadcasting ? 'vu-director-live-btn is-on' : 'vu-director-live-btn'}
              aria-pressed={broadcasting}
              onClick={onToggleBroadcast}
            >
              {broadcasting ? 'Stop' : 'Go live'}
            </button>
          </div>
          <div className="vu-director-row-head">
            <span className="vu-popover-label">Send a cue</span>
            <label className="vu-director-check">
              <input type="checkbox" checked={stampOnCallout} onChange={e => setStampOnCallout(e.target.checked)} />
              <span>Mark m. {measure}</span>
            </label>
          </div>

          <div className="vu-director-callouts">
            {QUICK_CALLOUTS.map(cue => (
              <button
                key={cue.kind === 'breath' ? 'Breath' : cue.label}
                type="button"
                className="vu-director-cue-btn"
                onClick={() => onSendCallout(cue.text, cue.kind, stampOnCallout)}
              >
                {cue.kind === 'breath' ? 'Breath' : cue.label}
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
              aria-label="Custom cue" placeholder="Custom cue"
              value={calloutText}
              onChange={e => setCalloutText(e.target.value)}
            />
            <button type="submit" className="vu-primary" disabled={!calloutText.trim()}>Send</button>
          </form>

          <details className="vu-director-subbox">
            <summary>Add a marking at m. {measure}</summary>
            <div className="vu-director-stamp-row">
              {MD_MARK_OPTIONS.map(opt => (
                <button
                  key={opt.kind}
                  type="button"
                  title={opt.label}
                  onClick={() => onStampMark(measure, opt.kind, opt.short)}
                >
                  {opt.kind === 'breath' ? 'Breath' : opt.short}
                </button>
              ))}
            </div>
          </details>
          <details className="vu-director-subbox">
            <summary>Tap tempo</summary>
            <div className="vu-director-tap-row">
              <button type="button" className="vu-outline" onClick={recordTap}>
                Tap beat
              </button>
              {tapRatio && (
                <button type="button" className="vu-outline" onClick={() => onApplyTapSpeed(tapRatio)}>
                  Use {tapRatio}× ({tapBpm} BPM)
                </button>
              )}
            </div>
          </details>
        </div>
      ) : tab === 'heatmap' ? (
        <div className="vu-director-section">
          <div className="vu-director-row-head">
            <label className="vu-director-check">
              <input type="checkbox" checked={heatmapOn} onChange={onToggleHeatmap} />
              Highlight on score
            </label>
            {heatmapMemberCount > 0 && (
              <small className="vu-director-meta">{heatmapMemberCount} {heatmapMemberCount === 1 ? 'member' : 'members'}</small>
            )}
          </div>
          {problemMeasures.length > 0 ? (
            <div className="vu-director-marks-list">
              {problemMeasures.map(item => (
                <div key={item.measure} className="vu-director-mark-item">
                  <button type="button" onClick={() => { onJumpMeasure(item.measure); onClose(); }}>
                    <strong>m. {item.measure}</strong>
                    <span>
                      {[
                        item.flags > 0 ? `${item.flags} ${item.flags === 1 ? 'flag' : 'flags'}` : '',
                        item.circles > 0 ? `${item.circles} ${item.circles === 1 ? 'spot' : 'spots'}` : '',
                      ].filter(Boolean).join(' · ')}
                    </span>
                  </button>
                  {onLoopMeasure && (
                    <button
                      type="button"
                      title={`Loop measure ${item.measure}`}
                      aria-label={`Loop measure ${item.measure}`}
                      onClick={() => { onLoopMeasure(item.measure); onClose(); }}
                    >
                      <Repeat2 size={16} />
                    </button>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <p className="vu-director-empty">No flags or spots marked on this song yet.</p>
          )}
        </div>
      ) : tab === 'usage' && canViewUsageStats && usageToken ? (
        <UsageStatsCard
          compact
          token={usageToken}
          songs={allSongs}
          memberId={usageMemberId || ''}
          memberName={usageMemberName || 'Director'}
          personalUsageRaw={personalUsageRaw}
        />
      ) : (
        <div className="vu-director-section">
          {onToggleRecommended && (
            <label className="vu-director-check">
              <input type="checkbox" checked={Boolean(isRecommended)} onChange={onToggleRecommended} />
              Recommend in Member Hub
            </label>
          )}
          <div className="vu-director-subbox">
            <div className="vu-director-row-head">
              <span className="vu-popover-label">Song notes</span>
              {noteSaved && <span className="vu-director-saved">Saved</span>}
            </div>
            <textarea
              rows={2}
              maxLength={600}
              aria-label="Song notes" placeholder="Dynamics, breaths or cues"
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
              Save notes
            </button>
          </div>

          {mdMarks.length > 0 && (
            <div className="vu-director-subbox">
              <span className="vu-popover-label">Marked dynamics ({mdMarks.length})</span>
              <div className="vu-director-marks-list">
                {mdMarks.map(mark => (
                  <div key={mark.measure} className="vu-director-mark-item">
                    <button type="button" onClick={() => { onJumpMeasure(mark.measure); onClose(); }}>
                      <strong>m. {mark.measure}</strong>
                      <span>{mark.label}{mark.note ? ` · ${mark.note}` : ''}</span>
                    </button>
                    <button type="button" aria-label={`Remove mark at measure ${mark.measure}`} onClick={() => onRemoveMark(mark.measure)}>
                      <Trash2 size={16} />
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
                aria-label="Rehearsal recap" placeholder="What to practice next"
                value={recapDraft}
                onChange={e => setRecapDraft(e.target.value)}
              />
              <div className="vu-director-recap-actions">
                <button type="submit" className="vu-primary" disabled={!recapDraft.trim()}>Save recap</button>
                {hasScheduleAccess && onPostRecapToSchedule && recaps[0] && (
                  <button
                    type="button"
                    className="vu-outline"
                    onClick={async () => {
                      const ok = await onPostRecapToSchedule(`${songTitle}: ${recaps[0].text}`);
                      setScheduleStatus(ok ? 'Added to next rehearsal.' : 'Could not update schedule.');
                    }}
                  >
                    Post latest to schedule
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
                      <Trash2 size={16} />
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
