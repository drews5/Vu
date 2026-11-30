import { Accidental, Barline, Dot, Formatter, Renderer, Stave, StaveNote, Voice } from 'vexflow/bravura';
import type { ScoreNote } from './chart';
import type { MuseScorePractice } from './museScore';
import { rehearsalScoreLayout, scoreWidth, staffHeight } from './rehearsalScoreLayout';

const band = ['c', 'c#', 'd', 'eb', 'e', 'f', 'f#', 'g', 'ab', 'a', 'bb', 'b'];
const durations = [
  [8, '1/2', 0], [6, 'w', 1], [4, 'w', 0], [3.5, 'h', 2], [3, 'h', 1], [2, 'h', 0],
  [1.75, 'q', 2], [1.5, 'q', 1], [1, 'q', 0], [.875, '8', 2], [.75, '8', 1],
  [.5, '8', 0], [.375, '16', 1], [.25, '16', 0], [.125, '32', 0], [.0625, '64', 0],
] as const;

function notation(notes: ScoreNote[], beats: number, clef: string) {
  const groups = new Map<number, { duration: number; pitches: number[] }>();
  for (const [, beat, duration, pitch] of notes) {
    const position = Math.round(beat * 1e6) / 1e6;
    const group = groups.get(position) ?? { duration, pitches: [] };
    group.duration = Math.max(group.duration, duration);
    if (!group.pitches.includes(pitch)) group.pitches.push(pitch);
    groups.set(position, group);
  }

  const tickables: StaveNote[] = [];
  const previous = new Map<string, string>();
  function add(value: (typeof durations)[number], pitches: number[]) {
    const [, duration, dots] = value;
    const keys = pitches.map(pitch => band[pitch % 12] + '/' + (Math.floor(pitch / 12) - 1));
    const restKey = clef === 'bass' ? 'd/3' : 'b/4';
    const note = new StaveNote({ clef, keys: keys.length ? keys : [restKey], duration: duration + (keys.length ? '' : 'r') });
    keys.forEach((key, index) => {
      const letter = key[0] + key.slice(key.indexOf('/'));
      const accidental = key.slice(1, key.indexOf('/')) || 'n';
      if (accidental !== (previous.get(letter) ?? 'n')) note.addModifier(new Accidental(accidental), index);
      previous.set(letter, accidental);
    });
    if (dots) Dot.buildAndAttach([note], { all: true });
    tickables.push(note);
  }
  function rests(length: number) {
    for (const value of durations) {
      while (length >= value[0] - .002) {
        add(value, []);
        length -= value[0];
      }
    }
  }
  let cursor = 0;
  for (const [beat, { duration, pitches }] of [...groups].sort(([a], [b]) => a - b)) {
    if (beat > cursor) rests(beat - cursor);
    const closest = durations.reduce((best, candidate) =>
      Math.abs(candidate[0] - duration) < Math.abs(best[0] - duration) ? candidate : best);
    add(closest, pitches.sort((a, b) => a - b));
    cursor = Math.max(cursor, beat + duration);
  }
  if (cursor < beats) rests(beats - cursor);
  return tickables;
}

function encodePdf(images: Blob[], width: number, height: number, scale: number) {
  const encoder = new TextEncoder();
  const chunks: BlobPart[] = [];
  const offsets = [0];
  let length = 0;
  function append(value: string | Blob) {
    const part = typeof value === 'string' ? encoder.encode(value) : value;
    chunks.push(part);
    length += part instanceof Blob ? part.size : part.byteLength;
  }
  function object(id: number, value: string, image?: Blob) {
    offsets[id] = length;
    append(id + ' 0 obj\n' + value);
    if (image) {
      append(image);
      append('\nendstream');
    }
    append('\nendobj\n');
  }
  append('%PDF-1.4\n');
  object(1, '<< /Type /Catalog /Pages 2 0 R >>');
  const pages = images.map((_, index) => (index * 3 + 3) + ' 0 R').join(' ');
  object(2, '<< /Type /Pages /Count ' + images.length + ' /Kids [' + pages + '] >>');
  images.forEach((image, index) => {
    const page = index * 3 + 3;
    const content = 'q\n' + width + ' 0 0 ' + height + ' 0 0 cm\n/Sheet Do\nQ\n';
    object(page, '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + width + ' ' + height +
      '] /Resources << /XObject << /Sheet ' + (page + 2) + ' 0 R >> >> /Contents ' + (page + 1) + ' 0 R >>');
    object(page + 1, '<< /Length ' + content.length + ' >>\nstream\n' + content + 'endstream');
    object(page + 2, '<< /Type /XObject /Subtype /Image /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode ' +
      '/Width ' + width * scale + ' /Height ' + height * scale + ' /Length ' + image.size + ' >>\nstream\n', image);
  });
  const xref = length;
  append('xref\n0 ' + offsets.length + '\n0000000000 65535 f \n');
  offsets.slice(1).forEach(offset => append(String(offset).padStart(10, '0') + ' 00000 n \n'));
  append('trailer\n<< /Size ' + offsets.length + ' /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF\n');
  return new Blob(chunks, { type: 'application/pdf' });
}

export async function renderRehearsalScore(practice: MuseScorePractice, onPage: (page: number, total: number) => void) {
  const { chart, title, beats, meters, repeatStarts, repeatEnds } = practice;
  const { height, parts, systems } = rehearsalScoreLayout(chart);
  const bars = new Map<string, Map<number, ScoreNote[]>>();
  for (const part of parts) {
    const measures = new Map<number, ScoreNote[]>();
    for (const note of chart.notes[part]) {
      const group = measures.get(note[0]) ?? [];
      group.push(note);
      measures.set(note[0], group);
    }
    bars.set(part, measures);
  }

  const scale = 2;
  const pageCount = systems.at(-1)?.page ?? 0;
  const canvas = document.createElement('canvas');
  const images: Blob[] = [];
  try {
    for (let page = 1; page <= pageCount; page++) {
      onPage(page, pageCount);
      const renderer = new Renderer(canvas, Renderer.Backends.CANVAS);
      renderer.resize(scoreWidth, height);
      const context = renderer.getContext();
      // Set an explicit pixel size rather than inheriting the display's device pixel ratio.
      canvas.width = scoreWidth * scale;
      canvas.height = height * scale;
      context.scale(scale, scale);
      context.setFillStyle('#fff').fillRect(0, 0, scoreWidth, height);
      context.setFillStyle('#111').setStrokeStyle('#111');
      context.setFont('sans-serif', 20, 'bold').fillText(title.slice(0, 100), 26, 34);
      context.setFont('sans-serif', 10).fillText('Rehearsal score', 27, 54);
      context.fillText(String(page) + ' / ' + pageCount, scoreWidth - 66, 54);

      for (const system of systems.filter(item => item.page === page)) {
        const top = system.y[0] * height + 15;
        for (let column = 0; column < system.x.length - 1; column++) {
          const measure = system.first + column;
          const x = system.x[column] * scoreWidth;
          const width = (system.x[column + 1] - system.x[column]) * scoreWidth;
          const section = chart.sections.find(([start]) => start === measure)?.[1];
          context.setFont('sans-serif', 9, 'bold').fillText(section ? measure + ' · ' + section.slice(0, 22) : String(measure), x + 2, top - 10);

          for (const [row, part] of parts.entries()) {
            const y = top + row * staffHeight;
            const clef = /bass|baritone|tenor/i.test(part) ? 'bass' : 'treble';
            const stave = new Stave(x, y - 36, width);
            if (column === 0) {
              stave.addClef(clef);
              context.setFont('sans-serif', 9).fillText(part.slice(0, 17), 26, y + 22);
            }
            const meter = meters[measure - 1];
            const previous = meters[measure - 2];
            if (!previous || meter[0] !== previous[0] || meter[1] !== previous[1]) stave.addTimeSignature(meter.join('/'));
            if (repeatStarts.has(measure)) stave.setBegBarType(Barline.type.REPEAT_BEGIN);
            if (repeatEnds.has(measure)) stave.setEndBarType(Barline.type.REPEAT_END);
            stave.setContext(context).draw();
            const tickables = notation(bars.get(part)?.get(measure) ?? [], beats[measure - 1], clef);
            if (tickables.length) {
              const voice = new Voice({ num_beats: meter[0], beat_value: meter[1] }).setMode(Voice.Mode.SOFT).addTickables(tickables);
              new Formatter().joinVoices([voice]).formatToStave([voice], stave);
              voice.draw(context, stave);
            }
            const lyric = chart.lyrics[part]?.[measure];
            if (lyric) context.setFont('sans-serif', 8).fillText(lyric.slice(0, 40), x + 5, y + 54);
          }
        }
      }
      const image = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('Could not render the score in this browser.')), 'image/jpeg', .85);
      });
      images.push(image);
    }
    return encodePdf(images, scoreWidth, height, scale);
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}
