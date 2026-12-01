import type { MuseScorePractice } from './museScore';

export type PracticeAudioRequest = {
  tracks: MuseScorePractice['playback'];
  seconds: number;
  sampleRate: number;
};

const tableSize = 2048;
// Piano harmonic weights: warm fundamental, strong 2nd/3rd, gentle upper partials
const fundamentalWeights = [1, 0.52, 0.28, 0.14, 0.07, 0.035, 0.015];
const waveTables = new Map<string, { body: Float32Array; bright: Float32Array }>();

function dbToGain(db: number): number {
  return 10 ** (db / 20);
}

function pianoTables(pitch: number, sampleRate: number) {
  const key = pitch + ':' + sampleRate;
  let tables = waveTables.get(key);
  const frequency = 440 * 2 ** ((pitch - 69) / 12);
  if (!tables) {
    const body = new Float32Array(tableSize);
    const bright = new Float32Array(tableSize);
    const nyquist = sampleRate * 0.46;
    for (let i = 0; i < tableSize; i++) {
      const angle = (2 * Math.PI * i) / tableSize;
      // Warm sustained body (1st-3rd harmonics)
      for (let h = 0; h < 3; h++) {
        if (frequency * (h + 1) < nyquist) {
          body[i] += Math.sin(angle * (h + 1)) * fundamentalWeights[h];
        }
      }
      // Upper hammer brightness (4th-7th harmonics, decays quickly after attack)
      for (let h = 3; h < fundamentalWeights.length; h++) {
        if (frequency * (h + 1) < nyquist) {
          bright[i] += Math.sin(angle * (h + 1)) * fundamentalWeights[h];
        }
      }
    }
    tables = { body, bright };
    waveTables.set(key, tables);
  }
  return { ...tables, frequency };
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
  const gain = peak > 0 ? 0.86 * 32767 / peak : 0;
  for (let i = 0; i < samples.length; i++) {
    header.setInt16(44 + i * 2, Math.max(-32768, Math.min(32767, samples[i] * gain)), true);
  }
  return output;
}

export function renderPracticeAudio(
  { tracks, seconds, sampleRate }: PracticeAudioRequest,
  onTrack: (label: string, audio: ArrayBuffer) => void,
) {
  const frames = Math.ceil(seconds * sampleRate);
  const stems: [string, Float32Array][] = [];
  const release = Math.round(0.11 * sampleRate);

  // 1. Render each part stem with acoustic piano timbre
  for (const [label, notes] of Object.entries(tracks)) {
    const samples = new Float32Array(frames);
    for (const { start, end, pitch, percussive } of notes) {
      const from = Math.max(0, Math.round(start * sampleRate));
      const until = Math.min(frames, Math.round(end * sampleRate));
      const count = until - from;
      if (count <= 0) continue;
      const attack = Math.max(1, Math.min(count / 4, 0.006 * sampleRate));
      const limit = Math.min(frames - from, count + release);
      const { body, bright, frequency } = pianoTables(pitch, sampleRate);
      const stride = (frequency * tableSize) / sampleRate;
      // Higher piano notes decay faster than bass notes
      const stringDecayTau = Math.max(0.28, Math.min(1.8, 1.35 * (261.63 / Math.max(65, frequency)) ** 0.35)) * sampleRate;
      const brightDecayTau = 0.085 * sampleRate;
      let noise = (pitch + from + 1) | 0;

      for (let i = 0; i < limit; i++) {
        const idx = (i * stride) & (tableSize - 1);
        if (percussive) {
          noise = (Math.imul(noise, 1664525) + 1013904223) | 0;
          const decay = Math.max(0, 1 - i / (0.14 * sampleRate)) ** 2;
          samples[from + i] += 0.55 * decay * (0.78 * (noise / 2147483648) + 0.22 * body[idx]);
        } else {
          const attackEnv = i < attack ? i / attack : 1;
          const releaseEnv = i < count ? 1 : Math.max(0, 1 - (i - count) / release);
          const stringEnv = Math.exp(-i / stringDecayTau);
          const brightEnv = Math.exp(-i / brightDecayTau);
          const tone = body[idx] * (0.28 + 0.72 * stringEnv) + bright[idx] * brightEnv;
          samples[from + i] += 0.65 * attackEnv * releaseEnv * tone;
        }
      }
    }
    stems.push([label, samples]);
  }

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
