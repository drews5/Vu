import { parseMidi } from 'midi-file';
import type { MuseScorePractice, PlayedNote } from './museScore';

export function nativePianoTracks(bytes: Uint8Array, staves: MuseScorePractice['staves']) {
  const midi = parseMidi(bytes);
  const division = midi.header.ticksPerBeat;
  if (!division) throw new Error('The MuseScore MIDI export has no beat timing.');

  const tempos = new Map<number, number>([[0, 500000]]);
  for (const track of midi.tracks) {
    let tick = 0;
    for (const event of track) {
      tick += event.deltaTime;
      if (event.type === 'setTempo') tempos.set(tick, event.microsecondsPerBeat);
    }
  }
  const timeline: { tick: number; time: number; rate: number }[] = [];
  for (const [tick, microseconds] of [...tempos].sort(([a], [b]) => a - b)) {
    const prior = timeline.at(-1);
    timeline.push({ tick, time: prior ? prior.time + (tick - prior.tick) * prior.rate : 0, rate: microseconds / 1e6 / division });
  }
  function seconds(tick: number) {
    const point = timeline.findLast(tempo => tempo.tick <= tick)!;
    return point.time + (tick - point.tick) * point.rate;
  }

  const tracks = midi.tracks.length === staves.length + 1 &&
    !midi.tracks[0].some(event => event.type === 'noteOn') ? midi.tracks.slice(1) : midi.tracks;
  if (tracks.length !== staves.length) throw new Error('MuseScore did not export one MIDI track per staff.');

  const parts: Record<string, PlayedNote[]> = Object.create(null);
  tracks.forEach((track, index) => {
    const { label, percussive, visible } = staves[index];
    if (!visible) return;
    const notes = parts[label] ??= [];
    const active = new Map<string, { tick: number; velocity: number }[]>();
    let tick = 0;
    for (const event of track) {
      tick += event.deltaTime;
      if (event.type !== 'noteOn' && event.type !== 'noteOff') continue;
      const key = event.channel + ':' + event.noteNumber;
      const pending = active.get(key) ?? [];
      if (event.type === 'noteOn' && event.velocity > 0) {
        pending.push({ tick, velocity: event.velocity / 127 });
        active.set(key, pending);
      } else {
        const attack = pending.shift();
        if (attack && tick > attack.tick) {
          notes.push({ start: seconds(attack.tick), end: seconds(tick), pitch: event.noteNumber, velocity: attack.velocity, percussive });
        }
      }
    }
    notes.sort((a, b) => a.start - b.start);
  });
  return Object.fromEntries(Object.entries(parts).filter(([, notes]) => notes.length));
}
