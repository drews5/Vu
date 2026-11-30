import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AudioLines, Bookmark, ChevronDown, Download, Expand, FileText,
  Layers, Pause, Play, Repeat2, RotateCcw, RotateCw, Shrink, SlidersHorizontal, X,
} from 'lucide-react';
import { chartPart, getLoopRange, loadChart, measureAt, sectionAt, tempoAt, type Chart } from './chart';
import { PracticeGuide } from './PracticeGuide';
import { buildSongLyrics } from './lyrics';
import { playMetronomeClick } from './pitch';
import { fileUrl, formatTime, partNames, readSetting, saveSetting, sortTracks, type MusicFile, type Song } from './catalog';
import { usePracticeSettings } from './settings';
import { normalizeBookmarks, type PracticeBookmark } from './targets';

const Score = lazy(() => import('./Score').then(module => ({ default: module.Score })));
const PartScore = lazy(() => import('./PartScore').then(module => ({ default: module.PartScore })));

const rates = [0.65, 0.75, 0.9, 1, 1.1];
const emptyLoop = { a: null, b: null, enabled: false };
const cap = (value: number, duration: number) => Math.min(Math.max(0, value), duration || Infinity);

type AudioFocusMode = 'part' | 'blend' | 'full';

export function Player({
  song, preferredPart, hasChosenPart, rememberPart, fullscreen, toggleFullscreen, initialTarget, onConsumedTarget,
}: {
  song: Song;
  preferredPart: string;
  hasChosenPart: boolean;
  rememberPart: (part: string) => void;
  fullscreen: boolean;
  toggleFullscreen: () => void;
  initialTarget?: { nonce: number; startMeasure?: number; endMeasure?: number; autoLoop?: boolean };
  onConsumedTarget?: () => void;
}) {
  const { read: readSettingAccount, save: saveSettingAccount } = usePracticeSettings();

  const regular = useMemo(
    () => song.files.filter(file => file.kind === 'audio' && !file.variant && file.tempo === 1).sort(sortTracks),
    [song.files],
  );
  const slowed = useMemo(
    () => song.files.filter(file => file.kind === 'audio' && !file.variant && file.tempo < 1).sort(sortTracks),
    [song.files],
  );
  const guides = useMemo(
    () => song.files.filter(file => file.kind === 'audio' && file.variant && file.label !== 'Faster reference'),
    [song.files],
  );
  const scores = useMemo(() => song.files.filter(file => file.kind === 'score'), [song.files]);
  const fullMixTrack = useMemo(() => regular.find(file => file.label === 'Full mix'), [regular]);

  const initialTrack = regular.find(file => file.label === preferredPart) ?? regular[0] ?? slowed[0] ?? guides[0];
  const [partTrack, setPartTrack] = useState(initialTrack);
  const [audioMode, setAudioMode] = useState<AudioFocusMode>(() => readSetting('audio-mode', 'part'));
  const [blendLevel, setBlendLevel] = useState<number>(() => readSetting('blend-level', 0.38));

  const canMixWithFull = Boolean(
    fullMixTrack &&
    partTrack &&
    partTrack.key !== fullMixTrack.key &&
    !partTrack.variant &&
    !fullMixTrack.variant &&
    partTrack.tempo === 1,
  );
  const effectiveAudioMode: AudioFocusMode = canMixWithFull ? audioMode : 'part';
  const track = effectiveAudioMode === 'full' && fullMixTrack ? fullMixTrack : partTrack;

  const [score, setScore] = useState(scores[0]);
  const [rate, setRate] = useState(() => readSettingAccount('speed', 1));
  const [playing, setPlaying] = useState(false);
  const [loading, setLoading] = useState(false);
  const [time, setTime] = useState(() => Math.max(0, readSettingAccount('time:' + song.id, 0)));
  const [duration, setDuration] = useState(0);
  const [referenceDuration, setReferenceDuration] = useState(0);
  const [error, setError] = useState('');

  const [loop, setLoop] = useState<{ a: number | null; b: number | null; enabled: boolean }>(() =>
    readSettingAccount('loop:' + song.id, emptyLoop),
  );
  const [bookmarks, setBookmarks] = useState<PracticeBookmark[]>(() =>
    normalizeBookmarks(readSettingAccount('bookmarks:' + song.id, [])),
  );

  // Collapsible popovers: part picker opens once for first-time visitors without a saved part, then collapses
  const [partOpen, setPartOpen] = useState(!hasChosenPart);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [extras, setExtras] = useState(false);

  const [chart, setChart] = useState<Chart>();
  const [view, setView] = useState<'sheet' | 'lyrics'>('sheet');
  const [preferPdfOverSvg, setPreferPdfOverSvg] = useState(false);
  const [follow, setFollow] = useState(true);
  const [countIn, setCountIn] = useState(() => readSettingAccount('count-in', false));
  const [metronomeOn, setMetronomeOn] = useState(() => readSetting('metronome', false));
  const [countdown, setCountdown] = useState<number>();
  const [loopStartInput, setLoopStartInput] = useState('');
  const [loopEndInput, setLoopEndInput] = useState('');

  const timer = useRef<number>();
  const clicks = useRef<OscillatorNode[]>([]);
  const sound = useRef<AudioContext>();
  const loopRef = useRef(loop);
  loopRef.current = loop;
  const partMenu = useRef<HTMLDivElement>(null);
  const filesMenu = useRef<HTMLDivElement>(null);
  const settingsMenu = useRef<HTMLDivElement>(null);
  const audio = useRef<HTMLAudioElement>(null);
  const mixAudio = useRef<HTMLAudioElement>(null);
  const resume = useRef(time);
  const lastPosition = useRef(time);
  const resumePlaying = useRef(false);
  const currentTrack = useRef(track);
  const lastBeatKey = useRef('');

  const trackTiming = useCallback((file: MusicFile) => chart?.tracks[file.name] ?? [file.tempo, 0], [chart]);
  const [trackTempo] = trackTiming(track);
  const toScore = useCallback((seconds: number, file = track) => {
    const [tempo, offset] = trackTiming(file);
    return Math.max(0, (seconds - offset) * tempo);
  }, [track, trackTiming]);
  const toTrack = useCallback((scoreSeconds: number, file = track) => {
    const [tempo, offset] = trackTiming(file);
    return Math.max(0, scoreSeconds / tempo + offset);
  }, [track, trackTiming]);

  const scoreTime = toScore(time);
  const totalMeasures = chart ? chart.times.length - 1 : 0;
  const measure = chart ? measureAt(chart.times, scoreTime + 0.008) : 1;
  const activeSectionEntry = chart && sectionAt(chart, measure);
  const section = activeSectionEntry?.[1];

  const activePartLabel = partTrack?.label && partTrack.label !== 'Full mix' ? partTrack.label : preferredPart;
  const part = chart && activePartLabel && activePartLabel !== 'Full mix'
    ? chartPart(activePartLabel, chart.parts)
    : undefined;
  const hasParts = Boolean(chart && Object.values(chart.notes).some(notes => notes.length));
  const notationParts = useMemo(() => chart?.parts.filter(name => chart.notes[name]?.length) ?? [], [chart]);
  const notationPart = chartPart(part ?? '', notationParts) || notationParts.find(name => /solo/i.test(name)) || notationParts[0];
  const useSvgPartSheet = Boolean(hasParts && notationPart && (!chart?.systems.length || !preferPdfOverSvg) && !chart?.systems.length);

  const lyricSections = useMemo(() => chart ? buildSongLyrics(chart) : [], [chart]);
  const hasLyrics = lyricSections.length > 0;

  const loopMeasures = useMemo<[number, number] | null>(() => {
    if (!chart || loop.a === null || loop.b === null) return null;
    const start = measureAt(chart.times, loop.a + 0.02);
    const end = Math.max(start, measureAt(chart.times, Math.max(loop.a, loop.b - 0.03)));
    return [start, end];
  }, [chart, loop.a, loop.b]);

  useEffect(() => {
    setChart(undefined);
    setView('sheet');
    setPreferPdfOverSvg(false);
    setFollow(true);
  }, [song.id, score?.key]);

  useEffect(() => {
    let active = true;
    loadChart(song, score, referenceDuration).then(value => { if (active) setChart(value); }).catch(() => {});
    return () => { active = false; };
  }, [song, score, referenceDuration]);

  // Apply initial rehearsal target once chart loads
  const appliedTargetRef = useRef(false);
  useEffect(() => {
    appliedTargetRef.current = false;
  }, [song.id, initialTarget?.nonce]);

  useEffect(() => {
    if (!chart || !initialTarget || appliedTargetRef.current) return;
    appliedTargetRef.current = true;
    const count = chart.times.length - 1;
    const start = initialTarget.startMeasure && initialTarget.startMeasure >= 1 && initialTarget.startMeasure <= count
      ? initialTarget.startMeasure
      : 1;
    const shouldLoop = Boolean(initialTarget.autoLoop || (initialTarget.endMeasure && initialTarget.endMeasure >= start));
    if (shouldLoop) {
      const end = Math.min(count, initialTarget.endMeasure ?? count);
      const [a, b] = getLoopRange(chart, start, Math.max(start, end));
      loopRef.current = { a, b, enabled: true };
      setLoop(loopRef.current);
      resume.current = a;
      if (audio.current && Number.isFinite(audio.current.duration)) {
        const target = cap(toTrack(a), audio.current.duration);
        audio.current.currentTime = target;
        setTime(target);
        lastPosition.current = a;
      }
    } else if (initialTarget.startMeasure && initialTarget.startMeasure >= 1 && initialTarget.startMeasure <= count) {
      const startTime = chart.times[start - 1];
      resume.current = startTime;
      if (audio.current && Number.isFinite(audio.current.duration)) {
        const target = cap(toTrack(startTime), audio.current.duration);
        audio.current.currentTime = target;
        setTime(target);
        lastPosition.current = startTime;
      }
    }
    onConsumedTarget?.();
  }, [chart, initialTarget, onConsumedTarget, toTrack]);

  useEffect(() => () => {
    window.clearInterval(timer.current);
    if (sound.current?.state !== 'closed') void sound.current?.close().catch(() => {});
  }, []);

  // Outside click / Esc closes popovers
  useEffect(() => {
    if (!extras && !partOpen && !settingsOpen) return;
    function outside(event: PointerEvent) {
      if (!(event.target instanceof Node)) return;
      if (extras && !filesMenu.current?.contains(event.target)) setExtras(false);
      if (partOpen && !partMenu.current?.contains(event.target)) setPartOpen(false);
      if (settingsOpen && !settingsMenu.current?.contains(event.target)) setSettingsOpen(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setExtras(false);
        setPartOpen(false);
        setSettingsOpen(false);
      }
    }
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', onKey);
    };
  }, [extras, partOpen, settingsOpen]);

  useEffect(() => {
    if (audio.current) {
      audio.current.playbackRate = rate;
      audio.current.preservesPitch = true;
    }
    if (mixAudio.current && fullMixTrack) {
      const [mixTempo] = trackTiming(fullMixTrack);
      mixAudio.current.playbackRate = Math.min(2, Math.max(0.25, rate * (trackTempo / mixTempo)));
      mixAudio.current.preservesPitch = true;
      mixAudio.current.volume = blendLevel;
    }
  }, [rate, track, trackTempo, fullMixTrack, blendLevel, trackTiming]);

  useEffect(() => {
    const persist = () => saveSettingAccount('time:' + song.id, lastPosition.current);
    const interval = window.setInterval(persist, 1500);
    window.addEventListener('pagehide', persist);
    return () => { clearInterval(interval); window.removeEventListener('pagehide', persist); persist(); };
  }, [song.id, saveSettingAccount]);

  useEffect(() => saveSettingAccount('loop:' + song.id, loop), [loop, saveSettingAccount, song.id]);

  // Keep secondary mixAudio synchronized in Blend mode
  useEffect(() => {
    const second = mixAudio.current;
    const primary = audio.current;
    if (!second || !fullMixTrack) return;
    if (effectiveAudioMode !== 'blend') {
      second.pause();
      return;
    }
    second.volume = blendLevel;
    if (!primary || primary.readyState < 1) return;
    const targetMix = toTrack(toScore(primary.currentTime), fullMixTrack);
    if (second.readyState >= 1 && Number.isFinite(second.duration)) {
      second.currentTime = cap(targetMix, second.duration);
    }
    if (!primary.paused) second.play().catch(() => {});
  }, [effectiveAudioMode, blendLevel, fullMixTrack, toScore, toTrack]);

  function getSound() {
    if (!window.AudioContext) return undefined;
    try {
      if (!sound.current || sound.current.state === 'closed') sound.current = new AudioContext();
      const context = sound.current;
      if (context.state === 'suspended') void context.resume().catch(() => {});
      return context;
    } catch { return undefined; }
  }

  function updateTime(value: number) {
    setTime(value);
    lastPosition.current = toScore(value);
  }

  function seek(value: number) {
    const player = audio.current;
    if (!player || !Number.isFinite(player.duration)) return;
    const next = cap(value, player.duration);
    player.currentTime = next;
    lastBeatKey.current = '';
    updateTime(next);
    if (effectiveAudioMode === 'blend' && mixAudio.current && fullMixTrack && mixAudio.current.readyState >= 1) {
      mixAudio.current.currentTime = cap(toTrack(toScore(next), fullMixTrack), mixAudio.current.duration);
    }
  }

  function play() {
    setError('');
    setFollow(true);
    if (metronomeOn) getSound();
    audio.current?.play().then(() => {
      if (effectiveAudioMode === 'blend' && mixAudio.current && fullMixTrack) {
        const primary = audio.current;
        if (primary && mixAudio.current.readyState >= 1 && Number.isFinite(mixAudio.current.duration)) {
          mixAudio.current.currentTime = cap(toTrack(toScore(primary.currentTime), fullMixTrack), mixAudio.current.duration);
        }
        mixAudio.current.play().catch(() => {});
      }
    }).catch((reason: unknown) => {
      if (reason instanceof Error && reason.name === 'AbortError') return;
      setError('Playback didn’t start. Tap play to retry.');
      setPlaying(false);
    });
  }

  function stopCount() {
    for (const click of clicks.current) {
      try { click.stop(); } catch { /* Click already finished. */ }
    }
    clicks.current = [];
    window.clearInterval(timer.current);
    timer.current = undefined;
    setCountdown(undefined);
  }

  function startCount(from: number) {
    const context = getSound();
    const countTempo = chart ? tempoAt(chart, measureAt(chart.times, from + 0.008)) : 120;
    const interval = 60000 / (countTempo * rate * trackTempo);
    let beats = 4;
    setCountdown(beats);
    if (context) {
      for (let i = 0; i < 4; i++) {
        const oscillator = context.createOscillator();
        const gain = context.createGain();
        const start = context.currentTime + i * interval / 1000;
        oscillator.frequency.value = i === 0 ? 1020 : 720;
        gain.gain.setValueAtTime(0.12, start);
        gain.gain.exponentialRampToValueAtTime(0.001, start + 0.08);
        oscillator.connect(gain).connect(context.destination);
        oscillator.start(start);
        oscillator.stop(start + 0.085);
        clicks.current.push(oscillator);
      }
    }
    timer.current = window.setInterval(() => {
      beats--;
      if (beats) setCountdown(beats);
      else { stopCount(); play(); }
    }, interval);
  }

  function togglePlay() {
    if (countdown !== undefined) { stopCount(); return; }
    if (audio.current?.paused) {
      let from = scoreTime;
      if (audio.current.ended) { from = 0; seek(0); }
      if (loop.enabled && loop.a !== null && loop.b !== null && (from < loop.a || from >= loop.b)) {
        from = loop.a;
        seek(toTrack(from));
      }
      if (countIn) startCount(from);
      else play();
    } else {
      audio.current?.pause();
      mixAudio.current?.pause();
    }
  }

  function switchAudioTrack(nextTrack: MusicFile, nextMode: AudioFocusMode, collapseMenu: boolean) {
    if (collapseMenu) setPartOpen(false);
    if (nextTrack.key === track.key && nextMode === effectiveAudioMode) {
      if (nextTrack.label !== 'Full mix' && partNames.includes(nextTrack.label)) rememberPart(nextTrack.label);
      else if (nextTrack.label === 'Full mix') rememberPart('Full mix');
      return;
    }
    stopCount();
    const player = audio.current;
    const previous = currentTrack.current;
    const nextFile = nextMode === 'full' && fullMixTrack ? fullMixTrack : nextTrack;
    if (nextFile.key !== previous.key) {
      resume.current = player && player.readyState >= 1 ? toScore(player.currentTime, previous) : lastPosition.current;
      if (previous.variant || nextFile.variant) {
        const fraction = player?.duration ? player.currentTime / player.duration : 0;
        resume.current = -fraction;
        setLoop(emptyLoop);
      }
      resumePlaying.current = Boolean(player && !player.paused) || resumePlaying.current;
      currentTrack.current = nextFile;
      setLoading(false);
      setError('');
    }
    setPartTrack(nextTrack);
    setAudioMode(nextMode);
    saveSetting('audio-mode', nextMode);
    if (nextTrack.label === 'Full mix' || partNames.includes(nextTrack.label)) {
      rememberPart(nextTrack.label);
    }
  }

  function loaded() {
    const player = audio.current;
    if (!player || !Number.isFinite(player.duration)) return;
    setDuration(player.duration);
    setReferenceDuration(prior => prior || player.duration * track.tempo);
    player.playbackRate = rate;
    const next = resume.current < 0 ? -resume.current * player.duration : toTrack(resume.current);
    const position = next >= player.duration - 0.3 ? 0 : cap(next, player.duration);
    if (position) player.currentTime = position;
    updateTime(position);
    if (resumePlaying.current) {
      resumePlaying.current = false;
      play();
    }
  }

  function checkLoop() {
    const player = audio.current;
    const { a, b, enabled } = loopRef.current;
    if (player && enabled && a !== null && b !== null && toScore(player.currentTime) >= b) {
      const target = toTrack(a);
      player.currentTime = target;
      lastBeatKey.current = '';
      if (effectiveAudioMode === 'blend' && mixAudio.current && fullMixTrack && mixAudio.current.readyState >= 1) {
        mixAudio.current.currentTime = cap(toTrack(a, fullMixTrack), mixAudio.current.duration);
      }
    }
  }

  function tick() {
    const player = audio.current;
    if (!player || player.readyState < 1 || currentTrack.current.key !== track.key) return;
    checkLoop();
    updateTime(player.currentTime);
  }

  useEffect(() => {
    if (!playing) return;
    const needsRaf = loop.enabled || effectiveAudioMode === 'blend' || (metronomeOn && Boolean(chart));
    if (!needsRaf) return;
    let frame: number;
    const watch = () => {
      checkLoop();
      const primary = audio.current;
      if (primary && currentTrack.current.key === track.key) {
        const currentScoreTime = toScore(primary.currentTime);

        if (effectiveAudioMode === 'blend' && mixAudio.current && fullMixTrack && mixAudio.current.readyState >= 1 && Number.isFinite(mixAudio.current.duration)) {
          const targetMix = cap(toTrack(currentScoreTime, fullMixTrack), mixAudio.current.duration);
          if (Math.abs(mixAudio.current.currentTime - targetMix) > 0.065) {
            mixAudio.current.currentTime = targetMix;
          }
          if (mixAudio.current.paused && !primary.paused && mixAudio.current.readyState >= 2) {
            mixAudio.current.play().catch(() => {});
          }
        }

        if (metronomeOn && chart) {
          const m = measureAt(chart.times, currentScoreTime + 0.008);
          const start = chart.times[m - 1] ?? 0;
          const end = chart.times[m] ?? start + 2;
          const len = Math.max(0.15, end - start);
          const bpm = tempoAt(chart, m);
          const beats = Math.max(1, Math.min(8, Math.round(len * bpm / 60)));
          const beat = Math.min(beats - 1, Math.max(0, Math.floor(((currentScoreTime - start) / len) * beats)));
          const beatKey = `${m}:${beat}`;
          if (lastBeatKey.current !== beatKey) {
            lastBeatKey.current = beatKey;
            const context = getSound();
            if (context) playMetronomeClick(context, beat === 0);
          }
        }
      }
      frame = requestAnimationFrame(watch);
    };
    frame = requestAnimationFrame(watch);
    return () => cancelAnimationFrame(frame);
  }, [playing, loop.enabled, effectiveAudioMode, metronomeOn, chart, fullMixTrack, track.key, toScore, toTrack]);

  function seekScore(seconds: number) {
    stopCount();
    if (loop.enabled && loop.a !== null && loop.b !== null && (seconds < loop.a || seconds >= loop.b)) {
      loopRef.current = { ...loop, enabled: false };
      setLoop(loopRef.current);
    }
    seek(toTrack(seconds));
  }

  function seekMeasure(number: number) {
    if (chart && number >= 1 && number <= totalMeasures) seekScore(chart.times[number - 1]);
  }

  function practiceRange(start: number, end: number) {
    if (end <= start) return;
    stopCount();
    loopRef.current = { a: start, b: end, enabled: true };
    setLoop(loopRef.current);
    setFollow(true);
    seek(toTrack(start));
  }

  function loopMeasureSpan(start: number, end: number) {
    if (!chart) return;
    const safeStart = Math.max(1, Math.min(start, totalMeasures));
    const safeEnd = Math.max(safeStart, Math.min(end, totalMeasures));
    practiceRange(...getLoopRange(chart, safeStart, safeEnd));
  }

  function toggleMeasureBookmark(targetMeasure: number, note?: string) {
    if (!chart) return;
    const existing = bookmarks.find(b => b.measure === targetMeasure);
    const nextNote = note?.trim() || undefined;
    if (existing && nextNote === existing.note) {
      removeMeasureBookmark(targetMeasure);
      return;
    }
    const secTime = chart.times[targetMeasure - 1] ?? 0;
    const secName = sectionAt(chart, targetMeasure)?.[1];
    const entry: PracticeBookmark = {
      time: Math.round(secTime * 100) / 100,
      label: formatTime(secTime),
      measure: targetMeasure,
      section: secName || undefined,
      note: nextNote,
    };
    const next = [...bookmarks.filter(b => b.measure !== targetMeasure), entry].sort((a, b) => a.time - b.time);
    setBookmarks(next);
    saveSettingAccount('bookmarks:' + song.id, next);
  }

  function removeMeasureBookmark(targetMeasure: number) {
    const next = bookmarks.filter(b => b.measure !== targetMeasure);
    setBookmarks(next);
    saveSettingAccount('bookmarks:' + song.id, next);
  }

  function addCurrentBookmark() {
    if (!duration) return;
    if (chart) {
      toggleMeasureBookmark(measure);
      return;
    }
    if (bookmarks.some(mark => Math.abs(mark.time - scoreTime) < 0.45)) return;
    const next = [...bookmarks, { time: Math.round(scoreTime * 100) / 100, label: formatTime(scoreTime) }]
      .sort((a, b) => a.time - b.time);
    setBookmarks(next);
    saveSettingAccount('bookmarks:' + song.id, next);
  }

  function deleteBookmarkAt(targetTime: number) {
    const next = bookmarks.filter(mark => mark.time !== targetTime);
    setBookmarks(next);
    saveSettingAccount('bookmarks:' + song.id, next);
  }

  function markLoopPoint() {
    if (loop.a === null || loop.b !== null) setLoop({ a: scoreTime, b: null, enabled: false });
    else if (Math.abs(scoreTime - loop.a) >= 0.4) {
      const a = Math.min(loop.a, scoreTime);
      const b = Math.max(loop.a, scoreTime);
      setLoop({ a, b, enabled: true });
      seek(toTrack(a));
    }
  }

  useEffect(() => {
    function keyboard(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      if (event.altKey || event.metaKey || event.ctrlKey || event.defaultPrevented ||
          target?.closest('input, textarea, select, button, a, [contenteditable], .vu-score-viewport, dialog')) return;
      if (event.code === 'Space') { event.preventDefault(); togglePlay(); }
      else if (event.key === 'ArrowLeft') { event.preventDefault(); seek((audio.current?.currentTime ?? 0) - 5); }
      else if (event.key === 'ArrowRight') { event.preventDefault(); seek((audio.current?.currentTime ?? 0) + 5); }
      else if (event.key === 'f' || event.key === 'F') { event.preventDefault(); toggleFullscreen(); }
    }
    window.addEventListener('keydown', keyboard);
    return () => window.removeEventListener('keydown', keyboard);
  });

  const timeline = duration ? Math.min(100, time / duration * 100) : 0;
  const loopStart = loop.a !== null && duration ? Math.min(100, toTrack(loop.a) / duration * 100) : 0;
  const loopEnd = loop.b !== null && duration ? Math.min(100, toTrack(loop.b) / duration * 100) : 0;
  const extraTracks = [...slowed, ...guides];
  const partPillText = !hasChosenPart && partTrack?.label === 'Full mix'
    ? 'Choose part'
    : effectiveAudioMode === 'blend'
      ? `${partTrack?.label} · Blend`
      : effectiveAudioMode === 'full'
        ? `${partTrack?.label} · Full mix`
        : partTrack?.label ?? 'Part';

  return (
    <div className="vu-song">
      {!fullscreen && (
        <header className="vu-song-head">
          <div className="vu-song-main-row">
            <div className="vu-song-title-group">
              <h1>{song.title}</h1>
              <span className="vu-collection-badge">{song.collection}</span>
            </div>

            <div className="vu-song-actions">
              <div className="vu-part-menu" ref={partMenu}>
                <button type="button" className="vu-part-trigger" aria-expanded={partOpen}
                  data-prompt={!hasChosenPart || undefined}
                  onClick={() => setPartOpen(!partOpen)}>
                  <span>{partPillText}</span>
                  <ChevronDown size={14} />
                </button>
                {partOpen && (
                  <div className="vu-popover vu-part-popover" role="dialog" aria-label="Choose your part">
                    <p className="vu-popover-label">Your voice part</p>
                    <div className="vu-popover-parts">
                      {regular.map(file => (
                        <button key={file.key} type="button" className="vu-popover-part-btn"
                          aria-pressed={partTrack?.key === file.key}
                          onClick={() => switchAudioTrack(file, file.label === 'Full mix' ? 'part' : audioMode, true)}>
                          {file.label}
                        </button>
                      ))}
                    </div>
                    {canMixWithFull && (
                      <div className="vu-popover-section">
                        <p className="vu-popover-label">What you hear</p>
                        <div className="vu-mix-segmented" role="group" aria-label="Audio balance">
                          <button type="button" aria-pressed={effectiveAudioMode === 'part'}
                            onClick={() => switchAudioTrack(partTrack, 'part', false)}>My part</button>
                          <button type="button" aria-pressed={effectiveAudioMode === 'blend'}
                            onClick={() => switchAudioTrack(partTrack, 'blend', false)}>
                            <Layers size={12} /> Blend
                          </button>
                          <button type="button" aria-pressed={effectiveAudioMode === 'full'}
                            onClick={() => switchAudioTrack(partTrack, 'full', false)}>Full mix</button>
                        </div>
                        {effectiveAudioMode === 'blend' && (
                          <label className="vu-blend-slider">
                            <span>Full mix background</span>
                            <input type="range" aria-label="Background mix volume" min={0.1} max={0.85} step={0.05}
                              value={blendLevel} onChange={event => {
                                const val = Number(event.target.value);
                                setBlendLevel(val);
                                saveSetting('blend-level', val);
                              }} />
                          </label>
                        )}
                      </div>
                    )}
                    {extraTracks.length > 0 && (
                      <div className="vu-popover-section">
                        <p className="vu-popover-label">Other recordings</p>
                        <div className="vu-popover-extras">
                          {extraTracks.map(file => (
                            <button key={file.key} type="button" className="vu-popover-part-btn"
                              aria-pressed={partTrack?.key === file.key}
                              onClick={() => switchAudioTrack(file, 'part', true)}>
                              {file.label}{file.tempo < 1 ? ' · slow' : ''}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {hasLyrics && (
                <div className="vu-view-tabs" role="group" aria-label="View mode">
                  <button type="button" aria-pressed={view === 'sheet'} onClick={() => setView('sheet')}>Sheet</button>
                  <button type="button" aria-pressed={view === 'lyrics'} onClick={() => setView('lyrics')}>Lyrics</button>
                </div>
              )}

              <div className="vu-files-menu" ref={filesMenu}>
                <button type="button" className="vu-icon-btn" aria-label="Download files" title="Download files"
                  aria-expanded={extras} onClick={() => setExtras(!extras)}>
                  <Download size={16} />
                </button>
                {extras && <div className="vu-files">
                  {song.files.map(file => <a key={file.key} href={fileUrl(file.key)} target="_blank" rel="noreferrer" download={file.name}>
                    {file.kind === 'audio' ? <AudioLines size={15} /> : <FileText size={15} />}
                    <span>{file.label}{file.tempo < 1 ? ' · slow' : ''}</span>
                  </a>)}
                </div>}
              </div>
            </div>
          </div>

          {chart && chart.sections.length > 1 && (
            <div className="vu-section-strip" aria-label="Song sections">
              {chart.sections.map(([start, name]) => {
                const isActive = activeSectionEntry?.[0] === start;
                return (
                  <button key={start + ':' + name} type="button" className="vu-section-tab"
                    aria-current={isActive ? 'true' : undefined}
                    onClick={() => { setFollow(true); seekMeasure(start); }}>
                    {name}
                  </button>
                );
              })}
            </div>
          )}
        </header>
      )}

      <audio ref={audio} src={fileUrl(track.key)} preload="metadata"
        onLoadedMetadata={loaded} onTimeUpdate={tick}
        onPlay={() => setPlaying(true)}
        onPause={() => { setPlaying(false); mixAudio.current?.pause(); }}
        onWaiting={() => { setLoading(true); mixAudio.current?.pause(); }}
        onCanPlay={() => setLoading(false)}
        onPlaying={() => setLoading(false)}
        onEnded={() => {
          mixAudio.current?.pause();
          if (loop.enabled && loop.a !== null && loop.b !== null) { seek(toTrack(loop.a)); play(); }
          else { setPlaying(false); lastPosition.current = 0; }
        }}
        onError={() => { setError('This track couldn’t load. Try another track or reload it.'); setLoading(false); setPlaying(false); }}
      />
      {fullMixTrack && fullMixTrack.key !== track.key && (
        <audio ref={mixAudio} src={fileUrl(fullMixTrack.key)} preload="metadata" aria-hidden="true" />
      )}

      {chart && view === 'lyrics' ? (
        <PracticeGuide chart={chart} measure={measure} seek={seekScore} setLoop={practiceRange} />
      ) : useSvgPartSheet && chart && notationPart ? (
        <Suspense fallback={<div className="vu-empty-score">Loading sheet music…</div>}>
          <PartScore songId={song.id} chart={chart} part={notationPart}
            measure={measure} loopMeasures={loopMeasures} bookmarks={bookmarks}
            seek={seekScore} toggleMeasureBookmark={toggleMeasureBookmark}
            removeMeasureBookmark={removeMeasureBookmark}
            loopMeasure={m => loopMeasureSpan(m, m)}
            follow={follow} changeFollow={setFollow} />
        </Suspense>
      ) : score ? (
        <Suspense fallback={<div className="vu-empty-score" role="status">Loading sheet music…</div>}>
          <Score key={score.key} songId={song.id} file={score} chart={chart} part={part}
            measure={measure} loopMeasures={loopMeasures} bookmarks={bookmarks}
            seekMeasure={seekMeasure} toggleMeasureBookmark={toggleMeasureBookmark}
            removeMeasureBookmark={removeMeasureBookmark}
            loopMeasure={m => loopMeasureSpan(m, m)}
            follow={follow} changeFollow={setFollow}
            currentTime={scoreTime} duration={duration} />
        </Suspense>
      ) : (
        <div className="vu-empty-score"><FileText size={24} /><p>No sheet music for this song.</p></div>
      )}

      <div className="vu-transport" aria-label="Playback controls">
        {loop.a !== null && (
          <div className="vu-active-loop-bar">
            <span>
              <Repeat2 size={13} />
              {loop.b === null
                ? `Loop start set (${formatTime(loop.a)})`
                : loopMeasures
                  ? `Looping m. ${loopMeasures[0]}–${loopMeasures[1]}`
                  : `Looping ${formatTime(loop.a)}–${formatTime(loop.b)}`}
            </span>
            {loop.b !== null && (
              <button type="button" onClick={() => setLoop({ ...loop, enabled: !loop.enabled })}>
                {loop.enabled ? 'Pause' : 'Resume'}
              </button>
            )}
            <button type="button" onClick={() => setLoop(emptyLoop)}>Clear</button>
          </div>
        )}

        {error && <div className="vu-player-error" role="alert">{error} <button type="button" onClick={() => audio.current?.load()}>Reload</button></div>}

        <div className="vu-timeline">
          <span>{formatTime(time)}</span>
          <div className="vu-timeline-track">
            {loop.b !== null && <div className="vu-loop-range" style={{ left: loopStart + '%', width: Math.max(0.5, loopEnd - loopStart) + '%' }} />}
            {duration > 0 && chart?.sections.slice(1).map(([start, name]) => {
              const pos = toTrack(chart.times[start - 1]) / duration * 100;
              if (pos <= 0 || pos >= 100) return null;
              return <span key={start} className="vu-section-tick" style={{ left: pos + '%' }} title={name} />;
            })}
            {duration > 0 && bookmarks.map(mark => {
              const pos = toTrack(mark.time) / duration * 100;
              if (pos < 0 || pos > 100) return null;
              return <button key={mark.time} type="button" className="vu-timeline-pin" style={{ left: pos + '%' }}
                title={mark.note ? `${mark.measure ? 'm.' + mark.measure + ' · ' : ''}${mark.note}` : mark.label}
                aria-label={`Jump to bookmark ${mark.note || mark.label}`}
                onClick={() => seek(toTrack(mark.time))} />;
            })}
            <input aria-label="Playback position" aria-valuetext={formatTime(time)} type="range" min="0" max={duration || 1} step="0.05"
              disabled={!duration} value={Math.min(time, duration || 1)} onChange={event => seek(Number(event.target.value))}
              style={{ '--progress': timeline + '%' } as React.CSSProperties} />
          </div>
          <span>{formatTime(duration)}</span>
        </div>

        <div className="vu-transport-controls">
          <div className="vu-transport-left">
            {fullscreen && <span className="vu-fs-title">{song.title}{section ? ` · ${section}` : ''}</span>}
          </div>

          <div className="vu-play-group">
            <button type="button" className="vu-skip" aria-label="Back five seconds" title="Back 5 seconds" onClick={() => seek(time - 5)}>
              <RotateCcw /><span>5</span>
            </button>
            <button type="button" className="vu-play" aria-label={countdown !== undefined ? 'Cancel count-in' : playing ? 'Pause' : 'Play'}
              onClick={togglePlay}>
              {countdown !== undefined ? <strong>{countdown}</strong> : loading && playing ? <span className="vu-spinner" aria-label="Buffering" /> : playing ? <Pause fill="currentColor" /> : <Play fill="currentColor" />}
            </button>
            <button type="button" className="vu-skip" aria-label="Forward five seconds" title="Forward 5 seconds" onClick={() => seek(time + 5)}>
              <RotateCw /><span>5</span>
            </button>
          </div>

          <div className="vu-play-tools" ref={settingsMenu}>
            <button type="button" aria-label="Practice settings" title="Speed, looping, count-in, metronome & bookmarks"
              aria-expanded={settingsOpen} onClick={() => setSettingsOpen(!settingsOpen)}>
              <SlidersHorizontal size={18} />
            </button>
            <button type="button" aria-label={fullscreen ? 'Exit fullscreen' : 'Fullscreen'} title={fullscreen ? 'Exit fullscreen' : 'Fullscreen'}
              aria-pressed={fullscreen} onClick={toggleFullscreen}>
              {fullscreen ? <Shrink size={18} /> : <Expand size={18} />}
            </button>

            {settingsOpen && (
              <div className="vu-settings-popover" role="dialog" aria-label="Practice settings">
                <div className="vu-settings-head">
                  <strong>Practice settings</strong>
                  <button type="button" aria-label="Close settings" onClick={() => setSettingsOpen(false)}><X size={16} /></button>
                </div>

                <div className="vu-setting-block">
                  <span>Speed</span>
                  <div className="vu-speed-pills">
                    {rates.map(value => (
                      <button key={value} type="button" aria-pressed={rate === value}
                        onClick={() => { setRate(value); saveSettingAccount('speed', value); }}>
                        {value === 1 ? '1×' : value + '×'}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="vu-setting-toggles">
                  <button type="button" aria-pressed={countIn} onClick={() => {
                    const next = !countIn;
                    setCountIn(next);
                    saveSettingAccount('count-in', next);
                  }}>4-beat count-in</button>
                  {chart && (
                    <button type="button" aria-pressed={metronomeOn} onClick={() => {
                      const next = !metronomeOn;
                      if (next) getSound();
                      lastBeatKey.current = '';
                      setMetronomeOn(next);
                      saveSetting('metronome', next);
                    }}>Metronome click</button>
                  )}
                </div>

                <div className="vu-setting-block">
                  <span>Loop</span>
                  <div className="vu-setting-loop">
                    {chart && activeSectionEntry && (
                      <button type="button" onClick={() => {
                        const idx = chart.sections.indexOf(activeSectionEntry);
                        const end = (chart.sections[idx + 1]?.[0] ?? totalMeasures + 1) - 1;
                        loopMeasureSpan(activeSectionEntry[0], end);
                        setSettingsOpen(false);
                      }}>Loop {activeSectionEntry[1]}</button>
                    )}
                    <button type="button" onClick={markLoopPoint}
                      disabled={!duration || (loop.a !== null && loop.b === null && Math.abs(scoreTime - loop.a) < 0.4)}>
                      {loop.a === null ? 'Set loop A' : loop.b === null ? 'Set loop B' : 'New loop A'}
                    </button>
                    {loop.a !== null && <button type="button" onClick={() => setLoop(emptyLoop)}>Clear</button>}
                  </div>
                  {chart && (
                    <form className="vu-setting-range" onSubmit={event => {
                      event.preventDefault();
                      const s = Number(loopStartInput);
                      const e = loopEndInput ? Number(loopEndInput) : s;
                      if (Number.isInteger(s) && Number.isInteger(e) && s >= 1 && e >= s && e <= totalMeasures) {
                        loopMeasureSpan(s, e);
                        setSettingsOpen(false);
                      }
                    }}>
                      <span>Measures</span>
                      <input type="number" inputMode="numeric" min={1} max={totalMeasures} placeholder={String(measure)}
                        aria-label="Start measure" value={loopStartInput} onChange={e => setLoopStartInput(e.target.value)} />
                      <span>to</span>
                      <input type="number" inputMode="numeric" min={1} max={totalMeasures} placeholder="end"
                        aria-label="End measure" value={loopEndInput} onChange={e => setLoopEndInput(e.target.value)} />
                      <button type="submit">Loop</button>
                    </form>
                  )}
                </div>

                <div className="vu-setting-block">
                  <div className="vu-setting-row-head">
                    <span>Bookmarks ({bookmarks.length})</span>
                    <button type="button" disabled={!duration} onClick={addCurrentBookmark}>
                      <Bookmark size={12} /> Flag here
                    </button>
                  </div>
                  {bookmarks.length > 0 && (
                    <div className="vu-settings-bookmarks">
                      {bookmarks.map(mark => (
                        <div key={mark.time} className="vu-settings-bookmark">
                          <button type="button" onClick={() => { seek(toTrack(mark.time)); setSettingsOpen(false); }}>
                            <strong>{mark.measure ? `m. ${mark.measure}` : mark.label}</strong>
                            <span>{mark.note || mark.section || mark.label}</span>
                          </button>
                          <button type="button" aria-label="Remove bookmark" onClick={() => deleteBookmarkAt(mark.time)}>
                            <X size={13} />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {(scores.length > 1 || (hasParts && score)) && (
                  <div className="vu-setting-block">
                    <span>Sheet format</span>
                    <div className="vu-setting-loop">
                      {hasParts && score && (
                        <button type="button" aria-pressed={!preferPdfOverSvg} onClick={() => setPreferPdfOverSvg(!preferPdfOverSvg)}>
                          {preferPdfOverSvg ? 'Use SVG part sheet' : 'Use original PDF'}
                        </button>
                      )}
                      {scores.length > 1 && scores.map(item => (
                        <button key={item.key} type="button" aria-pressed={score?.key === item.key}
                          onClick={() => setScore(item)}>
                          {item.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
