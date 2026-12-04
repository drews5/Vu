import { useEffect, useState } from 'react';
import type { MusicFile } from './catalog';
import type { Chart } from './chart';
import type { PianoMix } from './pianoMixer';
import type { SystemsPerPage } from './rehearsalArrangement';

export function useScoreArrangement(source: MusicFile | undefined, layout: SystemsPerPage) {
  const [engraved, setEngraved] = useState<{ source: string; file: MusicFile; chart: Chart; layout: SystemsPerPage }>();
  const [scoreFailed, setScoreFailed] = useState(false);
  const [piano, setPiano] = useState<{ source: string; clock: MusicFile; mix: PianoMix }>();
  const [pianoFailed, setPianoFailed] = useState(false);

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
    let current = true;
    let url: string | undefined;
    setPianoFailed(false);
    import('./rehearsalArrangement').then(module => module.rehearsalArrangement(source)).then(async arrangement => {
      if (!current) return;
      if (!arrangement.tracks || !Object.keys(arrangement.tracks).length) throw new Error('No playable piano parts.');
      const { preparePianoMixer } = await import('./pianoMixer');
      const mix = await preparePianoMixer(arrangement.tracks, arrangement.chart.times.at(-1) ?? 0);
      if (!current) return;
      url = URL.createObjectURL(mix.clock);
      setPiano({ source: source.key, mix, clock: { key: url, name: 'MuseScore piano', kind: 'audio', label: 'Full mix', tempo: 1 } });
    }).catch(error => {
      if (!current) return;
      console.warn('Practice piano could not be prepared.', error);
      setPianoFailed(true);
    });
    return () => {
      current = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [source]);

  return {
    engraved: engraved?.source === source?.key ? engraved : undefined, scoreFailed,
    piano: piano?.source === source?.key ? piano : undefined, pianoFailed,
  };
}
