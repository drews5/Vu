import { fileUrl, type MusicFile } from './catalog';
import { formatChartSections, type ScoreSystem } from './chart';
import { readMuseScore } from './museScore';
import { nativePianoTracks } from './museScoreMidi';
import { openMuseScore, type NativeMeasurePositions, type NativeScore } from './museScorePdf';

export type SystemsPerPage = 1 | 2;

function systemRows(positions: NativeMeasurePositions) {
  const rows: NativeMeasurePositions['elements'][] = [];
  for (const bar of positions.elements) {
    if (bar.geometryAvailable === false) continue;
    const previous = rows.at(-1)?.[0];
    if (!previous || bar.page !== previous.page || Math.abs(bar.y - previous.y) > 2) rows.push([]);
    rows.at(-1)!.push(bar);
  }
  return rows;
}

function applyLayout(document: Document, baseline: NativeMeasurePositions, systems: SystemsPerPage) {
  const score = document.querySelector('museScore > Score')!;
  const measures = [...score.querySelectorAll(':scope > Staff:first-of-type > Measure')];
  const rows = systemRows(baseline);
  if (!rows.length || !measures.length) return;
  for (const element of score.querySelectorAll(':scope > Staff > Measure > LayoutBreak')) {
    if (/^(line|page)$/.test(element.querySelector('subtype')?.textContent ?? '')) element.remove();
  }
  rows.slice(0, -1).forEach((row, index) => {
    const measure = measures[row.at(-1)!.id];
    if (!measure) return;
    const layoutBreak = document.createElement('LayoutBreak');
    const subtype = document.createElement('subtype');
    subtype.textContent = (index + 1) % systems === 0 ? 'page' : 'line';
    layoutBreak.append(subtype);
    measure.append(layoutBreak);
  });

  const pageHeight = score.querySelector(':scope > Style > pageHeight');
  if (pageHeight) {
    const unitsPerInch = baseline.pageSize.height / Number(pageHeight.textContent);
    const sizes = rows.map(([row]) => row.sy);
    const height = Math.max(...rows.filter((_, i) => i % systems === 0).map(([row], index) =>
      sizes.slice(index * systems, (index + 1) * systems).reduce((a, b) => a + b, 0) +
      (index === 0 ? row.y : rows[0][0].y / 2)));
    if (unitsPerInch > 0 && height > 0) {
      pageHeight.textContent = String(Math.ceil((height / unitsPerInch + (systems === 2 ? 2.4 : 1.25)) * 4) / 4);
    }
  }
}

function addLetters(document: Document, sections: [number, string][]) {
  const measures = [...document.querySelectorAll('museScore > Score > Staff:first-of-type > Measure')];
  for (const [bar, name] of sections) {
    const voice = measures[bar - 1]?.querySelector(':scope > voice');
    if (!voice) continue;
    const existing = voice.querySelector(':scope > RehearsalMark > text');
    if (existing) {
      existing.textContent = name;
      continue;
    }
    const mark = document.createElement('RehearsalMark');
    const label = document.createElement('text');
    label.textContent = name;
    mark.append(label);
    const firstNote = voice.querySelector(':scope > Chord, :scope > Rest');
    voice.insertBefore(mark, firstNote);
  }
}

async function readSystems(score: NativeScore, positions: NativeMeasurePositions, names: string[]): Promise<ScoreSystem[]> {
  const { width, height } = positions.pageSize;
  const rows = systemRows(positions);
  const pageBands = new Map<number, number[][]>();
  for (const [first] of rows) {
    if (pageBands.has(first.page)) continue;
    const xml = new DOMParser().parseFromString(await score.saveSvg(first.page), 'image/svg+xml');
    const staffs = new Map<string, number[]>();
    for (const line of xml.querySelectorAll('.StaffLines[points]')) {
      const transform = line.closest('[transform]')?.getAttribute('transform');
      if (!transform?.startsWith('matrix(')) continue;
      const [, , , scale, , y] = transform.slice(7, -1).trim().split(/[ ,]+/).map(Number);
      const [, lineY] = (line.getAttribute('points') ?? '').trim().split(/[ ,]+/).map(Number);
      if (!Number.isFinite(y + lineY * scale)) continue;
      const values = staffs.get(transform) ?? [];
      values.push(y + lineY * scale);
      staffs.set(transform, values);
    }
    pageBands.set(first.page, [...staffs.values()].filter(lines => lines.length >= 4).sort((a, b) => a[0] - b[0]));
  }

  return rows.map(row => {
    const first = row[0];
    const last = row.at(-1)!;
    const bands = (pageBands.get(first.page) ?? []).filter(lines => lines[0] >= first.y - 2 && lines[0] < first.y + first.sy);
    const staffs: ScoreSystem['staffs'] = {};
    if (bands.length === names.length) bands.forEach((band, index) => {
      const start = Math.max(0, Math.min(...band) - 30) / height;
      const end = Math.min(height, Math.max(...band) + 55) / height;
      const name = names[index];
      staffs[name] = staffs[name] ? [staffs[name][0], end] : [start, end];
    });
    return {
      page: first.page + 1, first: first.id + 1,
      x: [...row.map(bar => bar.x / width), (last.x + last.sx) / width],
      y: [Math.max(0, first.y - 60) / height, Math.min(height, first.y + first.sy + 100) / height],
      staffs,
    };
  });
}

async function loadArrangement(source: MusicFile) {
  const response = await fetch(fileUrl(source.key));
  if (!response.ok) throw new Error('The MuseScore file could not load.');
  const file = new File([await response.blob()], source.name);
  const practice = await readMuseScore(file.name, await file.arrayBuffer());
  const score = await openMuseScore(file);
  try {
    const layout = await score.measurePositions();
    const xml = new TextDecoder().decode(await score.saveMsc('mscx'));
    const tracks = await score.saveMidi(false, false).then(bytes => nativePianoTracks(bytes, practice.staves))
      .catch(() => undefined);
    const times = [...practice.chart.times];
    if (!practice.repeatEnds.size && !practice.hasJumps) {
      for (const event of layout.events) {
        if (event.elid >= 0 && event.elid < times.length - 1) times[event.elid] = event.position / 1000;
      }
      if (!times.every((time, i) => !i || time > times[i - 1])) times.splice(0, times.length, ...practice.chart.times);
    }
    const chart = { ...practice.chart, times, tracks: {}, quality: 'score' as const,
      sections: practice.marks.length ? practice.marks : formatChartSections(practice.chart.sections) };
    return { practice, chart, layout, xml, tracks, engravings: new Map<SystemsPerPage, Promise<Engraving>>() };
  } finally { score.destroy(false); }
}

const arrangements = new Map<string, ReturnType<typeof loadArrangement>>();
export function rehearsalArrangement(source: MusicFile) {
  const cached = arrangements.get(source.key);
  if (cached) return cached;
  const request = loadArrangement(source).catch(error => {
    arrangements.delete(source.key);
    throw error;
  });
  if (arrangements.size >= 3) arrangements.delete(arrangements.keys().next().value!);
  arrangements.set(source.key, request);
  return request;
}

type Arrangement = Awaited<ReturnType<typeof loadArrangement>>;
type Engraving = { pdf: Blob; chart: Arrangement['chart'] };

export async function arrangeRehearsalPdf(source: MusicFile, systems: SystemsPerPage) {
  const arrangement = await rehearsalArrangement(source);
  const existing = arrangement.engravings.get(systems);
  if (existing) return existing;
  const preceding = [...arrangement.engravings.values()];
  const render = Promise.allSettled(preceding).then(() => engrave(arrangement, systems)).catch(error => {
    arrangement.engravings.delete(systems);
    throw error;
  });
  arrangement.engravings.set(systems, render);
  return render;
}

async function engrave(arrangement: Arrangement, systems: SystemsPerPage): Promise<Engraving> {
  const document = new DOMParser().parseFromString(arrangement.xml, 'application/xml');
  if (!arrangement.practice.marks.length) addLetters(document, arrangement.chart.sections);
  applyLayout(document, arrangement.layout, systems);
  const file = new File([new XMLSerializer().serializeToString(document)], 'Practice.mscx');
  const score = await openMuseScore(file);
  try {
    const pdf = await score.savePdf();
    const layout = await score.measurePositions();
    const names = arrangement.practice.staves.filter(staff => staff.visible).map(staff => staff.label);
    const systems = await readSystems(score, layout, names);
    return { pdf: new Blob([new Uint8Array(pdf)], { type: 'application/pdf' }), chart: { ...arrangement.chart, systems } };
  } finally { score.destroy(false); }
}
