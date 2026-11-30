import type { MuseScorePractice } from './museScore';

export type PracticeAudioRequest = {
  tracks: MuseScorePractice['playback'];
  seconds: number;
  sampleRate: number;
};

const tableSize = 2048;
const partials = [1, .30, .13, .065, .026, .017];
const waveTables = new Map<string, Float32Array>();

function waveform(pitch: number, sampleRate: number) {
  const key = pitch + ':' + sampleRate;
  let table = waveTables.get(key);
  const frequency = 440 * 2 ** ((pitch - 69) / 12);
  if (!table) {
    table = new Float32Array(tableSize);
    const harmonics = partials.filter((_, index) => frequency * (index + 1) < sampleRate / 2);
    for (let i = 0; i < tableSize; i++) {
      const angle = (2 * Math.PI * i) / tableSize;
      for (let h = 0; h < harmonics.length; h++) table[i] += Math.sin(angle * (h + 1)) * harmonics[h];
    }
    waveTables.set(key, table);
  }
  return { table, frequency };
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
  const gain = peak > 0 ? .84 * 32767 / peak : 0;
  for (let i = 0; i < samples.length; i++) header.setInt16(44 + i * 2, samples[i] * gain, true);
  return output;
}

export function renderPracticeAudio(
  { tracks, seconds, sampleRate }: PracticeAudioRequest,
  onTrack: (label: string, audio: ArrayBuffer) => void,
) {
  const frames = Math.ceil(seconds * sampleRate);
  const full = new Float32Array(frames);
  const samples = new Float32Array(frames);
  const release = Math.round(.07 * sampleRate);
  for (const [label, notes] of Object.entries(tracks)) {
    samples.fill(0);
    for (const { start, end, pitch, percussive } of notes) {
      const from = Math.max(0, Math.round(start * sampleRate));
      const until = Math.min(frames, Math.round(end * sampleRate));
      const count = until - from;
      if (count <= 0) continue;
      const attack = Math.max(1, Math.min(count / 4, .012 * sampleRate));
      const limit = Math.min(frames - from, count + release);
      const { table, frequency } = waveform(pitch, sampleRate);
      const stride = frequency * tableSize / sampleRate;
      let noise = (pitch + from + 1) | 0;
      for (let i = 0; i < limit; i++) {
        const envelope = i < attack ? i / attack : i < count ? 1 : 1 - (i - count) / release;
        const tone = table[(i * stride) & (tableSize - 1)];
        if (percussive) {
          noise = (Math.imul(noise, 1664525) + 1013904223) | 0;
          const decay = Math.max(0, 1 - i / (.17 * sampleRate)) ** 2;
          samples[from + i] += .65 * decay * (.78 * (noise / 2147483648) + .22 * tone);
        } else {
          const decay = .62 + .38 * Math.max(0, 1 - i / (.32 * sampleRate));
          samples[from + i] += envelope * decay * tone;
        }
      }
    }
    for (let i = 0; i < frames; i++) full[i] += samples[i];
    onTrack(label, encodeWave(samples, sampleRate));
  }
  onTrack('Full mix', encodeWave(full, sampleRate));
}
