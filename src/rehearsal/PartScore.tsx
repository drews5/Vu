import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Bookmark, ChevronDown, LocateFixed, Minus, Plus } from 'lucide-react';
import { Accidental, Barline, Dot, Formatter, Renderer, Stave, StaveNote, Voice } from 'vexflow/bravura';
import { sectionAt, tempoAt, type Chart, type ScoreNote } from './chart';
import { readSetting, saveSetting } from './catalog';
import type { DynamicKind, MeasureDynamicMark } from './director';
import { MeasurePill } from './MeasurePill';
import type { PracticeBookmark } from './targets';

const names = ['c', 'c#', 'd', 'eb', 'e', 'f', 'f#', 'g', 'ab', 'a', 'bb', 'b'];
const values = [[4, 'w', 0], [3, 'h', 1], [2, 'h', 0], [1.5, 'q', 1], [1, 'q', 0],
  [.75, '8', 1], [.5, '8', 0], [.375, '16', 1], [.25, '16', 0], [.125, '32', 0], [.0625, '64', 0]] as const;
const ZOOM_PRESETS = [75, 90, 100, 115, 130, 150];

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
  mdMark?: MeasureDynamicMark;
  highlightedNoteIndex?: number;
  onSelectMeasure: (measure: number) => void;
  onDoubleClickMeasure: (measure: number) => void;
  onToggleNote: (measure: number, noteIndex: number) => void;
};

function SvgMeasure({
  number, notes, beats, clef, lyric, active, selected, looped, flag, mdMark,
  highlightedNoteIndex, onSelectMeasure, onDoubleClickMeasure, onToggleNote,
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
    <div className="vu-svg-measure-cell" data-measure={number} data-active={active || undefined} data-selected={selected || undefined} data-loop={looped || undefined}>
      <button type="button" className="vu-svg-measure-btn" aria-current={active ? 'true' : undefined}
        aria-label={'Measure ' + number + (flag?.note ? ': ' + flag.note : '') + (mdMark ? ` · MD ${mdMark.label}` : '')}
        onClick={() => onSelectMeasure(number)}
        onDoubleClick={() => onDoubleClickMeasure(number)}>
        <div className="vu-svg-measure-num">
          <span>{number}</span>
          <span className="vu-svg-measure-badges">
            {mdMark && <span className="vu-bar-md-tag is-inline">{mdMark.label}</span>}
            {flag && <Bookmark size={11} fill="currentColor" className="vu-svg-measure-flag" />}
          </span>
        </div>
        <div className="vu-notation-svg" ref={notation} aria-hidden="true" />
        {lyric && <span className="vu-notation-lyric">{lyric}</span>}
      </button>
    </div>
  );
}

export function PartScore({
  songId, chart, part, measure, loopMeasures, bookmarks, mdMarks, showMdMarks,
  isMoving, directorMode, seek, toggleMeasureBookmark, removeMeasureBookmark,
  onSetMdMark, onRemoveMdMark, onNudgeMeasureTime, loopMeasure, follow, changeFollow,
}: {
  songId: string;
  chart: Chart;
  part: string;
  measure: number;
  loopMeasures: [number, number] | null;
  bookmarks: PracticeBookmark[];
  mdMarks: MeasureDynamicMark[];
  showMdMarks: boolean;
  isMoving: boolean;
  directorMode: boolean;
  seek: (time: number) => void;
  toggleMeasureBookmark: (measure: number, note?: string) => void;
  removeMeasureBookmark: (measure: number) => void;
  onSetMdMark?: (measure: number, kind: DynamicKind, label: string, note?: string) => void;
  onRemoveMdMark?: (measure: number) => void;
  onNudgeMeasureTime?: (measure: number, deltaSeconds: number) => void;
  loopMeasure: (measure: number) => void;
  follow: boolean;
  changeFollow: (next: boolean) => void;
}) {
  const view = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(100);
  const [sectionMenuOpen, setSectionMenuOpen] = useState(false);
  const [zoomMenuOpen, setZoomMenuOpen] = useState(false);
  const [editingMeasure, setEditingMeasure] = useState(false);
  const [measureInput, setMeasureInput] = useState('');
  const [selectedMeasure, setSelectedMeasure] = useState<number>();
  const [highlightedNotes, setHighlightedNotes] = useState<Record<number, number>>(() =>
    readSetting('svg-notes:' + songId + ':' + part, {}),
  );
  const sectionMenuRef = useRef<HTMLDivElement>(null);
  const zoomMenuRef = useRef<HTMLDivElement>(null);
  const isMovingRef = useRef(isMoving);
  isMovingRef.current = isMoving;

  useEffect(() => {
    if (!sectionMenuOpen && !zoomMenuOpen) return;
    function onPointer(event: PointerEvent) {
      if (!(event.target instanceof Node)) return;
      if (sectionMenuOpen && !sectionMenuRef.current?.contains(event.target)) setSectionMenuOpen(false);
      if (zoomMenuOpen && !zoomMenuRef.current?.contains(event.target)) setZoomMenuOpen(false);
    }
    document.addEventListener('pointerdown', onPointer);
    return () => document.removeEventListener('pointerdown', onPointer);
  }, [sectionMenuOpen, zoomMenuOpen]);

  const flaggedMeasures = useMemo(() => {
    const map = new Map<number, PracticeBookmark>();
    for (const mark of bookmarks) {
      if (mark.measure) map.set(mark.measure, mark);
    }
    return map;
  }, [bookmarks]);

  const mdMarksByMeasure = useMemo(() => {
    const map = new Map<number, MeasureDynamicMark>();
    for (const mark of mdMarks) map.set(mark.measure, mark);
    return map;
  }, [mdMarks]);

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

  const scrollToMeasureCell = useCallback((targetMeasure: number, instant = false) => {
    const node = view.current;
    const item = node?.querySelector<HTMLElement>(`[data-measure="${targetMeasure}"]`);
    if (!node || !item) return;
    const top = item.getBoundingClientRect().top - node.getBoundingClientRect().top + node.scrollTop - node.clientHeight * 0.25;
    node.scrollTo({ top: Math.max(0, top), behavior: instant || window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
  }, []);

  useEffect(() => {
    if (!follow) return;
    scrollToMeasureCell(measure, false);
  }, [measure, follow, scrollToMeasureCell]);

  // Single click: select measure, seek ONLY when paused
  const handleSelectMeasure = useCallback((number: number) => {
    setSelectedMeasure(number);
    if (!isMovingRef.current) {
      seek(chart.times[number - 1]);
    }
  }, [chart.times, seek]);

  // Double click on measure: seek playback seamlessly
  const handleDoubleClickMeasure = useCallback((number: number) => {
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

  const activeSection = sectionAt(chart, measure)?.[1] ?? 'Score';
  const selectedFlag = selectedMeasure ? flaggedMeasures.get(selectedMeasure) : undefined;
  const selectedMdMark = selectedMeasure ? mdMarksByMeasure.get(selectedMeasure) : undefined;

  return (
    <section className="vu-score" aria-label="Sheet music">
      <div
        className="vu-corner-page-wrap"
        ref={sectionMenuRef}
        onMouseEnter={() => setSectionMenuOpen(true)}
        onMouseLeave={() => setSectionMenuOpen(false)}
      >
        <button type="button" className="vu-corner-page" aria-label="Jump to section"
          aria-expanded={sectionMenuOpen} onClick={() => setSectionMenuOpen(o => !o)}>
          <span>{activeSection}</span>
          <ChevronDown size={11} aria-hidden="true" />
        </button>
        {sectionMenuOpen && chart.sections.length > 0 && (
          <div className="vu-corner-menu" role="menu">
            {chart.sections.map(([start, label]) => (
              <button key={start + ':' + label} type="button" role="menuitem"
                onClick={() => {
                  changeFollow(false);
                  scrollToMeasureCell(start);
                  setSectionMenuOpen(false);
                }}>
                <strong>{label}</strong>
                <span>m. {start}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      <div
        className="vu-corner-zoom-wrap"
        ref={zoomMenuRef}
        onMouseEnter={() => setZoomMenuOpen(true)}
        onMouseLeave={() => setZoomMenuOpen(false)}
      >
        <div className="vu-corner-zoom" aria-label="Zoom">
          <button type="button" aria-label="Zoom out" onClick={() => setZoom(v => Math.max(70, v - 15))} disabled={zoom <= 70}>
            <Minus size={14} />
          </button>
          <button type="button" className="vu-zoom-percent-btn" aria-label="Choose zoom percentage"
            aria-expanded={zoomMenuOpen} onClick={() => setZoomMenuOpen(o => !o)}>
            {zoom}%
          </button>
          <button type="button" aria-label="Zoom in" onClick={() => setZoom(v => Math.min(160, v + 15))} disabled={zoom >= 160}>
            <Plus size={14} />
          </button>
        </div>
        {zoomMenuOpen && (
          <div className="vu-corner-menu is-right" role="menu">
            {ZOOM_PRESETS.map(preset => (
              <button key={preset} type="button" role="menuitem" aria-current={preset === zoom ? 'true' : undefined}
                onClick={() => { setZoom(preset); setZoomMenuOpen(false); }}>
                {preset === 100 ? '100% (Fit)' : `${preset}%`}
              </button>
            ))}
          </div>
        )}
      </div>

      {count > 0 && (
        <div className="vu-corner-measure-wrap">
          {!editingMeasure ? (
            <button type="button" className="vu-corner-measure"
              title="Click to jump or edit measure"
              onClick={() => { setMeasureInput(String(measure)); setEditingMeasure(true); }}>
              <strong>m. {measure}</strong>
              <span>/ {count}</span>
            </button>
          ) : (
            <form className="vu-corner-measure-edit" onSubmit={event => {
              event.preventDefault();
              const parsed = Number(measureInput);
              if (Number.isInteger(parsed) && parsed >= 1 && parsed <= count) {
                setSelectedMeasure(parsed);
                if (!isMoving) seek(chart.times[parsed - 1]);
                else {
                  changeFollow(false);
                  scrollToMeasureCell(parsed);
                }
              }
              setEditingMeasure(false);
            }}>
              <span>m.</span>
              <input type="number" min={1} max={count} autoFocus aria-label="Measure number"
                value={measureInput} onChange={event => setMeasureInput(event.target.value)} />
              {directorMode && onNudgeMeasureTime && measure > 1 && (
                <div className="vu-measure-nudge">
                  <button type="button" onClick={() => onNudgeMeasureTime(measure, -0.15)}>-0.15s</button>
                  <button type="button" onClick={() => onNudgeMeasureTime(measure, 0.15)}>+0.15s</button>
                </div>
              )}
              <button type="submit" className="vu-measure-go">Go</button>
              <button type="button" className="vu-measure-cancel" aria-label="Close" onClick={() => setEditingMeasure(false)}>×</button>
            </form>
          )}
        </div>
      )}

      {!follow && selectedMeasure === undefined && (
        <button type="button" className="vu-resume-follow" onClick={() => { changeFollow(true); scrollToMeasureCell(measure, false); }}>
          <LocateFixed size={14} /> Follow music
        </button>
      )}

      {selectedMeasure !== undefined && (
        <MeasurePill
          key={selectedMeasure}
          measure={selectedMeasure}
          flag={selectedFlag}
          mdMark={selectedMdMark}
          isMoving={isMoving}
          directorMode={directorMode}
          onJumpMeasure={m => { seek(chart.times[m - 1]); changeFollow(true); }}
          onToggleBookmark={toggleMeasureBookmark}
          onRemoveBookmark={removeMeasureBookmark}
          onSetMdMark={onSetMdMark}
          onRemoveMdMark={onRemoveMdMark}
          onLoop={loopMeasure}
          onClose={() => setSelectedMeasure(undefined)}
        />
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
                mdMark={showMdMarks ? mdMarksByMeasure.get(number) : undefined}
                highlightedNoteIndex={highlightedNotes[number]}
                onSelectMeasure={handleSelectMeasure}
                onDoubleClickMeasure={handleDoubleClickMeasure}
                onToggleNote={handleToggleNote} />;
            })}
          </div>
        </div>
      </div>
    </section>
  );
}
