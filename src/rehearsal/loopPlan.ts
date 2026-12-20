import { formatTime } from './catalog';

// Keep measures in score coordinates so that a saved phrase follows cue edits.
// A time-only recording uses score seconds, independent of playback speed.
export type LoopRange = {
  unit: 'measures' | 'seconds';
  start: number;
  end: number;
};

export type LoopPlan = LoopRange & {
  passes: number; // Zero repeats until stopped.
  speed: number;
  countIn: boolean;
  ramp: boolean;
  alternate: boolean;
};

export type PracticeRun = { plan: LoopPlan; pass: number; speed: number };

export type PlaybackLoop = { a: number | null; b: number | null; enabled: boolean };
export const emptyLoop: PlaybackLoop = { a: null, b: null, enabled: false };

export function restoreLoop(raw: unknown): PlaybackLoop {
  if (!raw || typeof raw !== 'object') return emptyLoop;
  const { a, b, enabled } = raw as Partial<PlaybackLoop>;
  if (typeof a !== 'number' || !Number.isFinite(a) || a < 0) return emptyLoop;
  if (b === null) return { a, b, enabled: false };
  if (typeof b !== 'number' || !Number.isFinite(b) || b <= a) return emptyLoop;
  return { a, b, enabled: enabled === true };
}

export function formatLoopTime(seconds: number) {
  const tenths = Math.max(0, Math.round(seconds * 10));
  return formatTime(tenths / 10) + (tenths % 10 ? '.' + tenths % 10 : '');
}

export function nextPass(run: PracticeRun): PracticeRun | null {
  const { pass, speed, plan } = run;
  if (plan.passes > 0 && pass >= plan.passes) return null;
  return {
    plan, pass: pass + 1,
    speed: plan.ramp && speed < 1 ? Math.min(1, Math.round((speed + 0.05) * 100) / 100) : speed,
  };
}

export function validRange(range: LoopRange, limit: number) {
  const { start, end, unit } = range;
  if (!Number.isFinite(limit) || !Number.isFinite(start) || !Number.isFinite(end) || end > limit) return false;
  return unit === 'measures'
    ? Number.isInteger(start) && Number.isInteger(end) && start >= 1 && end >= start
    : unit === 'seconds' && start >= 0 && end - start >= 0.4 - 1e-8;
}

export function savedRanges(value: unknown): LoopRange[] {
  if (!Array.isArray(value)) return [];
  // A 0.4s selection on a slow track may occupy less than 0.4 score seconds.
  // Recheck its playable length on the selected recording in the trainer.
  return value.filter((item): item is LoopRange => item && (item.unit === 'seconds'
    ? Number.isFinite(item.start) && Number.isFinite(item.end) && item.start >= 0 && item.end > item.start
    : validRange(item, Number.MAX_SAFE_INTEGER)))
    .slice(0, 20)
    .map(({ start, end, unit }) => ({ start, end, unit }));
}

export function suggestedRange(unit: LoopRange['unit'], at: number, limit: number, length?: number): LoopRange {
  if (unit === 'measures') {
    const start = Math.max(1, Math.min(limit, Math.floor(at)));
    return { unit, start, end: Math.min(limit, start + (length ?? 4) - 1) };
  }
  const lastTenth = Math.floor(limit * 10);
  const start = Math.max(0, Math.min(Math.floor(at * 10), lastTenth - 4));
  return { unit, start: start / 10, end: Math.min(lastTenth, start + (length ?? 10) * 10) / 10 };
}
