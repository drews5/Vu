import { formatTime, songPracticeUrl, type Song } from '../rehearsal/catalog';
import { normalizeBookmarks } from '../rehearsal/targets';
import { normalizeRecentSongs } from '../rehearsal/usage';
import type { PracticeData } from './api';

// Only offer songs in the current, account-filtered catalog. A remembered ID
// can outlive a removed arrangement or a director's replacement upload.
export function personalMusic(songs: Song[], practice: PracticeData | null) {
  const settings = practice?.settings ?? {};
  const ids = new Set([
    settings['last-song'], ...normalizeRecentSongs(settings['recent-songs']),
    ...normalizeRecentSongs(settings['score-part:recent-songs']),
  ]);
  const recent = [...ids].map(id => songs.find(song => song.id === id)).filter((song): song is Song => !!song);
  const bookmarks = recent.flatMap(song => normalizeBookmarks(settings['bookmarks:' + song.id]).map(mark => ({
    title: mark.label, song, position: mark.measure ? 'm. ' + mark.measure : formatTime(mark.time),
    path: songPracticeUrl(song, songs) + (mark.measure ? '&m=' + mark.measure : '&t=' + mark.time),
  })));
  return { last: recent[0], bookmarks };
}
