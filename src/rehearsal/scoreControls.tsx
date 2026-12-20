import { useCallback, useEffect, useLayoutEffect, useRef, useState, type MouseEvent, type ReactNode, type RefObject } from 'react';
import { Check, Eraser, Highlighter, PenLine, Pencil, Trash2, Undo2, X } from 'lucide-react';
import type { DrawTool, DynamicKind, MeasureDynamicMark } from './director';
import { MeasurePill } from './MeasurePill';
import type { PracticeBookmark } from './targets';
import './score-tools.css';

export const PEN_COLORS = [
  { value: '#1e3854', label: 'Navy ink' },
  { value: '#c53030', label: 'Red ink' },
  { value: '#2563eb', label: 'Blue ink' },
];

export const HIGHLIGHT_COLORS = [
  { value: '#facc15', label: 'Yellow highlighter' },
  { value: '#60a5fa', label: 'Blue highlighter' },
];

// Keep focus and scroll inside a long page list. Hover never changes the
// open state, avoiding synthetic mouse events closing a menu on touch.
export function ScoreMenu({ label, right, close, children }: {
  label: string; right?: boolean; close: () => void; children: ReactNode;
}) {
  const menu = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const list = menu.current;
    if (!list) return;
    const first = list.querySelector<HTMLElement>('[aria-current]') ?? list.querySelector<HTMLElement>('[role=menuitem]');
    first?.focus({ preventScroll: true });
    if (first) list.scrollTop = first.offsetTop - (list.clientHeight - first.offsetHeight) / 2;
  }, []);
  return (
    <div ref={menu} className={right ? 'vu-corner-menu is-right' : 'vu-corner-menu'} role="menu" aria-label={label}
      onClick={event => {
        event.currentTarget.parentElement?.querySelector<HTMLButtonElement>('button[aria-expanded=true]')?.focus({ preventScroll: true });
      }}
      onBlur={event => {
        if (event.relatedTarget instanceof Node && !event.currentTarget.parentElement?.contains(event.relatedTarget)) close();
      }}
      onKeyDown={event => {
        if (event.key === 'Tab') {
          event.currentTarget.parentElement?.querySelector<HTMLButtonElement>('button[aria-expanded=true]')?.focus();
          close();
          return;
        }
        if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          event.currentTarget.parentElement?.querySelector<HTMLButtonElement>('button[aria-expanded=true]')?.focus();
          close();
          return;
        }
        if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
        event.preventDefault();
        event.stopPropagation();
        const choices = [...event.currentTarget.querySelectorAll<HTMLElement>('[role=menuitem]')];
        const index = choices.indexOf(document.activeElement as HTMLElement);
        const next = event.key === 'Home' ? 0 : event.key === 'End' ? choices.length - 1
          : (index + choices.length + (event.key === 'ArrowUp' ? -1 : 1)) % choices.length;
        choices[next]?.focus();
      }}>
      {children}
    </div>
  );
}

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
  const trigger = useRef<HTMLButtonElement>(null);
  const inBounds = Number(inputVal) >= 1 && Number(inputVal) <= totalMeasures;
  const close = () => {
    setEditing(false);
    trigger.current?.focus({ preventScroll: true });
  };

  useEffect(() => {
    if (!editing) return;
    function outside(event: Event) {
      if (event.target instanceof Node && !wrapRef.current?.contains(event.target)) setEditing(false);
    }
    document.addEventListener('pointerdown', outside);
    document.addEventListener('focusin', outside);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('focusin', outside);
    };
  }, [editing]);

  if (totalMeasures <= 0) return null;

  return (
    <div className="vu-corner-measure-wrap" ref={wrapRef} onKeyDown={event => {
      if (editing && event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        close();
      }
    }}>
      <button
        ref={trigger}
        type="button"
        className="vu-corner-measure"
        title="Jump to measure"
        aria-label={`Measure ${measure} of ${totalMeasures}. Jump to measure`}
        aria-expanded={editing}
        aria-haspopup="dialog"
        onClick={() => {
          setInputVal(String(measure));
          setEditing(!editing);
        }}
      >
        <span className="vu-position-count">m. {measure}<span className="vu-position-total">/{totalMeasures}</span></span>
      </button>
      {editing && (
        <div className="vu-corner-measure-popover" role="dialog" aria-label="Jump to measure">
          <form className="vu-corner-measure-edit" onSubmit={event => {
            event.preventDefault();
            if (!inBounds) return;
            close();
            onSelectAndScroll(Number(inputVal));
          }}>
            <span>Measure</span>
            <input
              type="text"
              inputMode="numeric"
              pattern="[0-9]*"
              enterKeyHint="go"
              autoFocus
              aria-label="Measure number"
              aria-invalid={inputVal !== '' && !inBounds}
              aria-description={'Enter a measure between 1 and ' + totalMeasures + '.'}
              value={inputVal}
              onFocus={event => event.currentTarget.select()}
              onChange={event => setInputVal(event.target.value.replace(/\D/g, ''))}
            />
            <span>of {totalMeasures}</span>
            <button type="submit" disabled={!inBounds} className="vu-measure-go">Go</button>
            <button type="button" aria-label="Close" onClick={close}>
              <X size={18} aria-hidden="true" />
            </button>
          </form>
          {inputVal !== '' && !inBounds && <span className="vu-measure-bound" role="status">
            Choose a measure from 1 to {totalMeasures}.
          </span>}
          <input
            type="range"
            aria-label="Scrub measures"
            min={1}
            max={totalMeasures}
            step={1}
            value={inBounds ? Number(inputVal) : measure}
            onChange={event => {
              const target = Number(event.target.value);
              setInputVal(String(target));
              if (!isMoving || target !== measure) onScrubMeasure(target);
            }}
          />
          {directorMode && onNudgeMeasureTime && measure > 1 && (
            <div className="vu-measure-nudge">
              <span>Cue at m. {measure}</span>
              <button type="button" onClick={() => onNudgeMeasureTime(measure, -0.15)}>−0.15s</button>
              <button type="button" onClick={() => onNudgeMeasureTime(measure, 0.15)}>+0.15s</button>
            </div>
          )}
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
  const [confirmClear, setConfirmClear] = useState(false);
  const [colorsOpen, setColorsOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const palette = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const clearButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!drawOpen || !canUndo) setConfirmClear(false);
  }, [drawOpen, canUndo]);
  useEffect(() => {
    if (!drawOpen) {
      setColorsOpen(false);
      return;
    }
    function outside(event: Event) {
      if (event.target instanceof Node && !panel.current?.contains(event.target)) {
        setConfirmClear(false);
        setColorsOpen(false);
      }
    }
    function cancel(event: KeyboardEvent) {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      if (confirmClear) {
        setConfirmClear(false);
        requestAnimationFrame(() => clearButton.current?.focus({ preventScroll: true }));
      } else if (colorsOpen) {
        setColorsOpen(false);
        palette.current?.focus();
      } else {
        trigger.current?.click();
        trigger.current?.focus();
      }
    }
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', cancel);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', cancel);
    };
  }, [drawOpen, confirmClear, colorsOpen]);
  const colors = drawTool === 'highlighter' ? HIGHLIGHT_COLORS : PEN_COLORS;
  return (
    <div className="vu-corner-draw-wrap" data-drawing={drawOpen || undefined}>
      <button
        ref={trigger}
        type="button"
        className={drawOpen ? 'vu-corner-draw is-active' : 'vu-corner-draw'}
        aria-expanded={drawOpen}
        aria-label={drawOpen ? 'Exit drawing mode' : 'Draw on score'}
        title={drawOpen ? 'Exit drawing mode' : 'Draw on score'}
        onClick={onToggleOpen}
      >
        {drawOpen ? <Check size={18} aria-hidden="true" /> : <PenLine size={18} aria-hidden="true" />}
        <span className="vu-tool-name">{drawOpen ? 'Done' : 'Draw'}</span>
      </button>

      {drawOpen && confirmClear && (
        <div ref={panel} className="vu-draw-toolbar vu-draw-confirm" role="group" aria-label="Clear all drawings">
          <span>Clear all drawings on this score?</span>
          <button type="button" autoFocus onClick={() => {
            setConfirmClear(false);
            requestAnimationFrame(() => clearButton.current?.focus({ preventScroll: true }));
          }}>Cancel</button>
          <button type="button" onClick={() => { setConfirmClear(false); onClear(); trigger.current?.focus(); }}>Clear all</button>
        </div>
      )}

      {drawOpen && !confirmClear && (
        <div className="vu-draw-toolbar" role="group" aria-label="Drawing tools">
          <button
            type="button"
            aria-pressed={drawTool === 'pen'}
            aria-label="Pen"
            title="Pen"
            onClick={() => onSelectTool('pen')}
          >
            <Pencil size={18} aria-hidden="true" />
          </button>
          <button
            type="button"
            aria-pressed={drawTool === 'highlighter'}
            aria-label="Highlighter"
            title="Highlighter"
            onClick={() => onSelectTool('highlighter')}
          >
            <Highlighter size={18} aria-hidden="true" />
          </button>
          <button
            type="button"
            aria-pressed={drawTool === 'eraser'}
            aria-label="Eraser"
            title="Eraser"
            onClick={() => onSelectTool('eraser')}
          >
            <Eraser size={18} aria-hidden="true" />
          </button>

          {(drawTool === 'pen' || drawTool === 'highlighter') && (
            <div ref={panel} className="vu-draw-colors" role="group" aria-label="Ink color">
              <button type="button" className="vu-ink-chooser" ref={palette}
                aria-label="Choose ink color" aria-expanded={colorsOpen} onClick={() => setColorsOpen(!colorsOpen)}>
                <span style={{ background: activeColor }} />
              </button>
              <div className="vu-draw-swatches" data-open={colorsOpen}>
                {colors.map(c => (
                  <button
                    key={c.value}
                    type="button"
                    aria-label={c.label}
                    title={c.label}
                    aria-pressed={activeColor === c.value}
                    onClick={() => {
                      onSelectColor(c.value);
                      if (colorsOpen) palette.current?.focus();
                      setColorsOpen(false);
                    }}
                  >
                    <span style={{ background: c.value }} />
                  </button>
                ))}
              </div>
            </div>
          )}

          <button
            type="button"
            title="Undo stroke"
            aria-label="Undo stroke"
            disabled={!canUndo}
            onClick={onUndo}
          >
            <Undo2 size={18} aria-hidden="true" />
          </button>
          <button
            type="button"
            title="Clear drawings"
            aria-label="Clear drawings"
            disabled={!canUndo}
            ref={clearButton}
            onClick={() => setConfirmClear(true)}
          >
            <Trash2 size={18} aria-hidden="true" />
          </button>
        </div>
      )}
    </div>
  );
}

type MeasureAnchor = { x: number; y: number };
export type MeasureSelection = { measure: number; anchor?: MeasureAnchor };

export function measureTapAnchor(event: MouseEvent<HTMLElement>): MeasureAnchor | undefined {
  const isTouch = 'pointerType' in event.nativeEvent && event.nativeEvent.pointerType === 'touch';
  if (!event.detail || (!isTouch && !window.matchMedia('(pointer: coarse)').matches)) return;
  const rect = event.currentTarget.closest('[data-measure]')?.getBoundingClientRect();
  if (!rect?.width || !rect.height) return;
  return {
    x: Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width)),
    y: Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height)),
  };
}

export function FloatingMeasureOverlay({
  scoreRootRef,
  scrollContainer,
  hasMeasureGrid = true,
  selection,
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
  selection?: MeasureSelection;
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
  const [coords, setCoords] = useState<{ left: number; top: number } | null>(null);
  const selectedMeasure = selection?.measure;
  const anchor = selection?.anchor;

  const recompute = useCallback(() => {
    const root = scoreRootRef.current;
    const wrap = pillWrapRef.current;
    if (selectedMeasure === undefined || !root || !wrap) {
      setCoords(null);
      return;
    }

    const rootRect = root.getBoundingClientRect();
    const scrollRect = scrollContainer?.getBoundingClientRect() ?? rootRect;
    const visual = window.visualViewport;
    const visibleLeft = Math.max(rootRect.left, scrollRect.left, visual?.offsetLeft ?? 0);
    const visibleRight = Math.min(rootRect.right, scrollRect.right, visual ? visual.offsetLeft + visual.width : window.innerWidth);
    const visibleTop = Math.max(rootRect.top, scrollRect.top, visual?.offsetTop ?? 0);
    const visibleBottom = Math.min(rootRect.bottom, scrollRect.bottom, visual ? visual.offsetTop + visual.height : window.innerHeight);
    const targetRect = root.querySelector(`[data-measure="${selectedMeasure}"]`)?.getBoundingClientRect();
    if ((!targetRect && hasMeasureGrid) || visibleBottom <= visibleTop || visibleRight <= visibleLeft) {
      setCoords(null);
      return;
    }

    const anchorX = targetRect ? targetRect.left + targetRect.width * (anchor?.x ?? 0.5) : (visibleLeft + visibleRight) / 2;
    const anchorY = targetRect && anchor ? targetRect.top + targetRect.height * anchor.y : undefined;
    const targetTop = anchorY ?? targetRect?.top ?? visibleBottom;
    const targetBottom = anchorY ?? targetRect?.bottom ?? visibleBottom;
    const editing = wrap.contains(document.activeElement);
    if (!editing && targetRect && (
      targetRect.right <= visibleLeft || targetRect.left >= visibleRight ||
      targetBottom < visibleTop || targetTop > visibleBottom
    )) {
      setCoords(null);
      return;
    }

    const pillW = wrap.offsetWidth;
    const pillH = wrap.offsetHeight;
    const minX = visibleLeft + 8;
    const maxX = Math.max(minX, visibleRight - pillW - 8);
    const maxY = Math.max(visibleTop + 8, visibleBottom - pillH - 8);
    const minY = Math.min(maxY, Math.max(rootRect.top + 44, visibleTop + 8));
    const gap = anchor ? 12 : 6;
    const below = targetBottom + gap;
    const above = targetTop - pillH - gap;
    const targetY = below > maxY && above >= minY ? above : below;
    const left = Math.max(minX, Math.min(maxX, anchorX - pillW / 2)) - rootRect.left;
    const top = Math.max(minY, Math.min(maxY, targetY)) - rootRect.top;
    setCoords(current => current?.left === left && current?.top === top ? current : { left, top });
  }, [scoreRootRef, scrollContainer, selectedMeasure, anchor, hasMeasureGrid]);

  useLayoutEffect(() => {
    recompute();
  }, [recompute, flag?.note, mdMark?.label, pinningNote, isMoving, directorMode]);

  // Keyboard users enter the measure actions from the active measure.
  // Pointer selection keeps focus and scrolling on the page.
  const shown = coords !== null;
  useLayoutEffect(() => {
    if (shown && document.activeElement?.matches(`[data-measure="${selectedMeasure}"]:focus-visible`)) {
      pillWrapRef.current?.querySelector('button')?.focus({ preventScroll: true });
    }
  }, [selectedMeasure, shown]);

  const dismiss = () => {
    if (pillWrapRef.current?.contains(document.activeElement)) {
      scoreRootRef.current?.querySelector<HTMLElement>(`[data-measure="${selectedMeasure}"]`)?.focus({ preventScroll: true });
    }
    onClose();
  };
  const onCloseRef = useRef(dismiss);
  onCloseRef.current = dismiss;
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
    if (scrollContainer?.firstElementChild) observer.observe(scrollContainer.firstElementChild);
    const visual = window.visualViewport;
    scrollContainer?.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule, { passive: true });
    visual?.addEventListener('resize', schedule);
    visual?.addEventListener('scroll', schedule);
    schedule();
    return () => {
      cancelAnimationFrame(raf);
      observer.disconnect();
      scrollContainer?.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
      visual?.removeEventListener('resize', schedule);
      visual?.removeEventListener('scroll', schedule);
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
      className="vu-measure-pill-wrap"
      style={{
        left: coords?.left,
        top: coords?.top,
        visibility: coords ? 'visible' : 'hidden',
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
        onClose={dismiss}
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
    const cancelForPinch = (event: Event) => {
      if (!(event instanceof CustomEvent) || event.detail !== callbacksRef.current.scrollContainer) return;
      clearHold();
      dragStateRef.current = null;
      suppressClickUntilRef.current = performance.now() + 400;
      setIsDragging(false);
      setDragRange(null);
    };
    window.addEventListener('vu-score-pinch-start', cancelForPinch);
    window.addEventListener('touchmove', handleTouchMove, { passive: false });
    return () => {
      clearHold();
      window.removeEventListener('pointermove', handleWindowMove);
      window.removeEventListener('pointerup', finishPointer);
      window.removeEventListener('pointercancel', cancelPointer);
      window.removeEventListener('touchmove', handleTouchMove);
      window.removeEventListener('vu-score-pinch-start', cancelForPinch);
    };
  }, []);

  const handleMeasurePointerDown = useCallback((measure: number, event: React.PointerEvent<HTMLElement>) => {
    if (disabled || !callbacksRef.current.onLoopRange || callbacksRef.current.scrollContainer?.dataset.pinching === 'true') return;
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
  }, [disabled]);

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
