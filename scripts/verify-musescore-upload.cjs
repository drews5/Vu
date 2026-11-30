const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const ts = require('typescript');
const { DOMParser } = require('linkedom');
const { createCanvas, DOMMatrix, ImageData, Path2D } = require('@napi-rs/canvas');
const { strToU8, zipSync } = require('fflate');

const loaded = new Map();
function load(file) {
  const absolute = path.resolve(file);
  if (loaded.has(absolute)) return loaded.get(absolute);
  const source = fs.readFileSync(absolute, 'utf8').replaceAll('import.meta.url', JSON.stringify(pathToFileURL(absolute).href));
  const { outputText } = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } });
  const exports = {};
  loaded.set(absolute, exports);
  const importModule = dependency => dependency.startsWith('.') ? load(path.join(path.dirname(absolute), dependency + '.ts')) : require(dependency);
  new Function('exports', 'require', outputText)(exports, importModule);
  return exports;
}

globalThis.DOMParser = DOMParser;
globalThis.DOMMatrix = DOMMatrix;
globalThis.ImageData = ImageData;
globalThis.Path2D = Path2D;
globalThis.document = {
  createElement(tag) {
    assert.equal(tag, 'canvas');
    const canvas = createCanvas(1, 1);
    canvas.style = {};
    canvas.toBlob = callback => callback(new Blob([canvas.toBuffer('image/jpeg')], { type: 'image/jpeg' }));
    return canvas;
  },
};

const { renderPracticeAudio } = load('src/rehearsal/practiceAudio.ts');
globalThis.Worker = class TestWorker {
  postMessage(request) {
    queueMicrotask(() => {
      try {
        renderPracticeAudio(request, (label, audio) => this.onmessage({ data: { label, audio } }));
        this.onmessage({ data: { done: true } });
      } catch (error) {
        this.onmessage({ data: { error: error.message } });
      }
    });
  }
  terminate() {}
};

const xml = '<?xml version="1.0" encoding="UTF-8"?>' +
  '<museScore version="4.70"><Score><metaTag name="workTitle">Practice Test</metaTag>' +
  '<Part><Staff/><Instrument><longName>Soprano</longName></Instrument></Part>' +
  '<Part><Staff/><Instrument><longName>Bari</longName></Instrument></Part>' +
  '<Staff id="1"><Measure len="1/4"><voice><Tempo><tempo>2</tempo></Tempo><Chord><durationType>quarter</durationType><Note><pitch>72</pitch></Note>' +
  '<Lyrics><text>Ah</text></Lyrics></Chord></voice></Measure><Measure><endRepeat>2</endRepeat><voice><TimeSig><sigN>3</sigN><sigD>4</sigD></TimeSig>' +
  '<Tempo><tempo>1</tempo></Tempo><Chord><durationType>half</durationType><dots>1</dots><Note><pitch>74</pitch></Note></Chord></voice></Measure></Staff>' +
  '<Staff id="2"><Measure len="1/4"><voice><Chord><durationType>quarter</durationType><Note><pitch>48</pitch></Note></Chord></voice></Measure>' +
  '<Measure><voice><Chord><durationType>quarter</durationType><Note><pitch>50</pitch></Note></Chord>' +
  '<Chord><durationType>half</durationType><Note><pitch>50</pitch><Spanner type="Tie"><prev/></Spanner></Note></Chord></voice></Measure></Staff></Score></museScore>';

async function verify() {
  const zipped = zipSync({
    'META-INF/container.xml': strToU8('<container><rootfiles><rootfile full-path="score/test.mscx"/></rootfiles></container>'),
    'score/test.mscx': strToU8(xml),
  });
  const { readMuseScore } = load('src/rehearsal/museScore.ts');
  const archive = new File([zipped], 'test.mscz');
  const expected = await readMuseScore('test.mscx', new TextEncoder().encode(xml).buffer);
  const fromZip = await readMuseScore(archive.name, await archive.arrayBuffer());
  assert.deepEqual(fromZip.chart.times, [0, .5, 3.5]);
  assert.deepEqual(expected.chart.times, fromZip.chart.times);
  assert.deepEqual(fromZip.chart.parts, ['Soprano', 'Baritone']);
  assert.equal(fromZip.chart.lyrics.Soprano[1], 'Ah');
  assert.equal(fromZip.playback.Baritone.length, 2);
  assert.equal(fromZip.playback.Baritone[1].end, 3.5);
  const { prepareMuseScoreUpload } = load('src/rehearsal/prepareMuseScoreUpload.ts');
  const pack = await prepareMuseScoreUpload(archive, {
    needsScore: true, maximumFileBytes: 26_214_400, availableBytes: 150_000_000, availableFiles: 47,
  }, () => {});
  assert.equal(pack.title, 'Practice Test');
  assert.equal(pack.linearPlayback, true);
  assert.deepEqual(pack.files.map(item => item.label), ['Full score', 'Soprano', 'Baritone', 'Full']);
  const parts = await Promise.all(pack.files.filter(item => item.kind === 'audio').map(async item => {
    const bytes = Buffer.from(await item.file.arrayBuffer());
    assert.equal(bytes.subarray(0, 4).toString(), 'RIFF');
    assert.equal(bytes.readUInt32LE(24), 22050);
    assert.equal(bytes.readUInt32LE(40), bytes.length - 44);
    assert.ok(bytes.subarray(44).some(byte => byte !== 0));
    return bytes;
  }));
  assert.equal(parts[0].length, parts[2].length);
  assert.notDeepEqual(parts[0], parts[1]);
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const task = getDocument({ data: new Uint8Array(await pack.files[0].file.arrayBuffer()), verbosity: 0 });
  const doc = await task.promise;
  assert.equal(doc.numPages, 1);
  const page = await doc.getPage(1);
  assert.ok((await page.getOperatorList()).fnArray.length > 2);
  await task.destroy();

  const labels = ['Solo', 'Soprano', 'Mezzo', 'Alto', 'Tenor', 'Bari', 'Bass'];
  const longXml = '<museScore version="4.70"><Score>' +
    labels.map(label => '<Part><Staff/><Instrument><longName>' + label + '</longName></Instrument></Part>').join('') +
    labels.map((_, staff) => '<Staff id="' + (staff + 1) + '">' +
      Array.from({ length: 156 }, (_, measure) => '<Measure><voice>' +
        (staff === 0 && measure === 0 ? '<Tempo><tempo>2</tempo></Tempo>' : '') +
        '<Chord><durationType>whole</durationType><Note><pitch>' + (74 - staff * 4 + measure % 3) + '</pitch></Note></Chord>' +
        '</voice></Measure>').join('') + '</Staff>').join('') + '</Score></museScore>';
  const large = await prepareMuseScoreUpload(new File([longXml], 'Seven Voices.mscx'), {
    needsScore: true, maximumFileBytes: 25 * 1024 * 1024, availableBytes: 150 * 1024 * 1024, availableFiles: 47,
  }, () => {});
  assert.equal(large.title, 'Seven Voices');
  assert.equal(large.files.filter(item => item.kind === 'audio').length, 8);
  assert.ok(large.files.every(item => item.file.size <= 25 * 1024 * 1024));
  assert.ok(large.files.reduce((total, item) => total + item.file.size, 0) <= 150 * 1024 * 1024);
  const longDoc = getDocument({ data: new Uint8Array(await large.files[0].file.arrayBuffer()), verbosity: 0 });
  assert.equal((await longDoc.promise).numPages, 39);
  await longDoc.destroy();
  console.log('Verified 156 measures, seven parts, full mix, and all 39 generated pages within upload limits.');

  console.log('MuseScore import verified: .mscz/.mscx, lyrics, pickup and tempo changes, ties, PDF rendering, independent part WAVs, and full mix.');
}
verify().catch(error => { console.error(error); process.exitCode = 1; });
