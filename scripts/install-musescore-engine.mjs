// Build a pinned MuseScore 4.7 engraving engine for same-origin browser exports.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, readFile, writeFile, copyFile, rm, rename } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const revision = '3ec0452e12952d59308feb3c1da0553ee17fbcbe';
const repo = 'https://github.com/OurTextScores/OTS_WebEditor.git';
const destination = resolve('public/musescore-engine');
const assets = {
  'webmscore.lib.wasm': 'bc2ada322c188c9f4ba76297e571377821fe7fcd60a5d2eef6b32914d4c549de',
  'webmscore.lib.data': 'ee4213e9bc985f0dce6d43b418c66cd6a717a416899872c1a8dda40f5722a206',
};
const work = await mkdtemp(join(tmpdir(), 'vu-musescore-'));
const source = join(work, 'upstream');
const staging = join(work, 'engine');
function run(command, args, cwd) {
  execFileSync(command, args, { cwd, stdio: 'inherit', timeout: 240000, env: { ...process.env, GIT_LFS_SKIP_SMUDGE: '1' } });
}
try {
  await mkdir(source);
  run('git', ['init', '-q'], source);
  run('git', ['remote', 'add', 'origin', repo], source);
  run('git', ['sparse-checkout', 'init', '--cone'], source);
  run('git', ['sparse-checkout', 'set', 'webmscore-fork/web-public'], source);
  run('git', ['fetch', '--depth=1', '--filter=blob:none', 'origin', revision], source);
  run('git', ['checkout', '--detach', 'FETCH_HEAD'], source);
  const pkg = join(source, 'webmscore-fork/web-public');
  const worker = join(pkg, 'src/worker-helper.js');
  const original = await readFile(worker, 'utf8');
  // Workers run from a blob URL; resolve engine binary assets against the module URL.
  const marker = 'var MSCORE_SCRIPT_URL = "${MSCORE_SCRIPT_URL}";';
  if (!original.includes(marker)) throw new Error('Upstream worker URL contract changed');
  await writeFile(worker, original.replace(marker, marker + ' var MSCORE_BASEURL = "${MSCORE_SCRIPT_URL}";'));
  run('npm', ['ci', '--ignore-scripts', '--no-audit', '--no-fund'], pkg);
  run('npx', ['--no-install', 'rollup', '-c'], pkg);
  await mkdir(staging);
  await copyFile(join(pkg, 'webmscore.mjs'), join(staging, 'webmscore.mjs'));
  for (const [name, expected] of Object.entries(assets)) {
    const response = await fetch('https://media.githubusercontent.com/media/OurTextScores/OTS_WebEditor/' + revision + '/public/' + name, { signal: AbortSignal.timeout(120000) });
    if (!response.ok) throw new Error(name + ': HTTP ' + response.status);
    const bytes = Buffer.from(await response.arrayBuffer());
    if (createHash('sha256').update(bytes).digest('hex') !== expected) throw new Error(name + ': checksum mismatch');
    await writeFile(join(staging, name), bytes);
  }
  await copyFile(join(source, 'LICENSE'), join(staging, 'LICENSE.txt'));
  await writeFile(join(staging, 'SOURCE.txt'), 'MuseScore 4.7.4 via webmscore, GPL-3.0. Corresponding source: https://github.com/OurTextScores/OTS_WebEditor/tree/' + revision + '\nLocal modification: set MSCORE_BASEURL to MSCORE_SCRIPT_URL inside the worker; see scripts/install-musescore-engine.mjs in https://github.com/drews5/Vu.\n');
  await rm(destination, { recursive: true, force: true });
  await mkdir(destination, { recursive: true });
  for (const name of ['webmscore.mjs', ...Object.keys(assets), 'LICENSE.txt', 'SOURCE.txt']) await copyFile(join(staging, name), join(destination, name));
  console.log('MuseScore engraving engine installed.');
} catch (error) {
  // Keep public pages and manually supplied PDFs usable even if the upstream build is unavailable.
  console.warn('MuseScore engine unavailable; upload a matching MuseScore-exported PDF instead.', error);
} finally {
  await rm(work, { recursive: true, force: true });
}
