import { fileUrl, type MusicFile } from './catalog';

type MuseScoreEngine = {
  ready: Promise<void>;
  load(format: 'mscz' | 'mscx', bytes: Uint8Array): Promise<{
    savePdf(): Promise<Uint8Array>;
    destroy(soft?: boolean): void;
  }>;
};

export async function exportMuseScorePdf(source: File): Promise<Blob> {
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

const renderedScores = new Map<string, Promise<Blob>>();

export function renderPublishedMuseScore(source: MusicFile) {
  const cached = renderedScores.get(source.key);
  if (cached) return cached;
  const render = fetch(fileUrl(source.key)).then(async response => {
    if (!response.ok) throw new Error('MuseScore file could not load');
    return exportMuseScorePdf(new File([await response.blob()], source.name));
  }).catch(error => {
    renderedScores.delete(source.key);
    throw error;
  });
  renderedScores.set(source.key, render);
  return render;
}
