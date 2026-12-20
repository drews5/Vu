import { useState, useSyncExternalStore } from 'react';
import { Link } from 'react-router-dom';
import { usePracticeSettings } from './settings';
import type { SyncIssue } from './practiceSync';
import './practice-sync.css';

const messages: Record<Exclude<SyncIssue, ''>, string> = {
  offline: 'Offline. Edits will sync when you reconnect.',
  retry: 'Changes saved on this device. Sync paused.',
  auth: 'Sign in again to sync your changes.',
  storage: 'Device storage unavailable. Keep this tab open while saving.',
  rejected: 'Some changes are only on this device.',
  large: 'Some edits are too large to sync. They’re saved on this device.',
  fallback: 'Using settings from this device.',
  saving: 'Syncing practice settings…',
};
const subscribeNone = () => () => {};
const empty = (): SyncIssue => '';

export function PracticeSyncStatus() {
  const { sync } = usePracticeSettings();
  const issue = useSyncExternalStore(sync?.subscribe ?? subscribeNone, sync?.status ?? empty, empty);
  const [retrying, setRetrying] = useState(false);
  if (!issue || !sync) return null;
  return (
    <div className="vu-sync-notice" role="status" data-sync={issue}>
      <span>{messages[issue]}</span>
      {issue === 'auth' ? <Link to="/s">Sign in</Link>
        : issue !== 'offline' && issue !== 'large' && issue !== 'saving' && (
          <button type="button" disabled={retrying} onClick={() => {
            setRetrying(true);
            void sync.retry().finally(() => setRetrying(false));
          }}>{retrying ? 'Retrying…' : 'Retry'}</button>
        )}
    </div>
  );
}
