/**
 * Run after npm run setup:musescore with Playwright and Chromium installed:
 * CHROMIUM_PATH=/path/to/chromium node tests/native-layout.cjs [additional .mscz files]
 * The default fixture is synthetic. The browser can only contact this local Vite server.
 */
const assert = require('node:assert/strict');
const { readFile, access } = require('node:fs/promises');
const { basename } = require('node:path');
const { chromium } = require('playwright');

// Seven voices, 20 bars, four native page turns and a title box. Compact
// layout must fit two original systems per letter page, including an odd tail.
function fixture() {
  const voices = ['Soprano', 'Mezzo', 'Alto', 'Tenor', 'Baritone', 'Bass', 'VP'];
  const part = (voice, i) => `<Part>
    <Staff id="${i + 1}"><StaffType group="pitched"><name>stdNormal</name></StaffType></Staff>
    <trackName>${voice}</trackName>
    <Instrument id="voice"><longName>${voice}</longName><shortName>${voice[0]}</shortName>
      <instrumentId>voice</instrumentId><Channel><program value="52"/></Channel>
    </Instrument>
  </Part>`;
  const staff = (_, i) => `<Staff id="${i + 1}">
    ${i ? '' : '<VBox><height>10</height><Text><style>Title</style><text>Test</text></Text></VBox>'}
    ${Array.from({ length: 20 }, (_, bar) => `<Measure>
      ${!i && bar % 4 === 3 && bar < 19 ? '<LayoutBreak><subtype>page</subtype></LayoutBreak>' : ''}
      <voice>
      ${bar ? '' : '<TimeSig><sigN>4</sigN><sigD>4</sigD></TimeSig>'}
      ${[0, 1, 2, 3].map(beat => `<Chord>
        <durationType>quarter</durationType><Lyrics><text>la</text></Lyrics>
        <Note><pitch>${60 + (bar + beat + i) % 8}</pitch><tpc>14</tpc></Note>
      </Chord>`).join('')}
      </voice>
    </Measure>`).join('')}
  </Staff>`;
  return Buffer.from(`<?xml version="1.0" encoding="UTF-8"?>
    <museScore version="4.60"><Score><Division>480</Division>
      <Style><pageWidth>8.5</pageWidth><pageHeight>11</pageHeight><pagePrintableWidth>7.5</pagePrintableWidth>
        <pageEvenLeftMargin>0.5</pageEvenLeftMargin><pageOddLeftMargin>0.5</pageOddLeftMargin>
        <staffDistance>7.2</staffDistance><spatium>1.764</spatium>
      </Style>${voices.map(part).join('')}${voices.map(staff).join('')}
    </Score></museScore>`);
}

async function run() {
  const { createServer } = await import('vite');
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  await access('public/musescore-engine/webmscore.mjs');
  const server = await createServer({
    configFile: false, server: { host: '127.0.0.1', port: 0, hmr: false, watch: null },
    cacheDir: 'node_modules/.vite-layout-test', appType: 'custom',
  });
  let browser;
  try {
    await server.listen();
    const url = server.resolvedUrls.local[0];
    browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, headless: true });
    const page = await browser.newPage();
    const published = [];
    await page.route('**/*', route => {
      const request = route.request().url();
      if (request === url + 'blank') return route.fulfill({ contentType: 'text/html', body: '<title>Test</title>' });
      if (request.endsWith('/rest/v1/rpc/vu_hub_score_edition')) {
        const { p_source, p_layout, p_data } = route.request().postDataJSON();
        published.push({ source: p_source, layout: p_layout, payload: Buffer.from(p_data, 'base64').subarray(0, 4).toString() });
        return route.fulfill({ contentType: 'application/json', body: '"ready"' });
      }
      if (request.includes('/salamander/')) {
        // A short, local PCM wave exercises Web Audio decoding and the
        // stem generation worker without fetching a third-party sample.
        const wave = Buffer.alloc(44 + 16000);
        wave.write('RIFF'); wave.writeUInt32LE(wave.length - 8, 4); wave.write('WAVEfmt ', 8);
        wave.writeUInt32LE(16, 16); wave.writeUInt16LE(1, 20); wave.writeUInt16LE(1, 22);
        wave.writeUInt32LE(16000, 24); wave.writeUInt32LE(32000, 28);
        wave.writeUInt16LE(2, 32); wave.writeUInt16LE(16, 34);
        wave.write('data', 36); wave.writeUInt32LE(16000, 40);
        for (let i = 0; i < 8000; i++) wave.writeInt16LE(Math.round(8000 * Math.sin(i / 10)), 44 + 2 * i);
        return route.fulfill({ contentType: 'audio/wav', body: wave });
      }
      return request.startsWith(url) ? route.continue() : route.abort();
    });
    await page.goto(url + 'blank');
    for (const path of [null, ...process.argv.slice(2)]) {
      const name = path ? basename(path) : 'fixture.mscx';
      const data = (path ? await readFile(path) : fixture()).toString('base64');
      const result = await page.evaluate(async ({ data, name, legacy }) => {
        const { rehearsalArrangement, arrangeRehearsalPdf } = await import('/src/rehearsal/rehearsalArrangement.ts');
        const { systemRows, pairedSystems } = await import('/src/rehearsal/nativeLayout.ts');
        const file = new File([Uint8Array.from(atob(data), c => c.charCodeAt(0))], name);
        const key = legacy ? crypto.randomUUID() + '/' + crypto.randomUUID() + '.mscx' : URL.createObjectURL(file);
        const source = { key, name, label: 'Full', kind: 'source', tempo: 1 };
        let generated = [];
        if (legacy) {
          // The staged file has no URL on the media server. Opening it again
          // or publishing both editions must reuse the local arrangement.
          const { prepareMuseScoreUpload } = await import('/src/rehearsal/prepareMuseScoreUpload.ts');
          const { publishEditions } = await import('/src/rehearsal/scoreEdition.ts');
          const { saveMemberSession } = await import('/src/memberHub/session.ts');
          saveMemberSession('test-token', 'synthetic-member');
          const draft = await prepareMuseScoreUpload(file, {
            item: source, needsAudio: true, needsScore: true,
            availableFiles: 47, availableBytes: 150 * 1024 * 1024, maximumFileBytes: 25 * 1024 * 1024,
          }, () => {});
          generated = draft.files.map(({ kind, file }) => ({ kind, size: file.size }));
          await publishEditions(source, file);
          saveMemberSession('');
        }
        const arrangement = await rehearsalArrangement(source, 2);
        async function render(n, old = false) {
          const edition = await arrangeRehearsalPdf(source, n, old);
          const bytes = new Uint8Array(await edition.pdf.arrayBuffer());
          let text = '';
          for (let i = 0; i < bytes.length; i += 16384) text += String.fromCharCode(...bytes.subarray(i, i + 16384));
          return { bytes: btoa(text), rows: edition.chart.systems, times: edition.chart.times };
        }
        const two = await render(2);
        const one = await render(1);
        const previous = legacy && await render(2, true);
        const same = await arrangeRehearsalPdf(source, 2);
        if (!legacy) URL.revokeObjectURL(key);
        return {
          key, generated, one, two, previous, unchanged: same.chart.systems === two.rows,
          starts: systemRows(arrangement.layout).map(row => row[0].id + 1),
          paired: pairedSystems(arrangement.layout, arrangement.layout),
          times: arrangement.chart.times, paper: arrangement.layout.pageSize,
        };
      }, { name, data, legacy: !path });
      assert.ok(result.unchanged, 'Loading other layouts must not discard or overwrite the new layout.');
      if (!path) {
        assert.deepEqual(published, [2, 1].map(layout => ({ source: result.key, layout, payload: 'VUE1' })));
        assert.equal(result.generated.filter(f => f.kind === 'score').length, 1);
        assert.equal(result.generated.filter(f => f.kind === 'audio').length, 8);
        assert.ok(result.generated.every(f => f.size > 1000));
        assert.equal(result.paired, false);
        assert.deepEqual(result.starts, [1, 5, 9, 13, 17]);
      }
      for (const [mode, output] of [['one', result.one], ['two', result.two], ['previous', result.previous]]) {
        if (!output) continue;
        const perPage = mode === 'one' ? 1 : 2;
        const pdf = await getDocument({ data: Uint8Array.from(Buffer.from(output.bytes, 'base64')) }).promise;
        try {
          assert.equal(pdf.numPages, Math.ceil(result.starts.length / perPage));
          assert.deepEqual(output.rows.map(row => row.first), result.starts);
          assert.deepEqual(output.times, result.times);
          for (let n = 1; n <= pdf.numPages; n++) {
            const sheet = await pdf.getPage(n);
            const view = sheet.getViewport({ scale: 1 });
            if (mode === 'two') {
              assert.ok(Math.abs(view.width - result.paper.width / 5) < 1);
              assert.ok(Math.abs(view.height - result.paper.height / 5) < 1);
            }
            if (mode === 'previous') assert.ok(view.height > 792, 'The older pen layer needs its original tall page.');
          }
          let count = 0;
          for (const [i, row] of output.rows.entries()) {
            assert.equal(row.page, Math.floor(i / perPage) + 1);
            assert.ok(row.y[0] < row.y[1] && row.y[0] >= 0 && row.y[1] <= 1);
            assert.equal(row.first, count + 1);
            count += row.x.length - 1;
            assert.ok(row.x.every((x, j) => x >= 0 && x <= 1 && (!j || x > row.x[j - 1])));
            const bands = Object.values(row.staffs);
            assert.ok(bands.length > 0);
            if (!path) assert.equal(bands.length, 7);
            assert.ok(bands.every(([a, b]) => a < b && a >= 0 && b <= 1));
          }
          assert.equal(count, output.times.length - 1);
        } finally { await pdf.destroy(); }
      }
      console.log(name, result.times.length - 1, 'bars,', result.starts.length, 'systems,',
        Math.ceil(result.starts.length / 2), 'paired pages. Passed.');
    }
  } finally {
    await browser?.close();
    await server.close();
  }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
