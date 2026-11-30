import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { Eraser, Highlighter, PenLine, Pencil, Trash2, Undo2, X } from 'lucide-react';
import type { DrawTool, DynamicKind, MeasureDynamicMark } from './director';
import { MeasurePill } from './MeasurePill';
import type { PracticeBookmark } from './targets';

export const PEN_COLORS = [
  { value: '#1e3854', label: 'Navy ink' },
  { value: '#c53030', label: 'Red ink' },
  { value: '#2563eb', label: 'Blue ink' },
];

export const HIGHLIGHT_COLORS = [
  { value: '#facc15', label: 'Yellow highlighter' },
  { value: '#60a5fa', label: 'Blue highlighter' },
];

export function CornerMeasureControl({
  measure,
  totalMeasures,
  directorMode,
  isMoving,
  onSelectAndScroll,
  onScrubMeasure,
  onNudgeMeasureTime,
}: {
  measure: number;
  totalMeasures: number;
  directorMode: boolean;
  isMoving: boolean;
  onSelectAndScroll: (m: number) => void;
  onScrubMeasure: (m: number) => void;
  onNudgeMeasureTime?: (measure: number, deltaSeconds: number) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [inputVal, setInputVal] = useState(String(measure));
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!editing) setInputVal(String(measure));
  }, [measure, editing]);

  useEffect(() => {
    if (!editing) return;
    function onPointer(event: PointerEvent) {
      if (event.target instanceof Node && !wrapRef.current?.contains(event.target)) {
        setEditing(false);
      }
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape') setEditing(false);
    }
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [editing]);

  if (totalMeasures <= 0) return null;

  return (
    <div className="vu-corner-measure-wrap" ref={wrapRef}>
      {!editing ? (
        <button
          type="button"
          className="vu-corner-measure"
          title="Jump or scrub measures"
          aria-label={`Measure ${measure} of ${totalMeasures}. Click to jump or scrub.`}
          onClick={() => {
            setInputVal(String(measure));
            setEditing(true);
          }}
        >
          <strong>m. {measure}</strong>
          <span>/ {totalMeasures}</span>
        </button>
      ) : (
        <div className="vu-corner-measure-popover" role="dialog" aria-label="Jump to measure">
          <form
            className="vu-corner-measure-edit"
            onSubmit={event => {
              event.preventDefault();
              const parsed = Number(inputVal);
              if (Number.isInteger(parsed) && parsed >= 1 && parsed <= totalMeasures) {
                onSelectAndScroll(parsed);
              }
              setEditing(false);
            }}
          >
            <span>m.</span>
            <input
              type="number"
              min={1}
              max={totalMeasures}
              autoFocus
              aria-label="Measure number"
              value={inputVal}
              onChange={event => setInputVal(event.target.value)}
            />
            {directorMode && onNudgeMeasureTime && measure > 1 && (
              <div className="vu-measure-nudge" title="Shift active measure cue timing">
                <button type="button" onClick={() => onNudgeMeasureTime(measure, -0.15)}>-0.15s</button>
                <button type="button" onClick={() => onNudgeMeasureTime(measure, 0.15)}>+0.15s</button>
              </div>
            )}
            <button type="submit" className="vu-measure-go">Go</button>
            <button
              type="button"
              className="vu-measure-cancel"
              aria-label="Close"
              title="Close"
              onClick={() => setEditing(false)}
            >
              <X size={13} aria-hidden="true" />
            </button>
          </form>
          <div className="vu-measure-scrub-row">
            <input
              type="range"
              aria-label="Scrub measures"
              min={1}
              max={totalMeasures}
              step={1}
              value={Math.min(totalMeasures, Math.max(1, Number(inputVal) || measure))}
              onChange={event => {
                const targetM = Number(event.target.value);
                setInputVal(String(targetM));
                if (!isMoving || targetM !== measure) {
                  onScrubMeasure(targetM);
                }
              }}
            />
          </div>
        </div>
      )}
    </div>
  );
}

export function CornerDrawControl({
  drawOpen,
  drawTool,
  activeColor,
  canUndo,
  onToggleOpen,
  onSelectTool,
  onSelectColor,
  onUndo,
  onClear,
}: {
  drawOpen: boolean;
  drawTool: DrawTool | null;
  activeColor: string;
  canUndo: boolean;
  onToggleOpen: () => void;
  onSelectTool: (tool: DrawTool) => void;
  onSelectColor: (color: string) => void;
  onUndo: () => void;
  onClear: () => void;
}) {
  return (
    <div className="vu-corner-draw-wrap">
      <button
        type="button"
        className={drawOpen ? 'vu-corner-draw is-active' : 'vu-corner-draw'}
        aria-expanded={drawOpen}
        aria-label={drawOpen ? 'Exit drawing mode' : 'Draw on score'}
        title={drawOpen ? 'Exit drawing mode' : 'Draw on score'}
        onClick={onToggleOpen}
      >
        <PenLine size={14} aria-hidden="true" />
      </button>

      {drawOpen && (
        <div className="vu-draw-toolbar" role="toolbar" aria-label="Drawing tools">
          <button
            type="button"
            aria-pressed={drawTool === 'pen'}
            aria-label="Pen"
            title="Pen"
            onClick={() => onSelectTool('pen')}
          >
            <Pencil size={14} aria-hidden="true" />
          </button>
          <button
            type="button"
            aria-pressed={drawTool === 'highlighter'}
            aria-label="Highlighter"
            title="Highlighter"
            onClick={() => onSelectTool('highlighter')}
          >
            <Highlighter size={14} aria-hidden="true" />
          </button>
          <button
            type="button"
            aria-pressed={drawTool === 'eraser'}
            aria-label="Eraser"
            title="Eraser"
            onClick={() => onSelectTool('eraser')}
          >
            <Eraser size={14} aria-hidden="true" />
          </button>

          {(drawTool === 'pen' || drawTool === 'highlighter') && (
            <div className="vu-draw-colors" role="group" aria-label="Ink color">
              {(drawTool === 'highlighter' ? HIGHLIGHT_COLORS : PEN_COLORS).map(c => (
                <button
                  key={c.value}
                  type="button"
                  aria-label={c.label}
                  title={c.label}
                  aria-pressed={activeColor === c.value}
                  className="vu-draw-swatch"
                  style={{ background: c.value }}
                  onClick={() => onSelectColor(c.value)}
                />
              ))}
            </div>
          )}

          <button
            type="button"
            title="Undo stroke"
            aria-label="Undo stroke"
            disabled={!canUndo}
            onClick={onUndo}
          >
            <Undo2 size={14} aria-hidden="true" />
          </button>
          <button
            type="button"
            title="Clear drawings"
            aria-label="Clear drawings"
            disabled={!canUndo}
            onClick={onClear}
          >
            <Trash2 size={14} aria-hidden="true" />
          </button>
        </div>
      )}
    </div>
  );
}

export function FloatingMeasureOverlay({
  scoreRootRef,
  scrollContainer,
  hasMeasureGrid = true,
  selectedMeasure,
  flag,
  mdMark,
  isMoving,
  directorMode,
  pinningNote,
  onStartPinNote,
  onJumpMeasure,
  onToggleBookmark,
  onRemoveBookmark,
  onSetMdMark,
  onRemoveMdMark,
  onLoop,
  onClose,
}: {
  scoreRootRef: RefObject<HTMLElement | null>;
  scrollContainer: HTMLElement | null;
  hasMeasureGrid?: boolean;
  selectedMeasure?: number;
  flag?: PracticeBookmark;
  mdMark?: MeasureDynamicMark;
  isMoving: boolean;
  directorMode: boolean;
  pinningNote: boolean;
  onStartPinNote?: () => void;
  onJumpMeasure?: (measure: number) => void;
  onToggleBookmark: (measure: number, note?: string) => void;
  onRemoveBookmark: (measure: number) => void;
  onSetMdMark?: (measure: number, kind: DynamicKind, label: string, note?: string) => void;
  onRemoveMdMark?: (measure: number) => void;
  onLoop: (measure: number) => void;
  onClose: () => void;
}) {
  const pillWrapRef = useRef<HTMLDivElement>(null);
  const [coords, setCoords] = useState<{ left: number; top: number; visible: boolean }>({
    left: 0,
    top: 0,
    visible: false,
  });

  const recompute = useCallback(() => {
    const root = scoreRootRef.current;
    if (selectedMeasure === undefined || !root) {
      setCoords(c => (c.visible ? { ...c, visible: false } : c));
      return;
    }

    const rootRect = root.getBoundingClientRect();
    const wrap = pillWrapRef.current;
    const pillW = wrap?.offsetWidth || 220;
    const pillH = wrap?.offsetHeight || 42;
    const targetEl = root.querySelector<HTMLElement>(`[data-measure="${selectedMeasure}"]`);

    if (!targetEl) {
      if (hasMeasureGrid) {
        // Target page unmounted because user scrolled > 1 page away
        setCoords(c => (c.visible ? { ...c, visible: false } : c));
        return;
      }
      const left = Math.max(8, (rootRect.width - pillW) / 2);
      const top = Math.max(46, rootRect.height - pillH - 46);
      setCoords({ left, top, visible: true });
      return;
    }

    const targetRect = targetEl.getBoundingClientRect();
    // Hide only when scrolled a whole page/viewport away (~85% of container height off-screen)
    const threshold = rootRect.height * 0.85;
    if (targetRect.bottom < rootRect.top - threshold || targetRect.top > rootRect.bottom + threshold) {
      setCoords(c => (c.visible ? { ...c, visible: false } : c));
      return;
    }

    const minX = 8;
    const maxX = Math.max(8, rootRect.width - pillW - 8);
    const centerX = targetRect.left + targetRect.width / 2 - rootRect.left;
    const left = Math.max(minX, Math.min(maxX, centerX - pillW / 2));

    const bottomSafe = 46;
    const topSafe = 44;
    const maxY = Math.max(topSafe, rootRect.height - pillH - bottomSafe);
    const belowY = targetRect.bottom - rootRect.top + 6;
    const aboveY = targetRect.top - rootRect.top - pillH - 6;

    let top = belowY;
    if (belowY > maxY && aboveY >= topSafe) {
      top = aboveY;
    }
    top = Math.max(topSafe, Math.min(maxY, top));

    setCoords({ left, top, visible: true });
  }, [scoreRootRef, selectedMeasure, hasMeasureGrid]);

  useLayoutEffect(() => {
    recompute();
  }, [recompute, flag?.note, mdMark?.label, pinningNote, isMoving, directorMode]);

  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const pinningRef = useRef(pinningNote);
  pinningRef.current = pinningNote;

  useEffect(() => {
    if (selectedMeasure === undefined) return;
    const root = scoreRootRef.current;
    let raf = 0;
    const schedule = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(recompute);
    };
    const observer = new ResizeObserver(schedule);
    if (root) observer.observe(root);
    if (pillWrapRef.current) observer.observe(pillWrapRef.current);
    scrollContainer?.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule, { passive: true });
    schedule();
    return () => {
      cancelAnimationFrame(raf);
      observer.disconnect();
      scrollContainer?.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
    };
  }, [selectedMeasure, scoreRootRef, scrollContainer, recompute]);

  // Close floating measure toolbar when clicking/tapping anywhere outside measures & the toolbar itself
  useEffect(() => {
    if (selectedMeasure === undefined) return;
    let pending: { pointerId: number; x: number; y: number } | null = null;

    function isInsideKeepOpenTarget(target: EventTarget | null): boolean {
      if (!(target instanceof Element)) return false;
      if (target.closest('.vu-measure-pill-wrap')) return true;
      if (target.closest('[data-measure]')) return true;
      if (pinningRef.current && target.closest('.vu-score-page, .vu-notation-sheet')) return true;
      return false;
    }

    function onPointerDownCapture(event: PointerEvent) {
      if (isInsideKeepOpenTarget(event.target)) {
        pending = null;
        return;
      }
      pending = { pointerId: event.pointerId, x: event.clientX, y: event.clientY };
    }

    function onPointerUpCapture(event: PointerEvent) {
      if (!pending || pending.pointerId !== event.pointerId) return;
      const dist = Math.hypot(event.clientX - pending.x, event.clientY - pending.y);
      pending = null;
      if (dist < 12 && !isInsideKeepOpenTarget(event.target)) {
        onCloseRef.current();
      }
    }

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') onCloseRef.current();
    }

    document.addEventListener('pointerdown', onPointerDownCapture, true);
    document.addEventListener('pointerup', onPointerUpCapture, true);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDownCapture, true);
      document.removeEventListener('pointerup', onPointerUpCapture, true);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [selectedMeasure]);

  if (selectedMeasure === undefined) return null;

  return (
    <div
      ref={pillWrapRef}
      className="vu-measure-pill-wrap is-floating"
      style={{
        left: `${coords.left}px`,
        top: `${coords.top}px`,
        opacity: coords.visible ? 1 : 0,
        pointerEvents: coords.visible ? 'auto' : 'none',
      }}
    >
      <MeasurePill
        key={selectedMeasure}
        measure={selectedMeasure}
        flag={flag}
        mdMark={mdMark}
        isMoving={isMoving}
        directorMode={directorMode}
        pinningNote={pinningNote}
        onStartPinNote={onStartPinNote}
        onJumpMeasure={onJumpMeasure}
        onToggleBookmark={onToggleBookmark}
        onRemoveBookmark={onRemoveBookmark}
        onSetMdMark={onSetMdMark}
        onRemoveMdMark={onRemoveMdMark}
        onLoop={onLoop}
        onClose={onClose}
      />
    </div>
  );
}

export function findMeasureAtClientPoint(container: HTMLElement | null, clientX: number, clientY: number): number | null {
  if (!container) return null;
  const hit = document.elementFromPoint(clientX, clientY);
  const direct = hit instanceof Element ? hit.closest<HTMLElement>('[data-measure]') : null;
  if (direct && container.contains(direct)) {
    const val = Number(direct.dataset.measure);
    if (Number.isInteger(val) && val > 0) return val;
  }
  // Fallback: closest rendered measure box near pointer within reasonable margin
  let bestMeasure: number | null = null;
  let bestDist = 72;
  const candidates = container.querySelectorAll<HTMLElement>('[data-measure]');
  for (const el of candidates) {
    const r = el.getBoundingClientRect();
    const dx = clientX < r.left ? r.left - clientX : clientX > r.right ? clientX - r.right : 0;
    const dy = clientY < r.top ? r.top - clientY : clientY > r.bottom ? clientY - r.bottom : 0;
    const dist = Math.hypot(dx, dy);
    if (dist < bestDist) {
      const val = Number(el.dataset.measure);
      if (Number.isInteger(val) && val > 0) {
        bestDist = dist;
        bestMeasure = val;
      }
    }
  }
  return bestMeasure;
}

export function useMeasureDragLoop({
  scrollContainer,
  disabled,
  onTapMeasure,
  onLoopRange,
}: {
  scrollContainer: HTMLElement | null;
  disabled: boolean;
  onTapMeasure: (measure: number) => void;
  onLoopRange?: (start: number, end: number) => void;
}) {
  const [dragRange, setDragRange] = useState<[number, number] | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const dragStateRef = useRef<{
    pointerId: number;
    pointerType: string;
    startMeasure: number;
    startX: number;
    startY: number;
    curX: number;
    curY: number;
    curMeasure: number;
    active: boolean;
    holdTimer?: number;
  } | null>(null);
  const suppressClickUntilRef = useRef(0);
  const callbacksRef = useRef({ onTapMeasure, onLoopRange, scrollContainer });
  callbacksRef.current = { onTapMeasure, onLoopRange, scrollContainer };

  const clearHold = () => {
    const st = dragStateRef.current;
    if (st?.holdTimer !== undefined) {
      window.clearTimeout(st.holdTimer);
      st.holdTimer = undefined;
    }
  };

  useEffect(() => {
    if (!isDragging || !scrollContainer) return;
    let raf = 0;
    const tick = () => {
      const st = dragStateRef.current;
      const box = callbacksRef.current.scrollContainer;
      if (!st || !st.active || !box) return;
      const rect = box.getBoundingClientRect();
      const edge = 48;
      let delta = 0;
      if (st.curY < rect.top + edge) {
        delta = -Math.ceil(((rect.top + edge - st.curY) / edge) * 9);
      } else if (st.curY > rect.bottom - edge) {
        delta = Math.ceil(((st.curY - (rect.bottom - edge)) / edge) * 9);
      }
      if (delta !== 0) {
        box.scrollTop += delta;
        const hovered = findMeasureAtClientPoint(box, st.curX, st.curY);
        if (hovered !== null && hovered !== st.curMeasure) {
          st.curMeasure = hovered;
          setDragRange([
            Math.min(st.startMeasure, hovered),
            Math.max(st.startMeasure, hovered),
          ]);
        }
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [isDragging, scrollContainer]);

  useEffect(() => {
    function handleWindowMove(event: PointerEvent) {
      const st = dragStateRef.current;
      if (!st || event.pointerId !== st.pointerId) return;
      st.curX = event.clientX;
      st.curY = event.clientY;
      const moved = Math.hypot(event.clientX - st.startX, event.clientY - st.startY);

      if (!st.active) {
        if (st.pointerType === 'touch') {
          if (moved > 10) {
            clearHold();
            dragStateRef.current = null;
          }
          return;
        }
        // Mouse: require > 10px intentional movement AND entering another measure (or >22px horizontal)
        if (moved < 10) return;
        const hovered = findMeasureAtClientPoint(callbacksRef.current.scrollContainer, event.clientX, event.clientY);
        const acrossMeasures = hovered !== null && hovered !== st.startMeasure;
        if (!acrossMeasures && Math.abs(event.clientX - st.startX) < 24) return;
        const target = hovered ?? st.startMeasure;
        st.active = true;
        st.curMeasure = target;
        setIsDragging(true);
        setDragRange([Math.min(st.startMeasure, target), Math.max(st.startMeasure, target)]);
        return;
      }

      const hovered = findMeasureAtClientPoint(callbacksRef.current.scrollContainer, event.clientX, event.clientY);
      if (hovered !== null && hovered !== st.curMeasure) {
        st.curMeasure = hovered;
        setDragRange([Math.min(st.startMeasure, hovered), Math.max(st.startMeasure, hovered)]);
      }
    }

    function handleTouchMove(event: TouchEvent) {
      if (dragStateRef.current?.active) {
        event.preventDefault();
      }
    }

    function finishPointer(event: PointerEvent) {
      const st = dragStateRef.current;
      if (!st || event.pointerId !== st.pointerId) return;
      clearHold();
      const wasActive = st.active;
      const start = Math.min(st.startMeasure, st.curMeasure);
      const end = Math.max(st.startMeasure, st.curMeasure);
      dragStateRef.current = null;
      setIsDragging(false);
      setDragRange(null);

      if (wasActive) {
        suppressClickUntilRef.current = performance.now() + 260;
        if (end > start && callbacksRef.current.onLoopRange) {
          callbacksRef.current.onLoopRange(start, end);
        } else {
          callbacksRef.current.onTapMeasure(start);
        }
      }
    }

    function cancelPointer(event: PointerEvent) {
      const st = dragStateRef.current;
      if (!st || event.pointerId !== st.pointerId) return;
      clearHold();
      dragStateRef.current = null;
      setIsDragging(false);
      setDragRange(null);
    }

    window.addEventListener('pointermove', handleWindowMove, { passive: true });
    window.addEventListener('pointerup', finishPointer);
    window.addEventListener('pointercancel', cancelPointer);
    window.addEventListener('touchmove', handleTouchMove, { passive: false });
    return () => {
      clearHold();
      window.removeEventListener('pointermove', handleWindowMove);
      window.removeEventListener('pointerup', finishPointer);
      window.removeEventListener('pointercancel', cancelPointer);
      window.removeEventListener('touchmove', handleTouchMove);
    };
  }, []);

  const handleMeasurePointerDown = useCallback((measure: number, event: React.PointerEvent<HTMLElement>) => {
    if (disabled || !onLoopRange) return;
    if (event.pointerType === 'pen') return; // Stylus draws cleanly instead of drag-looping
    if (event.pointerType === 'mouse' && event.button !== 0) return;

    clearHold();
    const state: NonNullable<typeof dragStateRef.current> = {
      pointerId: event.pointerId,
      pointerType: event.pointerType,
      startMeasure: measure,
      startX: event.clientX,
      startY: event.clientY,
      curX: event.clientX,
      curY: event.clientY,
      curMeasure: measure,
      active: false,
    };

    if (event.pointerType === 'touch') {
      state.holdTimer = window.setTimeout(() => {
        const cur = dragStateRef.current;
        if (!cur || cur.pointerId !== state.pointerId) return;
        cur.active = true;
        setIsDragging(true);
        setDragRange([cur.startMeasure, cur.startMeasure]);
        try { navigator.vibrate?.(12); } catch { /* Optional */ }
      }, 300);
    }

    dragStateRef.current = state;
  }, [disabled, onLoopRange]);

  const consumeSuppressedClick = useCallback(() => {
    return performance.now() < suppressClickUntilRef.current;
  }, []);

  return {
    dragRange,
    isDragging,
    handleMeasurePointerDown,
    consumeSuppressedClick,
  };
}
