/**
 * Build first. Install Playwright + Chromium as development tools, then run
 * node tests/member-smoke.cjs [all|phone|small|landscape|desktop].
 * SHOTS=/tmp/vu captures each view. IDLE_SECONDS=61 measures idle requests.
 * ROOM_ONLY=1 opens a cold practice deep link and measures its first load.
 * ROOM_EXTENDED=1 adds keyboard, audio-only, recovery and long-name stress tests.
 * EDITION_ONLY=1 isolates synthetic prepared scores for load measurements.
 * SCORE_LAYOUT=1 measures usable score height and visible controls, also with a long title.
 * BUILD_DIR and CHROMIUM_PATH can override the build and Chromium locations.
 * All member and media responses here are synthetic. No requests leave Chromium.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { gzipSync } = require('node:zlib');
const { chromium } = require('playwright');

const origin = 'http://localhost:4173';
const root = path.resolve(process.env.BUILD_DIR || path.join(__dirname, '..', 'build'));
const screens = { phone: [390, 844], small: [320, 568], desktop: [1366, 875], landscape: [844, 390] };
const selected = process.argv[2] || 'all';
const shots = process.env.SHOTS;
const idle = Number(process.env.IDLE_SECONDS || 0);
const roomOnly = process.env.ROOM_ONLY === '1';
const editionOnly = process.env.EDITION_ONLY === '1';
const layoutOnly = process.env.SCORE_LAYOUT === '1';
const timeout = 8000;
const sessionKey = 'vocal-u-member-session';
const memberKey = 'vocal-u-session-member';
const token = 'a'.repeat(32);
const memberId = '00000000-0000-4000-8000-000000000090';
const feel = song => 'star:feel:' + song.id;
const compression = new Map();

function syntheticScore(layout = 2, pages = layout === 1 ? 2 : 1) {
  const drawing = ['0 G 0 g 0.7 w'];
  for (let i = 0; i < 4 * layout; ++i) {
    const y = 708 - (layout === 2 ? 88 : 176) * i;
    for (let line = y; line <= y + 28; line += 7) drawing.push('42 ' + line + ' m 570 ' + line + ' l S');
    for (let bar = 42; bar <= 570; bar += 132) drawing.push(bar + ' ' + y + ' 1 28 re f');
    for (let x = 55; x < 560; x += 33) {
      const height = y + (x + i) % 18;
      drawing.push(x + ' ' + height + ' 8 4 re f', (x + 7) + ' ' + height + ' 1 20 re f');
    }
  }
  const stream = drawing.join('\n') + '\n';
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Count ' + pages + ' /Kids [3 0 R' + Array.from({ length: pages - 1 }, (_, i) => ' ' + (i + 5) + ' 0 R').join('') + '] >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << >> /Contents 4 0 R >>',
    '<< /Length ' + stream.length + ' >>\nstream\n' + stream + 'endstream',
  ];
  for (let extra = 1; extra < pages; extra++) objects.push(objects[2]);
  let pdf = '%PDF-1.4\n';
  const index = ['0000000000 65535 f '];
  objects.forEach((body, i) => {
    index.push(String(pdf.length).padStart(10, '0') + ' 00000 n ');
    pdf += (i + 1) + ' 0 obj\n' + body + '\nendobj\n';
  });
  const start = pdf.length;
  return Buffer.from(pdf + 'xref\n0 ' + index.length + '\n' + index.join('\n') + '\ntrailer\n<< /Size ' + index.length + ' /Root 1 0 R >>\nstartxref\n' + start + '\n%%EOF\n');
}

// Generate a matching PDF and coordinate map for both published editions.
// This exercises the real decoder, PDF.js, and IndexedDB with no member files.
function preparedScore(layout, withPiano, performance, pages = 1) {
  // Extra pages repeat the first, for turning pages in a longer score.
  const rows = layout === 2 ? pages * 2 : 2;
  const chart = {
    file: 'Fixture.pdf', parts: ['Tenor', 'Solo'], quality: 'score',
    times: Array.from({ length: rows * 4 + 1 }, (_, i) => i * 2),
    // Include solo notation so the earlier part-only menu would have appeared.
    tempos: [[1, 120]], sections: [[1, 'A'], [5, 'B']], tracks: {}, lyrics: {}, notes: { Solo: [[1, 0, 1, 60]] },
    systems: Array.from({ length: rows }, (_, index) => {
      const top = layout === 2 ? (56 + index % 2 * 352) / 792 : 56 / 792;
      return {
        page: layout === 2 ? Math.floor(index / 2) + 1 : index + 1, first: 1 + 4 * index,
        x: [42, 174, 306, 438, 570].map(value => value / 612),
        y: [top, top + (layout === 2 ? 292 : 556) / 792],
        staffs: { Tenor: [top, top + 28 / 792] },
      };
    }),
  };
  const tracks = performance ?? (withPiano ? {
    Tenor: Array.from({ length: rows * 4 }, (_, i) => ({ pitch: 60, start: i * 2, end: i * 2 + 0.4 })),
  } : undefined);
  const compressed = gzipSync(JSON.stringify({ chart, tracks }));
  const header = Buffer.alloc(8);
  header.write('VUE1', 0);
  header.writeUInt32BE(compressed.length, 4);
  return Buffer.concat([header, compressed, syntheticScore(layout, layout === 2 ? pages : 2)]).toString('base64');
}

function syntheticWav(seconds = 90) {
  // A real media clock and seekable byte ranges, without playing music.
  const wav = Buffer.alloc(44 + 8000 * seconds, 128);
  wav.write('RIFF'); wav.writeUInt32LE(wav.length - 8, 4); wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(8000, 24); wav.writeUInt32LE(8000, 28);
  wav.writeUInt16LE(1, 32); wav.writeUInt16LE(8, 34);
  wav.write('data', 36); wav.writeUInt32LE(wav.length - 44, 40);
  return wav;
}

const score = syntheticScore();
const wav = syntheticWav();
const titles = ['Body', 'Cure for Me', 'Disease', 'Across the Very Long Bridge in Minneapolis', 'Blue Moon', 'Yellow', 'Retired song'];
const songs = titles.map((title, i) => ({
  id: '00000000-0000-4000-8000-' + String(i + 1).padStart(12, '0'),
  title, collection: i < 3 ? 'ICCA' : 'Concert',
  files: ['Full', 'Tenor'].map(label => ({
    key: 'mock/' + i + '-' + label + '.wav', label, name: title + ' ' + label + '.wav', kind: 'audio', tempo: 1,
  })),
}));
songs[0].files.push({ key: 'mock/score.pdf', name: 'Body score.pdf', kind: 'score', label: 'Full score', tempo: 1 });

function preparedSong(title) {
  const source = { kind: 'source', key: songs[0].id + '/' + songs[1].id + '.mscz',
    name: 'Arrangement.mscz', tempo: 1, label: 'Source' };
  return { ...songs[0], title, files: [source, ...songs[0].files.filter(f => f.kind === 'audio')] };
}

function fixture(officer) {
  const day = delta => new Date(Date.now() + delta * 86400000).toISOString().slice(0, 10);
  const member = { id: memberId, name: 'Jordan Example', role: officer ? 'officer' : 'member', canManageRoster: false, memberView: false };
  const settings = {
    part: 'Tenor', 'last-song': songs[0].id, 'recent-songs': [songs[0].id, songs[1].id],
    ['bookmarks:' + songs[0].id]: [{ time: 12, label: 'Bridge entrance', measure: 8 }],
  };
  const rehearsals = [
    { id: 'r1', day: day(1), time: '6–8 PM', room: 'Room 105', targets: 'Body m. 3–5 + Cure for Me m. 16–32' },
    { id: 'r2', day: day(4), time: '7–9 PM', room: 'Studio B', targets: 'Disease run-through' },
    { id: 'r3', day: day(7), time: '11:59 PM', room: 'Due', targets: 'Due: availability' },
    { id: 'r4', day: day(-5), time: '6–8 PM', room: 'Studio A', targets: 'Previous rehearsal' },
  ];
  const hub = { member, people: null, resources: [
    { id: 'link1', label: 'Concert folder', detail: 'Sheet music', url: 'https://example.test/folder' },
  ] };
  const recommended = { songId: songs[2].id, songTitle: songs[2].title };
  const forms = [{ id: 'f1', label: 'Spring availability', url: 'https://example.test/forms/availability', open: true }];
  const practice = { memberId, settings };
  const removedSongIds = [songs.at(-1).id];
  return {
    bootstrap: { hub, rehearsals, practice, recommended, removedSongIds, forms },
    state: hub, events: [], forms, rehearsals, practice, removed_practice_songs: removedSongIds, songs: { songs },
    roster: [{ id: memberId, name: member.name, claimed: true, requiresSetup: false },
      { id: 'fixture-new-singer', name: 'Riley Newcomer', claimed: false, requiresSetup: false }],
    live_state: { session: null, item: null },
    live_notice: { liveNotice: null },
    md_song: { recommendedSong: recommended, mdData: null },
    set_member_view: true, sign_out: true,
  };
}

const cors = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': '*',
  'access-control-allow-methods': 'GET,POST,OPTIONS,HEAD',
};

async function intercept(ctx, data, stats, scripts, controls) {
  // Install context-wide routes before opening any tabs. No default passthrough.
  await ctx.routeWebSocket('**/*', () => {});
  await ctx.route('**/*', async route => {
    const req = route.request();
    const url = new URL(req.url());
    const json = (body, status = 200) => route.fulfill({ json: body, status, headers: cors });
    try {
      if (req.method() === 'OPTIONS') return await route.fulfill({ status: 204, headers: cors });
      const pathname = decodeURIComponent(url.pathname);
      if (url.origin === origin) {
        if (pathname.startsWith('/musescore-engine/')) throw Error('Prepared scores should not load the engraving engine');
        if (pathname.endsWith('/60.mp3')) stats.pianoRequests = (stats.pianoRequests || 0) + 1;
        if (pathname.startsWith('/_vercel/')) return await route.fulfill({ contentType: 'application/javascript', body: '' });
        let file = path.resolve(root, '.' + pathname);
        if (!file.startsWith(root + path.sep) && file !== root) throw Error('Path outside build');
        if (req.resourceType() === 'document') {
          file = fs.existsSync(path.join(file, 'index.html')) ? path.join(file, 'index.html') : path.join(root, 'index.html');
        }
        if (!fs.existsSync(file)) throw Error('Missing build asset ' + pathname);
        if (file.endsWith('.js') || file.endsWith('.mjs')) {
          if (!compression.has(file)) compression.set(file, gzipSync(fs.readFileSync(file)).length);
          scripts.add(file);
        }
        return await route.fulfill({ path: file });
      }
      if (pathname === '/files/mock/score.pdf' || pathname === '/files/mock/revision.pdf') {
        stats.pdfRequests++;
        if (pathname.endsWith('/revision.pdf')) stats.previewRequests = (stats.previewRequests || 0) + 1;
        if (controls.holdPdf) await controls.holdPdf;
        return await route.fulfill({ body: score, contentType: 'application/pdf', headers: cors });
      }
      // An unreadable source file must only cost the swells, never the score.
      if (pathname.endsWith('.mscz')) return await route.fulfill({ body: 'unreadable', headers: cors });
      if (pathname.startsWith('/files/mock/') && pathname.endsWith('.wav')) {
        const range = req.headers().range?.match(/^bytes=(\d+)-(\d*)$/);
        const start = Number(range?.[1] || 0);
        const end = Math.min(wav.length - 1, Number(range?.[2] || wav.length - 1));
        const headers = { ...cors, 'accept-ranges': 'bytes' };
        if (range) headers['content-range'] = 'bytes ' + start + '-' + end + '/' + wav.length;
        return await route.fulfill({ body: wav.subarray(start, end + 1), status: range ? 206 : 200, contentType: 'audio/wav', headers });
      }
      const op = pathname.split('/').pop().replace(/^vu_hub_/, '');
      if (!(pathname.startsWith('/rest/v1/') || pathname === '/songs')) throw Error('Unmocked request ' + pathname);
      const args = req.postData() ? JSON.parse(req.postData()) : {};
      const change = op === 'practice' && args.p_changes && !args.p_changes.__hubOnly;
      const key = change ? 'settings-write' : op === 'bootstrap' ? 'bootstrap-' + args.p_view : op;
      stats.calls[key] = (stats.calls[key] || 0) + 1;
      if (op === 'action' || op === 'reset_password') return await json(require('./hub-admin.cjs').respond(data, args, op));
      if (op === 'sign_in') {
        const person = data.roster.find(entry => entry.id === args.p_member);
        assert.equal(args.p_create, !person.claimed);
        assert.equal(args.p_setup, null, 'Nobody is asked for a code');
        if (!person.claimed) { person.claimed = true; stats.created = (stats.created || 0) + 1; return await json({ token }); }
      }
      if (op === 'sign_in') return await json(args.p_password === 'fixture-password' ? { token } : { error: 'Incorrect password. Try again.' });
      if (controls.expired && (args.p_token || args.p_code)) return await json({ code: 'PT401', message: 'Session expired.' }, 401);
      if (controls.noBootstrap && op === 'bootstrap') return await json({ code: 'PGRST202', message: 'Unknown procedure' }, 404);
      if (controls.catalogOffline && op === 'songs') return await json({ error: 'Library unavailable' }, 503);
      if (op === 'score_edition') {
        assert.equal(args.p_token, token);
        assert.equal(args.p_source, songs[0].id + '/' + songs[controls.delayedEdition ? 2 : 1].id + '.mscz');
        assert.equal(args.p_data, null, 'The reader must not publish arrangements');
        assert.equal(args.p_version, 1);
        assert([1, 2].includes(args.p_layout));
        if (controls.holdFirstEdition) await controls.holdFirstEdition;
        if (controls.delayedEdition) await controls.delayedEdition;
        return await json(preparedScore(args.p_layout, data.state.member.role === 'officer', data.tracks));
      }
      if (op === 'bootstrap') {
        const reader = args.p_view === 'practice';
        if (args.p_openings != null) {
          assert(reader && [1, 2].includes(args.p_openings), 'Only the reader requests first pages');
        }
        const { hub, practice, forms } = data.bootstrap;
        if (controls.mismatchedMember) {
          return await json({ ...data.bootstrap, practice: { ...practice, memberId: 'another-member' } });
        }
        const fields = ['part', 'last-song', 'recent-songs', 'score-part:recent-songs'];
        const summary = Object.entries(practice.settings).flatMap(([key, value]) => {
          if (fields.includes(key) || key.startsWith('star:')) return [[key, value]];
          if (key.startsWith('bookmarks:')) {
            const cues = value.slice(0, 8).map(({ label, measure, time }) => ({ label, measure, time }));
            return [[key, cues]];
          }
          return [];
        });
        return await json({
          ...data.bootstrap, hub: reader ? { ...hub, resources: [] } : hub,
          forms: reader ? [] : forms, ...(!reader && { liveNotice: null }),
          ...(reader && data.openings && args.p_openings && {
            openings: Object.fromEntries(Object.entries(data.openings)
              .filter(([key]) => key.endsWith(':' + args.p_openings))),
          }),
          practice: reader ? practice : { ...practice, settings: Object.fromEntries(summary) },
        });
      }
      if (op === 'rehearsals' && args.p_action === 'save') {
        assert.equal(data.state.member.role, 'officer');
        assert.equal(data.state.member.memberView, false);
        const item = { id: 'r' + (data.rehearsals.length + 1), ...args.p_data };
        data.rehearsals.push(item);
      }
      if (op === 'set_member_view') data.state.member.memberView = args.p_enabled;
      if (change) {
        if (controls.syncPaused) return await json({ code: 'PT400', message: 'Mock write failure' }, 400);
        const changes = Object.fromEntries(Object.entries(args.p_changes).filter(([k]) => !k.startsWith('__')));
        Object.assign(data.practice.settings, changes);
        return await json({ memberId, settings: changes });
      }
      if (op === 'live_state') data.live_state.serverNow = new Date().toISOString();
      if (!Object.hasOwn(data, op)) throw Error('Unexpected API method ' + op);
      return await json(data[op]);
    } catch (error) {
      if (!/closed|cancelled|aborted/i.test(error.message)) stats.errors.push(error.message);
      await route.abort().catch(() => {});
    }
  });
}

async function run(browser, screen) {
  const [width, height] = screens[screen];
  const officer = screen === 'desktop';
  const ctx = await browser.newContext({
    viewport: { width, height }, isMobile: !officer, hasTouch: !officer,
    serviceWorkers: 'block', timezoneId: 'America/Chicago', reducedMotion: 'reduce',
  });
  ctx.setDefaultTimeout(timeout);
  const stats = { screen, checks: [], calls: {}, pdfRequests: 0, errors: [], console: [], overflow: [], simulatedFailures: [] };
  const scripts = new Set();
  const controls = {};
  const data = fixture(officer);
  await intercept(ctx, data, stats, scripts, controls);
  ctx.on('weberror', event => stats.errors.push({ step: stats.checks.at(-1), failure: String(event.error()?.stack || event.error()).slice(0, 700) }));
  ctx.on('console', message => {
    if (message.type() !== 'error') return;
    const url = message.location().url;
    if (/Failed to load resource/.test(message.text()) && (
      (controls.expired && /\/rpc\/vu_hub_/.test(url) && /401/.test(message.text())) ||
      (controls.noBootstrap && url.endsWith('/vu_hub_bootstrap') && /404/.test(message.text())) ||
      (controls.syncPaused && url.endsWith('/vu_hub_practice') && /400/.test(message.text())) ||
      (controls.catalogOffline && url.endsWith('/songs') && /503/.test(message.text()))
    )) {
      stats.simulatedFailures.push(url.split('/').pop());
      return;
    }
    stats.console.push(message.text().slice(0, 250));
  });
  const page = await ctx.newPage();

  const button = name => page.getByRole('button', { name, exact: true }).first();
  const link = name => page.getByRole('link', { name, exact: true }).first();
  const visible = locator => locator.first().waitFor({ state: 'visible' });
  const heading = name => songs.some(song => song.title === name) || /Arrangement|Bridge/.test(name)
    ? page.getByRole('heading').filter({ has: button('Choose a song. Now open: ' + name) })
    : page.getByRole('heading', { name, exact: true });
  const account = () => page.locator('button[aria-haspopup=menu]:visible').filter({ hasText: 'Jordan' }).first().click();
  const schedule = () => page.locator('a[href="/s?view=rehearsals"]:visible').first().click();
  const practiceMenu = page.getByRole('button', { name: 'Menu', exact: true });
  const roomItem = name => page.getByRole('menuitem', { name, exact: true });
  const openPracticeMenu = async () => {
    if (await practiceMenu.getAttribute('aria-expanded') !== 'true') await practiceMenu.click();
    await visible(roomItem('Member Hub'));
  };
  const signIn = async password => {
    await page.getByRole('group', { name: 'Account' }).getByRole('button', { name: 'Sign in' }).click();
    await page.getByLabel(/your name/i).first().selectOption(memberId);
    await page.locator('input[name=password]').fill(password);
    await page.locator('.vh-credentials form > .vu-hub-button').click();
  };
  const signedOut = async () => {
    await visible(page.getByLabel(/your name/i));
    for (const key of [sessionKey, memberKey]) {
      assert.equal(await page.evaluate(k => localStorage.getItem(k), key), null);
    }
    assert.equal(await page.getByText(/Room 105/).count(), 0);
    assert.equal(await link('Officers').count(), 0);
  };
  const check = async name => {
    await page.evaluate(() => document.fonts.ready.then(() => true));
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    if (overflow > 1) stats.overflow.push({ name, pixels: overflow });
    stats.checks.push(name);
    if (shots) await page.screenshot({ path: path.join(shots, screen + '-' + name + '.jpg'), quality: 78, animations: 'disabled' });
  };
  const next = page.getByRole('region', { name: 'Next rehearsal' });
  const metrics = () => ({
    scripts: scripts.size,
    ...(process.env.TRACE_SIZES ? { modules: Object.fromEntries([...scripts].map(file => [path.basename(file), compression.get(file)])) } : {}),
    gzipBytes: [...scripts].reduce((sum, file) => sum + compression.get(file), 0),
    apiReads: Object.entries(stats.calls).reduce((n, [key, count]) => n + (['settings-write', 'sign_in', 'set_member_view', 'sign_out'].includes(key) ? 0 : count), 0),
    apiRequests: Object.values(stats.calls).reduce((sum, n) => sum + n, 0),
    calls: { ...stats.calls },
  });

  async function visitHub() {
    await page.goto(origin + '/s');
    if (officer) {
      // Only names nobody has claimed are offered to someone new.
      const names = page.getByLabel(/your name/i);
      await visible(page.getByLabel('Choose a password'));
      assert.deepEqual(await names.locator('option').allTextContents(), ['Choose your name', 'Riley Newcomer']);
      await check('first-time');
      await signIn('incorrect');
      await visible(page.getByText(/Incorrect password/));
      assert.deepEqual(await names.locator('option').allTextContents(), ['Choose your name', 'Jordan Example']);
      await check('login-retry');
      await page.locator('input[name=password]').fill('fixture-password');
      await page.locator('.vh-credentials form > .vu-hub-button').click();
      await visible(link('Officers'));
    }
    await visible(next.getByText(/Room 105/));
    await visible(next.getByRole('link', { name: /Body/ }));
    await check('overview');
    stats.overview = metrics();
    assert.equal(stats.calls['bootstrap-hub'], 1, 'Expected one signed-in snapshot');
    assert.equal(stats.calls.removed_practice_songs || 0, 0, 'The snapshot already includes hidden songs');
    assert.equal(stats.calls.live_state || 0, 0, 'Opening Home does not require full voting state');
    if (!officer) assert(stats.overview.apiReads <= 3, 'Opening Home should need at most three reads');
    assert.equal(await page.getByText(/^(?:hello|hi|hey|welcome back)[,!]?\s+Jordan/i).count(), 0);
    // Home is built from the calendar and the plan. No photos, no covers.
    assert.equal(await page.locator('.vh-shell img').count(), 0);
    const today = page.locator('.vh-calendar .vh-day[aria-current=date]');
    assert.equal(await today.count(), 1);
    if (idle > 0) {
      await page.waitForTimeout(idle * 1000);
      stats.afterIdle = { seconds: idle, ...metrics() };
    }
  }

  async function hubShortcuts() {
    assert.match(await page.getByRole('link', { name: 'Start practicing' }).getAttribute('href'), /song=[^&]+&m=3&end=5&loop=1/);
    // A rating shows at once in both places and is saved to the account.
    await next.getByRole('group', { name: 'How you feel about Body' }).getByRole('button', { name: '2 out of 5' }).click();
    const library = page.getByRole('region', { name: 'Songs', exact: true });
    await visible(library.getByRole('group', { name: 'How you feel about Body' }).getByRole('button', { name: '2 out of 5', pressed: true }));
    await library.getByRole('button', { name: 'Favorite Disease' }).click();
    const wait = async test => { for (let i = 0; i < 40 && !test(); i++) await page.waitForTimeout(50); assert(test()); };
    await wait(() => data.practice.settings[feel(songs[0])] === 2 && data.practice.settings['star:' + songs[2].id] === true);
    await button('Favorites').click();
    assert.deepEqual(await library.locator('li > a').allTextContents(), ['Disease']);
    await button('Needs work').click();
    assert.deepEqual(await library.locator('li > a').allTextContents(), ['Body']);
    await check('needs-work');
    await button('All songs').click();
    const query = page.getByRole('searchbox', { name: 'Search songs' });
    await query.fill('Cure tenor');
    assert.deepEqual(await library.locator('li > a').allTextContents(), ['Cure for Me']);
    await query.fill('Retired song');
    await visible(page.getByText('No songs match.'));
    await query.clear();
    await check('songs');
    await button('Search the hub').click();
    const dialog = page.getByRole('dialog');
    await visible(dialog);
    const search = dialog.locator('input').first();
    await search.fill('Cure for Me');
    await visible(dialog.getByText(/Cure for Me/));
    await check('find-song');
    await search.fill('Concert folder');
    await visible(dialog.getByText(/Concert folder/));
    await search.press('ArrowDown');
    assert.equal(await page.evaluate(() => document.activeElement.href), 'https://example.test/folder');
    await search.press('ArrowUp');
    await search.fill('Studio B');
    await visible(dialog.locator('a[href*="view=rehearsals&day="]'));
    await search.fill('Bridge entrance');
    await visible(dialog.locator('a[href*="song=body&m=8"]'));
    await search.fill('Body m. 12–16');
    await visible(dialog.locator('a[href*="song=' + songs[0].id + '&m=12&end=16&loop=1"]'));
    await check('find-passage');
    await search.fill('Body m. 16–12');
    await visible(dialog.getByText(/No matches/));
    assert.equal(await dialog.locator('a[href*="loop=1"]').count(), 0);
    await search.fill('m. 5');
    await visible(dialog.locator('a[href*="song=' + songs[0].id + '&m=5"]'));
    await search.fill('Retired song');
    await visible(dialog.getByText(/No matches/));
    await button('Close search').click();
    await dialog.waitFor({ state: 'hidden' });
    await page.keyboard.press('Control+k');
    await visible(dialog);
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'hidden' });
    await check('search-keys');
  }

  async function rehearsalEditor() {
    const scheduled = new Date(Date.now() + 11 * 86400000).toISOString().slice(0, 10);
    await button('Add rehearsal').click();
    await page.locator('input[name="day"]').fill(scheduled);
    await page.locator('input[name="time"]').fill('5–7 PM');
    await page.locator('input[name="room"]').fill('Mock choir hall');
    const notes = page.locator('textarea[name="targets"]');
    await notes.fill('Warmups first');
    await page.getByLabel('Target song').selectOption(songs[0].id);
    await page.getByLabel('From measure').fill('13');
    await page.getByLabel('To measure').fill('12');
    await button('Add target').click();
    await visible(page.getByText(/last measure must be at or after/i));
    assert.equal(await notes.inputValue(), 'Warmups first', 'Backwards ranges cannot be added');
    await page.getByLabel('To measure').fill('19');
    await button('Add target').click();
    const updated = await notes.inputValue();
    assert.match(updated, /Warmups first[\s\S]+Body\s+m{1,2}\.\s*13[–-]19/);
    await page.getByLabel('From measure').fill('13');
    await page.getByLabel('To measure').fill('19');
    await button('Add target').click();
    await visible(page.getByText(/already in the plan/i));
    assert.equal(await notes.inputValue(), updated, 'Duplicate ranges cannot be added');
    await notes.fill(updated + '\nCheck vowels');
    await check('target-editor');
    await button('Save date').click();
    await visible(button('Add rehearsal'));
    const item = data.rehearsals.find(entry => entry.day === scheduled);
    assert(item && item.room === 'Mock choir hall' && item.targets.endsWith('Check vowels'));
    await schedule();
    await button('Agenda').click();
    const entry = page.locator('.vu-hub-dates li').filter({ hasText: 'Mock choir hall' });
    await visible(entry);
    await visible(entry.locator('a[href*="m=13&end=19&loop=1"]'));
    await check('saved-target');
    await link('Officers').click();
  }

  async function officerTools() {
    await link('Officers').click();
    await visible(page.getByText(/officer tools/i));
    await check('officers');
    await account();
    await page.getByRole('menuitemcheckbox').click();
    await visible(page.getByText(/member preview on/i));
    assert.equal(await link('Officers').count(), 0, 'Preview must hide officer controls');
    await check('preview');
    await account();
    await page.getByRole('menuitemcheckbox').click();
    await visible(link('Officers'));
    {
      await require('./hub-admin.cjs').exercise(page, data, check);
      await link('Officers').click();
      await rehearsalEditor();
      await link('Demos').click();
      await button('Start live vote').click();
      await button('Start now').click();
      await visible(heading('Sample opener'));
      await button('Open voting').click();
      for (const choice of ['Yes', 'No', 'Maybe']) {
        await button(choice).click();
        await visible(page.getByRole('button', { name: choice, exact: true, pressed: true }));
      }
      await check('live-ballot');
      await button('Close voting now').click();
      await button('Close now').click();
      await visible(heading('Sort this song'));
      assert(await button('Next song').isDisabled(), 'The host must choose a pile before advancing');
      await button('Yes').click();
      await button('Next song').click();
      await visible(heading('Sample closer'));
      await check('host-next-song');
    }
  }

  async function remindersAndSchedule() {
    const strip = page.getByRole('region', { name: 'Reminders' });
    const badge = page.locator('.vh-badge');
    if (!await strip.count()) await link('Home').click();
    await visible(strip.getByText(/Spring availability/));
    assert.equal(await badge.innerText(), '1');
    // Finishing a reminder takes it away at once, with nothing left behind.
    await strip.getByRole('button', { name: 'Done: Spring availability' }).click();
    await strip.waitFor({ state: 'detached', timeout: 500 });
    assert.equal(await badge.count(), 0);
    await check('reminder-done');
    assert.equal(await page.getByText(/dismissed|undo/i).count(), 0);
    for (let i = 0; i < 40 && !data.practice.settings['star:form:f1']; i++) await page.waitForTimeout(50);
    assert.equal(data.practice.settings['star:form:f1'], true, 'The account remembers a finished reminder');
    await page.locator('a[href="/s?view=reminders"]:visible').first().click();
    await visible(page.getByText('You’re all caught up.'));
    assert.equal(await page.getByRole('link', { name: 'Spring availability' }).isVisible(), false);
    assert.equal(await page.getByText(/on this device/).count(), 0);
    await check('reminders-clear');
    await page.locator('summary').filter({ hasText: 'Done (1)' }).click();
    await page.getByRole('checkbox', { name: 'Spring availability done' }).click();
    await visible(badge);
    await visible(page.getByRole('checkbox', { name: 'Spring availability done', checked: false }));
    await check('reminders');
    // From this page too, checking one off removes it right away.
    await page.getByRole('checkbox', { name: 'Spring availability done' }).click();
    await visible(page.getByText('You’re all caught up.'));

    await schedule();
    assert.equal(await button('Month').getAttribute('aria-pressed'), 'true', 'Schedule opens on the month');
    await visible(page.locator('.vu-calendar-details').getByText(/Room 105/));
    assert.equal(await page.getByRole('button', { name: /calendar.*ics|add to calendar/i }).count(), 0);
    await check('month');
    await button('Agenda').click();
    await button('Past').click();
    await visible(page.getByText(/Previous rehearsal/));
    await button('Upcoming').click();
    const filter = page.getByRole('searchbox', { name: 'Search agenda' });
    await filter.fill('Studio B');
    await visible(page.getByText(/Disease run-through/));
    assert.equal(await page.getByText(/Room 105/).count(), 0);
    await check('agenda-search');
    await filter.clear();
    const range = page.locator('a[href*="m=3&end=5&loop=1"]:visible');
    await visible(range);
    await check('agenda');
    await range.first().click();
    await visible(heading('Body'));
  }

  async function waitForSheet() {
    await page.waitForFunction(() => [...document.querySelectorAll('canvas[aria-label^="Sheet music"]')].some(canvas => {
      if (!canvas.width || !canvas.height) return false;
      const rgba = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
      let ink = false, paper = false;
      for (let i = 0; i < rgba.length; i += 4) {
        if (rgba[i + 3] < 128) continue;
        ink ||= rgba[i] < 96;
        paper ||= rgba[i] > 200;
        if (ink && paper) return true;
      }
      return false;
    }));
  }

  async function player() {
    await visible(button('Clear loop'));
    const loopBar = page.locator('.vu-active-loop-bar');
    assert.match(await loopBar.innerText(), /m\.\s*3[–-]5\b/);
    await waitForSheet();
    assert(stats.pdfRequests > 0);
    await check('loop-and-score');
    if (roomOnly) stats.practice = metrics();
    await button('Clear loop').click();
    const start = await page.locator('audio').first().evaluate(el => el.currentTime);
    await button('Play').click();
    await visible(button('Pause'));
    await page.waitForFunction(t => [...document.querySelectorAll('audio')].some(a => !a.paused && a.currentTime > t + 0.1), start);
    await button('Pause').click();
    await visible(button('Play'));
    await check('play-pause');

    {
      await button('Loop trainer').click();
      const dialog = page.getByRole('dialog', { name: 'Loop trainer' });
      const from = dialog.getByLabel('First measure', { exact: true });
      const to = dialog.getByLabel('Last measure', { exact: true });
      await from.fill('7');
      await to.fill('5');
      assert(await button('Start loop').isDisabled(), 'Inverted measures must be rejected');
      await to.fill('9');
      await button('3 passes').click();
      await button('Save range').click();
      await visible(button('Remove saved range'));
      await check('loop-trainer');
      await button('Start loop').click();
      await visible(button('Clear loop'));
      assert.match(await loopBar.innerText(), /m\.\s*7[–-]9\b/);
      await check('three-passes');
      await button('Clear loop').click();
      if (await button('Pause').isVisible()) await button('Pause').click();
    }
  }

  async function drawStroke() {
    await button('Draw on score').click();
    await visible(button('Pen'));
    const surface = page.locator('.vu-draw-capture').first();
    const rect = await surface.boundingBox();
    assert(rect, 'Drawing surface must cover score');
    const y = Math.min(rect.y + rect.height * 0.55, height - 120);
    await page.mouse.move(rect.x + rect.width * 0.25, y);
    await page.mouse.down();
    await page.mouse.move(rect.x + rect.width * 0.57, y + 15, { steps: 12 });
    await page.mouse.up();
    const ink = page.locator('.vu-draw-svg .vu-draw-pen');
    await visible(ink);
    return ink;
  }

  async function scoreEditions() {
    if ((!editionOnly && screen !== 'phone' && screen !== 'desktop')) return;
    const edition = preparedSong('Arrangement');
    const [source] = edition.files;
    data.songs = { songs: [edition, ...songs.slice(1)] };
    // A request the previous song started can still reach the mock after
    // navigation. Count only the fallback belonging to this edition.
    let expectedPreviews = 0;
    const calls = () => stats.calls.score_edition || 0;
    const settings = page.getByRole('dialog', { name: 'Practice settings' });
    const change = async value => {
      await button('Practice settings').click();
      await settings.getByRole('button', { name: 'Score', exact: true }).click();
      assert.equal(await settings.getByRole('button', { name: /^Show .+ only$/i }).count(), 0,
        'A score with solo notation should not expose a part-only menu');
      await settings.getByRole('button', { name: value === 1 ? '1 system' : '2 systems', exact: true }).click();
      await button('Close settings').click();
    };
    const ink = page.locator('.vu-draw-svg .vu-draw-pen');
    const verify = async layout => {
      await page.waitForFunction(mode => {
        const pages = document.querySelectorAll('.vu-score-page');
        return pages.length === (mode === 2 ? 1 : 2) &&
          pages[0].querySelectorAll('.vu-score-system').length === mode &&
          pages[0].querySelectorAll('.vu-score-bar').length === mode * 4;
      }, layout);
      await waitForSheet();
      // At the second compact staff, the single-system PDF has white space.
      // Check the actual rendered pixels as well as the overlay's measure map.
      const staff = await page.locator('.vu-score-page canvas').first().evaluate(canvas => {
        const y = Math.round(144 * canvas.height / 792);
        const pixels = canvas.getContext('2d').getImageData(0, y - 2, canvas.width, 5).data;
        let marks = 0;
        for (let i = 0; i < pixels.length; i += 4) {
          if (pixels[i + 3] > 200 && pixels[i] < 250) marks++;
        }
        return marks > canvas.width / 2;
      });
      assert.equal(staff, layout === 2, 'Score artwork must match the selected layout');
      assert.equal(await page.locator('.vu-score-page [data-measure="1"]').count(), 1);
      const where = page.locator('.vu-score-page').first();
      assert.equal(await where.locator('[data-measure="5"]').count(), layout === 2 ? 1 : 0);
      assert.equal(await page.evaluate(() => window.readerMessage), undefined, 'No technical messages while opening');
      assert.equal(stats.previewRequests || 0, expectedPreviews, 'Do not download a second score from storage');
    };
    await page.addInitScript(() => {
      const watch = new MutationObserver(() => {
        const match = document.body?.innerText.match(/(?:opening|reading|preparing|loading)[^\n]{0,30}musescore/i);
        if (match) window.readerMessage = match[0];
        if (document.querySelector('.vu-first-sheet')) window.sawFirstSheet = true;
      });
      watch.observe(document, { childList: true, subtree: true });
    });
    const preview = page.locator('.vu-first-sheet');
    const checkPreview = screen === 'phone' && !editionOnly;
    let release;
    if (checkPreview) {
      // The opening image travels with the bootstrap, ahead of the vector
      // score. Draw a deterministic fixture with the same staff positions.
      const png = await page.evaluate(() => {
        const canvas = document.createElement('canvas');
        canvas.width = 612;
        canvas.height = 792;
        const pen = canvas.getContext('2d');
        pen.fillStyle = '#fff';
        pen.fillRect(0, 0, canvas.width, canvas.height);
        pen.fillStyle = '#111';
        for (let i = 0; i < 8; ++i) {
          const y = 56 + i * 88;
          for (let j = 0; j < 5; ++j) pen.fillRect(42, y + j * 7, 528, 1);
          for (let x = 42; x <= 570; x += 132) pen.fillRect(x, y, 1, 28);
          for (let x = 55; x < 560; x += 33) pen.fillRect(x, y + 24 - (x + i) % 18, 8, 4);
        }
        return canvas.toDataURL('image/png').split(',')[1];
      });
      data.openings = { [source.key + ':2']: png };
      controls.holdFirstEdition = new Promise(resolve => { release = resolve; });
    }
    try {
      await page.goto(origin + '/rehearsal?song=arrangement');
      if (checkPreview) {
        await visible(preview);
        await page.waitForFunction(() => {
          const image = document.querySelector('img.vu-first-sheet, .vu-first-sheet img');
          return image?.complete && image.naturalWidth === 612 && image.getBoundingClientRect().width > 100;
        });
        assert.equal(await page.locator('.vu-score-page').count(), 0, 'Preview should precede interactive pages');
        assert.equal(await page.evaluate(() => window.readerMessage), undefined);
        await check('first-page-preview');
      }
    } finally {
      release?.();
      controls.holdFirstEdition = undefined;
    }
    await verify(2);
    if (checkPreview) await preview.waitFor({ state: 'hidden' });
    if (editionOnly) {
      stats.scoreTiming = { firstMs: await page.evaluate(() => Math.round(performance.now())), ...metrics() };
    }
    assert.equal(calls(), 1, 'Preloading and the player should share one request');
    await check('compact-score');
    let pianoClock;
    if (officer) {
      await visible(page.locator('.vu-transport[data-source=piano]'));
      pianoClock = stats.pianoRequests;
      await button('Practice settings').click();
      await settings.getByRole('button', { name: 'Mixer', exact: true }).click();
      await visible(settings.getByRole('slider', { name: 'Tenor volume', exact: true }));
      await button('Just me').click();
      await check('prepared-piano');
      await button('My part loud').click();
      await button('Close settings').click();
      await button('Play').click();
      await visible(page.locator('.vu-transport[data-playing]'));
      await button('Pause').click();
    }
    if (screen === 'phone') {
      if (await button('Clear loop').isVisible()) await button('Clear loop').click();
      const sections = page.getByRole('combobox', { name: 'Song sections' });
      const jump = async () => {
        await sections.selectOption('5');
        await page.waitForFunction(() => Math.abs(document.querySelector('audio')?.currentTime - 8) < 0.05);
        assert.equal(await sections.inputValue(), '', 'The same section must be selectable again');
      };
      await jump();
      await button('Play').click();
      await page.waitForFunction(() => document.querySelector('audio')?.currentTime > 8.25);
      await button('Pause').click();
      await jump();
      await check('section-jump');
      await drawStroke();
      await button('Exit drawing mode').click();
    }
    await change(1);
    await verify(1);
    assert.equal(await ink.count(), 0, 'Compact layout ink cannot drift onto the other layout');
    assert.equal(calls(), 2);
    await check('single-score');
    await change(2);
    await verify(2);
    if (screen === 'phone') await visible(ink);
    assert.equal(calls(), 2, 'Switching back must hit the memory cache');
    if (officer) {
      await visible(page.locator('.vu-transport[data-source=piano]'));
      assert.equal(stats.pianoRequests, pianoClock, 'Page changes must not restart piano preparation');
    }
    await page.reload();
    await verify(2);
    if (editionOnly) stats.scoreTiming.reloadMs = await page.evaluate(() => Math.round(performance.now()));
    if (screen === 'phone') await visible(ink);
    assert.equal(calls(), 2, 'A reload must hit the saved edition');
    await check('cached-score');
    await change(1);
    await verify(1);
    assert.equal(calls(), 2, 'Both layouts should persist');
    assert.equal(await ink.count(), 0);
    await change(2);
    await verify(2);
    await check('cached-layout-switch');
    if (!editionOnly && screen === 'phone') {
      // A changed source must not reuse a stale edition. Hold its response
      // and verify the supplied PDF and vocal recording remain usable.
      const revision = { ...source, key: songs[0].id + '/' + songs[2].id + '.mscz' };
      const original = { ...songs[0].files.find(f => f.kind === 'score'), key: 'mock/revision.pdf' };
      data.songs = { songs: [{ ...edition, files: [revision, original, ...edition.files.slice(1)] }, ...songs.slice(1)] };
      let release;
      controls.delayedEdition = new Promise(resolve => { release = resolve; });
      try {
        await page.reload();
        await waitForSheet();
        assert.equal(await page.evaluate(() => window.sawFirstSheet), undefined, 'An old revision must never flash');
        assert.equal(calls(), 3);
        expectedPreviews++;
        assert.equal(stats.previewRequests, expectedPreviews);
        await button('Play').click();
        await visible(button('Pause'));
        await button('Pause').click();
        await check('slow-edition-preview');
      } finally {
        release();
        controls.delayedEdition = undefined;
      }
      await verify(2);
      await check('slow-edition-ready');
    }
    delete data.openings;
    data.songs = { songs };
  }

  // Use the actual PDF canvas, audio clock, and event handlers. This catches
  // hidden controls and stale state that isolated transport tests cannot see.
  async function practiceTools() {
    const voice = page.getByRole('button', { name: /Choose voice part or recording/ });
    await visible(button('Play'));
    await visible(page.locator('#vu-song-slot').getByRole('button', { name: /Choose voice part or recording/ }));
    await practiceMenu.press('ArrowDown');
    await visible(roomItem('Member Hub'));
    await page.waitForFunction(() => document.activeElement?.getAttribute('role') === 'menuitem');
    for (const target of ['Member Hub', 'Schedule']) {
      for (let i = 0; i < 6 && !await roomItem(target).evaluate(el => el === document.activeElement); i++) await page.keyboard.press('ArrowDown');
      assert(await roomItem(target).evaluate(el => el === document.activeElement));
    }
    await check('practice-menu');
    await page.keyboard.press('Escape');
    await roomItem('Member Hub').waitFor({ state: 'hidden' });
    assert(await practiceMenu.evaluate(el => el === document.activeElement));
    await practiceMenu.click();
    await roomItem('Download files').click();
    const downloads = page.getByRole('dialog', { name: 'Download files' });
    await visible(downloads);
    for (const file of songs[0].files) {
      const anchor = downloads.locator('a[download="' + file.name + '"]');
      assert((await anchor.getAttribute('href')).endsWith('/files/' + file.key));
    }
    await check('song-downloads');
    await button('Close downloads').click();
    await downloads.waitFor({ state: 'hidden' });
    // The menu holds the rating. It's the same number the hub shows.
    await practiceMenu.click();
    const feeling = page.getByRole('group', { name: 'How you feel about Body' });
    await feeling.getByRole('button', { name: '4 out of 5' }).click();
    await visible(feeling.getByRole('button', { name: '4 out of 5', pressed: true }));
    await check('rating');
    await page.keyboard.press('Escape');
    // Volume starts at 100%, goes down to silence and mutes in one press.
    const volume = page.getByRole('button', { name: /^Volume, / });
    assert.equal(await volume.getAttribute('aria-label'), 'Volume, 100%');
    await volume.click();
    const level = page.getByRole('slider', { name: 'Volume', exact: true });
    assert.equal(await level.getAttribute('aria-valuetext'), '100%');
    await level.fill('0');
    assert.equal(await volume.getAttribute('aria-label'), 'Volume, muted');
    await level.fill('75');
    assert.equal(await volume.getAttribute('aria-label'), 'Volume, 200%');
    await check('volume');
    await level.fill('50');
    await page.getByRole('dialog', { name: 'Volume' }).getByRole('button').first().click();
    assert.equal(await volume.getAttribute('aria-label'), 'Volume, muted');
    await page.getByRole('dialog', { name: 'Volume' }).getByRole('button').first().click();
    assert.equal(await volume.getAttribute('aria-label'), 'Volume, 100%');
    await page.keyboard.press('Escape');
    await level.waitFor({ state: 'hidden' });
    const reader = page.locator('.vu-reader-surface');
    const bar = page.locator('.vu-corner-measure').first();
    const currentMeasure = await bar.textContent();
    await voice.click();
    const covering = page.getByRole('dialog', { name: 'Choose voice part' });
    await visible(covering);
    assert(await reader.evaluate(el => el.inert), 'Covered score controls should be unavailable');
    const paper = await page.locator('.vu-score-viewport').first().boundingBox();
    await page.mouse.click(paper.x + 12, paper.y + paper.height - 12);
    await covering.waitFor({ state: 'hidden' });
    assert.equal(await reader.evaluate(el => el.inert), false);
    assert.equal(await bar.textContent(), currentMeasure, 'Dismissing a menu should leave the measure alone');
    await check('tap-outside-menu');
    await voice.click();
    const partDialog = page.getByRole('dialog', { name: 'Choose voice part' });
    await visible(partDialog);
    await partDialog.getByRole('button', { name: 'Blend', exact: true }).click();
    const blend = partDialog.getByRole('slider', { name: 'Full background volume' });
    await visible(blend);
    const initial = Number(await blend.inputValue());
    await blend.press('ArrowRight');
    assert.ok(Number(await blend.inputValue()) > initial);
    await check('voice-blend');
    await partDialog.getByRole('button', { name: 'My part', exact: true }).click();
    await page.keyboard.press('Escape');
    await partDialog.waitFor({ state: 'hidden' });

    await button('Practice settings').click();
    const settings = page.getByRole('dialog', { name: 'Practice settings' });
    await visible(settings);
    const speed = settings.getByRole('slider', { name: 'Playback speed' });
    const original = Number(await speed.inputValue());
    await button('Decrease playback speed').click();
    assert.equal(Number(await speed.inputValue()), original - 5);
    await button('Increase playback speed').click();
    assert.equal(Number(await speed.inputValue()), original);
    await check('playback-settings');
    const pane = name => settings.getByRole('button', { name, exact: true });
    await pane('Mixer').click();
    await check('mixer');
    await pane('Score').click();
    assert.equal(await settings.getByRole('button', { name: /^Show .+ only$/i }).count(), 0);
    const follow = pane('Follow score');
    const before = await follow.getAttribute('aria-pressed');
    await follow.click();
    assert.notEqual(await follow.getAttribute('aria-pressed'), before);
    await follow.click();
    await check('score-settings');
    await pane('Markers').click();
    await pane('Edit bookmark m. 8').click();
    await settings.getByLabel('Note for m. 8').fill('Breathe together');
    await pane('Save note').click();
    await visible(settings.getByText('Breathe together'));
    await pane('Remove bookmark m. 8').click();
    await pane('Keep').click();
    await visible(settings.getByText('Breathe together'));
    await check('markers');
    await button('Close settings').click();
    await settings.waitFor({ state: 'hidden' });
    await button('Fullscreen').click();
    await visible(button('Show song controls'));
    assert.equal(await page.locator('.vu-transport').isVisible(), false, 'Fullscreen shows only the score');
    await check('fullscreen');
    await button('Show song controls').click();
    await visible(voice);
    await check('fullscreen-controls');
    await button('Exit fullscreen').click();
    await visible(button('Fullscreen'));
    const zoomStep = async (action, key) => {
      if (width >= 380) return button(action).click();
      await button('Choose zoom percentage').click();
      await page.keyboard.press(key);
      await page.keyboard.press('Enter');
    };
    await zoomStep('Zoom in', 'ArrowDown');
    assert.equal(await button('Choose zoom percentage').innerText(), '115%');
    await zoomStep('Zoom out', 'ArrowUp');
    assert.equal(await button('Choose zoom percentage').innerText(), '100%');
    await check('score-zoom');
    await require('./score-tools.cjs')({ page, button, visible, check });

    if (screen !== 'phone') return;
    const ink = await drawStroke();
    await check('score-stroke');
    const stroke = await ink.first().getAttribute('d');
    await button('Exit drawing mode').click();
    await page.reload();
    await visible(ink);
    assert.equal(await ink.first().getAttribute('d'), stroke, 'Ink must keep its original geometry');
    await check('stroke-reloaded');
    await button('Practice settings').click();
    await pane('Markers').click();
    await visible(settings.getByText('Breathe together'));
    await check('note-reloaded');
    await page.keyboard.press('Escape');
    await settings.waitFor({ state: 'hidden' });
    await button('Draw on score').click();
    await button('Clear drawings').click();
    await visible(page.getByText('Clear all drawings on this score?'));
    await check('clear-confirm');
    await page.keyboard.press('Escape');
    await visible(ink);
    await button('Undo stroke').click();
    await ink.waitFor({ state: 'detached' });
    await button('Exit drawing mode').click();
    if (await button('Clear loop').isVisible()) await button('Clear loop').click();
    await check('stroke-undo');
  }

  async function drillCompletion() {
    await button('Loop trainer').click();
    const dialog = page.getByRole('dialog', { name: 'Loop trainer' });
    await visible(dialog.getByRole('group', { name: 'Saved ranges' }));
    await button('1 bar').click();
    await button('3 passes').click();
    await dialog.getByRole('checkbox', { name: /Add 5% each pass/ }).check();
    await button('Start loop').click();
    const indicator = page.locator('.vu-pass-count');
    for (const [pass, percent] of [[1, 80], [2, 85], [3, 90]]) {
      await visible(indicator.filter({ hasText: 'Pass ' + pass + '/3' }));
      assert.match(await indicator.innerText(), new RegExp(percent + '%'));
      await page.waitForFunction(rate => [...document.querySelectorAll('audio')].some(a =>
        !a.paused && Math.abs(a.playbackRate - rate) < 0.01), percent / 100);
    }
    await visible(page.getByText(/3 passes complete/));
    await visible(button('Play'));
    assert(await page.locator('audio').first().evaluate(audio => audio.paused), 'Playback must stop after three passes');
    await check('ramp-complete');
    await button('Repeat drill').click();
    await visible(indicator.filter({ hasText: 'Pass 1/3' }));
    await button('Clear loop').click();
    if (await button('Pause').isVisible()) await button('Pause').click();
    await check('repeat-drill');
  }

  async function chooseSong() {
    // The title opens every other song.
    await button('Choose a song. Now open: Body').click();
    const list = page.getByRole('dialog', { name: 'Songs' });
    await visible(list);
    const search = list.getByRole('searchbox', { name: 'Search songs' });
    assert.equal(await list.getByText('Retired song').count(), 0, 'Unpublished songs must be filtered out');
    const plan = list.locator('section').first();
    assert.equal(await plan.locator('.vu-songs-open').count(), 2, 'The next rehearsal comes first');
    await check('song-list');
    controls.syncPaused = screen === 'phone';
    await search.fill('cure');
    await list.getByRole('button', { name: 'Favorite Cure for Me' }).click();
    await visible(list.getByRole('button', { name: 'Favorite Cure for Me', pressed: true }));
    await search.clear();
    await list.getByRole('button', { name: 'Favorites', exact: true }).click();
    const titles = await list.locator('.vu-songs-open strong').allTextContents();
    assert.deepEqual(titles.sort(), roomOnly ? ['Cure for Me'] : ['Cure for Me', 'Disease'], 'Only favorites should be listed');
    await check('favorites');
    await list.getByRole('button', { name: 'All songs', exact: true }).click();
    await search.fill('cure');
    await search.press('Enter');
    await visible(heading('Cure for Me'));
    await list.waitFor({ state: 'hidden' });
    await check('change-song');
    if (controls.syncPaused) {
      const notice = page.getByRole('status').filter({ hasText: /sync paused/i });
      await visible(notice);
      await check('save-retry');
      controls.syncPaused = false;
      await notice.getByRole('button', { name: 'Retry' }).click();
      await notice.waitFor({ state: 'hidden' });
      assert.equal(data.practice.settings['star:' + songs[1].id], true, 'Retry must save the pending favorite');
      await check('save-recovered');
    }
  }

  async function reopening() {
    // Move well into the song, leave, and come back. It starts at the top.
    await page.goto(origin + '/rehearsal?song=body&t=12.5');
    await visible(heading('Body'));
    const at = seconds => page.waitForFunction(t => [...document.querySelectorAll('audio')].some(a =>
      a.paused && Math.abs(a.currentTime - t) < 0.1), seconds);
    await at(12.5);
    await check('timestamp');
    await button('Choose a song. Now open: Body').click();
    await page.getByRole('dialog', { name: 'Songs' }).getByRole('button', { name: /^Disease/ }).first().click();
    await visible(heading('Disease'));
    await page.goto(origin + '/rehearsal?song=body');
    await visible(heading('Body'));
    await at(0);
    assert.equal(Object.keys(data.practice.settings).some(key => key.startsWith('time:')), false, 'Positions are not stored');
    // Links sent before the queue was removed still open the right song.
    await page.goto(origin + '/rehearsal?plan=r1');
    await visible(heading('Body'));
    if (!officer) { await check('starts-at-top'); return; }
    // Keep the initial stream pending as we move away and back. Destroying
    // PDF.js while it opens that stream produces an uncaught worker error.
    let releasePdf;
    controls.holdPdf = new Promise(resolve => { releasePdf = resolve; });
    const downloads = stats.pdfRequests;
    try {
      await page.goto(origin + '/rehearsal?song=body');
      await visible(heading('Body'));
      if (stats.pdfRequests === downloads) await page.waitForRequest('**/files/mock/score.pdf');
      for (const [from, to] of [['Body', 'Cure for Me'], ['Cure for Me', 'Body']]) {
        await button('Choose a song. Now open: ' + from).click();
        await page.getByRole('dialog', { name: 'Songs' }).locator('.vu-songs-row:has(.vu-songs-icon) .vu-songs-open').filter({ hasText: to }).first().click();
        await visible(heading(to));
      }
    } finally {
      releasePdf?.();
      controls.holdPdf = undefined;
    }
    await waitForSheet();
    assert.equal(stats.pdfRequests, downloads + 1, 'Returning to an in-flight PDF must reuse the request');
    await check('slow-score-return');
  }

  async function recovery() {
    if (screen !== 'phone') return;
    controls.catalogOffline = true;
    await page.reload();
    await visible(button('Retry'));
    await visible(page.getByText(/Room 105/));
    await check('schedule-without-media');
    controls.catalogOffline = false;
    await button('Retry').click();
    await visible(next.getByRole('link', { name: /Body/ }));
    await check('library-recovered');

    {
      controls.mismatchedMember = true;
      await page.reload();
      await visible(button('Retry'));
      assert.equal(await page.getByText(/Room 105/).count(), 0, 'Mixed-member snapshots must never appear');
      controls.mismatchedMember = false;
      await button('Retry').click();
      await visible(next.getByRole('link', { name: /Body/ }));
      await check('account-recovered');
    }
  }

  async function legacyFallback() {
    if (screen !== 'phone') return;
    controls.noBootstrap = true;
    const legacyReads = stats.calls.state || 0;
    await page.goto(origin + '/rehearsal?song=body');
    await visible(heading('Body'));
    assert(stats.calls.state > legacyReads, 'A missing snapshot RPC should fall back to individual reads');
    await check('legacy-practice');
    if (!roomOnly) {
      await page.goto(origin + '/s');
      await visible(next.getByRole('link', { name: /Body/ }));
      await check('legacy-hub');
    }
    controls.noBootstrap = false;
  }

  async function logout() {
    const secondTab = screen === 'phone' ? await ctx.newPage() : null;
    if (secondTab) {
      await secondTab.goto(origin + '/s?view=officers');
      await visible(secondTab.getByText(/Room 105/));
      assert.equal(await secondTab.getByRole('heading', { name: 'Officer tools' }).count(), 0);
      await page.bringToFront();
    }
    await account();
    await page.getByRole('menuitem', { name: /sign out/i }).click();
    await signedOut();
    if (secondTab) {
      await visible(secondTab.getByLabel(/your name/i));
      assert.equal(await secondTab.getByText(/Room 105/).count(), 0, 'Other tabs must drop member data on sign out');
      await secondTab.close();
      await check('cross-tab-reset');
    }
    await page.reload();
    await signedOut();
    await check('logout-session-reset');

    if (screen === 'phone') {
      controls.expired = true;
      await page.evaluate(({ token, sessionKey, memberKey, memberId }) => {
        localStorage.setItem(sessionKey, token);
        localStorage.setItem(memberKey, memberId);
      }, { token, sessionKey, memberKey, memberId });
      await page.goto(origin + '/rehearsal?song=body');
      await signedOut();
      controls.expired = false;
      await check('expired-session');
      await page.addInitScript(() => Object.defineProperty(navigator, 'standalone', { value: true, configurable: true }));
      await page.goto(origin + '/');
      await visible(heading('Sign in to practice'));
      await signedOut();
      await check('standalone');
      {
        await page.goto(origin + '/rehearsal?song=body&m=3&end=5&loop=1');
        await signedOut();
        // This device has signed in before, so the name may already be chosen.
        const pw = page.locator('input[name=password]');
        await page.getByRole('group', { name: 'Account' }).getByRole('button', { name: 'Sign in' }).click();
        await page.getByLabel(/your name/i).first().selectOption(memberId);
        await pw.fill('fixture-password');
        await button('Show password').click();
        assert.equal(await pw.getAttribute('type'), 'text');
        await button('Hide password').click();
        assert.equal(await pw.getAttribute('type'), 'password');
        await pw.press('Enter');
        await visible(button('Clear loop'));
        assert.match(await page.locator('.vu-active-loop-bar').innerText(), /m\.\s*3[–-]5/);
        await check('login-to-loop');
        // Someone new: pick an unclaimed name, choose a password, and you're in.
        await page.evaluate(() => localStorage.clear());
        await page.goto(origin + '/s');
        await page.getByLabel(/your name/i).first().selectOption('fixture-new-singer');
        await page.getByLabel('Choose a password').fill('eight-or-more');
        assert.equal(await page.locator('.vh-credentials input').count(), 1, 'A name and one password are enough');
        await page.locator('.vh-credentials form > .vu-hub-button').click();
        await visible(next.getByText(/Room 105/));
        assert.equal(stats.created, 1);
        await page.reload();
        await visible(next.getByText(/Room 105/));
        await check('new-account');
      }
    }
  }

  try {
    if (!officer || roomOnly || editionOnly || layoutOnly) {
      await page.addInitScript(({ token, sessionKey, memberKey, memberId }) => {
        if (sessionStorage.getItem('seeded')) return;
        localStorage.setItem(sessionKey, token);
        localStorage.setItem(memberKey, memberId);
        sessionStorage.setItem('seeded', 'true');
      }, { token, sessionKey, memberKey, memberId });
    }
    if (layoutOnly) return await require('./room-layout.cjs')({
      page, origin, stats, data, preparedSong, check, waitForSheet,
    });
    if (editionOnly) return await scoreEditions();
    if (roomOnly) {
      await page.goto(origin + '/rehearsal?song=body&m=3&end=5&loop=1');
    } else {
      await visitHub();
      await hubShortcuts();
      if (officer) await officerTools();
      await remindersAndSchedule();
    }
    await player();
    await practiceTools();
    if (screen === 'phone') await drillCompletion();
    await chooseSong();
    if (!roomOnly) {
      await openPracticeMenu();
      await roomItem('Member Hub').click();
      const library = page.getByRole('region', { name: 'Songs', exact: true });
      await visible(library.getByRole('group', { name: 'How you feel about Body' }).getByRole('button', { name: '4 out of 5', pressed: true }));
      await visible(library.getByRole('button', { name: 'Favorite Cure for Me', pressed: true }));
      assert.equal(await page.getByText(/resume|jump back/i).count(), 0);
      assert.equal(await page.getByText('Breathe together').count(), 0, 'Practice notes stay in the reader');
      await check('practice-to-hub');
    }
    await reopening();
    if (process.env.ROOM_EXTENDED === '1') {
      await require('./room-actions.cjs')({
        screen, officer, page, origin, visible, heading, check, button, controls, stats, data, songs, openPracticeMenu,
      });
    }
    await scoreEditions();
    if (process.env.ROOM_EXTENDED === '1' && screen === 'phone') {
      await require('./audio-practice.cjs')({ page, button, visible, check, songs, origin });
    }
    if (!roomOnly) {
      await page.goto(origin + '/s');
      await visible(next);
      await recovery();
    }
    await legacyFallback();
    if (!roomOnly) await logout();
  } catch (error) {
    stats.failure = error.message.slice(0, 600);
    stats.lastView = (await page.locator('body').innerText().catch(() => '')).slice(0, 500);
    if (shots) await page.screenshot({ path: path.join(shots, screen + '-failure.jpg'), quality: 75 }).catch(() => {});
  } finally {
    await ctx.close();
    console.log(JSON.stringify(stats));
    if (stats.failure || stats.errors.length || stats.console.length || stats.overflow.length) process.exitCode = 1;
  }
}

async function main() {
  assert(fs.existsSync(path.join(root, 'index.html')), 'Build the site first, or set BUILD_DIR.');
  assert(selected === 'all' || Object.hasOwn(screens, selected), 'Choose all, phone, small, desktop, or landscape');
  if (editionOnly) {
    // Exclude the test harness's gzip estimator from first-render timings.
    const assets = path.join(root, 'assets');
    for (const name of fs.readdirSync(assets).filter(name => /\.m?js$/.test(name))) {
      const file = path.join(assets, name);
      compression.set(file, gzipSync(fs.readFileSync(file)).length);
    }
  }
  if (shots) fs.mkdirSync(shots, { recursive: true });
  const executablePath = process.env.CHROMIUM_PATH || undefined;
  const browser = await chromium.launch({ executablePath, args: ['--disable-dev-shm-usage'] });
  try {
    for (const screen of selected === 'all' ? Object.keys(screens) : [selected]) await run(browser, screen);
  } finally {
    await browser.close();
  }
}
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
module.exports = { intercept, fixture, preparedScore, preparedSong, songs, origin, token, sessionKey, memberKey, memberId };
