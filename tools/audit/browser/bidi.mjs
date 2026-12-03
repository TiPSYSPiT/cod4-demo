// Headless Firefox over WebDriver BiDi: opens the page, runs a scenario (as cdp.mjs), reports its result, console
// errors / warnings, exceptions and failed requests.
//   runBidi({ exe, profile, port, url, scenario, args, gesture, width, height, inject, input, headed })
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { scenarioText, stopBrowser, sleep } from './common.mjs';

// a test profile: no first-run pages or telemetry, WebGL in headless, autoplay, fullscreen without a real click
const PREFS = {
  'browser.shell.checkDefaultBrowser': false, 'browser.startup.homepage_override.mstone': 'ignore', 'browser.aboutwelcome.enabled': false,
  'datareporting.policy.dataSubmissionEnabled': false, 'toolkit.telemetry.reportingpolicy.firstRun': false, 'app.update.disabledForTesting': true,
  'webgl.force-enabled': true, 'media.autoplay.default': 0, 'full-screen-api.allow-trusted-requests-only': false, 'dom.disable_open_during_load': false,
  'toolkit.startup.max_resumed_crashes': -1      // (no Safe Mode prompt after a run ended uncleanly: it would hang the start)
};

export async function runBidi(o) {
  const W = o.width || 1600, H = o.height || 900;
  const prof = path.resolve(o.profile);
  fs.mkdirSync(prof, { recursive: true });
  fs.writeFileSync(path.join(prof, 'user.js'), Object.entries(PREFS).map(([k, v]) => `user_pref(${JSON.stringify(k)}, ${JSON.stringify(v)});`).join('\n') + '\n');
  const proc = spawn(o.exe, [...(o.headed ? [] : ['--headless']), '--no-remote', '--profile', prof, '--remote-debugging-port', String(o.port), '--width', String(W), '--height', String(H)], { stdio: 'ignore' });
  const ev = { console: [], exceptions: [], failed: [] };
  try {
    let ws = null;
    for (let i = 0; i < 150 && !ws; i++) {
      try {
        const s = new WebSocket(`ws://127.0.0.1:${o.port}/session`);
        await new Promise((res, rej) => { s.addEventListener('open', res); s.addEventListener('error', rej); });
        ws = s;
      } catch { await sleep(200); }
    }
    if (!ws) return { error: 'no WebDriver BiDi connection on port ' + o.port, ...ev };
    const pending = new Map(); let id = 0;
    ws.addEventListener('message', e => {
      const m = JSON.parse(e.data);
      if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); return; }
      if (m.method === 'log.entryAdded') {
        const p = m.params;
        if (p.type === 'javascript') ev.exceptions.push(String(p.text).slice(0, 240));
        else if (p.level === 'error' || p.level === 'warn') ev.console.push(p.level + ': ' + String(p.text).slice(0, 240));
      }
      // (NS_BINDING_ABORTED: a request a navigation cut off - the DevTools protocol calls it canceled)
      if (m.method === 'network.fetchError' && !/NS_BINDING_ABORTED/.test(m.params.errorText)) ev.failed.push(m.params.errorText + ' ' + m.params.request.url.slice(0, 140));
      if (m.method === 'network.responseCompleted' && m.params.response.status >= 400) ev.failed.push(m.params.response.status + ' ' + m.params.response.url.slice(0, 140));
    });
    // every command with a deadline (a hung browser must not hang the run): an error result instead
    const send = (method, params = {}, ms = method === 'script.evaluate' ? 1800000 : 120000) => new Promise(r => {
      const i = ++id;
      const timer = setTimeout(() => { pending.delete(i); r({ error: 'timeout', message: method + ' did not answer in ' + Math.round(ms / 1000) + ' s' }); }, ms);
      pending.set(i, m => { clearTimeout(timer); r(m); });
      ws.send(JSON.stringify({ id: i, method, params }));
    });
    const sess = await send('session.new', { capabilities: {} });
    const browser = sess.result ? sess.result.capabilities.browserName + ' ' + sess.result.capabilities.browserVersion : 'firefox';
    await send('session.subscribe', { events: ['log.entryAdded', 'network.fetchError', 'network.responseCompleted'] });
    // (right after its start, above all on a busy PC, Firefox answers before it has a window: the tree is asked again
    // until it holds one - 30 s at most)
    let tree = null;
    for (let i = 0; i < 150; i++) {
      tree = await send('browsingContext.getTree', {});
      if (!tree.result || tree.result.contexts.length) break;
      await sleep(200);
    }
    if (!tree.result) return { error: 'bidi: ' + (tree.message || tree.error), ...ev };
    if (!tree.result.contexts.length) return { error: 'bidi: Firefox opened no window within 30 s', ...ev };
    const context = tree.result.contexts[0].context;
    const evaluate = (expression, extra = {}) => send('script.evaluate', { expression, target: { context }, awaitPromise: true, resultOwnership: 'none', ...extra });
    // a fresh site storage (the profile is reused), then the page anew
    await send('browsingContext.navigate', { context, url: o.url, wait: 'complete' });
    await evaluate('localStorage.clear(); sessionStorage.clear();');
    ev.console.length = 0; ev.exceptions.length = 0; ev.failed.length = 0;
    await send('browsingContext.navigate', { context, url: o.url, wait: 'complete' });
    await sleep(3000);
    if (o.inject) {
      const b64 = fs.readFileSync(o.inject).toString('base64');
      await evaluate('window.__inject = ' + JSON.stringify({ name: path.basename(o.inject), b64 }) + ';', { awaitPromise: false });
    }
    const t0 = Date.now();
    // input: the scenario's realInput steps as the browser's own mouse and keys
    const KEYS = { f: 'f', ' ': ' ', ArrowRight: '\uE014' };
    const step = async s => {
      const at = ([x, y]) => ({ type: 'pointerMove', x, y, duration: 0 }), pointer = list => send('input.performActions', { context, actions: [{ type: 'pointer', id: 'mouse', parameters: { pointerType: 'mouse' }, actions: list }] });
      if (s.move) await pointer([at(s.move)]);
      if (s.down) await pointer([at(s.down), { type: 'pointerDown', button: 0 }]);
      if (s.up) await pointer([at(s.up), { type: 'pointerUp', button: 0 }]);
      if (s.key) await send('input.performActions', { context, actions: [{ type: 'key', id: 'keys', actions: [{ type: 'keyDown', value: KEYS[s.key] }, { type: 'keyUp', value: KEYS[s.key] }] }] });
    };
    let inputBusy = false;
    const inputTimer = o.input && setInterval(async () => {
      if (inputBusy) return;
      inputBusy = true;
      const q = await evaluate('JSON.stringify((window.__inputQ || []).splice(0))', { awaitPromise: false });
      for (const job of JSON.parse((q.result && q.result.result && q.result.result.value) || '[]')) {
        for (const s of job.steps) await step(s);
        await evaluate('(window.__inputDone = window.__inputDone || {})[' + job.id + '] = true', { awaitPromise: false });
      }
      inputBusy = false;
    }, 20);
    const r = await evaluate('(async () => {' + scenarioText(o.scenario, o.args) + '\n})()', { userActivation: o.gesture !== false });
    clearInterval(inputTimer);
    let result;
    if (r.error) result = { error: 'bidi: ' + String(r.message || r.error).slice(0, 400) };
    else if (r.result.type === 'exception') result = { error: 'scenario: ' + String(r.result.exceptionDetails && r.result.exceptionDetails.text).slice(0, 400) };
    else result = r.result.result && r.result.result.value;
    if (typeof result === 'string') { try { result = JSON.parse(result); } catch { /* as is */ } }
    await send('session.end', {});
    ws.close();
    return { browser, secs: Math.round((Date.now() - t0) / 1000), result, instances: null, ...ev };
  } finally {
    stopBrowser(proc, prof);
  }
}
