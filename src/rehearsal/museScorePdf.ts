type MuseScoreEngine = {
  ready: Promise<void>;
  load(format: 'mscz' | 'mscx', bytes: Uint8Array): Promise<{
    savePdf(): Promise<Uint8Array>;
    saveMidi(expandRepeats: boolean, exportPitchBends: boolean): Promise<Uint8Array>;
    saveMsc(format: 'mscx'): Promise<Uint8Array>;
    staffSystemBands(): Promise<NativeBand[]>;
    getStyleValues(keys: string[]): Promise<Record<string, number>>;
    setStyleValues(values: Record<string, number>): Promise<boolean>;
    relayout(): Promise<boolean>;
    measurePositions(): Promise<NativeMeasurePositions>;
    destroy(soft?: boolean): void;
  }>;
};

export type NativeBand = { page: number; system: number; partIndex: number; y: number; height: number };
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

export async function exportMuseScorePdf(score: NativeScore): Promise<Blob> {
  const bytes = await score.savePdf();
  if (new TextDecoder().decode(bytes.slice(0, 5)) !== '%PDF-') throw new Error('The printable score could not be prepared.');
  return new Blob([new Uint8Array(bytes)], { type: 'application/pdf' });
}
