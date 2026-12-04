import type { PracticeAudioRequest, PianoSample } from './practiceAudio';

// Salamander Grand Piano V3 by Alexander Holm, CC BY 3.0.
// MP3 distribution by Tone.js: https://github.com/Tonejs/audio/tree/efd8296360f9526e379bfbe5c1698ff54d6a1d34/salamander
const revision = 'efd8296360f9526e379bfbe5c1698ff54d6a1d34';
const names = ['C', 'Cs', 'D', 'Ds', 'E', 'F', 'Fs', 'G', 'Gs', 'A', 'As', 'B'];
// The library records the Yamaha C5 at three-semitone intervals.
const keys = Array.from({ length: 30 }, (_, i) => 21 + 3 * i);
export function pianoRoot(pitch: number): number {
  return Math.max(21, Math.min(108, 21 + 3 * Math.round((pitch - 21) / 3)));
}
function filename(pitch: number) {
  return names[pitch % 12] + (Math.floor(pitch / 12) - 1) + '.mp3';
}

async function fetchSample(name: string, signal?: AbortSignal) {
  const urls = [
    'https://cdn.jsdelivr.net/gh/Tonejs/audio@' + revision + '/salamander/' + name,
    'https://tonejs.github.io/audio/salamander/' + name,
  ];
  for (const url of urls) {
    try {
      const timeout = AbortSignal.timeout(20000);
      const response = await fetch(url, { signal: signal ? AbortSignal.any([signal, timeout]) : timeout });
      if (!response.ok) continue;
      const bytes = await response.arrayBuffer();
      if (bytes.byteLength > 1000 && bytes.byteLength <= 8 * 1024 * 1024) return bytes;
    } catch { signal?.throwIfAborted(); }
  }
  throw new Error('Could not load the acoustic piano sample ' + name + '. Check your connection and try again.');
}

// Decode outside the worker using Web Audio. Send only the roots this score needs.
export async function loadPianoSamples(tracks: PracticeAudioRequest['tracks'], sampleRate: number, report: (message: string) => void, signal?: AbortSignal): Promise<PianoSample[]> {
  const roots = [...new Set(Object.values(tracks).flatMap(notes => notes.map(note => pianoRoot(note.pitch))))].sort((a,b)=>a-b);
  if (!roots.length || roots.some(root => !keys.includes(root))) throw new Error('No playable piano notes found.');
  const context = new OfflineAudioContext(1, 1, sampleRate);
  const samples: PianoSample[] = [];
  for (let offset = 0; offset < roots.length; offset += 4) {
    const batch = await Promise.all(roots.slice(offset, offset + 4).map(async pitch => {
      const buffer = await context.decodeAudioData(await fetchSample(filename(pitch), signal));
      const frames = buffer.length;
      if (!frames || !buffer.numberOfChannels) throw new Error('An acoustic piano sample could not be decoded.');
      const data = new Float32Array(frames);
      for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
        const pcm = buffer.getChannelData(channel);
        for (let i = 0; i < frames; i++) data[i] += pcm[i] / buffer.numberOfChannels;
      }
      return { pitch, sampleRate: buffer.sampleRate, data };
    }));
    signal?.throwIfAborted();
    samples.push(...batch);
    report('Loading acoustic grand piano · ' + samples.length + ' of ' + roots.length + ' samples');
  }
  return samples;
}
