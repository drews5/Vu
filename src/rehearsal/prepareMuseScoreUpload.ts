import { readMuseScore } from './museScore';
import type { PracticeAudioRequest } from './practiceAudio';
import { loadPianoSamples } from './pianoSamples';
import type { MusicFile } from './catalog';

type GeneratedFile = { file: File; kind: MusicFile['kind']; label: string };
type MuseScoreEngine = {
  ready: Promise<void>;
  load(format: 'mscz' | 'mscx', bytes: Uint8Array): Promise<{
    savePdf(): Promise<Uint8Array>;
    destroy(soft?: boolean): void;
  }>;
};

async function exportMuseScorePdf(source: File): Promise<Blob> {
  const url = new URL('/musescore-engine/webmscore.mjs', window.location.origin).href;
  const { default: engine } = await import(/* @vite-ignore */ url) as { default: MuseScoreEngine };
  await engine.ready;
  const score = await engine.load(/\.mscx$/i.test(source.name) ? 'mscx' : 'mscz', new Uint8Array(await source.arrayBuffer()));
  try {
    const bytes = await score.savePdf();
    if (new TextDecoder().decode(bytes.slice(0, 5)) !== '%PDF-') throw new Error('Invalid MuseScore PDF');
    return new Blob([new Uint8Array(bytes)], { type: 'application/pdf' });
  } finally {
    score.destroy(false);
  }
}

type WorkerResult = { label: string; audio: ArrayBuffer } | { error: string } | { done: true };

async function generateAudio(request: PracticeAudioRequest, baseName: string, report: (message: string) => void) {
  const worker = new Worker(new URL('./practiceAudio.worker.ts', import.meta.url), { type: 'module' });
  const files: GeneratedFile[] = [];
  const total = Object.keys(request.tracks).length + 1;
  try {
    return await new Promise<GeneratedFile[]>((resolve, reject) => {
      worker.onerror = () => reject(new Error('The browser could not generate the audio. Try reopening the uploader.'));
      worker.onmessage = (event: MessageEvent<WorkerResult>) => {
        const result = event.data;
        if ('error' in result) reject(new Error(result.error));
        else if ('done' in result) resolve(files);
        else {
          const label = result.label === 'Full mix' ? 'Full' : result.label;
          const safeLabel = result.label.replace(/[\u0000-\u001f<>:"/\\|?*]/g, ' ').trim();
          const file = new File([result.audio], baseName + ' - ' + safeLabel + '.wav', { type: 'audio/wav' });
          files.push({ file, kind: 'audio', label });
          report('Created ' + files.length + ' of ' + total + ' practice tracks.');
        }
      };
      report('Rendering ' + total + ' acoustic piano practice tracks.');
      worker.postMessage(request, request.samples.map(sample => sample.data.buffer as ArrayBuffer));
    });
  } finally {
    worker.terminate();
  }
}

export async function prepareMuseScoreUpload(
  source: File,
  options: { needsScore: boolean; maximumFileBytes: number; availableBytes: number; availableFiles: number },
  report: (message: string) => void,
) {
  report('Reading the MuseScore file.');
  const practice = await readMuseScore(source.name, await source.arrayBuffer());
  const tracks = Object.fromEntries(Object.entries(practice.playback).filter(([, notes]) => notes.length));
  const partCount = Object.keys(tracks).length;
  if (!partCount) throw new Error('No playable notes were found in the MuseScore file.');
  if (partCount + 1 + Number(options.needsScore) > options.availableFiles) {
    throw new Error('The generated score and tracks exceed the song’s 48-file limit.');
  }
  const seconds = practice.chart.times.at(-1)! + .32;
  if (seconds <= 0 || !Number.isFinite(seconds)) throw new Error('The score does not have a valid duration.');
  const baseName = practice.title.replace(/[\u0000-\u001f<>:"/\\|?*]/g, ' ').trim().slice(0, 86) || 'Rehearsal';
  const files: GeneratedFile[] = [];
  let budget = options.availableBytes;
  let scoreWarning = '';
  if (options.needsScore) {
    report('Engraving the original score with MuseScore 4.');
    try {
      const pdf = await exportMuseScorePdf(source);
      if (pdf.size > options.maximumFileBytes || pdf.size >= budget) throw new Error('PDF exceeds upload limits');
      files.push({ file: new File([pdf], baseName + ' - MuseScore.pdf', { type: 'application/pdf' }), kind: 'score', label: 'Full score' });
      budget -= pdf.size;
    } catch (error) {
      console.warn('MuseScore PDF export failed', error);
      scoreWarning = 'The MuseScore PDF could not be generated. Add the matching PDF exported from MuseScore before publishing.';
    }
  }
  const perTrack = Math.min(options.maximumFileBytes, Math.floor(budget / (partCount + 1)));
  const sampleRate = Math.min(44100, Math.floor((perTrack - 46) / (2 * seconds)));
  if (sampleRate < 12000) {
    throw new Error('This score is too long for the song’s upload limits. Try splitting it into shorter scores.');
  }
  report('Loading acoustic grand piano samples.');
  const samples = await loadPianoSamples(tracks, sampleRate, report);
  files.push(...await generateAudio({ tracks, seconds, sampleRate, samples }, baseName, report));
  return {
    files,
    title: practice.title,
    sections: practice.chart.sections,
    scoreWarning,
    linearPlayback: practice.repeatEnds.size > 0 || practice.hasJumps,
  };
}
