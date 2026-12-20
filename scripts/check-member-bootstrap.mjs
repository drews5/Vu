// Optional integration suite. From the repository root:
//   npm install --no-save --package-lock=false @electric-sql/pglite@0.3.16
//   node scripts/check-member-bootstrap.mjs
// Only in-memory databases. Never reads a live connection string or member.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

const dir = 'supabase/migrations/';
const sql = name => readFileSync(dir + name, 'utf8');
const migrations = readdirSync(dir).filter(f => /^(20261128|20261130|20261220080305)/.test(f)).sort();
const bootstrap = sql('20261220173832_member_bootstrap.sql');
const notice = sql(readdirSync(dir).find(f => f.endsWith('_member_live_notice.sql')));
const [admin, member, officer, revoked, expired] = [1, 2, 3, 4, 5].map(n => String(n).repeat(32));

async function verify(db, full) {
  const scalar = async (query, params = []) => Object.values((await db.query(query, params)).rows[0])[0];
  const rpc = (name, ...params) => scalar('select public.vu_hub_' + name + '(' +
    params.map((_, i) => '$' + (i + 1)).join(',') + ')', params);
  const boot = (...args) => rpc('bootstrap', ...args);
  const save = async (token, changes) => (await rpc('practice', token,
    JSON.stringify({ ...changes, __ackOnly: true }))).settings;

  await db.exec('create role anon; create role authenticated;');
  for (const name of migrations) {
    if (full || !name.startsWith('20261130')) await db.exec(sql(name));
  }
  if (full) await db.exec(`
    create table vu_hub.removed_practice_songs (
      song_id text primary key check (length(song_id) between 1 and 200),
      removed_at timestamptz not null default now()
    );
    alter table vu_hub.removed_practice_songs enable row level security;
    insert into vu_hub.removed_practice_songs(song_id) values ('retired');
  `);
  // Simulate old data, including a practice record saved before the upgrade.
  await db.exec(`
    update vu_hub.members set can_manage_roster = false where can_manage_roster;
    insert into vu_hub.members(name, code_hash, role, can_manage_roster)
    select 'Fixture ' || i, sha256(convert_to('unused-' || i, 'UTF8')),
      case when i in (1,3) then 'officer' else 'member' end, i = 1
    from generate_series(1,5) i;
    insert into vu_hub.sessions(token_hash, member_id, expires_at)
    select sha256(convert_to(repeat(i::text, 32), 'UTF8')), m.id,
      now() + case when i = 5 then interval '-1 hour' else interval '1 hour' end
    from generate_series(1,5) i join vu_hub.members m on m.name = 'Fixture ' || i;
    update vu_hub.members set active = false where name = 'Fixture 4';
    insert into vu_hub.form_banners(label, url, is_open) values
      ('open', 'https://example.org/open', true), ('closed', 'https://example.org/closed', false);
    insert into vu_hub.resources(label, url, active) values
      ('inactive', 'https://example.org/inactive', false);
    insert into vu_hub.rehearsals(day, room, removed) values
      ('2026-12-23', 'Visible', false), ('2026-12-24', 'Removed', true);
  `);
  const queue = [{ id: 'c', start: 1, end: 8 }];
  const bookmarks = Array.from({ length: 12 }, (_, i) => ({
    label: i ? 'b'.repeat(150) : 'mark', measure: i ? 'invalid' : 2, time: i, note: 'private',
  }));
  await save(member, {
    part: 'Tenor', 'last-song': 'a', 'recent-songs': ['a', 'b', 'd', 'c'],
    'score-part:queue': queue, 'score-part:queue-active': 'c:1:8', 'star:b': true, speed: 0.75,
    ...Object.fromEntries(['a', 'b', 'c', 'd'].map(id => ['bookmarks:' + id, bookmarks])),
  });
  await save(admin, { 'star:private': true });
  await db.exec(bootstrap);
  await db.exec(bootstrap);
  await db.exec(notice);
  await db.exec(notice);
  if (!full) await db.exec("insert into vu_hub.removed_practice_songs(song_id) values ('retired')");
  assert.equal(await scalar("select relrowsecurity from pg_class where oid = 'vu_hub.removed_practice_songs'::regclass"), true);
  assert.equal(await scalar("select prosecdef from pg_proc where oid = 'public.vu_hub_bootstrap(text,text)'::regprocedure"), false);
  assert.equal(await scalar("select prosecdef from pg_proc where oid = 'public.vu_hub_live_notice(text)'::regprocedure"), false);
  assert.equal(await scalar(`
    select count(*)::int from pg_proc p, lateral aclexplode(p.proacl) a where a.grantee = 0
    and p.oid in ('vu_hub.member_bootstrap(text,text)'::regprocedure, 'public.vu_hub_bootstrap(text,text)'::regprocedure,
      'vu_hub.entry_snapshot(text,text,boolean)'::regprocedure, 'public.vu_hub_live_notice(text)'::regprocedure)
  `), 0);

  for (const role of ['anon', 'authenticated']) {
    await db.exec('set role ' + role);
    await assert.rejects(() => scalar('select * from vu_hub.members'), { code: '42501' });
    await assert.rejects(() => scalar("select vu_hub.member_bootstrap($1, 'hub')", [member]), { code: '42501' });
    await assert.rejects(() => scalar("select vu_hub.entry_snapshot($1, 'hub', true)", [member]), { code: '42501' });
    for (const token of [null, '', 'invalid', expired, revoked]) {
      await assert.rejects(() => boot(token), { code: 'PT401' });
      await assert.rejects(() => rpc('live_notice', token), { code: 'PT401' });
    }
    await assert.rejects(() => boot(member, 'officer'), { code: 'PT400' });
    await assert.rejects(() => boot(member, null), { code: 'PT400' });
    const hub = await boot(member);
    assert.equal(hub.liveNotice, null);
    assert.deepEqual(await rpc('live_notice', member), { liveNotice: null });
    assert.deepEqual(hub, await boot(member, 'hub'));
    const legacy = await rpc('state', member);
    assert.deepEqual(hub.hub.member, legacy.member);
    assert.deepEqual(hub.hub.resources, legacy.resources);
    assert.equal(hub.hub.people, null);
    assert.equal(hub.practice.memberId, hub.hub.member.id);
    assert.deepEqual(hub.removedSongIds, ['retired']);
    assert.deepEqual(hub.forms, await rpc('forms', member));
    assert.equal(hub.forms.some(f => f.label === 'closed'), false);
    assert.deepEqual(hub.rehearsals, await rpc('rehearsals', member));
    assert.equal(hub.rehearsals.some(r => r.room === 'Removed'), false);
    assert.deepEqual(hub.recommended, (await rpc('md_song', member)).recommendedSong);
    const short = hub.practice.settings;
    assert.deepEqual(short['score-part:queue'], queue);
    assert.equal(short['score-part:queue-active'], 'c:1:8');
    assert.equal(short['star:b'], true);
    assert.equal(short['star:private'], undefined);
    assert.equal(short.speed, undefined);
    assert.deepEqual(Object.keys(short).filter(k => k.startsWith('bookmarks:')).sort(),
      ['bookmarks:a', 'bookmarks:b', 'bookmarks:d']);
    assert.equal(short['bookmarks:a'].length, 8);
    assert.deepEqual(short['bookmarks:a'][0], { time: 0, measure: 2, label: 'mark' });
    assert.equal(short['bookmarks:a'][1].label.length, 120);
    assert.equal(short['bookmarks:a'][1].measure, undefined);

    assert.equal((await boot(officer)).hub.people, null);
    assert.ok((await boot(officer)).forms.some(f => f.label === 'closed'));
    const roster = (await boot(admin)).hub.people;
    assert.deepEqual(Object.keys(roster[0]).sort(), ['active', 'id', 'name', 'role']);
    await rpc('set_member_view', admin, true);
    const preview = await boot(admin);
    assert.equal(preview.hub.people, null);
    assert.deepEqual(preview.forms, hub.forms);
    await rpc('set_member_view', admin, false);
    assert.deepEqual((await boot(admin)).hub.people, roster);
    const reader = await boot(admin, 'practice');
    assert.equal(reader.liveNotice, undefined);
    assert.deepEqual(reader.hub.resources, []);
    assert.deepEqual(reader.forms, []);
    assert.equal(reader.hub.people, null);

    const ink = { 'cues:score': { strokes: ['x'.repeat(175000)] } };
    assert.deepEqual(await save(member, ink), ink);
    for (const rejected of [
      { 'cues:score': { strokes: ['x'.repeat(180000)] } },
      { 'cues:score': { strokes: ['✪'.repeat(61000)] } },
      { 'cues:score': { strokes: 'x'.repeat(30000) } },
      { 'bookmarks:a': { strokes: ['x'.repeat(30000)] } },
    ]) assert.deepEqual(await save(member, rejected), {});
    await assert.rejects(() => save(member, { 'cues:score': { strokes: ['x'.repeat(220000)] } }), { code: 'PT400' });
    const practice = (await boot(member, 'practice')).practice;
    assert.deepEqual(practice, await rpc('practice', member));
    assert.deepEqual(practice.settings['cues:score'], ink['cues:score']);
    assert.equal(practice.settings['star:private'], undefined);
    assert.equal(practice.settings['bookmarks:a'][0].note, 'private');
    assert.equal((await boot(member)).practice.settings['cues:score'], undefined);
    // The compact notice matches the full state throughout a live vote.
    // Officers get the same tiny projection as singers even with private submissions.
    const act = (token, action, fields) => rpc('live_action', token, action, JSON.stringify(fields));
    const started = await act(officer, 'create', { title: 'Private title', limit: 3, votingSeconds: 10 });
    const sessionId = started.session.id;
    const active = async phase => {
      const expected = phase ? { id: sessionId, phase } : null;
      for (const token of [member, officer, admin]) {
        assert.deepEqual(await rpc('live_notice', token), { liveNotice: expected });
        assert.deepEqual((await boot(token)).liveNotice, expected);
      }
    };
    await act(member, 'submit', { sessionId, videoId: '0123456789a', title: 'Private song', artist: 'Example',
      clipOne: 1, clipTwo: 10, lyricsOne: 'x'.repeat(500), lyricsTwo: 'y'.repeat(500) });
    await active('submissions');
    const vote = await act(officer, 'start', { sessionId });
    const item = { sessionId, itemId: vote.item.id };
    await act(officer, 'play', item);
    await act(officer, 'open', item);
    await act(member, 'vote', { ...item, choice: 'yes' });
    await active('live');
    await act(officer, 'close', item);
    await act(officer, 'assign', { ...item, choice: 'yes' });
    await act(officer, 'advance', item);
    await act(officer, 'finish', { sessionId });
    await active(null);
    await db.exec('reset role');
  }
  await db.exec('set role anon');
  await save(officer, { 'recent-songs': {}, 'last-song': 'bad', 'bookmarks:bad': 'bad' });
  assert.equal((await boot(officer)).practice.settings['bookmarks:bad'], undefined);
  await rpc('md_song', officer, 'recommend', 'a', JSON.stringify({ songTitle: 'Example' }));
  assert.equal((await boot(member)).recommended.songId, 'a');
  await rpc('sign_out', member);
  await assert.rejects(() => boot(member), { code: 'PT401' });
  await assert.rejects(() => rpc('live_notice', member), { code: 'PT401' });
}

for (const full of [false, true]) {
  const db = new PGlite();
  try {
    await verify(db, full);
    console.log('Member bootstrap passed with ' + (full ? 'full' : 'minimal') + ' migration history.');
  } finally {
    await db.close();
  }
}
