import { createPortal } from 'react-dom';
import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent, type SyntheticEvent } from 'react';
import {
  Bookmark, ChevronDown, Download, Expand, FileText, Minus, Plus,
  MessageSquareQuote, Music2, Pause, Pencil, Play, Radio, Repeat2, RotateCcw,
  RotateCw, Shrink, SlidersHorizontal, VolumeX, X,
  Moon, Sun,
} from 'lucide-react';
import {
  readHubMdSong, readProblemAreas, type ProblemMeasureStat, type ProblemSpotCoord,
} from '../memberHub/api';
import './music-stand.css';
import { scroller, standSurface, turnScore, useDarkPage, useStandHint } from './musicStand';
import { readyKey, readyLevel, readyLevels } from './readiness';
import { loadSupabase } from '../utils/loadSupabase';
import { createAudioBoostPipeline, type AudioBoostPipeline } from './audioBoost';
import {
  fileUrl, formatPartLabel, formatTime, isFullLabel, partNames,
  sortTracks, type MusicFile, type Song,
} from './catalog';
import {
  beatGrid, beatsInMeasure, chartPart, getLoopRange, loadChart, measureAt, sectionAt, tempoAt, withCueOverrides, type Chart,
} from './chart';
import {
  normalizeMdSongData, normalizeNoteSpots, readLocalMdData, saveLocalMdData,
  type DynamicKind, type LiveCallout, type LiveMdPacket, type MdRecapEntry, type NoteSpot, type SongMdData,
} from './director';
import { buildSongLyrics } from './lyrics';
import { originalRecordings } from './originalRecordings';
import { followWithClicks, type CountIn, type PianoEngine, type PianoEvent } from './pianoEngine';
import { partBalance } from './practiceAudio';
import { firstSheet } from './scoreCache';
import { useScoreArrangement } from './useScoreArrangement';
import type { SystemsPerPage } from './rehearsalArrangement';
import { AudioPractice } from './AudioPractice';
import { LoopTrainer } from './LoopTrainer';
import { emptyLoop, formatLoopTime, nextPass, restoreLoop, suggestedRange, type LoopPlan, type PracticeRun } from './loopPlan';
import { PracticeGuide } from './PracticeGuide';
import { usePracticeSettings } from './settings';
import { normalizeBookmarks, type PracticeBookmark } from './targets';
import { pushRecentSongList, recordPersonalUsage } from './usage';

import { BookmarkEditor, PageOptions, PracticeLink, PracticePanel, SongFiles, type PageMode, type PracticePane } from './PracticePanels';
import './player.css';

const loadReader = () => import('./Score').then(module => ({ default: module.Score }));
const Score = lazy(loadReader);
const PartScore = lazy(() => import('./PartScore').then(module => ({ default: module.PartScore })));

// This Google Docs export lost the music glyphs and staff layout.
const brokenSituationsPdf = 'dbd358ea-a9cd-5d10-926b-2406f44a7bce/a6d5b2e5-59c5-5320-af21-5ab422a709a2.pdf';
// A song can arrive with only a score. The quiet clock stays in score
// seconds until a native piano mix or a recording is available.
const silentTrack: MusicFile = { kind: 'audio', label: 'Silent', tempo: 1, name: 'Silent', key: '' };
const noteNames = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
const noteName = (pitch: number) => noteNames[pitch % 12] + (Math.floor(pitch / 12) - 1);
// Mixer percentages for the group's part-track balance, loudest voice at 100.
const mixLevel = (label: string, focus?: string) => Math.round(100 * 10 ** ((partBalance(label, focus) - (focus ? 10 : 5)) / 20));
const bounded = (value: unknown, min: number, max: number, fallback: number) =>
  typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;
const cap = (value: number, duration: number) => Math.min(Math.max(0, value), duration || Infinity);

type AudioFocusMode = 'part' | 'blend' | 'full';

export type MemberDirectorInfo = {
  id: string;
  name: string;
  roleTitle?: string;
  directorCapable: boolean;
  defaultDirectorOn: boolean;
  canUploadSongs?: boolean;
  canViewUsageStats?: boolean;
  token?: string;
};

export function Player({
  song, allSongs = [], preferredPart, rememberPart, memberInfo,
  onSelectSong, onEditSong, onPostRecapToSchedule, fullscreen, toggleFullscreen, initialTarget, onConsumedTarget,
}: {
  song: Song;
  allSongs?: Song[];
  preferredPart: string;
  rememberPart: (part: string) => void;
  memberInfo?: MemberDirectorInfo;
  onSelectSong?: (songId: string) => void;
  onEditSong?: () => void;
  onPostRecapToSchedule?: (text: string) => Promise<boolean>;
  fullscreen: boolean;
  toggleFullscreen: () => void;
  initialTarget?: { nonce: number; startTime?: number; startMeasure?: number; endMeasure?: number; autoLoop?: boolean };
  onConsumedTarget?: () => void;
}) {
  const { read: readSettingAccount, save: saveSettingAccount } = usePracticeSettings();
  const isDirectorCapable = Boolean(memberInfo?.directorCapable);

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
  const fullMixTrack = useMemo(() => regular.find(file => isFullLabel(file.label)), [regular]);

  const initialTrack = regular.find(file => formatPartLabel(file.label) === formatPartLabel(preferredPart))
    ?? regular[0] ?? slowed[0] ?? guides[0];
  const [partTrack, setPartTrack] = useState(initialTrack);
  const hasRecording = Boolean(partTrack);
  const [audioMode, setAudioMode] = useState<AudioFocusMode>(() => {
    const mode = readSettingAccount<unknown>('audio-mode', 'part');
    return mode === 'blend' || mode === 'full' ? mode : 'part';
  });
  const [blendLevel, setBlendLevel] = useState(() => bounded(readSettingAccount('blend-level', .38), .10, .85, .38));
  const [volumeBoost, setVolumeBoost] = useState<number>(() =>
    bounded(readSettingAccount('volume-boost', 100), 0, 1000, 100),
  );
  const [corsDisabled, setCorsDisabled] = useState(false);

  const canMixWithFull = Boolean(
    fullMixTrack &&
    partTrack &&
    partTrack.key !== fullMixTrack.key &&
    !partTrack.variant &&
    !fullMixTrack.variant &&
    partTrack.tempo === 1,
  );
  const [score, setScore] = useState<MusicFile | undefined>(scores[0]);
  const scoreSource = song.files.find(file => file.kind === 'source');
  const [systemsPerPage, setSystemsPerPage] = useState<SystemsPerPage>(() =>
    Number(readSettingAccount('systems-per-page', 2)) === 1 ? 1 : 2);
  // Ink coordinates belong to the page layout that produced them. Offer
  // the old layout to its owners without paying to decode strokes at startup.
  const [hasLegacyNotes] = useState(() => {
    if (!scoreSource) return false;
    const suffix = song.id + ':musescore:2';
    const ink = readSettingAccount<{ strokes?: unknown[] } | unknown[] | null>('cues:' + suffix, null);
    return Boolean((Array.isArray(ink) ? ink : ink?.strokes)?.length ||
      normalizeNoteSpots(readSettingAccount('offset:' + suffix, null)).length ||
      normalizeNoteSpots(readSettingAccount('note-spots:' + suffix, null)).length);
  });
  const [legacyLayout, setLegacyLayout] = useState(false);
  const pageMode: PageMode = legacyLayout ? 'legacy' : systemsPerPage;
  function changeLayout(mode: PageMode) {
    setDismissedLayout(undefined);
    setLegacyLayout(mode === 'legacy');
    setSystemsPerPage(mode === 'legacy' ? 2 : mode);
    setView('sheet');
    if (score?.label === 'Alternate score') setScore(scores.find(file => file.label !== 'Alternate score'));
    if (mode !== 'legacy') saveSettingAccount('systems-per-page', mode);
  }
  const [requestedRate, setRate] = useState(() => {
    const speed = Number(readSettingAccount('speed', 1));
    return Number.isFinite(speed) && speed >= .25 && speed <= 2 ? speed : 1;
  });
  const [pianoPreference, setPianoPreference] = useState<boolean>(() => !hasRecording || readSettingAccount('piano-preference', true));
  const { preview, engraved, scoreFailed, piano, pianoFailed, retry } =
    useScoreArrangement(scoreSource, systemsPerPage, pianoPreference, legacyLayout);
  const pianoTrack = useMemo((): MusicFile | undefined => piano &&
    { kind: 'audio', label: 'Full mix', tempo: 1, name: 'Practice piano', key: 'piano:' + piano.source }, [piano]);
  const [pianoOn, setPianoOn] = useState(false);
  const [pianoFocus, setPianoFocus] = useState(preferredPart || 'Full');
  const [mixLevels, setMixLevels] = useState<Record<string, number>>(() => {
    const value = readSettingAccount<unknown>('score-part:mixer:' + song.id, {});
    if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
    return Object.fromEntries(Object.entries(value).map(([label, level]) => [label, bounded(level, 0, 150, 65)]));
  });
  const usesPiano = pianoOn && Boolean(piano);
  const effectiveAudioMode: AudioFocusMode = !usesPiano && canMixWithFull ? audioMode : 'part';
  const recording = effectiveAudioMode === 'full' && fullMixTrack ? fullMixTrack : partTrack;
  const track = usesPiano && pianoTrack ? pianoTrack : recording ?? silentTrack;
  const canPlayAudio = Boolean(track.key);
  const useEngravedScore = scoreSource && score?.label !== 'Alternate score';
  const renderedScore = engraved?.file;
  const savedScore = score?.key === brokenSituationsPdf ? undefined : score;
  const layoutPending = useEngravedScore && !scoreFailed && (!engraved ||
    engraved.layout !== systemsPerPage || Boolean(engraved.legacy) !== legacyLayout);
  const opening = useEngravedScore
    ? (!legacyLayout && !scoreFailed ? firstSheet(scoreSource.key, engraved?.layout ?? systemsPerPage) : undefined)
    : firstSheet(savedScore?.key, 0);
  const [showOriginal, setShowOriginal] = useState(false);
  const [dismissedLayout, setDismissedLayout] = useState<PageMode>();
  // Give precomputed layouts a head start, to avoid downloading two PDFs.
  // If a new score needs rendering, show its supplied PDF in the meantime.
  useEffect(() => {
    if (!useEngravedScore || !savedScore || renderedScore || scoreFailed) return;
    const timer = window.setTimeout(() => setShowOriginal(true), opening ? 3200 : 220);
    return () => window.clearTimeout(timer);
  }, [useEngravedScore, savedScore, renderedScore, scoreFailed, opening]);
  const displayScore = useEngravedScore ? renderedScore ?? ((scoreFailed || showOriginal) ? savedScore : undefined) : savedScore;
  const annotationKey = engraved && displayScore === renderedScore
    ? song.id + ':musescore:' + engraved.layout + (engraved.layout === 2 && !engraved.legacy ? ':v2' : '')
    : song.id;

  const [trainer, setTrainer] = useState<{ selection?: [number, number] }>();
  const trainerOpen = Boolean(trainer);
  const [run, setRun] = useState<PracticeRun | null>(null);
  const runRef = useRef<PracticeRun | null>(null);
  const updateRun = useCallback((next: PracticeRun | null) => {
    runRef.current = next;
    setRun(next);
  }, []);
  // The trainer never overwrites the account's normal speed.
  const rate = run?.speed ?? requestedRate;
  const [musicEnabled, setMusicOn] = useState<boolean>(() => readSettingAccount('music-on', true));
  const musicOn = musicEnabled && canPlayAudio;
  const [playing, setPlaying] = useState(false);
  const [silentPlaying, setSilentPlaying] = useState(false);
  const [loading, setLoading] = useState(false);
  // Remembers a tap on Play while the piano is still loading.
  const [wantsPlay, setWantsPlay] = useState(false);
  const pianoPending = Boolean(scoreSource && !hasRecording && !piano && !pianoFailed);
  const [pitchLabel, setPitchLabel] = useState('');
  const [time, setTime] = useState(() => bounded(readSettingAccount('time:' + song.id, 0), 0, Number.MAX_SAFE_INTEGER, 0));
  const [audioDuration, setDuration] = useState(0);
  const [referenceDuration, setReferenceDuration] = useState(0);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [completed, setCompleted] = useState<{ plan: LoopPlan; a: number; b: number }>();

  const [loop, setLoop] = useState(() => restoreLoop(readSettingAccount('loop:' + song.id, emptyLoop)));
  const [pendingLoopMeasure, setPendingLoopMeasure] = useState<number | null>(null);
  const [bookmarks, setBookmarks] = useState<PracticeBookmark[]>(() =>
    normalizeBookmarks(readSettingAccount('bookmarks:' + song.id, [])),
  );
  const [localSpots, setLocalSpots] = useState<NoteSpot[]>(() => {
    const accountSpots = normalizeNoteSpots(readSettingAccount('offset:' + song.id, null));
    if (accountSpots.length > 0) return accountSpots;
    return normalizeNoteSpots(readSettingAccount('note-spots:' + song.id, []));
  });

  // MD / Director state (only active when directorCapable)
  const [directorMode, setDirectorMode] = useState(() =>
    isDirectorCapable && readSettingAccount('director-mode', Boolean(memberInfo?.defaultDirectorOn)),
  );
  const activeDirectorMode = isDirectorCapable && directorMode;
  // Header actions share a single anchored menu. Selecting an action
  // replaces its contents so panels cannot overlap on smaller screens.
  const [songPanel, setSongPanel] = useState<'song' | 'director' | 'notes' | 'files'>();
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => { setSlot(document.getElementById('vu-song-slot')); }, []);
  // Singers should not download the director's statistics and live controls.
  const [DirectorPanel, setDirectorPanel] = useState<typeof import('./DirectorPanel').DirectorPanel>();
  const [showMdMarks, setShowMdMarks] = useState(() => readSettingAccount('show-md-marks', true));
  const [mdData, setMdData] = useState<SongMdData>(() => {
    const local = readLocalMdData(song.id);
    const remote = normalizeMdSongData(readSettingAccount('sync:' + song.id, null));
    return remote.updatedAt >= local.updatedAt ? remote : local;
  });
  const [isRecommended, setIsRecommended] = useState(false);

  // Problem Heatmap state (MD/officer only)
  const [heatmapOn, setHeatmapOn] = useState(false);
  const [remoteHeatmap, setRemoteHeatmap] = useState<{
    measures: ProblemMeasureStat[];
    spots: ProblemSpotCoord[];
    memberCount: number;
  } | null>(null);

  // Live MD Broadcast / Member Sync state
  const [broadcastEnabled, setBroadcasting] = useState(false);
  const broadcasting = activeDirectorMode && broadcastEnabled;
  const [syncWithMd, setSyncWithMd] = useState(() => readSettingAccount('sync-with-md', false));
  const [liveLeader, setLiveLeader] = useState<{ name: string; role: string; songId?: string; measure?: number } | null>(null);
  const [listenerCount, setListenerCount] = useState(0);
  const [activeCallout, setActiveCallout] = useState<LiveCallout | null>(null);

  // Popovers
  const [partOpen, setPartOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsPane, setSettingsPane] = useState<PracticePane>('Playback');
  const settingsTrigger = useRef<HTMLButtonElement>(null);
  function showPane(pane: PracticePane) {
    setSettingsPane(pane);
    setPartOpen(false);
    setSongPanel(undefined);
    setSettingsOpen(true);
  }
  function closeSettings() {
    setSettingsOpen(false);
    settingsTrigger.current?.focus({ preventScroll: true });
  }
  const [originalVideoId, setOriginalVideoId] = useState('');

  const [rawChart, setRawChart] = useState<Chart>();
  const [chartStatus, setChartStatus] = useState<'loading' | 'ready' | 'none'>('loading');
  const [view, setView] = useState<'sheet' | 'lyrics'>('sheet');
  const [darkPage, toggleDarkPage] = useDarkPage();
  const [controlsOpen, setControlsOpen] = useState(false);
  const [follow, setFollow] = useState(true);
  const [countIn, setCountIn] = useState(() => readSettingAccount('count-in', false));
  const [metronomeOn, setMetronomeOn] = useState(() => readSettingAccount('metronome', false));
  const [countdown, setCountdown] = useState<number>();
  const [targetRange, setTargetRange] = useState<[number, number]>();

  const timer = useRef<number>();
  const clicks = useRef<OscillatorNode[]>([]);
  const sound = useRef<AudioContext>();
  const boostPipeline = useRef<AudioBoostPipeline | null>(null);
  const loopRef = useRef(loop);
  loopRef.current = loop;
  const partMenu = useRef<HTMLDivElement>(null);
  const originalDialog = useRef<HTMLDialogElement>(null);
  const songMenu = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  function closeSongMenu() {
    setSongPanel(undefined);
    songMenu.current?.querySelector('button')?.focus({ preventScroll: true });
  }
  const settingsMenu = useRef<HTMLDivElement>(null);
  // Recordings use a media element. The piano has its own engine with the
  // same controls, so everything below can drive whichever is active.
  const element = useRef<HTMLAudioElement>(null);
  const audio = useRef<HTMLAudioElement | PianoEngine | null>(null);
  const engine = usesPiano ? piano?.engine : undefined;
  useLayoutEffect(() => { audio.current = engine ?? element.current; });
  const counting = useRef(false);
  const mixAudio = useRef<HTMLAudioElement>(null);
  const resume = useRef(time);
  const lastPosition = useRef(time);
  const resumePlaying = useRef(false);
  const currentTrack = useRef(track);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const realtimeChannel = useRef<any>(null);
  const silentPositionPending = useRef(false);
  const [drill, setDrill] = useState<'mix' | 'solo' | 'minus'>('mix');

  const usingNativeChart = Boolean(useEngravedScore && (engraved || !scoreFailed));
  const activeChart = usingNativeChart ? engraved?.chart ?? preview : rawChart;
  const nativeReady = usingNativeChart && Boolean(activeChart);
  const chart = useMemo(
    () => (activeChart ? { ...activeChart, times: withCueOverrides(activeChart.times, mdData.cueOverrides) } : undefined),
    [activeChart, mdData.cueOverrides],
  );

  const isolatedPart = piano?.engine.parts.includes(pianoFocus) ? pianoFocus : undefined;
  const levelsFor = useCallback((current: PracticeRun | null) => Object.fromEntries((piano?.engine.parts ?? []).map((label): [string, number] => {
    if (current?.plan.alternate && isolatedPart) return [label, label === isolatedPart ? (current.pass % 2 ? 100 : 0) : 56];
    if (isolatedPart && drill === 'solo') return [label, label === isolatedPart ? 100 : 0];
    if (isolatedPart && drill === 'minus') return [label, label === isolatedPart ? 0 : 56];
    return [label, mixLevels[label] ?? mixLevel(label, isolatedPart)];
  })), [piano, isolatedPart, mixLevels, drill]);
  const alternating = Boolean(run?.plan.alternate && isolatedPart);
  const withoutPart = alternating && Boolean(run && run.pass % 2 === 0);
  const pianoLevels = useMemo(() => levelsFor(run), [levelsFor, run]);

  useEffect(() => {
    if (playing || silentPlaying || countdown !== undefined || run) return;
    setPianoOn(pianoPreference && Boolean(piano) && (!hasRecording || (!partTrack?.variant && partTrack?.tempo === 1)));
  }, [piano, pianoPreference, playing, silentPlaying, countdown, run, hasRecording, partTrack?.variant, partTrack?.tempo]);

  useEffect(() => {
    if (currentTrack.current.key !== track.key) {
      currentTrack.current = track;
      resume.current = lastPosition.current;
    }
  }, [track]);

  useEffect(() => { engine?.setLevels(pianoLevels, volumeBoost); }, [engine, pianoLevels, volumeBoost]);
  useEffect(() => { engine?.setMuted(!musicEnabled); }, [engine, musicEnabled]);
  useEffect(() => { engine?.setMetronome(metronomeOn); }, [engine, metronomeOn]);
  const beats = useMemo(() => chart ? beatGrid(chart) : [], [chart]);
  useEffect(() => { if (chart) engine?.setBeats(beats, chart.times); }, [engine, beats, chart]);
  useEffect(() => {
    const { a, b, enabled } = loop;
    engine?.setLoop(enabled && a !== null && b !== null ? { a, b } : undefined);
  }, [engine, loop]);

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

  const duration = audioDuration || (chart ? toTrack(chart.times.at(-1) ?? 0) : 0);
  const scoreTime = toScore(time);
  const isMoving = playing || silentPlaying;
  const totalMeasures = chart ? chart.times.length - 1 : 0;
  const measure = chart ? measureAt(chart.times, scoreTime + 0.008) : 1;
  const currentBpm = chart ? tempoAt(chart, measure) : 120;
  const activeSectionEntry = chart && sectionAt(chart, measure);

  const activePartLabel = usesPiano ? pianoFocus : partTrack?.label && !isFullLabel(partTrack.label) ? partTrack.label : preferredPart;
  const part = chart && activePartLabel && !isFullLabel(activePartLabel)
    ? chartPart(activePartLabel, chart.parts)
    : undefined;
  const hasParts = Boolean(chart && Object.values(chart.notes).some(notes => notes.length));
  const notationParts = useMemo(() => chart?.parts.filter(name => chart.notes[name]?.length) ?? [], [chart]);
  const notationPart = chartPart(part ?? '', notationParts) || notationParts[0];
  const useSvgPartSheet = Boolean(!displayScore && (!scoreSource || scoreFailed) && hasParts && notationPart);

  const lyricSections = useMemo(() => chart ? buildSongLyrics(chart.sections.length
    ? chart : { ...chart, sections: [[1, 'Lyrics']] }) : [], [chart]);
  const hasLyrics = lyricSections.length > 0;

  const loopMeasures = useMemo<[number, number] | null>(() => {
    if (!chart || loop.a === null || loop.b === null) return null;
    const start = measureAt(chart.times, loop.a + 0.02);
    const end = Math.max(start, measureAt(chart.times, Math.max(loop.a, loop.b - 0.03)));
    return [start, end];
  }, [chart, loop.a, loop.b]);

  // Reset per-song state, record recent song & load shared MD data from backend
  useEffect(() => {
    setView('sheet');
    setFollow(true);
    setSilentPlaying(false);
    setPendingLoopMeasure(null);
    setHeatmapOn(false);
    setRemoteHeatmap(null);

    saveSettingAccount('last-song', song.id);
    const nextRecent = pushRecentSongList(
      readSettingAccount('recent-songs', readSettingAccount('score-part:recent-songs', [])),
      song.id,
    );
    saveSettingAccount('recent-songs', nextRecent);
    if (memberInfo?.token) {
      recordPersonalUsage(song.id, 0, musicOn ? 'audio' : 'scroll', formatPartLabel(partTrack?.label), true, memberInfo.name, readSettingAccount, saveSettingAccount);
    }

    const local = readLocalMdData(song.id);
    const remote = normalizeMdSongData(readSettingAccount('sync:' + song.id, null));
    setMdData(remote.updatedAt >= local.updatedAt ? remote : local);
    if (memberInfo?.token) {
      readHubMdSong(memberInfo.token, 'get', song.id).then(res => {
        setIsRecommended(res.recommendedSong?.songId === song.id);
        if (res.mdData) {
          const parsed = normalizeMdSongData(res.mdData);
          setMdData(curr => (parsed.updatedAt >= curr.updatedAt ? parsed : curr));
        }
      }).catch(() => {});
    }
  }, [song.id, readSettingAccount, saveSettingAccount, memberInfo?.token, memberInfo?.name]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (usingNativeChart) {
      void loadReader().catch(() => {});
      setChartStatus(nativeReady ? 'ready' : 'loading');
      return;
    }
    const controller = new AbortController();
    const { signal } = controller;
    setChartStatus('loading');
    loadChart(song, score, referenceDuration, signal).then(value => {
      if (signal.aborted) return;
      setRawChart(value);
      setChartStatus(value ? 'ready' : score && canPlayAudio && !referenceDuration && !error ? 'loading' : 'none');
    }).catch(() => {
      if (!signal.aborted) setChartStatus('none');
    });
    return () => controller.abort();
  }, [song, score, referenceDuration, usingNativeChart, nativeReady, canPlayAudio, Boolean(error)]);

  // Sync directorMode if memberInfo capability changes (e.g., memberView toggle)
  useEffect(() => {
    if (!isDirectorCapable) {
      setDirectorMode(false);
      setSongPanel(panel => panel === 'director' ? undefined : panel);
      setBroadcasting(false);
      setHeatmapOn(false);
      setRemoteHeatmap(null);
    } else {
      setDirectorMode(readSettingAccount('director-mode', Boolean(memberInfo?.defaultDirectorOn)));
    }
  }, [isDirectorCapable, memberInfo?.defaultDirectorOn]);

  // The flag list also needs group data when the score overlay is hidden.
  const readGroupFlags = activeDirectorMode && (heatmapOn || songPanel === 'director');
  useEffect(() => {
    if (!readGroupFlags || !memberInfo?.token) {
      setRemoteHeatmap(null);
      return;
    }
    let active = true;
    let inFlight = false;
    const loadHeat = () => {
      if (document.hidden || inFlight) return;
      inFlight = true;
      readProblemAreas(memberInfo.token!, song.id)
        .then(res => { if (active) setRemoteHeatmap(res); })
        .catch(() => {
          if (active) {
            setRemoteHeatmap(null);
            setNotice('Group flags unavailable. Showing your marks only.');
          }
        })
        .finally(() => { inFlight = false; });
    };
    loadHeat();
    const timerId = window.setInterval(loadHeat, 15000);
    document.addEventListener('visibilitychange', loadHeat);
    return () => {
      active = false;
      window.clearInterval(timerId);
      document.removeEventListener('visibilitychange', loadHeat);
    };
  }, [readGroupFlags, memberInfo?.token, song.id]);

  // Restrict group reports to the officer RPC. Only local marks are shown when offline.
  const problemData = useMemo(() => {
    if (remoteHeatmap) {
      return remoteHeatmap;
    }
    const counts = new Map<number, { flags: number; circles: number }>();
    const bump = (m: number | undefined, kind: 'flag' | 'circle') => {
      if (!m || m < 1) return;
      const cur = counts.get(m) ?? { flags: 0, circles: 0 };
      if (kind === 'flag') cur.flags += 1;
      else cur.circles += 1;
      counts.set(m, cur);
    };
    for (const b of bookmarks) bump(b.measure, 'flag');
    for (const s of localSpots) bump(s.measure, 'circle');
    const spots: ProblemSpotCoord[] = localSpots.map(s => ({ page: s.page, x: s.x, y: s.y, measure: s.measure }));

    const contributors = bookmarks.length > 0 || localSpots.length > 0 ? 1 : 0;
    const measures: ProblemMeasureStat[] = [...counts.entries()]
      .map(([m, c]) => ({ measure: m, flags: c.flags, circles: c.circles, total: c.flags + c.circles }))
      .sort((a, b) => b.total - a.total || a.measure - b.measure);

    return { measures, spots, memberCount: contributors };
  }, [remoteHeatmap, bookmarks, localSpots]);

  // Apply initial rehearsal target once chart loads
  const appliedTargetRef = useRef(false);
  useEffect(() => {
    appliedTargetRef.current = false;
  }, [song.id, initialTarget?.nonce]);

  useEffect(() => {
    if (!initialTarget || appliedTargetRef.current) return;
    const timeTarget = !initialTarget.startMeasure && initialTarget.startTime !== undefined && Number.isFinite(initialTarget.startTime);
    // PDF cue extraction waits for the reference recording's length. A
    // momentarily empty chart is not a definitive "no measure cues".
    if (!chart && chartStatus !== 'none') return;
    if (timeTarget && !duration && !error && canPlayAudio) return;
    appliedTargetRef.current = true;
    // Each new queue entry or link replaces the last working selection.
    // Saved drills are separate and remain available in the trainer.
    cancelPendingLoop();
    setCompleted(undefined);
    setFollow(true);
    setNotice('');
    if (timeTarget && initialTarget.startTime !== undefined) {
      if (duration) seek(toTrack(Math.min(Math.max(0, initialTarget.startTime), toScore(Math.max(0, duration - 0.35)))));
      onConsumedTarget?.();
      return;
    }
    if (!chart) {
      if (initialTarget.startMeasure) {
        setNotice(duration ? 'This song has no measure cues. Select a time to practice.' : 'This song has no measure cues.');
      }
      onConsumedTarget?.();
      return;
    }
    const count = chart.times.length - 1;
    const start = initialTarget.startMeasure ?? 1;
    if (!Number.isInteger(start) || start < 1 || start > count ||
      (initialTarget.endMeasure !== undefined && (!Number.isInteger(initialTarget.endMeasure) || initialTarget.endMeasure < start))) {
      setNotice('Choose a measure from 1 to ' + count + ' for this version.');
      onConsumedTarget?.();
      return;
    }
    if (initialTarget.endMeasure) setTargetRange([start, Math.min(count, initialTarget.endMeasure)]);
    if (initialTarget.autoLoop) {
      const [a, b] = getLoopRange(chart, start, Math.min(count, initialTarget.endMeasure ?? count));
      loopRef.current = { a, b, enabled: true };
      setLoop(loopRef.current);
    }
    seek(toTrack(chart.times[start - 1]));
    onConsumedTarget?.();
  }, [chart, initialTarget, onConsumedTarget, toTrack, toScore, duration, chartStatus, score, canPlayAudio, referenceDuration, error]);

  useEffect(() => () => {
    window.clearInterval(timer.current);
    if (sound.current?.state !== 'closed') void sound.current?.close().catch(() => {});
    boostPipeline.current?.dispose();
  }, []);

  // The player can grow taller while a loop or status message is visible.
  // Leave room for the controls and the phone's safe area beneath every menu.
  useLayoutEffect(() => {
    const anchor = (partOpen ? partMenu : songPanel ? songMenu : null)?.current;
    const panel = anchor?.querySelector<HTMLElement>('.vu-popover');
    const head = anchor?.closest('.vu-song-head');
    const stage = stageRef.current;
    const transport = stage?.querySelector('.vu-transport');
    if (!panel || !transport || !head || !stage) return;
    const fit = () => {
      const height = transport.getBoundingClientRect().top - panel.getBoundingClientRect().top - 8;
      panel.style.setProperty('--vu-popup-height', Math.max(104, Math.floor(height)) + 'px');
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(stage);
    observer.observe(transport);
    observer.observe(head);
    const selected = partOpen ? panel.querySelector<HTMLElement>('.vu-popover-part-btn[aria-pressed=true]') : null;
    const first = panel.querySelector<HTMLElement>('button:not(:disabled), select, a');
    (selected ?? first)?.focus({ preventScroll: true });
    if (selected) selected.scrollIntoView({ block: 'nearest' });
    return () => observer.disconnect();
  }, [partOpen, songPanel, DirectorPanel, fullscreen, slot]);

  useEffect(() => {
    if (!songPanel && !partOpen && !settingsOpen) return;
    function outside(event: PointerEvent | FocusEvent) {
      if (!(event.target instanceof Node)) return;
      if (songPanel && !songMenu.current?.contains(event.target)) setSongPanel(undefined);
      if (partOpen && !partMenu.current?.contains(event.target)) setPartOpen(false);
      if (!settingsMenu.current?.contains(event.target)) setSettingsOpen(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      if (songPanel) closeSongMenu();
      if (settingsOpen) closeSettings();
      if (partOpen) {
        setPartOpen(false);
        partMenu.current?.querySelector('button')?.focus({ preventScroll: true });
      }
    }
    document.addEventListener('pointerdown', outside);
    document.addEventListener('focusin', outside);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('focusin', outside);
      document.removeEventListener('keydown', onKey);
    };
  }, [songPanel, partOpen, settingsOpen]);

  // Apply playback rate & volume boost levels
  useEffect(() => {
    if (audio.current) {
      audio.current.playbackRate = rate;
      if ('preservesPitch' in audio.current) audio.current.preservesPitch = true;
    }
    if (mixAudio.current && fullMixTrack) {
      const [mixTempo] = trackTiming(fullMixTrack);
      mixAudio.current.playbackRate = Math.min(2, Math.max(0.25, rate * (trackTempo / mixTempo)));
      mixAudio.current.preservesPitch = true;
    }
    if (usesPiano) return;
    if (!boostPipeline.current) boostPipeline.current = createAudioBoostPipeline();
    if (!corsDisabled && element.current && (volumeBoost > 100 || effectiveAudioMode === 'blend')) {
      boostPipeline.current.ensureAttached(element.current, mixAudio.current, volumeBoost, blendLevel, effectiveAudioMode === 'blend');
    } else {
      boostPipeline.current.updateLevels(element.current, mixAudio.current, volumeBoost, blendLevel, effectiveAudioMode === 'blend');
    }
  }, [rate, track, trackTempo, fullMixTrack, blendLevel, trackTiming, volumeBoost, effectiveAudioMode, corsDisabled, usesPiano]);

  useEffect(() => {
    const persist = () => saveSettingAccount('time:' + song.id, lastPosition.current);
    const persistWhenHidden = () => { if (document.hidden) persist(); };
    const interval = window.setInterval(persist, 1500);
    document.addEventListener('visibilitychange', persistWhenHidden);
    window.addEventListener('pagehide', persist);
    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', persistWhenHidden);
      window.removeEventListener('pagehide', persist);
      persist();
    };
  }, [song.id, saveSettingAccount]);

  // Collect active rehearsal time while audio plays or silent auto-scroll runs
  useEffect(() => {
    if (!isMoving || !memberInfo?.token) return;
    let lastTick = Date.now();
    const activeMode: 'audio' | 'scroll' = playing && musicOn ? 'audio' : 'scroll';
    const partName = formatPartLabel(usesPiano ? pianoFocus : partTrack?.label);
    const memberName = memberInfo.name;

    const flushElapsed = () => {
      const now = Date.now();
      const secs = Math.floor((now - lastTick) / 1000);
      if (secs >= 2) {
        lastTick = now;
        recordPersonalUsage(song.id, Math.min(60, secs), activeMode, partName, false, memberName, readSettingAccount, saveSettingAccount);
      }
    };

    const timerId = window.setInterval(flushElapsed, 15000);
    return () => {
      window.clearInterval(timerId);
      flushElapsed();
    };
  }, [isMoving, playing, musicOn, song.id, partTrack?.label, usesPiano, pianoFocus, memberInfo?.token, memberInfo?.name, readSettingAccount, saveSettingAccount]);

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
    if (!primary || primary.readyState < 1) return;
    const targetMix = toTrack(toScore(primary.currentTime), fullMixTrack);
    if (second.readyState >= 1 && Number.isFinite(second.duration)) {
      second.currentTime = cap(targetMix, second.duration);
    }
    if (!primary.paused) second.play().catch(() => {});
  }, [effectiveAudioMode, fullMixTrack, toScore, toTrack]);

  function getSound() {
    if (!window.AudioContext) return undefined;
    try {
      if (!sound.current || sound.current.state === 'closed') {
        // Larger hardware buffers ride out a busy phone. Notes are placed on
        // this context's clock, so the extra latency never affects timing.
        sound.current = new AudioContext({ latencyHint: 'playback' });
        // Without this, an iPhone's silent switch also silences the piano.
        const session = (navigator as Navigator & { audioSession?: { type: string } }).audioSession;
        if (session) session.type = 'playback';
      }
      const context = sound.current;
      if (context.state !== 'running') void context.resume().catch(() => {});
      return context;
    } catch { return undefined; }
  }

  function updateTime(value: number) {
    setTime(value);
    lastPosition.current = toScore(value);
  }

  function seek(value: number) {
    const player = audio.current;
    const maxLen = player && Number.isFinite(player.duration) ? player.duration : duration || Infinity;
    const next = cap(value, maxLen);
    if (player && Number.isFinite(player.duration) && !silentPlaying) {
      player.currentTime = next;
    }
    if (silentPlaying && audio.current?.paused) silentPositionPending.current = true;
    resume.current = toScore(next);
    updateTime(next);
    if (effectiveAudioMode === 'blend' && mixAudio.current && fullMixTrack && mixAudio.current.readyState >= 1) {
      mixAudio.current.currentTime = cap(toTrack(toScore(next), fullMixTrack), mixAudio.current.duration);
    }
  }

  // Changes made in the same tap as Play have not reached the effects yet.
  function startPiano(player: PianoEngine, count?: CountIn) {
    const context = getSound();
    if (!context) {
      setError('Piano playback couldn’t start. Try another browser or choose Recordings in the mixer.');
      return;
    }
    const { a, b, enabled } = loopRef.current;
    const current = runRef.current;
    player.connect(context);
    player.setLoop(enabled && a !== null && b !== null ? { a, b } : undefined);
    player.playbackRate = current?.speed ?? requestedRate;
    player.setLevels(levelsFor(current), volumeBoost);
    player.play({ countIn: count }).catch(() => {
      counting.current = false;
      setCountdown(undefined);
      setPlaying(false);
      setError('Playback didn’t start. Tap play to retry.');
    });
  }

  function play() {
    if (originalDialog.current?.open) return;
    if (!canPlayAudio) {
      if (duration) setSilentPlaying(true);
      return;
    }
    if (silentPositionPending.current) {
      const target = toTrack(lastPosition.current);
      if (audio.current && Number.isFinite(audio.current.duration)) {
        audio.current.currentTime = cap(target, audio.current.duration);
      }
      silentPositionPending.current = false;
    }
    setError('');
    setSilentPlaying(false);
    setFollow(true);
    if (engine) {
      startPiano(engine);
      return;
    }
    if (metronomeOn) getSound();
    if (!boostPipeline.current) boostPipeline.current = createAudioBoostPipeline();
    if (!corsDisabled && element.current && (volumeBoost > 100 || effectiveAudioMode === 'blend')) {
      boostPipeline.current.ensureAttached(element.current, mixAudio.current, volumeBoost, blendLevel, effectiveAudioMode === 'blend');
    }
    boostPipeline.current.resumeContext();
    element.current?.play().then(() => {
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
    if (counting.current) {
      counting.current = false;
      audio.current?.pause();
    }
    for (const click of clicks.current) {
      try { click.stop(); } catch { /* Click already finished. */ }
    }
    clicks.current = [];
    window.clearInterval(timer.current);
    timer.current = undefined;
    setCountdown(undefined);
  }

  function pausePracticeForOriginal() {
    stopCount();
    resumePlaying.current = false;
    audio.current?.pause();
    mixAudio.current?.pause();
    setSilentPlaying(false);
    setPartOpen(false);
  }

  function openOriginalRecording(videoId: string) {
    pausePracticeForOriginal();
    setOriginalVideoId(videoId);
    originalDialog.current?.showModal();
  }

  function startCount(from: number, mode: 'audio' | 'silent' = 'audio', speed = rate) {
    const context = getSound();
    const countTempo = chart ? tempoAt(chart, measureAt(chart.times, from + 0.008)) : 120;
    const interval = 60000 / (countTempo * speed * trackTempo);
    // Count one bar in the meter that is about to be sung.
    const bar = chart ? beatsInMeasure(chart, measureAt(chart.times, from + 0.008)) : 4;
    const total = bar < 3 ? 4 : bar;
    let beats = total;
    setCountdown(beats);
    if (mode === 'audio' && engine) {
      counting.current = true;
      startPiano(engine, { beats: total, interval: interval / 1000 });
      return;
    }
    if (context) {
      for (let i = 0; i < total; i++) {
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
      else {
        stopCount();
        if (mode === 'silent') setSilentPlaying(true);
        else play();
      }
    }, interval);
  }

  function prepareCountInStart(rawFrom: number): number {
    let from = rawFrom;
    if (chart) {
      const m = measureAt(chart.times, from + 0.008);
      from = chart.times[m - 1] ?? 0;
    }
    if (loop.enabled && loop.a !== null && loop.b !== null && (from < loop.a || from >= loop.b)) {
      from = loop.a;
    }
    seek(toTrack(from));
    return from;
  }

  function startSilentPlayback() {
    audio.current?.pause();
    mixAudio.current?.pause();
    setPlaying(false);
    setFollow(true);
    let from = lastPosition.current;
    const end = chart?.times.at(-1) ?? toScore(duration);
    if (end > 0 && from >= end - 0.01) {
      from = 0;
      seek(toTrack(0));
    }
    if (loop.enabled && loop.a !== null && loop.b !== null && (from < loop.a || from >= loop.b)) {
      from = loop.a;
      seek(toTrack(from));
    }
    if (run?.plan.countIn ?? countIn) {
      const startAt = prepareCountInStart(from);
      startCount(startAt, 'silent');
    } else {
      setSilentPlaying(true);
    }
  }

  function togglePlay() {
    if (wantsPlay) { setWantsPlay(false); return; }
    if (countdown !== undefined) { stopCount(); return; }
    if (pianoPending && pianoPreference) {
      // Unlock audio during the tap, then start as soon as the piano is ready.
      getSound();
      setWantsPlay(true);
      return;
    }
    playOrPause();
  }

  function playOrPause() {
    if (silentPlaying) {
      setSilentPlaying(false);
      return;
    }
    if (!musicOn && !engine) {
      if (!duration && !canPlayAudio) return;
      startSilentPlayback();
      return;
    }
    if (audio.current?.paused) {
      let from = lastPosition.current;
      if (silentPositionPending.current && duration && toTrack(from) >= duration - 0.3) { from = 0; seek(0); }
      if (audio.current.ended && !silentPositionPending.current) { from = 0; seek(0); }
      if (loop.enabled && loop.a !== null && loop.b !== null && (from < loop.a || from >= loop.b)) {
        from = loop.a;
        seek(toTrack(from));
      }
      if (run?.plan.countIn ?? countIn) {
        const startAt = prepareCountInStart(from);
        startCount(startAt, 'audio');
      } else {
        play();
      }
    } else {
      audio.current?.pause();
      mixAudio.current?.pause();
    }
  }

  const togglePlayRef = useRef(togglePlay);
  togglePlayRef.current = togglePlay;
  const playRef = useRef(playOrPause);
  playRef.current = playOrPause;

  function toggleMusicOn() {
    if (!canPlayAudio) return;
    const nextMusic = !musicOn;
    stopCount();
    setMusicOn(nextMusic);
    saveSettingAccount('music-on', nextMusic);

    if (!nextMusic) {
      // Switching music OFF also switches off count-in and metronome unless turned back on afterwards
      setCountIn(false);
      setMetronomeOn(false);
      saveSettingAccount('count-in', false);
      saveSettingAccount('metronome', false);
      // The piano keeps its place while muted. A recording hands over to
      // the silent clock.
      if (playing && !engine) {
        audio.current?.pause();
        mixAudio.current?.pause();
        setPlaying(false);
        setSilentPlaying(true);
      }
    } else if (silentPlaying) {
      setSilentPlaying(false);
      play();
    }
  }

  // Audio events, the animation clock and the silent reader must agree on
  // which pass is next, even when two callbacks fire before React repaints.
  const completePass = useCallback(() => {
    const current = runRef.current;
    if (!current) return true;
    const next = nextPass(current);
    updateRun(next);
    if (next) return true;
    resumePlaying.current = false;
    audio.current?.pause();
    mixAudio.current?.pause();
    setPlaying(false);
    setSilentPlaying(false);
    const { a, b } = loopRef.current;
    loopRef.current = { a, b, enabled: false };
    setLoop(loopRef.current);
    if (a !== null && b !== null) setCompleted({ plan: current.plan, a, b });
    return false;
  }, [updateRun]);

  useEffect(() => {
    if (loop.enabled || loop.a === null || isMoving) setCompleted(undefined);
  }, [loop.enabled, loop.a, isMoving]);

  // Tempo-accurate silent Auto-Scroll when Music is turned off
  useEffect(() => {
    if (!silentPlaying) return;
    let lastPaint = -Infinity;
    const totalScoreEnd = chart?.times.at(-1) ?? (duration > 0 ? toScore(duration) : 180);
    let lastTs: number | undefined;
    let frame = 0;

    const step = (now: number) => {
      const dt = lastTs === undefined ? 0 : Math.min(0.5, (now - lastTs) / 1000);
      lastTs = now;
      // The score is the clock while silent. Re-read it after every scrub,
      // bookmark jump or director cue, without constantly seeking paused audio.
      let currentScore = lastPosition.current + dt * rate * trackTempo;
      const { a, b, enabled } = loopRef.current;
      const wrapped = enabled && a !== null && b !== null && currentScore >= b;
      if (wrapped) {
        currentScore = a;
          }
      currentScore = Math.min(currentScore, totalScoreEnd);
      resume.current = lastPosition.current = currentScore;
      silentPositionPending.current = true;
      const ended = currentScore >= totalScoreEnd;
      if (ended || wrapped || now - lastPaint >= 75) {
        setTime(toTrack(currentScore));
        lastPaint = now;
      }
      if (wrapped && !completePass()) return;
      if (ended) {
        setSilentPlaying(false);
        return;
      }
      frame = requestAnimationFrame(step);
    };

    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [silentPlaying, chart, duration, rate, trackTempo, toScore, toTrack, completePass]);

  // The piano schedules its own clicks. Recordings and silent scrolling keep
  // other clocks, so their clicks are placed slightly ahead of them.
  useEffect(() => {
    if (!metronomeOn || !beats.length || !(silentPlaying || (playing && !engine))) return;
    const context = getSound();
    if (!context) return;
    return followWithClicks(context, beats, () => {
      const { b, enabled } = loopRef.current;
      const until = enabled && b !== null ? b : undefined;
      if (silentPlaying) return { time: lastPosition.current, rate: rate * trackTempo, until };
      const player = element.current;
      if (!player || player.paused || player.seeking || player.readyState < 3) return undefined;
      return { time: toScore(player.currentTime), rate: rate * trackTempo, until };
    });
  }, [metronomeOn, beats, silentPlaying, playing, engine, rate, trackTempo, toScore]);

  // Watch loop ends and keep a blended backing track with the part.
  useEffect(() => {
    if (!playing || engine || !(loop.enabled || effectiveAudioMode === 'blend')) return;
    let frame: number;
    const watch = () => {
      checkLoop();
      const primary = element.current;
      const second = mixAudio.current;
      if (primary && !primary.paused && currentTrack.current.key === track.key && effectiveAudioMode === 'blend' &&
        second && fullMixTrack && second.readyState >= 1 && Number.isFinite(second.duration)) {
        const [mixTempo] = trackTiming(fullMixTrack);
        const base = Math.min(2, Math.max(0.25, rate * (trackTempo / mixTempo)));
        const drift = second.currentTime - cap(toTrack(toScore(primary.currentTime), fullMixTrack), second.duration);
        // Seeking to correct a small drift makes an audible gap. Lean on the
        // speed instead and jump only when the tracks are truly apart.
        if (Math.abs(drift) > 0.25) second.currentTime -= drift;
        else {
          const next = Math.abs(drift) < 0.012 ? base : base * (1 - Math.max(-0.04, Math.min(0.04, drift)));
          if (Math.abs(second.playbackRate - next) > 0.004 || next === base) second.playbackRate = next;
        }
        if (second.paused && second.readyState >= 2) second.play().catch(() => {});
      }
      frame = requestAnimationFrame(watch);
    };
    frame = requestAnimationFrame(watch);
    return () => cancelAnimationFrame(frame);
  }, [playing, engine, loop.enabled, effectiveAudioMode, fullMixTrack, track.key, toScore, toTrack, trackTiming, rate, trackTempo]);

  // The engine plans each loop turn early, so the next pass's speed and mix
  // begin exactly on the downbeat instead of after a render.
  const pianoEvents = useRef<Partial<Record<PianoEvent['type'], (value?: number) => void>>>({});
  const planTurn = useRef<NonNullable<PianoEngine['planTurn']>>(() => ({}));
  planTurn.current = ahead => {
    let next = runRef.current;
    if (!next) return {};
    for (let i = 0; next && i <= ahead; i++) next = nextPass(next);
    return next ? { rate: next.speed, levels: levelsFor(next) } : { stop: true };
  };
  pianoEvents.current = {
    count: value => setCountdown(value),
    play: () => {
      counting.current = false;
      setCountdown(undefined);
      setPlaying(true);
      setSilentPlaying(false);
    },
    pause: () => {
      counting.current = false;
      setCountdown(undefined);
      setPlaying(false);
    },
    timeupdate: () => tick(),
    wrap: () => {
      const { a } = loopRef.current;
      if (a !== null) {
        lastPosition.current = resume.current = a;
        setTime(a);
      }
      completePass();
    },
    ended: () => { lastPosition.current = 0; askReady(); },
  };
  useEffect(() => {
    if (!engine) return;
    const forward = (event: Event) => {
      const { type, value } = (event as CustomEvent<PianoEvent>).detail;
      pianoEvents.current[type]?.(value);
    };
    engine.addEventListener('piano', forward);
    engine.planTurn = ahead => planTurn.current(ahead);
    loaded();
    return () => {
      engine.removeEventListener('piano', forward);
      engine.pause();
      counting.current = false;
      setCountdown(undefined);
      setPlaying(false);
    };
  }, [engine]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!wantsPlay) return;
    if (engine) {
      setWantsPlay(false);
      playRef.current();
    } else if (pianoFailed) {
      setWantsPlay(false);
      setNotice('The piano couldn’t load.');
    }
  }, [wantsPlay, engine, pianoFailed]);

  const [ready, showReady] = useState(() => readyLevel(readSettingAccount<unknown>(readyKey(song.id), 0)));
  const [askingReady, setAskingReady] = useState(false);
  const askedReady = useRef(false);
  function askReady() {
    if (!memberInfo || askedReady.current || ready > 1) return;
    askedReady.current = true;
    setAskingReady(true);
  }
  function setReady(level: number) {
    const next = readyLevel(ready === level && !askingReady ? 0 : level);
    showReady(next);
    saveSettingAccount(readyKey(song.id), next);
    setAskingReady(false);
  }
  const readyChoices = <div className="vu-ready-choices" role="group" aria-label="How well do you know it?">
    {readyLevels.map(item => <button key={item.value} type="button" aria-pressed={ready === item.value}
      onClick={() => setReady(item.value)}>{item.label}</button>)}
  </div>;

  function givePitch() {
    const player = piano?.engine;
    const context = getSound();
    if (!player || !context) return;
    player.connect(context);
    const notes = player.entrance(lastPosition.current, isolatedPart);
    const pitches = [...new Set(notes.map(note => note.pitch))];
    if (!pitches.length) return;
    player.sound(pitches);
    setPitchLabel(pitches.map(noteName).join('  '));
  }
  useEffect(() => {
    if (!pitchLabel) return;
    const timeout = window.setTimeout(() => setPitchLabel(''), 2600);
    return () => window.clearTimeout(timeout);
  }, [pitchLabel]);

  // Phones dim within seconds of the last touch, which is mid-phrase. Hold the
  // screen on for the whole time the score is on the stand.
  useEffect(() => {
    if ((!isMoving && !fullscreen) || !('wakeLock' in navigator)) return;
    let lock: WakeLockSentinel | undefined;
    let active = true;
    const hold = () => {
      if (document.hidden) return;
      navigator.wakeLock.request('screen').then(value => {
        if (active) lock = value;
        else void value.release();
      }).catch(() => {});
    };
    hold();
    document.addEventListener('visibilitychange', hold);
    return () => {
      active = false;
      document.removeEventListener('visibilitychange', hold);
      void lock?.release().catch(() => {});
    };
  }, [isMoving, fullscreen]);

  // Headset buttons and the lock screen.
  useEffect(() => {
    if (!('mediaSession' in navigator) || !window.MediaMetadata) return;
    navigator.mediaSession.metadata = new MediaMetadata({ title: song.title, artist: 'Vocal U' });
    const actions: [MediaSessionAction, () => void][] = [
      ['play', () => togglePlayRef.current()], ['pause', () => togglePlayRef.current()],
    ];
    for (const [name, run] of actions) { try { navigator.mediaSession.setActionHandler(name, run); } catch { /* Unsupported. */ } }
    return () => {
      for (const [name] of actions) { try { navigator.mediaSession.setActionHandler(name, null); } catch { /* Unsupported. */ } }
    };
  }, [song.title]);

  const readClock = useCallback(() => silentPlaying || !audio.current ? lastPosition.current : toScore(audio.current.currentTime),
    [silentPlaying, toScore]);

  function selectDrill(next: typeof drill) {
    if (run?.plan.alternate) updateRun({ ...run, plan: { ...run.plan, alternate: false } });
    setDrill(next);
  }

  function switchSource(usePiano: boolean) {
    if (usePiano === pianoPreference && usePiano === usesPiano) return;
    stopCount();
    updateRun(null);
    setCompleted(undefined);
    // Carry on from the same bar once the other source is ready.
    resumePlaying.current = playing;
    audio.current?.pause();
    mixAudio.current?.pause();
    setDrill('mix');
    setPianoPreference(usePiano);
    saveSettingAccount('piano-preference', usePiano);
    if (usePiano && hasRecording && (partTrack.variant || partTrack.tempo !== 1)) {
      const next = regular.find(file => file.label === pianoFocus) ?? regular[0];
      if (next) setPartTrack(next);
    }
    if (!usePiano) {
      const next = regular.find(file => formatPartLabel(file.label) === formatPartLabel(pianoFocus));
      if (next && usesPiano) setPartTrack(next);
    }
    setPianoOn(usePiano && Boolean(piano));
  }

  function switchAudioTrack(nextTrack: MusicFile, nextMode: AudioFocusMode, collapseMenu: boolean) {
    if (collapseMenu) setPartOpen(false);
    if (scoreSource && pianoPreference && !usesPiano && hasRecording) {
      setPianoPreference(false);
      saveSettingAccount('piano-preference', false);
    }
    if (usesPiano) {
      if (nextTrack.variant || nextTrack.tempo !== 1) {
        audio.current?.pause();
        setPianoOn(false);
        setPianoPreference(false);
        saveSettingAccount('piano-preference', false);
      } else {
        setDrill('mix');
        setPianoFocus(nextTrack.label);
        rememberPart(formatPartLabel(nextTrack.label));
        return;
      }
    }
    if (nextTrack.key === track.key && nextMode === effectiveAudioMode) {
      if (!isFullLabel(nextTrack.label) && partNames.includes(nextTrack.label)) rememberPart(nextTrack.label);
      else if (isFullLabel(nextTrack.label)) rememberPart('Full');
      return;
    }
    stopCount();
    const player = audio.current;
    const previous = currentTrack.current;
    const nextFile = nextMode === 'full' && fullMixTrack ? fullMixTrack : nextTrack;
    if (nextFile.key !== previous.key) {
      setCompleted(undefined);
      resume.current = !silentPositionPending.current && player && player.readyState >= 1 ? toScore(player.currentTime, previous) : lastPosition.current;
      if (previous.variant || nextFile.variant) {
        updateRun(null);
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
    if (!nextTrack.variant && nextTrack.tempo === 1) setPianoFocus(nextTrack.label);
    setAudioMode(nextMode);
    saveSettingAccount('audio-mode', nextMode);
    if (isFullLabel(nextTrack.label) || partNames.includes(nextTrack.label)) {
      rememberPart(formatPartLabel(nextTrack.label));
    }
  }

  function loaded() {
    const player = audio.current;
    if (!player || !Number.isFinite(player.duration)) return;
    setDuration(player.duration);
    setReferenceDuration(prior => prior || player.duration * track.tempo);
    setError('');
    player.playbackRate = rate;
    if (silentPlaying) return;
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
    const player = element.current;
    if (engine) return;
    const { a, b, enabled } = loopRef.current;
    if (player && !player.paused && enabled && a !== null && b !== null && toScore(player.currentTime) >= b) {
      const target = toTrack(a);
      player.currentTime = target;
      lastPosition.current = resume.current = a;
      setTime(target);
        completePass();
      if (effectiveAudioMode === 'blend' && mixAudio.current && fullMixTrack && mixAudio.current.readyState >= 1) {
        mixAudio.current.currentTime = cap(toTrack(a, fullMixTrack), mixAudio.current.duration);
      }
    }
  }

  function tick() {
    const player = audio.current;
    if (silentPositionPending.current || silentPlaying || !player || player.readyState < 1 || currentTrack.current.key !== track.key) return;
    checkLoop();
    updateTime(player.currentTime);
  }

  function seekScore(seconds: number) {
    stopCount();
    if (loop.enabled && loop.a !== null && loop.b !== null && (seconds < loop.a || seconds >= loop.b)) {
      updateRun(null);
      loopRef.current = { ...loop, enabled: false };
      setLoop(loopRef.current);
    }
    seek(toTrack(seconds));
  }

  function jumpToTrackTime(seconds: number) {
    seekScore(toScore(cap(seconds, duration)));
  }

  function seekMeasure(number: number) {
    if (chart && number >= 1 && number <= totalMeasures) seekScore(chart.times[number - 1]);
  }

  function practiceRange(start: number, end: number) {
    if (end <= start) return;
    stopCount();
    updateRun(null);
    setPendingLoopMeasure(null);
    setTargetRange(undefined);
    loopRef.current = { a: start, b: end, enabled: true };
    setLoop(loopRef.current);
    setFollow(true);
    seek(toTrack(start));
  }

  function startTraining(plan: LoopPlan, from: number, to: number) {
    resumePlaying.current = false;
    audio.current?.pause();
    mixAudio.current?.pause();
    setSilentPlaying(false);
    setNotice('');
    setCompleted(undefined);
    practiceRange(from, to);
    updateRun({ plan, pass: 1, speed: plan.speed });
    const audible = musicOn || Boolean(engine);
    if (plan.countIn) startCount(from, audible ? 'audio' : 'silent', plan.speed);
    else if (audible) play();
    else setSilentPlaying(true);
  }

  function loopMeasureSpan(start: number, end: number) {
    if (!chart) return;
    const safeStart = Math.max(1, Math.min(start, totalMeasures));
    const safeEnd = Math.max(safeStart, Math.min(end, totalMeasures));
    setPendingLoopMeasure(null);
    practiceRange(...getLoopRange(chart, safeStart, safeEnd));
  }

  function startLoopFromMeasure(start: number) {
    if (!chart || start < 1 || start > totalMeasures) return;
    stopCount();
    updateRun(null);
    setPendingLoopMeasure(start);
    const next = { a: chart.times[start - 1], b: null, enabled: false };
    loopRef.current = next;
    setLoop(next);
  }

  function completeLoopAtMeasure(endMeasure: number): boolean {
    if (pendingLoopMeasure === null || !chart) return false;
    const start = Math.min(pendingLoopMeasure, endMeasure);
    const end = Math.max(pendingLoopMeasure, endMeasure);
    loopMeasureSpan(start, end);
    return true;
  }

  function cancelPendingLoop() {
    stopCount();
    updateRun(null);
    setTargetRange(undefined);
    setPendingLoopMeasure(null);
    loopRef.current = emptyLoop;
    setLoop(emptyLoop);
  }

  // MD Data Persistence + Broadcast
  const updateMdData = useCallback((updater: (prev: SongMdData) => SongMdData) => {
    setMdData(prev => {
      const next: SongMdData = {
        ...updater(prev),
        updatedBy: memberInfo?.name,
        updatedAt: Date.now(),
      };
      saveLocalMdData(song.id, next);
      if (activeDirectorMode) {
        saveSettingAccount('sync:' + song.id, next);
        if (memberInfo?.token) {
          void readHubMdSong(memberInfo.token, 'saveSong', song.id, next as unknown as Record<string, unknown>)
            .catch(() => setNotice('Your edit is saved locally. The group copy could not be updated.'));
        }
      }
      if (broadcasting && realtimeChannel.current) {
        void realtimeChannel.current.send({
          type: 'broadcast',
          event: 'md-song-data',
          payload: { songId: song.id, data: next },
        });
      }
      return next;
    });
  }, [song.id, memberInfo?.name, memberInfo?.token, activeDirectorMode, saveSettingAccount, broadcasting]);

  function handleSetMdMark(targetMeasure: number, kind: DynamicKind, label: string, note?: string) {
    updateMdData(prev => ({
      ...prev,
      marks: [
        ...prev.marks.filter(m => m.measure !== targetMeasure),
        {
          id: `${targetMeasure}-${Date.now()}`,
          measure: targetMeasure,
          kind,
          label,
          note: note?.trim() || undefined,
          author: memberInfo?.name,
          updatedAt: Date.now(),
        },
      ].sort((a, b) => a.measure - b.measure),
    }));
  }

  function handleRemoveMdMark(targetMeasure: number) {
    updateMdData(prev => ({
      ...prev,
      marks: prev.marks.filter(m => m.measure !== targetMeasure),
    }));
  }

  function handleNudgeMeasureTime(targetMeasure: number, deltaSeconds: number) {
    if (!chart || targetMeasure < 2 || targetMeasure > totalMeasures) return;
    const currentVal = chart.times[targetMeasure - 1];
    const minVal = chart.times[targetMeasure - 2] + 0.25;
    const maxVal = targetMeasure < totalMeasures ? chart.times[targetMeasure] - 0.25 : currentVal + 5;
    const nextVal = Math.round(Math.min(maxVal, Math.max(minVal, currentVal + deltaSeconds)) * 100) / 100;
    updateMdData(prev => ({
      ...prev,
      cueOverrides: { ...prev.cueOverrides, [targetMeasure]: nextVal },
    }));
  }

  function handleSaveSongNote(note: string) {
    updateMdData(prev => ({ ...prev, songNote: note }));
  }

  function handleAddRecap(text: string) {
    const entry: MdRecapEntry = {
      id: `${Date.now()}`,
      text,
      author: memberInfo?.name ?? 'Director',
      createdAt: new Date().toISOString(),
    };
    updateMdData(prev => ({ ...prev, recaps: [entry, ...prev.recaps].slice(0, 12) }));
  }

  function handleRemoveRecap(id: string) {
    updateMdData(prev => ({ ...prev, recaps: prev.recaps.filter(r => r.id !== id) }));
  }

  function handleSendCallout(text: string, kind?: DynamicKind, stampToMeasure?: boolean) {
    if (stampToMeasure && kind && kind !== 'note') {
      const labelMap: Record<DynamicKind, string> = {
        pp: 'pp', p: 'p', mp: 'mp', mf: 'mf', f: 'f', ff: 'ff',
        cresc: '< cresc.', decresc: '> decresc.', fermata: 'hold',
        breath: 'breath ,', cutoff: 'cutoff //', note: 'note',
      };
      handleSetMdMark(measure, kind, labelMap[kind], text);
    } else if (stampToMeasure) {
      handleSetMdMark(measure, 'note', text.slice(0, 22), text);
    }
    const callout: LiveCallout = {
      id: `${Date.now()}`,
      text,
      measure,
      kind,
      author: memberInfo?.name ?? 'Director',
      sentAt: Date.now(),
    };
    setActiveCallout(callout);
    if (realtimeChannel.current) {
      void realtimeChannel.current.send({
        type: 'broadcast',
        event: 'md-callout',
        payload: callout,
      });
    }
  }

  // Clear callout banner cleanly after 6.5s
  useEffect(() => {
    if (!activeCallout) return;
    const t = window.setTimeout(() => setActiveCallout(null), 6500);
    return () => window.clearTimeout(t);
  }, [activeCallout]);

  // Supabase Realtime Live Choir Sync Channel
  const broadcastPacket = useCallback((overrides?: Partial<LiveMdPacket>) => {
    if (!broadcasting || !realtimeChannel.current || !memberInfo) return;
    const packet: LiveMdPacket = {
      songId: song.id,
      songTitle: song.title,
      measure,
      scoreTime: isMoving ? readClock() : lastPosition.current,
      playing: playing && musicOn,
      autoScrolling: silentPlaying || (playing && !musicOn),
      rate,
      loop,
      leaderName: memberInfo.name,
      leaderRole: memberInfo.roleTitle || 'Music Director',
      sentAt: Date.now(),
      ...overrides,
    };
    void realtimeChannel.current.send({ type: 'broadcast', event: 'md-sync', payload: packet });
  }, [broadcasting, memberInfo, song.id, song.title, measure, playing, musicOn, silentPlaying, isMoving, readClock, rate, loop]);

  // The channel survives track changes. Route incoming cues through the latest
  // render so sync sees current timing, loop, mixer and silent playback state.
  function applyRemoteCue(payload: LiveMdPacket) {
    if (!payload || typeof payload.songId !== 'string' || typeof payload.leaderName !== 'string' ||
        typeof payload.leaderRole !== 'string' || typeof payload.playing !== 'boolean' ||
        typeof payload.autoScrolling !== 'boolean' || !Number.isFinite(payload.sentAt) ||
        !Number.isFinite(payload.scoreTime) || payload.scoreTime < 0 ||
        !Number.isFinite(payload.rate) || payload.rate < .25 || payload.rate > 2 ||
        !payload.loop || typeof payload.loop.enabled !== 'boolean') return;
    const { a, b, enabled } = payload.loop;
    if ((a !== null && (!Number.isFinite(a) || a < 0)) ||
        (b !== null && (!Number.isFinite(b) || a === null || b <= a)) ||
        (enabled && (a === null || b === null))) return;
    const knownSong = payload.songId === song.id || allSongs.some(item => item.id === payload.songId);
    if (!knownSong) return;
    setLiveLeader({ name: payload.leaderName, role: payload.leaderRole, songId: payload.songId, measure: payload.measure });
    if (!syncWithMd || broadcasting || originalDialog.current?.open) return;
    if (payload.songId !== song.id) {
      onSelectSong?.(payload.songId);
      return;
    }
    if (timer.current !== undefined) stopCount();
    if (runRef.current) updateRun(null);
    setTrainer(undefined);
    if (payload.rate !== requestedRate) setRate(payload.rate);
    const prior = loopRef.current;
    if (prior.a !== a || prior.b !== b || prior.enabled !== enabled) {
      loopRef.current = { a, b, enabled };
      setLoop(loopRef.current);
      setPendingLoopMeasure(null);
    }
    const lag = Math.max(0, Math.min(1.5, (Date.now() - payload.sentAt) / 1000));
    const moving = payload.playing || payload.autoScrolling;
    let target = payload.scoreTime + (moving ? lag * payload.rate : 0);
    if (enabled && a !== null && b !== null && target >= b) target = a + (target - a) % (b - a);
    const here = isMoving ? readClock() : lastPosition.current;
    if (Math.abs(here - target) > (moving ? .25 : .02)) seek(toTrack(target));
    const audible = payload.playing && !payload.autoScrolling && canPlayAudio && musicEnabled;
    const scrollOnly = moving && !audible;
    if (scrollOnly !== silentPlaying) {
      if (scrollOnly) setFollow(true);
      setSilentPlaying(scrollOnly);
    }
    if (audible && audio.current?.paused) {
      play();
    } else if (!audible && !audio.current?.paused) {
      audio.current?.pause();
      mixAudio.current?.pause();
    }
  }

  const refsForRealtime = useRef({
    broadcasting,
    applyRemoteCue,
    songId: song.id,
    mdData,
    broadcastPacket,
  });
  refsForRealtime.current = { broadcasting, applyRemoteCue, songId: song.id, mdData, broadcastPacket };

  // Let the first score and audio requests get ahead of presence. Directors
  // and members who already opted into live sync connect immediately.
  const [presenceReady, setPresenceReady] = useState(() => Boolean(syncWithMd || activeDirectorMode));
  useEffect(() => {
    if (presenceReady || !memberInfo?.id) return;
    if (syncWithMd || activeDirectorMode || broadcasting) {
      setPresenceReady(true);
      return;
    }
    const delay = window.setTimeout(() => setPresenceReady(true), 1000);
    return () => window.clearTimeout(delay);
  }, [presenceReady, memberInfo?.id, syncWithMd, activeDirectorMode, broadcasting]);

  useEffect(() => {
    if (!memberInfo?.id || !presenceReady) return;
    let active = true;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let channelRef: any;
    let clientRef: Awaited<ReturnType<typeof loadSupabase>> | undefined;

    void loadSupabase().then(client => {
      if (!active) return;
      clientRef = client;
      const channel = client.channel('vu-rehearsal-room', {
        config: { broadcast: { self: false }, presence: { key: memberInfo.id } },
      });
      channelRef = channel;
      realtimeChannel.current = channel;

      const updatePresence = () => {
        const state = channel.presenceState() as Record<string, Array<{ name?: string; role?: string; broadcasting?: boolean; songId?: string }>>;
        let listeners = 0;
        let leader: { name: string; role: string; songId?: string } | null = null;
        for (const entries of Object.values(state)) {
          for (const item of entries) {
            if (item.broadcasting === true) {
              leader = {
                name: typeof item.name === 'string' && item.name ? item.name : 'Director',
                role: typeof item.role === 'string' && item.role ? item.role : 'Music Director',
                songId: typeof item.songId === 'string' ? item.songId : undefined,
              };
            } else {
              listeners++;
            }
          }
        }
        setListenerCount(listeners);
        setLiveLeader(leader);
      };

      channel
        .on('presence', { event: 'sync' }, updatePresence)
        .on('broadcast', { event: 'md-request' }, () => {
          const cur = refsForRealtime.current;
          if (!cur.broadcasting) return;
          cur.broadcastPacket();
          void channel.send({ type: 'broadcast', event: 'md-song-data', payload: { songId: cur.songId, data: cur.mdData } });
        })
        .on('broadcast', { event: 'md-stop' }, () => {
          setLiveLeader(null);
        })
        .on('broadcast', { event: 'md-callout' }, ({ payload }: { payload: LiveCallout }) => {
          if (active && payload && typeof payload.text === 'string' && typeof payload.author === 'string' &&
              (payload.measure === undefined || Number.isInteger(payload.measure))) setActiveCallout(payload);
        })
        .on('broadcast', { event: 'md-song-data' }, ({ payload }: { payload: { songId: string; data: SongMdData } }) => {
          if (!active || !payload || payload.songId !== refsForRealtime.current.songId) return;
          const clean = normalizeMdSongData(payload.data);
          if (clean.updatedAt > refsForRealtime.current.mdData.updatedAt) {
            setMdData(clean);
          }
        })
        .on('broadcast', { event: 'md-sync' }, ({ payload }: { payload: LiveMdPacket }) => {
          if (active) refsForRealtime.current.applyRemoteCue(payload);
        })
        .subscribe(async status => {
          if (active && status === 'SUBSCRIBED') {
            await channel.track({
              name: memberInfo.name,
              role: memberInfo.roleTitle || 'Member',
              broadcasting: refsForRealtime.current.broadcasting,
              songId: refsForRealtime.current.songId,
            });
            void channel.send({ type: 'broadcast', event: 'md-request', payload: { songId: refsForRealtime.current.songId } });
          }
        });
    }).catch(() => {});

    return () => {
      active = false;
      realtimeChannel.current = null;
      if (channelRef && clientRef) void clientRef.removeChannel(channelRef);
    };
  }, [memberInfo?.id, presenceReady]); // eslint-disable-line react-hooks/exhaustive-deps

  // Presence is identity, not a playback clock. Only the leader sends measure changes.
  useEffect(() => {
    const channel = realtimeChannel.current;
    if (!channel || !memberInfo?.id) return;
    void channel.track({
      name: memberInfo.name,
      role: memberInfo.roleTitle || 'Member',
      broadcasting,
      songId: song.id,
    }).catch(() => {});
  }, [broadcasting, song.id, memberInfo?.id, memberInfo?.name, memberInfo?.roleTitle]);

  // Periodic heartbeat while MD is broadcasting playback / autoscroll
  useEffect(() => {
    if (!broadcasting) return;
    broadcastPacket();
    const id = window.setInterval(() => broadcastPacket(), 1800);
    return () => window.clearInterval(id);
  }, [broadcasting, broadcastPacket]);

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

  const flaggedHere = bookmarks.some(mark => chart ? mark.measure === measure : Math.abs(mark.time - scoreTime) < 0.45);

  function addCurrentBookmark() {
    if (flaggedHere || (!duration && !chart)) return;
    if (chart) {
      toggleMeasureBookmark(measure);
      return;
    }
    const next = [...bookmarks, { time: Math.round(scoreTime * 100) / 100, label: formatTime(scoreTime) }]
      .sort((a, b) => a.time - b.time);
    setBookmarks(next);
    saveSettingAccount('bookmarks:' + song.id, next);
  }

  function editBookmark(cue: PracticeBookmark, note: string) {
    const next = bookmarks.map(item => item.time === cue.time ? { ...item, note: note || undefined } : item);
    setBookmarks(next);
    saveSettingAccount('bookmarks:' + song.id, next);
  }

  function deleteBookmarkAt(targetTime: number) {
    const next = bookmarks.filter(mark => mark.time !== targetTime);
    setBookmarks(next);
    saveSettingAccount('bookmarks:' + song.id, next);
  }

  function markLoopPoint() {
    stopCount();
    updateRun(null);
    setPendingLoopMeasure(null);
    if (loop.a === null || loop.b !== null) setLoop({ a: scoreTime, b: null, enabled: false });
    else if (Math.abs(scoreTime - loop.a) >= 0.4) {
      const a = Math.min(loop.a, scoreTime);
      const b = Math.max(loop.a, scoreTime);
      setLoop({ a, b, enabled: true });
      seek(toTrack(a));
    }
  }

  async function handleToggleRecommended() {
    if (!memberInfo?.token || !activeDirectorMode) return;
    const nextState = !isRecommended;
    setIsRecommended(nextState);
    try {
      await readHubMdSong(memberInfo.token, 'recommend', nextState ? song.id : '', { songTitle: song.title });
    } catch {
      setIsRecommended(!nextState);
      setNotice('Recommendation could not be saved. Try again when connected.');
    }
  }

  const followingLeader = Boolean(liveLeader && syncWithMd && !broadcasting);
  const trainerAvailable = !followingLeader && duration > 0 &&
    (totalMeasures > 0 || (duration >= 0.4 && chartStatus === 'none'));
  useEffect(() => {
    if (!trainerAvailable) setTrainer(undefined);
  }, [trainerAvailable]);

  const trainerRange: [number, number] | undefined = totalMeasures
    ? (loop.enabled && loopMeasures ? loopMeasures : targetRange?.[0] === measure ? targetRange : loopMeasures ?? undefined)
    : (loop.a !== null && loop.b !== null ? [Math.round(toTrack(loop.a) * 10) / 10, Math.floor(toTrack(loop.b) * 10) / 10] : undefined);

    function changeSpeed(speed: number) {
    stopCount();
    const value = Math.max(0.25, Math.min(2, Math.round(speed * 100) / 100));
    if (run) updateRun({ ...run, speed: value, plan: { ...run.plan, speed: value, ramp: false } });
    setRate(value);
    saveSettingAccount('speed', value);
  }

  function openTrainer() {
    if (!trainerAvailable) return;
    setSettingsOpen(false);
    setPartOpen(false);
    setTrainer({});
  }

  const shortcuts = useRef<(event: KeyboardEvent) => void>(() => {});
  shortcuts.current = (event: KeyboardEvent) => {
    const target = event.target as HTMLElement | null;
    if (trainerOpen || settingsOpen || partOpen || songPanel || originalDialog.current?.open ||
      event.altKey || event.metaKey || event.ctrlKey || event.defaultPrevented || event.isComposing ||
      target?.closest('input, textarea, select, [contenteditable], [role=slider], dialog, [role=dialog]')) return;
    if (event.code === 'Space' && target?.closest('button, a, summary, [role=button]')) return;
    const key = event.key.toLowerCase();
    // Bluetooth page-turn pedals send arrow or Page keys.
    if (fullscreen && /^(arrow(left|right|up|down)|page(up|down))$/.test(key)) {
      event.preventDefault();
      turnPage(/right|down/.test(key) ? 1 : -1);
      return;
    }
    if (fullscreen && key === 'escape') { toggleFullscreen(); return; }
    if (key === 'arrowleft' || key === 'arrowright') {
      if (!duration || target?.closest('button, a, summary, [role=button]')) return;
      event.preventDefault();
      jumpToTrackTime(toTrack(lastPosition.current) + (key === 'arrowleft' ? -5 : 5));
      return;
    }
    if (event.repeat) return;
    if (event.code === 'Space' || key === 'k') togglePlay();
    else if (key === 'l') openTrainer();
    else if (key === 'f') toggleFullscreen();
    else if (key === 'm') toggleMusicOn();
    else if (key === 'b') addCurrentBookmark();
    else if (key === 'p' && activeDirectorMode) givePitch();
    else return;
    event.preventDefault();
  };
  useEffect(() => {
    const keyboard = (event: KeyboardEvent) => shortcuts.current(event);
    window.addEventListener('keydown', keyboard);
    return () => window.removeEventListener('keydown', keyboard);
  }, []);
  // Fullscreen is a music stand: only the page, until a tap asks for the controls.
  const standing = fullscreen && !controlsOpen && !partOpen && !songPanel && !settingsOpen && !trainerOpen && !error && !notice;
  const standHint = useStandHint(fullscreen && !controlsOpen);
  useEffect(() => {
    if (!fullscreen || !controlsOpen || !isMoving) return;
    const timer = window.setTimeout(() => setControlsOpen(false), 3000);
    return () => window.clearTimeout(timer);
  }, [fullscreen, controlsOpen, isMoving]);
  // The open controls add room above the page so its first line can still be
  // reached. Move the scroll position by the same amount and nothing jumps.
  const standRoom = useRef(0);
  useLayoutEffect(() => {
    const room = fullscreen && !standing ? 92 : 0;
    const view = stageRef.current && scroller(stageRef.current);
    if (view && fullscreen) view.scrollTop += room - standRoom.current;
    standRoom.current = room;
  }, [fullscreen, standing]);
  function turnPage(step: 1 | -1) {
    if (!stageRef.current) return;
    setFollow(false);
    turnScore(stageRef.current, step, view === 'sheet' && !useSvgPartSheet && displayScore ? chart?.systems : undefined);
  }
  // While standing, the page is one big control. Measures stay put until the
  // controls are open, so a page turn can't move the playback position.
  function standPointer(event: SyntheticEvent) {
    if (standing && standSurface(event.target)) event.stopPropagation();
  }
  function standTap(event: ReactMouseEvent) {
    const page = standing && standSurface(event.target);
    if (!page) return;
    event.preventDefault();
    event.stopPropagation();
    const box = page.getBoundingClientRect();
    const across = (event.clientX - box.left) / box.width;
    if (across < 0.3) turnPage(-1);
    else if (across > 0.7) turnPage(1);
    else setControlsOpen(true);
  }
  useEffect(() => {
    if (fullscreen) {
      setControlsOpen(false);
      setPartOpen(false);
      setSettingsOpen(false);
      setSongPanel(undefined);
    }
  }, [fullscreen]);

  const timeline = duration ? Math.min(100, time / duration * 100) : 0;
  const loopStart = loop.a !== null && duration ? Math.min(100, toTrack(loop.a) / duration * 100) : 0;
  const loopEnd = loop.b !== null && duration ? Math.min(100, toTrack(loop.b) / duration * 100) : 0;
  const extraTracks = [...slowed, ...guides];
  const originals = originalRecordings(song.title);
  const originalRecording = originals.find(recording => recording.videoId === originalVideoId);
  const partLabelDisplay = formatPartLabel(partTrack?.label);
  const partButtonLabel = usesPiano ? formatPartLabel(pianoFocus) : !partTrack ? 'Tracks'
    : isFullLabel(partTrack.label) ? 'Full mix'
    : effectiveAudioMode === 'blend' ? `${partLabelDisplay} · Blend`
    : effectiveAudioMode === 'full' ? `${partLabelDisplay} · Full mix`
    : partLabelDisplay;
  const hasMdNotes = Boolean(mdData.songNote || mdData.recaps.length > 0 || mdData.marks.length > 0);
  const scorePlaceholder = opening && !useSvgPartSheet
    ? <div className="vu-score vu-first-frame" aria-busy="true">
        <div className="vu-score-viewport">
          <img className="vu-first-sheet" src={opening} alt="First page of the score" />
        </div>
      </div>
    : <div className="vu-score-placeholder" role="status" aria-label="Opening score" />;
  const hasScore = Boolean(scoreSource || displayScore || hasParts || hasLyrics);
  const hasMixer = Boolean(scoreSource || hasRecording);
  const hasVoices = usesPiano || regular.length > 0;
  const hearChoices = ([['mix', 'My part loud'], ['solo', 'Just me'], ['minus', 'Without me']] as const).map(([value, label]) =>
    <button key={value} type="button" aria-pressed={!alternating && drill === value} onClick={() => selectDrill(value)}>{label}</button>);
  const voiceControls = (settingsOpen && settingsPane === 'Mixer') || partOpen ? (
    <div className="vu-voice-controls">
      {hasVoices && !partOpen && <p className="vu-popover-label">Voice part</p>}
      <div className="vu-popover-parts">
        {usesPiano ? ['Full', ...(piano?.engine.parts ?? [])].map(label => (
          <button key={label} type="button" className="vu-popover-part-btn"
            aria-pressed={pianoFocus === label} onClick={() => {
              setDrill('mix');
              setPianoFocus(label);
              rememberPart(label);
              if (partOpen) setPartOpen(false);
            }}>{label}</button>
        )) : regular.filter(file => !canMixWithFull || file !== fullMixTrack).map(file => (
          <button key={file.key} type="button" className="vu-popover-part-btn"
            aria-pressed={partTrack?.key === file.key}
            onClick={() => switchAudioTrack(file, isFullLabel(file.label) ? 'part' : audioMode, partOpen)}>
            {formatPartLabel(file.label)}
          </button>
        ))}
      </div>
      {canMixWithFull && !usesPiano && (
        <div className="vu-popover-section">

          <div className="vu-mix-segmented" role="group" aria-label="Track balance">
            <button type="button" aria-pressed={effectiveAudioMode === 'part'}
              onClick={() => switchAudioTrack(partTrack, 'part', false)}>My part</button>
            <button type="button" aria-pressed={effectiveAudioMode === 'blend'}
              onClick={() => switchAudioTrack(partTrack, 'blend', false)}>
              Blend
            </button>
            <button type="button" aria-pressed={effectiveAudioMode === 'full'}
              onClick={() => switchAudioTrack(partTrack, 'full', false)}>Full</button>
          </div>
          {effectiveAudioMode === 'blend' && (
            <label className="vu-blend-slider">
              <span>Backing mix</span>
              <input type="range" aria-label="Full background volume" min={0.1} max={0.85} step={0.05}
                value={blendLevel} onChange={event => {
                  const val = Number(event.target.value);
                  setBlendLevel(val);
                  saveSettingAccount('blend-level', val);
                }} />
            </label>
          )}
        </div>
      )}
    </div>
  ) : null;


  function openDirector() {
    setSongPanel('director');
    if (!DirectorPanel) {
      void import('./DirectorPanel').then(module => setDirectorPanel(() => module.DirectorPanel)).catch(() => {
        setSongPanel(panel => panel === 'director' ? undefined : panel);
        setNotice('Director tools couldn’t load. Check your connection and try again.');
      });
    }
  }

  const sectionsMenu = chart && chart.sections.length > 1 ? (
    <label className="vu-section-jump">
      <span>{activeSectionEntry?.[1] || 'Sections'}</span>
      <ChevronDown size={14} aria-hidden="true" />
      <select aria-label="Song sections" value="" onChange={event => {
        const start = Number(event.currentTarget.value);
        if (start > 0) {
          setFollow(true);
          setControlsOpen(false);
          seekMeasure(start);
        }
      }}>
        <option value="" disabled>Jump to section</option>
        {chart.sections.map(([start, name]) => (
          <option key={start + ':' + name} value={start}>{name} · m. {start}</option>
        ))}
      </select>
    </label>
  ) : undefined;
  const switchView = (hasLyrics || view === 'lyrics') && (scoreSource || displayScore || hasParts) ? (
    <button type="button" className="vu-view-toggle" aria-pressed={view === 'lyrics'} onClick={() => {
      setView(view === 'sheet' ? 'lyrics' : 'sheet');
      if (songPanel) closeSongMenu();
    }}>{view === 'sheet' ? 'Lyrics' : 'Score'}</button>
  ) : null;
  const header = (
    <div id="vu-song-controls" className="vu-song-head" hidden={standing}>
      <div className="vu-song-main-row">
        <div className="vu-title-menu" ref={songMenu}>
          <h1>
            <button type="button" aria-label={'Song options: ' + song.title}
              className="vu-title-trigger" aria-haspopup="dialog" aria-expanded={!!songPanel}
              onClick={() => setSongPanel(songPanel ? undefined : 'song')}>
              <span>{song.title}</span><ChevronDown size={16} aria-hidden="true" />
            </button>
          </h1>
          {songPanel === 'song' && (
            <div className="vu-popover vu-song-options" role="dialog" aria-label="Song options">
              <div className="vu-popup-head">
                <strong>{song.title}</strong>
                <button type="button" aria-label="Close song options" onClick={closeSongMenu}><X size={18} /></button>
              </div>
              {memberInfo && <div className="vu-song-ready"><span>How well do you know it?</span>{readyChoices}</div>}
              {switchView}
              {useEngravedScore && !useSvgPartSheet && (
                <label>Systems per page
                  <select aria-label="Systems per page" value={pageMode}
                    onChange={event => {
                      changeLayout(event.target.value === 'legacy' ? 'legacy' : event.target.value === '1' ? 1 : 2);
                      closeSongMenu();
                    }}>
                    <option value={1}>1 system</option>
                    <option value={2}>2 systems</option>
                    {hasLegacyNotes && <option value="legacy">Earlier notes</option>}
                  </select>
                </label>
              )}
              {hasMdNotes && (
                <button type="button" onClick={() => setSongPanel('notes')}>
                  <MessageSquareQuote size={18} /> Director notes
                </button>
              )}
              {activeDirectorMode && (
                <button type="button" onClick={openDirector}>
                  <Radio size={18} /> {broadcasting ? 'Manage broadcast' : 'Director tools'}
                </button>
              )}
              <button type="button" onClick={() => setSongPanel('files')}>
                <Download size={18} /> Download files
              </button>
              {onEditSong && <button type="button" aria-label={'Edit ' + song.title}
                onClick={() => { closeSongMenu(); onEditSong(); }}>
                <Pencil size={18} /> Edit song
              </button>}
            </div>
          )}
          {songPanel === 'notes' && (
            <div className="vu-popover vu-mdnotes-read-popover" role="dialog" aria-label="Director notes">
              <div className="vu-popup-head">
                <strong>Director notes</strong>
                <button type="button" aria-label="Close director notes" onClick={() => closeSongMenu()}><X size={18} /></button>
              </div>
              {mdData.songNote && <p className="vu-md-read-note">{mdData.songNote}</p>}
              {mdData.recaps.length > 0 && (
                <div className="vu-md-read-recaps">
                  {mdData.recaps.slice(0, 3).map(recap => (
                    <div key={recap.id} className="vu-md-read-recap">
                      <p>{recap.text}</p>
                      <small>{recap.author} · {new Date(recap.createdAt).toLocaleDateString([], { month: 'short', day: 'numeric' })}</small>
                    </div>
                  ))}
                </div>
              )}
              {mdData.marks.length > 0 && (
                <div className="vu-md-read-marks">
                  {mdData.marks.map(m => (
                    <button key={m.measure} type="button" onClick={() => { seekMeasure(m.measure); closeSongMenu(); }}>
                      <strong>m. {m.measure}</strong> {m.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
          {songPanel === 'director' && activeDirectorMode && (DirectorPanel ? (
            <DirectorPanel
              songTitle={song.title}
              allSongs={allSongs}
              measure={measure}
              chartTempo={currentBpm}
              leaderRole={memberInfo?.roleTitle || 'Music Director'}
              broadcasting={broadcasting}
              listenerCount={listenerCount}
              onToggleBroadcast={() => {
                const next = !broadcasting;
                setBroadcasting(next);
                if (!next && realtimeChannel.current) {
                  void realtimeChannel.current.send({
                    type: 'broadcast',
                    event: 'md-stop',
                    payload: { leaderName: memberInfo?.name ?? 'Director' },
                  });
                } else if (next) {
                  setSyncWithMd(false);
                }
              }}
              heatmapOn={heatmapOn}
              onToggleHeatmap={() => setHeatmapOn(h => !h)}
              problemMeasures={problemData.measures}
              heatmapMemberCount={problemData.memberCount}
              isRecommended={isRecommended}
              onToggleRecommended={() => void handleToggleRecommended()}
              canViewUsageStats={Boolean(memberInfo?.canViewUsageStats)}
              usageToken={memberInfo?.token}
              usageMemberId={memberInfo?.id}
              usageMemberName={memberInfo?.name}
              personalUsageRaw={readSettingAccount('score-part:usage-v1', null)}
              mdMarks={mdData.marks}
              songNote={mdData.songNote}
              recaps={mdData.recaps}
              hasScheduleAccess={Boolean(onPostRecapToSchedule)}
              onSendCallout={handleSendCallout}
              onStampMark={handleSetMdMark}
              onRemoveMark={handleRemoveMdMark}
              onSaveSongNote={handleSaveSongNote}
              onAddRecap={handleAddRecap}
              onRemoveRecap={handleRemoveRecap}
              onPostRecapToSchedule={onPostRecapToSchedule}
              onJumpMeasure={m => { seekMeasure(m); setFollow(true); }}
              onLoopMeasure={m => loopMeasureSpan(m, m)}
              onApplyTapSpeed={changeSpeed}
              onClose={() => closeSongMenu()}
            />
          ) : <div className="vu-popover" role="status">Opening director tools…</div>)}
          {songPanel === 'files' && (
            <SongFiles files={[
                              ...song.files.filter(file => file.key !== brokenSituationsPdf),
                              ...(renderedScore ? [{ ...renderedScore, label: engraved?.legacy ? 'Earlier layout' :
                                engraved?.layout === 1 ? 'Full score · 1 system' : 'Full score · 2 systems' }] : []),
                            ]} close={() => closeSongMenu()} />
          )}
        </div>
        {broadcasting && <button type="button" className="vu-live-recording" onClick={openDirector}>Live</button>}
        {liveLeader && !broadcasting && (
          <button
            type="button"
            className={syncWithMd ? 'vu-sync-chip is-synced' : 'vu-sync-chip'}
            aria-pressed={syncWithMd}
            onClick={() => {
              const next = !syncWithMd;
              setSyncWithMd(next);
              saveSettingAccount('sync-with-md', next);
              if (next && realtimeChannel.current) {
                void realtimeChannel.current.send({ type: 'broadcast', event: 'md-request', payload: { songId: song.id } });
              }
            }}
          >
            <Radio size={12} />
            <span>{syncWithMd ? `Synced · ${liveLeader.name.split(' ')[0]}` : `Sync with ${liveLeader.name.split(' ')[0]}`}</span>
          </button>
        )}
        {switchView}
        <div className="vu-part-menu" ref={partMenu}>
          <button type="button" className="vu-part-trigger" aria-expanded={partOpen}
            aria-label={`Choose voice part or recording (${partButtonLabel})`}
            aria-haspopup="dialog"
            onClick={() => setPartOpen(!partOpen)}>
            <span>{partButtonLabel}</span>
            <ChevronDown size={14} aria-hidden="true" />
          </button>
          {partOpen && (
            <div className="vu-popover vu-part-popover" role="dialog" aria-label="Choose voice part">
              <div className="vu-popup-head">
                <strong>Voice part</strong>
                <button type="button" aria-label="Close voice parts" onClick={() => setPartOpen(false)}><X size={18} /></button>
              </div>
              {usesPiano && isolatedPart && <div className="vu-hear" role="group" aria-label={'Hear ' + isolatedPart}>
                {hearChoices}
              </div>}
              {voiceControls}
              {hasMixer && <button type="button" className="vu-open-mix" onClick={() => showPane('Mixer')}>
                <SlidersHorizontal size={16} aria-hidden="true" /> Voice mixer
              </button>}
              {(extraTracks.length > 0 || originals.length > 0) && <div className="vu-popover-section">
                <p className="vu-popover-label">Recordings</p>
                <div className="vu-popover-extras">
                  {extraTracks.map(file => (
                    <button key={file.key} type="button" className="vu-popover-part-btn"
                      aria-pressed={partTrack?.key === file.key}
                      onClick={() => switchAudioTrack(file, 'part', true)}>
                      {formatPartLabel(file.label)}{file.tempo < 1 ? ' · slow' : ''}
                    </button>
                  ))}
                  {originals.map(recording => (
                    <button key={recording.videoId} type="button" className="vu-popover-part-btn"
                      aria-haspopup="dialog" onClick={() => openOriginalRecording(recording.videoId)}>
                      {originals.length === 1 ? 'Original song' : `Original: ${recording.title}`}
                    </button>
                  ))}
                </div>
              </div>}
            </div>
          )}
        </div>
        {fullscreen && <div className="vu-stand-actions">
          <button type="button" aria-label="Dark page" title="Dark page" aria-pressed={darkPage} onClick={toggleDarkPage}>
            {darkPage ? <Sun size={20} aria-hidden="true" /> : <Moon size={20} aria-hidden="true" />}
          </button>
          <button type="button" aria-label="Hide song controls" title="Hide controls" aria-expanded onClick={() => setControlsOpen(false)}>
            <ChevronDown size={20} aria-hidden="true" />
          </button>
        </div>}
      </div>
    </div>
  );

  return (
    <div className="vu-song" ref={stageRef} data-pending-layout={layoutPending || undefined}
      data-stand={fullscreen ? (standing ? 'page' : 'controls') : undefined} data-dark={fullscreen && darkPage || undefined}>
      {standing && <button type="button" className="vu-stand-open" aria-label="Show song controls" aria-expanded={false}
        aria-controls="vu-song-controls" onClick={() => setControlsOpen(true)}><SlidersHorizontal size={20} aria-hidden="true" /></button>}
      {standHint && standing && <p className="vu-stand-hint" role="status">{standHint}</p>}
      {standing && isMoving && duration > 0 && <div className="vu-stand-progress" aria-hidden="true"
        style={{ transform: 'scaleX(' + timeline / 100 + ')' }} />}
      {!fullscreen && slot ? createPortal(header, slot) : header}

      <dialog
        ref={originalDialog}
        className="vu-original-dialog"
        aria-labelledby="vu-original-heading"
        onClose={() => {
          setOriginalVideoId('');
          partMenu.current?.querySelector<HTMLButtonElement>('.vu-part-trigger')?.focus();
        }}
      >
        <header>
          <h2 id="vu-original-heading">Original song</h2>
          <button type="button" className="vu-icon-btn" aria-label="Close original song"
            onClick={() => originalDialog.current?.close()}>
            <X size={16} />
          </button>
        </header>
        {originalRecording && (
          <>
            <p>{originalRecording.title} · {originalRecording.artist}</p>
            <iframe
              src={`https://www.youtube-nocookie.com/embed/${originalRecording.videoId}?playsinline=1`}
              title={`${originalRecording.title} by ${originalRecording.artist}`}
              allow="encrypted-media; picture-in-picture; fullscreen"
              referrerPolicy="strict-origin-when-cross-origin"
              allowFullScreen
            />
            <a href={`https://www.youtube.com/watch?v=${originalRecording.videoId}`}
              target="_blank" rel="noopener noreferrer">Watch on YouTube</a>
          </>
        )}
      </dialog>

      {activeCallout && (
        <div className="vu-live-callout" role="status">
          <div className="vu-live-callout-copy">
            <strong>{activeCallout.author}</strong>
            <span>{activeCallout.text}{activeCallout.measure ? ` (m. ${activeCallout.measure})` : ''}</span>
          </div>
          {activeCallout.measure && (
            <button type="button" onClick={() => { seekMeasure(activeCallout.measure!); setFollow(true); }}>
              m. {activeCallout.measure}
            </button>
          )}
          <button type="button" aria-label="Dismiss cue" onClick={() => setActiveCallout(null)}><X size={13} /></button>
        </div>
      )}

      <audio
        ref={element}
        src={!engine && canPlayAudio ? fileUrl(track.key) : undefined}
        crossOrigin={corsDisabled ? undefined : 'anonymous'}
        preload="metadata"
        onLoadedMetadata={loaded}
        onTimeUpdate={tick}
        onPlay={() => { setPlaying(true); setSilentPlaying(false); }}
        onPause={() => { if (!engine) setPlaying(false); mixAudio.current?.pause(); }}
        onWaiting={() => { setLoading(true); mixAudio.current?.pause(); }}
        onCanPlay={() => setLoading(false)}
        onPlaying={() => setLoading(false)}
        onEnded={() => {
          mixAudio.current?.pause();
          const { a, b, enabled } = loopRef.current;
          if (enabled && a !== null && b !== null) {
            seek(toTrack(a));
            if (completePass()) play();
          } else { setPlaying(false); lastPosition.current = 0; askReady(); }
        }}
        onError={() => {
          if (engine || !canPlayAudio) return;
          if (!corsDisabled) {
            setCorsDisabled(true);
            return;
          }
          setError('Track unavailable. Reload or select another voice part.');
          setLoading(false);
          setPlaying(false);
        }}
      />
      {effectiveAudioMode === 'blend' && fullMixTrack && fullMixTrack.key !== track.key && (
        <audio
          ref={mixAudio}
          src={fileUrl(fullMixTrack.key)}
          crossOrigin={corsDisabled ? undefined : 'anonymous'}
          preload="metadata"
          onError={() => {
            setAudioMode('part');
            saveSettingAccount('audio-mode', 'part');
            setNotice('The full mix is unavailable. Using your part only.');
          }}
          aria-hidden="true"
        />
      )}

      {/* Keep menu dismissal from seeking or drawing on the score underneath. */}
      <div className="vu-reader-surface" onPointerDownCapture={standPointer} onDoubleClickCapture={standPointer}
        onClickCapture={standTap} {...(songPanel || partOpen || settingsOpen ? { inert: '' } : {})}>
        {chart && view === 'lyrics' ? (
          <PracticeGuide chart={chart} sections={lyricSections} measure={measure} seek={seekScore} setLoop={practiceRange}
            train={trainerAvailable ? (start, end) => setTrainer({ selection: [start, end] }) : undefined}
          />
        ) : useSvgPartSheet && chart && notationPart ? (
          <Suspense fallback={scorePlaceholder}>
            <PartScore
              key={notationPart}
              songId={song.id}
              chart={chart}
              part={notationPart}
              measure={measure}
              loopMeasures={loopMeasures}
              pendingLoopMeasure={pendingLoopMeasure}
              bookmarks={bookmarks}
              mdMarks={mdData.marks}
              showMdMarks={showMdMarks}
              heatmapOn={activeDirectorMode && heatmapOn}
              problemMeasures={problemData.measures}
              isMoving={isMoving}
              directorMode={activeDirectorMode}
              seek={seekScore}
              toggleMeasureBookmark={toggleMeasureBookmark}
              removeMeasureBookmark={removeMeasureBookmark}
              onSetMdMark={handleSetMdMark}
              onRemoveMdMark={handleRemoveMdMark}
              onNudgeMeasureTime={handleNudgeMeasureTime}
              loopMeasure={startLoopFromMeasure}
              onCompleteLoopMeasure={completeLoopAtMeasure}
              onCancelPendingLoop={cancelPendingLoop}
              onLoopRange={loopMeasureSpan}
              follow={follow}
              changeFollow={setFollow}
            />
          </Suspense>
        ) : displayScore ? (
          <Suspense fallback={scorePlaceholder}>
            <Score
              sectionsMenu={sectionsMenu}
              key={displayScore.key}
              songId={annotationKey}
              file={displayScore}
              opening={displayScore === renderedScore || !useEngravedScore ? opening : undefined}
              chart={chart}
              part={part}
              measure={measure}
              loopMeasures={loopMeasures}
              pendingLoopMeasure={pendingLoopMeasure}
              bookmarks={bookmarks}
              mdMarks={mdData.marks}
              showMdMarks={showMdMarks}
              heatmapOn={activeDirectorMode && heatmapOn}
              problemMeasures={problemData.measures}
              heatmapSpots={problemData.spots}
              isMoving={isMoving}
              directorMode={activeDirectorMode}
              seekPlayhead={seekMeasure}
              toggleMeasureBookmark={toggleMeasureBookmark}
              removeMeasureBookmark={removeMeasureBookmark}
              onSetMdMark={handleSetMdMark}
              onRemoveMdMark={handleRemoveMdMark}
              onNudgeMeasureTime={handleNudgeMeasureTime}
              onSpotsChange={setLocalSpots}
              loopMeasure={startLoopFromMeasure}
              onCompleteLoopMeasure={completeLoopAtMeasure}
              onCancelPendingLoop={cancelPendingLoop}
              onLoopRange={loopMeasureSpan}
              follow={follow}
              changeFollow={setFollow}
              currentTime={scoreTime}
              readClock={readClock}
              duration={duration}
            />
          </Suspense>
        ) : useEngravedScore && !scoreFailed ? (
          scorePlaceholder
        ) : useEngravedScore && scoreFailed && !canPlayAudio ? (
          <div className="vu-empty-score" role="alert">
            <p>Couldn't open this score.</p>
            <button type="button" onClick={retry}>Try again</button>
            <a href={fileUrl(scoreSource.key)} download={scoreSource.name}>Open original</a>
          </div>
        ) : canPlayAudio ? (
          <AudioPractice time={time} duration={duration} part={musicOn ? partButtonLabel : 'Silent'} rate={rate}
            cues={bookmarks} canFlag={!!duration && !flaggedHere} canTrain={trainerAvailable}
            seek={jumpToTrackTime} flag={addCurrentBookmark} edit={editBookmark} remove={deleteBookmarkAt} toTrack={toTrack}
            train={() => {
              const range = totalMeasures
                ? suggestedRange('measures', measure, totalMeasures)
                : suggestedRange('seconds', time, Math.floor(duration * 10) / 10);
              setTrainer({ selection: [range.start, range.end] });
            }} />
        ) : (
          <div className="vu-empty-score"><FileText size={24} /><p>No sheet music or recording for this song.</p></div>
        )}
      </div>

      {trainerOpen && trainerAvailable && (
        <LoopTrainer
          key={totalMeasures ? 'measures' : 'seconds'}
          songId={song.id}
          chart={totalMeasures ? chart : undefined}
          duration={totalMeasures ? toScore(duration) : duration}
          at={totalMeasures ? pendingLoopMeasure ?? measure : time}
          selection={trainer?.selection ?? trainerRange}
          plan={run?.plan ?? completed?.plan}
          speed={rate}
          trackTempo={totalMeasures ? trackTempo : 1}
          countIn={countIn}
          toScore={toScore}
          toTrack={toTrack}
          voice={usesPiano && musicOn ? isolatedPart : undefined}
          start={startTraining}
          close={() => setTrainer(undefined)}
        />
      )}

      {countdown !== undefined && <div className="vu-count" aria-hidden="true"><span key={countdown}>{countdown}</span></div>}

      <div className="vu-transport" hidden={standing} data-settings-open={settingsOpen || undefined} data-listening="" data-source={usesPiano ? 'piano' : canPlayAudio ? 'recording' : undefined} data-playing={playing || undefined} aria-label="Playback controls">
        {loop.a !== null && (
          <div className="vu-active-loop-bar">
            <span>
              {loop.b === null
                ? pendingLoopMeasure !== null
                  ? `From m. ${pendingLoopMeasure} · Tap end measure`
                  : `Loop start set (${formatLoopTime(toTrack(loop.a))})`
                : loopMeasures
                  ? `${loop.enabled ? 'Loop' : 'Loop off'} · m. ${loopMeasures[0]}${loopMeasures[1] === loopMeasures[0] ? '' : '–' + loopMeasures[1]}`
                  : `${loop.enabled ? 'Loop' : 'Loop off'} · ${formatLoopTime(toTrack(loop.a))}–${formatLoopTime(toTrack(loop.b))}`}
            </span>
            {run && <strong className="vu-pass-count" role="status">
              Pass {run.pass}{run.plan.passes > 0 && '/' + run.plan.passes}
              {run.plan.ramp && ' · ' + Math.round(run.speed * 100) + '%'}
              {alternating && (withoutPart ? ' · Without me' : ' · With me')}
            </strong>}
            {loop.b !== null && (
              <button type="button" title="Restart loop" aria-label="Restart loop"
                onClick={() => {
                  if (loop.a === null) return;
                  stopCount();
                  setFollow(true);
                  if (run) updateRun({ plan: run.plan, pass: 1, speed: run.plan.speed });
                  setLoop({ ...loop, enabled: true });
                  seek(toTrack(loop.a));
                }}>
                <RotateCcw size={18} aria-hidden="true" />
              </button>
            )}
            {loop.b !== null && (
              <button
                type="button"
                className="vu-loop-toggle" data-on={loop.enabled || undefined}
                aria-label={loop.enabled ? 'Pause loop' : 'Resume loop'}
                title={loop.enabled ? 'Play past the loop' : 'Loop again'}
                onClick={() => {
                  if (!loop.enabled && loop.a !== null && loop.b !== null && (scoreTime < loop.a || scoreTime >= loop.b)) {
                    seek(toTrack(loop.a));
                    setFollow(true);
                  }
                  stopCount();
                  if (loop.enabled) updateRun(null);
                  setLoop({ ...loop, enabled: !loop.enabled });
                }}
              >
                <Repeat2 size={18} aria-hidden="true" />
              </button>
            )}
            <button
              type="button"
              aria-label="Clear loop"
              title="Clear loop"
              onClick={cancelPendingLoop}
            >
              <X size={18} aria-hidden="true" />
            </button>
          </div>
        )}

        {completed && !error && !notice && !followingLeader && loop.a === completed.a && loop.b === completed.b && (
          <div className="listen-notice" role="status">
            {completed.plan.passes} passes complete{' '}
            <button type="button" onClick={() => startTraining(completed.plan, completed.a, completed.b)}>Repeat drill</button>{' '}
            <button type="button" onClick={() => setCompleted(undefined)}>Dismiss</button>
          </div>
        )}
        {scoreFailed && useEngravedScore && dismissedLayout !== pageMode && !notice && !error && !completed && (displayScore || canPlayAudio || useSvgPartSheet) && (
          <div className="listen-notice" role="status">
            {displayScore ? 'That page layout is unavailable.' : 'Full score unavailable.'}{' '}
            <button type="button" onClick={retry}>Try again</button>{' '}
            <a href={fileUrl(scoreSource.key)} download={scoreSource.name}>Open original</a>{' '}
            <button type="button" onClick={() => setDismissedLayout(pageMode)}>Dismiss</button>
          </div>
        )}
        {askingReady && !notice && !error && !completed && <div className="listen-notice vu-ask-ready" role="status">
          <span>How’s your part?</span>{readyChoices}
          <button type="button" aria-label="Not now" onClick={() => setAskingReady(false)}><X size={18} aria-hidden="true" /></button>
        </div>}
        {notice && !error && <div className="listen-notice" role="status">
          {notice} <button type="button" onClick={() => setNotice('')}>Dismiss</button>
        </div>}
        {error && <div className="listen-notice" role="alert">{error} <button type="button" onClick={() => {
          resume.current = lastPosition.current;
          setError('');
          element.current?.load();
        }}>Reload</button> <button type="button" onClick={() => setError('')}>Dismiss</button></div>}

        <button type="button" className="vu-play" aria-keyshortcuts="K Space"
          aria-label={countdown !== undefined ? 'Cancel count-in' : wantsPlay ? 'Loading the piano. Cancel' : isMoving ? 'Pause' : 'Play'}
          disabled={!canPlayAudio && !duration && !pianoPending}
          title={!canPlayAudio && !pianoPending ? (duration ? 'Scroll silently' : 'No playable track or timing') : undefined}
          onClick={togglePlay}>
          {countdown !== undefined ? <strong>{countdown}</strong> : wantsPlay || (loading && playing) ? <span className="vu-spinner" aria-label="Buffering" /> : isMoving ? <Pause fill="currentColor" /> : <Play fill="currentColor" />}
        </button>

        <div className="listen-progress">
          <span>{formatTime(time)}</span>
          <div className="listen-strip">
            {loop.b !== null && <div className="listen-span" style={{ left: loopStart + '%', width: Math.max(0.5, loopEnd - loopStart) + '%' }} />}
            {duration > 0 && chart?.sections.slice(1).map(([start, name]) => {
              const pos = toTrack(chart.times[start - 1]) / duration * 100;
              if (pos <= 0 || pos >= 100) return null;
              return <span key={start} className="listen-section" style={{ left: pos + '%' }} title={name} />;
            })}
            {duration > 0 && bookmarks.map(mark => {
              const pos = toTrack(mark.time) / duration * 100;
              if (pos < 0 || pos > 100) return null;
              return <button key={mark.time} type="button" className="listen-pin" style={{ left: pos + '%' }}
                title={mark.note ? `${mark.measure ? 'm.' + mark.measure + ' · ' : ''}${mark.note}` : mark.label}
                aria-label={`Jump to bookmark ${mark.note || mark.label}`}
                onClick={() => seekScore(mark.time)} />;
            })}
            <input aria-label="Playback position" aria-valuetext={formatTime(time)} type="range" min="0" max={duration || 1} step="0.05"
              disabled={!duration && !chart} value={Math.min(time, duration || 180)} onChange={event => jumpToTrackTime(Number(event.target.value))}
              style={{ '--progress': timeline + '%' } as React.CSSProperties} />
          </div>
          <span>{formatTime(duration)}</span>
        </div>

        <div className="listen-tools">
          <div className="vu-play-group">
            {piano && activeDirectorMode && <button type="button" className="listen-pitch" onClick={givePitch} aria-keyshortcuts="P"
              aria-label={isolatedPart ? 'Hear the next ' + isolatedPart + ' note' : 'Hear the next chord'}
              title={(isolatedPart ? 'Hear the next ' + isolatedPart + ' note' : 'Hear the next chord') + ' (P)'}>
              <Music2 size={18} aria-hidden="true" /><span>Pitch</span>
              {pitchLabel && <output className="listen-pitch-name">{pitchLabel}</output>}
            </button>}
            <button type="button" className="listen-loop" aria-label="Loop trainer" aria-keyshortcuts="L" aria-haspopup="dialog"
              title={followingLeader ? 'Leave leader sync to practice a loop' : 'Loop trainer (L)'}
              disabled={!trainerAvailable} aria-expanded={trainerOpen} data-looping={loop.enabled} onClick={openTrainer}>
              <Repeat2 size={18} aria-hidden="true" /><span>Loop</span>
            </button>
            {canPlayAudio && !musicOn && <button type="button" className="listen-music"
              aria-label="Turn sound on" title="Turn sound on (M)" onClick={toggleMusicOn}>
              <VolumeX size={18} aria-hidden="true" />
            </button>}
          </div>

          <div className="vu-play-tools" ref={settingsMenu}>
            <button type="button" className="listen-speed" aria-label="Adjust playback speed" title="Adjust playback speed"
              aria-haspopup="dialog" aria-expanded={settingsOpen && settingsPane === 'Playback'} onClick={() => {
                if (settingsOpen && settingsPane === 'Playback') setSettingsOpen(false);
                else showPane('Playback');
              }}>
              {Math.round(rate * 100)}%
            </button>
            <button type="button" ref={settingsTrigger} aria-label="Practice settings" title="Practice settings"
              aria-haspopup="dialog" aria-expanded={settingsOpen} onClick={() => {
                if (settingsOpen) setSettingsOpen(false);
                else showPane('Playback');
              }}>
              <SlidersHorizontal size={18} />
            </button>
            <button type="button" aria-label={fullscreen ? 'Exit fullscreen' : 'Fullscreen'} title={fullscreen ? 'Exit fullscreen (F)' : 'Fullscreen (F)'} aria-keyshortcuts="F"
              aria-pressed={fullscreen} onClick={toggleFullscreen}>
              {fullscreen ? <Shrink size={18} /> : <Expand size={18} />}
            </button>

            {settingsOpen && (
              <PracticePanel pane={settingsPane} choose={setSettingsPane} close={closeSettings}
                withScore={hasScore} withAudio={hasMixer}>
                {settingsPane === 'Playback' && <>
                  <div className="listen-section-block">
                    <div className="listen-line">
                      <span>Speed</span>
                      <span>
                        {chart && <span className="listen-muted">{Math.round(currentBpm * rate * trackTempo)} BPM · </span>}
                        {rate !== 1 && <button type="button" className="listen-link" onClick={() => changeSpeed(1)}>Reset</button>}
                        <strong>{Math.round(rate * 100)}%</strong>
                      </span>
                    </div>
                    <div className="listen-step">
                      <button type="button" aria-label="Decrease playback speed" disabled={rate <= .25}
                        onClick={() => changeSpeed(rate - .05)}><Minus size={18} /></button>
                      <input type="range" aria-label="Playback speed" min={25} max={200} step={5}
                        value={Math.round(rate * 100)} aria-valuetext={Math.round(rate * 100) + '%'}
                        onChange={event => changeSpeed(Number(event.target.value) / 100)} />
                      <button type="button" aria-label="Increase playback speed" disabled={rate >= 2}
                        onClick={() => changeSpeed(rate + .05)}><Plus size={18} /></button>
                    </div>
                  </div>
                  <div className="listen-switches">
                    <button type="button" aria-pressed={run?.plan.countIn ?? countIn} onClick={() => {
                      const next = !(run?.plan.countIn ?? countIn);
                      if (run) updateRun({ ...run, plan: { ...run.plan, countIn: next } });
                      setCountIn(next);
                      saveSettingAccount('count-in', next);
                    }}>Count-in</button>
                    <button type="button" aria-pressed={metronomeOn} onClick={() => {
                      const next = !metronomeOn;
                      if (next) getSound();
                                        setMetronomeOn(next);
                      saveSettingAccount('metronome', next);
                    }}>Metronome</button>
                    {canPlayAudio && <button type="button" aria-pressed={!musicOn} aria-keyshortcuts="M"
                      onClick={toggleMusicOn}>Mute and scroll silently</button>}
                  </div>

                  <div className="listen-line listen-skip">
                    <span>Skip</span>
                    <div>
                      <button type="button" disabled={!duration || time <= 0} aria-label="Back five seconds" onClick={() => jumpToTrackTime(time - 5)}>
                        <RotateCcw size={18} aria-hidden="true" /> 5s
                      </button>
                      <button type="button" disabled={!duration || time >= duration} aria-label="Forward five seconds" onClick={() => jumpToTrackTime(time + 5)}>
                        5s <RotateCw size={18} aria-hidden="true" />
                      </button>
                    </div>
                  </div>

                  <details className="listen-more listen-keyboard">
                    <summary>Keyboard shortcuts</summary>
                    <div className="listen-shortcuts">
                      <span><kbd>K</kbd> Play or pause</span>
                      <span><kbd>F</kbd> Fullscreen</span>
                      <span><kbd>B</kbd> Bookmark</span>
                      <span><kbd>M</kbd> Mute</span>
                      {activeDirectorMode && <span><kbd>P</kbd> Give the pitch</span>}
                      <span><kbd>L</kbd> Loop trainer</span>
                      <span><kbd>←</kbd><kbd>→</kbd> Skip 5s</span>
                    </div>
                  </details>
                </>}
                {settingsPane === 'Mixer' && <>
                  {scoreSource ? <div className="listen-mixer">
                    {hasRecording && (
                      <div className="listen-choices" role="group" aria-label="Playback source">
                        <button type="button" aria-pressed={pianoPreference} onClick={() => switchSource(true)}>Piano</button>
                        <button type="button" aria-pressed={!pianoPreference} onClick={() => switchSource(false)}>Recordings</button>
                      </div>
                    )}
                    {voiceControls}
                    {pianoPreference && (piano ? (
                      <>
                        {usesPiano && <>
                          {isolatedPart && (
                            <div className="listen-section-block">
                              <span>{alternating ? 'Alternating ' : 'Practice '}{isolatedPart}</span>
                              <div className="listen-choices" role="group" aria-label={'Practice ' + isolatedPart}>
                                {hearChoices}
                              </div>
                            </div>
                          )}
                          {Object.entries(pianoLevels).map(([label, level]) => (
                            <label className="listen-level" key={label}>
                              <span>{label}</span>
                              <input type="range" disabled={alternating || (drill !== 'mix' && Boolean(isolatedPart))} aria-label={label + ' volume'} min={0} max={150} value={level}
                                onChange={event => {
                                  const next = { ...mixLevels, [label]: Number(event.target.value) };
                                  setMixLevels(next);
                                  saveSettingAccount('score-part:mixer:' + song.id, next);
                                }} />
                              <output>{level}%</output>
                            </label>
                          ))}
                          <button type="button" className="listen-link" onClick={() => {
                            selectDrill('mix');
                            setMixLevels({});
                            saveSettingAccount('score-part:mixer:' + song.id, {});
                          }}>Reset mix</button>
                        </>}
                      </>
                    ) : <p role="status">{pianoFailed ? 'Piano unavailable for this score' : 'Loading the piano…'}</p>)}
                  </div> : voiceControls}
                  <div className="listen-section-block">
                    <div className="listen-line">
                      <span>Volume</span>
                      <span>
                        {volumeBoost !== 100 && <button type="button" className="listen-link" onClick={() => {
                          setVolumeBoost(100);
                          saveSettingAccount('volume-boost', 100);
                        }}>Reset</button>}
                        <strong>{volumeBoost}%</strong>
                      </span>
                    </div>
                    <input type="range" aria-label="Volume boost percentage" aria-valuetext={volumeBoost + '%'}
                      min={0} max={100} step={5} value={volumeBoost <= 100 ? volumeBoost / 2 : 50 + (volumeBoost - 100) / 18}
                      onChange={event => {
                        // Normal volume sits in the middle. The right half is boost, up to 10×.
                        const at = Number(event.target.value);
                        const val = at <= 50 ? at * 2 : 100 + (at - 50) * 18;
                        setVolumeBoost(val);
                        saveSettingAccount('volume-boost', val);
                      }} />
                  </div>
                </>}
                {settingsPane === 'Score' && <>
                  {scoreSource && <PageOptions mode={pageMode} change={changeLayout} hasLegacy={hasLegacyNotes} />}
                  <div className="listen-switches">
                    <button type="button" aria-pressed={follow} onClick={() => {
                      setFollow(!follow);
                      setView('sheet');
                    }}>Follow score</button>
                    {hasLyrics && <button type="button" aria-pressed={view === 'lyrics'} onClick={() => {
                      setView(view === 'lyrics' ? 'sheet' : 'lyrics');
                      closeSettings();
                    }}>Show lyrics</button>}
                  </div>
                  {scores.length > 1 && (
                    <div className="listen-section-block">
                      <span>Sheet music</span>
                      <div className="listen-choices" role="group" aria-label="Sheet music">
                        {scores.map(item => (
                          <button key={item.key} type="button" aria-pressed={score?.key === item.key}
                            onClick={() => {
                              if (score?.key !== item.key) setRawChart(undefined);
                              setView('sheet');
                              setScore(item);
                              closeSettings();
                            }}>
                            {item.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </>}
                {settingsPane === 'Markers' && <>
                  <div className="listen-section-block">
                    <div className="listen-line">
                      <span>Bookmarks ({bookmarks.length})</span>
                      <button type="button" aria-keyshortcuts="B" disabled={flaggedHere || (!duration && !chart)} onClick={addCurrentBookmark}>
                        <Bookmark size={18} /> {flaggedHere ? 'Saved' : 'Add bookmark'}
                      </button>
                    </div>
                    <BookmarkEditor bookmarks={bookmarks} edit={editBookmark} remove={deleteBookmarkAt} toTrack={toTrack}
                      jump={mark => {
                        if (chart && mark.measure && mark.measure <= totalMeasures) seekMeasure(mark.measure);
                        else seekScore(mark.time);
                        setFollow(true);
                        closeSettings();
                      }} />
                  </div>
                  {memberInfo?.id && duration > 0 && (
                    <PracticeLink songId={song.id} measure={chart ? measure : undefined} scoreTime={scoreTime}
                      loop={loop.enabled ? loopMeasures : null} />
                  )}
                  {!followingLeader && duration > 0 && (
                    <details className="listen-more">
                      <summary>Loop points</summary>
                      <div className="listen-actions">
                        <button type="button" onClick={markLoopPoint}
                          disabled={loop.a !== null && loop.b === null && Math.abs(scoreTime - loop.a) < 0.4}>
                          {loop.a === null ? 'Set start here' : loop.b === null ? 'Set end here' : 'New start here'}
                        </button>
                        {loop.a !== null && <button type="button" onClick={cancelPendingLoop}>Clear</button>}
                        {chart && activeSectionEntry && (
                          <button type="button" onClick={() => {
                            const idx = chart.sections.indexOf(activeSectionEntry);
                            const end = (chart.sections[idx + 1]?.[0] ?? totalMeasures + 1) - 1;
                            loopMeasureSpan(activeSectionEntry[0], end);
                            closeSettings();
                          }}>Loop {activeSectionEntry[1]}</button>
                        )}
                      </div>
                    </details>
                  )}
                  {mdData.marks.length > 0 && !isDirectorCapable && (
                    <div className="listen-switches">
                      <button type="button" aria-pressed={showMdMarks} onClick={() => {
                        const next = !showMdMarks;
                        setShowMdMarks(next);
                        saveSettingAccount('show-md-marks', next);
                      }}>Director marks</button>
                    </div>
                  )}

                  {isDirectorCapable && (
                    <details className="listen-more">
                      <summary>Director tools</summary>
                      <div className="listen-switches">
                        <button type="button" aria-pressed={directorMode} onClick={() => {
                          const next = !directorMode;
                          setDirectorMode(next);
                          saveSettingAccount('director-mode', next);
                        }}>Director mode</button>
                        <button type="button" aria-pressed={showMdMarks} onClick={() => {
                          const next = !showMdMarks;
                          setShowMdMarks(next);
                          saveSettingAccount('show-md-marks', next);
                        }}>Director marks</button>
                        {!broadcasting && (
                          <button type="button" aria-pressed={syncWithMd} onClick={() => {
                            const next = !syncWithMd;
                            setSyncWithMd(next);
                            saveSettingAccount('sync-with-md', next);
                            if (next && realtimeChannel.current) {
                              void realtimeChannel.current.send({ type: 'broadcast', event: 'md-request', payload: { songId: song.id } });
                            }
                          }}>
                            Sync with leader
                          </button>
                        )}
                      </div>
                    </details>
                  )}
                </>}
              </PracticePanel>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
