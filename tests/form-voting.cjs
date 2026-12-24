/**
 * Run from the repository root with Playwright and Chromium available.
 * CHROMIUM_PATH=/path/to/chromium node tests/form-voting.cjs
 * Bundle the isolated components with a fake RPC client. Network requests
 * are intercepted before navigation, including YouTube and lyrics lookups.
 */
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const esbuild = require('esbuild');
const path = require('node:path');
const base = 'http://localhost:4245';
const main = String.raw`
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { FormsView, OpenForms } from './src/memberHub/FormBanners';
import { HubDemos } from './src/memberHub/Demos';
import { ClipPlayback } from './src/memberHub/ClipPlayback';
import { SongForm } from './src/memberHub/SongForm';
import './src/styles/member-hub.css';
const query = new URLSearchParams(location.search);
window.forms = [{ id: 'demo', label: 'Spring availability', url: 'https://example.test/forms/availability', open: true }];
window.calls = [];
const media = { title: 'Test', artist: 'Example', videoId: '0123456789a', clipOne: 25, clipTwo: 160, lyricsOne: 'Custom lyrics', lyricsTwo: '' };
if (query.get('restricted')) {
  Storage.prototype.setItem = () => { throw Error('Storage restricted'); };
}
window.session = query.has('live') ? { id: 'vote-1', phase: 'live' } : query.has('submit')
  ? { id: 'example', phase: 'submissions', title: 'Test song submissions', limit: 3 } : null;
Object.defineProperty(navigator, 'clipboard', { value: { writeText: async text => { window.clipped = text; } } });
window.fixture = (name, args) => {
  window.calls.push([name, args]);
  let data;
  let error = null;
  if (name === 'vu_hub_forms') {
    if (args.p_action === 'save') {
      const obj = args.p_data;
      window.forms = [...window.forms.filter(f => f.id !== obj.id), { ...obj, id: obj.id || 'new' }];
    }
    if (args.p_action === 'remove') window.forms = window.forms.filter(f => f.id !== args.p_data.id);
    data = window.forms;
  } else if (name === 'vu_hub_live_notice') {
    data = { liveNotice: window.session };
    if (query.has('failNotice')) error = { code: query.get('failNotice') };
  } else if (name === 'vu_hub_live_state') data = { session: window.session };
  else throw new Error('Unexpected rpc ' + name);
  const promise = Promise.resolve({ data, error });
  promise.abortSignal = () => promise;
  return promise;
};
const root = createRoot(document.querySelector('#root'));
window.render = (mode, initialForms = window.forms) => root.render(<BrowserRouter><div className="vu-hub"><div className="vu-hub-container">
  {mode === 'clip' ? <div className="vu-live-panel"><ClipPlayback song={media} started onStart={async () => true} onComplete={() => { }} /></div> :
    mode === 'demo' ? <HubDemos /> :
      mode === 'notice' ? <OpenForms token='123' initialForms={initialForms}
        initialLiveNotice={query.has('legacy') ? undefined : window.session} /> :
        mode === 'draft' ? <SongForm sessionId='example' close={saved => window.saved = saved} run={async (...args) => { window.args = args; return !!window.succeed; }} busy={false} /> :
          <FormsView token="123" initialForms={initialForms} officer={mode === 'officer'} />}
</div></div></BrowserRouter>);
if (!query.has('restricted')) localStorage.setItem('vocal-u-session-member', query.get('member') || 'A');
render(query.get('mode'));
`;
(async () => {
  const { outputFiles } = await esbuild.build({
    loader: { '.webp': 'dataurl' },
    bundle: true, write: false, minify: true, jsx: 'automatic', outfile: 'form-smoke.js',
    stdin: { contents: main, loader: 'tsx', resolveDir: process.cwd() },
    define: { 'process.env.NODE_ENV': '"production"' },
    plugins: [{
      name: 'fixture', setup(build) {
        build.onResolve({ filter: /utils\/loadMemberDatabase$/ }, () => ({ namespace: 'fixture', path: 'db' }));
        build.onLoad({ filter: /.*/, namespace: 'fixture' }, () => ({ contents: 'export const loadMemberDatabase=async()=>({rpc:window.fixture})' }));
      }
    }]
  });
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
  try {
    const ctx = await browser.newContext({ viewport: { width: 320, height: 568 }, serviceWorkers: 'block', hasTouch: true, isMobile: true });
    const errors = [];
    let playerRequests = 0;
    await ctx.route('**/*', r => {
      const url = new URL(r.request().url());
      if (url.hostname === 'lrclib.net') return r.abort();
      if (url.href === 'https://www.youtube.com/iframe_api') {
        playerRequests++;
        if (playerRequests === 1) return r.abort();
        const body = `
          window.YT={Player:class {
            constructor(node,{events}) { this.events=events; this.time=0; events.onReady({target:this}); }
            loadVideoById({startSeconds}) { this.time=startSeconds; }
            playVideo() { this.events.onStateChange({target:this,data:1}); }
            pauseVideo() { this.events.onStateChange({target:this,data:2}); }
            getDuration() { return 240; }
            getCurrentTime() { return this.time; }
            seekTo(seconds) { this.time=seconds; }
            destroy() {}
          }};
          window.onYouTubeIframeAPIReady();
        `;
        return r.fulfill({ contentType: 'text/javascript', body });
      }
      if (url.origin !== base) { errors.push('external ' + url.href); return r.abort() }
      const out = outputFiles.find(f => f.path.endsWith(url.pathname));
      if (out && url.pathname !== '/') return r.fulfill({ body: Buffer.from(out.contents), contentType: url.pathname.endsWith('js') ? 'text/javascript' : 'text/css' });
      return r.fulfill({ contentType: 'text/html', body: '<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/form-smoke.css"><style>*{box-sizing:border-box}body{margin:0;padding:12px;--font-body:Arial,sans-serif}button{font:inherit}button:hover{cursor:pointer}</style><div id="root"></div><script src="/form-smoke.js"></script>' });
    });
    ctx.setDefaultTimeout(8000);
    ctx.on('page', p => p.on('pageerror', e => { errors.push(e.message); console.log(e.message); }));
    const p = await ctx.newPage();
    const b = (name, q = p) => q.getByRole('button', { name, exact: true });
    const go = mode => p.goto(base + '/?mode=' + mode);
    const fit = async label => {
      const w = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      assert.ok(w <= 0, label + ' overflow ' + w);
      if (process.env.SHOTS) await p.screenshot({ path: path.join(process.env.SHOTS, 'forms-' + label + '.png'), fullPage: true });
    };
    await go('notice');
    await b('Done').waitFor();
    assert.equal(await p.evaluate(() => calls.length), 0);
    await p.evaluate(() => render('notice', [...forms, { id: 'f2', url: 'https://example.test', label: 'Second', open: true }]));
    await p.getByText('2 forms to complete').waitFor();
    await p.evaluate(() => render('notice'));
    await b('Done').click();
    await b('Undo').click();
    const other = await ctx.newPage();
    await other.goto(base + '/?mode=member');
    await b('Mark done', other).click();
    await b('Done').waitFor({ state: 'hidden' });
    await b('Undo', other).click();
    await b('Done').waitFor();
    await other.close();
    console.log('PASS overview seeded load, prop updates, dismissal and cross-tab checklist');
    const idle = await ctx.newPage();
    await idle.clock.install();
    await idle.goto(base + '/?mode=notice');
    await b('Done', idle).waitFor();
    await idle.evaluate(() => window.session = { id: 'new', phase: 'live' });
    await idle.clock.runFor(12001);
    await idle.getByText('Join live voting').waitFor();
    assert.deepEqual(await idle.evaluate(() => calls.map(c => c[0])), ['vu_hub_live_notice']);
    await idle.evaluate(() => window.session = null);
    await idle.clock.runFor(18000);
    await idle.getByText('Join live voting').waitFor({ state: 'hidden' });
    const formReads = () => idle.evaluate(() => calls.filter(call => call[0] === 'vu_hub_forms').length);
    assert.equal(await formReads(), 1);
    const setHidden = hidden => idle.evaluate(value => {
      Object.defineProperty(document, 'hidden', { value, configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
    }, hidden);
    await setHidden(true);
    await idle.clock.runFor(60000);
    assert.equal(await formReads(), 1);
    await setHidden(false);
    await idle.evaluate(() => window.dispatchEvent(new Event('focus')));
    assert.equal(await formReads(), 2);
    assert.equal(await idle.evaluate(() => calls.filter(c => c[0] === 'vu_hub_live_notice').length), 3);
    await idle.evaluate(() => Object.defineProperty(navigator, 'onLine', { value: false, configurable: true }));
    await idle.clock.runFor(60000);
    assert.equal(await formReads(), 2);
    assert.equal(await idle.evaluate(() => calls.filter(c => c[0] === 'vu_hub_live_state').length), 0);
    for (const [code, fallbacks] of [['PGRST202', 1], ['PT401', 0]]) {
      await idle.goto(base + '/?mode=notice&failNotice=' + code);
      await b('Done', idle).waitFor();
      await idle.clock.runFor(12001);
      assert.equal(await idle.evaluate(() => calls.filter(c => c[0] === 'vu_hub_live_state').length), fallbacks);
    }
    await idle.close();
    await go('notice&live=1&legacy=1');
    await p.getByText('Join live voting').waitFor();
    assert.equal(await p.evaluate(() => calls[0][0]), 'vu_hub_live_state');
    console.log('PASS compact voting notices, older server fallback, no hidden/offline polling or duplicate focus reads');
    await go('notice&live=1');
    await p.getByText('Join live voting').waitFor();
    assert.equal(await p.evaluate(() => calls.length), 0);
    await b('Done').click();
    await p.getByText('Join live voting').waitFor();
    await b('Undo').click();
    await go('member&restricted=1');
    await b('Mark done').click();
    await p.getByText(/until you leave this page/).waitFor();
    await b('Undo').click();
    console.log('PASS live vote stays visible and blocked storage falls back to a temporary checklist');
    await go('officer');
    await b('Mark done').click();
    await p.getByRole('heading', { name: 'Completed' }).waitFor();
    await p.getByText('Manage form').click();
    await b('Copy link').click();
    assert.equal(await p.evaluate(() => window.clipped), 'https://example.test/forms/availability');
    await b('Edit').click();
    await p.getByLabel('Form name').fill('A'.repeat(90));
    await p.getByLabel('Form link').fill('http://example.com');
    await b('Save form').click();
    await p.getByText('Enter a valid HTTPS link.').waitFor();
    await p.getByLabel('Form link').fill('https://example.com');
    await b('Save form').click();
    await p.getByText('Form saved and visible to members.').waitFor();
    await fit('officer-done');
    await b('Undo').click();
    await p.getByText('Manage form').click();
    await b('Close').click();
    await p.getByRole('heading', { name: 'Closed forms' }).waitFor();
    await p.getByText('Manage form').click();
    await b('Delete').click();
    await b('Keep').click();
    await b('Reopen').click();
    await b('Mark done').click();
    await p.goto(base + '/?mode=member&member=B');
    await b('Mark done').waitFor();
    assert.equal(await p.getByText('Manage form').count(), 0);
    console.log('PASS officer manage after completion, HTTPS validation, edit/close/reopen, member isolation');
    await go('draft');
    const fillSong = async () => {
      for (const [key, val] of Object.entries({ title: 'Test', artist: 'Example', youtube: 'https://youtu.be/dQw4w9WgXcQ', first: '0:45', second: '1:30' })) await p.locator('[name=' + key + ']').fill(val);
    };
    await fillSong();
    await p.reload();
    await p.getByText('Restored the draft from this tab.').waitFor();
    await go('member&submit=1&member=B');
    await b('Submit a song').waitFor();
    await go('member&submit=1');
    await b('Resume song draft').click();
    await b('Keep draft').click();
    await b('Resume song draft').click();
    await p.getByText('Restored the draft from this tab.').waitFor();
    await go('draft');
    assert.equal(await p.locator('[name=title]').inputValue(), 'Test');
    await p.locator('[name=second]').fill('0:45');
    await b('Add song').click();
    await p.getByText(/Enter two different/).waitFor();
    await p.locator('[name=second]').fill('1:30');
    await b('Add song').click();
    await p.getByText(/confirm submission/).waitFor();
    await p.evaluate(() => window.succeed = true);
    await b('Add song').click();
    assert.equal(await p.evaluate(() => saved), true);
    assert.equal(await p.evaluate(() => args[1].clipTwo), 90);
    assert.equal(await p.evaluate(() => sessionStorage.length), 0);
    console.log('PASS draft restore, timestamp validation, failure recovery and successful cleanup');
    await go('clip');
    await b('Retry player').waitFor();
    assert.equal(await p.getByText('Open clip 2 in YouTube').getAttribute('href'), 'https://www.youtube.com/watch?v=0123456789a&t=160s');
    await p.getByText('Custom lyrics').waitFor();
    await fit('media-fallback');
    await b('Retry player').click();
    await p.getByText(/Playing Clip 1/).waitFor();
    await b('Pause').click();
    await p.getByRole('slider').press('ArrowRight');
    assert.equal(await p.getByRole('slider').getAttribute('aria-valuenow'), '30');
    assert.equal(playerRequests, 2);
    console.log('PASS blocked YouTube and lyrics, timestamp fallback links, retry, pause and keyboard seek');
    await go('demo');
    await b('Submit a song').click();
    await fillSong();
    await fit('submit');
    await b('Add song').click();
    await p.getByText('Song submitted.').waitFor();
    await b('Withdraw').click();
    await b('Confirm withdraw').click();
    for (const text of ['Start live vote', 'Start now']) await b(text).click();
    await p.getByText(/Playing Clip 1/).waitFor();
    await fit('playback');
    for (const text of ['Open voting', 'Yes', 'Maybe']) await b(text).click();
    await p.getByText(/Saved · Maybe/).waitFor();
    await fit('ballot');
    await b('Close voting now').click();
    await b('Cancel').click();
    await b('Close voting now').click();
    await b('Close now').click();
    await fit('score');
    assert.equal(await b('Next song').isDisabled(), true);
    await b('Maybe').click();
    await b('Next song').click();
    await b('Open voting').click();
    await b('Close voting now').click();
    await b('Close now').click();
    await b('No').click();
    await b('Finish round').click();
    await p.getByText('1 selected').waitFor();
    await b('Add a new song').click();
    await fillSong();
    await b('Add song').click();
    await p.getByText('2 selected').waitFor();
    await fit('round');
    await b('Start round 2').click();
    await p.getByText(/Round 2 · Song 1 of 2/).waitFor();
    for (const text of ['Open voting', 'Close voting now', 'Close now', 'Yes', 'Next song', 'Open voting', 'Close voting now', 'Close now', 'No', 'Finish round']) {
      await b(text).click();
    }
    await b('Finish voting').click();
    await b('Confirm finish').click();
    await b('Copy results').click();
    assert.match(await p.evaluate(() => window.clipped), /Yes\nSample opener/);
    assert.match(await p.evaluate(() => window.clipped), /Test — Example/);
    console.log('PASS phone submission, playback, revote, close/cancel, sorting, shortlist and finish');
    assert.deepEqual(errors, []);
  } finally { await browser.close() }
})().catch(e => { console.error(e); process.exitCode = 1 });
