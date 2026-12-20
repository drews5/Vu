import type { Song } from './catalog';
import { readMemberId, readMemberSession } from '../memberHub/session';

function deviceLayout(): 1 | 2 {
  try {
    const pref = JSON.parse(localStorage.getItem('vu-practice-v2:' + encodeURIComponent(readMemberId()) + ':systems-per-page') ?? 'null');
    if (pref?.value === 1) return 1;
  } catch { /* Storage may be disabled. */ }
  return 2;
}

// Just the first, monochrome page in the current layout. The reader snapshot
// includes it on a cold start so the stage can paint before PDF.js is ready.
// Keep it in memory only for the current session. No preloads on Data Saver.
let openings: { token: string; layout: 1 | 2; pages: Record<string, string> } | undefined;
export function requestedOpenings(token: string) {
  const network = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
  if (network?.saveData || network?.effectiveType?.includes('2g')) return;
  const layout = deviceLayout();
  if (openings?.token !== token || openings.layout !== layout) return layout;
}

export function acceptOpenings(token: string, layout?: 1 | 2, pages?: Record<string, string>) {
  if (!layout || !pages || token !== readMemberSession()) return;
  openings = { token, layout, pages };
}

export function rememberOpening(token: string, key: string, layout: number, image: string) {
  if (openings?.token === token && (!layout || layout === openings.layout)) {
    openings.pages[key + ':' + layout] = image;
  }
}

export function firstSheet(key: string | undefined, layout: number) {
  // The two public alumni PDFs have their own small, static images. Never
  // use a member's cached arrangement for a public song of the same name.
  if (key === '/practice/all-for-us/All%20For%20Us%20FINAL%20SCORE.pdf') return '/practice/all-for-us/opening-v1.png';
  if (key === '/practice/all-for-us/All_For_Us.pdf') return '/practice/all-for-us/alternate-v1.png';
  if (!key || !openings || openings.token !== readMemberSession()) return;
  const data = openings.pages[key + ':' + layout];
  if (typeof data === 'string' && data.startsWith('iVBORw0KGgo') && data.length < 54000) return 'data:image/png;base64,' + data;
}

// Preload the requested arrangement, never the engraving engine. The reader
// and piano share the same in-flight edition if opened before it completes.
export function preloadScore(song: Song) {
  const source = song.files.find(file => file.kind === 'source');
  if (!source && !song.files.some(file => file.kind === 'score')) return;
  void import('./scoreDocument').catch(() => {});
  if (!source) return;
  const layout = deviceLayout();
  void import('./scoreEdition').then(m => m.readEdition(source, layout)).catch(() => {});
}
