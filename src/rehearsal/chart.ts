import { fileUrl, inferLabel, isFullLabel, type MusicFile, type Song } from './catalog';
import type { Hairpin } from './swells';
import { rehearsalScoreLayout, rehearsalScoreSuffix } from './rehearsalScoreLayout';

export type StaffBand = [top: number, bottom: number];
export type ScoreSystem = {
  page: number;
  first: number;
  x: number[];
  y: StaffBand;
  staffs: Record<string, StaffBand>;
};
export type ScoreNote = [measure: number, beat: number, duration: number, pitch: number];
export type Chart = {
  file: string;
  parts: string[];
  times: number[];
  tempos: [measure: number, bpm: number][];
  sections: [measure: number, name: string][];
  systems: ScoreSystem[];
  lyrics: Record<string, Record<number, string>>;
  notes: Record<string, ScoreNote[]>;
  tracks: Record<string, [ratio: number, offset: number]>;
  /** Quarter notes in each measure, and written hairpins by part. */
  beats?: number[];
  hairpins?: Record<string, Hairpin[]>;
  quality: 'estimated' | 'score';
};

const files = import.meta.glob<{ default: Chart }>('./data/*.json');
const catalogCharts: Record<string, string> = {
  '1e324a01-c90e-542e-848d-a79816b056f4': 'back-to-black',
  '2acf9ac9-23b6-4bad-86fe-fb1f70c96a1e': 'body',
  '4295b11a-3097-54ea-a430-5d9f7e59c790': 'ego-death',
  '444b12d9-cc30-5a18-b9a8-8cf5eff20b07': 'crazy',
  '6fc706af-5ad4-5541-802c-d63326c24f4e': 'shut-up-and-teeth',
  '85f25bb7-0f3f-5686-9a16-883cf1ffddce': 'hypotheticals',
  'a694f85b-b286-54e8-831a-2e3e1928ac42': 'dive',
  'd7f3ba6f-9a13-5161-9c2d-6b3461a3c4f8': 'underneath-the-tree',
  'dbd358ea-a9cd-5d10-926b-2406f44a7bce': 'situations',
  'f875776b-0f0a-5bdd-9170-1cf7a0cc029b': 'all-for-us',
};

const titleCharts: Record<string, string> = {
  'all for us': 'all-for-us',
  'back to black': 'back-to-black',
  body: 'body',
  crazy: 'crazy',
  dive: 'dive',
  'ego death': 'ego-death',
  hypotheticals: 'hypotheticals',
  'shut up and teeth': 'shut-up-and-teeth',
  situations: 'situations',
  'underneath the tree': 'underneath-the-tree',
};

export function rehearsalLetter(value: string) {
  const clean = value.trim();
  if (/^[A-Z](?:[A-Z]|\d+)?$/.test(clean)) return clean;
  const suffix = clean.match(/[·–]\s*([A-Z]\d*)$/)?.[1];
  const legacyName = clean.match(/^(?:section|part|verse|pre[- ]?chorus|chorus|refrain|bridge|intro|outro|interlude)(?:\s+\d+)?\s+([A-Z]\d*)$/i)?.[1];
  return suffix ?? legacyName?.toUpperCase();
}

export function formatChartSections(sections: Chart['sections']): Chart['sections'] {
  const marked = sections.flatMap(([start, name]): Chart['sections'] => {
    const letter = rehearsalLetter(name);
    return letter ? [[start, letter]] : [];
  });
  if (marked.length) return marked;
  return sections.map(([start], index) => {
    let letter = '';
    for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) {
      letter = String.fromCharCode(65 + (n - 1) % 26) + letter;
    }
    return [start, letter];
  });
}

export function withCueOverrides(times: number[], overrides?: Record<number, number>): number[] {
  if (!overrides || !Object.keys(overrides).length) return times;
  const next = [...times];
  for (const [key, val] of Object.entries(overrides)) {
    const m = Number(key);
    if (!Number.isInteger(m) || m < 2 || m >= next.length || typeof val !== 'number' || !Number.isFinite(val)) continue;
    const min = next[m - 2] + 0.25;
    const max = next[m] - 0.25;
    if (max > min) next[m - 1] = Math.min(max, Math.max(min, val));
  }
  return next;
}

export async function loadChart(song: Song, score: MusicFile | undefined, audioDuration: number, signal?: AbortSignal): Promise<Chart | undefined> {
  const normalizedTitle = song.title.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const source = song.files.find(file => file.kind === 'source');
  const generatedScore = Boolean(source && score?.name.endsWith(rehearsalScoreSuffix));
  const nativeScore = Boolean(source && score?.name.endsWith(' - MuseScore.pdf'));
  const name = song.id === 'all-for-us-alumni'
    ? 'all-for-us'
    : catalogCharts[song.id] ?? (source ? undefined : titleCharts[normalizedTitle]);
  const builtin = name ? await files['./data/' + name + '.json']?.() : undefined;
  if (builtin && (!score || score.name === builtin.default.file || score.label !== 'Alternate score')) {
    return { ...builtin.default, sections: formatChartSections(builtin.default.sections) };
  }
  const audio = song.files.find(file => file.kind === 'audio' && isFullLabel(file.label)) ??
    song.files.find(file => file.kind === 'audio' && file.tempo === 1 && !file.variant);
  let sourceChart: Chart | undefined;
  if (source && score?.label !== 'Alternate score') {
    const { analyzeMuseScore } = await import('./museScore');
    sourceChart = await analyzeMuseScore(
      source.name,
      fetch(fileUrl(source.key), { signal }).then(response => {
        if (!response.ok) throw new Error('Score source could not load');
        return response.arrayBuffer();
      }),
      !generatedScore && !nativeScore && audio ? fileUrl(audio.key) : undefined,
      score?.name ?? source.name,
    ).catch(() => undefined);
    if (generatedScore && sourceChart && score) {
      return {
        ...sourceChart,
        systems: rehearsalScoreLayout(sourceChart).systems,
        sections: formatChartSections(sourceChart.sections),
      };
    }
  }
  if (!score || (audio && !audioDuration && !sourceChart)) {
    return sourceChart ? { ...sourceChart, sections: formatChartSections(sourceChart.sections) } : undefined;
  }
  signal?.throwIfAborted();
  const { analyzePdf } = await import('./pdfChart');
  const finalChart = await analyzePdf(score, audioDuration, sourceChart, signal).catch(() => sourceChart);
  return finalChart ? { ...finalChart, sections: formatChartSections(finalChart.sections) } : undefined;
}

export function measureAt(times: number[], seconds: number) {
  let left = 0;
  let right = times.length - 1;
  while (left + 1 < right) {
    const middle = (left + right) >> 1;
    if (times[middle] <= seconds) left = middle;
    else right = middle;
  }
  return left + 1;
}

export function tempoAt(chart: Chart, measure: number) {
  return chart.tempos.findLast(([start]) => start <= measure)?.[1] ?? 120;
}

export function sectionAt(chart: Chart, measure: number) {
  return chart.sections.findLast(([start]) => start <= measure);
}

export function chartPart(label: string, parts: string[]) {
  return parts.find(name => name.toLowerCase() === label.toLowerCase()) ??
    parts.find(name => name === inferLabel(label)) ?? parts.find(name => label.toLowerCase().startsWith(name.toLowerCase()));
}

export function staffAt(system: ScoreSystem, part?: string) {
  return part ? system.staffs[part] : undefined;
}

export function soloStaffBands(system: ScoreSystem, excludePart?: string): StaffBand[] {
  return Object.entries(system.staffs)
    .filter(([name]) => name !== excludePart && /\b(solo|lead)\b/i.test(name))
    .map(([, band]) => band);
}

export function getLoopRange(chart: Chart, start: number, end = start): [number, number] {
  return [chart.times[start - 1], chart.times[end]];
}

export function beatsInMeasure(chart: Chart, measure: number) {
  const start = chart.times[measure - 1] ?? 0;
  const length = Math.max(0.15, (chart.times[measure] ?? start + 2) - start);
  return Math.max(1, Math.min(8, Math.round(length * tempoAt(chart, measure) / 60)));
}

export function beatGrid(chart: Chart) {
  return chart.times.slice(0, -1).flatMap((start, index) => {
    const beats = beatsInMeasure(chart, index + 1);
    const length = (chart.times[index + 1] - start) / beats;
    return Array.from({ length: beats }, (_, beat) => ({ time: start + beat * length, accent: beat === 0 }));
  });
}
