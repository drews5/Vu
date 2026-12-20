import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  AudioLines, Bookmark, ChevronDown, Download, Expand, FileText, Minus, Plus,
  Layers, MessageSquareQuote, Pause, Pencil, Play, Radio, Repeat2, RotateCcw,
  RotateCw, Shrink, SlidersHorizontal, Volume2, VolumeX, X,
} from 'lucide-react';
import {
  readHubMdSong, readProblemAreas, type ProblemMeasureStat, type ProblemSpotCoord,
} from '../memberHub/api';
import { loadSupabase } from '../utils/loadSupabase';
import { createAudioBoostPipeline, type AudioBoostPipeline } from './audioBoost';
import {
  fileUrl, formatPartLabel, formatTime, isFullLabel, partNames,
  sortTracks, type MusicFile, type Song,
} from './catalog';
import {
  chartPart, getLoopRange, loadChart, measureAt, sectionAt, tempoAt, withCueOverrides, type Chart,
} from './chart';
import {
  normalizeMdSongData, normalizeNoteSpots, readLocalMdData, saveLocalMdData,
  type DynamicKind, type LiveCallout, type LiveMdPacket, type MdRecapEntry, type NoteSpot, type SongMdData,
} from './director';
import { buildSongLyrics } from './lyrics';
import { originalRecordings } from './originalRecordings';
import { playMetronomeClick } from './pitch';
import type { connectPianoMixer } from './pianoMixer';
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
const rates = [0.5, 0.75, 0.9, 1, 1.1];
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
    setShowPartSheet(false);
    setView('sheet');
    if (score?.label === 'Alternate score') setScore(scores.find(file => file.label !== 'Alternate score'));
    if (mode !== 'legacy') saveSettingAccount('systems-per-page', mode);
  }
  const [requestedRate, setRate] = useState(() => {
    const speed = Number(readSettingAccount('speed', 1));
    return Number.isFinite(speed) && speed >= .25 && speed <= 2 ? speed : 1;
  });
  const [pianoPreference, setPianoPreference] = useState<boolean>(() => !hasRecording || readSettingAccount('piano-preference', true));
  const { preview, engraved, scoreFailed, piano, pianoFailed, speedFailed, retryScore } =
    useScoreArrangement(scoreSource, systemsPerPage, requestedRate, pianoPreference, legacyLayout);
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
  const track = usesPiano && piano ? piano.clock : recording ?? silentTrack;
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
  // The trainer never overwrites the account's normal speed. Piano uses
  // pre-rendered stems and must stay at their pitch-preserving render rate.
  const rate = usesPiano && piano ? piano.mix.rate : run?.speed ?? requestedRate;
  const [musicEnabled, setMusicOn] = useState<boolean>(() => readSettingAccount('music-on', true));
  const musicOn = musicEnabled && canPlayAudio;
  const [playing, setPlaying] = useState(false);
  const [silentPlaying, setSilentPlaying] = useState(false);
  const [loading, setLoading] = useState(false);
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
  const [directorOpen, setDirectorOpen] = useState(false);
  // Singers should not download the director's statistics and live controls.
  const [DirectorPanel, setDirectorPanel] = useState<typeof import('./DirectorPanel').DirectorPanel>();
  const [mdNotesOpen, setMdNotesOpen] = useState(false);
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
    setMdNotesOpen(false);
    setExtras(false);
    setDirectorOpen(false);
    setSettingsOpen(true);
  }
  function closeSettings() {
    setSettingsOpen(false);
    settingsTrigger.current?.focus({ preventScroll: true });
  }
  const [speedDraft, setSpeedDraft] = useState<number>();
  const [extras, setExtras] = useState(false);
  const [originalVideoId, setOriginalVideoId] = useState('');

  const [rawChart, setRawChart] = useState<Chart>();
  const [chartStatus, setChartStatus] = useState<'loading' | 'ready' | 'none'>('loading');
  const [view, setView] = useState<'sheet' | 'lyrics'>('sheet');
  const [scoreScrolled, setScoreScrolled] = useState(false);
  const [controlsOpen, setControlsOpen] = useState(false);
  const controlsDragStart = useRef<number>();
  const [showPartSheet, setShowPartSheet] = useState(false);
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
  const filesMenu = useRef<HTMLDivElement>(null);
  const settingsMenu = useRef<HTMLDivElement>(null);
  const directorMenu = useRef<HTMLDivElement>(null);
  const mdNotesMenu = useRef<HTMLDivElement>(null);
  const audio = useRef<HTMLAudioElement>(null);
  const mixer = useRef<ReturnType<typeof connectPianoMixer>>();
  const swipeOpened = useRef(false);
  const mixAudio = useRef<HTMLAudioElement>(null);
  const resume = useRef(time);
  const lastPosition = useRef(time);
  const resumePlaying = useRef(false);
  const currentTrack = useRef(track);
  const lastBeatKey = useRef('');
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

  const isolatedPart = piano?.mix.tracks.has(pianoFocus) ? pianoFocus : undefined;
  const alternating = Boolean(run?.plan.alternate && isolatedPart);
  const withoutPart = alternating && Boolean(run && run.pass % 2 === 0);
  const pianoLevels = useMemo(() => Object.fromEntries([...(piano?.mix.tracks.keys() ?? [])].map((label): [string, number] => {
    if (alternating) return [label, label === isolatedPart ? (withoutPart ? 0 : 100) : 65];
    if (isolatedPart && drill === 'solo') return [label, label === isolatedPart ? 100 : 0];
    if (isolatedPart && drill === 'minus') return [label, label === isolatedPart ? 0 : 65];
    return [label, mixLevels[label] ?? (!isolatedPart ? 65 : label === isolatedPart ? 100 : /\bsolo\b/i.test(label) ? 34 : 26)];
  })), [piano, isolatedPart, mixLevels, drill, alternating, withoutPart]);

  useEffect(() => {
    if (playing || silentPlaying || countdown !== undefined || run) return;
    setPianoOn(pianoPreference && Boolean(piano) && (!hasRecording || (!partTrack?.variant && partTrack?.tempo === 1)));
  }, [piano, pianoPreference, playing, silentPlaying, countdown, run, hasRecording, partTrack?.variant, partTrack?.tempo]);

  useEffect(() => {
    if (currentTrack.current.key !== track.key) {
      currentTrack.current = track;
      resume.current = lastPosition.current;
    }
    return () => {
      mixer.current?.dispose();
      mixer.current = undefined;
    };
  }, [track]);

  const latestLevels = useRef(pianoLevels);
  latestLevels.current = pianoLevels;
  useEffect(() => {
    mixer.current?.setLevels(pianoLevels, volumeBoost);
  }, [pianoLevels, volumeBoost]);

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
  const currentBeatsPerBar = useMemo(() => {
    if (!chart) return 4;
    const start = chart.times[measure - 1] ?? 0;
    const end = chart.times[measure] ?? start + 2;
    const len = Math.max(0.15, end - start);
    return Math.max(1, Math.min(8, Math.round(len * currentBpm / 60)));
  }, [chart, measure, currentBpm]);

  const activeSectionEntry = chart && sectionAt(chart, measure);

  const activePartLabel = usesPiano ? pianoFocus : partTrack?.label && !isFullLabel(partTrack.label) ? partTrack.label : preferredPart;
  const part = chart && activePartLabel && !isFullLabel(activePartLabel)
    ? chartPart(activePartLabel, chart.parts)
    : undefined;
  const hasParts = Boolean(chart && Object.values(chart.notes).some(notes => notes.length));
  const notationParts = useMemo(() => chart?.parts.filter(name => chart.notes[name]?.length) ?? [], [chart]);
  const notationPart = chartPart(part ?? '', notationParts) || notationParts.find(name => /solo/i.test(name)) || notationParts[0];
  const useSvgPartSheet = Boolean((showPartSheet || (!displayScore && (!scoreSource || scoreFailed))) && hasParts && notationPart);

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
    setScoreScrolled(false);
    setShowPartSheet(false);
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
      setDirectorOpen(false);
      setBroadcasting(false);
      setHeatmapOn(false);
      setRemoteHeatmap(null);
    } else {
      setDirectorMode(readSettingAccount('director-mode', Boolean(memberInfo?.defaultDirectorOn)));
    }
  }, [isDirectorCapable, memberInfo?.defaultDirectorOn]);

  // Load problem heatmap across choir members when toggled on
  useEffect(() => {
    if (!activeDirectorMode || !heatmapOn || !memberInfo?.token) {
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
            setNotice('Group heatmap unavailable. Showing your marks only.');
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
  }, [activeDirectorMode, heatmapOn, memberInfo?.token, song.id]);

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
    const anchor = (partOpen ? partMenu : mdNotesOpen ? mdNotesMenu : directorOpen ? directorMenu : extras ? filesMenu : null)?.current;
    const panel = anchor?.querySelector<HTMLElement>('.vu-popover');
    const head = anchor?.closest('.vu-song-head');
    const stage = anchor?.closest('.vu-song');
    const transport = stage?.querySelector('.vu-transport');
    if (!panel || !transport || !head || !stage) return;
    function fit() {
      if (!panel || !transport) return;
      const height = transport.getBoundingClientRect().top - panel.getBoundingClientRect().top - 8;
      panel.style.setProperty('--vu-popup-height', Math.max(110, Math.floor(height)) + 'px');
    }
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(stage);
    observer.observe(transport);
    observer.observe(head);
    return () => observer.disconnect();
  }, [partOpen, mdNotesOpen, directorOpen, extras, DirectorPanel]);

  // Outside click / Esc closes popovers
  useEffect(() => {
    if (!extras && !partOpen && !settingsOpen && !directorOpen && !mdNotesOpen) return;
    function outside(event: PointerEvent | FocusEvent) {
      if (!(event.target instanceof Node)) return;
      if (extras && !filesMenu.current?.contains(event.target)) setExtras(false);
      if (partOpen && !partMenu.current?.contains(event.target)) setPartOpen(false);
      if (!settingsMenu.current?.contains(event.target)) setSettingsOpen(false);
      if (directorOpen && !directorMenu.current?.contains(event.target)) setDirectorOpen(false);
      if (mdNotesOpen && !mdNotesMenu.current?.contains(event.target)) setMdNotesOpen(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape' && !event.defaultPrevented) {
        const open = settingsOpen ? settingsTrigger.current
          : (partOpen ? partMenu : directorOpen ? directorMenu : mdNotesOpen ? mdNotesMenu : filesMenu)
            .current?.querySelector<HTMLButtonElement>('button[aria-expanded=true]');
        open?.focus({ preventScroll: true });
        setExtras(false);
        setPartOpen(false);
        setSettingsOpen(false);
        setDirectorOpen(false);
        setMdNotesOpen(false);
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
  }, [extras, partOpen, settingsOpen, directorOpen, mdNotesOpen]);

  // Apply playback rate & volume boost levels
  useEffect(() => {
    if (audio.current) {
      audio.current.playbackRate = rate;
      audio.current.preservesPitch = true;
    }
    if (mixAudio.current && fullMixTrack) {
      const [mixTempo] = trackTiming(fullMixTrack);
      mixAudio.current.playbackRate = Math.min(2, Math.max(0.25, rate * (trackTempo / mixTempo)));
      mixAudio.current.preservesPitch = true;
    }
    if (usesPiano) return;
    if (!boostPipeline.current) boostPipeline.current = createAudioBoostPipeline();
    if (!corsDisabled && audio.current && (volumeBoost > 100 || effectiveAudioMode === 'blend')) {
      boostPipeline.current.ensureAttached(audio.current, mixAudio.current, volumeBoost, blendLevel, effectiveAudioMode === 'blend');
    } else {
      boostPipeline.current.updateLevels(audio.current, mixAudio.current, volumeBoost, blendLevel, effectiveAudioMode === 'blend');
    }
  }, [rate, track, trackTempo, fullMixTrack, blendLevel, trackTiming, volumeBoost, effectiveAudioMode, corsDisabled, usesPiano]);

  useEffect(() => {
    if (usesPiano && piano) mixer.current?.setRecording(piano.mix);
  }, [usesPiano, piano]);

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
    const activeMode: 'audio' | 'scroll' = playing ? 'audio' : 'scroll';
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
  }, [isMoving, playing, song.id, partTrack?.label, usesPiano, pianoFocus, memberInfo?.token, memberInfo?.name, readSettingAccount, saveSettingAccount]);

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
      if (!sound.current || sound.current.state === 'closed') sound.current = new AudioContext();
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
    lastBeatKey.current = '';
    updateTime(next);
    if (effectiveAudioMode === 'blend' && mixAudio.current && fullMixTrack && mixAudio.current.readyState >= 1) {
      mixAudio.current.currentTime = cap(toTrack(toScore(next), fullMixTrack), mixAudio.current.duration);
    }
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
    if (usesPiano && piano && audio.current) {
      const context = getSound();
      if (!context) {
        setError('Piano playback couldn’t start. Choose Recordings in Practice settings or try again.');
        return;
      }
      mixer.current ??= piano.connect(context, audio.current, piano.mix);
      // A count-in can finish after the first pass has changed the mix.
      mixer.current.setLevels(latestLevels.current, volumeBoost);
    } else if (metronomeOn) getSound();
    if (!usesPiano) {
      if (!boostPipeline.current) boostPipeline.current = createAudioBoostPipeline();
      if (!corsDisabled && audio.current && (volumeBoost > 100 || effectiveAudioMode === 'blend')) {
        boostPipeline.current.ensureAttached(audio.current, mixAudio.current, volumeBoost, blendLevel, effectiveAudioMode === 'blend');
      }
    }
    boostPipeline.current?.resumeContext();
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
    if (countdown !== undefined) { stopCount(); return; }
    if (silentPlaying) {
      setSilentPlaying(false);
      return;
    }
    if (!musicOn) {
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
      if (playing) {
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

  // Trigger beat-locked metronome click cleanly from scoreTime
  const fireBeatMetronome = useCallback((currentScoreTime: number) => {
    if (!metronomeOn || !chart) return;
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
  }, [metronomeOn, chart]);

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
      const dt = lastTs === undefined ? 0 : Math.min(0.08, (now - lastTs) / 1000);
      lastTs = now;
      // The score is the clock while silent. Re-read it after every scrub,
      // bookmark jump or director cue, without constantly seeking paused audio.
      let currentScore = lastPosition.current + dt * rate * trackTempo;
      const { a, b, enabled } = loopRef.current;
      const wrapped = enabled && a !== null && b !== null && currentScore >= b;
      if (wrapped) {
        currentScore = a;
        lastBeatKey.current = '';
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
      fireBeatMetronome(currentScore);
      frame = requestAnimationFrame(step);
    };

    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [silentPlaying, chart, duration, rate, trackTempo, toScore, toTrack, fireBeatMetronome, completePass]);

  // Independent Metronome when paused (waits for chart tempo to resolve when switching songs)
  useEffect(() => {
    if (!metronomeOn || playing || silentPlaying || countdown !== undefined || chartStatus === 'loading') return;
    const context = getSound();
    let beatIdx = 0;
    if (context) playMetronomeClick(context, true);
    const effectiveBpm = currentBpm * rate * trackTempo;
    const intervalMs = Math.max(180, Math.round(60000 / Math.max(20, effectiveBpm)));
    const timerId = window.setInterval(() => {
      beatIdx = (beatIdx + 1) % currentBeatsPerBar;
      const ctx = getSound();
      if (ctx) playMetronomeClick(ctx, beatIdx === 0);
    }, intervalMs);
    return () => window.clearInterval(timerId);
  }, [metronomeOn, playing, silentPlaying, countdown, chartStatus, currentBpm, currentBeatsPerBar, rate, trackTempo]);

  // Audio playback RAF loop (blend sync, loop wrapping, and metronome click)
  useEffect(() => {
    if (!playing) return;
    const needsRaf = loop.enabled || effectiveAudioMode === 'blend' || (metronomeOn && Boolean(chart));
    if (!needsRaf) return;
    let frame: number;
    const watch = () => {
      checkLoop();
      const primary = audio.current;
      if (primary && !primary.paused && currentTrack.current.key === track.key) {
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
        fireBeatMetronome(currentScoreTime);
      }
      frame = requestAnimationFrame(watch);
    };
    frame = requestAnimationFrame(watch);
    return () => cancelAnimationFrame(frame);
  }, [playing, loop.enabled, effectiveAudioMode, metronomeOn, chart, fullMixTrack, track.key, toScore, toTrack, fireBeatMetronome]);

  function selectDrill(next: typeof drill) {
    if (run?.plan.alternate) updateRun({ ...run, plan: { ...run.plan, alternate: false } });
    setDrill(next);
  }

  function switchSource(usePiano: boolean) {
    if (usePiano === pianoPreference && usePiano === usesPiano) return;
    stopCount();
    updateRun(null);
    setCompleted(undefined);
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
    const player = audio.current;
    const { a, b, enabled } = loopRef.current;
    if (player && !player.paused && enabled && a !== null && b !== null && toScore(player.currentTime) >= b) {
      const target = toTrack(a);
      player.currentTime = target;
      lastPosition.current = resume.current = a;
      setTime(target);
      lastBeatKey.current = '';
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
    if (plan.countIn) startCount(from, musicOn ? 'audio' : 'silent', plan.speed);
    else if (musicOn) play();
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
      scoreTime: lastPosition.current,
      playing,
      autoScrolling: silentPlaying,
      rate,
      loop,
      leaderName: memberInfo.name,
      leaderRole: memberInfo.roleTitle || 'Music Director',
      sentAt: Date.now(),
      ...overrides,
    };
    void realtimeChannel.current.send({ type: 'broadcast', event: 'md-sync', payload: packet });
  }, [broadcasting, memberInfo, song.id, song.title, measure, playing, silentPlaying, rate, loop]);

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
    if (Math.abs(lastPosition.current - target) > (moving ? .32 : .02)) seek(toTrack(target));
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

  const selectedSpeed = speedDraft ?? (usesPiano ? requestedRate : rate);
  function changeSpeed(speed: number) {
    setSpeedDraft(undefined);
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
    if (trainerOpen || settingsOpen || partOpen || mdNotesOpen || directorOpen || extras || originalDialog.current?.open ||
      event.altKey || event.metaKey || event.ctrlKey || event.defaultPrevented || event.isComposing ||
      target?.closest('input, textarea, select, [contenteditable], [role=slider], dialog, [role=dialog]')) return;
    if (event.code === 'Space' && target?.closest('button, a, summary, [role=button]')) return;
    const key = event.key.toLowerCase();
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
    else return;
    event.preventDefault();
  };
  useEffect(() => {
    const keyboard = (event: KeyboardEvent) => shortcuts.current(event);
    window.addEventListener('keydown', keyboard);
    return () => window.removeEventListener('keydown', keyboard);
  }, []);
  useEffect(() => {
    if (fullscreen) {
      setControlsOpen(false);
      setPartOpen(false);
      setSettingsOpen(false);
      setExtras(false);
      setDirectorOpen(false);
      setMdNotesOpen(false);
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
  const displayedBpm = Math.round(currentBpm * rate * trackTempo);

  // Following a queued measure can scroll the paper on the first frame.
  // Only a manual scroll or playback should hide song controls.
  const compactControls = fullscreen || isMoving || (scoreScrolled && (!follow || view === 'lyrics'));
  const hideTopBar = compactControls && !controlsOpen && !extras && !partOpen && !directorOpen && !mdNotesOpen;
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
  const voiceControls = (settingsOpen && settingsPane === 'Mixer') || partOpen ? (
    <div className="vu-voice-controls">
      {hasVoices && <p className="vu-popover-label">Voice part</p>}
      <div className="vu-popover-parts">
        {usesPiano ? ['Full', ...(piano?.mix.tracks.keys() ?? [])].map(label => (
          <button key={label} type="button" className="vu-popover-part-btn"
            aria-pressed={pianoFocus === label} onClick={() => {
              setDrill('mix');
              setPianoFocus(label);
              rememberPart(label);
              if (partOpen) setPartOpen(false);
            }}>{label}</button>
        )) : regular.map(file => (
          <button key={file.key} type="button" className="vu-popover-part-btn"
            aria-pressed={partTrack?.key === file.key}
            onClick={() => switchAudioTrack(file, isFullLabel(file.label) ? 'part' : audioMode, partOpen)}>
            {formatPartLabel(file.label)}
          </button>
        ))}
      </div>
      {canMixWithFull && !usesPiano && (
        <div className="vu-popover-section">
          <p className="vu-popover-label">Track</p>
          <div className="vu-mix-segmented" role="group" aria-label="Track balance">
            <button type="button" aria-pressed={effectiveAudioMode === 'part'}
              onClick={() => switchAudioTrack(partTrack, 'part', false)}>My part</button>
            <button type="button" aria-pressed={effectiveAudioMode === 'blend'}
              onClick={() => switchAudioTrack(partTrack, 'blend', false)}>
              <Layers size={12} /> Blend
            </button>
            <button type="button" aria-pressed={effectiveAudioMode === 'full'}
              onClick={() => switchAudioTrack(partTrack, 'full', false)}>Full</button>
          </div>
          {effectiveAudioMode === 'blend' && (
            <label className="vu-blend-slider">
              <span>Full background</span>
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

  return (
    <div className="vu-song" data-pending-layout={layoutPending || undefined}>
      {compactControls && (
        <button className="vu-score-controls-handle" type="button"
          aria-controls="vu-song-controls" aria-expanded={controlsOpen}
          aria-label={controlsOpen ? 'Hide song controls' : 'Show song controls'}
          onPointerDown={event => {
            controlsDragStart.current = event.clientY;
            swipeOpened.current = false;
            event.currentTarget.setPointerCapture(event.pointerId);
          }}
          onPointerUp={event => {
            const start = controlsDragStart.current;
            controlsDragStart.current = undefined;
            if (start !== undefined && event.clientY - start > 18) {
              swipeOpened.current = true;
              setControlsOpen(true);
            }
          }}
          onClick={() => { if (!swipeOpened.current) setControlsOpen(!controlsOpen); swipeOpened.current = false; }}>
          <span>{song.title}</span>
          <span>{musicOn ? partButtonLabel : 'Silent'} · {chart
            ? (activeSectionEntry ? activeSectionEntry[1] + ' · ' : '') + 'm. ' + measure
            : formatTime(time) + ' / ' + formatTime(duration)}</span>
          <ChevronDown size={17} aria-hidden="true" />
        </button>
      )}
      <header id="vu-song-controls" className={hideTopBar ? 'vu-song-head is-hidden' : 'vu-song-head'} hidden={hideTopBar || undefined} aria-hidden={hideTopBar || undefined}>
          <div className="vu-song-main-row">
            <div className="vu-song-title-group">
              <h1>{song.title}</h1>
              {onEditSong && (
                <button type="button" className="vu-icon-btn" aria-label={`Edit ${song.title}`} title="Edit or delete song"
                  onClick={onEditSong}>
                  <Pencil size={15} />
                </button>
              )}
              {song.collection && song.collection !== 'Fall 2026' && (
                <span className="vu-collection-badge">{song.collection}</span>
              )}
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
                  <span>{syncWithMd ? `Synced · ${liveLeader.name.split(' ')[0]}` : `Sync w/ ${liveLeader.name.split(' ')[0]}`}</span>
                </button>
              )}
            </div>

            <div className="vu-song-actions">
              <div className="vu-part-menu" ref={partMenu}>
                <button type="button" className="vu-part-trigger" aria-expanded={partOpen}
                  aria-label={`Choose voice part or recording (${partButtonLabel})`}
                  aria-haspopup="dialog"
                  onClick={() => setPartOpen(!partOpen)}>
                  <AudioLines size={15} aria-hidden="true" />
                  <span>{partButtonLabel}</span>
                  <ChevronDown size={14} aria-hidden="true" />
                </button>
                {partOpen && (
                  <div className="vu-popover vu-part-popover" role="dialog" aria-label="Choose voice part">
                    <div className="vu-popup-head">
                      <strong>Sound</strong>
                      <button type="button" aria-label="Close voice parts" onClick={() => setPartOpen(false)}><X size={18} /></button>
                    </div>
                    {voiceControls}
                    {hasMixer && <button type="button" className="vu-open-mix" onClick={() => showPane('Mixer')}>
                      <SlidersHorizontal size={16} aria-hidden="true" /> Voice mixer
                    </button>}
                    <div className="vu-popover-section">
                      <p className="vu-popover-label">Other recordings</p>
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
                        {originals.length === 0 && (
                          <a className="vu-popover-part-btn vu-original-search" target="_blank" rel="noopener noreferrer"
                            href={`https://www.youtube.com/results?search_query=${encodeURIComponent(song.title + ' original song')}`}
                            onClick={pausePracticeForOriginal}>
                            Find original on YouTube
                          </a>
                        )}
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {hasLyrics && (
                <div className="vu-view-tabs" role="group" aria-label="View mode">
                  <button type="button" aria-pressed={view === 'sheet'} onClick={() => setView('sheet')}>Score</button>
                  <button type="button" aria-pressed={view === 'lyrics'} onClick={() => setView('lyrics')}>Lyrics</button>
                </div>
              )}

              {useEngravedScore && view === 'sheet' && !useSvgPartSheet && (
                <select className="vu-layout-select" aria-label="Systems per page" value={pageMode}
                  onChange={event => changeLayout(event.target.value === 'legacy' ? 'legacy' : event.target.value === '1' ? 1 : 2)}>
                  <option value={1}>1 system</option>
                  <option value={2}>2 systems</option>
                  {hasLegacyNotes && <option value="legacy">Earlier notes</option>}
                </select>
              )}
            </div>

            <div className="vu-song-secondary">
              {hasMdNotes && (
                <div className="vu-files-menu" ref={mdNotesMenu}>
                  <button type="button" className="vu-icon-btn" aria-label="Director notes and recaps" title="Director notes & recaps"
                    aria-expanded={mdNotesOpen} onClick={() => setMdNotesOpen(o => !o)}>
                    <MessageSquareQuote size={16} />
                  </button>
                  {mdNotesOpen && (
                    <div className="vu-popover vu-mdnotes-read-popover" role="dialog" aria-label="Director notes">
                      <div className="vu-popup-head">
                        <strong>Director notes</strong>
                        <button type="button" aria-label="Close director notes" onClick={() => setMdNotesOpen(false)}><X size={18} /></button>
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
                            <button key={m.measure} type="button" onClick={() => { seekMeasure(m.measure); setMdNotesOpen(false); }}>
                              <strong>m. {m.measure}</strong> {m.label}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {activeDirectorMode && (
                <div className="vu-part-menu" ref={directorMenu}>
                  <button
                    type="button"
                    className={broadcasting ? 'vu-director-trigger is-live' : 'vu-director-trigger'}
                    aria-expanded={directorOpen}
                    onClick={() => {
                      setDirectorOpen(open => !open);
                      if (!DirectorPanel && !directorOpen) {
                        void import('./DirectorPanel').then(module => setDirectorPanel(() => module.DirectorPanel)).catch(() => {
                          setDirectorOpen(false);
                          setNotice('Director tools couldn’t load. Check your connection and try again.');
                        });
                      }
                    }}
                  >
                    <Radio size={14} />
                    <span>{broadcasting ? 'Live MD' : 'MD'}</span>
                  </button>
                  {directorOpen && !DirectorPanel && <div className="vu-popover" role="status">Loading director tools…</div>}
                  {directorOpen && DirectorPanel && (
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
                      onClose={() => setDirectorOpen(false)}
                    />
                  )}
                </div>
              )}

              <div className="vu-files-menu" ref={filesMenu}>
                <button type="button" className="vu-icon-btn" aria-label="Download files" title="Download files"
                  aria-expanded={extras} onClick={() => setExtras(!extras)}>
                  <Download size={16} />
                </button>
                {extras && <SongFiles files={[
                  ...song.files.filter(file => file.key !== brokenSituationsPdf),
                  ...(renderedScore ? [{ ...renderedScore, label: engraved?.legacy ? 'Earlier layout' :
                    engraved?.layout === 1 ? 'Full score · 1 system' : 'Full score · 2 systems' }] : []),
                ]} close={() => setExtras(false)} />}
              </div>
            </div>
          </div>

          {chart && chart.sections.length > 0 && (
            <div className="vu-section-strip" role="group" aria-label="Song sections">
              {chart.sections.map(([start, name]) => {
                const isActive = activeSectionEntry?.[0] === start;
                return (
                  <button key={start + ':' + name} type="button" className="vu-section-tab"
                    aria-current={isActive ? 'true' : undefined}
                    onClick={() => { setFollow(true); setControlsOpen(false); seekMeasure(start); }}>
                    <small aria-hidden="true">{start}</small>{name}
                  </button>
                );
              })}
            </div>
          )}
      </header>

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
        ref={audio}
        src={canPlayAudio ? fileUrl(track.key) : undefined}
        crossOrigin={corsDisabled ? undefined : 'anonymous'}
        preload="metadata"
        onLoadedMetadata={loaded}
        onTimeUpdate={tick}
        onPlay={() => { setPlaying(true); setSilentPlaying(false); }}
        onPause={() => { setPlaying(false); mixAudio.current?.pause(); }}
        onWaiting={() => { setLoading(true); mixAudio.current?.pause(); }}
        onCanPlay={() => setLoading(false)}
        onPlaying={() => setLoading(false)}
        onEnded={() => {
          mixAudio.current?.pause();
          const { a, b, enabled } = loopRef.current;
          if (enabled && a !== null && b !== null) {
            seek(toTrack(a));
            if (completePass()) play();
          } else { setPlaying(false); lastPosition.current = 0; }
        }}
        onError={() => {
          if (!canPlayAudio) return;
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

      {chart && view === 'lyrics' ? (
        <PracticeGuide chart={chart} sections={lyricSections} measure={measure} seek={seekScore} setLoop={practiceRange}
          train={trainerAvailable ? (start, end) => setTrainer({ selection: [start, end] }) : undefined}
          onScrollChange={setScoreScrolled} />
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
            onScrollChange={setScoreScrolled}
          />
        </Suspense>
      ) : displayScore ? (
        <Suspense fallback={scorePlaceholder}>
          <Score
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
            onScrollChange={setScoreScrolled}
            currentTime={scoreTime}
            duration={duration}
          />
        </Suspense>
      ) : useEngravedScore && !scoreFailed ? (
        scorePlaceholder
      ) : useEngravedScore && scoreFailed && !canPlayAudio ? (
        <div className="vu-empty-score" role="alert">
          <p>Couldn't open this score.</p>
          <button type="button" onClick={retryScore}>Try again</button>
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
          piano={usesPiano}
          voice={usesPiano && musicOn ? isolatedPart : undefined}
          start={startTraining}
          close={() => setTrainer(undefined)}
        />
      )}

      <div className="vu-transport" data-settings-open={settingsOpen || undefined} data-compact={fullscreen} aria-label="Playback controls">
        {loop.a !== null && (
          <div className="vu-active-loop-bar">
            <span>
              <Repeat2 size={13} aria-hidden="true" />
              {loop.b === null
                ? pendingLoopMeasure !== null
                  ? `From m. ${pendingLoopMeasure} · Tap end measure`
                  : `Loop start set (${formatLoopTime(toTrack(loop.a))})`
                : loopMeasures
                  ? `${loop.enabled ? 'Loop' : 'Paused'} · m. ${loopMeasures[0]}${loopMeasures[1] === loopMeasures[0] ? '' : '–' + loopMeasures[1]}`
                  : `${loop.enabled ? 'Loop' : 'Paused'} · ${formatLoopTime(toTrack(loop.a))}–${formatLoopTime(toTrack(loop.b))}`}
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
                <RotateCcw size={14} aria-hidden="true" />
              </button>
            )}
            {loop.b !== null && (
              <button
                type="button"
                aria-label={loop.enabled ? 'Pause loop' : 'Resume loop'}
                title={loop.enabled ? 'Pause loop' : 'Resume loop'}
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
                {loop.enabled ? <Pause size={13} aria-hidden="true" /> : <Play size={13} aria-hidden="true" />}
              </button>
            )}
            <button
              type="button"
              aria-label="Clear loop"
              title="Clear loop"
              onClick={cancelPendingLoop}
            >
              <X size={13} aria-hidden="true" />
            </button>
          </div>
        )}

        {completed && !error && !notice && !followingLeader && loop.a === completed.a && loop.b === completed.b && (
          <div className="vu-player-error" role="status">
            {completed.plan.passes} passes complete.{' '}
            <button type="button" onClick={() => startTraining(completed.plan, completed.a, completed.b)}>Repeat drill</button>{' '}
            <button type="button" onClick={() => setCompleted(undefined)}>Dismiss</button>
          </div>
        )}
        {scoreFailed && useEngravedScore && dismissedLayout !== pageMode && !notice && !error && !completed && (displayScore || canPlayAudio || useSvgPartSheet) && (
          <div className="vu-player-error" role="status">
            {displayScore ? 'That page layout is unavailable.' : 'Full score unavailable.'}{' '}
            <button type="button" onClick={retryScore}>Try again</button>{' '}
            <a href={fileUrl(scoreSource.key)} download={scoreSource.name}>Open original</a>{' '}
            <button type="button" onClick={() => setDismissedLayout(pageMode)}>Dismiss</button>
          </div>
        )}
        {notice && !error && <div className="vu-player-error" role="status">
          {notice} <button type="button" onClick={() => setNotice('')}>Dismiss</button>
        </div>}
        {error && <div className="vu-player-error" role="alert">{error} <button type="button" onClick={() => {
          resume.current = lastPosition.current;
          setError('');
          audio.current?.load();
        }}>Reload</button> <button type="button" onClick={() => setError('')}>Dismiss</button></div>}

        <button type="button" className="vu-play" aria-keyshortcuts="K Space"
          aria-label={countdown !== undefined ? 'Cancel count-in' : isMoving ? 'Pause' : 'Play'}
          disabled={!canPlayAudio && !duration}
          title={!canPlayAudio ? (duration ? 'Scroll silently' : 'No playable track or timing') : undefined}
          onClick={togglePlay}>
          {countdown !== undefined ? <strong>{countdown}</strong> : loading && playing ? <span className="vu-spinner" aria-label="Buffering" /> : isMoving ? <Pause fill="currentColor" /> : <Play fill="currentColor" />}
        </button>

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
                onClick={() => seekScore(mark.time)} />;
            })}
            <input aria-label="Playback position" aria-valuetext={formatTime(time)} type="range" min="0" max={duration || 1} step="0.05"
              disabled={!duration && !chart} value={Math.min(time, duration || 180)} onChange={event => jumpToTrackTime(Number(event.target.value))}
              style={{ '--progress': timeline + '%' } as React.CSSProperties} />
          </div>
          <span>{formatTime(duration)}</span>
        </div>

        <div className="vu-transport-controls">
          <div className="vu-transport-left">
            {!fullscreen && !musicOn && (
              <span className="vu-status-chip"><VolumeX size={12} /> Silent · {displayedBpm} BPM</span>
            )}
            {!fullscreen && musicOn && metronomeOn && (
              <span className="vu-status-chip"><Volume2 size={12} /> {displayedBpm} BPM</span>
            )}
            {!fullscreen && musicOn && !metronomeOn && volumeBoost > 100 && (
              <span className="vu-status-chip"><Volume2 size={12} /> {volumeBoost}%</span>
            )}
          </div>

          <div className="vu-play-group">
            <button type="button" className="vu-trainer-trigger" aria-label="Loop trainer" aria-keyshortcuts="L" aria-haspopup="dialog"
              title={followingLeader ? 'Leave leader sync to practice a loop' : 'Loop trainer (L)'}
              disabled={!trainerAvailable} aria-expanded={trainerOpen} data-looping={loop.enabled} onClick={openTrainer}>
              <Repeat2 size={18} /><span>Loop</span>
            </button>
            <button type="button" className={musicOn ? 'vu-music-toggle-btn is-on' : 'vu-music-toggle-btn is-off'}
              disabled={!canPlayAudio} aria-keyshortcuts="M"
              aria-label={!canPlayAudio ? 'No audio available' : musicOn ? 'Turn music off (auto-scroll only)' : 'Turn music on'}
              title={!canPlayAudio ? 'No recording available' : musicOn ? 'Music on. Click to switch to silent auto-scroll' : 'Music off (auto-scroll only). Click to turn music on'}
              aria-pressed={musicOn}
              onClick={toggleMusicOn}>
              {musicOn ? <Volume2 size={18} /> : <VolumeX size={18} />}
            </button>
          </div>

          <div className="vu-play-tools" ref={settingsMenu}>
            <button type="button" className="vu-speed-trigger" aria-label="Adjust playback speed" title="Adjust playback speed"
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
                  <div className="vu-setting-block">
                    <div className="vu-setting-row-head">
                      <span>Speed</span>
                      <strong>{Math.round(selectedSpeed * 100)}%{chart && ' · ' + displayedBpm + ' BPM'}</strong>
                    </div>
                    <div className="vu-speed-control">
                      <button type="button" aria-label="Decrease playback speed" disabled={selectedSpeed <= .25}
                        onClick={() => changeSpeed(selectedSpeed - .05)}><Minus size={15} /></button>
                      <input type="range" aria-label="Playback speed" min={25} max={200} step={5}
                        value={Math.round(selectedSpeed * 100)} aria-valuetext={Math.round(selectedSpeed * 100) + '%'}
                        onPointerDown={() => setSpeedDraft(selectedSpeed)}
                        onPointerCancel={() => setSpeedDraft(undefined)}
                        onPointerUp={event => changeSpeed(Number(event.currentTarget.value) / 100)}
                        onBlur={() => setSpeedDraft(undefined)}
                        onChange={event => {
                          const value = Number(event.target.value) / 100;
                          // Rendering a new piano mix for every pixel of a drag
                          // stalls the player. Keyboard changes still apply now.
                          if (speedDraft !== undefined) setSpeedDraft(value);
                          else changeSpeed(value);
                        }} />
                      <button type="button" aria-label="Increase playback speed" disabled={selectedSpeed >= 2}
                        onClick={() => changeSpeed(selectedSpeed + .05)}><Plus size={15} /></button>
                    </div>
                    <div className="vu-speed-pills">
                      {rates.map(value => (
                        <button key={value} type="button" aria-pressed={selectedSpeed === value}
                          onClick={() => changeSpeed(value)}>
                          {Math.round(value * 100) + '%'}
                        </button>
                      ))}
                    </div>
                  </div>

                  {usesPiano && rate !== requestedRate && (
                    <p className="vu-piano-speed-status" role="status">
                      {speedFailed ? 'The piano mix could not load at that speed.' : 'Switching to ' + Math.round(requestedRate * 100) + '%…'}
                    </p>
                  )}

                  <div className="vu-setting-toggles">
                    <button type="button" disabled={!canPlayAudio} aria-pressed={musicOn} onClick={toggleMusicOn}>
                      {!canPlayAudio ? 'No recording' : musicOn ? 'Music on' : 'Music off'}
                    </button>
                    <button type="button" aria-pressed={run?.plan.countIn ?? countIn} onClick={() => {
                      const next = !(run?.plan.countIn ?? countIn);
                      if (run) updateRun({ ...run, plan: { ...run.plan, countIn: next } });
                      setCountIn(next);
                      saveSettingAccount('count-in', next);
                    }}>Count in</button>
                    <button type="button" aria-pressed={metronomeOn} onClick={() => {
                      const next = !metronomeOn;
                      if (next) getSound();
                      lastBeatKey.current = '';
                      setMetronomeOn(next);
                      saveSettingAccount('metronome', next);
                    }}>Metronome</button>
                  </div>

                  <div className="vu-setting-block">
                    <span>Skip</span>
                    <div className="vu-setting-toggles vu-setting-skip">
                      <button type="button" disabled={!duration || time <= 0} aria-label="Back five seconds" onClick={() => jumpToTrackTime(time - 5)}>
                        <RotateCcw size={15} aria-hidden="true" /> Back 5s
                      </button>
                      <button type="button" disabled={!duration || time >= duration} aria-label="Forward five seconds" onClick={() => jumpToTrackTime(time + 5)}>
                        <RotateCw size={15} aria-hidden="true" /> Forward 5s
                      </button>
                    </div>
                  </div>

                  <button className="vu-panel-trainer" type="button" aria-label="Open loop trainer" disabled={!trainerAvailable} onClick={openTrainer}>
                    <Repeat2 size={17} /> Loop trainer
                  </button>
                  <div className="vu-setting-keys">
                    <span><kbd>K</kbd> Play / pause</span>
                    <span><kbd>F</kbd> Fullscreen</span>
                    <span><kbd>B</kbd> Bookmark</span>
                    <span><kbd>M</kbd> Sound</span>
                    <span><kbd>L</kbd> Loop trainer</span>
                    <span><kbd>←</kbd><kbd>→</kbd> Skip 5s</span>
                  </div>
                </>}
                {settingsPane === 'Mixer' && <>
                  {scoreSource ? <div className="vu-setting-block vu-mixer-settings">
                    {hasRecording && (
                      <div className="vu-mix-segmented" role="group" aria-label="Playback source">
                        <button type="button" aria-pressed={pianoPreference} onClick={() => switchSource(true)}>Piano</button>
                        <button type="button" aria-pressed={!pianoPreference} onClick={() => switchSource(false)}>Recordings</button>
                      </div>
                    )}
                    {voiceControls}
                    {pianoPreference && (piano ? (
                      <>
                        {usesPiano && <>
                          {isolatedPart && (
                            <div className="vu-drill-modes">
                              <span>{alternating ? 'Alternating ' : 'Practice '}{isolatedPart}</span>
                              <div className="vu-mix-segmented" role="group" aria-label={'Practice ' + isolatedPart}>
                                <button type="button" aria-pressed={!alternating && drill === 'mix'} onClick={() => selectDrill('mix')}>My mix</button>
                                <button type="button" aria-pressed={!alternating && drill === 'solo'} onClick={() => selectDrill('solo')}>Just me</button>
                                <button type="button" aria-pressed={!alternating && drill === 'minus'} onClick={() => selectDrill('minus')}>Without me</button>
                              </div>
                            </div>
                          )}
                          {Object.entries(pianoLevels).map(([label, level]) => (
                            <label className="vu-mixer-level" key={label}>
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
                          <button type="button" className="vu-mixer-reset" onClick={() => {
                            selectDrill('mix');
                            setMixLevels({});
                            saveSettingAccount('score-part:mixer:' + song.id, {});
                          }}>Reset mix</button>
                        </>}
                        {!usesPiano && <p role="status">Pause playback to switch to piano.</p>}
                      </>
                    ) : <p role="status">{pianoFailed || speedFailed ? 'Piano is unavailable for this score.' : 'Piano will be ready shortly.'}</p>)}
                  </div> : voiceControls}
                  <div className="vu-setting-block">
                    <div className="vu-setting-row-head">
                      <span>Volume boost</span>
                      <strong>{volumeBoost}%</strong>
                    </div>
                    <div className="vu-volume-boost-row">
                      <input
                        type="range"
                        aria-label="Volume boost percentage"
                        min={0}
                        max={1000}
                        step={10}
                        value={volumeBoost}
                        onChange={event => {
                          const val = Number(event.target.value);
                          setVolumeBoost(val);
                          saveSettingAccount('volume-boost', val);
                        }}
                      />
                    </div>
                    <div className="vu-speed-pills">
                      {[100, 200, 350, 500, 800].map(preset => (
                        <button
                          key={preset}
                          type="button"
                          aria-pressed={volumeBoost === preset}
                          onClick={() => {
                            setVolumeBoost(preset);
                            saveSettingAccount('volume-boost', preset);
                          }}
                        >
                          {preset}%
                        </button>
                      ))}
                    </div>
                  </div>
                </>}
                {settingsPane === 'Score' && <>
                  {scoreSource && <PageOptions mode={pageMode} change={changeLayout} hasLegacy={hasLegacyNotes} />}
                  {(displayScore || useSvgPartSheet || hasLyrics) && <div className="vu-setting-toggles">
                    <button type="button" aria-pressed={follow} onClick={() => {
                      setFollow(!follow);
                      setView('sheet');
                    }}>Follow score</button>
                    {hasLyrics && <button type="button" aria-pressed={view === 'lyrics'} onClick={() => {
                      setView(view === 'lyrics' ? 'sheet' : 'lyrics');
                      closeSettings();
                    }}>Lyrics</button>}
                  </div>}
                  {(scores.length > 1 || (hasParts && displayScore)) && (
                    <div className="vu-setting-block">
                      <span>Sheet music</span>
                      <div className="vu-setting-loop">
                        {hasParts && displayScore && notationPart && (
                          <button type="button" aria-pressed={useSvgPartSheet} onClick={() => {
                            setView('sheet');
                            setShowPartSheet(!useSvgPartSheet);
                            setSettingsOpen(false);
                          }}>
                            {useSvgPartSheet ? 'Show full score' : 'Show ' + notationPart + ' only'}
                          </button>
                        )}
                        {scores.length > 1 && scores.map(item => (
                          <button key={item.key} type="button" aria-pressed={!useSvgPartSheet && score?.key === item.key}
                            onClick={() => {
                              if (score?.key !== item.key) setRawChart(undefined);
                              setShowPartSheet(false);
                              setView('sheet');
                              setScore(item);
                              setSettingsOpen(false);
                            }}>
                            {item.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </>}
                {settingsPane === 'Markers' && <>
                  <div className="vu-setting-block">
                    <div className="vu-setting-row-head">
                      <span>Bookmarks ({bookmarks.length})</span>
                      <button type="button" aria-keyshortcuts="B" disabled={flaggedHere || (!duration && !chart)} onClick={addCurrentBookmark}>
                        <Bookmark size={12} /> {flaggedHere ? 'Flagged' : 'Flag here'}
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
                  <div className="vu-setting-block">
                    <span>Quick loops</span>
                    {followingLeader && <p>Leave leader sync to practice a loop.</p>}
                    {!followingLeader && chart && totalMeasures > 0 && (
                      <div className="vu-loop-presets" role="group" aria-label="Quick loops">
                        {[1, 4, 8].map(length => {
                          const end = measure + length - 1;
                          if (end > totalMeasures) return null;
                          return <button type="button" key={length} onClick={() => {
                            loopMeasureSpan(measure, end);
                            setSettingsOpen(false);
                          }}>{length === 1 ? 'This bar' : length + ' bars'}</button>;
                        })}
                      </div>
                    )}
                    {!followingLeader && <div className="vu-setting-loop">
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
                      {loop.a !== null && <button type="button" onClick={cancelPendingLoop}>Clear</button>}
                    </div>}
                    <div className="vu-setting-loop">
                      <button type="button" disabled={!trainerAvailable} onClick={openTrainer}>
                        <Repeat2 size={15} /> Open loop trainer
                      </button>
                    </div>
                  </div>
                  {mdData.marks.length > 0 && !isDirectorCapable && (
                    <div className="vu-setting-toggles">
                      <button type="button" aria-pressed={showMdMarks} onClick={() => {
                        const next = !showMdMarks;
                        setShowMdMarks(next);
                        saveSettingAccount('show-md-marks', next);
                      }}>Director marks</button>
                    </div>
                  )}

                  {isDirectorCapable && (
                    <div className="vu-setting-block">
                      <span>Director tools</span>
                      <div className="vu-setting-toggles">
                        <button type="button" aria-pressed={directorMode} onClick={() => {
                          const next = !directorMode;
                          setDirectorMode(next);
                          saveSettingAccount('director-mode', next);
                        }}>MD toolbar</button>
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
                            <Radio size={12} /> {syncWithMd ? 'Synced' : 'Sync with leader'}
                          </button>
                        )}
                      </div>
                    </div>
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
