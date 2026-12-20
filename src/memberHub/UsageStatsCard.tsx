import { useEffect, useMemo, useState } from 'react';
import './usage-stats.css';
import { readUsageReport, type UsageReport } from './api';
import type { Song } from '../rehearsal/catalog';
import { buildLocalFallbackUsageReport, formatDurationCompact } from '../rehearsal/usage';

export function UsageStatsCard({
  token,
  songs,
  memberId,
  memberName,
  personalUsageRaw,
  compact = false,
}: {
  token: string;
  songs: Song[];
  memberId: string;
  memberName: string;
  personalUsageRaw?: unknown;
  compact?: boolean;
}) {
  const [report, setReport] = useState<UsageReport | null>(null);
  const [tab, setTab] = useState<'songs' | 'members'>('songs');

  const [unavailable, setUnavailable] = useState(false);
  useEffect(() => {
    if (!token) return;
    let active = true;
    let loading = false;
    const load = async () => {
      if (loading || document.hidden || !navigator.onLine) return;
      loading = true;
      try {
        const result = await readUsageReport(token);
        if (active) { setReport(result); setUnavailable(false); }
      } catch {
        if (active) setUnavailable(true);
      } finally { loading = false; }
    };
    void load();
    const timer = window.setInterval(load, 60000);
    document.addEventListener('visibilitychange', load);
    window.addEventListener('online', load);
    return () => {
      active = false;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', load);
      window.removeEventListener('online', load);
    };
  }, [token]);

  const songTitles = useMemo(() => {
    const map = new Map<string, string>();
    for (const s of songs) map.set(s.id, s.title);
    return map;
  }, [songs]);

  if (!report && !unavailable && navigator.onLine) {
    return <p className="vu-hub-note" role="status">Getting practice totals…</p>;
  }
  const data = report ?? buildLocalFallbackUsageReport(memberId, memberName, personalUsageRaw);
  const practicedMembers = data.byMember.filter(m => m.totalSeconds > 0 || m.sessions > 0);
  const inactiveCount = Math.max(0, data.byMember.length - practicedMembers.length);

  return (
    <section className={compact ? 'vu-usage-panel is-compact' : 'vu-hub-card vu-usage-card'} aria-label="Practice usage stats">
      <div className="vu-hub-card-head">
        {!compact && <h2>Practice time</h2>}
        <div className="vu-usage-tabs" role="group" aria-label="Usage breakdown">
          <button type="button" aria-pressed={tab === 'songs'} onClick={() => setTab('songs')}>By song</button>
          <button type="button" aria-pressed={tab === 'members'} onClick={() => setTab('members')}>By member</button>
        </div>
      </div>

      {(unavailable || !report) && <p role="status">{report ? 'Showing the last available report.' : 'Group stats unavailable. Showing your practice on this account.'}</p>}
      <div className="vu-usage-kpis">
        <div className="vu-usage-kpi">
          <span>Total time</span>
          <strong>{formatDurationCompact(data.totalSeconds)}</strong>
        </div>
        <div className="vu-usage-kpi">
          <span>Active this week</span>
          <strong>{data.activeThisWeek} / {data.byMember.length || data.activeMembers}</strong>
        </div>
        <div className="vu-usage-kpi">
          <span>Sessions</span>
          <strong>{data.totalSessions}</strong>
        </div>
        <div className="vu-usage-kpi">
          <span>With audio</span>
          <strong>
            {data.totalSeconds > 0
              ? `${Math.round((data.audioSeconds / data.totalSeconds) * 100)}%`
              : '–'}
          </strong>
        </div>
      </div>

      {tab === 'songs' ? (
        data.bySong.length > 0 ? (
          <ul className="vu-usage-list">
            {data.bySong.slice(0, compact ? 6 : undefined).map(item => (
              <li key={item.songId}>
                <div>
                  <strong>{songTitles.get(item.songId) ?? 'Removed song'}</strong>
                  <span>
                    {item.sessions} {item.sessions === 1 ? 'session' : 'sessions'} · {item.memberCount} {item.memberCount === 1 ? 'member' : 'members'}
                    {item.scrollSeconds > 0 ? ` · ${formatDurationCompact(item.scrollSeconds)} silent` : ''}
                  </span>
                </div>
                <strong>{formatDurationCompact(item.totalSeconds)}</strong>
              </li>
            ))}
          </ul>
        ) : (
          <p className="vu-hub-note">No rehearsal sessions logged yet.</p>
        )
      ) : (
        data.byMember.length > 0 ? (
          <ul className="vu-usage-list">
            {data.byMember.slice(0, compact ? 8 : undefined).map(person => (
              <li key={person.memberId}>
                <div>
                  <strong>{person.memberName}</strong>
                  <span>
                    {[
                      person.lastPart,
                      person.lastSongId ? songTitles.get(person.lastSongId) : null,
                      person.sessions > 0 ? `${person.sessions} ${person.sessions === 1 ? 'session' : 'sessions'}` : 'No sessions',
                    ].filter(Boolean).join(' · ')}
                  </span>
                </div>
                <strong>{formatDurationCompact(person.totalSeconds)}</strong>
              </li>
            ))}
            {compact && inactiveCount > 0 && (
              <li className="vu-usage-footnote">
                {practicedMembers.length} active, {inactiveCount} with no sessions
              </li>
            )}
          </ul>
        ) : (
          <p className="vu-hub-note">No member stats recorded yet.</p>
        )
      )}
    </section>
  );
}
