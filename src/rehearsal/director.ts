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

export function readLocalMdData(songId: string): SongMdData {
  return normalizeMdSongData(readSetting('md-song:' + songId, null));
}

export function saveLocalMdData(songId: string, data: SongMdData) {
  saveSetting('md-song:' + songId, data);
}
