import { memo, useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { normalizeDrawStrokes, strokeToSvgPath, type DrawStroke, type DrawTool } from './director';
import { usePracticeSettings } from './settings';
import { recognizeShape } from './inkShapes';

type Point = [number, number];
type Sample = { x: number; y: number; w: number; t: number; rawX: number; rawY: number; speed: number };
type Active = { id: number; pointerType: string; host: HTMLElement; page: number; tool: DrawTool; color: string; rect: DOMRect; samples: Sample[]; erased: Point[]; lastErase?: Point; frame: number; holdTimer?: number; holdAt?: Point; snapped?: DrawStroke };
const clamp = (n: number, low: number, high: number) => Math.max(low, Math.min(high, n));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const round = (n: number) => Math.round(n * 10000) / 10000;
const weightCode = (w: number) => clamp(Math.round(w * 16), 1, 35).toString(36);
const weightAt = (weights: string, i: number) => Math.max(0.1, parseInt(weights[i], 36) / 16 || 1);

function strokeFrom(active: Active): DrawStroke {
  const tool = active.tool === 'highlighter' ? 'highlighter' : 'pen';
  // Coordinates are stored relative to the score, not the current zoom.
  return {
    id: active.page + '-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7),
    page: active.page, tool, color: active.color, width: tool === 'highlighter' ? 16 : 2.8,
    aspect: clamp(active.rect.width / active.rect.height, 0.01, 10),
    points: active.samples.map(s => [round(s.x / active.rect.width), round(s.y / active.rect.height)]),
    weights: active.samples.map(s => weightCode(s.w)).join(''),
  };
}

/** The same geometry is used for live ink and saved ink. Legacy strokes remain unchanged. */
export function inkGeometry(stroke: DrawStroke) {
  if (!stroke.weights || !stroke.aspect) return { d: strokeToSvgPath(stroke.points, 1000, 1000), filled: false };
  const aspect = stroke.aspect;
  // Snapped shapes use exact segments and closed outlines instead of the
  // rounded freehand centerline. All widths are measured in score-space.
  if (stroke.shape) {
    const points = stroke.points.map(([x,y]) => [x*1000,y*1000/aspect] as Point);
    const r = stroke.width * weightAt(stroke.weights,0) / 2;
    const f = (x:number,y:number) => x.toFixed(2)+' '+(y*aspect).toFixed(2);
    if (stroke.shape === 'circle' || stroke.shape === 'ellipse') {
      const xs=points.map(p=>p[0]),ys=points.map(p=>p[1]);
      const cx=(Math.min(...xs)+Math.max(...xs))/2,cy=(Math.min(...ys)+Math.max(...ys))/2;
      const rx=(Math.max(...xs)-Math.min(...xs))/2,ry=(Math.max(...ys)-Math.min(...ys))/2;
      const ring = (a:number,b:number,sweep:number) => 'M '+f(cx-a,cy)+' A '+a.toFixed(2)+' '+(b*aspect).toFixed(2)+' 0 1 '+sweep+' '+f(cx+a,cy)+' A '+a.toFixed(2)+' '+(b*aspect).toFixed(2)+' 0 1 '+sweep+' '+f(cx-a,cy)+' Z';
      return {filled:true,d:ring(rx+r,ry+r,1)+(rx>r && ry>r?' '+ring(rx-r,ry-r,0):'')};
    }
    const parts:string[]=[];
    for(let j=1;j<points.length;j++){
      const [x,y]=points[j-1],[a,b]=points[j];
      const length=Math.hypot(a-x,b-y);if(length<.001)continue;
      const nx=-(b-y)/length*r,ny=(a-x)/length*r;
      const radii=r.toFixed(2)+' '+(r*aspect).toFixed(2);
      parts.push('M '+f(x+nx,y+ny)+' L '+f(a+nx,b+ny)+' A '+radii+' 0 0 0 '+f(a-nx,b-ny)+' L '+f(x-nx,y-ny)+' A '+radii+' 0 0 0 '+f(x+nx,y+ny)+' Z');
    }
    return {filled:true,d:parts.join(' ')};
  }
  const raw = stroke.points.map(([x, y], i) => ({ x: x * 1000, y: y * 1000 / aspect, r: stroke.width * weightAt(stroke.weights!, i) / 2 }));
  if (!raw.length) return { d: '', filled: true };
  const fmt = (p: { x: number; y: number }) => p.x.toFixed(2) + ' ' + (p.y * aspect).toFixed(2);
  const mid = (a: typeof raw[number], b: typeof raw[number]) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, r: (a.r + b.r) / 2 });
  // Sample a midpoint quadratic centerline. Radius is interpolated along the
  // curve rather than drawing overlapping transparent stroke segments.
  const center = [raw[0]];
  let from = raw[0];
  for (let i = 1; i < raw.length; i++) {
    const control = raw[i];
    const to = i === raw.length - 1 ? control : mid(control, raw[i + 1]);
    const steps = clamp(Math.ceil((Math.hypot(control.x - from.x, control.y - from.y) + Math.hypot(to.x - control.x, to.y - control.y)) / 3), 2, 12);
    for (let j = 1; j <= steps; j++) {
      const t = j / steps, q = 1 - t;
      const point = { x: q*q*from.x + 2*q*t*control.x + t*t*to.x, y: q*q*from.y + 2*q*t*control.y + t*t*to.y, r: q*q*from.r + 2*q*t*control.r + t*t*to.r };
      const prev = center[center.length - 1];
      if (Math.hypot(point.x - prev.x, point.y - prev.y) > 0.025) center.push(point);
    }
    from = to;
  }
  if (center.length === 1) {
    const a = center[0];
    return { filled: true, d: 'M ' + fmt({ x: a.x - a.r, y: a.y }) + ' A ' + a.r.toFixed(2) + ' ' + (a.r*aspect).toFixed(2) + ' 0 1 0 ' + fmt({ x: a.x + a.r, y: a.y }) + ' A ' + a.r.toFixed(2) + ' ' + (a.r*aspect).toFixed(2) + ' 0 1 0 ' + fmt({ x: a.x - a.r, y: a.y }) + ' Z' };
  }
  const left: Point[] = [], right: Point[] = [], angles: number[] = [];
  center.forEach((a, i) => {
    const b = center[Math.max(0, i - 1)], c = center[Math.min(center.length - 1, i + 1)];
    let dx = c.x - b.x, dy = c.y - b.y;
    if (Math.hypot(dx, dy) < 0.001) { dx = a.x - b.x; dy = a.y - b.y; }
    const angle = Math.atan2(dy, dx);
    angles.push(angle);
    const nx = -Math.sin(angle) * a.r, ny = Math.cos(angle) * a.r;
    left.push([a.x + nx, a.y + ny]); right.push([a.x - nx, a.y - ny]);
  });
  const cap = (a: typeof raw[number], start: number) => Array.from({ length: 8 }, (_, i) => {
    const angle = start - Math.PI * (i + 1) / 8;
    return [a.x + Math.cos(angle) * a.r, a.y + Math.sin(angle) * a.r] as Point;
  });
  const end = center.length - 1;
  const outline = [...left, ...cap(center[end], angles[end] + Math.PI / 2), ...right.reverse(), ...cap(center[0], angles[0] - Math.PI / 2)];
  return { filled: true, d: 'M ' + outline.map(([x, y]) => fmt({ x, y })).join(' L ') + ' Z' };
}

const SavedStroke = memo(function SavedStroke({ stroke }: { stroke: DrawStroke }) {
  const geometry = inkGeometry(stroke);
  return <path d={geometry.d} fill={geometry.filled ? stroke.color : 'none'} stroke={geometry.filled ? 'none' : stroke.color}
    strokeWidth={stroke.width} strokeLinecap="round" strokeLinejoin="round"
    className={stroke.tool === 'highlighter' ? 'vu-draw-highlighter' : 'vu-draw-pen'} />;
});

export function InkLayer({ strokes, draftRef }: { strokes: DrawStroke[]; draftRef: React.RefObject<SVGPathElement> }) {
  return <svg className="vu-draw-svg" viewBox="0 0 1000 1000" preserveAspectRatio="none" aria-hidden="true">
    {strokes.map(stroke => <SavedStroke key={stroke.id} stroke={stroke} />)}
    <path ref={draftRef} />
  </svg>;
}

function appendSample(active: Active, event: PointerEvent, final = false) {
  const { rect, samples } = active;
  const x = clamp(event.clientX - rect.left, 0, rect.width), y = clamp(event.clientY - rect.top, 0, rect.height);
  const prev = samples[samples.length - 1];
  const distance = prev ? Math.hypot(x - prev.rawX, y - prev.rawY) : 0;
  if (prev && (final ? Math.hypot(x - prev.x, y - prev.y) < 0.12 : distance < 0.65)) return;
  const t = event.timeStamp;
  const dt = prev ? clamp(t - prev.t, 1, 50) : 16;
  const speed = prev ? mix(prev.speed, distance / dt, 0.48) : 0.25;
  // Adaptive filtering: steady at slow speed, responsive during quick strokes.
  // Preserve corners and quick direction changes rather than rounding every
  // motion into the same curve. Scale filtering to the input sample interval.
  const before = samples[samples.length-2];
  let corner = 0;
  if (prev && before && distance > .7) {
    const ux=prev.rawX-before.rawX,uy=prev.rawY-before.rawY;
    const magnitude=Math.hypot(ux,uy);
    if(magnitude>.7)corner=clamp((1-(ux*(x-prev.rawX)+uy*(y-prev.rawY))/(magnitude*distance))*.5,0,1);
  }
  const response = clamp(.44+speed*.36+corner*.22,.44,.96);
  const alpha = final ? 1 : clamp(1-Math.pow(1-response,dt/8),.35,.98);
  const pressure = event.pointerType === 'pen' && event.pressure > 0 ? event.pressure : 0.5;
  const target = active.tool === 'highlighter' ? 1 : clamp((0.56 + 0.90 * Math.sqrt(pressure)) * (1.16 - 0.34 * Math.min(speed / 1.6, 1)), 0.50, 1.55);
  const w = prev ? (final ? prev.w : mix(prev.w, target, 0.46)) : target;
  samples.push({ x: prev ? mix(prev.x, x, alpha) : x, y: prev ? mix(prev.y, y, alpha) : y, w, t, rawX: x, rawY: y, speed });
}

function erasePoint(active: Active, event: PointerEvent) {
  active.erased.push([clamp((event.clientX - active.rect.left) / active.rect.width, 0, 1),
    clamp((event.clientY - active.rect.top) / active.rect.height, 0, 1)]);
}

export function useInkInput(options: {
  page: number; tool: DrawTool | null; color: string; penDetected: boolean; pinNoteMode: boolean;
  isOverlay: (target: EventTarget | null) => boolean; onPenDetected: () => void;
  onCommit: (stroke: DrawStroke) => void;
  onErase: (page: number, path: Point[], aspect: number, radius: number) => void;
  onEraseEnd: () => void;
}) {
  const opts = useRef(options);
  opts.current = options;
  const active = useRef<Active | null>(null);
  const draftRef = useRef<SVGPathElement>(null);
  function clearDraft() { draftRef.current?.removeAttribute('d'); }
  function paint(a: Active) {
    if (a.tool === 'eraser') {
      if (!a.erased.length) return;
      const path = a.lastErase ? [a.lastErase, ...a.erased] : a.erased;
      a.lastErase = path[path.length - 1]; a.erased = [];
      opts.current.onErase(a.page, path, a.rect.width / a.rect.height, 10 / a.rect.width);
      return;
    }
    const element = draftRef.current;
    if (!element || !a.samples.length) return;
    const stroke = a.snapped ?? strokeFrom(a);
    const geometry = inkGeometry(stroke);
    element.setAttribute('d', geometry.d);
    element.setAttribute('fill', stroke.color);
    element.setAttribute('stroke', 'none');
    element.setAttribute('class', stroke.tool === 'highlighter' ? 'vu-draw-highlighter' : 'vu-draw-pen');
  }
  function schedule(a: Active) {
    if (a.frame) return;
    a.frame = requestAnimationFrame(() => { a.frame = 0; if (active.current === a) paint(a); });
  }
  function clearHold(a: Active) {
    if (a.holdTimer !== undefined) window.clearTimeout(a.holdTimer);
    a.holdTimer = undefined;
  }
  function armHold(a: Active, event: PointerEvent) {
    if (a.tool !== 'pen' || a.snapped) return;
    const point:Point=[event.clientX,event.clientY];
    if (a.holdAt && Math.hypot(point[0]-a.holdAt[0],point[1]-a.holdAt[1])<3) return;
    clearHold(a);
    a.holdAt=point;
    a.holdTimer=window.setTimeout(() => {
      a.holdTimer=undefined;
      if(active.current!==a || a.snapped)return;
      const match=recognizeShape(a.samples.map(s=>[s.rawX,s.rawY]));
      if(!match)return;
      const base=strokeFrom(a);
      const weight=weightCode(a.samples.reduce((sum,s)=>sum+s.w,0)/a.samples.length);
      a.snapped={...base,shape:match.kind,points:match.points.map(([x,y])=>[round(clamp(x/a.rect.width,0,1)),round(clamp(y/a.rect.height,0,1))]),weights:weight.repeat(match.points.length)};
      if(a.frame){cancelAnimationFrame(a.frame);a.frame=0;}
      paint(a);
    },480);
  }
  function down(event: ReactPointerEvent<HTMLElement>) {
    const o = opts.current;
    if (o.isOverlay(event.target) || active.current || event.currentTarget.closest('[data-pinching=true]')) return;
    const pen = event.pointerType === 'pen';
    if (pen) o.onPenDetected();
    if (o.pinNoteMode && !pen) return;
    const tool = pen ? (o.tool ?? 'pen') : o.tool;
    if (!tool || (!pen && event.pointerType === 'touch' && o.penDetected) || (event.pointerType === 'mouse' && event.button !== 0)) return;
    const rect = event.currentTarget.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    event.preventDefault(); event.stopPropagation();
    // Recover from any browser selection left behind by a prior long press.
    window.getSelection()?.removeAllRanges();
    const a: Active = { id: event.pointerId, pointerType: event.pointerType, host: event.currentTarget, page: o.page, tool, color: o.color, rect, samples: [], erased: [], frame: 0 };
    active.current = a;
    try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* optional */ }
    if (tool === 'eraser') erasePoint(a, event.nativeEvent); else { appendSample(a, event.nativeEvent); armHold(a,event.nativeEvent); }
    paint(a);
  }
  function move(event: ReactPointerEvent<HTMLElement>) {
    const a = active.current;
    if (!a || a.id !== event.pointerId) return;
    event.preventDefault(); event.stopPropagation();
    const native = event.nativeEvent;
    if(a.snapped)return;
    let coalesced: PointerEvent[] = [];
    try { coalesced = native.getCoalescedEvents?.() ?? []; } catch { /* Some browsers restrict coalesced events. */ }
    for (const e of coalesced.length ? coalesced : [native]) {
      if (a.tool === 'eraser') erasePoint(a, e); else appendSample(a, e);
    }
    // The dispatched event may be newer than its last coalesced sample.
    if (coalesced.length && (coalesced[coalesced.length - 1].clientX !== native.clientX || coalesced[coalesced.length - 1].clientY !== native.clientY)) {
      if (a.tool === 'eraser') erasePoint(a, native); else appendSample(a, native);
    }
    armHold(a,native);
    schedule(a);
  }
  function finish(event: ReactPointerEvent<HTMLElement>) {
    const a = active.current;
    if (!a || a.id !== event.pointerId) return;
    active.current = null;
    if (event.cancelable) event.preventDefault();
    event.stopPropagation();
    clearHold(a);
    if (a.frame) cancelAnimationFrame(a.frame);
    if (event.type === 'pointerup' && !a.snapped) {
      if (a.tool === 'eraser') erasePoint(a, event.nativeEvent); else appendSample(a, event.nativeEvent, true);
    }
    if (a.tool === 'eraser') { paint(a); opts.current.onEraseEnd(); }
    else if (a.samples.length) { opts.current.onCommit(a.snapped ?? strokeFrom(a)); }
    clearDraft();
    try { if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId); } catch { /* optional */ }
  }
  useEffect(() => {
    const cancelTouchInk = (event: Event) => {
      const a = active.current;
      if (!a || a.pointerType !== 'touch' || !(event instanceof CustomEvent) || !event.detail.contains(a.host)) return;
      active.current = null;
      clearHold(a);
      if (a.frame) cancelAnimationFrame(a.frame);
      if (a.tool === 'eraser') opts.current.onEraseEnd();
      draftRef.current?.removeAttribute('d');
      try { if (a.host.hasPointerCapture(a.id)) a.host.releasePointerCapture(a.id); } catch { /* optional */ }
    };
    window.addEventListener('vu-score-pinch-start', cancelTouchInk);
    return () => {
      if (active.current) {
        clearHold(active.current);
        if (active.current.frame) cancelAnimationFrame(active.current.frame);
      }
      window.removeEventListener('vu-score-pinch-start', cancelTouchInk);
    };
  }, []);
  return { draftRef, events: { onPointerDownCapture: down, onPointerMoveCapture: move, onPointerUpCapture: finish,
    onPointerCancelCapture: finish, onLostPointerCapture: finish } };
}

function distanceToSegment(p: Point, a: Point, b: Point, aspect: number) {
  const dx = b[0]-a[0], dy = (b[1]-a[1])/aspect;
  const px = p[0]-a[0], py = (p[1]-a[1])/aspect;
  const t = clamp((px*dx + py*dy) / (dx*dx + dy*dy || 1), 0, 1);
  return Math.hypot(px-dx*t, py-dy*t);
}

export function intersectsInk(stroke: DrawStroke, path: Point[], aspect: number, radius: number) {
  // Sweep between samples so quick eraser movement cannot skip thin lines.
  const limit = radius + stroke.width / 2000;
  for (let i = 0; i < stroke.points.length; i++) {
    const a = stroke.points[i], b = stroke.points[Math.min(i+1, stroke.points.length-1)];
    for (let j = 0; j < path.length; j++) {
      const c = path[j], d = path[Math.min(j+1, path.length-1)];
      // True segment crossing as well as proximity to each segment's endpoints.
      const cross = (p: Point, q: Point, r: Point) => (q[0]-p[0])*(r[1]-p[1])-(q[1]-p[1])*(r[0]-p[0]);
      const ab = cross(a,b,c)*cross(a,b,d), cd = cross(c,d,a)*cross(c,d,b);
      const bounds = Math.max(Math.min(a[0],b[0]),Math.min(c[0],d[0])) <= Math.min(Math.max(a[0],b[0]),Math.max(c[0],d[0])) &&
        Math.max(Math.min(a[1],b[1]),Math.min(c[1],d[1])) <= Math.min(Math.max(a[1],b[1]),Math.max(c[1],d[1]));
      if ((ab <= 0 && cd <= 0 && bounds) || Math.min(distanceToSegment(c,a,b,aspect),distanceToSegment(d,a,b,aspect),
          distanceToSegment(a,c,d,aspect),distanceToSegment(b,c,d,aspect)) <= limit) return true;
    }
  }
  return false;
}

// Finished strokes are immutable. Only encode new points after a pen lift.
const packed = new WeakMap<DrawStroke, Omit<DrawStroke, 'points' | 'weights'> & { packed: string }>();

export function compactStroke(stroke: DrawStroke) {
  if (!stroke.weights || !stroke.aspect) return stroke;
  const cached = packed.get(stroke);
  if (cached) return cached;
  const { points, weights, ...meta } = stroke;
  const coord = (n: number) => clamp(Math.round(n * 10000), 0, 10000).toString(36).padStart(3, '0');
  const result = { ...meta, packed: points.map(([x,y],i) => coord(x) + coord(y) + weights[i]).join('') };
  packed.set(stroke, result);
  return result;
}

// Apply only the local additions and removals. A second tab may have
// marked a different measure or erased a stroke since this score opened.
export function mergeInk(before: DrawStroke[], next: DrawStroke[], latest: DrawStroke[]) {
  const original = new Set(before.map(stroke => stroke.id));
  const keep = new Set(next.map(stroke => stroke.id));
  const ids = new Set(latest.map(stroke => stroke.id));
  const merged = latest.filter(stroke => !original.has(stroke.id) || keep.has(stroke.id));
  for (const stroke of next) {
    if (!original.has(stroke.id) && !ids.has(stroke.id)) merged.push(stroke);
  }
  return merged;
}

export function useInkStore(songId: string) {
  const { read, save, sync } = usePracticeSettings();
  const key = 'cues:' + songId;
  const [initial] = useState(() => read<unknown>(key, null));
  const [strokes, setStrokes] = useState(() => normalizeDrawStrokes(initial));
  const committed = useRef({ raw: initial, strokes });
  const current = useRef(strokes);
  const erased = useRef(false);
  // Another tab can change the same page, or a slow reconnect can deliver
  // the account's ink after the score is visible. Do not interrupt an eraser
  // gesture. Its final commit will merge any intervening changes below.
  useEffect(() => {
    if (!sync) return;
    function refresh() {
      if (erased.current) return;
      const raw = read<unknown>(key, null);
      if (raw === committed.current.raw) return;
      const latest = normalizeDrawStrokes(raw);
      committed.current = { raw, strokes: latest };
      current.current = latest;
      setStrokes(latest);
    }
    const unsubscribe = sync.subscribe(refresh);
    refresh();
    return unsubscribe;
  }, [sync, key, read]);
  const persist = useCallback((next: DrawStroke[]) => {
    const latest = read<unknown>(key, null);
    if (latest && latest !== committed.current.raw) {
      next = mergeInk(committed.current.strokes, next, normalizeDrawStrokes(latest));
    }
    current.current = next; setStrokes(next); erased.current = false;
    // Keep every stroke, including on dense pages. Any declined server save
    // remains visible on this device and is surfaced by PracticeSyncStatus.
    const raw = { strokes: next.map(compactStroke) };
    committed.current = { raw, strokes: next };
    save(key, raw);
  }, [key, read, save]);
  const add = useCallback((stroke: DrawStroke) => persist([...current.current, stroke]), [persist]);
  const erase = useCallback((page: number, path: Point[], aspect: number, radius: number) => {
    const next = current.current.filter(s => s.page !== page || !intersectsInk(s, path, aspect, radius));
    if (next.length !== current.current.length) { erased.current = true; current.current = next; setStrokes(next); }
  }, []);
  const finishErase = useCallback(() => { if (erased.current) persist(current.current); }, [persist]);
  return { strokes, persist, add, erase, finishErase };
}
