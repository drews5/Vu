import type { Chart } from './chart';
import type { PlayedNote } from './museScore';
import { velocityGain } from './pianoSamples';

/** A written crescendo (1) or decrescendo (-1), from one measure and beat to another. */
export type Hairpin = [measure: number, beat: number, endMeasure: number, endBeat: number, direction: 1 | -1];

const step = 16 / 127;
const bounded = (value: number) => Math.max(12 / 127, Math.min(1, value));

/** Where a beat falls in seconds. Measures come from the engraving engine. */
export function beatTime(chart: Pick<Chart, 'times' | 'beats'>, measure: number, beat: number) {
  const start = chart.times[measure - 1];
  if (start === undefined) return chart.times.at(-1) ?? 0;
  const length = chart.beats?.[measure - 1] || 4;
  return start + ((chart.times[measure] ?? start) - start) * Math.min(1, beat / length);
}

/**
 * MuseScore gives every note the loudness of its attack, which already follows
 * hairpins. A held note also has to change while it sounds. Its target is the
 * loudness the singer is heading for: the next attack after the hairpin.
 */
export function addSwells(tracks: Record<string, PlayedNote[]>, chart: Pick<Chart, 'times' | 'beats' | 'hairpins'>) {
  const { hairpins } = chart;
  if (!hairpins || !Object.keys(hairpins).length) return tracks;
  return Object.fromEntries(Object.entries(tracks).map(([part, notes]) => {
    const spans = (hairpins[part] ?? []).map(([measure, beat, endMeasure, endBeat, direction]) => {
      const from = beatTime(chart, measure, beat);
      const to = beatTime(chart, endMeasure, endBeat);
      const before = notes.find(note => note.start >= from - 0.02 && note.start < to) ??
        notes.findLast(note => note.start < from && note.end > from);
      const after = notes.find(note => note.start >= to - 0.03 && note.start < to + 4);
      const start = before?.velocity ?? 80 / 127;
      const written = after?.velocity;
      // "Crescendo to a sudden p" still grows first.
      const heading = written !== undefined && (written - start) * direction > 0.02;
      return { from, to, start, end: heading ? written : bounded(start + direction * step * 1.5) };
    }).filter(span => span.to > span.from + 0.1);
    if (!spans.length) return [part, notes];
    return [part, notes.map(note => {
      if (note.percussive || note.velocity === undefined) return note;
      const span = spans.find(item => item.from < note.end - 0.1 && item.to > note.start + 0.1);
      if (!span) return note;
      const from = Math.max(note.start, span.from);
      const to = Math.min(note.end, span.to);
      const share = (to - from) / Math.max(0.1, span.to - from);
      const target = note.velocity + (span.end - note.velocity) * share;
      if ((target - note.velocity) * (span.end - span.start) <= 0) return note;
      return { ...note, swell: [[from, note.velocity], [to, target]] as PlayedNote['swell'] };
    })];
  }));
}

/** Loudness of a note at a moment, relative to its attack. */
export function swellGain(note: PlayedNote, time: number) {
  if (!note.swell) return 1;
  const [[from, start], [to, end]] = note.swell;
  const progress = Math.max(0, Math.min(1, (time - from) / Math.max(0.01, to - from)));
  return velocityGain(start + (end - start) * progress) / velocityGain(note.velocity);
}

const envelopeStep = 0.05;
export function envelopeOf(data: Float32Array, sampleRate: number) {
  const size = Math.round(sampleRate * envelopeStep);
  const levels = new Float32Array(Math.floor(data.length / size));
  for (let i = 0; i < levels.length; i++) {
    let sum = 0;
    for (let j = i * size; j < (i + 1) * size; j += 4) sum += data[j] * data[j];
    levels[i] = Math.sqrt(sum / (size / 4));
  }
  return levels;
}

/**
 * A struck string only gets quieter, so a crescendo on a held note would still
 * fade. Give back what the string has lost since the crescendo began.
 */
export function sustainGain(note: PlayedNote, envelope: Float32Array, time: number) {
  if (!note.swell) return 1;
  const [[from, start], [to, end]] = note.swell;
  if (end <= start || time <= from) return 1;
  const at = (seconds: number) => envelope[Math.max(1, Math.min(envelope.length - 1, Math.floor(seconds / envelopeStep)))] || 0;
  const now = at(Math.min(time, to) - note.start);
  return now > 0 ? Math.max(1, Math.min(12, (at(from - note.start) / now) ** 0.9)) : 1;
}
