import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Bookmark, ChevronDown, LocateFixed, Minus, Plus, Repeat2, X } from 'lucide-react';
import { getDocument, GlobalWorkerOptions, type PDFDocumentProxy } from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { ProblemMeasureStat, ProblemSpotCoord } from '../memberHub/api';
import { fileUrl, readSetting, saveSetting, type MusicFile } from './catalog';
import { sectionAt, soloStaffBands, staffAt, type Chart, type ScoreSystem } from './chart';
import {
  normalizeDrawStrokes, normalizeNoteSpots, simplifyStrokePoints, strokeToSvgPath,
  type DrawStroke, type DrawTool, type DynamicKind, type MeasureDynamicMark, type NoteSpot,
} from './director';
import {
  CornerDrawControl, CornerMeasureControl, FloatingMeasureOverlay,
  HIGHLIGHT_COLORS, PEN_COLORS, measureTapAnchor, useMeasureDragLoop, type MeasureSelection,
} from './scoreControls';
import { usePracticeSettings } from './settings';
import type { PracticeBookmark } from './targets';

GlobalWorkerOptions.workerSrc = workerUrl;

const ZOOM_PRESETS = [75, 90, 100, 115, 130, 150, 175, 200];

function heatColor(intensity: number): string {
  if (intensity >= 0.7) return 'rgba(239, 68, 68, 0.36)';
  if (intensity >= 0.4) return 'rgba(249, 115, 22, 0.32)';
  return 'rgba(250, 204, 21, 0.34)';
}

function measureAtPageCoords(systems: ScoreSystem[], x: number, y: number): number | undefined {
  for (const sys of systems) {
    if (y >= sys.y[0] - 0.02 && y <= sys.y[1] + 0.02) {
      for (let i = 0; i < sys.x.length - 1; i++) {
        if (x >= sys.x[i] && x <= sys.x[i + 1]) {
          return sys.first + i;
        }
      }
    }
  }
  return undefined;
}

const isUiOverlayTarget = (target: EventTarget | null) =>
  target instanceof Element &&
  Boolean(target.closest('.vu-measure-pill-wrap, .vu-note-spot, .vu-corner-left-bar, .vu-corner-page-wrap, .vu-corner-draw-wrap, .vu-corner-zoom-wrap, .vu-corner-measure-wrap, .vu-draw-toolbar, .vu-drag-loop-badge'));

type PageProps = {
  pdf: PDFDocumentProxy;
  page: number;
  viewport: HTMLDivElement | null;
  register: (page: number, node: HTMLElement | null) => void;
  systems: ScoreSystem[];
  activeMeasure: number;
  selectedMeasure?: number;
  loopMeasures: [number, number] | null;
  pendingLoopMeasure?: number | null;
  dragLoopMeasures: [number, number] | null;
  flaggedMeasures: Map<number, PracticeBookmark>;
  mdMarksByMeasure: Map<number, MeasureDynamicMark>;
  showMdMarks: boolean;
  heatmapOn: boolean;
  heatByMeasure: Map<number, ProblemMeasureStat>;
  maxHeat: number;
  heatmapSpots: ProblemSpotCoord[];
  noteSpots: NoteSpot[];
  pageStrokes: DrawStroke[];
  part?: string;
  pinNoteMode: boolean;
  drawTool: DrawTool | null;
  drawColor: string;
  penDetected: boolean;
  onPenDetected: () => void;
  onAddStroke: (stroke: DrawStroke) => void;
  onEraseAt: (page: number, x: number, y: number) => void;
  onMeasurePointerDown: (measure: number, event: React.PointerEvent<HTMLElement>) => void;
  onMeasureClick: (measure: number, anchor: MeasureSelection['anchor']) => void;
  onMeasureDoubleClick: (measure: number, pageNum: number, x: number, y: number) => void;
  onPinNoteAt: (pageNum: number, x: number, y: number) => void;
  onSpotClick: (id: string) => void;
};

const ScorePage = memo(function ScorePage({
  pdf, page, viewport, register, systems, activeMeasure, selectedMeasure,
  loopMeasures, pendingLoopMeasure, dragLoopMeasures, flaggedMeasures, mdMarksByMeasure, showMdMarks,
  heatmapOn, heatByMeasure, maxHeat, heatmapSpots,
  noteSpots, pageStrokes, part, pinNoteMode,
  drawTool, drawColor, penDetected, onPenDetected,
  onAddStroke, onEraseAt, onMeasurePointerDown, onMeasureClick, onMeasureDoubleClick,
  onPinNoteAt, onSpotClick,
}: PageProps) {
  const [visible, setVisible] = useState(page === 1);
  const [aspect, setAspect] = useState(612 / 792);
  const [failed, setFailed] = useState(false);
  const [draftPoints, setDraftPoints] = useState<[number, number][] | null>(null);
  const node = useRef<HTMLElement | null>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const activePointerId = useRef<number | null>(null);
  const draftToolRef = useRef<DrawTool>('pen');
  const draftRef = useRef<[number, number][]>([]);

  const bind = useCallback((element: HTMLElement | null) => {
    node.current = element;
    register(page, element);
  }, [page, register]);

  useEffect(() => {
    let mounted = true;
    pdf.getPage(page).then(pageData => {
      if (!mounted) return;
      const natural = pageData.getViewport({ scale: 1 });
      setAspect(natural.width / natural.height);
    }).catch(() => {});
    return () => { mounted = false; };
  }, [pdf, page]);

  useEffect(() => {
    if (!viewport || !node.current) return;
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting), {
      root: viewport, rootMargin: '1200px 0px',
    });
    observer.observe(node.current);
    return () => observer.disconnect();
  }, [viewport]);

  useEffect(() => {
    if (!visible || !canvas.current || !node.current) return;
    let cancel: (() => void) | undefined;
    let alive = true;
    let width = 0;
    const element = node.current;
    const output = canvas.current;

    async function draw() {
      const nextWidth = element.clientWidth;
      if (nextWidth < 1 || nextWidth === width) return;
      width = nextWidth;
      cancel?.();
      const pageData = await pdf.getPage(page);
      if (!alive || width !== nextWidth) return;
      const natural = pageData.getViewport({ scale: 1 });
      setAspect(natural.width / natural.height);
      const pixelRatio = Math.min(window.devicePixelRatio || 1, 2.5);
      const view = pageData.getViewport({ scale: width * pixelRatio / natural.width });
      const context = output.getContext('2d');
      if (!context) return;
      output.width = Math.ceil(view.width);
      output.height = Math.ceil(view.height);
      const render = pageData.render({ canvasContext: context, viewport: view });
      cancel = () => render.cancel();
      try { await render.promise; }
      catch (error) {
        if (alive && (!(error instanceof Error) || error.name !== 'RenderingCancelledException')) setFailed(true);
      }
    }

    let rafId = 0;
    const update = () => {
      cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        draw().catch(() => { if (alive) setFailed(true); });
      });
    };
    const observer = new ResizeObserver(update);
    observer.observe(element);
    update();
    return () => {
      alive = false;
      cancelAnimationFrame(rafId);
      cancel?.();
      observer.disconnect();
    };
  }, [pdf, page, visible]);

  function getCoords(clientX: number, clientY: number): [number, number] | null {
    const host = node.current;
    if (!host) return null;
    const rect = host.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    return [
      Math.min(0.995, Math.max(0.005, (clientX - rect.left) / rect.width)),
      Math.min(0.995, Math.max(0.005, (clientY - rect.top) / rect.height)),
    ];
  }

  function startDrawPointer(event: React.PointerEvent<HTMLElement>) {
    if (isUiOverlayTarget(event.target)) return;
    const isPen = event.pointerType === 'pen';
    if (isPen) onPenDetected();
    if (pinNoteMode && !isPen) return;
    // Allow stylus to draw automatically at any time; mouse/finger draw only when drawTool is selected
    // If stylus has been used this session, let finger touch continue scrolling cleanly
    const toolToUse: DrawTool | null = isPen ? (drawTool ?? 'pen') : drawTool;
    if (!toolToUse) return;
    if (!isPen && event.pointerType === 'touch' && penDetected) return;
    if (event.pointerType === 'mouse' && event.button !== 0) return;

    const coords = getCoords(event.clientX, event.clientY);
    if (!coords) return;
    event.preventDefault();
    event.stopPropagation();
    activePointerId.current = event.pointerId;
    draftToolRef.current = toolToUse;
    try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* Optional */ }
    if (toolToUse === 'eraser') {
      onEraseAt(page, coords[0], coords[1]);
      return;
    }
    draftRef.current = [coords];
    setDraftPoints([coords]);
  }

  function moveDrawPointer(event: React.PointerEvent<HTMLElement>) {
    if (activePointerId.current !== event.pointerId) return;
    const coords = getCoords(event.clientX, event.clientY);
    if (!coords) return;
    event.preventDefault();
    if (draftToolRef.current === 'eraser') {
      onEraseAt(page, coords[0], coords[1]);
      return;
    }
    const prev = draftRef.current[draftRef.current.length - 1];
    if (!prev || Math.hypot(coords[0] - prev[0], coords[1] - prev[1]) >= 0.002) {
      draftRef.current = [...draftRef.current, coords];
      setDraftPoints(draftRef.current);
    }
  }

  function finishDrawPointer(event: React.PointerEvent<HTMLElement>) {
    if (activePointerId.current !== event.pointerId) return;
    activePointerId.current = null;
    try { event.currentTarget.releasePointerCapture(event.pointerId); } catch { /* Ignore */ }
    if (draftToolRef.current !== 'eraser' && draftRef.current.length > 0) {
      const tool: 'pen' | 'highlighter' = draftToolRef.current === 'highlighter' ? 'highlighter' : 'pen';
      onAddStroke({
        id: `${page}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        page,
        tool,
        color: drawColor,
        width: tool === 'highlighter' ? 16 : 2.5,
        points: simplifyStrokePoints(draftRef.current),
      });
    }
    draftRef.current = [];
    setDraftPoints(null);
  }

  const effectiveDrawMode = drawTool && !penDetected ? drawTool : undefined;

  return (
    <figure
      className="vu-score-page"
      ref={bind}
      style={{ aspectRatio: aspect }}
      data-pin-mode={pinNoteMode || undefined}
      data-draw-mode={effectiveDrawMode}
      onPointerDownCapture={startDrawPointer}
      onPointerMoveCapture={moveDrawPointer}
      onPointerUpCapture={finishDrawPointer}
      onPointerCancelCapture={finishDrawPointer}
      onClick={event => {
        if (!pinNoteMode) return;
        const coords = getCoords(event.clientX, event.clientY);
        if (coords) onPinNoteAt(page, coords[0], coords[1]);
      }}
      onDoubleClick={event => {
        if (drawTool) return;
        const coords = getCoords(event.clientX, event.clientY);
        if (!coords) return;
        onMeasureDoubleClick(0, page, coords[0], coords[1]);
      }}
      aria-label={'Score page ' + page}
    >
      {failed ? <p className="vu-score-message">Page {page} could not load.</p> :
        visible && <canvas ref={canvas} aria-label={'Sheet music, page ' + page} role="img" />}

      {visible && (
        <svg className="vu-score-svg" viewBox="0 0 1000 1000" preserveAspectRatio="none" aria-hidden="true">
          {systems.map(system => {
            const band = staffAt(system, part);
            const target = band ?? system.y;
            return (
              <g key={system.first}>
                {band && (
                  <>
                    <rect className="vu-svg-staff"
                      x={system.x[0] * 1000} y={band[0] * 1000}
                      width={(system.x.at(-1)! - system.x[0]) * 1000}
                      height={(band[1] - band[0]) * 1000}
                      rx={3} />
                    <rect className="vu-svg-staff-edge"
                      x={Math.max(2, system.x[0] * 1000 - 5)} y={band[0] * 1000}
                      width={3.5}
                      height={(band[1] - band[0]) * 1000}
                      rx={2} />
                  </>
                )}
                {system.x.slice(0, -1).map((left, index) => {
                  const measure = system.first + index;
                  const active = measure === activeMeasure;
                  const selected = measure === selectedMeasure;
                  const bookmarked = flaggedMeasures.has(measure);
                  const isLoopStart = pendingLoopMeasure === measure;
                  const inLoop = Boolean(loopMeasures && measure >= loopMeasures[0] && measure <= loopMeasures[1]);
                  const inDragLoop = Boolean(dragLoopMeasures && measure >= dragLoopMeasures[0] && measure <= dragLoopMeasures[1]);
                  const x = left * 1000;
                  const w = (system.x[index + 1] - left) * 1000;
                  const y = target[0] * 1000;
                  const h = (target[1] - target[0]) * 1000;
                  const mark = showMdMarks ? mdMarksByMeasure.get(measure) : undefined;
                  const heat = heatmapOn ? heatByMeasure.get(measure) : undefined;
                  return (
                    <g key={measure}>
                      {heat && heat.total > 0 && (
                        <rect
                          x={x}
                          y={y}
                          width={w}
                          height={h}
                          rx={2}
                          style={{ fill: heatColor(heat.total / Math.max(1, maxHeat)) }}
                        />
                      )}
                      <rect className="vu-svg-bar"
                        data-active={active || undefined}
                        data-selected={selected || undefined}
                        data-bookmarked={bookmarked || undefined}
                        data-loop={(inLoop || isLoopStart) || undefined}
                        data-drag-loop={inDragLoop || undefined}
                        x={x} y={y} width={w} height={h} rx={2} />
                      {active && (
                        <rect className="vu-svg-active-edge"
                          x={x} y={y} width={4} height={h} rx={1.5} />
                      )}
                      {(inLoop || inDragLoop || isLoopStart) && (
                        <path
                          className="vu-svg-loop-frame"
                          d={`M ${x} ${y + h} L ${x} ${y} L ${x + w} ${y} L ${x + w} ${y + h}`}
                        />
                      )}
                      {mark?.kind === 'cresc' && (
                        <polyline className="vu-svg-hairpin"
                          points={`${x + Math.min(w * 0.78, 72)},${Math.max(4, y - 10)} ${x + 6},${Math.max(8, y - 6)} ${x + Math.min(w * 0.78, 72)},${Math.max(12, y - 2)}`} />
                      )}
                      {mark?.kind === 'decresc' && (
                        <polyline className="vu-svg-hairpin"
                          points={`${x + 6},${Math.max(4, y - 10)} ${x + Math.min(w * 0.78, 72)},${Math.max(8, y - 6)} ${x + 6},${Math.max(12, y - 2)}`} />
                      )}
                    </g>
                  );
                })}
              </g>
            );
          })}
          {heatmapOn && heatmapSpots.map((spot, idx) => (
            <circle
              key={`heat-${idx}`}
              cx={spot.x * 1000}
              cy={spot.y * 1000}
              r={14}
              fill="rgba(239, 68, 68, 0.28)"
              stroke="rgba(220, 38, 38, 0.55)"
              strokeWidth={1.5}
            />
          ))}
        </svg>
      )}

      {/* Manual Annotation Strokes */}
      {visible && (pageStrokes.length > 0 || draftPoints) && (
        <svg className="vu-draw-svg" viewBox="0 0 1000 1000" preserveAspectRatio="none" aria-hidden="true">
          {pageStrokes.map(stroke => (
            <path
              key={stroke.id}
              d={strokeToSvgPath(stroke.points, 1000, 1000)}
              fill="none"
              stroke={stroke.color}
              strokeWidth={stroke.width}
              strokeLinecap="round"
              strokeLinejoin="round"
              className={stroke.tool === 'highlighter' ? 'vu-draw-highlighter' : 'vu-draw-pen'}
            />
          ))}
          {draftPoints && draftToolRef.current !== 'eraser' && (
            <path
              d={strokeToSvgPath(draftPoints, 1000, 1000)}
              fill="none"
              stroke={drawColor}
              strokeWidth={draftToolRef.current === 'highlighter' ? 16 : 2.5}
              strokeLinecap="round"
              strokeLinejoin="round"
              className={draftToolRef.current === 'highlighter' ? 'vu-draw-highlighter' : 'vu-draw-pen'}
            />
          )}
        </svg>
      )}

      {visible && systems.map(system => {
        const band = staffAt(system, part);
        const target = band ?? system.y;
        return <div key={system.first} className="vu-score-system">
          {system.x.slice(0, -1).map((left, index) => {
            const measure = system.first + index;
            const active = measure === activeMeasure;
            const selected = measure === selectedMeasure;
            const flag = flaggedMeasures.get(measure);
            const mdMark = showMdMarks ? mdMarksByMeasure.get(measure) : undefined;
            const heat = heatmapOn ? heatByMeasure.get(measure) : undefined;
            return (
              <button key={measure} type="button" className="vu-score-bar"
                data-measure={measure}
                data-selected={selected || undefined}
                tabIndex={active ? 0 : -1}
                aria-label={'Measure ' + measure + (flag?.note ? ': ' + flag.note : flag ? ' (bookmarked)' : '') + (mdMark ? ` · MD ${mdMark.label}` : '')}
                onPointerDown={event => onMeasurePointerDown(measure, event)}
                onClick={event => {
                  if (pinNoteMode || effectiveDrawMode) return;
                  event.stopPropagation();
                  onMeasureClick(measure, measureTapAnchor(event));
                }}
                onDoubleClick={event => {
                  if (drawTool) return;
                  event.stopPropagation();
                  const coords = getCoords(event.clientX, event.clientY);
                  if (coords) onMeasureDoubleClick(measure, page, coords[0], coords[1]);
                }}
                style={{
                  top: target[0] * 100 + '%', height: (target[1] - target[0]) * 100 + '%',
                  left: left * 100 + '%', width: (system.x[index + 1] - left) * 100 + '%',
                }}>
                {!selected && <span className="vu-bar-hover-num" aria-hidden="true">{measure}</span>}
                {flag && (
                  <span className="vu-bar-flag" title={flag.note || 'Bookmarked'}>
                    <Bookmark size={11} fill="currentColor" aria-hidden="true" />
                  </span>
                )}
                {mdMark && mdMark.kind !== 'cresc' && mdMark.kind !== 'decresc' && (
                  <span className="vu-bar-md-tag" title={mdMark.note || mdMark.label}>
                    {mdMark.label}
                  </span>
                )}
                {heat && heat.total > 0 && (
                  <span className="vu-bar-heat-badge" title={`${heat.flags} flags, ${heat.circles} spots`}>
                    {heat.total}
                  </span>
                )}
              </button>
            );
          })}
        </div>;
      })}

      {visible && noteSpots.map(spot => (
        <button key={spot.id} type="button" className="vu-note-spot"
          aria-label="Remove spotted note" title="Tap to remove note spot"
          onClick={event => { event.stopPropagation(); onSpotClick(spot.id); }}
          style={{ left: spot.x * 100 + '%', top: spot.y * 100 + '%' }} />
      ))}

      {effectiveDrawMode && (
        <div
          className="vu-draw-capture"
          aria-label="Drawing surface"
        />
      )}
    </figure>
  );
});

type ScoreProps = {
  songId: string;
  file: MusicFile;
  chart?: Chart;
  part?: string;
  measure: number;
  loopMeasures: [number, number] | null;
  bookmarks: PracticeBookmark[];
  mdMarks: MeasureDynamicMark[];
  showMdMarks: boolean;
  heatmapOn: boolean;
  problemMeasures: ProblemMeasureStat[];
  heatmapSpots: ProblemSpotCoord[];
  isMoving: boolean;
  directorMode: boolean;
  seekPlayhead: (measure: number) => void;
  toggleMeasureBookmark: (measure: number, note?: string) => void;
  removeMeasureBookmark: (measure: number) => void;
  onSetMdMark?: (measure: number, kind: DynamicKind, label: string, note?: string) => void;
  onRemoveMdMark?: (measure: number) => void;
  onNudgeMeasureTime?: (measure: number, deltaSeconds: number) => void;
  onSpotsChange?: (spots: NoteSpot[]) => void;
  pendingLoopMeasure?: number | null;
  loopMeasure: (measure: number) => void;
  onCompleteLoopMeasure?: (measure: number) => boolean;
  onCancelPendingLoop?: () => void;
  onLoopRange?: (start: number, end: number) => void;
  follow: boolean;
  changeFollow: (next: boolean) => void;
  onScrollChange?: (scrolled: boolean) => void;
  currentTime: number;
  duration: number;
};

const noSystems: ScoreSystem[] = [];
const estimate = (page: number, pages: number, duration: number) => duration * (page - 1) / pages;
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

export function Score({
  songId, file, chart, part, measure, loopMeasures, pendingLoopMeasure, bookmarks, mdMarks, showMdMarks,
  heatmapOn, problemMeasures, heatmapSpots,
  isMoving, directorMode, seekPlayhead, toggleMeasureBookmark, removeMeasureBookmark,
  onSetMdMark, onRemoveMdMark, onNudgeMeasureTime, onSpotsChange, loopMeasure, onCompleteLoopMeasure, onCancelPendingLoop, onLoopRange,
  follow, changeFollow, onScrollChange, currentTime, duration,
}: ScoreProps) {
  const { read: readSettingAccount, save: saveSettingAccount } = usePracticeSettings();
  const scoreRootRef = useRef<HTMLElement>(null);
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null);
  const [failure, setFailure] = useState(false);
  const [viewport, setViewport] = useState<HTMLDivElement | null>(null);
  const [page, setPage] = useState(1);
  const [zoom, setZoom] = useState(100);
  const [pageMenuOpen, setPageMenuOpen] = useState(false);
  const [zoomMenuOpen, setZoomMenuOpen] = useState(false);
  const [selection, setSelection] = useState<MeasureSelection>();
  const selectedMeasure = selection?.measure;
  const [pinNoteMode, setPinNoteMode] = useState(false);

  const [drawOpen, setDrawOpen] = useState(false);
  const [drawTool, setDrawTool] = useState<DrawTool | null>(null);
  const [penColor, setPenColor] = useState(PEN_COLORS[0].value);
  const [highlightColor, setHighlightColor] = useState(HIGHLIGHT_COLORS[0].value);
  const [penDetected, setPenDetected] = useState(false);

  const [noteSpots, setNoteSpots] = useState<NoteSpot[]>(() => {
    const fromAccount = normalizeNoteSpots(readSettingAccount('offset:' + songId, null));
    if (fromAccount.length > 0) return fromAccount;
    return normalizeNoteSpots(readSetting('note-spots:' + songId, []));
  });

  const [drawStrokes, setDrawStrokes] = useState<DrawStroke[]>(() =>
    normalizeDrawStrokes(readSettingAccount('cues:' + songId, null)),
  );

  const nodes = useRef(new Map<number, HTMLElement>());
  const followTarget = useRef<number>();
  const scrollFrame = useRef<number>();
  const pageMenuRef = useRef<HTMLDivElement>(null);
  const zoomMenuRef = useRef<HTMLDivElement>(null);
  const seekPlayheadRef = useRef(seekPlayhead);
  seekPlayheadRef.current = seekPlayhead;
  const isMovingRef = useRef(isMoving);
  isMovingRef.current = isMoving;
  const selectedMeasureRef = useRef(selectedMeasure);
  selectedMeasureRef.current = selectedMeasure;
  const totalMeasures = chart ? chart.times.length - 1 : 0;

  useEffect(() => {
    const current = normalizeNoteSpots(readSettingAccount('offset:' + songId, null));
    if (current.length === 0) {
      const legacy = normalizeNoteSpots(readSetting('note-spots:' + songId, []));
      if (legacy.length > 0) saveSettingAccount('offset:' + songId, legacy);
    }
    onSpotsChange?.(noteSpots);
  }, [songId]); // eslint-disable-line react-hooks/exhaustive-deps

  const persistSpots = useCallback((next: NoteSpot[]) => {
    setNoteSpots(next);
    saveSetting('note-spots:' + songId, next);
    saveSettingAccount('offset:' + songId, next);
    onSpotsChange?.(next);
  }, [songId, saveSettingAccount, onSpotsChange]);

  const persistStrokes = useCallback((next: DrawStroke[]) => {
    setDrawStrokes(next);
    let payload = { strokes: next };
    let serialized = JSON.stringify(payload);
    while (serialized.length > 28500 && payload.strokes.length > 1) {
      payload = { strokes: payload.strokes.slice(1) };
      serialized = JSON.stringify(payload);
    }
    saveSettingAccount('cues:' + songId, payload);
  }, [songId, saveSettingAccount]);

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

  const systemsByPage = useMemo(() => {
    const groups = new Map<number, ScoreSystem[]>();
    for (const system of chart?.systems ?? []) {
      const group = groups.get(system.page) ?? [];
      group.push(system);
      groups.set(system.page, group);
    }
    return groups;
  }, [chart]);

  useEffect(() => {
    setPdf(null);
    setFailure(false);
    const task = getDocument({ url: fileUrl(file.key), isEvalSupported: false });
    let alive = true;
    task.promise.then(result => { if (alive) setPdf(result); }).catch(() => { if (alive) setFailure(true); });
    return () => { alive = false; void task.destroy(); };
  }, [file.key]);

  const onCancelPendingLoopRef = useRef(onCancelPendingLoop);
  onCancelPendingLoopRef.current = onCancelPendingLoop;

  useEffect(() => {
    if (!pageMenuOpen && !zoomMenuOpen && pendingLoopMeasure == null) return;
    function onPointer(event: PointerEvent) {
      if (!(event.target instanceof Node)) return;
      if (pageMenuOpen && !pageMenuRef.current?.contains(event.target)) setPageMenuOpen(false);
      if (zoomMenuOpen && !zoomMenuRef.current?.contains(event.target)) setZoomMenuOpen(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setPageMenuOpen(false);
        setZoomMenuOpen(false);
        setPinNoteMode(false);
        onCancelPendingLoopRef.current?.();
      }
    }
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [pageMenuOpen, zoomMenuOpen, pendingLoopMeasure]);

  const count = pdf?.numPages ?? 0;
  const baseCue = (number: number) => {
    const start = systemsByPage.get(number)?.[0]?.first;
    const source = start ? chart?.times[start - 1] : file.cues?.[number - 1];
    const base = typeof source === 'number' && (duration <= 0 || source < duration) ? source : estimate(number, count, duration);
    return clamp(base, 0, duration || Infinity);
  };
  const system = chart?.systems.findLast(row => row.first <= measure);
  let active = system?.page ?? 1;
  if (!system) for (let candidate = 2; candidate <= count && currentTime >= baseCue(candidate); candidate++) active = candidate;

  const register = useCallback((number: number, element: HTMLElement | null) => {
    if (element) nodes.current.set(number, element);
    else nodes.current.delete(number);
  }, []);

  const computeSystemTargetTop = useCallback((
    sys: ScoreSystem,
    pageTop: number,
    pageHeight: number,
    viewportHeight: number,
    progress = 0,
  ) => {
    const band = staffAt(sys, part);
    if (!band) {
      const travel = Math.max(0, (sys.y[1] - sys.y[0]) * pageHeight - viewportHeight * 0.75);
      const holdIntro = sys.first === 1 && currentTime < 2;
      return holdIntro ? 0 : pageTop + sys.y[0] * pageHeight - viewportHeight * 0.12 + progress * travel;
    }

    const soloBands = soloStaffBands(sys, part);
    if (soloBands.length > 0) {
      const topNorm = Math.min(band[0], ...soloBands.map(b => b[0]));
      const bottomNorm = Math.max(band[1], ...soloBands.map(b => b[1])) + 0.015;
      const topPx = pageTop + topNorm * pageHeight;
      const bottomPx = pageTop + bottomNorm * pageHeight;
      const spanPx = bottomPx - topPx;
      if (spanPx <= viewportHeight - 28) {
        return (topPx + bottomPx) / 2 - viewportHeight / 2;
      }
      const partBottomPx = pageTop + (band[1] + 0.015) * pageHeight;
      const partTopPx = pageTop + band[0] * pageHeight;
      const desired = partBottomPx - (viewportHeight - 44);
      return Math.min(desired, partTopPx - 14);
    }

    const anchor = (band[0] + band[1]) / 2;
    return pageTop + anchor * pageHeight - viewportHeight * 0.37;
  }, [part, currentTime]);

  const scrollToPageElement = useCallback((targetPage: number) => {
    if (!viewport) return;
    const element = nodes.current.get(targetPage);
    if (!element) return;
    changeFollow(false);
    const top = element.getBoundingClientRect().top - viewport.getBoundingClientRect().top + viewport.scrollTop - 6;
    viewport.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
    setPage(targetPage);
    setPageMenuOpen(false);
  }, [viewport, changeFollow]);

  const scrollToMeasureVisual = useCallback((targetMeasure: number) => {
    if (!viewport || !chart) return;
    const sys = chart.systems.findLast(row => row.first <= targetMeasure);
    if (!sys) return;
    const element = nodes.current.get(sys.page);
    if (!element) return;
    const pageTop = element.getBoundingClientRect().top - viewport.getBoundingClientRect().top + viewport.scrollTop;
    const targetTop = computeSystemTargetTop(sys, pageTop, element.offsetHeight, viewport.clientHeight, 0);
    viewport.scrollTo({ top: Math.max(0, targetTop), behavior: 'smooth' });
    setPage(sys.page);
  }, [viewport, chart, computeSystemTargetTop]);

  const scrollToActive = useCallback((instant: boolean) => {
    if (!viewport || !count) return;
    const element = nodes.current.get(active);
    if (!element) return;
    const top = element.getBoundingClientRect().top - viewport.getBoundingClientRect().top + viewport.scrollTop;
    let targetTop = top;
    if (system && chart) {
      const index = chart.systems.indexOf(system);
      const next = chart.systems[index + 1];
      const start = chart.times[system.first - 1];
      const end = next ? chart.times[next.first - 1] : chart.times.at(-1) ?? duration;
      const progress = duration > 0 ? clamp((currentTime - start) / Math.max(0.1, end - start), 0, 1) : 0;
      targetTop = computeSystemTargetTop(system, top, element.offsetHeight, viewport.clientHeight, progress);
    } else if (duration > 0) {
      const start = baseCue(active);
      const end = active < count ? baseCue(active + 1) : duration;
      const progress = clamp((currentTime - start) / Math.max(0.1, end - start), 0, 1);
      const travel = Math.max(0, element.offsetHeight + 8);
      targetTop = top + progress * travel - Math.min(30, viewport.clientHeight * 0.12);
    }
    const clamped = clamp(targetTop, 0, Math.max(0, viewport.scrollHeight - viewport.clientHeight));
    if (instant) {
      viewport.scrollTo({ top: clamped, behavior: 'instant' });
      setPage(active);
    } else {
      followTarget.current = clamped;
      viewport.dispatchEvent(new Event('vu-follow-target'));
      setPage(active);
    }
  }, [active, chart, count, currentTime, duration, system, viewport, computeSystemTargetTop]);

  const scrollToActiveRef = useRef(scrollToActive);
  scrollToActiveRef.current = scrollToActive;

  const syncedInitialPdf = useRef<PDFDocumentProxy | null>(null);
  useEffect(() => {
    if (!pdf || !count || !viewport || syncedInitialPdf.current === pdf) return;
    syncedInitialPdf.current = pdf;
    const paper = viewport.firstElementChild;
    let settled = false;
    let rafId = 0;
    const snap = () => {
      cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        if (!settled) scrollToActiveRef.current(true);
      });
    };
    snap();
    const observer = paper ? new ResizeObserver(snap) : undefined;
    if (paper && observer) observer.observe(paper);
    const done = window.setTimeout(() => { settled = true; observer?.disconnect(); }, 500);
    return () => { cancelAnimationFrame(rafId); window.clearTimeout(done); observer?.disconnect(); };
  }, [pdf, count, viewport]);

  useEffect(() => {
    if (!viewport || !count) return;
    let lastWidth = viewport.clientWidth;
    let rafId = 0;
    const observer = new ResizeObserver(() => {
      const nextWidth = viewport.clientWidth;
      if (nextWidth === lastWidth) return;
      lastWidth = nextWidth;
      cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        if (follow) scrollToActiveRef.current(true);
      });
    });
    observer.observe(viewport);
    return () => {
      cancelAnimationFrame(rafId);
      observer.disconnect();
    };
  }, [viewport, count, follow]);

  const lastMeasureRef = useRef(measure);
  useEffect(() => {
    const prev = lastMeasureRef.current;
    lastMeasureRef.current = measure;
    if (!follow && count && viewport && Math.abs(measure - prev) > 1) {
      scrollToActiveRef.current(true);
    }
  }, [measure, follow, count, viewport]);

  useEffect(() => {
    if (!follow || !viewport) return;
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let position = viewport.scrollTop;
    let last: number | undefined;
    const move = (now: number) => {
      if (followTarget.current === undefined) { scrollFrame.current = undefined; return; }
      const target = clamp(followTarget.current, 0, viewport.scrollHeight - viewport.clientHeight);
      const elapsed = last === undefined ? 16 : Math.min(48, now - last);
      last = now;
      if (reducedMotion) position = target;
      else position += (target - position) * (1 - Math.exp(-elapsed / 140));
      if (Math.abs(target - position) < 0.6) position = target;
      viewport.scrollTop = position;
      if (position !== target) scrollFrame.current = requestAnimationFrame(move);
      else scrollFrame.current = undefined;
    };
    const start = () => {
      if (scrollFrame.current !== undefined) return;
      position = viewport.scrollTop;
      last = undefined;
      scrollFrame.current = requestAnimationFrame(move);
    };
    viewport.addEventListener('vu-follow-target', start);
    start();
    return () => {
      viewport.removeEventListener('vu-follow-target', start);
      if (scrollFrame.current !== undefined) cancelAnimationFrame(scrollFrame.current);
      scrollFrame.current = undefined;
    };
  }, [follow, viewport]);

  useEffect(() => {
    if (!follow || !duration || !viewport || !count) return;
    scrollToActive(false);
  });

  function onScroll() {
    if (!viewport) return;
    onScrollChange?.(viewport.scrollTop > 12);
    if (follow) return;
    const top = viewport.getBoundingClientRect().top + Math.min(140, viewport.clientHeight * 0.3);
    let closest = 1;
    for (const [number, element] of nodes.current) {
      if (element.getBoundingClientRect().top > top) break;
      closest = number;
    }
    setPage(closest);
  }

  const onCompleteLoopMeasureRef = useRef(onCompleteLoopMeasure);
  onCompleteLoopMeasureRef.current = onCompleteLoopMeasure;

  const selectMeasureSingle = useCallback((number: number, anchor?: MeasureSelection['anchor']) => {
    if (onCompleteLoopMeasureRef.current?.(number)) {
      setSelection(undefined);
      setPinNoteMode(false);
      return;
    }
    setSelection({ measure: number, anchor });
    setPinNoteMode(false);
    if (!isMovingRef.current) {
      seekPlayheadRef.current(number);
    }
  }, []);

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

  const handleMeasureClick = useCallback((number: number, anchor: MeasureSelection['anchor']) => {
    if (consumeSuppressedClick()) return;
    selectMeasureSingle(number, anchor);
  }, [consumeSuppressedClick, selectMeasureSingle]);

  const toggleNoteSpot = useCallback((pageNum: number, x: number, y: number) => {
    const sysList = systemsByPage.get(pageNum) ?? [];
    const spotMeasure = measureAtPageCoords(sysList, x, y);
    const existing = noteSpots.find(s => s.page === pageNum && Math.hypot(s.x - x, s.y - y) < 0.025);
    const next = existing
      ? noteSpots.filter(s => s.id !== existing.id)
      : [...noteSpots, { id: `${pageNum}-${Date.now()}`, page: pageNum, x, y, measure: spotMeasure }];
    persistSpots(next);
  }, [noteSpots, persistSpots, systemsByPage]);

  const handlePinNoteAt = useCallback((pageNum: number, x: number, y: number) => {
    toggleNoteSpot(pageNum, x, y);
    setPinNoteMode(false);
  }, [toggleNoteSpot]);

  const handleMeasureDoubleClick = useCallback((number: number, pageNum: number, x: number, y: number) => {
    if (number > 0) {
      if (isMovingRef.current || selectedMeasureRef.current !== number) {
        seekPlayheadRef.current(number);
        setSelection(current => current?.measure === number ? current : { measure: number });
        return;
      }
    }
    toggleNoteSpot(pageNum, x, y);
  }, [toggleNoteSpot]);

  const removeSpot = useCallback((id: string) => {
    persistSpots(noteSpots.filter(s => s.id !== id));
  }, [noteSpots, persistSpots]);

  const handleAddStroke = useCallback((stroke: DrawStroke) => {
    persistStrokes([...drawStrokes, stroke]);
  }, [drawStrokes, persistStrokes]);

  const handleEraseAt = useCallback((pageNum: number, x: number, y: number) => {
    const filtered = drawStrokes.filter(stroke => {
      if (stroke.page !== pageNum) return true;
      return !stroke.points.some(([px, py]) => Math.hypot(px - x, py - y) < 0.022);
    });
    if (filtered.length !== drawStrokes.length) {
      persistStrokes(filtered);
    }
  }, [drawStrokes, persistStrokes]);

  const pageOptions = useMemo(() => {
    return Array.from({ length: count }, (_, idx) => {
      const num = idx + 1;
      const firstMeasure = systemsByPage.get(num)?.[0]?.first;
      const sec = firstMeasure && chart ? sectionAt(chart, firstMeasure)?.[1] : undefined;
      return { page: num, section: sec };
    });
  }, [count, systemsByPage, chart]);

  const selectedFlag = selectedMeasure ? flaggedMeasures.get(selectedMeasure) : undefined;
  const selectedMdMark = selectedMeasure ? mdMarksByMeasure.get(selectedMeasure) : undefined;
  const activeDrawColor = drawTool === 'highlighter' ? highlightColor : penColor;
  const pdfStrokesCount = drawStrokes.filter(s => s.page > 0).length;

  function undoPdfStroke() {
    const idx = drawStrokes.findLastIndex(s => s.page > 0);
    if (idx >= 0) persistStrokes(drawStrokes.filter((_, i) => i !== idx));
  }

  return (
    <section className="vu-score" ref={scoreRootRef} aria-label="Sheet music">
      <div className="vu-corner-left-bar">
        {count > 0 && (
          <div
            className="vu-corner-page-wrap"
            ref={pageMenuRef}
            onMouseEnter={() => setPageMenuOpen(true)}
            onMouseLeave={() => setPageMenuOpen(false)}
          >
            <button
              type="button"
              className="vu-corner-page"
              aria-label={`Page ${page} of ${count}. Select page.`}
              aria-expanded={pageMenuOpen}
              aria-haspopup="menu"
              onClick={() => setPageMenuOpen(open => !open)}
            >
              <span className="vu-position-count">{page}<span className="vu-position-total">/{count}</span></span>
              <ChevronDown size={11} aria-hidden="true" />
            </button>
            {pageMenuOpen && (
              <div className="vu-corner-menu" role="menu" aria-label="Jump to page">
                {pageOptions.map(opt => (
                  <button
                    key={opt.page}
                    type="button"
                    role="menuitem"
                    aria-current={opt.page === page ? 'page' : undefined}
                    onClick={() => scrollToPageElement(opt.page)}
                  >
                    <strong>Page {opt.page}</strong>
                    {opt.section && <span>{opt.section}</span>}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        <CornerDrawControl
          drawOpen={drawOpen}
          drawTool={drawTool}
          activeColor={activeDrawColor}
          canUndo={pdfStrokesCount > 0}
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
          onUndo={undoPdfStroke}
          onClear={() => persistStrokes(drawStrokes.filter(s => s.page === 0))}
        />
      </div>

      <div
        className="vu-corner-zoom-wrap"
        ref={zoomMenuRef}
        onMouseEnter={() => setZoomMenuOpen(true)}
        onMouseLeave={() => setZoomMenuOpen(false)}
      >
        <div className="vu-corner-zoom" aria-label="Zoom">
          <button type="button" aria-label="Zoom out" onClick={() => setZoom(v => Math.max(60, v - 15))} disabled={zoom <= 60}>
            <Minus size={14} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="vu-zoom-percent-btn"
            aria-label="Choose zoom percentage"
            aria-expanded={zoomMenuOpen}
            onClick={() => setZoomMenuOpen(open => !open)}
          >
            {zoom}%
          </button>
          <button type="button" aria-label="Zoom in" onClick={() => setZoom(v => Math.min(200, v + 15))} disabled={zoom >= 200}>
            <Plus size={14} aria-hidden="true" />
          </button>
        </div>
        {zoomMenuOpen && (
          <div className="vu-corner-menu is-right" role="menu" aria-label="Zoom presets">
            {ZOOM_PRESETS.map(preset => (
              <button
                key={preset}
                type="button"
                role="menuitem"
                aria-current={preset === zoom ? 'true' : undefined}
                onClick={() => { setZoom(preset); setZoomMenuOpen(false); }}
              >
                {preset === 100 ? '100% (Fit)' : `${preset}%`}
              </button>
            ))}
          </div>
        )}
      </div>

      <CornerMeasureControl
        measure={measure}
        totalMeasures={totalMeasures}
        directorMode={directorMode}
        isMoving={isMoving}
        onSelectAndScroll={parsed => {
          setSelection({ measure: parsed });
          if (!isMoving) seekPlayhead(parsed);
          else {
            changeFollow(false);
            scrollToMeasureVisual(parsed);
          }
        }}
        onScrubMeasure={targetM => {
          changeFollow(true);
          seekPlayhead(targetM);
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
          <span>Loop from m. {pendingLoopMeasure} — click another measure</span>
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
        <button type="button" className="vu-resume-follow" onClick={() => { changeFollow(true); scrollToActive(false); }}>
          <LocateFixed size={14} aria-hidden="true" /> Follow music
        </button>
      )}

      <FloatingMeasureOverlay
        scoreRootRef={scoreRootRef}
        scrollContainer={viewport}
        hasMeasureGrid={Boolean(chart?.systems.length)}
        selection={selection}
        flag={selectedFlag}
        mdMark={selectedMdMark}
        isMoving={isMoving}
        directorMode={directorMode}
        pinningNote={pinNoteMode}
        onStartPinNote={() => { setDrawOpen(false); setDrawTool(null); setPinNoteMode(p => !p); }}
        onJumpMeasure={m => { seekPlayhead(m); changeFollow(true); }}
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
        className="vu-score-viewport"
        ref={setViewport}
        data-dragging-loop={draggingLoop || undefined}
        onScroll={onScroll}
        onWheel={event => { if (!event.ctrlKey && event.deltaY && follow) changeFollow(false); }}
        onTouchMove={() => { if (!draggingLoop && follow && (!drawTool || penDetected)) changeFollow(false); }}
        onKeyDown={event => { if (['ArrowDown', 'ArrowUp', 'PageDown', 'PageUp', 'Home', 'End'].includes(event.key) && follow) changeFollow(false); }}
        tabIndex={0}
        aria-label="Scroll through score"
      >
        {!count && <p className="vu-score-message" role="status">{failure ? <>Couldn’t load the score. <a href={fileUrl(file.key)} target="_blank" rel="noreferrer">Open PDF</a></> : 'Loading score…'}</p>}
        {pdf && <div className="vu-score-paper" style={{ '--score-zoom': zoom / 100 } as React.CSSProperties}>
          {Array.from({ length: count }, (_, index) => {
            const pageNum = index + 1;
            return (
              <ScorePage
                key={pageNum}
                page={pageNum}
                pdf={pdf}
                viewport={viewport}
                register={register}
                systems={systemsByPage.get(pageNum) ?? noSystems}
                part={part}
                activeMeasure={pageNum === system?.page ? measure : 0}
                selectedMeasure={selectedMeasure}
                loopMeasures={loopMeasures}
                pendingLoopMeasure={pendingLoopMeasure}
                dragLoopMeasures={dragRange}
                flaggedMeasures={flaggedMeasures}
                mdMarksByMeasure={mdMarksByMeasure}
                showMdMarks={showMdMarks}
                heatmapOn={heatmapOn}
                heatByMeasure={heatByMeasure}
                maxHeat={maxHeat}
                heatmapSpots={heatmapSpots.filter(s => s.page === pageNum)}
                pinNoteMode={pinNoteMode}
                drawTool={drawTool}
                drawColor={activeDrawColor}
                penDetected={penDetected}
                onPenDetected={() => setPenDetected(true)}
                noteSpots={noteSpots.filter(s => s.page === pageNum)}
                pageStrokes={drawStrokes.filter(s => s.page === pageNum)}
                onAddStroke={handleAddStroke}
                onEraseAt={handleEraseAt}
                onMeasurePointerDown={handleMeasurePointerDown}
                onMeasureClick={handleMeasureClick}
                onMeasureDoubleClick={handleMeasureDoubleClick}
                onPinNoteAt={handlePinNoteAt}
                onSpotClick={removeSpot}
              />
            );
          })}
        </div>}
      </div>
    </section>
  );
}
