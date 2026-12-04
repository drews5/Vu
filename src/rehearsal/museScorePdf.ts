type MuseScoreEngine = {
  ready: Promise<void>;
  load(format: 'mscz' | 'mscx', bytes: Uint8Array): Promise<{
    savePdf(): Promise<Uint8Array>;
    saveMidi(expandRepeats: boolean, exportPitchBends: boolean): Promise<Uint8Array>;
    saveMsc(format: 'mscx'): Promise<Uint8Array>;
    saveSvg(page: number): Promise<string>;
    measurePositions(): Promise<NativeMeasurePositions>;
    destroy(soft?: boolean): void;
  }>;
};

export type NativeMeasurePositions = {
  pageSize: { width: number; height: number };
  elements: { id: number; page: number; x: number; y: number; sx: number; sy: number; geometryAvailable?: boolean }[];
  events: { elid: number; position: number }[];
};
export type NativeScore = Awaited<ReturnType<MuseScoreEngine['load']>>;

export async function openMuseScore(source: File) {
  const url = new URL('/musescore-engine/webmscore.mjs', window.location.origin).href;
  const { default: engine } = await import(/* @vite-ignore */ url) as { default: MuseScoreEngine };
  await engine.ready;
  return engine.load(/\.mscx$/i.test(source.name) ? 'mscx' : 'mscz', new Uint8Array(await source.arrayBuffer()));
}

export async function exportMuseScorePdf(source: File): Promise<Blob> {
  const score = await openMuseScore(source);
  try {
    const bytes = await score.savePdf();
    if (new TextDecoder().decode(bytes.slice(0, 5)) !== '%PDF-') throw new Error('Invalid MuseScore PDF');
    return new Blob([new Uint8Array(bytes)], { type: 'application/pdf' });
  } finally {
    score.destroy(false);
  }
}
