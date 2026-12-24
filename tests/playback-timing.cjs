/**
 * Records what the practice piano actually plays and measures its timing.
 * Build first, then run node tests/playback-timing.cjs. The page is made to
 * stall for 300 ms out of every 700 to imitate a phone drawing a long score.
 * PIANO_FIXTURE maps the older CDN samples to local ones for older builds.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const { intercept, fixture, preparedSong, songs, origin, token, sessionKey, memberKey, memberId } = require('./member-smoke.cjs');

// A quarter note every half second, like a click, under six sustained parts.
const parts = { Tenor: Array.from({ length: 32 }, (_, i) => ({ pitch: 72, start: i / 2, end: i / 2 + 0.12, velocity: 0.8 })) };
['Soprano', 'Mezzo', 'Alto', 'Baritone', 'Bass', 'Solo'].forEach((name, k) => {
  parts[name] = Array.from({ length: 64 }, (_, i) => ({ pitch: 48 + k * 4, start: i / 4, end: i / 4 + 0.2, velocity: 0.5 }));
});

function recorder() {
  // Tap everything sent to the speakers, on the audio thread.
  const connect = AudioNode.prototype.connect;
  const code = `registerProcessor('tap', class extends AudioWorkletProcessor {
    process(inputs) { const x = inputs[0]; if (x[0]) this.port.postMessage([currentTime, x[0].slice()]); return true; } })`;
  const url = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }));
  window.heard = [];
  const taps = new WeakMap();
  AudioNode.prototype.connect = function (target, ...rest) {
    if (target instanceof AudioDestinationNode && this.context instanceof AudioContext && !this.isTap) {
      let tap = taps.get(this.context);
      if (!tap) {
        const { context } = this;
        window.rate = context.sampleRate;
        const input = context.createGain();
        tap = { input };
        taps.set(context, tap);
        context.audioWorklet.addModule(url).then(() => {
          const node = new AudioWorkletNode(context, 'tap');
          node.isTap = true;
          connect.call(input, node);
          connect.call(node, context.destination);
          node.port.onmessage = event => window.heard.push(event.data);
        });
      }
      connect.call(this, tap.input);
    }
    return connect.call(this, target, ...rest);
  };
}

function onsets(blocks, rate) {
  const values = [];
  const start = blocks[0]?.[0] ?? 0;
  for (const [at, data] of blocks) {
    for (let i = 0; i < data.length; i++) values[Math.round((at - start) * rate) + i] = data[i];
  }
  const hop = Math.round(rate * 0.001);
  const power = [];
  for (let i = 0; i + hop < values.length; i += hop) {
    let sum = 0;
    for (let j = 0; j < hop; j++) sum += (values[i + j] || 0) ** 2;
    power.push(Math.sqrt(sum / hop));
  }
  const peak = [...power].sort((a, b) => b - a)[Math.floor(power.length * 0.01)] || 1;
  const found = [];
  for (let i = 4; i < power.length; i++) {
    const before = Math.max(...power.slice(Math.max(0, i - 40), i - 2));
    if (power[i] > peak * 0.25 && power[i] > before * 2.2 && (!found.length || i - found.at(-1) > 120)) found.push(i);
  }
  return found.map(i => start + i / 1000);
}

async function main() {
  const executablePath = process.env.CHROMIUM_PATH || undefined;
  const browser = await chromium.launch({ executablePath, args: ['--autoplay-policy=no-user-gesture-required'] });
  const results = {};
  try {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block', timezoneId: 'America/Chicago' });
    const stats = { calls: {}, errors: [], pdfRequests: 0 };
    const data = fixture(true);
    data.tracks = parts;
    const song = preparedSong('Arrangement');
    song.files = song.files.filter(file => file.kind === 'source');
    data.songs = { songs: [song, ...songs.slice(1)] };
    data.practice.settings.part = 'Tenor';
    await intercept(ctx, data, stats, new Set(), {});
    if (process.env.PIANO_FIXTURE) await ctx.route('**/salamander/*.mp3', route => {
      const [, name, octave] = path.basename(route.request().url()).match(/^([A-G]s?)(\d)/);
      const key = ['C', 'Cs', 'D', 'Ds', 'E', 'F', 'Fs', 'G', 'Gs', 'A', 'As', 'B'].indexOf(name) + 12 * (Number(octave) + 1);
      return route.fulfill({ path: path.join(process.env.PIANO_FIXTURE, key + '.mp3'), headers: { 'access-control-allow-origin': '*' } });
    });
    const page = await ctx.newPage();
    await page.addInitScript(({ token, sessionKey, memberKey, memberId }) => {
      localStorage.setItem(sessionKey, token);
      localStorage.setItem(memberKey, memberId);
    }, { token, sessionKey, memberKey, memberId });
    await page.addInitScript(recorder);
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
    const button = name => page.getByRole('button', { name, exact: true }).first();
    const opened = Date.now();
    await page.goto(origin + '/rehearsal?song=arrangement');
    await page.waitForFunction(() => document.querySelector('.vu-transport .vu-play:not([disabled])'), null, { timeout: 60000 });
    // Tap at once, as a singer would, and wait for the first real sound.
    await page.locator('.vu-play').click();
    const first = await page.waitForFunction(() => window.heard?.some(([, data]) => data.some(x => Math.abs(x) > 0.02)), null, { timeout: 45000 })
      .then(() => Date.now() - opened, () => null);
    results.openToFirstSoundMs = first;
    if (first === null) {
      // The older room scrolled silently after an early tap. Try once more.
      await page.locator('.vu-play').click();
      await page.waitForFunction(() => document.querySelector('audio')?.currentSrc.startsWith('blob:'), null, { timeout: 60000 });
      await page.locator('input[aria-label="Playback position"]').fill('0');
      await page.locator('.vu-play').click();
      await page.waitForFunction(() => window.heard?.length > 50, null, { timeout: 30000 });
    }
    const measure = async (label, seconds, period, stall = true) => {
      await page.evaluate(stalls => {
        window.heard = [];
        clearInterval(window.stall);
        if (stalls) window.stall = setInterval(() => { const end = performance.now() + 300; while (performance.now() < end); }, 700);
      }, stall);
      await page.waitForTimeout(seconds * 1000);
      const [blocks, rate] = await page.evaluate(() => { clearInterval(window.stall); return [window.heard.map(([t, d]) => [t, Array.from(d)]), window.rate]; });
      const times = onsets(blocks, rate);
      const errors = times.slice(1).map((time, i) => {
        const step = time - times[i];
        return Math.abs(step - Math.max(1, Math.round(step / period)) * period) * 1000;
      }).sort((a, b) => a - b);
      results[label] = {
        notes: times.length, expected: Math.floor((blocks.length ? blocks.at(-1)[0] - blocks[0][0] : seconds) / period),
        medianMs: +(errors[errors.length >> 1] ?? NaN).toFixed(1), worstMs: +(errors.at(-1) ?? NaN).toFixed(1),
      };
    };
    await measure('steady', 7, 0.5);
    if (await button('Pause').isVisible()) await button('Pause').click();
    await page.goto(origin + '/rehearsal?song=arrangement&m=1&end=1&loop=1');
    await page.waitForFunction(() => document.querySelector('.vu-play:not([disabled])'), null, { timeout: 60000 });
    if (process.env.PIANO_FIXTURE) await page.waitForFunction(() => document.querySelector('audio')?.currentSrc.startsWith('blob:'), null, { timeout: 60000 });
    await page.locator('.vu-play').click();
    await page.waitForFunction(() => window.heard?.length > 50, null, { timeout: 30000 });
    await measure('looping', 9, 0.5);
    if (!process.env.PIANO_FIXTURE) {
      await button('Practice settings').click();
      const speed = page.getByRole('slider', { name: 'Playback speed' });
      for (let i = 0; i < 4; i++) await speed.press('ArrowLeft');
      await page.waitForTimeout(400);
      await measure('at 80%', 7, 0.625);
      await page.getByRole('button', { name: 'Metronome', exact: true }).click();
      await page.waitForTimeout(300);
      results.stillPlaying = await button('Pause').isVisible();
    }
    results.errors = stats.errors;
  } finally { await browser.close(); }
  console.log(JSON.stringify(results, null, 1));
  if (process.env.PIANO_FIXTURE) return;
  assert.deepEqual(results.errors, []);
  assert(results.openToFirstSoundMs, 'An early tap must still start the piano');
  for (const label of ['steady', 'looping', 'at 80%']) {
    const { notes, expected, worstMs } = results[label];
    assert(notes >= expected - 1 && notes <= expected + 2, label + ': missing or doubled notes');
    assert(worstMs <= 6, label + ': a note landed ' + worstMs + ' ms off');
  }
  assert(results.stillPlaying);
}
if (!fs.existsSync(path.resolve(process.env.BUILD_DIR || path.join(__dirname, '..', 'build'), 'index.html'))) throw Error('Build the site first.');
main().catch(error => { console.error(error); process.exitCode = 1; });
