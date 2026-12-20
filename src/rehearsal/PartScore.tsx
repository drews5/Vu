import { memo, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { Bookmark, ChevronDown, LocateFixed, Minus, Plus, Repeat2, X } from 'lucide-react';
import { Accidental, Barline, Dot, Formatter, Renderer, Stave, StaveNote, Voice } from 'vexflow/bravura';
import type { ProblemMeasureStat } from '../memberHub/api';
import { usePracticeSettings } from './settings';
import { sectionAt, tempoAt, type Chart, type ScoreNote } from './chart';
import type { DrawTool, DynamicKind, MeasureDynamicMark } from './director';
import { InkLayer, useInkInput, useInkStore } from './ink';
import { useScorePinch } from './useScorePinch';
import {
  CornerDrawControl, CornerMeasureControl, FloatingMeasureOverlay, ScoreMenu,
  HIGHLIGHT_COLORS, PEN_COLORS, measureTapAnchor, useMeasureDragLoop, type MeasureSelection,
} from './scoreControls';
import type { PracticeBookmark } from './targets';

const names = ['c', 'c#', 'd', 'eb', 'e', 'f', 'f#', 'g', 'ab', 'a', 'bb', 'b'];
const values = [[4, 'w', 0], [3, 'h', 1], [2, 'h', 0], [1.5, 'q', 1], [1, 'q', 0],
  [.75, '8', 1], [.5, '8', 0], [.375, '16', 1], [.25, '16', 0], [.125, '32', 0], [.0625, '64', 0]] as const;
const ZOOM_PRESETS = [75, 90, 100, 115, 130, 150];

function heatBg(ratio: number): string {
  if (ratio >= 0.7) return '#fee2e2';
  if (ratio >= 0.4) return '#ffedd5';
  return '#fef9c3';
}

const isUiOverlayTarget = (target: EventTarget | null) =>
  target instanceof Element &&
  Boolean(target.closest('.vu-measure-pill-wrap, .vu-corner-left-bar, .vu-corner-page-wrap, .vu-corner-draw-wrap, .vu-corner-zoom-wrap, .vu-corner-measure-wrap, .vu-draw-toolbar, .vu-drag-loop-badge'));

type SvgMeasureProps = {
  number: number;
  notes: ScoreNote[];
  beats: number;
  clef: string;
  lyric?: string;
  soloLyric?: string;
  active: boolean;
  selected: boolean;
  looped: boolean;
  dragLooped: boolean;
  bookmarked: boolean;
  heat?: ProblemMeasureStat;
  maxHeat: number;
  flag?: PracticeBookmark;
  mdMark?: MeasureDynamicMark;
  highlightedNoteIndex?: number;
  pinNoteMode: boolean;
  onMeasurePointerDown: (measure: number, event: React.PointerEvent<HTMLElement>) => void;
  onSelectMeasure: (measure: number, anchor: MeasureSelection['anchor']) => void;
  onDoubleClickMeasure: (measure: number) => void;
  onToggleNote: (measure: number, noteIndex: number) => void;
};

const SvgMeasure = memo(function SvgMeasure({
  number, notes, beats, clef, lyric, soloLyric, active, selected, looped, dragLooped, bookmarked,
  heat, maxHeat, flag, mdMark, highlightedNoteIndex, pinNoteMode,
  onMeasurePointerDown, onSelectMeasure, onDoubleClickMeasure, onToggleNote,
}: SvgMeasureProps) {
  const notation = useRef<HTMLDivElement>(null);
  const [nearby, setNearby] = useState(number <= 4);
  const width = Math.max(195, Math.min(460, 115 + notes.length * 28));
  const pinModeRef = useRef(pinNoteMode);
  pinModeRef.current = pinNoteMode;

  // Leave a correctly sized target for jumping and scrolling. VexFlow only
  // needs to build notation in and near the viewport, even for a long medley.
  useEffect(() => {
    const element = notation.current;
    if (!element) return;
    if (typeof IntersectionObserver === 'undefined') { setNearby(true); return; }
    const observer = new IntersectionObserver(([entry]) => setNearby(entry.isIntersecting),
      { root: element.closest('.vu-notation'), rootMargin: '900px 0px' });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const element = notation.current;
    if (!element || !nearby) return;
    element.replaceChildren();
    const renderer = new Renderer(element, Renderer.Backends.SVG);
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
        node.addEventListener('click', event => {
          if (!pinModeRef.current) return;
          event.stopPropagation();
          onToggleNote(number, idx);
        });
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
  }, [nearby, width, notes, beats, clef, highlightedNoteIndex, number, onToggleNote]);

  const cellStyle: CSSProperties | undefined = heat && heat.total > 0
    ? { background: heatBg(heat.total / Math.max(1, maxHeat)) }
    : undefined;

  return (
    <div
      className="vu-svg-measure-cell"
      style={cellStyle}
      data-measure={number}
      data-active={active || undefined}
      data-selected={selected || undefined}
      data-bookmarked={bookmarked || undefined}
      data-loop={looped || undefined}
      data-drag-loop={dragLooped || undefined}
    >
      <button type="button" className="vu-svg-measure-btn" aria-current={active ? 'true' : undefined}
        aria-label={'Measure ' + number + (flag?.note ? ': ' + flag.note : '') + (mdMark ? ` · MD ${mdMark.label}` : '')}
        onPointerDown={event => onMeasurePointerDown(number, event)}
        onClick={event => onSelectMeasure(number, measureTapAnchor(event))}
        onDoubleClick={() => onDoubleClickMeasure(number)}>
        <div className="vu-svg-measure-num">
          <span>{number}</span>
          <span className="vu-svg-measure-badges">
            {heat && heat.total > 0 && <span className="vu-bar-heat-badge is-inline">{heat.total}</span>}
            {mdMark && <span className="vu-bar-md-tag is-inline">{mdMark.label}</span>}
            {flag && <Bookmark size={11} fill="currentColor" className="vu-svg-measure-flag" aria-hidden="true" />}
          </span>
        </div>
        {soloLyric && <span className="vu-notation-solo-cue">Solo: {soloLyric}</span>}
        <div className="vu-notation-svg" style={{ aspectRatio: width / 108 }} ref={notation} aria-hidden="true" />
        {lyric && <span className="vu-notation-lyric">{lyric}</span>}
      </button>
    </div>
  );
});

export function PartScore({
  songId, chart, part, measure, loopMeasures, pendingLoopMeasure, bookmarks, mdMarks, showMdMarks,
  heatmapOn, problemMeasures,
  isMoving, directorMode, seek, toggleMeasureBookmark, removeMeasureBookmark,
  onSetMdMark, onRemoveMdMark, onNudgeMeasureTime, loopMeasure, onCompleteLoopMeasure, onCancelPendingLoop, onLoopRange, follow, changeFollow, onScrollChange,
}: {
  songId: string;
  chart: Chart;
  part: string;
  measure: number;
  loopMeasures: [number, number] | null;
  pendingLoopMeasure?: number | null;
  bookmarks: PracticeBookmark[];
  mdMarks: MeasureDynamicMark[];
  showMdMarks: boolean;
  heatmapOn: boolean;
  problemMeasures: ProblemMeasureStat[];
  isMoving: boolean;
  directorMode: boolean;
  seek: (time: number) => void;
  toggleMeasureBookmark: (measure: number, note?: string) => void;
  removeMeasureBookmark: (measure: number) => void;
  onSetMdMark?: (measure: number, kind: DynamicKind, label: string, note?: string) => void;
  onRemoveMdMark?: (measure: number) => void;
  onNudgeMeasureTime?: (measure: number, deltaSeconds: number) => void;
  loopMeasure: (measure: number) => void;
  onCompleteLoopMeasure?: (measure: number) => boolean;
  onCancelPendingLoop?: () => void;
  onLoopRange?: (start: number, end: number) => void;
  follow: boolean;
  changeFollow: (next: boolean) => void;
  onScrollChange?: (scrolled: boolean) => void;
}) {
  const scoreRootRef = useRef<HTMLElement>(null);
  const [viewport, setViewport] = useState<HTMLDivElement | null>(null);
  const sheetRef = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(100);
  useScorePinch({ viewport, zoom, setZoom, min: 70, max: 160, onStart: () => changeFollow(false) });
  const [sectionMenuOpen, setSectionMenuOpen] = useState(false);
  const [zoomMenuOpen, setZoomMenuOpen] = useState(false);
  const [selection, setSelection] = useState<MeasureSelection>();
  const selectedMeasure = selection?.measure;
  const [pinNoteMode, setPinNoteMode] = useState(false);

  const [drawOpen, setDrawOpen] = useState(false);
  const [drawTool, setDrawTool] = useState<DrawTool | null>(null);
  const [penColor, setPenColor] = useState(PEN_COLORS[0].value);
  const [highlightColor, setHighlightColor] = useState(HIGHLIGHT_COLORS[0].value);
  const [penDetected, setPenDetected] = useState(false);
  const { strokes: drawStrokes, persist: persistStrokes, add: addStroke, erase: eraseStroke, finishErase } = useInkStore(songId);
  const ink = useInkInput({ page: 0, tool: drawTool, color: drawTool === 'highlighter' ? highlightColor : penColor,
    penDetected, pinNoteMode, isOverlay: isUiOverlayTarget, onPenDetected: () => setPenDetected(true),
    onCommit: addStroke, onErase: eraseStroke, onEraseEnd: finishErase });

  const { read, save } = usePracticeSettings();
  const actions = useRef({ seek, onCompleteLoopMeasure });
  actions.current = { seek, onCompleteLoopMeasure };
  const [highlightedNotes, setHighlightedNotes] = useState<Record<number, number>>(() =>
    read('svg-notes:' + songId + ':' + part, {}),
  );
  const sectionMenuRef = useRef<HTMLDivElement>(null);
  const zoomMenuRef = useRef<HTMLDivElement>(null);
  const isMovingRef = useRef(isMoving);
  isMovingRef.current = isMoving;

  const onCancelPendingLoopRef = useRef(onCancelPendingLoop);
  onCancelPendingLoopRef.current = onCancelPendingLoop;

  useEffect(() => {
    if (!sectionMenuOpen && !zoomMenuOpen && pendingLoopMeasure == null && !pinNoteMode) return;
    function onPointer(event: PointerEvent) {
      if (!(event.target instanceof Node)) return;
      if (sectionMenuOpen && !sectionMenuRef.current?.contains(event.target)) setSectionMenuOpen(false);
      if (zoomMenuOpen && !zoomMenuRef.current?.contains(event.target)) setZoomMenuOpen(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setSectionMenuOpen(false);
        setZoomMenuOpen(false);
        setPinNoteMode(false);
        if (pendingLoopMeasure != null) onCancelPendingLoopRef.current?.();
      }
    }
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [sectionMenuOpen, zoomMenuOpen, pendingLoopMeasure, pinNoteMode]);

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

  const heatByMeasure = useMemo(() => {
    const map = new Map<number, ProblemMeasureStat>();
    for (const item of problemMeasures) map.set(item.measure, item);
    return map;
  }, [problemMeasures]);

  const maxHeat = useMemo(
    () => Math.max(1, ...problemMeasures.map(item => item.total)),
    [problemMeasures],
  );

  const soloPartName = useMemo(
    () => !/\bsolo|lead\b/i.test(part) ? chart.parts.find(p => /\bsolo|lead\b/i.test(p)) : undefined,
    [chart.parts, part],
  );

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
    return {
      number,
      notes: measures.get(number) ?? [],
      lyric: chart.lyrics[part]?.[number],
      soloLyric: soloPartName ? chart.lyrics[soloPartName]?.[number] : undefined,
    };
  }), [count, measures, chart, part, soloPartName]);

  const scrollToMeasureCell = useCallback((targetMeasure: number, instant = false) => {
    const node = viewport;
    const item = node?.querySelector<HTMLElement>(`[data-measure="${targetMeasure}"]`);
    if (!node || !item) return;
    const top = item.getBoundingClientRect().top - node.getBoundingClientRect().top + node.scrollTop - node.clientHeight * 0.25;
    node.scrollTo({ top: Math.max(0, top), behavior: instant || window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
  }, [viewport]);

  useEffect(() => {
    if (!follow) return;
    scrollToMeasureCell(measure, false);
  }, [measure, follow, scrollToMeasureCell]);

  const selectMeasureSingle = useCallback((number: number, anchor?: MeasureSelection['anchor']) => {
    if (actions.current.onCompleteLoopMeasure?.(number)) {
      setSelection(undefined);
      setPinNoteMode(false);
      return;
    }
    setSelection({ measure: number, anchor });
    setPinNoteMode(false);
    if (!isMovingRef.current) {
      actions.current.seek(chart.times[number - 1]);
    }
  }, [chart.times]);

  const {
    dragRange,
    isDragging: draggingLoop,
    handleMeasurePointerDown,
    consumeSuppressedClick,
  } = useMeasureDragLoop({
    scrollContainer: viewport,
    disabled: pinNoteMode || Boolean(drawTool && !penDetected),
    onTapMeasure: selectMeasureSingle,
    onLoopRange: (start, end) => {
      setSelection(undefined);
      setPinNoteMode(false);
      onLoopRange?.(start, end);
    },
  });

  const handleSelectMeasure = useCallback((number: number, anchor: MeasureSelection['anchor']) => {
    if (consumeSuppressedClick()) return;
    selectMeasureSingle(number, anchor);
  }, [consumeSuppressedClick, selectMeasureSingle]);

  const handleDoubleClickMeasure = useCallback((number: number) => {
    actions.current.seek(chart.times[number - 1]);
    setSelection(current => current?.measure === number ? current : { measure: number });
  }, [chart.times]);

  const handleToggleNote = useCallback((barNumber: number, noteIndex: number) => {
    setHighlightedNotes(prev => {
      const next = { ...prev };
      if (next[barNumber] === noteIndex) delete next[barNumber];
      else next[barNumber] = noteIndex;
      save('svg-notes:' + songId + ':' + part, next);
      return next;
    });
    setPinNoteMode(false);
  }, [songId, part, save]);

  const activeSection = sectionAt(chart, measure)?.[1] ?? 'Score';
  const selectedFlag = selectedMeasure ? flaggedMeasures.get(selectedMeasure) : undefined;
  const selectedMdMark = selectedMeasure ? mdMarksByMeasure.get(selectedMeasure) : undefined;
  const sheetStrokes = useMemo(() => drawStrokes.filter(s => s.page === 0), [drawStrokes]);
  const activeDrawColor = drawTool === 'highlighter' ? highlightColor : penColor;
  const effectiveDrawMode = drawTool && !penDetected ? drawTool : undefined;

  return (
    <section className="vu-score" ref={scoreRootRef} aria-label="Sheet music">
      <div className="vu-corner-left-bar">
        <div
          className="vu-corner-page-wrap"
          ref={sectionMenuRef}
        >
          <button type="button" className="vu-corner-page" aria-label="Jump to section" aria-haspopup="menu" disabled={!chart.sections.length}
            aria-expanded={sectionMenuOpen} onClick={() => setSectionMenuOpen(o => !o)}>
            <span>{activeSection}</span>
            <ChevronDown size={11} aria-hidden="true" />
          </button>
          {sectionMenuOpen && chart.sections.length > 0 && (
            <ScoreMenu label="Jump to section" close={() => setSectionMenuOpen(false)}>
              {chart.sections.map(([start, label]) => (
                <button key={start + ':' + label} type="button" role="menuitem" tabIndex={-1} aria-current={activeSection === label ? 'true' : undefined}
                  onClick={() => {
                    changeFollow(false);
                    scrollToMeasureCell(start);
                    setSectionMenuOpen(false);
                  }}>
                  <strong>{label}</strong>
                  <span>m. {start}</span>
                </button>
              ))}
            </ScoreMenu>
          )}
        </div>

        <CornerDrawControl
          drawOpen={drawOpen}
          drawTool={drawTool}
          activeColor={activeDrawColor}
          canUndo={sheetStrokes.length > 0}
          onToggleOpen={() => {
            const next = !drawOpen;
            setDrawOpen(next);
            if (next) {
              setPinNoteMode(false);
              if (!drawTool) setDrawTool('pen');
            } else {
              setDrawTool(null);
              setPenDetected(false);
            }
          }}
          onSelectTool={tool => {
            setPenDetected(false);
            setDrawTool(tool);
          }}
          onSelectColor={color => {
            if (drawTool === 'highlighter') setHighlightColor(color);
            else setPenColor(color);
          }}
          onUndo={() => {
            const idx = drawStrokes.findLastIndex(s => s.page === 0);
            if (idx >= 0) persistStrokes(drawStrokes.filter((_, i) => i !== idx));
          }}
          onClear={() => persistStrokes(drawStrokes.filter(s => s.page !== 0))}
        />
      </div>

      <div
        className="vu-corner-zoom-wrap"
        ref={zoomMenuRef}
      >
        <div className="vu-corner-zoom" role="group" aria-label="Zoom">
          <button type="button" aria-label="Zoom out" onClick={() => setZoom(v => Math.max(70, v - 15))} disabled={zoom <= 70}>
            <Minus size={14} aria-hidden="true" />
          </button>
          <button type="button" className="vu-zoom-percent-btn" aria-label="Choose zoom percentage" aria-haspopup="menu"
            aria-expanded={zoomMenuOpen} onClick={() => setZoomMenuOpen(o => !o)}>
            {zoom}%
          </button>
          <button type="button" aria-label="Zoom in" onClick={() => setZoom(v => Math.min(160, v + 15))} disabled={zoom >= 160}>
            <Plus size={14} aria-hidden="true" />
          </button>
        </div>
        {zoomMenuOpen && (
          <ScoreMenu label="Zoom presets" right close={() => setZoomMenuOpen(false)}>
            {ZOOM_PRESETS.map(preset => (
              <button key={preset} type="button" role="menuitem" tabIndex={-1} aria-current={preset === zoom ? 'true' : undefined}
                onClick={() => { setZoom(preset); setZoomMenuOpen(false); }}>
                {preset === 100 ? '100% (Fit)' : `${preset}%`}
              </button>
            ))}
          </ScoreMenu>
        )}
      </div>

      <CornerMeasureControl
        measure={measure}
        totalMeasures={count}
        directorMode={directorMode}
        isMoving={isMoving}
        onSelectAndScroll={parsed => {
          setSelection(undefined);
          if (!isMoving) {
            changeFollow(true);
            seek(chart.times[parsed - 1]);
            scrollToMeasureCell(parsed);
          } else {
            changeFollow(false);
            scrollToMeasureCell(parsed);
          }
        }}
        onScrubMeasure={targetM => {
          changeFollow(true);
          seek(chart.times[targetM - 1]);
        }}
        onNudgeMeasureTime={onNudgeMeasureTime}
      />

      {dragRange && (
        <div className="vu-drag-loop-badge" role="status">
          <Repeat2 size={13} aria-hidden="true" />
          <span>
            {dragRange[0] === dragRange[1]
              ? `Drag to loop from m. ${dragRange[0]}`
              : `Loop m. ${dragRange[0]}–${dragRange[1]}`}
          </span>
        </div>
      )}

      {pendingLoopMeasure != null && !dragRange && (
        <div className="vu-drag-loop-badge is-interactive" role="status">
          <Repeat2 size={13} aria-hidden="true" />
          <span>Loop from m. {pendingLoopMeasure}. Click another measure</span>
          {onCancelPendingLoop && (
            <button
              type="button"
              className="vu-drag-loop-cancel"
              aria-label="Cancel loop selection"
              title="Cancel"
              onClick={onCancelPendingLoop}
            >
              <X size={12} aria-hidden="true" />
            </button>
          )}
        </div>
      )}

      {!follow && selectedMeasure === undefined && !dragRange && pendingLoopMeasure == null && (
        <button type="button" className="vu-resume-follow" onClick={() => { changeFollow(true); scrollToMeasureCell(measure, false); }}>
          <LocateFixed size={14} aria-hidden="true" /> Follow
        </button>
      )}

      <FloatingMeasureOverlay
        scoreRootRef={scoreRootRef}
        scrollContainer={viewport}
        hasMeasureGrid={count > 0}
        selection={selection}
        flag={selectedFlag}
        mdMark={selectedMdMark}
        isMoving={isMoving}
        directorMode={directorMode}
        pinningNote={pinNoteMode}
        onStartPinNote={() => { setDrawOpen(false); setDrawTool(null); setPinNoteMode(p => !p); }}
        onJumpMeasure={m => { seek(chart.times[m - 1]); changeFollow(true); }}
        onToggleBookmark={toggleMeasureBookmark}
        onRemoveBookmark={removeMeasureBookmark}
        onSetMdMark={onSetMdMark}
        onRemoveMdMark={onRemoveMdMark}
        onLoop={m => {
          loopMeasure(m);
          setSelection(undefined);
          setPinNoteMode(false);
        }}
        onClose={() => { setSelection(undefined); setPinNoteMode(false); }}
      />

      <div
        className="vu-notation"
        ref={setViewport}
        data-dragging-loop={draggingLoop || undefined}
        onScroll={event => onScrollChange?.(event.currentTarget.scrollTop > 12)}
        onWheel={event => { if (!event.ctrlKey && event.deltaY && follow) changeFollow(false); }}
        onTouchMove={() => { if (!draggingLoop && follow && (!drawTool || penDetected)) changeFollow(false); }}
      >
        <div
          className="vu-notation-sheet"
          ref={sheetRef}
          style={{ '--score-zoom': zoom / 100 } as React.CSSProperties}
          data-draw-mode={effectiveDrawMode}
          {...ink.events}
        >
          <div className="vu-svg-flow">
            {allBars.map(({ number, notes, lyric, soloLyric }) => {
              const bpm = tempoAt(chart, number);
              const flag = flaggedMeasures.get(number);
              return <SvgMeasure key={number} number={number} notes={notes} lyric={lyric} soloLyric={soloLyric}
                beats={Math.round((chart.times[number] - chart.times[number - 1]) * bpm / 60 * 2) / 2}
                clef={/bass|baritone|tenor/i.test(part) ? 'bass' : 'treble'}
                active={number === measure}
                selected={number === selectedMeasure}
                bookmarked={Boolean(flag)}
                looped={Boolean((loopMeasures && number >= loopMeasures[0] && number <= loopMeasures[1]) || pendingLoopMeasure === number)}
                dragLooped={Boolean(dragRange && number >= dragRange[0] && number <= dragRange[1])}
                heat={heatmapOn ? heatByMeasure.get(number) : undefined}
                maxHeat={maxHeat}
                flag={flag}
                mdMark={showMdMarks ? mdMarksByMeasure.get(number) : undefined}
                highlightedNoteIndex={highlightedNotes[number]}
                pinNoteMode={pinNoteMode}
                onMeasurePointerDown={handleMeasurePointerDown}
                onSelectMeasure={handleSelectMeasure}
                onDoubleClickMeasure={handleDoubleClickMeasure}
                onToggleNote={handleToggleNote} />;
            })}
          </div>

          <InkLayer strokes={sheetStrokes} draftRef={ink.draftRef} />

          {effectiveDrawMode && (
            <div
              className="vu-draw-capture"
              role="group" aria-label="Drawing surface"
            />
          )}
        </div>
      </div>
    </section>
  );
}
