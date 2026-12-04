import type { MuseScorePractice } from './museScore';
import { pianoRoot } from './pianoSamples';

export type PianoSample = { pitch: number; sampleRate: number; data: Float32Array };

export type PracticeAudioRequest = {
  tracks: MuseScorePractice['playback'];
  seconds: number;
  sampleRate: number;
  samples: PianoSample[];
};

export type PracticeAudioJob = PracticeAudioRequest & { isolatedRate?: number };

function dbToGain(db: number): number {
  return 10 ** (db / 20);
}

function mixPianoNote(target: Float32Array, sample: PianoSample, note: PracticeAudioRequest['tracks'][string][number], sampleRate: number) {
  const from = Math.max(0, Math.round(note.start * sampleRate));
  const held = Math.round((note.end - note.start) * sampleRate);
  const count = note.percussive ? Math.min(held, Math.round(.12 * sampleRate)) : held;
  if (count <= 0 || from >= target.length) return;
  const release = Math.max(1, Math.round((note.percussive ? .10 : .28) * sampleRate));
  const stride = 2 ** ((note.pitch - sample.pitch) / 12) * sample.sampleRate / sampleRate;
  const limit = Math.min(target.length - from, count + release, Math.floor((sample.data.length - 1) / stride));
  const attack = Math.max(1, Math.round(.002 * sampleRate));
  const tailFade = Math.max(1, Math.round(.025 * sampleRate));
  const velocity = note.velocity === undefined ? 1 : (note.velocity / .63) ** 1.6;
  for (let i = 0; i < limit; i++) {
    const position = i * stride;
    const index = Math.floor(position);
    const frac = position - index;
    const pcm = sample.data[index] + (sample.data[index + 1] - sample.data[index]) * frac;
    const attackEnv = Math.min(1, i / attack);
    const releaseEnv = i < count ? 1 : Math.max(0, 1 - (i - count) / release) ** 2;
    const sampleEndEnv = Math.min(1, Math.max(0, (sample.data.length - 1 - position) / (tailFade * stride)));
    target[from + i] += .85 * velocity * pcm * attackEnv * releaseEnv * sampleEndEnv;
  }
}

function encodeWave(samples: Float32Array, sampleRate: number, absoluteGain?: number) {
  const output = new ArrayBuffer(44 + 2 * samples.length);
  const header = new DataView(output);
  const ascii = (offset: number, value: string) => {
    for (let i = 0; i < value.length; i++) header.setUint8(offset + i, value.charCodeAt(i));
  };
  ascii(0, 'RIFF');
  header.setUint32(4, output.byteLength - 8, true);
  ascii(8, 'WAVEfmt ');
  header.setUint32(16, 16, true);
  header.setUint16(20, 1, true);
  header.setUint16(22, 1, true);
  header.setUint32(24, sampleRate, true);
  header.setUint32(28, sampleRate * 2, true);
  header.setUint16(32, 2, true);
  header.setUint16(34, 16, true);
  ascii(36, 'data');
  header.setUint32(40, samples.length * 2, true);
  let peak = 0;
  if (absoluteGain === undefined) {
    for (const sample of samples) peak = Math.max(peak, Math.abs(sample));
  }
  const gain = (absoluteGain ?? (peak > 0 ? .86 / peak : 0)) * 32767;
  for (let i = 0; i < samples.length; i++) {
    header.setInt16(44 + i * 2, Math.max(-32768, Math.min(32767, samples[i] * gain)), true);
  }
  return output;
}

export function renderPracticeAudio(
  { tracks, seconds, sampleRate, samples: pianoSamples, isolatedRate }: PracticeAudioJob,
  onTrack: (label: string, audio: ArrayBuffer) => void,
) {
  const speed = isolatedRate ?? 1;
  const frames = Math.ceil(seconds * sampleRate / speed);
  const stems: [string, Float32Array][] = [];
  const bank = new Map(pianoSamples.map(sample => [sample.pitch, sample]));

  for (const [label, notes] of Object.entries(tracks)) {
    const samples = new Float32Array(frames);
    for (const note of notes) {
      const sample = bank.get(pianoRoot(note.pitch));
      if (!sample) throw new Error('An acoustic piano sample is missing.');
      const timedNote = speed === 1 ? note : { ...note, start: note.start / speed, end: note.end / speed };
      mixPianoNote(samples, sample, timedNote, sampleRate);
    }
    if (isolatedRate !== undefined) {
      // Give every part the same headroom so its written dynamics and relative level survive.
      onTrack(label, encodeWave(samples, sampleRate, .46));
    } else {
      stems.push([label, samples]);
    }
  }
  if (isolatedRate !== undefined) return;

  // 2. Output each part track as a mix of all parts:
  //    +10 dB for focus part, -6 dB for solo (when not in focus), -10 dB for all other parts
  const focusGain = dbToGain(10);
  const soloGain = dbToGain(-6);
  const otherGain = dbToGain(-10);
  const mixed = new Float32Array(frames);

  for (const [focusLabel] of stems) {
    mixed.fill(0);
    for (const [partLabel, stem] of stems) {
      const gain = partLabel === focusLabel
        ? focusGain
        : /\bsolo\b/i.test(partLabel)
          ? soloGain
          : otherGain;
      for (let i = 0; i < frames; i++) {
        mixed[i] += stem[i] * gain;
      }
    }
    onTrack(focusLabel, encodeWave(mixed, sampleRate));
  }

  // 3. Output balanced Full mix (0 dB across all parts)
  mixed.fill(0);
  for (const [, stem] of stems) {
    for (let i = 0; i < frames; i++) {
      mixed[i] += stem[i];
    }
  }
  onTrack('Full mix', encodeWave(mixed, sampleRate));
}
