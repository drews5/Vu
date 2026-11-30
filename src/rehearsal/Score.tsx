import { memo, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import {
  Bookmark, ChevronDown, Eraser, Highlighter, LocateFixed, Minus,
  PenLine, Pencil, Plus, SlidersHorizontal, Trash2, Undo2,
} from 'lucide-react';
import { getDocument, GlobalWorkerOptions, type PDFDocumentProxy } from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { ProblemMeasureStat, ProblemSpotCoord } from '../memberHub/api';
import { fileUrl, readSetting, saveSetting, type MusicFile } from './catalog';
import { sectionAt, soloStaffBands, staffAt, type Chart, type ScoreSystem } from './chart';
import {
  normalizeDrawStrokes, normalizeNoteSpots, simplifyStrokePoints, strokeToSvgPath,
  type DrawStroke, type DrawTool, type DynamicKind, type MeasureDynamicMark, type NoteSpot,
} from './director';
import { MeasurePill } from './MeasurePill';
import { usePracticeSettings } from './settings';
import type { PracticeBookmark } from './targets';

GlobalWorkerOptions.workerSrc = workerUrl;

const ZOOM_PRESETS = [75, 90, 100, 115, 130, 150, 175, 200];
const PEN_COLORS = [
  { value: '#1e3854', label: 'Navy ink' },
  { value: '#c53030', label: 'Red ink' },
  { value: '#2563eb', label: 'Blue ink' },
];
const HIGHLIGHT_COLORS = [
  { value: '#facc15', label: 'Yellow highlighter' },
  { value: '#60a5fa', label: 'Blue highlighter' },
];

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

type PageProps = {
  pdf: PDFDocumentProxy;
  page: number;
  viewport: HTMLDivElement | null;
  register: (page: number, node: HTMLElement | null) => void;
  systems: ScoreSystem[];
  activeMeasure: number;
  selectedMeasure?: number;
  loopMeasures: [number, number] | null;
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
  stylusOnly: boolean;
  isMoving: boolean;
  directorMode: boolean;
  onAddStroke: (stroke: DrawStroke) => void;
  onEraseAt: (page: number, x: number, y: number) => void;
  onMeasureClick: (measure: number) => void;
  onMeasureDoubleClick: (measure: number, pageNum: number, x: number, y: number) => void;
  onPinNoteAt: (pageNum: number, x: number, y: number) => void;
  onSpotClick: (id: string) => void;
  selectedAnchor?: {
    measure: number;
    topPct: number;
    leftPct: number;
  };
  selectedFlag?: PracticeBookmark;
  selectedMdMark?: MeasureDynamicMark;
  onStartPinNote: () => void;
  onJumpMeasure: (measure: number) => void;
  onToggleBookmark: (measure: number, note?: string) => void;
  onRemoveBookmark: (measure: number) => void;
  onSetMdMark?: (measure: number, kind: DynamicKind, label: string, note?: string) => void;
  onRemoveMdMark?: (measure: number) => void;
  onLoopMeasure: (measure: number) => void;
  onClosePill: () => void;
};

const ScorePage = memo(function ScorePage({
  pdf, page, viewport, register, systems, activeMeasure, selectedMeasure,
  loopMeasures, flaggedMeasures, mdMarksByMeasure, showMdMarks,
  heatmapOn, heatByMeasure, maxHeat, heatmapSpots,
  noteSpots, pageStrokes, part, pinNoteMode,
  drawTool, drawColor, stylusOnly, isMoving, directorMode,
  onAddStroke, onEraseAt, onMeasureClick, onMeasureDoubleClick, onPinNoteAt, onSpotClick,
  selectedAnchor, selectedFlag, selectedMdMark,
  onStartPinNote, onJumpMeasure, onToggleBookmark, onRemoveBookmark,
  onSetMdMark, onRemoveMdMark, onLoopMeasure, onClosePill,
}: PageProps) {
  const [visible, setVisible] = useState(page === 1);
  const [aspect, setAspect] = useState(612 / 792);
  const [failed, setFailed] = useState(false);
  const [draftPoints, setDraftPoints] = useState<[number, number][] | null>(null);
  const node = useRef<HTMLElement | null>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const activePointerId = useRef<number | null>(null);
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

  function handlePointerDown(event: React.PointerEvent<HTMLElement>) {
    if (!drawTool) return;
    if (event.target instanceof Element && event.target.closest('.vu-measure-pill-wrap, .vu-note-spot')) return;
    if (stylusOnly && event.pointerType !== 'pen') return;
    if (event.button !== 0 && event.pointerType === 'mouse') return;
    const coords = getCoords(event.clientX, event.clientY);
    if (!coords) return;
    event.preventDefault();
    event.stopPropagation();
    activePointerId.current = event.pointerId;
    try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* Optional on synthetic events. */ }
    if (drawTool === 'eraser') {
      onEraseAt(page, coords[0], coords[1]);
      return;
    }
    draftRef.current = [coords];
    setDraftPoints([coords]);
  }

  function handlePointerMove(event: React.PointerEvent<HTMLElement>) {
    if (!drawTool || activePointerId.current !== event.pointerId) return;
    const coords = getCoords(event.clientX, event.clientY);
    if (!coords) return;
    event.preventDefault();
    if (drawTool === 'eraser') {
      onEraseAt(page, coords[0], coords[1]);
      return;
    }
    const prev = draftRef.current[draftRef.current.length - 1];
    if (!prev || Math.hypot(coords[0] - prev[0], coords[1] - prev[1]) >= 0.002) {
      draftRef.current = [...draftRef.current, coords];
      setDraftPoints(draftRef.current);
    }
  }

  function finishStroke(event: React.PointerEvent<HTMLElement>) {
    if (activePointerId.current !== event.pointerId) return;
    activePointerId.current = null;
    try { event.currentTarget.releasePointerCapture(event.pointerId); } catch { /* Ignore */ }
    if (drawTool && drawTool !== 'eraser' && draftRef.current.length > 0) {
      const simplified = simplifyStrokePoints(draftRef.current);
      onAddStroke({
        id: `${page}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        page,
        tool: drawTool,
        color: drawColor,
        width: drawTool === 'highlighter' ? 16 : 2.5,
        points: simplified,
      });
    }
    draftRef.current = [];
    setDraftPoints(null);
  }

  const anchorStyle: CSSProperties | undefined = selectedAnchor ? (() => {
    const leftPct = selectedAnchor.leftPct;
    const base: CSSProperties = { top: `${selectedAnchor.topPct}%` };
    if (leftPct < 24) return { ...base, left: '8px', transform: 'none' };
    if (leftPct > 76) return { ...base, right: '8px', left: 'auto', transform: 'none' };
    return { ...base, left: `${leftPct}%`, transform: 'translateX(-50%)' };
  })() : undefined;

  return (
    <figure
      className="vu-score-page"
      ref={bind}
      style={{ aspectRatio: aspect }}
      data-has-pill={Boolean(selectedAnchor) || undefined}
      data-pin-mode={pinNoteMode || undefined}
      data-draw-mode={drawTool && !stylusOnly ? drawTool : undefined}
      data-stylus-only={drawTool && stylusOnly ? 'true' : undefined}
      onPointerDownCapture={stylusOnly && drawTool ? handlePointerDown : undefined}
      onPointerMoveCapture={stylusOnly && drawTool ? handlePointerMove : undefined}
      onPointerUpCapture={stylusOnly && drawTool ? finishStroke : undefined}
      onPointerCancelCapture={stylusOnly && drawTool ? finishStroke : undefined}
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
            const soloBands = band ? soloStaffBands(system, part) : [];
            return (
              <g key={system.first}>
                {soloBands.map((soloBand, idx) => (
                  <rect
                    key={`solo-${idx}`}
                    className="vu-svg-solo-edge"
                    x={Math.max(2, system.x[0] * 1000 - 5)}
                    y={soloBand[0] * 1000}
                    width={3}
                    height={(soloBand[1] - soloBand[0]) * 1000}
                    rx={1.5}
                  />
                ))}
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
                  const inLoop = Boolean(loopMeasures && measure >= loopMeasures[0] && measure <= loopMeasures[1]);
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
                        data-loop={inLoop || undefined}
                        x={x} y={y} width={w} height={h} rx={2} />
                      {active && (
                        <rect className="vu-svg-active-edge"
                          x={x} y={y} width={4} height={h} rx={1.5} />
                      )}
                      {(selected || inLoop) && (
                        <path
                          className={selected ? 'vu-svg-selected-frame' : 'vu-svg-loop-frame'}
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
          {draftPoints && drawTool && drawTool !== 'eraser' && (
            <path
              d={strokeToSvgPath(draftPoints, 1000, 1000)}
              fill="none"
              stroke={drawColor}
              strokeWidth={drawTool === 'highlighter' ? 16 : 2.5}
              strokeLinecap="round"
              strokeLinejoin="round"
              className={drawTool === 'highlighter' ? 'vu-draw-highlighter' : 'vu-draw-pen'}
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
            const flag = flaggedMeasures.get(measure);
            const mdMark = showMdMarks ? mdMarksByMeasure.get(measure) : undefined;
            const heat = heatmapOn ? heatByMeasure.get(measure) : undefined;
            return (
              <button key={measure} type="button" className="vu-score-bar"
                tabIndex={active ? 0 : -1}
                aria-label={'Measure ' + measure + (flag?.note ? ': ' + flag.note : flag ? ' (bookmarked)' : '') + (mdMark ? ` · MD ${mdMark.label}` : '')}
                onClick={event => {
                  if (pinNoteMode || (drawTool && !stylusOnly)) return;
                  event.stopPropagation();
                  onMeasureClick(measure);
                }}
                onDoubleClick={event => {
                  if (pinNoteMode || drawTool) return;
                  event.stopPropagation();
                  const coords = getCoords(event.clientX, event.clientY);
                  if (coords) onMeasureDoubleClick(measure, page, coords[0], coords[1]);
                }}
                style={{
                  top: target[0] * 100 + '%', height: (target[1] - target[0]) * 100 + '%',
                  left: left * 100 + '%', width: (system.x[index + 1] - left) * 100 + '%',
                }}>
                {flag && (
                  <span className="vu-bar-flag" title={flag.note || 'Bookmarked'}>
                    <Bookmark size={11} fill="currentColor" />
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

      {drawTool && !stylusOnly && (
        <div
          className="vu-draw-capture"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={finishStroke}
          onPointerCancel={finishStroke}
          aria-label="Drawing surface"
        />
      )}

      {selectedAnchor && (
        <MeasurePill
          key={selectedAnchor.measure}
          measure={selectedAnchor.measure}
          flag={selectedFlag}
          mdMark={selectedMdMark}
          isMoving={isMoving}
          directorMode={directorMode}
          pinningNote={pinNoteMode}
          anchored
          anchorStyle={anchorStyle}
          onStartPinNote={onStartPinNote}
          onJumpMeasure={onJumpMeasure}
          onToggleBookmark={onToggleBookmark}
          onRemoveBookmark={onRemoveBookmark}
          onSetMdMark={onSetMdMark}
          onRemoveMdMark={onRemoveMdMark}
          onLoop={onLoopMeasure}
          onClose={onClosePill}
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
  loopMeasure: (measure: number) => void;
  follow: boolean;
  changeFollow: (next: boolean) => void;
  currentTime: number;
  duration: number;
};

const noSystems: ScoreSystem[] = [];
const estimate = (page: number, pages: number, duration: number) => duration * (page - 1) / pages;
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

export function Score({
  songId, file, chart, part, measure, loopMeasures, bookmarks, mdMarks, showMdMarks,
  heatmapOn, problemMeasures, heatmapSpots,
  isMoving, directorMode, seekPlayhead, toggleMeasureBookmark, removeMeasureBookmark,
  onSetMdMark, onRemoveMdMark, onNudgeMeasureTime, onSpotsChange, loopMeasure, follow, changeFollow, currentTime, duration,
}: ScoreProps) {
  const { read: readSettingAccount, save: saveSettingAccount } = usePracticeSettings();
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null);
  const [failure, setFailure] = useState(false);
  const [viewport, setViewport] = useState<HTMLDivElement | null>(null);
  const [page, setPage] = useState(1);
  const [zoom, setZoom] = useState(100);
  const [pageMenuOpen, setPageMenuOpen] = useState(false);
  const [zoomMenuOpen, setZoomMenuOpen] = useState(false);
  const [editingMeasure, setEditingMeasure] = useState(false);
  const [measureInput, setMeasureInput] = useState('');
  const [sliderOpen, setSliderOpen] = useState(() => readSettingAccount('measure-slider', true));
  const [selectedMeasure, setSelectedMeasure] = useState<number>();
  const [pinNoteMode, setPinNoteMode] = useState(false);

  const [drawOpen, setDrawOpen] = useState(false);
  const [drawTool, setDrawTool] = useState<DrawTool | null>(null);
  const [penColor, setPenColor] = useState(PEN_COLORS[0].value);
  const [highlightColor, setHighlightColor] = useState(HIGHLIGHT_COLORS[0].value);
  const [stylusOnly, setStylusOnly] = useState(() => readSetting('stylus-only', false));

  const [noteSpots, setNoteSpots] = useState<NoteSpot[]>(() => {
    const fromAccount = normalizeNoteSpots(readSettingAccount('offset:' + songId, null));
    if (fromAccount.length > 0) return fromAccount;
    const legacy = normalizeNoteSpots(readSetting('note-spots:' + songId, []));
    return legacy;
  });

  const [drawStrokes, setDrawStrokes] = useState<DrawStroke[]>(() =>
    normalizeDrawStrokes(readSettingAccount('cues:' + songId, null)),
  );

  const nodes = useRef(new Map<number, HTMLElement>());
  const followTarget = useRef<number>();
  const scrollFrame = useRef<number>();
  const pageMenuRef = useRef<HTMLDivElement>(null);
  const zoomMenuRef = useRef<HTMLDivElement>(null);
  const drawMenuRef = useRef<HTMLDivElement>(null);
  const seekPlayheadRef = useRef(seekPlayhead);
  seekPlayheadRef.current = seekPlayhead;
  const isMovingRef = useRef(isMoving);
  isMovingRef.current = isMoving;
  const selectedMeasureRef = useRef(selectedMeasure);
  selectedMeasureRef.current = selectedMeasure;
  const totalMeasures = chart ? chart.times.length - 1 : 0;

  // Migrate legacy local note-spots into synced account setting once
  useEffect(() => {
    const current = normalizeNoteSpots(readSettingAccount('offset:' + songId, null));
    if (current.length === 0) {
      const legacy = normalizeNoteSpots(readSetting('note-spots:' + songId, []));
      if (legacy.length > 0) {
        saveSettingAccount('offset:' + songId, legacy);
      }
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

  useEffect(() => {
    if (!pageMenuOpen && !zoomMenuOpen) return;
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
      }
    }
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [pageMenuOpen, zoomMenuOpen]);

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
      // If zoomed too tightly for both to fit, keep user's part fully visible at lower third so max solo lines stay visible above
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
    if (!viewport || follow) return;
    const top = viewport.getBoundingClientRect().top + Math.min(140, viewport.clientHeight * 0.3);
    let closest = 1;
    for (const [number, element] of nodes.current) {
      if (element.getBoundingClientRect().top > top) break;
      closest = number;
    }
    setPage(closest);
  }

  const handleMeasureClick = useCallback((number: number) => {
    setSelectedMeasure(number);
    setPinNoteMode(false);
    if (!isMovingRef.current) {
      seekPlayheadRef.current(number);
    }
  }, []);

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
        setSelectedMeasure(number);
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

  const selectedAnchorInfo = useMemo(() => {
    if (selectedMeasure === undefined || !chart) return null;
    const sys = chart.systems.findLast(row => row.first <= selectedMeasure);
    if (!sys) return null;
    const idx = selectedMeasure - sys.first;
    if (idx < 0 || idx >= sys.x.length - 1) return null;
    const band = staffAt(sys, part) ?? sys.y;
    const leftPct = ((sys.x[idx] + sys.x[idx + 1]) / 2) * 100;
    const topPct = Math.min(94, (band[1] + 0.014) * 100);
    return { page: sys.page, measure: selectedMeasure, leftPct, topPct };
  }, [selectedMeasure, chart, part]);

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
    <section className="vu-score" aria-label="Sheet music">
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
            aria-label="Select page"
            aria-expanded={pageMenuOpen}
            aria-haspopup="menu"
            onClick={() => setPageMenuOpen(open => !open)}
          >
            <span>{page} / {count}</span>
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

      {/* Draw toolbar toggle */}
      <div className="vu-corner-draw-wrap" ref={drawMenuRef}>
        <button
          type="button"
          className={drawOpen ? 'vu-corner-draw is-active' : 'vu-corner-draw'}
          aria-expanded={drawOpen}
          onClick={() => {
            const next = !drawOpen;
            setDrawOpen(next);
            if (next) setPinNoteMode(false);
            if (next && !drawTool) setDrawTool('pen');
            if (!next) setDrawTool(null);
          }}
        >
          <PenLine size={13} aria-hidden="true" />
          <span>{drawOpen ? 'Done' : 'Draw'}</span>
        </button>

        {drawOpen && (
          <div className="vu-draw-toolbar" role="toolbar" aria-label="Drawing tools">
            <button
              type="button"
              aria-pressed={drawTool === 'pen'}
              title="Pen"
              onClick={() => setDrawTool('pen')}
            >
              <Pencil size={14} />
            </button>
            <button
              type="button"
              aria-pressed={drawTool === 'highlighter'}
              title="Highlighter"
              onClick={() => setDrawTool('highlighter')}
            >
              <Highlighter size={14} />
            </button>
            <button
              type="button"
              aria-pressed={drawTool === 'eraser'}
              title="Eraser"
              onClick={() => setDrawTool('eraser')}
            >
              <Eraser size={14} />
            </button>

            {(drawTool === 'pen' || drawTool === 'highlighter') && (
              <div className="vu-draw-colors" role="group" aria-label="Ink color">
                {(drawTool === 'highlighter' ? HIGHLIGHT_COLORS : PEN_COLORS).map(c => (
                  <button
                    key={c.value}
                    type="button"
                    aria-label={c.label}
                    aria-pressed={activeDrawColor === c.value}
                    className="vu-draw-swatch"
                    style={{ background: c.value }}
                    onClick={() => {
                      if (drawTool === 'highlighter') setHighlightColor(c.value);
                      else setPenColor(c.value);
                    }}
                  />
                ))}
              </div>
            )}

            <button
              type="button"
              className="vu-draw-stylus-btn"
              aria-pressed={stylusOnly}
              title="Only draw with Apple Pencil / stylus so fingers still scroll"
              onClick={() => {
                const next = !stylusOnly;
                setStylusOnly(next);
                saveSetting('stylus-only', next);
              }}
            >
              Pencil only
            </button>

            <button
              type="button"
              title="Undo last stroke"
              aria-label="Undo last stroke"
              disabled={!pdfStrokesCount}
              onClick={undoPdfStroke}
            >
              <Undo2 size={14} />
            </button>
            <button
              type="button"
              title="Clear all drawings"
              aria-label="Clear all drawings"
              disabled={!pdfStrokesCount}
              onClick={() => persistStrokes(drawStrokes.filter(s => s.page === 0))}
            >
              <Trash2 size={14} />
            </button>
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
          <button type="button" aria-label="Zoom out" onClick={() => setZoom(v => Math.max(60, v - 15))} disabled={zoom <= 60}>
            <Minus size={14} />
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
            <Plus size={14} />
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

      {totalMeasures > 0 && (
        <div className="vu-corner-measure-wrap">
          <div className="vu-corner-measure-row">
            {!editingMeasure ? (
              <button
                type="button"
                className="vu-corner-measure"
                title="Click to jump or edit measure"
                aria-label={`Measure ${measure} of ${totalMeasures}. Click to edit.`}
                onClick={() => { setMeasureInput(String(measure)); setEditingMeasure(true); }}
              >
                <strong>m. {measure}</strong>
                <span>/ {totalMeasures}</span>
              </button>
            ) : (
              <form
                className="vu-corner-measure-edit"
                onSubmit={event => {
                  event.preventDefault();
                  const parsed = Number(measureInput);
                  if (Number.isInteger(parsed) && parsed >= 1 && parsed <= totalMeasures) {
                    setSelectedMeasure(parsed);
                    if (!isMoving) seekPlayhead(parsed);
                    else {
                      changeFollow(false);
                      scrollToMeasureVisual(parsed);
                    }
                  }
                  setEditingMeasure(false);
                }}
              >
                <span>m.</span>
                <input
                  type="number"
                  min={1}
                  max={totalMeasures}
                  autoFocus
                  aria-label="Measure number"
                  value={measureInput}
                  onChange={event => setMeasureInput(event.target.value)}
                />
                {directorMode && onNudgeMeasureTime && measure > 1 && (
                  <div className="vu-measure-nudge" title="Shift active measure cue timing">
                    <button type="button" onClick={() => onNudgeMeasureTime(measure, -0.15)}>-0.15s</button>
                    <button type="button" onClick={() => onNudgeMeasureTime(measure, 0.15)}>+0.15s</button>
                  </div>
                )}
                <button type="submit" className="vu-measure-go">Go</button>
                <button type="button" className="vu-measure-cancel" aria-label="Close" onClick={() => setEditingMeasure(false)}>×</button>
              </form>
            )}
            <button
              type="button"
              className="vu-measure-slider-toggle"
              aria-pressed={sliderOpen}
              aria-label="Toggle measure slider"
              title="Toggle measure slider"
              onClick={() => {
                const next = !sliderOpen;
                setSliderOpen(next);
                saveSettingAccount('measure-slider', next);
              }}
            >
              <SlidersHorizontal size={13} />
            </button>
          </div>
          {sliderOpen && (
            <div className="vu-measure-slider-box">
              <input
                type="range"
                aria-label="Slide through measures"
                min={1}
                max={totalMeasures}
                step={1}
                value={Math.min(totalMeasures, Math.max(1, measure))}
                onChange={event => {
                  const targetM = Number(event.target.value);
                  if (targetM !== measure) {
                    changeFollow(true);
                    seekPlayhead(targetM);
                  }
                }}
              />
            </div>
          )}
        </div>
      )}

      {!follow && selectedMeasure === undefined && (
        <button type="button" className="vu-resume-follow" onClick={() => { changeFollow(true); scrollToActive(false); }}>
          <LocateFixed size={14} /> Follow music
        </button>
      )}

      {selectedMeasure !== undefined && !selectedAnchorInfo && (
        <MeasurePill
          key={selectedMeasure}
          measure={selectedMeasure}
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
          onLoop={loopMeasure}
          onClose={() => { setSelectedMeasure(undefined); setPinNoteMode(false); }}
        />
      )}

      <div className="vu-score-viewport" ref={setViewport} onScroll={onScroll}
        onWheel={event => { if (!event.ctrlKey && event.deltaY && follow) changeFollow(false); }}
        onTouchMove={() => { if (follow && (!drawTool || stylusOnly)) changeFollow(false); }}
        onKeyDown={event => { if (['ArrowDown', 'ArrowUp', 'PageDown', 'PageUp', 'Home', 'End'].includes(event.key) && follow) changeFollow(false); }}
        tabIndex={0} aria-label="Scroll through score">
        {!count && <p className="vu-score-message" role="status">{failure ? <>Couldn’t load the score. <a href={fileUrl(file.key)} target="_blank" rel="noreferrer">Open PDF</a></> : 'Loading score…'}</p>}
        {pdf && <div className="vu-score-paper" style={{ '--score-zoom': zoom / 100 } as React.CSSProperties}>
          {Array.from({ length: count }, (_, index) => {
            const pageNum = index + 1;
            const anchorForPage = selectedAnchorInfo && selectedAnchorInfo.page === pageNum
              ? { measure: selectedAnchorInfo.measure, topPct: selectedAnchorInfo.topPct, leftPct: selectedAnchorInfo.leftPct }
              : undefined;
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
                stylusOnly={stylusOnly}
                isMoving={isMoving}
                directorMode={directorMode}
                noteSpots={noteSpots.filter(s => s.page === pageNum)}
                pageStrokes={drawStrokes.filter(s => s.page === pageNum)}
                onAddStroke={handleAddStroke}
                onEraseAt={handleEraseAt}
                onMeasureClick={handleMeasureClick}
                onMeasureDoubleClick={handleMeasureDoubleClick}
                onPinNoteAt={handlePinNoteAt}
                onSpotClick={removeSpot}
                selectedAnchor={anchorForPage}
                selectedFlag={selectedFlag}
                selectedMdMark={selectedMdMark}
                onStartPinNote={() => { setDrawOpen(false); setDrawTool(null); setPinNoteMode(p => !p); }}
                onJumpMeasure={m => { seekPlayhead(m); changeFollow(true); }}
                onToggleBookmark={toggleMeasureBookmark}
                onRemoveBookmark={removeMeasureBookmark}
                onSetMdMark={onSetMdMark}
                onRemoveMdMark={onRemoveMdMark}
                onLoopMeasure={loopMeasure}
                onClosePill={() => { setSelectedMeasure(undefined); setPinNoteMode(false); }}
              />
            );
          })}
        </div>}
      </div>
    </section>
  );
}
