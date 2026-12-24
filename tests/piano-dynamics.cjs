/**
 * Records the practice piano and checks that written dynamics reach the ear.
 * Build first, then run node tests/piano-dynamics.cjs. All data is synthetic.
 */
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { intercept, fixture, preparedSong, songs, origin, token, sessionKey, memberKey, memberId } = require('./member-smoke.cjs');

// Two seconds each of pp, mf and ff, then a chord held through a crescendo and
// one held through a decrescendo. The full group sings, as in a real score.
const pitches = { Soprano: 72, Mezzo: 67, Alto: 64, Tenor: 60, Baritone: 55, Bass: 48, Solo: 76 };
const velocity = value => value / 127;
const parts = Object.fromEntries(Object.entries(pitches).map(([name, pitch]) => [name, [
  ...[33, 80, 112].flatMap((level, block) => [0, 0.5, 1, 1.5].map(beat => (
    { pitch, start: block * 2 + beat, end: block * 2 + beat + 0.45, velocity: velocity(level) }))),
  { pitch, start: 6, end: 8, velocity: velocity(49), swell: [[6, velocity(49)], [8, velocity(112)]] },
  { pitch, start: 8, end: 10, velocity: velocity(112), swell: [[8, velocity(112)], [10, velocity(33)]] },
  { pitch, start: 10, end: 12, velocity: velocity(80) },
]]));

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


async function main() {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--autoplay-policy=no-user-gesture-required'] });
  try {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block', timezoneId: 'America/Chicago' });
    const stats = { calls: {}, errors: [], pdfRequests: 0 };
    const data = fixture(true);
    data.tracks = parts;
    const song = preparedSong('Arrangement');
    song.files = song.files.filter(file => file.kind === 'source');
    data.songs = { songs: [song, ...songs.slice(1)] };
    data.practice.settings = { part: 'Full' };
    await intercept(ctx, data, stats, new Set(), {});
    await ctx.route('**/*.mscz', route => route.fulfill({ status: 404, headers: { 'access-control-allow-origin': '*' } }));
    const page = await ctx.newPage();
    await page.addInitScript(({ token, sessionKey, memberKey, memberId }) => {
      localStorage.setItem(sessionKey, token);
      localStorage.setItem(memberKey, memberId);
    }, { token, sessionKey, memberKey, memberId });
    await page.addInitScript(recorder);
    await page.goto(origin + '/rehearsal?song=arrangement');
    await page.locator('.vu-transport .vu-play:not([disabled])').click();
    await page.waitForFunction(() => window.heard?.length && window.heard.at(-1)[0] - window.heard.find(([, d]) => d.some(x => Math.abs(x) > 0.001))?.[0] > 11.5, null, { timeout: 60000 });
    const [blocks, rate] = await page.evaluate(() => [window.heard.map(([t, d]) => [t, Array.from(d)]), window.rate]);
    const start = blocks.find(([, d]) => d.some(x => Math.abs(x) > 0.001))[0];
    const level = (from, to) => {
      let sum = 0; let count = 0; let peak = 0;
      for (const [at, d] of blocks) {
        if (at - start < from || at - start >= to) continue;
        for (const x of d) { sum += x * x; count++; peak = Math.max(peak, Math.abs(x)); }
      }
      return { db: +(10 * Math.log10(sum / count)).toFixed(1), peak: +peak.toFixed(2) };
    };
    const heard = { pp: level(0, 2), mf: level(2, 4), ff: level(4, 6),
      crescStart: level(6.1, 6.5), crescEnd: level(7.5, 7.9), decrescStart: level(8.1, 8.5), decrescEnd: level(9.5, 9.9),
      plainStart: level(10.1, 10.5), plainEnd: level(11.1, 11.5), rate };
    console.log(JSON.stringify(heard, null, 1));
    if (process.env.REPORT) return;
    assert(heard.mf.db - heard.pp.db > 9, 'pp must be clearly softer than mf');
    assert(heard.ff.db - heard.mf.db > 3, 'ff must be clearly louder than mf');
    assert(heard.crescEnd.db - heard.crescStart.db > 3, 'A held note grows through a crescendo');
    assert(heard.decrescStart.db - heard.decrescEnd.db > 10, 'A held note fades through a decrescendo');
    assert(heard.ff.peak < 1, 'Loud chords must not clip');
    assert.deepEqual(stats.errors, []);
  } finally { await browser.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
