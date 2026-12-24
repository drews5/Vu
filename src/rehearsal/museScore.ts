import { strFromU8, unzip } from 'fflate';
import { rehearsalLetter, type Chart, type ScoreNote } from './chart';
import type { Hairpin } from './swells';
import { inferSongSections } from './inferSongSections.js';

const scoreLimit = 25 * 1024 * 1024;
const beatsByType: Record<string, number> = { longa: 16, breve: 8, whole: 4, half: 2, quarter: 1, eighth: .5, '16th': .25, '32nd': .125, '64th': .0625, '128th': .03125, '256th': .015625 };
const children = (node: Element, tag: string) => Array.from(node.children).filter(child => child.tagName === tag);
const child = (node: Element, tag: string) => children(node, tag)[0];
const text = (node: Element | undefined, ...path: string[]) =>
  path.reduce<Element | undefined>((current, tag) => current && child(current, tag), node)?.textContent?.trim() ?? '';

function fraction(value: string) {
  const [a, b] = value.split('/').map(Number);
  const valueAsNumber = a / b;
  return Number.isFinite(valueAsNumber) ? valueAsNumber : 0;
}

async function sourceXml(name: string, content: ArrayBuffer) {
  const bytes = new Uint8Array(content);
  if (bytes.length > scoreLimit) throw new Error('Use a MuseScore file under 25 MB.');
  if (/\.mscx$/i.test(name)) return strFromU8(bytes);

  let entriesRead = 0;
  let sizeRead = 0;
  const entries = await new Promise<Record<string, Uint8Array>>((resolve, reject) => unzip(bytes, {
    filter: item => {
      if (!/\.mscx$/i.test(item.name) && item.name !== 'META-INF/container.xml') return false;
      sizeRead += item.originalSize;
      return ++entriesRead <= 8 && sizeRead <= scoreLimit;
    },
  }, (error, files) => error ? reject(error) : resolve(files)));
  if (entriesRead > 8 || sizeRead > scoreLimit) throw new Error('The MuseScore archive has too much score data.');

  const container = entries['META-INF/container.xml'];
  const location = container && new DOMParser().parseFromString(strFromU8(container), 'application/xml')
    .querySelector('rootfile[full-path$=".mscx"]')?.getAttribute('full-path');
  const scores = Object.keys(entries).filter(path => /\.mscx$/i.test(path));
  const score = location ? entries[location] : entries[scores.find(path => !path.includes('/')) ?? scores[0]];
  if (!score) throw new Error('That archive does not contain a MuseScore score.');
  return strFromU8(score);
}

function normalizePart(name: string) {
  const value = name.trim().replace(/\s+/g, ' ');
  const standard = /^(sop(?:rano)?|mez(?:zo(?:[- ]soprano)?)?|alt(?:o)?|ten(?:or)?|bar(?:i|itone)?|bass|vp|vocal percussion|beatbox)$/i;
  if (!standard.test(value)) return value;
  if (/^sop/i.test(value)) return 'Soprano';
  if (/^mez/i.test(value)) return 'Mezzo';
  if (/^alt/i.test(value)) return 'Alto';
  if (/^ten/i.test(value)) return 'Tenor';
  if (/^bar/i.test(value)) return 'Baritone';
  if (/^bass$/i.test(value)) return 'Bass';
  return 'Vocal percussion';
}

export type PlayedNote = { start: number; end: number; pitch: number; percussive: boolean; velocity?: number;
  /** Loudness where a hairpin starts and stops within the note, by time. */
  swell?: [[time: number, velocity: number], [time: number, velocity: number]] };
export type MuseScorePractice = {
  title: string;
  chart: Chart;
  beats: number[];
  meters: [number, number][];
  repeatStarts: Set<number>;
  repeatEnds: Set<number>;
  hasJumps: boolean;
  playback: Record<string, PlayedNote[]>;
  staves: { label: string; visible: boolean; percussive: boolean }[];
  marks: Chart['sections'];
};

export async function readMuseScore(name: string, bytes: ArrayBuffer): Promise<MuseScorePractice> {
  const xml = new DOMParser().parseFromString(await sourceXml(name, bytes), 'application/xml');
  const score = xml.querySelector('museScore > Score');
  if (!score || xml.querySelector('parsererror')) throw new Error('This MuseScore file could not be read.');
  const staves = children(score, 'Staff');
  const allMeasures = staves.map(staff => children(staff, 'Measure'));
  const measureCount = allMeasures[0]?.length ?? 0;
  if (!measureCount || measureCount > 500 || staves.length > 32) {
    throw new Error('Use a score with 1–500 measures and up to 32 staves.');
  }
  if (allMeasures.some(measures => measures.length !== measureCount)) {
    throw new Error('Some staves are missing measures. Re-save the full score in MuseScore and try again.');
  }

  // In older formats Part/Staff has an ID. New scores store the same staves in order.
  const partLabels = children(score, 'Part').flatMap((part, index) => {
    const label = normalizePart(text(part, 'Instrument', 'longName') || text(part, 'trackName') || 'Part ' + (index + 1));
    return children(part, 'Staff').map(staff => ({
      id: staff.getAttribute('id'),
      label,
      partIndex: index,
      visible: text(part, 'show') !== '0' && text(staff, 'isStaffVisible') !== '0',
      percussive: staff.querySelector('StaffType')?.getAttribute('group') === 'percussion' || label === 'Vocal percussion',
    }));
  });
  const names = new Map<number, string>();
  const used = new Set<string>(['full', 'full mix']);
  const staffParts = staves.map((staff, index) => {
    const entry = partLabels.find(part => part.id && part.id === staff.getAttribute('id')) ?? partLabels[index];
    const partIndex = entry?.partIndex ?? partLabels.length + index;
    if (!names.has(partIndex)) {
      const label = (entry?.label || 'Part ' + (index + 1)).slice(0, 68);
      let unique = label;
      for (let suffix = 2; used.has(unique.toLowerCase()); suffix++) unique = label + ' ' + suffix;
      used.add(unique.toLowerCase());
      names.set(partIndex, unique);
    }
    return { label: names.get(partIndex)!, visible: entry?.visible ?? true, percussive: Boolean(entry?.percussive) };
  });

  const beats: number[] = [];
  const meters: MuseScorePractice['meters'] = [];
  const sections: Chart['sections'] = [];
  const marks: Chart['sections'] = [];
  const repeatStarts = new Set<number>();
  const repeatEnds = new Set<number>();
  const tempoChanges: Map<number, number>[] = [];
  let meter: [number, number] = [4, 4];
  for (let index = 0; index < measureCount; index++) {
    const measure = allMeasures[0][index];
    const sig = measure.querySelector('TimeSig');
    const sigN = Number(text(sig ?? undefined, 'sigN'));
    const sigD = Number(text(sig ?? undefined, 'sigD'));
    if (Number.isInteger(sigN) && sigN > 0 && Number.isInteger(sigD) && sigD > 0) meter = [sigN, sigD];
    const length = 4 * fraction(measure.getAttribute('len') ?? '') || 4 * meter[0] / meter[1];
    if (!(length > 0 && length <= 128)) throw new Error('A measure has an unsupported duration.');
    meters.push(meter);
    beats.push(length);
    tempoChanges.push(new Map());
    const markings = allMeasures.flatMap(staff => Array.from(staff[index].querySelectorAll('RehearsalMark > text, StaffText > text, SystemText > text')));
    const sectionText = /^(?:intro(?:duction)?|opening|opener|verse|pre[- ]?chorus|chorus|refrain|bridge|interlude|instrumental|breakdown|outro|closing|closer|coda|tag|ending|hook|post[- ]?chorus)(?:\s*\d+|\s+[a-z]|\s*[:.-].*|\s*)$/i;
    const letter = markings.find(node => node.parentElement?.tagName === 'RehearsalMark' && rehearsalLetter(node.textContent ?? ''));
    if (letter) marks.push([index + 1, rehearsalLetter(letter.textContent ?? '')!]);
    const mark = letter ?? markings.find(node => sectionText.test(node.textContent?.trim() ?? '')) ?? markings.find(node => node.parentElement?.tagName === 'RehearsalMark');
    if (mark?.textContent?.trim()) sections.push([index + 1, mark.textContent.trim()]);
    if (child(measure, 'startRepeat')) repeatStarts.add(index + 1);
    if (child(measure, 'endRepeat')) repeatEnds.add(index + 1);
  }

  type PositionedNote = { note: ScoreNote; fromTie: boolean; voice: string; percussive: boolean };
  const lyrics: Chart['lyrics'] = Object.create(null);
  const notes: Chart['notes'] = Object.create(null);
  const positioned: Record<string, PositionedNote[]> = Object.create(null);
  const hairpins: Record<string, Hairpin[]> = Object.create(null);
  let noteCount = 0;

  allMeasures.forEach((staff, staffIndex) => {
    const { label, percussive } = staffParts[staffIndex];
    const partLyrics = lyrics[label] ??= {};
    const partNotes = notes[label] ??= [];
    const partPositions = positioned[label] ??= [];
    staff.forEach((measure, index) => {
      const lines = new Map<string, string>();
      const voices = children(measure, 'voice');
      (voices.length ? voices : [measure]).forEach((voice, voiceIndex) => {
        let beat = 0;
        const ratios: number[] = [];
        for (const item of voice.children) {
          if (item.tagName === 'location') {
            beat += 4 * fraction(text(item, 'fractions'));
            beat = Math.max(0, beat);
          }
          if (item.tagName === 'Spanner' && item.getAttribute('type') === 'HairPin') {
            const next = child(item, 'next');
            const span = child(item, 'HairPin');
            if (next && span) {
              const location = child(next, 'location');
              // The end is stored as an offset that can cross measures.
              let end = index + (Number(text(location, 'measures')) || 0);
              let endBeat = beat + 4 * fraction(text(location, 'fractions') || '0/1');
              while (endBeat < 0 && end > 0) endBeat += beats[--end];
              while (end < measureCount - 1 && endBeat > beats[end]) endBeat -= beats[end++];
              const direction = Number(text(span, 'subtype')) % 2 ? -1 : 1;
              (hairpins[label] ??= []).push([index + 1, beat, Math.min(measureCount, end + 1), endBeat, direction]);
            }
          }
          if (item.tagName === 'Tempo') {
            const bpm = Number(text(item, 'tempo')) * 60;
            if (Number.isFinite(bpm) && bpm >= 15 && bpm <= 480 && beat < beats[index] - .0001) {
              tempoChanges[index].set(Math.round(beat * 1e6) / 1e6, bpm);
            }
          }
          if (item.tagName === 'Tuplet') {
            const ratio = Number(text(item, 'normalNotes')) / Number(text(item, 'actualNotes'));
            ratios.push(Number.isFinite(ratio) && ratio > 0 && ratio <= 16 ? ratio : 1);
          } else if (item.tagName === 'endTuplet') {
            ratios.pop();
          }
          if (item.tagName !== 'Chord' && item.tagName !== 'Rest') continue;
          if (item.querySelector('grace4, grace8, grace16, grace32, acciaccatura, appoggiatura')) continue;

          const explicit = 4 * fraction(text(item, 'duration'));
          const type = text(item, 'durationType');
          const base = beatsByType[type] ?? beats[index];
          const dots = Math.max(0, Math.min(3, Number(text(item, 'dots')) || 0));
          const duration = explicit || base * (2 - .5 ** dots) * ratios.reduce((total, ratio) => total * ratio, 1);
          const length = Math.min(duration, beats[index] - beat);
          if (length > .0001) {
            for (const value of children(item, 'Note')) {
              const raw = text(value, 'pitch');
              const pitch = Number(raw);
              if (!raw || !Number.isInteger(pitch) || pitch < 0 || pitch > 127) continue;
              if (++noteCount > 60000) throw new Error('This score has too many notes to generate practice files.');
              const note: ScoreNote = [index + 1, beat, length, pitch];
              partNotes.push(note);
              if (text(value, 'play') === '0') continue;
              partPositions.push({
                note, fromTie: Boolean(value.querySelector('Spanner[type="Tie"] > prev')),
                voice: staffIndex + ':' + voiceIndex, percussive,
              });
            }
          }
          for (const lyric of children(item, 'Lyrics')) {
            const value = text(lyric, 'text');
            if (!value) continue;
            const line = text(lyric, 'no') || '0';
            const prior = lines.get(line) ?? '';
            const join = ['middle', 'end'].includes(text(lyric, 'syllabic'));
            lines.set(line, prior + (join ? (prior ? '' : '-') : prior ? ' ' : '') + value);
          }
          beat += duration;
        }
      });
      if (lines.size && !partLyrics[index + 1]) partLyrics[index + 1] = [...lines.values()].join(' / ');
    });
  });

  const times = [0];
  const tempos: Chart['tempos'] = [];
  const tempoSegments: { beat: number; time: number; bpm: number }[][] = [];
  let bpm = 120;
  let now = 0;
  for (let bar = 0; bar < measureCount; bar++) {
    bpm = tempoChanges[bar].get(0) ?? bpm;
    if (tempos.at(-1)?.[1] !== bpm) tempos.push([bar + 1, bpm]);
    const segments = [{ beat: 0, time: now, bpm }];
    for (const [beat, tempo] of [...tempoChanges[bar]].sort(([a], [b]) => a - b)) {
      if (beat === 0) continue;
      const prior = segments.at(-1)!;
      now = prior.time + (beat - prior.beat) * 60 / prior.bpm;
      bpm = tempo;
      segments.push({ beat, time: now, bpm });
    }
    const prior = segments.at(-1)!;
    now = prior.time + (beats[bar] - prior.beat) * 60 / prior.bpm;
    times.push(now);
    tempoSegments.push(segments);
  }

  function scoreTime(bar: number, beat: number) {
    const segment = tempoSegments[bar - 1].findLast(item => item.beat <= beat)!;
    return segment.time + (beat - segment.beat) * 60 / segment.bpm;
  }

  const playback = Object.fromEntries(Object.entries(positioned).map(([label, pitches]) => {
    const events: PlayedNote[] = [];
    const last = new Map<string, PlayedNote>();
    for (const { note: [bar, beat, length, pitch], fromTie, voice, percussive } of pitches) {
      const start = scoreTime(bar, beat);
      const end = scoreTime(bar, beat + length);
      const key = voice + ':' + pitch;
      const previous = last.get(key);
      if (fromTie && previous && Math.abs(previous.end - start) < .025) {
        previous.end = end;
      } else {
        const event = { start, end, pitch, percussive };
        events.push(event);
        last.set(key, event);
      }
    }
    return [label, events];
  }));

  const meta = children(score, 'metaTag').find(node => node.getAttribute('name') === 'workTitle')?.textContent?.trim();
  const title = meta && !/^untitled(?: score)?$/i.test(meta) ? meta : name.replace(/\.msc[xz]$/i, '').replace(/_/g, ' ');
  const parts = [...new Set(staffParts.map(part => part.label))];
  const inferredSections = inferSongSections({ parts, times, tempos, lyrics, notes }, sections);
  return {
    title, beats, meters, repeatStarts, repeatEnds, marks, staves: staffParts,
    hasJumps: Boolean(score.querySelector('Jump, Volta, Spanner[type="Volta"]')),
    playback,
    chart: { file: name, parts, times, tempos, sections: inferredSections, systems: [], lyrics, notes, tracks: {}, beats, hairpins, quality: 'estimated' },
  };
}

// Scores prepared before hairpins were read only need these two fields.
export async function readHairpins(name: string, bytes: ArrayBuffer) {
  const { chart: { beats, hairpins } } = await readMuseScore(name, bytes);
  return { beats, hairpins };
}

async function measureAudioOffset(url?: string) {
  if (!url || !window.AudioContext) return 0;
  const context = new AudioContext();
  try {
    const response = await fetch(url, { headers: { Range: 'bytes=0-524287' } });
    if (!response.ok) return 0;
    const buffer = await context.decodeAudioData(await response.arrayBuffer());
    const channel = buffer.getChannelData(0);
    const windowSize = Math.max(1, Math.floor(buffer.sampleRate / 100));
    const sampleLimit = Math.min(channel.length, buffer.sampleRate * 8);
    let peak = 0;
    const levels: number[] = [];
    for (let start = 0; start + windowSize < sampleLimit; start += windowSize) {
      let sum = 0;
      for (let i = start; i < start + windowSize; i++) sum += channel[i] ** 2;
      const level = Math.sqrt(sum / windowSize);
      levels.push(level);
      peak = Math.max(peak, level);
    }
    const onset = levels.findIndex((level, i) => level > peak * .08 && levels[i + 1] > peak * .05);
    return onset > 4 ? onset / 100 : 0;
  } catch { return 0; }
  finally { void context.close(); }
}


export async function analyzeMuseScore(name: string, bytes: Promise<ArrayBuffer>, audioUrl: string | undefined, filename: string): Promise<Chart | undefined> {
  const { chart, playback, repeatEnds, hasJumps } = await readMuseScore(name, await bytes);
  if (audioUrl && (repeatEnds.size || hasJumps)) return;
  let firstNote = Infinity;
  for (const track of Object.values(playback)) {
    for (const note of track) firstNote = Math.min(firstNote, note.start);
  }
  const firstSound = await measureAudioOffset(audioUrl);
  const offset = firstSound > 0 && Number.isFinite(firstNote) ? Math.max(0, firstSound - firstNote) : 0;
  return { ...chart, file: filename, times: chart.times.map(value => value + offset) };
}
