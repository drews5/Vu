import type { MuseScorePractice } from './museScore';
import { pianoRoot, velocityGain } from './pianoSamples';
import { envelopeOf, sustainGain, swellGain } from './swells';

export type PianoSample = { pitch: number; sampleRate: number; data: Float32Array };

export type PracticeAudioRequest = {
  tracks: MuseScorePractice['playback'];
  seconds: number;
  sampleRate: number;
  samples: PianoSample[];
};

function dbToGain(db: number): number {
  return 10 ** (db / 20);
}

function mixPianoNote(target: Float32Array, sample: PianoSample, note: PracticeAudioRequest['tracks'][string][number], sampleRate: number) {
  const from = Math.max(0, Math.round(note.start * sampleRate));
  const held = Math.round((note.end - note.start) * sampleRate);
  const count = note.percussive ? Math.min(held, Math.round(.12 * sampleRate)) : held;
  if (count <= 0 || from >= target.length) return;
  // Matches the release of the live piano: 20 dB in 0.2 seconds.
  const release = Math.round(.6 * sampleRate);
  const decay = .087 * sampleRate;
  const stride = 2 ** ((note.pitch - sample.pitch) / 12) * sample.sampleRate / sampleRate;
  const limit = Math.min(target.length - from, count + release, Math.floor((sample.data.length - 1) / stride));
  const attack = Math.max(1, Math.round(.002 * sampleRate));
  const tailFade = Math.max(1, Math.round(.025 * sampleRate));
  const velocity = velocityGain(note.velocity);
  const envelope = note.swell && envelopeOf(sample.data, sample.sampleRate);
  let swell = 1;
  let swellTo = 1;
  const swellStep = Math.round(.05 * sampleRate);
  for (let i = 0; i < limit; i++) {
    const position = i * stride;
    const index = Math.floor(position);
    const frac = position - index;
    const pcm = sample.data[index] + (sample.data[index + 1] - sample.data[index]) * frac;
    if (envelope) {
      if (i % swellStep === 0) {
        swell = i ? swellTo : 1;
        const next = note.start + (i + swellStep) / sampleRate;
        swellTo = swellGain(note, next) * sustainGain(note, envelope, next);
      }
    }
    const shape = swell + (swellTo - swell) * (i % swellStep) / swellStep;
    const attackEnv = Math.min(1, i / attack);
    const releaseEnv = i < count ? 1 : Math.exp((count - i) / decay);
    const sampleEndEnv = Math.min(1, Math.max(0, (sample.data.length - 1 - position) / (tailFade * stride)));
    target[from + i] += .85 * velocity * shape * pcm * attackEnv * releaseEnv * sampleEndEnv;
  }
}

function encodeWave(samples: Float32Array, sampleRate: number) {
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
  for (const sample of samples) peak = Math.max(peak, Math.abs(sample));
  const gain = (peak > 0 ? .86 / peak : 0) * 32767;
  for (let i = 0; i < samples.length; i++) {
    header.setInt16(44 + i * 2, Math.max(-32768, Math.min(32767, samples[i] * gain)), true);
  }
  return output;
}

// The group's balance for part tracks, in dB. A part track lifts its own voice
// and keeps the soloist above the other parts. The full mix favors the solo.
const isSolo = (label: string) => /\bsolo\b/i.test(label);
export function partBalance(label: string, focus?: string) {
  if (!focus) return isSolo(label) ? 5 : 0;
  return label === focus ? 10 : isSolo(label) ? -5 : -10;
}

export function renderPracticeAudio(
  { tracks, seconds, sampleRate, samples: pianoSamples }: PracticeAudioRequest,
  onTrack: (label: string, audio: ArrayBuffer) => void,
) {
  const frames = Math.ceil(seconds * sampleRate);
  const bank = new Map(pianoSamples.map(sample => [sample.pitch, sample]));
  const stems = Object.entries(tracks).map(([label, notes]): [string, Float32Array] => {
    const samples = new Float32Array(frames);
    for (const note of notes) {
      const sample = bank.get(pianoRoot(note.pitch));
      if (!sample) throw new Error('A piano key is missing.');
      mixPianoNote(samples, sample, note, sampleRate);
    }
    return [label, samples];
  });
  const mixed = new Float32Array(frames);
  for (const focus of [...stems.map(([label]) => label), undefined]) {
    mixed.fill(0);
    for (const [label, stem] of stems) {
      const gain = dbToGain(partBalance(label, focus));
      for (let i = 0; i < frames; i++) mixed[i] += stem[i] * gain;
    }
    onTrack(focus ?? 'Full mix', encodeWave(mixed, sampleRate));
  }
}
