import { useEffect, useRef, useState } from 'react';
import { Bookmark, Check, Minus, Play, Plus, X } from 'lucide-react';
import { getLoopRange, type Chart } from './chart';
import { formatLoopTime, savedRanges, suggestedRange, validRange, type LoopPlan, type LoopRange } from './loopPlan';
import { usePracticeSettings } from './settings';

type Props = {
  songId: string;
  chart?: Chart;
  duration: number;
  at: number;
  selection?: [number, number];
  plan?: LoopPlan;
  speed: number;
  trackTempo: number;
  toScore: (seconds: number) => number;
  toTrack: (seconds: number) => number;
  countIn: boolean;
  piano: boolean;
  voice?: string;
  start: (plan: LoopPlan, from: number, to: number) => void;
  close: () => void;
};

function labelOf({ unit, start, end }: LoopRange) {
  return unit === 'measures'
    ? 'm. ' + start + (start !== end ? '–' + end : '')
    : formatLoopTime(start) + '–' + formatLoopTime(end);
}

function Stepper({ label, min, max, value, change, seconds }: {
  label: string; min: number; max: number; value: string; change: (value: string) => void; seconds: boolean;
}) {
  const update = (amount: number) => {
    const clamped = Math.min(max, Math.max(min, Number(value) + amount));
    change(String(Math.round(clamped * 10) / 10));
  };
  return (
    <div className="listen-drill-input">
      <span>{label}</span>
      <div>
        <button type="button" aria-label={'Decrease ' + label.toLowerCase()} disabled={Number(value) <= min}
          onClick={() => update(-1)}><Minus size={18} /></button>
        <input type="number" inputMode={seconds ? 'decimal' : 'numeric'} min={min} max={max} step={seconds ? 0.1 : 1}
          aria-label={label} required value={value} onFocus={event => event.currentTarget.select()}
          onChange={event => change(event.target.value)} />
        <button type="button" aria-label={'Increase ' + label.toLowerCase()} disabled={Number(value) >= max}
          onClick={() => update(1)}><Plus size={18} /></button>
      </div>
    </div>
  );
}

export function LoopTrainer({ songId, chart, duration, at, selection, plan, speed, trackTempo, countIn,
  piano, voice, start, close, toScore, toTrack }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const { read, save } = usePracticeSettings();
  const key = 'score-part:drills:' + songId;
  const [saved, setSaved] = useState(() => savedRanges(read(key, [])));
  const unit = chart ? 'measures' : 'seconds';
  const limit = chart ? chart.times.length - 1 : Math.floor(duration * 10) / 10;
  const initial: LoopRange = selection
    ? { start: selection[0], end: selection[1], unit }
    : suggestedRange(unit, at, limit);
  const [from, setFrom] = useState(String(initial.start));
  const [to, setTo] = useState(String(initial.end));
  const [passes, setPasses] = useState(plan?.passes ?? 0);
  const [count, setCount] = useState(plan?.countIn ?? countIn);
  const [ramp, setRamp] = useState(plan?.ramp ?? false);
  const [alternate, setAlternate] = useState(plan?.alternate ?? false);
  const [selectedSpeed, setSelectedSpeed] = useState(plan?.speed ?? speed);
  const range: LoopRange = { start: Number(from), end: Number(to), unit };
  const [a, b] = chart ? getLoopRange(chart, range.start, range.end) : [range.start, range.end];
  const playable = Boolean(from && to && validRange(range, limit) && b > a && a < duration &&
    (chart || toScore(b) > toScore(a)));
  const percent = Math.round(selectedSpeed * 100);
  const secondsPerPass = (Math.min(b, duration) - a) / ((piano ? speed : selectedSpeed) * trackTempo);
  // Time ranges live in score seconds across recordings with different
  // tempos. Show and edit the clock printed on the current audio track.
  function trackRange(item: LoopRange): LoopRange {
    if (item.unit === 'measures') return item;
    return { ...item, start: Math.round(toTrack(item.start) * 10) / 10, end: Math.round(toTrack(item.end) * 10) / 10 };
  }
  const matching = saved.filter(item => item.unit === unit && validRange(trackRange(item), limit));
  const favorite = matching.find(item => {
    const shown = trackRange(item);
    return shown.start === range.start && shown.end === range.end;
  });
  const sections = chart?.sections ?? [];

  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  function choose(item: LoopRange) {
    setFrom(String(item.start));
    setTo(String(item.end));
  }

  function toggleFavorite() {
    const entry = chart ? range : { ...range, start: toScore(a), end: toScore(b) };
    const next = favorite ? saved.filter(item => item !== favorite) : [entry, ...saved];
    setSaved(next);
    save(key, next);
  }

  return (
    <dialog className="listen-drill" ref={dialog} aria-labelledby="listen-drill-title" onClose={close}
      onClick={event => { if (event.target === event.currentTarget) dialog.current?.close(); }}>
      <form onSubmit={event => {
        event.preventDefault();
        if (!playable) return;
        start({
          ...range, passes, speed: piano ? speed : selectedSpeed, countIn: count,
          ramp: !piano && ramp && selectedSpeed < 1, alternate: Boolean(voice && alternate),
        }, chart ? a : toScore(a), chart ? b : toScore(b));
        dialog.current?.close();
      }}>
        <header>
          <h2 id="listen-drill-title">Loop trainer</h2>
          <button type="button" aria-label="Close loop trainer" onClick={() => dialog.current?.close()}><X size={18} /></button>
        </header>
        <div className="listen-drill-body">
          {(matching.length > 0 || sections.length > 0) && <div className="listen-drill-jump">
            {matching.length > 0 && (
              <div role="group" aria-label="Saved ranges">
                <select aria-label="Saved ranges" value="" onChange={event => {
                  choose(trackRange(matching[Number(event.target.value)]));
                }}>
                  <option disabled value="">Saved ranges</option>
                  {matching.map((item, index) => (
                    <option key={index} value={index}>{labelOf(trackRange(item))}</option>
                  ))}
                </select>
              </div>
            )}
            {sections.length > 0 && (
              <select aria-label="Choose a section" value="" onChange={event => {
                const index = Number(event.target.value);
                choose({ start: sections[index][0], end: (sections[index + 1]?.[0] ?? limit + 1) - 1, unit });
              }}>
                <option disabled value="">Choose section</option>
                {sections.map(([num, name], i) => <option key={i} value={i}>{name} · m. {num}</option>)}
              </select>
            )}
          </div>}
          <div className="listen-drill-pair">
            <Stepper label={chart ? 'First measure' : 'Start (seconds)'} min={chart ? 1 : 0}
              max={chart ? limit : Math.round((limit - 0.4) * 10) / 10} value={from} change={setFrom} seconds={!chart} />
            <Stepper label={chart ? 'Last measure' : 'End (seconds)'} min={chart ? 1 : 0.4}
              max={limit} value={to} change={setTo} seconds={!chart} />
          </div>
          <div className="listen-actions" role="group" aria-label="Quick range">
            <button type="button" onClick={() => choose(suggestedRange(unit, at, limit))}>From here</button>
            {(chart ? [1, 4, 8] : [5, 10, 20]).map(length => (
              <button type="button" key={length}
                onClick={() => choose(suggestedRange(unit, Number(from), limit, length))}>
                {length}{chart ? length === 1 ? ' bar' : ' bars' : ' sec'}
              </button>
            ))}
          </div>
          <div className="listen-choices" role="group" aria-label="Number of passes">
            {[3, 5, 0].map(value => (
              <button key={value} type="button" aria-pressed={passes === value} onClick={() => setPasses(value)}>
                {value ? value + ' passes' : 'Continuous'}
              </button>
            ))}
          </div>
          {!piano && (
            <label className="listen-level">
              <span>Start speed</span>
              <input type="range" aria-label="Start speed" min="25" max="200" step="5" value={percent}
                onChange={event => setSelectedSpeed(Number(event.target.value) / 100)} />
              <strong>{percent}%</strong>
            </label>
          )}
          <div className="listen-switches">
            <label>
              Four-beat count-in
              <input type="checkbox" checked={count} onChange={event => setCount(event.target.checked)} />
            </label>
            {!piano && (
              <label>
                Add 5% each pass, up to 100%
                <input type="checkbox" checked={ramp && selectedSpeed < 1} onChange={event => {
                  setRamp(event.target.checked);
                  if (event.target.checked && selectedSpeed >= 1) setSelectedSpeed(0.8);
                }} />
              </label>
            )}
            {voice && (
              <label>
                Mute {voice} every other pass
                <input type="checkbox" checked={alternate} onChange={event => setAlternate(event.target.checked)} />
              </label>
            )}
          </div>
          {piano && <p>Piano speed is {Math.round(speed * 100)}%. Adjust it in Playback.</p>}
        </div>
        <footer>
          <p role="status">{playable
            ? labelOf(range) + ' · ' + Math.max(0.1, Math.round(secondsPerPass * 10) / 10) + (ramp && !piano && selectedSpeed < 1 ? ' sec on first pass' : ' sec per pass')
            : chart ? 'Choose measures from 1 to ' + limit + ' in order' : 'Choose at least 0.4 seconds within the track'}</p>
          <div>
            <button type="button" disabled={!playable || (!favorite && saved.length >= 20)}
              aria-pressed={!!favorite} aria-label={favorite ? 'Remove saved range' : 'Save range'} onClick={toggleFavorite}>
              {favorite ? <Check size={18} /> : <Bookmark size={18} />}{favorite ? 'Saved' : 'Save range'}
            </button>
            <button type="submit" className="listen-primary" disabled={!playable}><Play size={18} fill="currentColor" />Start loop</button>
          </div>
          {saved.length >= 20 && !favorite && <p>20 ranges saved. Select a saved range and tap Saved to remove it.</p>}
        </footer>
      </form>
    </dialog>
  );
}
