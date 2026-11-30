import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Bookmark, LocateFixed, Minus, Plus } from 'lucide-react';
import { getDocument, GlobalWorkerOptions, type PDFDocumentProxy } from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { staffAt, type Chart, type ScoreSystem } from './chart';
import { fileUrl, readSetting, saveSetting, type MusicFile } from './catalog';
import { MeasurePill } from './MeasurePill';
import type { PracticeBookmark } from './targets';

GlobalWorkerOptions.workerSrc = workerUrl;

export type NoteSpot = {
  id: string;
  page: number;
  x: number;
  y: number;
};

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
  noteSpots: NoteSpot[];
  part?: string;
  onMeasureClick: (measure: number) => void;
  onNoteDoubleClick: (page: number, x: number, y: number) => void;
  onSpotClick: (id: string) => void;
};

const ScorePage = memo(function ScorePage({
  pdf, page, viewport, register, systems, activeMeasure, selectedMeasure,
  loopMeasures, flaggedMeasures, noteSpots, part, onMeasureClick, onNoteDoubleClick, onSpotClick,
}: PageProps) {
  const [visible, setVisible] = useState(page === 1);
  const [aspect, setAspect] = useState(612 / 792);
  const [failed, setFailed] = useState(false);
  const node = useRef<HTMLElement | null>(null);
  const canvas = useRef<HTMLCanvasElement>(null);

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

  function handleDoubleClick(event: React.MouseEvent<HTMLElement>) {
    const host = node.current;
    if (!host) return;
    const rect = host.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const x = Math.min(0.99, Math.max(0.01, (event.clientX - rect.left) / rect.width));
    const y = Math.min(0.99, Math.max(0.01, (event.clientY - rect.top) / rect.height));
    onNoteDoubleClick(page, x, y);
  }

  return (
    <figure className="vu-score-page" ref={bind} style={{ aspectRatio: aspect }}
      onDoubleClick={handleDoubleClick} aria-label={'Score page ' + page}>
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
                  <rect className="vu-svg-staff"
                    x={system.x[0] * 1000} y={band[0] * 1000}
                    width={(system.x.at(-1)! - system.x[0]) * 1000}
                    height={(band[1] - band[0]) * 1000}
                    rx={4} />
                )}
                {system.x.slice(0, -1).map((left, index) => {
                  const measure = system.first + index;
                  const active = measure === activeMeasure;
                  const selected = measure === selectedMeasure;
                  const inLoop = Boolean(loopMeasures && measure >= loopMeasures[0] && measure <= loopMeasures[1]);
                  const w = (system.x[index + 1] - left) * 1000;
                  const h = (target[1] - target[0]) * 1000;
                  const flagged = flaggedMeasures.has(measure);
                  return (
                    <g key={measure}>
                      <rect className="vu-svg-bar"
                        data-active={active || undefined}
                        data-selected={selected || undefined}
                        data-loop={inLoop || undefined}
                        x={left * 1000} y={target[0] * 1000} width={w} height={h} rx={3} />
                      {flagged && (
                        <circle className="vu-svg-flag-dot" cx={(left + (system.x[index + 1] - left) * 0.88) * 1000}
                          cy={target[0] * 1000 + 8} r={6} />
                      )}
                    </g>
                  );
                })}
              </g>
            );
          })}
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
            return <button key={measure} type="button" className="vu-score-bar"
              tabIndex={active ? 0 : -1}
              aria-label={'Measure ' + measure + (flag?.note ? ': ' + flag.note : flag ? ' (bookmarked)' : '')}
              onClick={() => onMeasureClick(measure)}
              style={{
                top: target[0] * 100 + '%', height: (target[1] - target[0]) * 100 + '%',
                left: left * 100 + '%', width: (system.x[index + 1] - left) * 100 + '%',
              }}>
              {flag && (
                <span className="vu-bar-flag" title={flag.note || 'Bookmarked'}>
                  <Bookmark size={11} fill="currentColor" />
                </span>
              )}
            </button>;
          })}
        </div>;
      })}

      {visible && noteSpots.map(spot => (
        <button key={spot.id} type="button" className="vu-note-spot"
          aria-label="Remove highlighted note" title="Double-click or tap to remove note highlight"
          onClick={event => { event.stopPropagation(); onSpotClick(spot.id); }}
          style={{ left: spot.x * 100 + '%', top: spot.y * 100 + '%' }} />
      ))}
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
  seekMeasure: (measure: number) => void;
  toggleMeasureBookmark: (measure: number, note?: string) => void;
  removeMeasureBookmark: (measure: number) => void;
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
  songId, file, chart, part, measure, loopMeasures, bookmarks,
  seekMeasure, toggleMeasureBookmark, removeMeasureBookmark, loopMeasure,
  follow, changeFollow, currentTime, duration,
}: ScoreProps) {
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null);
  const [failure, setFailure] = useState(false);
  const [viewport, setViewport] = useState<HTMLDivElement | null>(null);
  const [page, setPage] = useState(1);
  const [zoom, setZoom] = useState(100);
  const [selectedMeasure, setSelectedMeasure] = useState<number>();
  const [noteSpots, setNoteSpots] = useState<NoteSpot[]>(() => readSetting('note-spots:' + songId, []));

  const nodes = useRef(new Map<number, HTMLElement>());
  const followTarget = useRef<number>();
  const scrollFrame = useRef<number>();
  const seekMeasureRef = useRef(seekMeasure);
  seekMeasureRef.current = seekMeasure;

  const flaggedMeasures = useMemo(() => {
    const map = new Map<number, PracticeBookmark>();
    for (const mark of bookmarks) {
      if (mark.measure) map.set(mark.measure, mark);
    }
    return map;
  }, [bookmarks]);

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
      const band = staffAt(system, part);
      const anchor = band ? (band[0] + band[1]) / 2 : system.y[0];
      const progress = duration > 0 ? clamp((currentTime - start) / Math.max(0.1, end - start), 0, 1) : 0;
      const travel = band ? 0 : Math.max(0, (system.y[1] - system.y[0]) * element.offsetHeight - viewport.clientHeight * 0.75);
      const holdIntro = system.first === 1 && currentTime < 2 && !band;
      targetTop = holdIntro ? 0 : top + anchor * element.offsetHeight - viewport.clientHeight * (band ? 0.37 : 0.12) + progress * travel;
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
  }, [active, chart, count, currentTime, duration, part, system, viewport]);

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

  // Re-center active measure cleanly when viewport dimensions change (e.g. mobile landscape rotation)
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
    seekMeasureRef.current(number);
    setSelectedMeasure(number);
  }, []);

  const handleNoteDoubleClick = useCallback((pageNum: number, x: number, y: number) => {
    setNoteSpots(prev => {
      const existing = prev.find(s => s.page === pageNum && Math.hypot(s.x - x, s.y - y) < 0.025);
      const next = existing
        ? prev.filter(s => s.id !== existing.id)
        : [...prev, { id: `${pageNum}-${Date.now()}`, page: pageNum, x, y }];
      saveSetting('note-spots:' + songId, next);
      return next;
    });
  }, [songId]);

  const removeSpot = useCallback((id: string) => {
    setNoteSpots(prev => {
      const next = prev.filter(s => s.id !== id);
      saveSetting('note-spots:' + songId, next);
      return next;
    });
  }, [songId]);

  const selectedFlag = selectedMeasure ? flaggedMeasures.get(selectedMeasure) : undefined;

  return (
    <section className="vu-score" aria-label="Sheet music">
      {count > 0 && <div className="vu-corner-page" aria-label="Current page">{page} / {count}</div>}
      <div className="vu-corner-zoom" aria-label="Zoom">
        <button type="button" aria-label="Zoom out" onClick={() => setZoom(v => Math.max(60, v - 15))} disabled={zoom <= 60}>
          <Minus size={15} />
        </button>
        <button type="button" aria-label="Zoom in" onClick={() => setZoom(v => Math.min(200, v + 15))} disabled={zoom >= 200}>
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

      <div className="vu-score-viewport" ref={setViewport} onScroll={onScroll}
        onWheel={event => { if (!event.ctrlKey && event.deltaY && follow) changeFollow(false); }}
        onTouchMove={() => { if (follow) changeFollow(false); }}
        onKeyDown={event => { if (['ArrowDown', 'ArrowUp', 'PageDown', 'PageUp', 'Home', 'End'].includes(event.key) && follow) changeFollow(false); }}
        tabIndex={0} aria-label="Scroll through score">
        {!count && <p className="vu-score-message" role="status">{failure ? <>Couldn’t load the score. <a href={fileUrl(file.key)} target="_blank" rel="noreferrer">Open PDF</a></> : 'Loading score…'}</p>}
        {pdf && <div className="vu-score-paper" style={{ '--score-zoom': zoom / 100 } as React.CSSProperties}>
          {Array.from({ length: count }, (_, index) => {
            const pageNum = index + 1;
            return <ScorePage key={pageNum} page={pageNum} pdf={pdf} viewport={viewport} register={register}
              systems={systemsByPage.get(pageNum) ?? noSystems} part={part}
              activeMeasure={pageNum === system?.page ? measure : 0}
              selectedMeasure={selectedMeasure}
              loopMeasures={loopMeasures}
              flaggedMeasures={flaggedMeasures}
              noteSpots={noteSpots.filter(s => s.page === pageNum)}
              onMeasureClick={handleMeasureClick}
              onNoteDoubleClick={handleNoteDoubleClick}
              onSpotClick={removeSpot} />;
          })}
        </div>}
      </div>
    </section>
  );
}
