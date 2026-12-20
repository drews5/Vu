// Pure, offline regressions. Load the same TypeScript modules Vite ships.
import assert from 'node:assert/strict';
import { createServer } from 'vite';

const vite = await createServer({
  configFile: false,
  server: { middlewareMode: true, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true },
  appType: 'custom',
});
try {
  const source = path => vite.ssrLoadModule('/src/' + path + '.ts');
  const { nextTargetRehearsal, parseRehearsalTargets, targetPracticeUrl, upcomingRehearsals } = await source('rehearsal/targets');
  const { matchesSong, songPracticeUrl, findSongByParam } = await source('rehearsal/catalog');
  const { centralDate } = await source('memberHub/upcomingEvents');
  const { rehearsalFile, rehearsalRange } = await source('memberHub/rehearsalCalendarFile');
  const { pushRecentSongList, recordPersonalUsage } = await source('rehearsal/usage');
  const plan = (id, day, targets = '') => ({ id, day, targets, time: '6–8 PM', room: 'Ferguson 105' });
  const songs = ['Body', 'Body Language', 'Cure for Me', 'Shut Up and Teeth'].map((title, index) => ({
    id: 'song-' + index, title, collection: 'ICCA', files: [{ label: 'Tenor' }],
  }));
  const first = plan('first', '2027-01-17');
  const due = plan('due', '2027-01-16', 'Due: availability');
  const second = plan('second', '2027-01-18', 'Body m. 3–5 + Cure for Me mm. 16-32\nSUAT measures 5 through 9\nMD Recap: Body m. 2');
  assert.equal(nextTargetRehearsal([second, due, first], '2027-01-16'), first);
  assert.equal(nextTargetRehearsal([due], '2027-01-16'), undefined);
  assert.equal(nextTargetRehearsal([first, second], '2027-01-18', Date.parse('2027-01-18T15:00:00Z')), second);
  const matinee = { ...first, id: 'early', time: '1–3 PM' };
  const unconfirmed = { ...first, id: 'later', time: 'TBD' };
  const cutoff = Date.parse('2027-01-17T21:00:00Z');
  assert.equal(nextTargetRehearsal([first, matinee], first.day, cutoff - 1), matinee);
  assert.equal(nextTargetRehearsal([first, matinee], first.day, cutoff), first);
  assert.deepEqual(upcomingRehearsals([second, matinee, unconfirmed, first], first.day, cutoff), [first, unconfirmed, second]);
  assert.equal(nextTargetRehearsal([first, second], first.day, Date.parse('2027-01-18T02:00:00Z')), second);
  const summer = { ...first, day: '2027-06-13' };
  assert.equal(nextTargetRehearsal([summer], summer.day, Date.parse('2027-06-14T00:59:59Z')), summer);
  assert.equal(nextTargetRehearsal([summer], summer.day, Date.parse('2027-06-14T01:00:00Z')), undefined);
  const targets = notes => parseRehearsalTargets({ ...first, targets: notes }, songs);
  const result = targets(second.targets);
  assert.deepEqual(result.map(t => [t.song.title, t.startMeasure, t.endMeasure]), [
    ['Body', 3, 5], ['Cure for Me', 16, 32], ['Shut Up and Teeth', 5, 9],
  ]);
  assert.equal(targets('Everybody warm up').length, 0);
  assert.equal(targets('Body Language m. 4')[0].song.title, 'Body Language');
  assert.equal(targets('Body m. 4, m. 4, m. 8').length, 2);
  assert.equal(targetPracticeUrl(result[0]), '/rehearsal?song=song-0&m=3&end=5');
  assert.equal(targetPracticeUrl(result[0], true), '/rehearsal?song=song-0&m=3&end=5&loop=1');
  assert.equal(matchesSong(songs[2], 'tenor cure'), true);
  assert.equal(matchesSong(songs[0], 'soprano'), false);
  assert.equal(findSongByParam(songs, 'cureforme'), songs[2]);
  assert.equal(songPracticeUrl(songs[0], [...songs, { ...songs[0], id: 'other' }]), '/rehearsal?song=song-0');

  assert.equal(centralDate(new Date('2027-01-17T05:00:00Z')), '2027-01-16');
  const range = rehearsalRange(first);
  assert.equal(range.start.toISOString(), '2027-01-18T00:00:00.000Z');
  assert.equal(rehearsalRange(plan('spring', '2027-04-11')).start.toISOString(), '2027-04-11T23:00:00.000Z');
  assert.equal(rehearsalRange({ ...first, time: 'TBD' }), null);
  assert.equal(rehearsalRange({ ...first, day: '2027-03-14', time: '2:15–3:15 AM' }), null);
  const file = rehearsalFile({ ...first, targets: 'A, B; C\n' + '🎵'.repeat(60) }, range, false);
  assert.ok(file.includes('DTSTART:20270118T000000Z'));
  assert.ok(file.includes('A\\, B\\; C\\n'));
  assert.ok(file.split('\r\n').every(line => Buffer.byteLength(line) <= 75));

  assert.deepEqual(pushRecentSongList(['a', 'b', 'a'], 'a'), ['a', 'b']);
  let store = { memberName: 'Other', songs: { otherSong: { totalSeconds: 500 } } };
  const read = () => store;
  const save = (_, next) => { store = next; };
  recordPersonalUsage('s1', 5, 'audio', 'Alto', true, 'Example', read, save);
  recordPersonalUsage('s1', 3, 'scroll', 'Alto', false, 'Example', read, save);
  assert.equal(store.songs.otherSong, undefined);
  assert.equal(store.songs.s1.totalSeconds, 8);
  assert.equal(store.songs.s1.sessions, 1);
  console.log('Member tools checks passed.');
} finally {
  await vite.close();
}
