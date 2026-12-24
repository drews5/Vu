import { addSwells } from './swells';
import { rehearsalArrangement } from './rehearsalArrangement';
import type { PracticeAudioRequest } from './practiceAudio';
import { loadPianoSamples } from './pianoSamples';
import type { MusicFile } from './catalog';

type GeneratedFile = { file: File; kind: MusicFile['kind']; label: string };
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
      report('Rendering ' + total + ' practice tracks with the MuseScore piano.');
      worker.postMessage(request, request.samples.map(sample => sample.data.buffer as ArrayBuffer));
    });
  } finally {
    worker.terminate();
  }
}

export async function prepareMuseScoreUpload(
  source: File,
  options: { item: MusicFile; needsScore: boolean; needsAudio: boolean; maximumFileBytes: number; availableBytes: number; availableFiles: number },
  report: (message: string) => void,
) {
  report('Preparing the score and parts…');
  const { practice, tracks, originalPdf } = await rehearsalArrangement(options.item, 2, {
    file: source, exportOriginal: options.needsScore,
  });
  const partCount = tracks ? Object.keys(tracks).length : 0;
  if (options.needsAudio && !partCount) throw new Error('No playable notes were found. Add recorded tracks or try a different score.');
  if ((options.needsAudio ? partCount + 1 : 0) + Number(options.needsScore) > options.availableFiles) {
    throw new Error('The generated score and tracks exceed the song’s 48-file limit.');
  }
  const seconds = practice.chart.times.at(-1)! + .32;
  if (options.needsAudio && (seconds <= 0 || !Number.isFinite(seconds))) throw new Error('The score does not have a valid duration.');
  const baseName = practice.title.replace(/[\u0000-\u001f<>:"/\\|?*]/g, ' ').trim().slice(0, 86) || 'Rehearsal';
  const files: GeneratedFile[] = [];
  let budget = options.availableBytes;
  let scoreWarning = '';
  if (options.needsScore) {
    if (originalPdf && originalPdf.size <= options.maximumFileBytes && originalPdf.size <= budget) {
      const file = new File([originalPdf], baseName + ' - MuseScore.pdf', { type: 'application/pdf' });
      files.push({ file, kind: 'score', label: 'Full score' });
      budget -= originalPdf.size;
    } else scoreWarning = 'Add a matching PDF before publishing. An automatic copy could not be created within the upload limits.';
  }
  if (options.needsAudio && tracks) {
    const perTrack = Math.min(options.maximumFileBytes, Math.floor(budget / (partCount + 1)));
    const sampleRate = Math.min(44100, Math.floor((perTrack - 46) / (2 * seconds)));
    if (sampleRate < 12000) {
      throw new Error('This score is too long for the song’s upload limits. Try splitting it into shorter scores.');
    }
    report('Preparing the piano parts…');
    const samples = await loadPianoSamples(tracks, sampleRate, report);
    files.push(...await generateAudio({ tracks: addSwells(tracks, practice.chart), seconds, sampleRate, samples }, baseName, report));
  }
  return {
    files,
    title: practice.title,
    sections: practice.chart.sections,
    scoreWarning,
    linearPlayback: options.needsAudio && (practice.repeatEnds.size > 0 || practice.hasJumps),
  };
}
