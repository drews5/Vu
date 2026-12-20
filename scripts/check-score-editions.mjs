// Optional integration test. Run from the repository root after installing
// npm install --no-save --package-lock=false @electric-sql/pglite@0.3.16
// No real sign-ins or network requests. Uses an ephemeral Postgres instance.
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { gzipSync, gunzipSync, deflateSync, crc32 } from 'node:zlib';
import { PGlite } from '@electric-sql/pglite';

const dir = 'supabase/migrations/';
const migrations = readdirSync(dir).filter(name =>
  /^(20261128|20261130|20261220080305)/.test(name) ||
  /_(member_bootstrap|member_live_notice|score_editions|score_openings|publish_score_opening)\.sql$/.test(name)
).sort();
const db = new PGlite();
const [member, officer, revoked, expired] = [1, 2, 3, 4].map(i => String(i).repeat(32));
const source = extension => randomUUID() + '/' + randomUUID() + '.' + extension;
const scalar = async (query, values = []) => Object.values((await db.query(query, values)).rows[0])[0];
const edition = (token, key, layout, version = 1, data = null) => scalar(
  'select public.vu_hub_score_edition($1, $2, $3, $4, $5)', [token, key, layout, version, data]);
const edition4 = (token, key, layout) => scalar('select public.vu_hub_score_edition($1, $2, $3, 1)', [token, key, layout]);
function sample(layout) {
  const meta = gzipSync(JSON.stringify({ chart: { systems: Array(layout).fill({ page: 1, first: 1 }) } }));
  const head = Buffer.alloc(8);
  head.write('VUE1');
  head.writeUInt32BE(meta.length, 4);
  return Buffer.concat([head, meta, Buffer.from('%PDF-1.5\n%Sample\n%%EOF\n')]).toString('base64');
}

// Produce a real non-interlaced grayscale PNG, including chunk checksums.
function preview(width = 640, height = 800) {
  function chunk(name, data = Buffer.alloc(0)) {
    const bytes = Buffer.alloc(data.length + 12);
    bytes.writeUInt32BE(data.length);
    bytes.write(name, 4);
    data.copy(bytes, 8);
    bytes.writeUInt32BE(crc32(bytes.subarray(4, -4)), bytes.length - 4);
    return bytes;
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width);
  header.writeUInt32BE(height, 4);
  header[8] = 1;
  const raster = Buffer.alloc(height * (1 + Math.ceil(width / 8)));
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', header),
    chunk('IDAT', deflateSync(raster)), chunk('IEND')]).toString('base64');
}
const publish = (token, key, layout, data) => scalar(
  'select public.vu_hub_publish_opening($1,$2,$3,$4)', [token, key, layout, data]);

async function verify() {
  await db.exec('create role anon; create role authenticated;');
  for (const file of migrations) await db.exec(readFileSync(dir + file, 'utf8'));
  await db.exec(`
    insert into vu_hub.members(name, code_hash, role, can_manage_roster)
    select 'Test singer ' || i, sha256(convert_to('unused-' || i, 'UTF8')),
      case when i = 2 then 'officer' else 'member' end, false
    from generate_series(1,4) i;
    insert into vu_hub.sessions(token_hash, member_id, expires_at)
    select sha256(convert_to(repeat(i::text,32), 'UTF8')), m.id,
      now() + case when i = 4 then interval '-1 hour' else interval '1 hour' end
    from generate_series(1,4) i join vu_hub.members m on m.name = 'Test singer ' || i;
    update vu_hub.members set active = false where name = 'Test singer 3';
  `);
  assert.equal(await scalar("select relrowsecurity from pg_class where oid='vu_hub.score_editions'::regclass"), true);
  assert.equal(await scalar("select prosecdef from pg_proc where oid='public.vu_hub_score_edition(text,text,int,int,text)'::regprocedure"), false);
  assert.equal(await scalar(`
    select count(*)::int from pg_proc p, lateral aclexplode(p.proacl) a where a.grantee = 0
    and p.oid in ('vu_hub.score_edition(text,text,int,int,text)'::regprocedure,
      'public.vu_hub_score_edition(text,text,int,int,text)'::regprocedure)
  `), 0);
  const png = preview();
  assert.equal(await scalar("select prosecdef from pg_proc where oid='public.vu_hub_publish_opening(text,text,int,text)'::regprocedure"), false);
  assert.equal(await scalar(`
    select count(*)::int from pg_proc p, lateral aclexplode(p.proacl) a where a.grantee = 0
    and p.oid in ('vu_hub.publish_opening(text,text,int,text)'::regprocedure,
      'public.vu_hub_publish_opening(text,text,int,text)'::regprocedure)
  `), 0);
  const cover = source('mscz');
  const hidden = source('pdf');
  await db.query("insert into vu_hub.score_openings(file_key, layout, image) values ($1,2,decode($2,'base64')), ($3,0,decode($2,'base64'))",
    [cover, png, hidden]);
  await db.query("insert into vu_hub.removed_practice_songs(song_id) values($1)", [hidden.split('/')[0]]);
  const sheets = (token, mode = 2, view = 'practice') => scalar(
    'select public.vu_hub_bootstrap($1, $2, $3)', [token, view, mode]);
  for (const role of ['anon', 'authenticated']) {
    await db.exec('set role ' + role);
    await assert.rejects(() => scalar('select * from vu_hub.score_openings'), { code: '42501' });
    await assert.rejects(() => sheets(expired), { code: 'PT401' });
    await assert.rejects(() => sheets(revoked), { code: 'PT401' });
    await assert.rejects(() => sheets(member, 3), { code: 'PT400' });
    await assert.rejects(() => sheets(member, 1, 'hub'), { code: 'PT400' });
    assert.deepEqual((await sheets(member)).openings, { [cover + ':2']: png });
    assert.deepEqual((await sheets(member, 1)).openings, {});
    assert.equal((await scalar("select public.vu_hub_bootstrap($1,'practice')", [member])).openings, undefined);
    await assert.rejects(() => scalar('select * from vu_hub.opening_writes'), { code: '42501' });
    await assert.rejects(() => scalar('select vu_hub.publish_opening($1,$2,0,$3)', [officer, hidden, png]), { code: '42501' });
    for (const token of [null, '', 'invalid', revoked, expired])
      await assert.rejects(() => publish(token, hidden, 0, png), { code: 'PT401' });
    await assert.rejects(() => publish(member, cover, 2, png), { code: 'PT403' });
    await scalar('select public.vu_hub_set_member_view($1,true)', [officer]);
    await assert.rejects(() => publish(officer, cover, 2, png), { code: 'PT403' });
    await scalar('select public.vu_hub_set_member_view($1,false)', [officer]);
    assert.equal(await publish(officer, hidden, 0, png), null);
    const key = source(role === 'anon' ? 'mscz' : 'mscx');
    await assert.rejects(() => scalar('select * from vu_hub.score_editions'), { code: '42501' });
    await assert.rejects(() => scalar('select vu_hub.score_edition($1, $2, 2, 1, null)', [member, key]), { code: '42501' });
    for (const token of [null, '', 'invalid', revoked, expired]) {
      await assert.rejects(() => edition(token, key, 2), { code: 'PT401' });
      await assert.rejects(() => edition(token, key, 2, 1, sample(2)), { code: 'PT401' });
    }
    assert.equal(await edition4(member, key, 2), null);
    for (const bad of [null, '', 'song.mscz', key + '.pdf', '/' + key, key.replace('/', '//')]) {
      await assert.rejects(() => edition(member, bad, 2), { code: 'PT400' });
    }
    for (const layout of [0, 3, null]) await assert.rejects(() => edition(member, key, layout), { code: 'PT400' });
    for (const version of [0, 2, null]) await assert.rejects(() => edition(member, key, 2, version), { code: 'PT400' });
    await assert.rejects(() => edition(member, key, 2, 1, sample(2)), { code: 'PT403' });
    await scalar('select public.vu_hub_set_member_view($1,true)', [officer]);
    await assert.rejects(() => edition(officer, key, 2, 1, sample(2)), { code: 'PT403' });
    await scalar('select public.vu_hub_set_member_view($1,false)', [officer]);
    await assert.rejects(() => edition(officer, key, 2, 1, 'AAAA'), e => ['23514','PT400'].includes(e.code));
    await assert.rejects(() => edition(officer, key, 2, 1, Buffer.alloc(64).toString('base64')), e => ['23514','PT400'].includes(e.code));
    await assert.rejects(() => edition(officer, key, 2, 1, 'A'.repeat(4194305)), { code: 'PT400' });
    for (const mode of [2,1]) {
      assert.equal(await edition(officer, key, mode, 1, sample(mode)), 'ready');
      assert.equal(await edition4(member, key, mode), sample(mode));
      assert.equal(await edition(officer, key, mode), sample(mode));
      assert.equal(await edition(officer, key, mode, 1, sample(3-mode)), 'ready');
      assert.equal(await edition(member, key, mode), sample(mode));
    }
    const pdf = key.split('/')[0] + '/' + randomUUID() + '.pdf';
    for (const [bad, layout] of [[null,0], ['a.pdf',0], [key,0], [key,3], [key,null],
      [pdf,1], [pdf,2], [pdf.replace('/', '//'),0], [source('mscz'),1]]) {
      await assert.rejects(() => publish(officer, bad, layout, png), { code: 'PT400' });
    }
    const corrupt = offset => {
      const bytes = Buffer.from(png,'base64');
      bytes[offset] ^= 1;
      return bytes.toString('base64');
    };
    for (const bad of [null, '', '!!!', 'A'.repeat(53337), Buffer.alloc(40001).toString('base64'),
      preview(199,100), preview(1025,100), preview(200,99), preview(200,2049),
      ...[0,10,16,20,24,25,28,35,38,Buffer.from(png,'base64').length - 1].map(corrupt)]) {
      await assert.rejects(() => publish(officer,pdf,0,bad), { code: 'PT400' });
    }
    assert.equal(await publish(officer,pdf,0,png), 'ready');
    assert.equal((await sheets(member,1)).openings[pdf + ':0'], png);
    const small = preview(200,100), large = preview(1024,2048);
    assert.equal(await publish(officer,key,1,small), 'ready');
    assert.equal(await publish(officer,key,2,small), 'ready');
    assert.equal(await publish(officer,key,2,large), 'ready');
    assert.deepEqual((await sheets(member,1)).openings, { [key + ':1']: small });
    assert.deepEqual((await sheets(member,2)).openings, { [cover + ':2']: png, [key + ':2']: large });
    assert.equal(await publish(officer,pdf,0,png), 'ready');
    assert.deepEqual((await sheets(member,1)).openings, { [pdf + ':0']: png });
    assert.deepEqual((await sheets(member,2)).openings, { [cover + ':2']: png, [pdf + ':0']: png });
    await db.exec('reset role');
    await db.query('insert into vu_hub.removed_practice_songs(song_id) values ($1)', [key.split('/')[0]]);
    await db.exec('set role ' + role);
    assert.equal(await edition(member, key, 2), null);
    assert.equal(await edition(officer, key, 1, 1, sample(1)), null);
    await db.exec('reset role');
    console.log('PASS', role, 'session checks, role and preview restrictions, validation, both layouts, duplicate writes and removal.');
  }
  if (process.env.EDITIONS) {
    const records = JSON.parse(readFileSync(process.env.EDITIONS, 'utf8'));
    let bars = 0, singles = 0, pairs = 0, total = 0;
    await db.exec('set role anon');
    const seen = new Set();
    const originals = new Map();
    for (const { source_key: key, layout: mode, version, file, bytes, sha256, systems, tracks, measures, pages: expectedPages } of records) {
      assert.equal(version, 1);
      assert.ok([1,2].includes(mode));
      assert.equal(seen.has(key + ':' + mode), false);
      seen.add(key + ':' + mode);
      const encoded = readFileSync(resolve(dirname(process.env.EDITIONS),file), 'utf8').trim();
      assert.equal(await edition(officer, key, mode, 1, encoded), 'ready');
      const actual = await edition(member, key, mode);
      assert.ok(actual === encoded, 'Encoded sheet did not round-trip');
      const binary = Buffer.from(actual, 'base64');
      assert.equal(binary.length, bytes);
      assert.equal(createHash('sha256').update(binary).digest('hex'), sha256);
      total += binary.length;
      const end = 8 + binary.readUInt32BE(4);
      assert.equal(binary.subarray(0,4).toString(), 'VUE1');
      assert.equal(binary.subarray(end,end+5).toString(), '%PDF-');
      const { chart, tracks: playback } = JSON.parse(gunzipSync(binary.subarray(8,end)));
      assert.equal(chart.times.length - 1, measures);
      assert.equal(chart.systems.length, systems);
      assert.equal(Object.keys(playback || {}).length, tracks);
      assert.ok(tracks > 0);
      assert.ok(chart.times.every((v,i) => Number.isFinite(v) && (!i || v > chart.times[i-1])));
      const score = { times: chart.times, sections: chart.sections, tempos: chart.tempos, parts: chart.parts, playback };
      if (originals.has(key)) assert.deepEqual(score, originals.get(key));
      else originals.set(key, score);
      const rows = chart.systems.map(row => row.page);
      const pages = new Set(rows);
      assert.equal(pages.size, expectedPages);
      assert.equal(pages.size, Math.ceil(rows.length / mode));
      for (let i = 0; i < rows.length; i++) assert.equal(rows[i], Math.floor(i / mode) + 1);
      if (mode === 2) { bars += chart.times.length-1; pairs += pages.size; }
      else singles += pages.size;
    }
    await db.exec('reset role');
    console.log('PASS', records.length, 'real editions,', total, 'bytes,', bars, 'bars,', singles, 'single-system pages and', pairs, 'compact pages');
  }
  // Optional private fixture, used together with EDITIONS. No assets in git.
  if (process.env.OPENINGS) {
    const records = JSON.parse(readFileSync(process.env.OPENINGS, 'utf8'));
    await db.exec('set role anon');
    for (const { key, layout, data, size, hash } of records) {
      const bytes = Buffer.from(data, 'base64');
      assert.equal(bytes.length, size);
      assert.equal(createHash('sha256').update(bytes).digest('hex'), hash);
      assert.equal(await publish(officer, key, layout, data), 'ready');
      const pages = (await sheets(member, layout || 2)).openings;
      assert.ok(pages[key + ':' + layout] === data, 'The new opening did not round-trip');
    }
    await db.exec('reset role');
    console.log('PASS', records.length, 'real previews through officer writes and member bootstrap.');
  }
  // Seed oversized history, then ensure both the most recent and last-used
  // songs survive the byte cap. Replacing a song counts toward the write limit.
  const newest = source('pdf'), resumed = source('pdf');
  await db.query("insert into vu_hub.score_openings(file_key,layout,image,published_at) values($1,0,decode($2,'base64'),'-infinity')", [resumed,png]);
  await db.query(`
    insert into vu_hub.practice_settings(member_id,key,value)
    select id,'last-song',to_jsonb($1::text) from vu_hub.members where name='Test singer 1'
  `, [resumed.split('/')[0]]);
  await db.exec(`
    insert into vu_hub.score_openings(file_key,layout,image)
    select gen_random_uuid()::text || '/' || gen_random_uuid()::text || '.pdf',0,
      decode('89504e470d0a1a0a','hex') || decode(repeat('00',39992),'hex')
    from generate_series(1,6);
    update vu_hub.opening_writes set writes=119;
    set role anon;
  `);
  assert.equal(await publish(officer,newest,0,png), 'ready');
  await assert.rejects(() => publish(officer,newest,0,preview(200,100)), { code: 'PT429' });
  const pages = (await sheets(member)).openings;
  assert.equal(pages[resumed + ':0'], png);
  assert.equal(pages[newest + ':0'], png);
  assert.ok(Object.values(pages).reduce((sum,x) => sum+Buffer.from(x,'base64').length,0) <= 180000);
  await db.exec('reset role');
  console.log('PASS opening replacement, rate limit, last-song priority and bootstrap byte cap.');
  await db.exec(`
    insert into vu_hub.score_editions(source_key,layout,version,payload)
    select gen_random_uuid()::text || '/' || gen_random_uuid()::text || '.mscz', 2, 1, convert_to('VUE1' || repeat('0',40), 'UTF8')
    from generate_series(1,121);
    set role anon;
  `);
  await assert.rejects(() => edition(officer, source('mscz'), 2, 1, sample(2)), { code: 'PT429' });
  await scalar('select public.vu_hub_sign_out($1)', [member]);
  await assert.rejects(() => edition4(member, source('mscz'), 1), { code: 'PT401' });
  console.log('PASS excessive cache writes and logged-out reads denied.');
}
try { await verify(); } finally { await db.close(); }
