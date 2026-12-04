import { useEffect, useState } from 'react';
import type { MusicFile } from './catalog';
import type { Chart } from './chart';
import type { PianoMix, loadPianoArrangement } from './pianoMixer';
import type { SystemsPerPage } from './rehearsalArrangement';

export function useScoreArrangement(source: MusicFile | undefined, layout: SystemsPerPage, rate: number) {
  const [engraved, setEngraved] = useState<{ source: string; file: MusicFile; chart: Chart; layout: SystemsPerPage }>();
  const [scoreFailed, setScoreFailed] = useState(false);
  const [piano, setPiano] = useState<{ source: string; clock: MusicFile; mix: PianoMix }>();
  const [recordingSource, setRecordingSource] = useState<{
    source: string; clock: MusicFile; arrangement: Awaited<ReturnType<typeof loadPianoArrangement>>;
  }>();
  const [pianoFailed, setPianoFailed] = useState(false);
  const [speedFailed, setSpeedFailed] = useState(false);

  useEffect(() => {
    if (!source) return;
    setScoreFailed(false);
    let current = true;
    import('./rehearsalArrangement').then(module => module.arrangeRehearsalPdf(source, layout)).then(result => {
      if (!current) return;
      const file = { ...source, key: URL.createObjectURL(result.pdf), kind: 'score' as const, label: 'Full score',
        name: source.name.replace(/\.msc[xz]$/i, '') + ' - MuseScore.pdf' };
      setEngraved({ source: source.key, file, chart: result.chart, layout });
    }).catch(error => {
      if (!current) return;
      console.warn('Practice score could not be engraved.', error);
      setScoreFailed(true);
    });
    return () => { current = false; };
  }, [source, layout]);
  useEffect(() => () => {
    if (engraved) URL.revokeObjectURL(engraved.file.key);
  }, [engraved]);

  useEffect(() => {
    if (!source) return;
    const controller = new AbortController();
    const { signal } = controller;
    let url: string | undefined;
    setPianoFailed(false);
    setRecordingSource(undefined);
    setPiano(undefined);
    import('./rehearsalArrangement').then(module => module.rehearsalArrangement(source)).then(async arrangement => {
      signal.throwIfAborted();
      if (!arrangement.tracks || !Object.keys(arrangement.tracks).length) throw new Error('No playable piano parts.');
      const { loadPianoArrangement } = await import('./pianoMixer');
      const recording = await loadPianoArrangement(arrangement.tracks, arrangement.chart.times.at(-1) ?? 0, signal);
      signal.throwIfAborted();
      url = URL.createObjectURL(recording.clock);
      const clock: MusicFile = { key: url, name: 'MuseScore piano', kind: 'audio', label: 'Full mix', tempo: 1 };
      setRecordingSource({ source: source.key, clock, arrangement: recording });
    }).catch(error => {
      if (signal.aborted) return;
      console.warn('Practice piano could not be prepared.', error);
      setPianoFailed(true);
    });
    return () => {
      controller.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [source]);

  useEffect(() => {
    if (!recordingSource || recordingSource.source !== source?.key) return;
    const controller = new AbortController();
    const { signal } = controller;
    setSpeedFailed(false);
    import('./pianoMixer').then(module => module.renderPianoMix(recordingSource.arrangement, rate, signal)).then(mix => {
      if (signal.aborted) return;
      setPiano({ source: recordingSource.source, clock: recordingSource.clock, mix });
    }).catch(error => {
      if (signal.aborted) return;
      console.warn('Practice piano recordings could not be rendered.', error);
      setSpeedFailed(true);
    });
    return () => controller.abort();
  }, [recordingSource, source?.key, rate]);

  return {
    engraved: engraved?.source === source?.key ? engraved : undefined, scoreFailed,
    piano: piano?.source === source?.key ? piano : undefined,
    pianoFailed, speedFailed,
  };
}
