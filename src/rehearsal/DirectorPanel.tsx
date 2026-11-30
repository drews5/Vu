import { useRef, useState } from 'react';
import {
  Activity, BarChart3, CalendarCheck2, Check, FileText, Flame, Radio,
  Repeat2, Send, Star, Trash2, Users, X,
} from 'lucide-react';
import type { ProblemMeasureStat } from '../memberHub/api';
import { UsageStatsCard } from '../memberHub/UsageStatsCard';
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

      <div className="vu-director-quick-row">
        <button
          type="button"
          className={heatmapOn ? 'vu-director-pill is-hot' : 'vu-director-pill'}
          aria-pressed={heatmapOn}
          onClick={onToggleHeatmap}
        >
          <Flame size={13} />
          <span>{heatmapOn ? 'Heatmap on' : 'Problem heatmap'}</span>
        </button>
        {onToggleRecommended && (
          <button
            type="button"
            className={isRecommended ? 'vu-director-pill is-picked' : 'vu-director-pill'}
            aria-pressed={Boolean(isRecommended)}
            onClick={onToggleRecommended}
          >
            <Star size={13} fill={isRecommended ? 'currentColor' : 'none'} />
            <span>{isRecommended ? 'Member Hub pick' : 'Set as Member Hub pick'}</span>
          </button>
        )}
      </div>

      <div className="vu-mix-segmented vu-director-tabs" role="tablist">
        <button type="button" role="tab" aria-selected={tab === 'live'} onClick={() => setTab('live')}>
          <Radio size={13} /> Cues
        </button>
        <button type="button" role="tab" aria-selected={tab === 'heatmap'} onClick={() => setTab('heatmap')}>
          <Flame size={13} /> Hotspots{problemMeasures.length ? ` (${problemMeasures.length})` : ''}
        </button>
        <button type="button" role="tab" aria-selected={tab === 'notes'} onClick={() => setTab('notes')}>
          <FileText size={13} /> Notes
        </button>
        {canViewUsageStats && usageToken && (
          <button type="button" role="tab" aria-selected={tab === 'usage'} onClick={() => setTab('usage')}>
            <BarChart3 size={13} /> Stats
          </button>
        )}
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
      ) : tab === 'heatmap' ? (
        <div className="vu-director-section">
          <div className="vu-director-row-head">
            <span className="vu-popover-label">Most flagged &amp; spotted areas</span>
            {heatmapMemberCount > 0 && (
              <small className="vu-director-meta">{heatmapMemberCount} {heatmapMemberCount === 1 ? 'member' : 'members'}</small>
            )}
          </div>
          {problemMeasures.length > 0 ? (
            <div className="vu-director-marks-list">
              {problemMeasures.slice(0, 14).map(item => (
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
                      <Repeat2 size={12} />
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
          <div className="vu-director-subbox">
            <div className="vu-director-row-head">
              <span className="vu-popover-label">Song MD notes</span>
              {noteSaved && <span className="vu-director-saved"><Check size={12} /> Saved</span>}
            </div>
            <textarea
              rows={2}
              maxLength={600}
              placeholder="Dynamics, breath marks, or cues for singers…"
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
              <Check size={13} /> Save song notes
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
                placeholder="Recap or practice notes for members…"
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
