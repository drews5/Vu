#!/usr/bin/env node
/**
 * Convert a MuseScore (.mscz / .mscx) score into:
 *   1. An exact print-quality PDF exported directly by MuseScore 4.
 *   2. Piano-voiced full mix and per-part practice tracks:
 *      - Part in focus: +10 dB
 *      - Solo part (when not in focus): -6 dB
 *      - All other parts: -10 dB
 *
 * Usage:
 *   node scripts/convert-musescore.mjs <path-to-score.mscz> [output-dir]
 */
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { strFromU8, unzipSync } from 'fflate';

const MUSESCORE_CANDIDATES = [
  process.env.MUSESCORE_BIN,
  'C:\\Program Files\\MuseScore 4\\bin\\MuseScore4.exe',
  'C:\\Program Files (x86)\\MuseScore 4\\bin\\MuseScore4.exe',
  'mscore4',
  'musescore4',
  'musescore',
].filter(Boolean);

function findMuseScore() {
  for (const bin of MUSESCORE_CANDIDATES) {
    if (bin.includes('\\') || bin.includes('/')) {
      if (existsSync(bin)) return bin;
    } else {
      const check = spawnSync(bin, ['--version'], { stdio: 'ignore' });
      if (check.status === 0) return bin;
    }
  }
  throw new Error('MuseScore 4 CLI not found. Set MUSESCORE_BIN or install MuseScore 4.');
}

function runMuseScore(bin, args) {
  const result = spawnSync(bin, args, { stdio: 'inherit' });
  if (result.status !== 0) {
    throw new Error(`MuseScore failed with exit code ${result.status}`);
  }
}

function dbToGain(db) {
  return 10 ** (db / 20);
}

/**
 * Forces every Part in the MuseScore XML to use Grand Piano (MIDI program 0)
 * and optionally mutes every part except `activeIndex`.
 */
function buildPianoScoreXml(xml, activeIndex = null) {
  // Replace instrumentId and MIDI program with Grand Piano
  let updated = xml
    .replace(/<instrumentId>[^<]*<\/instrumentId>/g, '<instrumentId>keyboard.piano.grand-piano</instrumentId>')
    .replace(/<Channel>[\s\S]*?<\/Channel>/g, '<Channel><program value="0"/><synti>Fluid</synti></Channel>');

  if (activeIndex === null) return updated;

  let index = 0;
  updated = updated.replace(/<Part\b[^>]*>[\s\S]*?<\/Part>/g, partXml => {
    const current = index++;
    if (current === activeIndex) {
      return partXml.replace(/<mute>\s*1\s*<\/mute>/g, '<mute>0</mute>');
    }
    if (/<Channel>/.test(partXml)) {
      return partXml.replace(/<Channel>/, '<Channel><mute>1</mute>');
    }
    return partXml;
  });
  return updated;
}

function parsePartNames(xml) {
  const names = [];
  const partMatches = xml.matchAll(/<Part\b[^>]*>([\s\S]*?)<\/Part>/g);
  for (const match of partMatches) {
    const block = match[1];
    const longName = block.match(/<longName>([^<]+)<\/longName>/)?.[1]
      || block.match(/<trackName>([^<]+)<\/trackName>/)?.[1]
      || `Part ${names.length + 1}`;
    names.push(longName.trim());
  }
  return names;
}

function readWavPcm16(buffer) {
  if (buffer.toString('ascii', 0, 4) !== 'RIFF' || buffer.toString('ascii', 8, 12) !== 'WAVE') {
    throw new Error('Expected RIFF/WAVE file');
  }
  let offset = 12;
  let channels = 2;
  let sampleRate = 44100;
  let dataStart = 0;
  let dataLength = 0;
  while (offset + 8 <= buffer.length) {
    const id = buffer.toString('ascii', offset, offset + 4);
    const size = buffer.readUInt32LE(offset + 4);
    if (id === 'fmt ') {
      channels = buffer.readUInt16LE(offset + 10);
      sampleRate = buffer.readUInt32LE(offset + 12);
    } else if (id === 'data') {
      dataStart = offset + 8;
      dataLength = size;
      break;
    }
    offset += 8 + size + (size % 2);
  }
  const samples = new Int16Array(buffer.buffer, buffer.byteOffset + dataStart, dataLength / 2);
  return { channels, sampleRate, samples };
}

function writeWavPcm16(samples, channels, sampleRate) {
  const dataSize = samples.length * 2;
  const out = Buffer.alloc(44 + dataSize);
  out.write('RIFF', 0);
  out.writeUInt32LE(36 + dataSize, 4);
  out.write('WAVE', 8);
  out.write('fmt ', 12);
  out.writeUInt32LE(16, 16);
  out.writeUInt16LE(1, 20);
  out.writeUInt16LE(channels, 22);
  out.writeUInt32LE(sampleRate, 24);
  out.writeUInt32LE(sampleRate * channels * 2, 28);
  out.writeUInt16LE(channels * 2, 32);
  out.writeUInt16LE(16, 34);
  out.write('data', 36);
  out.writeUInt32LE(dataSize, 40);
  for (let i = 0; i < samples.length; i++) {
    out.writeInt16LE(samples[i], 44 + i * 2);
  }
  return out;
}

function mixStems(stems, gains) {
  const maxLen = Math.max(...stems.map(s => s.samples.length));
  const floatMix = new Float32Array(maxLen);
  let peak = 0;
  for (let i = 0; i < stems.length; i++) {
    const gain = gains[i];
    const src = stems[i].samples;
    for (let j = 0; j < src.length; j++) {
      floatMix[j] += (src[j] / 32768) * gain;
    }
  }
  for (let j = 0; j < maxLen; j++) {
    const abs = Math.abs(floatMix[j]);
    if (abs > peak) peak = abs;
  }
  const norm = peak > 0.96 ? 0.96 / peak : 1;
  const pcm = new Int16Array(maxLen);
  for (let j = 0; j < maxLen; j++) {
    const v = Math.max(-1, Math.min(1, floatMix[j] * norm));
    pcm[j] = Math.round(v * 32767);
  }
  return pcm;
}

async function main() {
  const inputArg = process.argv[2];
  if (!inputArg) {
    console.error('Usage: node scripts/convert-musescore.mjs <score.mscz|score.mscx> [output-dir]');
    process.exit(1);
  }
  const inputPath = resolve(inputArg);
  const songName = basename(inputPath).replace(/\.(mscz|mscx)$/i, '');
  const outDir = resolve(process.argv[3] || join('rehearsal-output', songName));
  await mkdir(outDir, { recursive: true });

  const mscore = findMuseScore();
  const workDir = await mkdtemp(join(tmpdir(), 'vu-mscore-'));

  try {
    // 1. Export exact print PDF directly from original MuseScore file
    const pdfOut = join(outDir, `${songName}.pdf`);
    console.log(`Exporting print PDF -> ${pdfOut}`);
    runMuseScore(mscore, ['-o', pdfOut, inputPath]);

    // 2. Read .mscx XML
    const raw = await readFile(inputPath);
    let mscxName = `${songName}.mscx`;
    let xml;
    if (/\.mscx$/i.test(inputPath)) {
      xml = strFromU8(raw);
    } else {
      const entries = unzipSync(new Uint8Array(raw));
      const found = Object.entries(entries).find(([name]) => !name.includes('/') && /\.mscx$/i.test(name));
      if (!found) throw new Error('No .mscx score found inside .mscz');
      mscxName = found[0];
      xml = strFromU8(found[1]);
    }

    const parts = parsePartNames(xml);
    console.log(`Rendering Grand Piano stems for ${parts.length} parts: ${parts.join(', ')}`);

    // 3. Export each part as Grand Piano WAV
    const stems = [];
    for (let i = 0; i < parts.length; i++) {
      const safePart = parts[i].replace(/[^a-z0-9_-]+/gi, '_');
      const stemScorePath = join(workDir, `${i}-${safePart}.mscx`);
      const stemWavPath = join(workDir, `${i}-${safePart}.wav`);
      await writeFile(stemScorePath, buildPianoScoreXml(xml, i), 'utf8');
      runMuseScore(mscore, ['-o', stemWavPath, stemScorePath]);
      stems.push(readWavPcm16(await readFile(stemWavPath)));
    }

    if (stems.length > 0) {
      const { channels, sampleRate } = stems[0];
      // Full mix (0 dB across all piano parts)
      const fullPcm = mixStems(stems, stems.map(() => 1));
      await writeFile(join(outDir, `ALL ${songName}.wav`), writeWavPcm16(fullPcm, channels, sampleRate));

      // Per-part mix: +10 dB focus part, -6 dB solo (when not in focus), -10 dB other parts
      for (let focusIdx = 0; focusIdx < parts.length; focusIdx++) {
        const gains = parts.map((name, idx) => {
          if (idx === focusIdx) return dbToGain(10);
          if (/\bsolo\b/i.test(name)) return dbToGain(-6);
          return dbToGain(-10);
        });
        const partPcm = mixStems(stems, gains);
        const label = parts[focusIdx].replace(/[\\/:*?"<>|]+/g, '').trim();
        await writeFile(join(outDir, `${label} ${songName}.wav`), writeWavPcm16(partPcm, channels, sampleRate));
      }
    }

    console.log(`Done! Files written to ${outDir}`);
  } finally {
    await rm(workDir, { recursive: true, force: true });
  }
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
