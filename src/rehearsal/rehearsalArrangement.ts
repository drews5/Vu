import { fileUrl, type MusicFile } from './catalog';
import { formatChartSections, type ScoreSystem } from './chart';
import { readMuseScore } from './museScore';
import { nativePianoTracks } from './museScoreMidi';
import { compactStyle, fitEdgeDirections, pairedSystems, systemRows } from './nativeLayout';
import { exportMuseScorePdf, openMuseScore, type NativeBand, type NativeMeasurePositions, type NativeScore } from './museScorePdf';

export type SystemsPerPage = 1 | 2;
type LayoutKey = SystemsPerPage | 'legacy-2';

function applyLayout(document: Document, baseline: NativeMeasurePositions, systems: SystemsPerPage, staffCount: number, legacyLayout: boolean) {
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

  if (systems === 1 || !legacyLayout) fitEdgeDirections(score, rows.map(row => row.at(-1)!.id), systems === 1);
  if (systems === 2 && !legacyLayout) {
    const style = score.querySelector(':scope > Style') ?? score.insertBefore(document.createElement('Style'), score.firstChild);
    compactStyle(style, staffCount, pairedSystems(baseline, baseline));
    return;
  }

  // Keep existing geometry for one-system pages and for reopening notes
  // drawn on a previous, tall two-system page. Coordinates are page-relative.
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
  // Native bands are in the same coordinate space as measure positions.
  // One engine call replaces exporting and XML-parsing every page as SVG.
  const pageBands = new Map<number, NativeBand[]>();
  const bands = await score.staffSystemBands();
  for (const band of bands) {
    const page = pageBands.get(band.page) ?? [];
    page.push(band);
    pageBands.set(band.page, page);
  }
  const heights = bands.map(b => b.height).sort((a, b) => a - b);
  const unit = heights[Math.floor(heights.length / 2)] || 100;
  return rows.map(row => {
    const first = row[0];
    const last = row.at(-1)!;
    const staffs: ScoreSystem['staffs'] = {};
    for (const band of pageBands.get(first.page) ?? []) {
      const middle = band.y + band.height / 2;
      const name = names[band.partIndex];
      if (!name || middle < first.y || middle > first.y + first.sy) continue;
      const start = Math.max(0, band.y - unit * 0.3) / height;
      const end = Math.min(height, band.y + band.height + unit * 0.55) / height;
      staffs[name] = [start, end];
    }
    return {
      page: first.page + 1, first: first.id + 1,
      x: [...row.map(bar => bar.x / width), (last.x + last.sx) / width],
      y: [Math.max(0, first.y - unit * 0.6) / height, Math.min(height, first.y + first.sy + unit) / height],
      staffs,
    };
  });
}

async function fetchSource(source: MusicFile) {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 20000);
  try {
    const response = await fetch(fileUrl(source.key), { signal: controller.signal });
    if (!response.ok) throw new Error('The score could not load.');
    return new File([await response.blob()], source.name);
  } finally { window.clearTimeout(timer); }
}

type StagedSource = { file: File; exportOriginal?: boolean };

async function loadArrangement(source: MusicFile, preferredLayout?: SystemsPerPage, staged?: StagedSource) {
  const file = staged?.file ?? await fetchSource(source);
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
    const engravings = new Map<LayoutKey, Promise<Engraving>>();
    // Reuse the officer's open score for the original PDF, the MIDI tracks
    // and subsequent layout exports. Do not refetch a just-uploaded file.
    let originalPdf: Blob | undefined;
    if (staged?.exportOriginal) originalPdf = await exportMuseScorePdf(score).catch(() => undefined);
    // A native score that already has the required page turns and rehearsal
    // marks can export directly. Avoid starting a second engine just to
    // recreate the same geometry. Piano-only loads never render a page.
    if (preferredLayout === 2 && (practice.marks.length || !chart.sections.length) && pairedSystems(layout, layout)) {
      try {
        const result = await exportScore(score, layout, chart, practice.staves, originalPdf);
        engravings.set(2, Promise.resolve(result));
      } catch { /* The regular layout pass can still retry the export. */ }
    }
    return { practice, chart, layout, xml, tracks, engravings, originalPdf };
  } finally { score.destroy(false); }
}

const arrangements = new Map<string, ReturnType<typeof loadArrangement>>();
export function rehearsalArrangement(source: MusicFile, preferredLayout?: SystemsPerPage, staged?: StagedSource) {
  const cached = arrangements.get(source.key);
  if (cached) return cached;
  const request = loadArrangement(source, preferredLayout, staged).catch(error => {
    if (arrangements.get(source.key) === request) arrangements.delete(source.key);
    throw error;
  });
  if (arrangements.size >= 3) arrangements.delete(arrangements.keys().next().value!);
  arrangements.set(source.key, request);
  return request;
}

type Arrangement = Awaited<ReturnType<typeof loadArrangement>>;
type Engraving = { pdf: Blob; chart: Arrangement['chart'] };

export async function arrangeRehearsalPdf(source: MusicFile, systems: SystemsPerPage, legacyLayout = false) {
  const key: LayoutKey = systems === 2 && legacyLayout ? 'legacy-2' : systems;
  const arrangement = await rehearsalArrangement(source, legacyLayout ? 1 : systems);
  const existing = arrangement.engravings.get(key);
  if (existing) return existing;
  const preceding = [...arrangement.engravings.values()];
  const render = Promise.allSettled(preceding).then(() => engrave(arrangement, systems, legacyLayout)).catch(error => {
    arrangement.engravings.delete(key);
    throw error;
  });
  arrangement.engravings.set(key, render);
  return render;
}

async function engrave(arrangement: Arrangement, systems: SystemsPerPage, legacyLayout: boolean): Promise<Engraving> {
  const document = new DOMParser().parseFromString(arrangement.xml, 'application/xml');
  const { staves } = arrangement.practice;
  if (!arrangement.practice.marks.length) addLetters(document, arrangement.chart.sections);
  applyLayout(document, arrangement.layout, systems, staves.filter(staff => staff.visible).length, legacyLayout);
  const file = new File([new XMLSerializer().serializeToString(document)], 'Practice.mscx');
  const score = await openMuseScore(file);
  try {
    let layout = await score.measurePositions();
    if (systems === 2 && !legacyLayout) {
      // Read the engine's internal units once and adjust them proportionally.
      // Relayout on the same instance, without reloading the score or worker.
      for (let i = 0; !pairedSystems(layout, arrangement.layout); i++) {
        if (i >= 4) throw new Error('This score needs more space. Use one system per page.');
        const { spatium } = await score.getStyleValues(['spatium']);
        if (!(spatium > 0) || !await score.setStyleValues({ spatium: spatium * 0.9 })) {
          throw new Error('The score spacing could not be adjusted.');
        }
        await score.relayout();
        layout = await score.measurePositions();
      }
    }
    return await exportScore(score, layout, arrangement.chart, staves);
  } finally { score.destroy(false); }
}

export async function exportScore(
  score: NativeScore, layout: NativeMeasurePositions, chart: Arrangement['chart'], staves: Arrangement['practice']['staves'],
  original?: Blob,
): Promise<Engraving> {
  const names = [...new Set(staves.map(staff => staff.label))];
  const systems = await readSystems(score, layout, names);
  const pdf = original ?? await exportMuseScorePdf(score);
  return { pdf, chart: { ...chart, systems } };
}
