import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Bookmark, LocateFixed, Minus, Plus } from 'lucide-react';
import { Accidental, Barline, Dot, Formatter, Renderer, Stave, StaveNote, Voice } from 'vexflow/bravura';
import { tempoAt, type Chart, type ScoreNote } from './chart';
import { readSetting, saveSetting } from './catalog';
import { MeasurePill } from './MeasurePill';
import type { PracticeBookmark } from './targets';

const names = ['c', 'c#', 'd', 'eb', 'e', 'f', 'f#', 'g', 'ab', 'a', 'bb', 'b'];
const values = [[4, 'w', 0], [3, 'h', 1], [2, 'h', 0], [1.5, 'q', 1], [1, 'q', 0],
  [.75, '8', 1], [.5, '8', 0], [.375, '16', 1], [.25, '16', 0], [.125, '32', 0], [.0625, '64', 0]] as const;

type SvgMeasureProps = {
  number: number;
  notes: ScoreNote[];
  beats: number;
  clef: string;
  lyric?: string;
  active: boolean;
  selected: boolean;
  looped: boolean;
  flag?: PracticeBookmark;
  highlightedNoteIndex?: number;
  onSelectMeasure: (measure: number) => void;
  onToggleNote: (measure: number, noteIndex: number) => void;
};

function SvgMeasure({
  number, notes, beats, clef, lyric, active, selected, looped, flag,
  highlightedNoteIndex, onSelectMeasure, onToggleNote,
}: SvgMeasureProps) {
  const notation = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const element = notation.current;
    if (!element) return;
    element.replaceChildren();
    const renderer = new Renderer(element, Renderer.Backends.SVG);
    const width = Math.max(195, Math.min(460, 115 + notes.length * 28));
    renderer.resize(width, 108);
    const context = renderer.getContext();
    const stave = new Stave(6, 10, width - 16).addClef(clef).setEndBarType(Barline.type.SINGLE);
    stave.setContext(context).draw();

    const groups = new Map<number, { length: number; pitches: number[] }>();
    for (const [, beat, length, pitch] of notes) {
      const group = groups.get(beat) ?? { length, pitches: [] };
      if (!group.pitches.includes(pitch)) group.pitches.push(pitch);
      groups.set(beat, group);
    }
    const notesToDraw: StaveNote[] = [];
    function add(length: number, pitches: number[]) {
      const [, duration, dots] = values.reduce((best, item) => Math.abs(item[0] - length) < Math.abs(best[0] - length) ? item : best);
      const keys = pitches.map(pitch => names[pitch % 12] + '/' + (Math.floor(pitch / 12) - 1));
      const note = new StaveNote({ clef, keys: keys.length ? keys : [clef === 'bass' ? 'd/3' : 'b/4'], duration: duration + (keys.length ? '' : 'r') });
      pitches.forEach((pitch, i) => {
        const accidental = names[pitch % 12].slice(1);
        if (accidental) note.addModifier(new Accidental(accidental), i);
      });
      if (dots) Dot.buildAndAttach([note], { all: true });
      notesToDraw.push(note);
    }
    function rest(length: number) {
      for (const [value] of values) {
        if (length < value - 0.002) continue;
        add(value, []);
        length -= value;
      }
    }
    let position = 0;
    for (const [beat, group] of [...groups].sort(([a], [b]) => a - b)) {
      if (beat > position) rest(beat - position);
      add(group.length, group.pitches);
      position = Math.max(position, beat + group.length);
    }
    if (position < beats) rest(beats - position);
    if (!notesToDraw.length) add(4, []);
    try {
      const voice = new Voice({ num_beats: 4, beat_value: 4 }).setMode(Voice.Mode.SOFT).addTickables(notesToDraw);
      new Formatter().joinVoices([voice]).formatToStave([voice], stave);
      voice.draw(context, stave);

      const staveNotes = element.querySelectorAll<SVGGElement>('.vf-stavenote');
      staveNotes.forEach((node, idx) => {
        if (idx === highlightedNoteIndex) node.classList.add('vu-vf-note-highlighted');
        node.addEventListener('dblclick', event => {
          event.stopPropagation();
          onToggleNote(number, idx);
        });
      });
    } catch {
      element.replaceChildren();
      element.textContent = 'See PDF score';
    }
    return () => element.replaceChildren();
  }, [notes, beats, clef, highlightedNoteIndex, number, onToggleNote]);

  return (
    <div className="vu-svg-measure-cell" data-active={active || undefined} data-selected={selected || undefined} data-loop={looped || undefined}>
      <button type="button" className="vu-svg-measure-btn" aria-current={active ? 'true' : undefined}
        aria-label={'Measure ' + number + (flag?.note ? ': ' + flag.note : '')}
        onClick={() => onSelectMeasure(number)}>
        <div className="vu-svg-measure-num">
          <span>{number}</span>
          {flag && <Bookmark size={11} fill="currentColor" className="vu-svg-measure-flag" />}
        </div>
        <div className="vu-notation-svg" ref={notation} aria-hidden="true" />
        {lyric && <span className="vu-notation-lyric">{lyric}</span>}
      </button>
    </div>
  );
}

export function PartScore({
  songId, chart, part, measure, loopMeasures, bookmarks,
  seek, toggleMeasureBookmark, removeMeasureBookmark, loopMeasure, follow, changeFollow,
}: {
  songId: string;
  chart: Chart;
  part: string;
  measure: number;
  loopMeasures: [number, number] | null;
  bookmarks: PracticeBookmark[];
  seek: (time: number) => void;
  toggleMeasureBookmark: (measure: number, note?: string) => void;
  removeMeasureBookmark: (measure: number) => void;
  loopMeasure: (measure: number) => void;
  follow: boolean;
  changeFollow: (next: boolean) => void;
}) {
  const view = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(100);
  const [selectedMeasure, setSelectedMeasure] = useState<number>();
  const [highlightedNotes, setHighlightedNotes] = useState<Record<number, number>>(() =>
    readSetting('svg-notes:' + songId + ':' + part, {}),
  );

  const flaggedMeasures = useMemo(() => {
    const map = new Map<number, PracticeBookmark>();
    for (const mark of bookmarks) {
      if (mark.measure) map.set(mark.measure, mark);
    }
    return map;
  }, [bookmarks]);

  const measures = useMemo(() => {
    const indexed = new Map<number, ScoreNote[]>();
    for (const note of chart.notes[part] ?? []) {
      const group = indexed.get(note[0]) ?? [];
      group.push(note);
      indexed.set(note[0], group);
    }
    return indexed;
  }, [chart, part]);

  const count = chart.times.length - 1;
  const allBars = useMemo(() => Array.from({ length: count }, (_, i) => {
    const number = i + 1;
    return { number, notes: measures.get(number) ?? [], lyric: chart.lyrics[part]?.[number] };
  }), [count, measures, chart, part]);

  const scrollToActive = useCallback((instant: boolean) => {
    const node = view.current;
    const item = node?.querySelector<HTMLElement>('[data-active="true"]');
    if (!node || !item) return;
    const top = item.getBoundingClientRect().top - node.getBoundingClientRect().top + node.scrollTop - node.clientHeight * 0.25;
    node.scrollTo({ top: Math.max(0, top), behavior: instant || window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
  }, []);

  useEffect(() => {
    if (!follow) return;
    scrollToActive(false);
  }, [measure, follow, scrollToActive]);

  const handleSelectMeasure = useCallback((number: number) => {
    seek(chart.times[number - 1]);
    setSelectedMeasure(number);
  }, [chart.times, seek]);

  const handleToggleNote = useCallback((barNumber: number, noteIndex: number) => {
    setHighlightedNotes(prev => {
      const next = { ...prev };
      if (next[barNumber] === noteIndex) delete next[barNumber];
      else next[barNumber] = noteIndex;
      saveSetting('svg-notes:' + songId + ':' + part, next);
      return next;
    });
  }, [songId, part]);

  const selectedFlag = selectedMeasure ? flaggedMeasures.get(selectedMeasure) : undefined;

  return (
    <section className="vu-score" aria-label="Sheet music">
      <div className="vu-corner-page" aria-label="Current measure">m. {measure} / {count}</div>
      <div className="vu-corner-zoom" aria-label="Zoom">
        <button type="button" aria-label="Zoom out" onClick={() => setZoom(v => Math.max(70, v - 15))} disabled={zoom <= 70}>
          <Minus size={15} />
        </button>
        <button type="button" aria-label="Zoom in" onClick={() => setZoom(v => Math.min(160, v + 15))} disabled={zoom >= 160}>
          <Plus size={15} />
        </button>
      </div>

      {!follow && (
        <button type="button" className="vu-resume-follow" onClick={() => { changeFollow(true); scrollToActive(false); }}>
          <LocateFixed size={14} /> Follow music
        </button>
      )}

      {selectedMeasure !== undefined && (
        <MeasurePill key={selectedMeasure} measure={selectedMeasure} flag={selectedFlag}
          onToggleBookmark={toggleMeasureBookmark} onRemoveBookmark={removeMeasureBookmark}
          onLoop={loopMeasure} onClose={() => setSelectedMeasure(undefined)} />
      )}

      <div className="vu-notation" ref={view}
        onWheel={event => { if (!event.ctrlKey && event.deltaY && follow) changeFollow(false); }}
        onTouchMove={() => { if (follow) changeFollow(false); }}>
        <div className="vu-notation-sheet" style={{ '--score-zoom': zoom / 100 } as React.CSSProperties}>
          <div className="vu-svg-flow">
            {allBars.map(({ number, notes, lyric }) => {
              const bpm = tempoAt(chart, number);
              return <SvgMeasure key={number} number={number} notes={notes} lyric={lyric}
                beats={Math.round((chart.times[number] - chart.times[number - 1]) * bpm / 60 * 2) / 2}
                clef={/bass|baritone|tenor/i.test(part) ? 'bass' : 'treble'}
                active={number === measure}
                selected={number === selectedMeasure}
                looped={Boolean(loopMeasures && number >= loopMeasures[0] && number <= loopMeasures[1])}
                flag={flaggedMeasures.get(number)}
                highlightedNoteIndex={highlightedNotes[number]}
                onSelectMeasure={handleSelectMeasure}
                onToggleNote={handleToggleNote} />;
            })}
          </div>
        </div>
      </div>
    </section>
  );
}
