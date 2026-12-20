import { useMemo, useState } from 'react';
import { Plus } from 'lucide-react';
import type { Song } from '../rehearsal/catalog';
import { parseRehearsalTargets } from '../rehearsal/targets';

const limit = 3500;
const validBar = (n: string) => /^[1-9]\d{0,3}$/.test(n);

export function TargetEditor({ initial, songs }: { initial?: string; songs: Song[] }) {
  const [notes, setNotes] = useState(initial ?? '');
  const [selected, setSelected] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [warning, setWarning] = useState('');
  const targets = useMemo(() => parseRehearsalTargets({
    day: '', id: 'preview', room: '', time: '', targets: notes,
  }, songs), [notes, songs]);
  function add() {
    const song = songs.find(s => s.id === selected);
    if (!song) return setWarning('Choose a song first.');
    if ((from || to) && (!validBar(from) || (to && !validBar(to))))
      return setWarning('Use whole measure numbers from 1 to 9999. Enter the first measure before the last.');
    if (to && Number(to) < Number(from)) return setWarning('The last measure must be at or after the first.');
    const line = song.title + (from ? ' m. ' + from + (to ? '–' + to : '') : ' · Full song');
    const recap = notes.search(/(?:^|\n)\s*MD Recap:/i);
    const prefix = recap < 0 ? notes : notes.slice(0, recap);
    const next = [prefix.trimEnd(), line, recap < 0 ? '' : notes.slice(recap).trimStart()].filter(Boolean).join('\n');
    if (next.length > limit) return setWarning('Shorten the notes before adding another passage.');
    const parsed = parseRehearsalTargets({ day: '', id: 'preview', room: '', time: '', targets: next }, songs);
    if (!parsed.some(row => row.song?.id === selected && row.startMeasure === (Number(from) || undefined) &&
        row.endMeasure === (Number(to) || undefined)))
      return setWarning('This song title is ambiguous. Add the instructions in the notes instead.');
    if (targets.length === parsed.length) return setWarning('This passage is already in the plan.');
    setNotes(next);
    setWarning('');
    setFrom('');
    setTo('');
  }

  return <>
    <label>Notes / targets<textarea name="targets" rows={4} maxLength={limit}
      placeholder="What are we working on?" value={notes} onChange={e => { setNotes(e.target.value); setWarning(''); }} /></label>
    {songs.length > 0 && <fieldset className="vu-plan-builder">
      <legend>Practice plan</legend>
      <div className="vu-plan-fields">
        <label>Target song<select value={selected} onChange={e => setSelected(e.target.value)}>
          <option value="">Choose a song</option>
          {songs.map(song => <option key={song.id} value={song.id}>{song.title} · {song.collection}</option>)}
        </select></label>
        <label>From measure<input inputMode="numeric" maxLength={4} placeholder="Start"
          value={from} onChange={e => setFrom(e.target.value)} /></label>
        <label>To measure<input inputMode="numeric" maxLength={4} placeholder="End"
          value={to} onChange={e => setTo(e.target.value)} /></label>
        <button className="vu-hub-secondary" type="button" onClick={add}><Plus size={16} aria-hidden /> Add target</button>
      </div>
      {warning && <p role="alert" className="vu-hub-error">{warning}</p>}
      <div aria-live="polite" className="vu-target-preview">
        {targets.length > 0
          ? targets.map((target, i) => <span key={target.id}>{i + 1}. {target.songLabel} · {target.label}</span>)
          : <p className="vu-hub-note">Leave both measures blank for the full song. Edit the notes to change the order or remove a target.</p>}
      </div>
    </fieldset>}
  </>;
}
