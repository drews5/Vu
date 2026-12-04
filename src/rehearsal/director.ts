import { readSetting, saveSetting } from './catalog';

export type DynamicKind =
  | 'pp'
  | 'p'
  | 'mp'
  | 'mf'
  | 'f'
  | 'ff'
  | 'cresc'
  | 'decresc'
  | 'fermata'
  | 'breath'
  | 'cutoff'
  | 'note';

export type MeasureDynamicMark = {
  id: string;
  measure: number;
  kind: DynamicKind;
  label: string;
  note?: string;
  author?: string;
  updatedAt: number;
};

export type MdRecapEntry = {
  id: string;
  text: string;
  author: string;
  createdAt: string;
};

export type SongMdData = {
  marks: MeasureDynamicMark[];
  songNote: string;
  recaps: MdRecapEntry[];
  cueOverrides: Record<number, number>;
  updatedBy?: string;
  updatedAt: number;
};

export type LiveCallout = {
  id: string;
  text: string;
  measure?: number;
  kind?: DynamicKind;
  author: string;
  sentAt: number;
};

export type LiveMdPacket = {
  songId: string;
  songTitle: string;
  measure: number;
  scoreTime: number;
  playing: boolean;
  autoScrolling: boolean;
  rate: number;
  loop: { a: number | null; b: number | null; enabled: boolean };
  leaderName: string;
  leaderRole: string;
  sentAt: number;
};

export type DrawTool = 'pen' | 'highlighter' | 'eraser';

export type DrawStroke = {
  id: string;
  page: number;
  tool: 'pen' | 'highlighter';
  color: string;
  width: number;
  points: [number, number][];
  /** Optional per-point width multipliers, encoded as single base36 digits. */
  weights?: string;
  /** Physical width/height of the drawing surface at capture. */
  aspect?: number;
  shape?: import('./inkShapes').ShapeKind;
};

export type NoteSpot = {
  id: string;
  page: number;
  x: number;
  y: number;
  measure?: number;
};

export const MD_MARK_OPTIONS: { kind: DynamicKind; short: string; label: string }[] = [
  { kind: 'pp', short: 'pp', label: 'Pianissimo (pp)' },
  { kind: 'p', short: 'p', label: 'Piano (p)' },
  { kind: 'mp', short: 'mp', label: 'Mezzo-piano (mp)' },
  { kind: 'mf', short: 'mf', label: 'Mezzo-forte (mf)' },
  { kind: 'f', short: 'f', label: 'Forte (f)' },
  { kind: 'ff', short: 'ff', label: 'Fortissimo (ff)' },
  { kind: 'cresc', short: '< cresc.', label: 'Crescendo' },
  { kind: 'decresc', short: '> decresc.', label: 'Decrescendo' },
  { kind: 'fermata', short: 'hold', label: 'Hold / Fermata' },
  { kind: 'breath', short: 'breath ,', label: 'Breath mark' },
  { kind: 'cutoff', short: 'cutoff //', label: 'Cutoff together' },
];

export const QUICK_CALLOUTS: { label: string; text: string; kind: DynamicKind }[] = [
  { label: 'Cresc. <', text: 'Crescendo through this phrase', kind: 'cresc' },
  { label: 'Decresc. >', text: 'Pull back dynamics (decresc.)', kind: 'decresc' },
  { label: 'pp', text: 'Drop to pianissimo (pp)', kind: 'pp' },
  { label: 'mf', text: 'Settle at mezzo-forte (mf)', kind: 'mf' },
  { label: 'ff', text: 'Full fortissimo (ff)', kind: 'ff' },
  { label: 'Breath ,', text: 'Unified quick breath', kind: 'breath' },
  { label: 'Cutoff //', text: 'Watch clean consonant cutoff', kind: 'cutoff' },
  { label: 'Hold', text: 'Hold / watch director cue', kind: 'fermata' },
  { label: 'Lift pitch', text: 'Keep pitch lifted & energized', kind: 'note' },
];

export function emptyMdSongData(): SongMdData {
  return {
    marks: [],
    songNote: '',
    recaps: [],
    cueOverrides: {},
    updatedAt: 0,
  };
}

export function normalizeMdSongData(raw: unknown): SongMdData {
  if (!raw || typeof raw !== 'object') return emptyMdSongData();
  const data = raw as Partial<SongMdData>;
  const marks: MeasureDynamicMark[] = Array.isArray(data.marks)
    ? data.marks
      .filter((item): item is MeasureDynamicMark => Boolean(
        item &&
        typeof item === 'object' &&
        typeof item.measure === 'number' &&
        Number.isInteger(item.measure) &&
        item.measure > 0 &&
        typeof item.kind === 'string' &&
        typeof item.label === 'string',
      ))
      .sort((a, b) => a.measure - b.measure)
    : [];
  const recaps: MdRecapEntry[] = Array.isArray(data.recaps)
    ? data.recaps.filter((entry): entry is MdRecapEntry => Boolean(
      entry && typeof entry === 'object' && typeof entry.text === 'string' && typeof entry.createdAt === 'string',
    ))
    : [];
  const cueOverrides: Record<number, number> = {};
  if (data.cueOverrides && typeof data.cueOverrides === 'object') {
    for (const [k, v] of Object.entries(data.cueOverrides)) {
      const m = Number(k);
      if (Number.isInteger(m) && m > 0 && typeof v === 'number' && Number.isFinite(v)) {
        cueOverrides[m] = v;
      }
    }
  }
  return {
    marks,
    songNote: typeof data.songNote === 'string' ? data.songNote : '',
    recaps,
    cueOverrides,
    updatedBy: typeof data.updatedBy === 'string' ? data.updatedBy : undefined,
    updatedAt: typeof data.updatedAt === 'number' && Number.isFinite(data.updatedAt) ? data.updatedAt : 0,
  };
}

export function normalizeNoteSpots(raw: unknown): NoteSpot[] {
  if (!Array.isArray(raw)) return [];
  const result: NoteSpot[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const spot = item as Partial<NoteSpot>;
    if (
      typeof spot.id === 'string' &&
      typeof spot.page === 'number' &&
      Number.isInteger(spot.page) &&
      typeof spot.x === 'number' &&
      typeof spot.y === 'number' &&
      Number.isFinite(spot.x) &&
      Number.isFinite(spot.y)
    ) {
      result.push({
        id: spot.id,
        page: spot.page,
        x: Math.min(0.99, Math.max(0.01, spot.x)),
        y: Math.min(0.99, Math.max(0.01, spot.y)),
        measure: typeof spot.measure === 'number' && Number.isInteger(spot.measure) && spot.measure > 0
          ? spot.measure
          : undefined,
      });
    }
  }
  return result;
}

export function normalizeDrawStrokes(raw: unknown): DrawStroke[] {
  const source = Array.isArray(raw)
    ? raw
    : raw && typeof raw === 'object' && Array.isArray((raw as { strokes?: unknown }).strokes)
      ? (raw as { strokes: unknown[] }).strokes
      : [];
  const result: DrawStroke[] = [];
  for (const item of source) {
    if (!item || typeof item !== 'object') continue;
    const s = { ...item } as Partial<DrawStroke> & { packed?: unknown };
    // Older recordings contain plain coordinate arrays; compact ink uses seven
    // characters per point and keeps the same in-memory shape.
    if (typeof s.packed === 'string' && /^[0-9a-z]+$/.test(s.packed) && s.packed.length % 7 === 0) {
      const points: [number, number][] = [];
      let weights = '';
      for (let i = 0; i < s.packed.length; i += 7) {
        points.push([parseInt(s.packed.slice(i, i + 3), 36) / 10000,
          parseInt(s.packed.slice(i + 3, i + 6), 36) / 10000]);
        weights += s.packed[i + 6];
      }
      s.points = points;
      s.weights = weights;
    }
    if (
      typeof s.id === 'string' &&
      typeof s.page === 'number' &&
      Number.isInteger(s.page) &&
      (s.tool === 'pen' || s.tool === 'highlighter') &&
      typeof s.color === 'string' &&
      typeof s.width === 'number' &&
      Number.isFinite(s.width) &&
      Array.isArray(s.points)
    ) {
      const points: [number, number][] = [];
      for (const pt of s.points) {
        if (Array.isArray(pt) && pt.length >= 2 && typeof pt[0] === 'number' && typeof pt[1] === 'number' && Number.isFinite(pt[0]) && Number.isFinite(pt[1])) {
          points.push([
            Math.round(Math.min(1, Math.max(0, pt[0])) * 10000) / 10000,
            Math.round(Math.min(1, Math.max(0, pt[1])) * 10000) / 10000,
          ]);
        }
      }
      if (points.length > 0) {
        result.push({ id: s.id, page: s.page, tool: s.tool, color: s.color, width: s.width, points,
          weights: typeof s.weights === 'string' && s.weights.length === points.length && /^[0-9a-z]+$/.test(s.weights) ? s.weights : undefined,
          aspect: typeof s.aspect === 'number' && Number.isFinite(s.aspect) && s.aspect > 0 ? Math.min(10, Math.max(0.01, s.aspect)) : undefined,
          shape: s.shape && ['line','circle','ellipse','triangle','square','rectangle','quadrilateral'].includes(s.shape) ? s.shape : undefined });
      }
    }
  }
  return result;
}

export function simplifyStrokePoints(points: [number, number][], minDist = 0.0022): [number, number][] {
  if (points.length <= 2) {
    return points.map(([x, y]) => [Math.round(x * 10000) / 10000, Math.round(y * 10000) / 10000]);
  }
  const kept: [number, number][] = [points[0]];
  for (let i = 1; i < points.length - 1; i++) {
    const prev = kept[kept.length - 1];
    const cur = points[i];
    if (Math.hypot(cur[0] - prev[0], cur[1] - prev[1]) >= minDist) {
      kept.push(cur);
    }
  }
  kept.push(points[points.length - 1]);
  return kept.map(([x, y]) => [Math.round(x * 10000) / 10000, Math.round(y * 10000) / 10000]);
}

export function strokeToSvgPath(points: [number, number][], width: number, height: number): string {
  if (!points.length) return '';
  if (points.length === 1) {
    const x = points[0][0] * width;
    const y = points[0][1] * height;
    return `M ${x.toFixed(2)} ${y.toFixed(2)} L ${(x + 0.1).toFixed(2)} ${(y + 0.1).toFixed(2)}`;
  }
  const scaled = points.map(([x, y]) => [x * width, y * height] as const);
  let d = `M ${scaled[0][0].toFixed(2)} ${scaled[0][1].toFixed(2)}`;
  if (scaled.length === 2) {
    d += ` L ${scaled[1][0].toFixed(2)} ${scaled[1][1].toFixed(2)}`;
    return d;
  }
  for (let i = 1; i < scaled.length - 1; i++) {
    const midX = (scaled[i][0] + scaled[i + 1][0]) / 2;
    const midY = (scaled[i][1] + scaled[i + 1][1]) / 2;
    d += ` Q ${scaled[i][0].toFixed(2)} ${scaled[i][1].toFixed(2)} ${midX.toFixed(2)} ${midY.toFixed(2)}`;
  }
  const last = scaled[scaled.length - 1];
  d += ` L ${last[0].toFixed(2)} ${last[1].toFixed(2)}`;
  return d;
}

export function readLocalMdData(songId: string): SongMdData {
  return normalizeMdSongData(readSetting('md-song:' + songId, null));
}

export function saveLocalMdData(songId: string, data: SongMdData) {
  saveSetting('md-song:' + songId, data);
}
