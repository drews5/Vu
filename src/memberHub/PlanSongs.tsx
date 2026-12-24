import type { ReactNode } from 'react';
import { Repeat2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import type { Song } from '../rehearsal/catalog';
import { targetPracticeUrl, type RehearsalTargetItem } from '../rehearsal/targets';
import './plan-songs.css';

/** The songs on a rehearsal's plan. A listed passage is there to be drilled, so it opens looping. */
export function PlanSongs({ targets, rating, only }: {
  targets: RehearsalTargetItem[]; rating?: (song: Song) => ReactNode;
  /** The director's own wording, when it already describes the only song. */
  only?: string;
}) {
  return <ol className="vh-plan" aria-label="Songs for this rehearsal">
    {targets.map((target, index) => <li key={target.id}>
      <Link to={targetPracticeUrl(target, Boolean(target.startMeasure))}>
        <strong>{only || target.songLabel}</strong>
        {!only && <small>{target.startMeasure ? <><Repeat2 size={14} aria-hidden="true" />{target.label}</> : 'Full song'}</small>}
      </Link>
      {/* Two passages of one song share a rating, so show it once. */}
      {target.song && targets.findIndex(other => other.song?.id === target.song!.id) === index && rating?.(target.song)}
    </li>)}
  </ol>;
}
