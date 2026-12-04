import { loadPianoSamples } from './pianoSamples';
import type { PracticeAudioRequest, PracticeAudioJob } from './practiceAudio';

function transportClock(seconds: number) {
  const sampleRate = 8000;
  const frames = Math.ceil(seconds * sampleRate);
  const wave = new Uint8Array(44 + frames).fill(128, 44);
  wave.set(new TextEncoder().encode('RIFF'), 0);
  wave.set(new TextEncoder().encode('WAVEfmt '), 8);
  wave.set(new TextEncoder().encode('data'), 36);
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
  return new Blob([wave], { type: 'audio/wav' });
}

export async function loadPianoArrangement(tracks: PracticeAudioRequest['tracks'], duration: number, signal: AbortSignal) {
  const end = Object.values(tracks).reduce((longest, notes) =>
    notes.reduce((length, note) => Math.max(length, note.end), longest), duration);
  const seconds = end + .35;
  const samples = await loadPianoSamples(tracks, 24000, () => {}, signal);
  return { tracks, seconds, samples, clock: transportClock(seconds) };
}

type PianoArrangement = Awaited<ReturnType<typeof loadPianoArrangement>>;
type WorkerResult = { label: string; audio: ArrayBuffer } | { error: string } | { done: true };

export type PianoMix = { tracks: Map<string, AudioBuffer>; rate: number };

export async function renderPianoMix(arrangement: PianoArrangement, rate: number, signal: AbortSignal): Promise<PianoMix> {
  signal.throwIfAborted();
  // Limit decoded audio memory on phones, especially for long scores at slow speeds.
  const partCount = Object.keys(arrangement.tracks).length;
  const sampleRate = Math.min(24000, Math.floor(23_000_000 * rate / (partCount * arrangement.seconds)));
  if (!Number.isFinite(sampleRate) || sampleRate < 8000) throw new Error('This score is too long to mix at that speed.');
  const job: PracticeAudioJob = {
    tracks: arrangement.tracks, samples: arrangement.samples, seconds: arrangement.seconds, sampleRate, isolatedRate: rate,
  };
  const tracks = new Map<string, AudioBuffer>();
  const worker = new Worker(new URL('./practiceAudio.worker.ts', import.meta.url), { type: 'module' });
  let abort: () => void = () => {};
  try {
    await new Promise<void>((resolve, reject) => {
      abort = () => reject(signal.reason);
      signal.addEventListener('abort', abort, { once: true });
      worker.onerror = () => reject(new Error('The piano recordings could not be rendered.'));
      worker.onmessage = (event: MessageEvent<WorkerResult>) => {
        try {
          const result = event.data;
          if ('error' in result) {
            reject(new Error(result.error));
          } else if ('done' in result) {
            resolve();
          } else {
            // The renderer returns a mono PCM WAV at its original sample rate.
            // Constructing the buffer directly avoids padding and sample-rate changes from decoding it again.
            const pcm = new Int16Array(result.audio, 44);
            const buffer = new AudioBuffer({ length: pcm.length, numberOfChannels: 1, sampleRate });
            const channel = buffer.getChannelData(0);
            for (let i = 0; i < pcm.length; i++) channel[i] = pcm[i] / 32768;
            tracks.set(result.label, buffer);
          }
        } catch (error) { reject(error); }
      };
      worker.postMessage(job);
    });
    return { tracks, rate };
  } finally {
    signal.removeEventListener('abort', abort);
    worker.terminate();
  }
}

export function connectPianoMixer(context: AudioContext, clock: HTMLAudioElement, initial: PianoMix) {
  const output = context.createGain();
  const limiter = context.createDynamicsCompressor();
  limiter.threshold.value = -5;
  limiter.ratio.value = 5;
  output.connect(limiter).connect(context.destination);

  let mix = initial;
  const gains = new Map([...initial.tracks.keys()].map(label => {
    const gain = context.createGain();
    gain.connect(output);
    return [label, gain];
  }));
  const playing = new Set<AudioBufferSourceNode>();
  let anchor: { audioTime: number; scoreTime: number; rate: number } | undefined;

  function stop() {
    for (const source of playing) {
      source.stop();
      source.disconnect();
    }
    playing.clear();
    anchor = undefined;
  }

  function start() {
    stop();
    if (context.state !== 'running' || clock.paused || clock.seeking || clock.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) return;
    const audioTime = context.currentTime;
    const scoreTime = clock.currentTime;
    const rate = clock.playbackRate;
    anchor = { audioTime, scoreTime, rate };
    for (const [label, buffer] of mix.tracks) {
      const offset = scoreTime / mix.rate;
      if (offset >= buffer.duration) continue;
      const source = context.createBufferSource();
      source.buffer = buffer;
      source.playbackRate.value = rate / mix.rate;
      source.connect(gains.get(label)!);
      playing.add(source);
      source.onended = () => {
        playing.delete(source);
        source.disconnect();
      };
      source.start(audioTime, offset);
    }
  }

  function resync() {
    if (!anchor) return;
    const predicted = anchor.scoreTime + (context.currentTime - anchor.audioTime) * anchor.rate;
    // Both clocks normally advance together. Recover after a device suspend or a media-clock jump.
    if (Math.abs(predicted - clock.currentTime) > .14) start();
  }

  function rateChanged() {
    if (anchor?.rate !== clock.playbackRate) start();
  }

  const startEvents = ['playing', 'seeked'];
  const stopEvents = ['pause', 'waiting', 'seeking', 'ended', 'emptied'];
  startEvents.forEach(event => clock.addEventListener(event, start));
  stopEvents.forEach(event => clock.addEventListener(event, stop));
  context.addEventListener('statechange', start);
  clock.addEventListener('ratechange', rateChanged);
  clock.addEventListener('timeupdate', resync);
  start();

  return {
    setRecording(recording: PianoMix) {
      if (recording === mix) return;
      mix = recording;
      start();
    },
    setLevels(levels: Record<string, number>, volume: number) {
      for (const [label, gain] of gains) {
        gain.gain.setTargetAtTime((levels[label] ?? 65) / 100, context.currentTime, .015);
      }
      output.gain.setTargetAtTime(volume / 100, context.currentTime, .015);
    },
    dispose() {
      startEvents.forEach(event => clock.removeEventListener(event, start));
      stopEvents.forEach(event => clock.removeEventListener(event, stop));
      context.removeEventListener('statechange', start);
      clock.removeEventListener('ratechange', rateChanged);
      clock.removeEventListener('timeupdate', resync);
      stop();
      for (const gain of gains.values()) gain.disconnect();
      output.disconnect();
      limiter.disconnect();
    },
  };
}
