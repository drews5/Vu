import { useEffect, useRef, useState } from 'react';
import type { ScoreSystem } from './chart';

const surface = '.vu-score-viewport, .vu-notation, .vu-lyrics-view, .vu-listen-scroll';
export const standSurface = (target: EventTarget | null) => target instanceof Element && !target.closest('.vu-score-message')
  ? target.closest<HTMLElement>(surface) : null;

export function scroller(stage: HTMLElement) {
  return [...stage.querySelectorAll<HTMLElement>('.vu-score-viewport, .vu-notation, .vu-reader-surface *')]
    .find(el => el.scrollHeight > el.clientHeight + 4 && /auto|scroll/.test(getComputedStyle(el).overflowY));
}

/** Turn by whole pages when they fit the screen, otherwise by line of music. */
export function turnScore(stage: HTMLElement, step: 1 | -1, systems?: ScoreSystem[]) {
  const view = scroller(stage);
  if (!view) return;
  const height = view.clientHeight;
  const from = view.scrollTop;
  const offset = view.getBoundingClientRect().top - from;
  const box = (el: Element) => {
    const rect = el.getBoundingClientRect();
    return { top: rect.top - offset, height: rect.height };
  };
  const pages = [...view.querySelectorAll('.vu-score-page')].map(box);
  const whole = pages.length > 0 && pages.every(page => page.height <= height + 4);
  const stops = whole ? pages.map(page => ({ top: page.top, bottom: page.top + page.height }))
    : pages.length && systems?.length ? systems.flatMap(row => {
      const page = pages[row.page - 1];
      return page ? [{ top: page.top + row.y[0] * page.height - 12, bottom: page.top + row.y[1] * page.height + 12 }] : [];
    }) : [...view.querySelectorAll('.vu-svg-flow > *')].map(box).map(row => ({ top: row.top - 8, bottom: row.top + row.height }));

  let to = from + step * height * 0.8;
  if (step === 1) {
    const cut = stops.find(stop => stop.bottom > from + height + 4);
    // A line taller than the screen moves down in parts, so no voice is skipped.
    if (cut) to = cut.top > from + 8 ? cut.top : from + Math.min(height * 0.8, cut.bottom - from - height + 8);
  } else {
    to = stops.find(stop => stop.top >= from - height + 8 && stop.top < from - 8)?.top ?? to;
  }
  view.scrollTo({ top: Math.max(0, to),
    behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
}

const darkKey = 'vu:dark-page';
export function useDarkPage() {
  const [dark, setDark] = useState(() => {
    try { return localStorage.getItem(darkKey) === '1'; } catch { return false; }
  });
  return [dark, () => {
    setDark(!dark);
    try { localStorage.setItem(darkKey, dark ? '0' : '1'); } catch { /* Lasts until reload. */ }
  }] as const;
}

// Shown the first two times only. Safari on iPhone can't hide its own bars, so
// say how to lose them there.
export function useStandHint(open: boolean) {
  const [hint, setHint] = useState('');
  const seen = useRef(false);
  useEffect(() => {
    if (!open) { setHint(''); return; } // Leaving, or already found the controls.
    if (seen.current) return;
    seen.current = true;
    let count = 0;
    try {
      count = Number(localStorage.getItem('vu:stand-hint')) || 0;
      localStorage.setItem('vu:stand-hint', String(count + 1));
    } catch { /* Show it once this visit. */ }
    if (count >= 2) return;
    const touch = window.matchMedia('(pointer: coarse)').matches;
    const safari = /iPhone|iPod/.test(navigator.userAgent) && !(navigator as Navigator & { standalone?: boolean }).standalone;
    setHint((touch ? 'Tap the sides to turn, the middle for controls.' : 'Arrow keys turn the page. Click the middle for controls.') +
      (safari ? ' To hide Safari’s bars, add this site to your Home Screen.' : ''));
    const timer = window.setTimeout(() => setHint(''), safari ? 7000 : 4500);
    return () => window.clearTimeout(timer);
  }, [open]);
  return hint;
}
