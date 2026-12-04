import { useEffect, useRef } from 'react';

const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));
const center = (a: Touch, b: Touch) => ({ x: (a.clientX + b.clientX) / 2, y: (a.clientY + b.clientY) / 2 });
const distance = (a: Touch, b: Touch) => Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);

type Options = { viewport: HTMLDivElement | null; zoom: number; setZoom: (n: number) => void;
  min: number; max: number; onStart: () => void };
type Pinch = { ids: [number, number]; startDistance: number; startZoom: number; zoom: number;
  paper: HTMLElement; anchor: HTMLElement; u: number; v: number; x: number; y: number };

export function useScorePinch(options: Options) {
  const latest = useRef(options);
  latest.current = options;
  const { viewport } = options;
  useEffect(() => {
    if (!viewport) return;
    let pinch: Pinch | null = null;
    let blocked = false;
    let frame = 0;
    let suppressClickUntil = 0;
    const apply = () => {
      frame = 0;
      if (!pinch) return;
      const p = pinch;
      p.paper.style.setProperty('--score-zoom', String(p.zoom / 100));
      const rect = p.anchor.getBoundingClientRect();
      // Keep the exact score location beneath the center of the two fingers.
      viewport.scrollLeft += rect.left + rect.width * p.u - p.x;
      viewport.scrollTop += rect.top + rect.height * p.v - p.y;
    };
    const finish = () => {
      if (!pinch) return;
      if (frame) { cancelAnimationFrame(frame); frame = 0; }
      apply();
      const p = pinch;
      pinch = null;
      delete viewport.dataset.pinching;
      latest.current.setZoom(p.zoom);
      viewport.dispatchEvent(new Event('vu-score-pinch-end'));
    };
    const begin = (event: TouchEvent) => {
      if (event.touches.length < 2 || pinch) return;
      const paper = viewport.querySelector<HTMLElement>('.vu-score-paper, .vu-notation-sheet');
      if (!paper) return;
      const a = event.touches[0], b = event.touches[1];
      if (!viewport.contains(a.target as Node) || !viewport.contains(b.target as Node)) return;
      if (event.cancelable) event.preventDefault();
      const mid = center(a, b);
      const hit = document.elementFromPoint(mid.x, mid.y);
      let anchor = hit?.closest<HTMLElement>('.vu-score-page, .vu-notation-sheet');
      if (!anchor || !paper.contains(anchor)) {
        // Midpoint may lie in a margin or the gap between pages.
        const pages = Array.from(paper.querySelectorAll<HTMLElement>('.vu-score-page'));
        anchor = pages.reduce<HTMLElement | null>((best, page) => {
          const gap = (el: HTMLElement) => {
            const r = el.getBoundingClientRect();
            return Math.max(r.top - mid.y, mid.y - r.bottom, 0);
          };
          return !best || gap(page) < gap(best) ? page : best;
        }, null) ?? paper;
      }
      const rect = anchor.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const z = latest.current.zoom;
      pinch = { ids: [a.identifier, b.identifier], startDistance: Math.max(1, distance(a,b)),
        startZoom: z, zoom: z, paper, anchor, u: (mid.x - rect.left) / rect.width,
        v: (mid.y - rect.top) / rect.height, x: mid.x, y: mid.y };
      blocked = true;
      viewport.dataset.pinching = 'true';
      window.dispatchEvent(new CustomEvent('vu-score-pinch-start', { detail: viewport }));
      latest.current.onStart();
    };
    const move = (event: TouchEvent) => {
      if (!blocked && event.touches.length >= 2) begin(event);
      if (!blocked) return;
      if (event.cancelable) event.preventDefault();
      if (!pinch) return;
      const a = Array.from(event.touches).find(t => t.identifier === pinch!.ids[0]);
      const b = Array.from(event.touches).find(t => t.identifier === pinch!.ids[1]);
      if (!a || !b) { finish(); return; }
      const mid = center(a, b);
      pinch.zoom = clamp(Math.round(pinch.startZoom * distance(a,b) / pinch.startDistance), latest.current.min, latest.current.max);
      pinch.x = mid.x; pinch.y = mid.y;
      if (!frame) frame = requestAnimationFrame(apply);
    };
    const end = (event: TouchEvent) => {
      if (!blocked) return;
      if (event.cancelable) event.preventDefault();
      if (pinch && !pinch.ids.every(id => Array.from(event.touches).some(t => t.identifier === id))) finish();
      if (!event.touches.length) { blocked = false; suppressClickUntil = performance.now() + 350; }
    };
    const click = (event: MouseEvent) => {
      if (!blocked && performance.now() >= suppressClickUntil) return;
      event.preventDefault(); event.stopPropagation();
    };
    const preventNative = (event: Event) => { if (event.cancelable) event.preventDefault(); };
    const config = { passive: false, capture: true } as const;
    viewport.addEventListener('touchstart', begin, config);
    viewport.addEventListener('touchmove', move, config);
    viewport.addEventListener('touchend', end, config);
    viewport.addEventListener('touchcancel', end, config);
    viewport.addEventListener('click', click, true);
    // WebKit exposes an additional proprietary gesture event.
    for (const name of ['gesturestart','gesturechange','gestureend']) viewport.addEventListener(name, preventNative, config);
    return () => {
      if (frame) cancelAnimationFrame(frame);
      delete viewport.dataset.pinching;
      viewport.removeEventListener('touchstart', begin, true);
      viewport.removeEventListener('touchmove', move, true);
      viewport.removeEventListener('touchend', end, true);
      viewport.removeEventListener('touchcancel', end, true);
      viewport.removeEventListener('click', click, true);
      for (const name of ['gesturestart','gesturechange','gestureend']) viewport.removeEventListener(name, preventNative, true);
    };
  }, [viewport]);
}
