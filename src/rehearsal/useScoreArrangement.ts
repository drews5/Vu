import { useEffect, useState } from 'react';
import { fileUrl, type MusicFile } from './catalog';
import type { Chart } from './chart';
import type { Edition } from './scoreEdition';
import type { PianoEngine } from './pianoEngine';
import { addSwells } from './swells';
import type { SystemsPerPage } from './rehearsalArrangement';

export function useScoreArrangement(
  source: MusicFile | undefined, layout: SystemsPerPage, preparePiano: boolean, legacy = false,
) {
  const [preview, setPreview] = useState<Pick<Edition, 'chart' | 'tracks'> & { source: string }>();
  const [engraved, setEngraved] = useState<{
    source: string; file: MusicFile; chart: Chart; layout: SystemsPerPage; legacy: boolean;
  }>();
  const [attempt, setAttempt] = useState(0);
  const [scoreFailed, setScoreFailed] = useState(false);
  const [piano, setPiano] = useState<{ source: string; engine: PianoEngine }>();
  const [pianoFailed, setPianoFailed] = useState(false);

  useEffect(() => {
    if (!source) return;
    setScoreFailed(false);
    let current = true;
    // The score, timing and piano parts share a single edition request. Page
    // switches must not restart a piano recording that is already in use.
    function rememberPerformance(key: string, { tracks, chart }: Pick<Edition, 'tracks' | 'chart'>) {
      setPreview(prior => prior?.source === key && (prior.tracks || !tracks)
        ? prior : { source: key, tracks, chart });
    }
    async function load(file: MusicFile) {
      const cache = legacy ? undefined : await import('./scoreEdition').catch(() => undefined);
      if (!current) return;
      const edition = await cache?.readEdition(file, layout);
      if (!current) return;
      if (edition) {
        rememberPerformance(file.key, edition);
        return edition;
      }
      // Older private annotations and new uploads may not have a prepared
      // edition. Only these paths need the browser engraving engine.
      const module = await import('./rehearsalArrangement');
      if (!current) return;
      const arrangement = await module.rehearsalArrangement(file, legacy ? 1 : layout);
      if (!current) return;
      rememberPerformance(file.key, arrangement);
      const result = await module.arrangeRehearsalPdf(file, layout, legacy);
      if (current) cache?.saveLocalEdition(file, layout, { ...result, tracks: arrangement.tracks });
      return result;
    }
    void load(source).then(result => {
      if (!current || !result) return;
      const file = { ...source, key: URL.createObjectURL(result.pdf), kind: 'score' as const, label: 'Full score',
        name: source.name.replace(/\.msc[xz]$/i, '') + ' - Practice.pdf' };
      setEngraved({ source: source.key, file, chart: result.chart, layout, legacy });
    }).catch(error => {
      if (!current) return;
      console.warn('Practice score could not be engraved.', error);
      setScoreFailed(true);
    });
    return () => { current = false; };
  }, [source, layout, legacy, attempt]);
  useEffect(() => () => {
    if (engraved) URL.revokeObjectURL(engraved.file.key);
  }, [engraved]);

  const tracks = preview?.source === source?.key ? preview?.tracks : undefined;
  const lastBar = preview?.chart.times.at(-1) ?? 0;
  const known = preview?.source === source?.key;
  const chart = preview?.chart;
  useEffect(() => {
    if (!source || !preparePiano || !known || !chart) return;
    let current = true;
    let engine: PianoEngine | undefined;
    setPianoFailed(false);
    async function prepare(key: string, chart: Chart) {
      if (!tracks || !Object.keys(tracks).length) throw new Error('No playable piano parts.');
      const [{ PianoEngine }, bank] = await Promise.all([
        import('./pianoEngine'), import('./pianoSamples').then(module => module.loadPianoBank(tracks)),
      ]);
      if (!current) return;
      engine = new PianoEngine(addSwells(tracks, chart), lastBar, bank);
      setPiano({ source: key, engine });
      if (chart.hairpins || !source || !/\.msc[xz]$/i.test(source.name)) return;
      // Prepared before the app read hairpins. The score file still has them.
      const [{ readHairpins }, file] = await Promise.all([
        import('./museScore'), fetch(fileUrl(source.key)).then(response => {
          if (!response.ok) throw new Error('HTTP ' + response.status);
          return response.arrayBuffer();
        })]);
      const written = await readHairpins(source.name, file);
      if (!current) return;
      engine.setNotes(addSwells(tracks, { ...chart, ...written }));
      if (!legacy) void import('./scoreEdition').then(module => module.addToLocalEdition(source, layout, written)).catch(() => {});
    }
    void prepare(source.key, chart).catch(error => {
      if (!current || engine) return;
      console.warn('Practice piano could not be prepared.', error);
      setPianoFailed(true);
    });
    return () => {
      current = false;
      engine?.dispose();
      setPiano(undefined);
    };
  }, [source?.key, preparePiano, known, tracks, lastBar, attempt]);

  return {
    preview: preview?.source === source?.key ? preview?.chart : undefined,
    tracks, engraved: engraved?.source === source?.key ? engraved : undefined, scoreFailed,
    piano: preparePiano && piano?.source === source?.key ? piano : undefined,
    pianoFailed: pianoFailed || (scoreFailed && !preview),
    retry: () => setAttempt(value => value + 1),
  };
}
