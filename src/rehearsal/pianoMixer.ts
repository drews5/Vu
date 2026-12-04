import type { PlayedNote } from './museScore';
import { loadPianoSamples, pianoRoot } from './pianoSamples';

export async function preparePianoMixer(tracks: Record<string, PlayedNote[]>, duration: number) {
  const samples = await loadPianoSamples(tracks, 24000, () => {});
  const end = Object.values(tracks).reduce((longest, notes) =>
    notes.reduce((length, note) => Math.max(length, note.end), longest), duration);
  const sampleRate = 8000;
  const frames = Math.ceil((end + .35) * sampleRate);
  const wave = new Uint8Array(44 + frames).fill(128, 44);
  for (const [offset, value] of [[0, 'RIFF'], [8, 'WAVEfmt '], [36, 'data']] as const) {
    wave.set(new TextEncoder().encode(value), offset);
  }
  const header = new DataView(wave.buffer);
  header.setUint32(4, wave.length - 8, true);
  header.setUint32(16, 16, true);
  header.setUint16(20, 1, true);
  header.setUint16(22, 1, true);
  header.setUint32(24, sampleRate, true);
  header.setUint32(28, sampleRate, true);
  header.setUint16(32, 1, true);
  header.setUint16(34, 8, true);
  header.setUint32(40, frames, true);
  return { tracks, samples, clock: new Blob([wave], { type: 'audio/wav' }) };
}

export type PianoMix = Awaited<ReturnType<typeof preparePianoMixer>>;

export function connectPianoMixer(context: AudioContext, clock: HTMLAudioElement, mix: PianoMix) {
  const output = context.createGain();
  const limiter = context.createDynamicsCompressor();
  limiter.threshold.value = -5;
  limiter.ratio.value = 5;
  output.connect(limiter).connect(context.destination);
  const buffers = new Map(mix.samples.map(sample => {
    const buffer = context.createBuffer(1, sample.data.length, sample.sampleRate);
    buffer.getChannelData(0).set(sample.data);
    return [sample.pitch, buffer];
  }));
  const parts = Object.entries(mix.tracks).map(([label, notes]) => {
    const gain = context.createGain();
    gain.connect(output);
    return { label, notes, gain, next: 0 };
  });
  const sounding = new Set<AudioBufferSourceNode>();
  let timer: number | undefined;

  function playNote(note: PlayedNote, gain: GainNode, position: number) {
    const root = pianoRoot(note.pitch);
    const buffer = buffers.get(root);
    if (!buffer) return;
    const speed = 2 ** ((note.pitch - root) / 12);
    const rate = clock.playbackRate;
    const start = context.currentTime + Math.max(0, (note.start - position) / rate);
    const offset = Math.max(0, (position - note.start) / rate) * speed;
    if (offset >= buffer.duration) return;
    const held = Math.max(.035, (note.end - Math.max(position, note.start)) / rate);
    const releaseStart = start + (note.percussive ? Math.min(held, .12) : held);
    const end = releaseStart + (note.percussive ? .11 : .27);
    const source = context.createBufferSource();
    const envelope = context.createGain();
    const velocity = (note.velocity ?? .63) ** 1.6;
    source.buffer = buffer;
    source.playbackRate.value = speed;
    source.connect(envelope).connect(gain);
    envelope.gain.setValueAtTime(0, start);
    envelope.gain.linearRampToValueAtTime(velocity * .55, start + .003);
    envelope.gain.setValueAtTime(velocity * .55, releaseStart);
    envelope.gain.linearRampToValueAtTime(0, end);
    sounding.add(source);
    source.onended = () => {
      sounding.delete(source);
      source.disconnect();
      envelope.disconnect();
    };
    source.start(start, offset);
    source.stop(end + .01);
  }

  function stop() {
    window.clearInterval(timer);
    timer = undefined;
    for (const source of sounding) source.stop();
    sounding.clear();
  }

  function schedule() {
    const position = clock.currentTime;
    const horizon = position + .16 * clock.playbackRate;
    for (const part of parts) {
      while (part.next < part.notes.length && part.notes[part.next].start < horizon) {
        const note = part.notes[part.next++];
        if (note.end > position) playNote(note, part.gain, position);
      }
    }
  }

  function start() {
    stop();
    if (clock.paused || clock.seeking || clock.readyState < 2) return;
    for (const part of parts) {
      part.next = part.notes.findIndex(note => note.start >= clock.currentTime);
      if (part.next < 0) part.next = part.notes.length;
      for (let index = 0; index < part.next; index++) {
        const note = part.notes[index];
        if (note.end > clock.currentTime) playNote(note, part.gain, clock.currentTime);
      }
    }
    schedule();
    timer = window.setInterval(schedule, 35);
  }

  const startEvents = ['playing', 'seeked', 'ratechange'];
  const stopEvents = ['pause', 'waiting', 'seeking', 'ended', 'emptied'];
  startEvents.forEach(event => clock.addEventListener(event, start));
  stopEvents.forEach(event => clock.addEventListener(event, stop));
  start();
  return {
    setLevels(levels: Record<string, number>, volume: number) {
      for (const part of parts) {
        part.gain.gain.setTargetAtTime((levels[part.label] ?? 65) / 100, context.currentTime, .015);
      }
      output.gain.setTargetAtTime(volume / 100, context.currentTime, .015);
    },
    dispose() {
      startEvents.forEach(event => clock.removeEventListener(event, start));
      stopEvents.forEach(event => clock.removeEventListener(event, stop));
      stop();
      output.disconnect();
      limiter.disconnect();
    },
  };
}
