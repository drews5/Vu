import type { PracticeAudioRequest, PianoSample } from './practiceAudio';

// MuseScore's own grand piano (MS Basic, MIT), rendered with FluidSynth by
// scripts/render-musescore-piano.py and served from this site. The folder
// is cached for a year, so give it a new name if the recordings change.
const folder = '/practice/piano-ms1/';
const lowest = 21;
const highest = 108;

// One recording covers three semitones, so a key is shifted by one at most.
export function pianoRoot(pitch: number): number {
  return Math.max(lowest, Math.min(highest, lowest + 3 * Math.round((pitch - lowest) / 3)));
}

export function pianoRoots(tracks: PracticeAudioRequest['tracks']) {
  return [...new Set(Object.values(tracks).flatMap(notes => notes.map(note => pianoRoot(note.pitch))))].sort((a, b) => a - b);
}

// Loudness in dB of each MIDI velocity in the sound font, relative to mf.
const curve = [[1, -34], [33, -13.2], [49, -7.7], [64, -4.2], [80, 0], [96, 2.3], [112, 3.9], [127, 5.7]];
export function velocityGain(velocity?: number) {
  if (velocity === undefined) return 1;
  const key = Math.max(1, Math.min(127, velocity * 127));
  const next = Math.max(1, curve.findIndex(([v]) => v >= key));
  const [v0, d0] = curve[next - 1];
  const [v1, d1] = curve[next];
  return 10 ** ((d0 + (d1 - d0) * (key - v0) / (v1 - v0)) / 20);
}

async function fetchKey(root: number): Promise<ArrayBuffer> {
  for (let attempt = 0; ; attempt++) {
    try {
      const response = await fetch(folder + root + '.mp3', { signal: AbortSignal.timeout(20000) });
      if (!response.ok) throw new Error('HTTP ' + response.status);
      return await response.arrayBuffer();
    } catch (error) {
      if (attempt >= 2) throw new Error('The piano couldn’t load. Check your connection and try again.', { cause: error });
      await new Promise(resolve => window.setTimeout(resolve, 400 * (attempt + 1)));
    }
  }
}

// MP3 decoders disagree about the encoder's padding. Start every key at its
// attack, or notes in the same chord would land up to 50 ms apart.
export function attackFrame(channels: Float32Array[]) {
  let peak = 0;
  const window = Math.min(channels[0].length, 16000);
  for (const data of channels) for (let i = 0; i < window; i++) peak = Math.max(peak, Math.abs(data[i]));
  const threshold = peak * 0.02;
  for (let i = 0; i < window; i++) {
    if (channels.some(data => Math.abs(data[i]) > threshold)) return Math.max(0, i - 16);
  }
  return 0;
}

async function decodeKey(root: number, sampleRate: number) {
  const context = new OfflineAudioContext(2, 1, sampleRate);
  const decoded = await context.decodeAudioData(await fetchKey(root));
  if (!decoded.length) throw new Error('A piano recording could not be decoded.');
  const channels = Array.from({ length: decoded.numberOfChannels }, (_, i) => decoded.getChannelData(i));
  return { channels, from: attackFrame(channels), length: decoded.length };
}

// Decoded keys stay in memory between songs. 32 kHz stereo keeps a whole
// arrangement near 40 MB on a phone; one buffer per voice used to need 90.
const bankRate = 32000;
const bank = new Map<number, Promise<AudioBuffer>>();
export type PianoBank = Map<number, AudioBuffer>;

function pianoKey(root: number) {
  let key = bank.get(root);
  if (!key) {
    key = decodeKey(root, bankRate).then(({ channels, from, length }) => {
      const buffer = new AudioBuffer({ numberOfChannels: channels.length, length: length - from, sampleRate: bankRate });
      channels.forEach((data, i) => buffer.copyToChannel(data.subarray(from) as Float32Array<ArrayBuffer>, i));
      return buffer;
    });
    bank.set(root, key);
    key.catch(() => bank.delete(root));
  }
  return key;
}

export async function loadPianoBank(tracks: PracticeAudioRequest['tracks']): Promise<PianoBank> {
  const roots = pianoRoots(tracks);
  if (!roots.length) throw new Error('No playable piano notes found.');
  return new Map(await Promise.all(roots.map(async root => [root, await pianoKey(root)] as const)));
}

// Start on the keys nearly every arrangement uses while the score loads.
export function warmPiano() {
  const connection = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
  if (connection?.saveData) return;
  for (let root = 42; root <= 75; root += 3) void pianoKey(root).catch(() => {});
}

// Uploaded practice tracks are rendered in a worker from mono PCM.
export async function loadPianoSamples(tracks: PracticeAudioRequest['tracks'], sampleRate: number,
  report: (message: string) => void, signal?: AbortSignal): Promise<PianoSample[]> {
  const roots = pianoRoots(tracks);
  if (!roots.length) throw new Error('No playable piano notes found.');
  const samples: PianoSample[] = [];
  for (let offset = 0; offset < roots.length; offset += 4) {
    samples.push(...await Promise.all(roots.slice(offset, offset + 4).map(async pitch => {
      const { channels, from, length } = await decodeKey(pitch, sampleRate);
      const data = new Float32Array(length - from);
      for (const pcm of channels) for (let i = 0; i < data.length; i++) data[i] += pcm[from + i] / channels.length;
      return { pitch, sampleRate, data };
    })));
    signal?.throwIfAborted();
    report('Loading the MuseScore piano · ' + samples.length + ' of ' + roots.length + ' keys');
  }
  return samples;
}
