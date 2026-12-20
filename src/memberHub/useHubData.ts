import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchSongs, readSetting, type Song } from '../rehearsal/catalog';
import { readMemberSession } from './session';
import { HubError, readHub, readHubMdSong, readPracticeData, readRehearsals,
  type HubState, type PracticeData, type RecommendedSongInfo, type Rehearsal } from './api';
import { fetchHubEvents, getLocalHubEvents } from './upcomingEvents';

type Companion = {
  songs: Song[];
  rehearsals: Rehearsal[] | null;
  practice: PracticeData | null;
  recommended: RecommendedSongInfo | null;
};
const empty: Companion = { songs: [], rehearsals: null, practice: null, recommended: null };
type Section = keyof Companion | 'account';
const names: Record<Section, string> = {
  songs: 'songs', rehearsals: 'schedule', practice: 'settings', recommended: 'director pick', account: 'account',
};

// Give pending edits priority when returning to the hub before a background save completes.
function withDeviceSettings(profile: PracticeData): PracticeData {
  const cached = readSetting<{ pending?: Record<string, unknown>; values?: Record<string, unknown> }>(
    'account:' + profile.memberId, {},
  );
  const settings = { ...profile.settings, ...cached.pending };
  const song = settings['last-song'];
  if (typeof song === 'string') settings['time:' + song] = cached.values?.['time:' + song];
  return { ...profile, settings };
}

export function useHubData(
  token: string, view: string, working: React.MutableRefObject<boolean>,
  onHub: (next: HubState) => void, onError: (error: unknown) => void,
) {
  const [data, setData] = useState(empty);
  const [failures, setFailures] = useState<Section[]>([]);
  const [loadingSongs, setLoadingSongs] = useState(true);
  const [events, setEvents] = useState(getLocalHubEvents);
  const [retry, setRetry] = useState(0);
  const revisions = useRef({ rehearsals: 0, recommended: 0, account: 0 });
  const overview = view === 'overview';
  const schedule = overview || view === 'rehearsals' || view === 'officers';
  const showEvents = overview || view === 'rehearsals';

  useEffect(() => {
    setData(empty);
    setLoadingSongs(true);
    setFailures([]);
  }, [token]);

  useEffect(() => {
    if (!showEvents) return;
    const controller = new AbortController();
    void fetchHubEvents(controller.signal).then(next => {
      if (!controller.signal.aborted) setEvents(next);
    }).catch(() => {});
    return () => controller.abort();
  }, [showEvents, retry]);

  useEffect(() => {
    if (!token) return;
    const controller = new AbortController();
    const { signal } = controller;
    let running = false;
    let refreshed = 0;
    const current = () => !signal.aborted && token === readMemberSession();
    const result = (section: Section, failed: boolean) => {
      setFailures(prev => prev.includes(section) === failed ? prev
        : failed ? [...prev, section] : prev.filter(x => x !== section));
    };

    // Settle each card as soon as its own request completes. Do not wait for
    // the media service or allow a slow refresh to overwrite a newer edit.
    async function load<T>(section: Section, request: Promise<T>, accept: (value: T) => void) {
      const revision = section === 'account' || section === 'recommended' || section === 'rehearsals' ? section : null;
      const started = revision && revisions.current[revision];
      try {
        const value = await request;
        if (!current() || (revision && revisions.current[revision] !== started)) return;
        accept(value);
        result(section, false);
      } catch (error) {
        if (!current()) return;
        if (error instanceof HubError && error.code === 'PT401') onError(error);
        else result(section, true);
      } finally {
        if (section === 'songs' && current()) setLoadingSongs(false);
      }
    }
    async function refresh(initial = false, force = false) {
      if (!current() || running || (!initial && (working.current || document.hidden ||
        !navigator.onLine || (!force && Date.now() - refreshed < 15000)))) return;
      running = true;
      refreshed = Date.now();
      const jobs: Promise<void>[] = [];
      if (!initial || retry) jobs.push(load('account', readHub(token), onHub));
      if (schedule) {
        jobs.push(load('songs', fetchSongs(signal), songs => setData(prev => ({ ...prev, songs }))));
        jobs.push(load('rehearsals', readRehearsals(token), rehearsals => setData(prev => ({ ...prev, rehearsals }))));
      }
      if (overview) {
        jobs.push(load('practice', readPracticeData(token, undefined, true), profile =>
          setData(prev => ({ ...prev, practice: withDeviceSettings(profile) }))));
        jobs.push(load('recommended', readHubMdSong(token), info =>
          setData(prev => ({ ...prev, recommended: info.recommendedSong }))));
      }
      await Promise.allSettled(jobs);
      running = false;
    }

    void refresh(true);
    const resume = () => void refresh();
    const online = () => void refresh(false, true);
    const interval = window.setInterval(resume, 90000);
    window.addEventListener('online', online);
    window.addEventListener('focus', resume);
    document.addEventListener('visibilitychange', resume);
    return () => {
      controller.abort();
      window.clearInterval(interval);
      window.removeEventListener('online', online);
      window.removeEventListener('focus', resume);
      document.removeEventListener('visibilitychange', resume);
    };
  }, [token, schedule, overview, retry, working, onHub, onError]);

  const setRehearsals = useCallback((rehearsals: Rehearsal[]) => {
    revisions.current.rehearsals++;
    setData(prev => ({ ...prev, rehearsals }));
  }, []);
  const setMdRecommended = useCallback((recommended: RecommendedSongInfo | null) => {
    revisions.current.recommended++;
    setData(prev => ({ ...prev, recommended }));
  }, []);
  const invalidateAccount = useCallback(() => { revisions.current.account++; }, []);
  const failed = failures.filter(key => key === 'account' ||
    (key === 'songs' || key === 'rehearsals' ? schedule : overview));
  return {
    ...data, events, loadingSongs, failed, failedLabels: failed.map(key => names[key]).join(', '),
    retryData: () => setRetry(n => n + 1), invalidateAccount, setRehearsals, setMdRecommended,
  };
}
