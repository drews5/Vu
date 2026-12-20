import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchSongs, type Song } from '../rehearsal/catalog';
import { withDeviceSettings } from '../rehearsal/practiceSync';
import { readMemberSession } from './session';
import { HubError, readHub, readHubMdSong, readPracticeData, readRehearsals,
  type FormBanner, type HubState, type PracticeData, type RecommendedSongInfo, type Rehearsal } from './api';
import { readHubBootstrap, type HubBootstrap } from './bootstrap';
import { fetchHubEvents, getLocalHubEvents } from './upcomingEvents';

export async function openHub(token: string, signal?: AbortSignal) {
  try {
    const seed = await readHubBootstrap(token, signal);
    return { hub: seed.hub, seed };
  } catch (error) {
    // Older database versions may not have the new RPC. Never fall back on an access error.
    if (!(error instanceof HubError) || error.code !== 'PGRST202' || signal?.aborted) throw error;
    return { hub: await readHub(token), seed: undefined };
  }
}

type Companion = {
  songs: Song[];
  rehearsals: Rehearsal[] | null;
  practice: PracticeData | null;
  recommended: RecommendedSongInfo | null;
  forms?: FormBanner[];
  liveNotice?: HubBootstrap['liveNotice'];
};
function snapshot(seed?: HubBootstrap): Omit<Companion, 'songs'> {
  return {
    rehearsals: seed?.rehearsals ?? null, practice: seed ? withDeviceSettings(seed.practice) : null,
    recommended: seed?.recommended ?? null, forms: seed?.forms, liveNotice: seed?.liveNotice,
  };
}

type Section = Exclude<keyof Companion, 'forms' | 'liveNotice'> | 'account';
const names: Record<Section, string> = {
  songs: 'songs', rehearsals: 'schedule', practice: 'settings', recommended: 'director pick', account: 'account',
};

export function useHubData(
  token: string, seed: HubBootstrap | undefined, view: string, working: React.MutableRefObject<boolean>,
  onHub: (next: HubState) => void, onError: (error: unknown) => void,
) {
  const [data, setData] = useState<Companion>({ songs: [], ...snapshot() });
  const [failures, setFailures] = useState<Section[]>([]);
  const [loadingSongs, setLoadingSongs] = useState(true);
  const [events, setEvents] = useState(getLocalHubEvents);
  const [retry, setRetry] = useState(0);
  const revisions = useRef({ rehearsals: 0, recommended: 0, account: 0 });
  const [identity, setIdentity] = useState('');
  const initial = token !== identity;
  const onForms = view === 'forms';
  const formsView = useRef(onForms);
  const changingFeed = formsView.current !== onForms;
  const showing = initial ? { songs: [], ...snapshot(seed) } : changingFeed ? { ...data, forms: undefined } : data;
  // A direct link can use the initial snapshot. Once the member switches
  // between editing forms and viewing notices, use the current link list.
  useEffect(() => {
    if (!changingFeed) return;
    formsView.current = onForms;
    setData(prev => ({ ...prev, forms: undefined }));
  }, [onForms, changingFeed]);

  useEffect(() => {
    setIdentity(token);
    setData({ songs: [], ...snapshot(seed) });
    setLoadingSongs(true);
    setFailures([]);
    setRetry(0);
  }, [token, seed]);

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

    async function refresh(first = false, force = false) {
      if (!current() || running || (!first && (working.current || document.hidden ||
        !navigator.onLine || (!force && Date.now() - refreshed < 15000)))) return;
      running = true;
      refreshed = Date.now();
      const jobs: Promise<void>[] = [];
      const revision = { ...revisions.current };
      let ids: string[] | Promise<string[]> | undefined = seed?.removedSongIds;
      if (seed && (!first || retry)) {
        const request = readHubBootstrap(token, signal);
        ids = request.then(next => next.removedSongIds);
        jobs.push(load('account', request, next => {
          onHub(next.hub);
          const update = snapshot(next);
          const editingForms = formsView.current;
          setData(prev => ({ ...prev, ...update,
            // The editor has its own poll and save lifecycle, which must
            // not be rolled back by a slower general dashboard refresh.
            forms: editingForms ? prev.forms : update.forms,
            rehearsals: revision.rehearsals === revisions.current.rehearsals ? update.rehearsals : prev.rehearsals,
            recommended: revision.recommended === revisions.current.recommended ? update.recommended : prev.recommended,
          }));
        }));
      } else if (!seed) {
        const requestedAt = Date.now();
        if (!first || retry) jobs.push(load('account', readHub(token), onHub));
        jobs.push(load('rehearsals', readRehearsals(token), rehearsals => setData(prev => ({ ...prev, rehearsals }))));
        jobs.push(load('practice', readPracticeData(token, undefined, true), profile =>
          setData(prev => ({ ...prev, practice: withDeviceSettings({ ...profile, requestedAt }) }))));
        jobs.push(load('recommended', readHubMdSong(token), info =>
          setData(prev => ({ ...prev, recommended: info.recommendedSong }))));
      }
      jobs.push(load('songs', fetchSongs(signal, ids), songs => setData(prev => ({ ...prev, songs }))));
      if (first || force) jobs.push(fetchHubEvents(signal).then(next => { if (current()) setEvents(next); }));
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
  }, [token, seed, retry, working, onHub, onError]);

  const setRehearsals = useCallback((rehearsals: Rehearsal[]) => {
    revisions.current.rehearsals++;
    setData(prev => ({ ...prev, rehearsals }));
  }, []);
  const setMdRecommended = useCallback((recommended: RecommendedSongInfo | null) => {
    revisions.current.recommended++;
    setData(prev => ({ ...prev, recommended }));
  }, []);
  const invalidateAccount = useCallback(() => { revisions.current.account++; }, []);
  const failed = failures.filter(key => key === 'account' || view === 'overview' ||
    ((key === 'songs' || key === 'rehearsals') && (view === 'rehearsals' || view === 'officers')));
  return {
    ...showing, events, loadingSongs: initial || loadingSongs, failed, failedLabels: failed.map(key => names[key]).join(', '),
    retryData: () => setRetry(n => n + 1), invalidateAccount, setRehearsals, setMdRecommended,
  };
}
