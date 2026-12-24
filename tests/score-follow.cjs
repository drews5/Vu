/**
 * Checks the playhead and hairpins against MuseScore's own engine.
 * Run after npm run setup:musescore: node tests/score-follow.cjs [scores.mscz]
 * The default score is synthetic and awkward on purpose: uneven rhythms, ties,
 * rests on the downbeat, seconds, long lyrics and a tempo change mid-measure.
 */
const assert = require('node:assert/strict');
const { readFile } = require('node:fs/promises');
const { basename } = require('node:path');
const { chromium } = require('playwright');

const note = (pitch, type, extra = '', dots = 0) => `<Chord>${dots ? `<dots>${dots}</dots>` : ''}<durationType>${type}</durationType>${extra}
  ${[pitch].flat().map(p => `<Note><pitch>${p}</pitch><tpc>${14 + (p % 12 === 1 ? 7 : 0)}</tpc></Note>`).join('')}</Chord>`;
const rest = type => `<Rest><durationType>${type}</durationType></Rest>`;
const word = text => `<Lyrics><text>${text}</text></Lyrics>`;
const dynamic = name => `<Dynamic><subtype>${name}</subtype></Dynamic>`;
const hairpin = (subtype, measures) => `<Spanner type="HairPin"><HairPin><subtype>${subtype}</subtype></HairPin><next><location><measures>${measures}</measures></location></next></Spanner>`;
const close = measures => `<Spanner type="HairPin"><prev><location><measures>-${measures}</measures></location></prev></Spanner>`;

function fixture() {
  const bars = [
    [dynamic('p') + hairpin(0, 1) + note(60, 'whole', word('ooh')), note(64, 'eighth', word('strength')) + note(65, 'eighth', word('through')) + note(67, 'quarter') + note(69, 'half', word('a'))],
    [close(1) + dynamic('f') + note(61, 'quarter', word('la')) + rest('quarter') + note(63, 'half'), rest('quarter') + note(67, '16th') + note(69, '16th') + note(71, 'eighth') + note(72, 'half')],
    [rest('half') + note([60, 62], 'half', word('scratched')), rest('eighth') + note(66, 'quarter', '', 1) + note(66, 'half')],
    [hairpin(1, 1) + note(60, 'whole'), note(72, 'half') + '<Tempo><tempo>1</tempo><followText>0</followText><text>slower</text></Tempo>' + note(71, 'half')],
    [close(1) + dynamic('pp') + note(60, 'quarter', '', 1) + note(61, 'eighth') + note(62, 'half'), note(72, 'eighth') + note(71, 'eighth') + note(69, 'eighth') + note(67, 'eighth') + note(65, 'eighth') + note(64, 'eighth') + note(62, 'eighth') + note(61, 'eighth')],
    [rest('measure').replace('</durationType>', '</durationType><duration>4/4</duration>'), note(60, 'whole', word('amen'))],
  ];
  const part = (name, id) => `<Part><Staff id="${id}"><StaffType group="pitched"><name>stdNormal</name></StaffType></Staff><trackName>${name}</trackName>
    <Instrument id="voice"><longName>${name}</longName><instrumentId>voice</instrumentId><Channel><program value="52"/></Channel></Instrument></Part>`;
  const staff = index => `<Staff id="${index + 1}">${[...bars, ...bars].map((bar, n) => `<Measure><voice>
    ${n ? '' : '<KeySig><accidental>2</accidental></KeySig><TimeSig><sigN>4</sigN><sigD>4</sigD></TimeSig>'}${bar[index]}</voice></Measure>`).join('')}</Staff>`;
  return Buffer.from(`<?xml version="1.0" encoding="UTF-8"?><museScore version="4.60"><Score><Division>480</Division>
    ${part('Alto', 1)}${part('Soprano', 2)}${staff(0)}${staff(1)}</Score></museScore>`);
}

async function run() {
  const { createServer } = await import('vite');
  const server = await createServer({ configFile: false, server: { host: '127.0.0.1', port: 0, hmr: false, watch: null },
    cacheDir: 'node_modules/.vite-layout-test', appType: 'custom' });
  let browser;
  try {
    await server.listen();
    const url = server.resolvedUrls.local[0];
    browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
    const page = await browser.newPage();
    await page.route('**/blank', route => route.fulfill({ contentType: 'text/html', body: '<title>Test</title>' }));
    await page.goto(url + 'blank');
    for (const path of [null, ...process.argv.slice(2)]) {
      const name = path ? basename(path) : 'fixture.mscx';
      const data = (path ? await readFile(path) : fixture()).toString('base64');
      const result = await page.evaluate(async ({ data, name }) => {
        const { openMuseScore } = await import('/src/rehearsal/museScorePdf.ts');
        const { readMuseScore } = await import('/src/rehearsal/museScore.ts');
        const { nativePianoTracks } = await import('/src/rehearsal/museScoreMidi.ts');
        const { exportScore } = await import('/src/rehearsal/rehearsalArrangement.ts');
        const { pageHeads, lineAnchors, anchorAt } = await import('/src/rehearsal/noteColumns.ts');
        const { addSwells } = await import('/src/rehearsal/swells.ts');
        const { openScoreDocument } = await import('/src/rehearsal/scoreDocument.ts');
        const file = new File([Uint8Array.from(atob(data), c => c.charCodeAt(0))], name);
        const practice = await readMuseScore(name, await file.arrayBuffer());
        const score = await openMuseScore(file);
        const layout = await score.measurePositions();
        const segments = await score.segmentPositions();
        const tracks = nativePianoTracks(await score.saveMidi(false, false), practice.staves);
        const times = [...practice.chart.times];
        for (const event of layout.events) times[event.elid] = event.position / 1000;
        const { pdf, chart } = await exportScore(score, layout, { ...practice.chart, times }, practice.staves);
        const link = URL.createObjectURL(pdf);
        const document = await openScoreDocument(link).promise;
        const errors = [];
        for (const system of chart.systems) {
          const marks = await pageHeads(document, system.page, chart.systems.filter(s => s.page === system.page));
          const { width, height } = layout.pageSize;
          const anchors = lineAnchors(system, marks, chart, width / height, tracks);
          const space = Object.values(system.staffs)[0];
          const unit = (space[1] - space[0]) / 1.85 / 4 * height;
          const [from, to] = [chart.times[system.first - 1], chart.times[system.first + system.x.length - 2]];
          for (const [i, event] of segments.events.entries()) {
            const time = event.position / 1000;
            if (time < from - 0.001 || time >= to - 0.001) continue;
            const spot = segments.elements.find(element => element.id === event.elid) ?? segments.elements[i];
            const flat = (() => { const m = chart.times.findLastIndex(t => t <= time + 0.001); const n = m + 1 - system.first;
              const p = (time - chart.times[m]) / (chart.times[m + 1] - chart.times[m]); return (system.x[n] + (system.x[n + 1] - system.x[n]) * p) * width; })();
            errors.push({ time, off: (anchorAt(anchors, time) * width - spot.x) / unit - 0.6, before: (flat - spot.x) / unit - 0.6 });
          }
        }
        const swells = addSwells(tracks, chart);
        return { errors, hairpins: chart.hairpins, swells: Object.fromEntries(Object.entries(swells).map(([k, v]) => [k, v.filter(n => n.swell)])) };
      }, { data, name });
      const size = key => result.errors.map(item => Math.abs(item[key])).sort((a, b) => a - b);
      const now = size('off');
      const before = size('before');
      console.log(name, result.errors.length, 'moments. Staff spaces off, median/worst:',
        now[now.length >> 1].toFixed(2), now.at(-1).toFixed(2), 'was', before[before.length >> 1].toFixed(2), before.at(-1).toFixed(2));
      if (process.env.REPORT) console.log(JSON.stringify(result.errors.filter(e => Math.abs(e.off) > 0.5)), JSON.stringify(result.swells));
      if (!path) {
        assert(now.at(-1) < 0.6, 'The playhead sits on the notes');
        const [first, second] = result.swells.Alto;
        assert.deepEqual([first, second].map(n => n.swell.map(([, v]) => Math.round(v * 127))), [[49, 96], [96, 33]], 'Held notes follow both hairpins');
      }
    }
  } finally {
    await browser?.close();
    await server.close();
  }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
