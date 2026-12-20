import { useEffect, useState } from 'react';
import type { MusicFile } from './catalog';
import type { Chart } from './chart';
import type { Edition } from './scoreEdition';
import type { PianoMix, loadPianoArrangement, connectPianoMixer } from './pianoMixer';
import type { SystemsPerPage } from './rehearsalArrangement';

export function useScoreArrangement(
  source: MusicFile | undefined, layout: SystemsPerPage, rate: number, preparePiano: boolean, legacy = false,
) {
  const [preview, setPreview] = useState<Pick<Edition, 'chart' | 'tracks'> & { source: string }>();
  const [engraved, setEngraved] = useState<{
    source: string; file: MusicFile; chart: Chart; layout: SystemsPerPage; legacy: boolean;
  }>();
  const [attempt, setAttempt] = useState(0);
  const [scoreFailed, setScoreFailed] = useState(false);
  const [piano, setPiano] = useState<{
    source: string; clock: MusicFile; mix: PianoMix; connect: typeof connectPianoMixer;
  }>();
  const [recordingSource, setRecordingSource] = useState<{
    source: string; clock: MusicFile; arrangement: Awaited<ReturnType<typeof loadPianoArrangement>>;
  }>();
  const [pianoFailed, setPianoFailed] = useState(false);
  const [speedFailed, setSpeedFailed] = useState(false);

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

  useEffect(() => {
    if (!source || !preparePiano || !preview || preview.source !== source.key) {
      setRecordingSource(undefined);
      setPiano(undefined);
      return;
    }
    const controller = new AbortController();
    const { signal } = controller;
    let url: string | undefined;
    setPianoFailed(false);
    setRecordingSource(undefined);
    setPiano(undefined);
    async function prepare(arrangement: Pick<Edition, 'chart' | 'tracks'>, sourceKey: string) {
      signal.throwIfAborted();
      if (!arrangement.tracks || !Object.keys(arrangement.tracks).length) throw new Error('No playable piano parts.');
      const { loadPianoArrangement } = await import('./pianoMixer');
      const recording = await loadPianoArrangement(arrangement.tracks, arrangement.chart.times.at(-1) ?? 0, signal);
      signal.throwIfAborted();
      url = URL.createObjectURL(recording.clock);
      const clock: MusicFile = { key: url, name: 'Practice piano', kind: 'audio', label: 'Full mix', tempo: 1 };
      setRecordingSource({ source: sourceKey, clock, arrangement: recording });
    }
    void prepare(preview, source.key).catch(error => {
      if (signal.aborted) return;
      console.warn('Practice piano could not be prepared.', error);
      setPianoFailed(true);
    });
    return () => {
      controller.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [source?.key, preparePiano, preview]);

  useEffect(() => {
    if (!preparePiano || !recordingSource || recordingSource.source !== source?.key) return;
    const controller = new AbortController();
    const { signal } = controller;
    setSpeedFailed(false);
    import('./pianoMixer').then(async module => {
      const mix = await module.renderPianoMix(recordingSource.arrangement, rate, signal);
      if (signal.aborted) return;
      setPiano({ source: recordingSource.source, clock: recordingSource.clock, mix, connect: module.connectPianoMixer });
    }).catch(error => {
      if (signal.aborted) return;
      console.warn('Practice piano recordings could not be rendered.', error);
      setSpeedFailed(true);
    });
    return () => controller.abort();
  }, [recordingSource, source?.key, rate, preparePiano]);

  return {
    preview: preview?.source === source?.key ? preview?.chart : undefined,
    engraved: engraved?.source === source?.key ? engraved : undefined, scoreFailed,
    piano: preparePiano && piano?.source === source?.key ? piano : undefined,
    pianoFailed: pianoFailed || (scoreFailed && !preview), speedFailed,
    retryScore: () => setAttempt(value => value + 1),
  };
}
