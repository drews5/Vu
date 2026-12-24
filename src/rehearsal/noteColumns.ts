import { OPS, Util, type PDFDocumentProxy } from 'pdfjs-dist';
import type { Chart, ScoreSystem } from './chart';
import type { PlayedNote } from './museScore';

/**
 * Where the notes sit on the printed page. MuseScore spaces music by rhythm,
 * lyrics and accidentals, so sliding evenly across a measure drifts off the
 * notes. The page itself has every note head: as a character in older files, and
 * as a drawn outline in newer ones.
 */
type Head = { x: number; y: number };
export type Anchor = [time: number, x: number];

// Whole, half, black and cross heads in the standard music font.
const isHead = (code: number) => code >= 0xe0a0 && code <= 0xe0b5;
const isRest = (code: number) => code >= 0xe4e4 && code <= 0xe4ea;

async function readHeads(pdf: PDFDocumentProxy, page: number, spaces: number[]): Promise<{ heads: Head[]; rests: Head[] }> {
  const sheet = await pdf.getPage(page);
  const view = sheet.getViewport({ scale: 1 });
  const { fnArray, argsArray } = await sheet.getOperatorList();
  const heads: Head[] = [];
  const rests: Head[] = [];
  const stack: number[][] = [];
  let matrix = view.transform as number[];
  let text = matrix;
  let size = 0;
  const space = [...spaces].sort((a, b) => a - b)[spaces.length >> 1] * view.height;
  for (let i = 0; i < fnArray.length; i++) {
    const op = fnArray[i];
    const args = argsArray[i];
    if (op === OPS.save) stack.push(matrix);
    else if (op === OPS.restore) matrix = stack.pop() ?? (view.transform as number[]);
    else if (op === OPS.transform) matrix = Util.transform(matrix, args);
    else if (op === OPS.setFont) size = args[1];
    else if (op === OPS.beginText) text = matrix;
    else if (op === OPS.setTextMatrix) text = Util.transform(matrix, args[0]?.length ? args[0] : args);
    else if (op === OPS.showText) {
      let advance = 0;
      for (const glyph of args[0]) {
        if (typeof glyph === 'number') { advance -= glyph * size / 1000; continue; }
        const code = glyph?.unicode?.codePointAt(0) ?? 0;
        const width = (glyph?.width ?? 0) * size / 1000;
        if (isHead(code) || isRest(code)) {
          const [x, y] = Util.applyTransform([advance + width / 2, 0], text);
          (isHead(code) ? heads : rests).push({ x: x / view.width, y: y / view.height });
        }
        advance += width;
      }
    } else if (op === OPS.constructPath && [OPS.fill, OPS.eoFill].includes(fnArray[i + 1])) {
      const box = headOutline(args[0], args[1], matrix, space);
      if (box) heads.push({ x: box[0] / view.width, y: box[1] / view.height });
    }
  }
  return { heads, rests };
}

// A head is a smooth outline one staff space tall and wider than it is high. An
// "o" in lyrics or directions is taller, and a dot is far smaller.
function headOutline(commands: number[], values: number[], matrix: number[], space: number) {
  const contours = commands.filter(command => command === OPS.moveTo).length;
  const curves = commands.filter(command => command === OPS.curveTo).length;
  const lines = commands.filter(command => command === OPS.lineTo).length;
  if (contours < 1 || contours > 2 || curves + lines > 40) return;
  let left = Infinity, right = -Infinity, top = Infinity, bottom = -Infinity;
  for (let i = 0; i + 1 < values.length; i += 2) {
    const [x, y] = Util.applyTransform([values[i], values[i + 1]], matrix);
    left = Math.min(left, x); right = Math.max(right, x);
    top = Math.min(top, y); bottom = Math.max(bottom, y);
  }
  const width = (right - left) / space;
  const height = (bottom - top) / space;
  const smooth = !lines && curves >= 4 && height < 1.12 && width > 1.12;
  // Beatbox parts use crosses.
  const cross = lines >= 12 && curves >= 12 && height < 1.06 && width > 1.22;
  if (height < 0.95 || width > 2 || !smooth && !cross) return;
  return [(left + right) / 2, (top + bottom) / 2] as const;
}

const cache = new WeakMap<PDFDocumentProxy, Map<number, ReturnType<typeof readHeads>>>();
export function pageHeads(pdf: PDFDocumentProxy, page: number, systems: ScoreSystem[]) {
  let pages = cache.get(pdf);
  if (!pages) cache.set(pdf, pages = new Map());
  let request = pages.get(page);
  if (!request) {
    // The chart pads each staff by 0.85 of its height of four spaces.
    const spaces = systems.flatMap(system => Object.values(system.staffs).map(([top, bottom]) => (bottom - top) / 1.85 / 4));
    request = spaces.length ? readHeads(pdf, page, spaces) : Promise.resolve({ heads: [], rests: [] });
    pages.set(page, request);
    request.catch(() => pages.delete(page));
  }
  return request;
}

function columns(marks: Head[], gap: number) {
  const found: number[][] = [];
  for (const { x } of [...marks].sort((a, b) => a.x - b.x)) {
    const last = found.at(-1);
    // Seconds within a chord sit side by side but belong to one moment.
    if (last && x - last[0] < gap) last.push(x);
    else found.push([x]);
  }
  return found.map(xs => {
    // The side most heads share is the one attached to the beat.
    const groups = xs.map(x => [xs.filter(other => Math.abs(other - x) < gap * 0.2).length, x] as const);
    return groups.reduce((best, item) => item[0] > best[0] ? item : best)[1];
  });
}

/** Moments and page positions for one line of music, in order. */
export function lineAnchors(system: ScoreSystem, marks: { heads: Head[]; rests: Head[] }, chart: Chart, aspect: number,
  tracks?: Record<string, PlayedNote[]>): Anchor[] {
  const parts = Object.keys(system.staffs);
  const heights = Object.values(system.staffs).map(([top, bottom]) => (bottom - top) / 1.85 / 4);
  if (!heights.length) return [];
  // Page widths and heights are both stored as fractions, so convert.
  const gap = heights.sort((a, b) => a - b)[heights.length >> 1] / aspect * 1.5;
  const within = ({ y }: Head) => y > system.y[0] - 0.01 && y < system.y[1] + 0.01;
  const anchors: Anchor[] = [];
  const leads: number[] = [];
  const pending: { index: number; time: number }[] = [];
  for (let i = 0; i < system.x.length - 1; i++) {
    const measure = system.first + i;
    const [left, right] = [system.x[i], system.x[i + 1]];
    const start = chart.times[measure - 1];
    const end = chart.times[measure];
    if (start === undefined || end === undefined) break;
    const inside = (mark: Head) => within(mark) && mark.x > left && mark.x < right;
    const printed = columns(marks.heads.filter(inside), gap);
    const beats = new Map<number, [part: string, pitch: number][]>();
    let length = chart.beats?.[measure - 1] ?? 0;
    for (const part of parts) for (const [bar, beat, duration, pitch] of chart.notes[part] ?? []) {
      if (bar !== measure) continue;
      const key = Math.round(beat * 1000) / 1000;
      beats.set(key, [...(beats.get(key) ?? []), [part, pitch]]);
      if (!chart.beats) length = Math.max(length, beat + duration);
    }
    const moments = [...beats].sort(([a], [b]) => a - b).map(([beat, notes]): [number, number] => {
      const even = start + (end - start) * beat / Math.max(length, beat + 0.01);
      // A tempo change inside the measure moves the beat. The part knows when.
      const near = (tracks ? notes : []).flatMap(([part, pitch]) => (tracks![part] ?? [])
        .filter(note => Math.abs(note.start - even) < (end - start) * 0.2)
        .map(note => ({ time: note.start, off: Math.abs(note.start - even) + (note.pitch === pitch ? 0 : 10) })));
      const time = near.length ? near.reduce((best, note) => note.off < best.off ? note : best).time : even;
      return [beat, time];
    });
    const add = (time: number, x: number) => {
      const last = anchors.at(-1);
      if (!last || time > last[0] + 0.001 && x > last[1]) anchors.push([time, x]);
    };
    const rest = columns(marks.rests.filter(inside), gap);
    if (moments[0]?.[0] !== 0 || !printed.length) {
      const first = Math.min(...rest, ...printed);
      // Without rhythm data, the first mark in the measure is its downbeat.
      if (Number.isFinite(first) && (rest.includes(first) || !moments.length)) add(start, first);
      else pending.push({ index: anchors.length, time: start });
    } else if (i) leads.push(printed[0] - left);
    if (moments.length && printed.length === moments.length) moments.forEach(([, time], n) => add(time, printed[n]));
    else if (moments.length && printed.length) {
      add(moments[0][1], printed[0]);
      if (moments.length > 1 && printed.length > 1) add(moments.at(-1)![1], printed.at(-1)!);
    }
  }
  // A measure that opens with a rest starts where its neighbours' notes do.
  const lead = leads.sort((a, b) => a - b)[leads.length >> 1] ?? gap;
  for (const { index, time } of pending.reverse()) {
    const measure = chart.times.indexOf(time) + 1 - system.first;
    const next = anchors[index]?.[1] ?? system.x[measure + 1];
    const x = Math.min(measure ? system.x[measure] + lead : Math.max(system.x[0] + lead, next - gap * 3), next - gap * 0.5);
    const previous = anchors[index - 1];
    if ((!previous || previous[0] < time && previous[1] < x) && x > system.x[measure]) anchors.splice(index, 0, [time, x]);
  }
  const last = system.first + system.x.length - 1;
  const end = chart.times[last - 1];
  const tail = anchors.at(-1);
  if (tail && end > tail[0] && system.x.at(-1)! > tail[1]) anchors.push([end, system.x.at(-1)!]);
  return anchors;
}

export function anchorAt(anchors: Anchor[], time: number) {
  let index = 0;
  while (index < anchors.length - 1 && anchors[index + 1][0] <= time) index++;
  const [from, x] = anchors[index];
  const next = anchors[index + 1];
  if (!next || time <= from) return x;
  return x + (next[1] - x) * (time - from) / (next[0] - from);
}
