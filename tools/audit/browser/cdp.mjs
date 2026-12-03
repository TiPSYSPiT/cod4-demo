// Headless Chrome over the DevTools protocol: opens the page, runs a scenario (an async function
// body - helpers.js and ARGS before it), reports its result, console errors / warnings, exceptions, failed requests.
//   runCdp({ exe, profile, port, url, scenario, args, gpu, gesture, width, height, inject, query, gc, alloc, input })
//   gpu: the GPU (else SwiftShader); gesture: the scenario runs with a user activation (default true); inject: a demo
//   file from disk (window.__inject); gc: --expose-gc and precise heap figures; query: live instances of the viewer's
//   classes after a forced GC (Runtime.queryObjects - the leak check)
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { scenarioText, stopBrowser, sleep } from './common.mjs';

const QUERY = {
  View3D: "cod4.replay.views['3d'] && cod4.replay.views['3d'].constructor.prototype",
  Replay: 'cod4.replay.constructor.prototype',
  Match: 'cod4.match.constructor.prototype',
  Props: "cod4.replay.views['3d'] && cod4.replay.views['3d'].props && cod4.replay.views['3d'].props.constructor.prototype",
  WebGLRenderer: "cod4.replay.views['3d'] && cod4.replay.views['3d'].renderer.constructor.prototype",
  SoundSystem: "cod4.replay.views['3d'] && cod4.replay.views['3d'].sound && cod4.replay.views['3d'].sound.constructor.prototype",
  View2D: "cod4.replay.views['2d'] && cod4.replay.views['2d'].constructor.prototype"
};

/** a sampling heap profile -> the 40 sites that allocated the most (self size), each 'function file:line' and kB; a
 *  built-in (no script: push, slice, an iterator's next) is named with the script line that called it */
function allocSites(profile) {
  const by = new Map(); let total = 0;
  const site = f => (f.functionName || '(anonymous)') + ' ' + (f.url || '').split('/').slice(-2).join('/') + ':' + (f.lineNumber + 1);
  const walk = (n, caller) => {
    const f = n.callFrame, own = f.url ? site(f) : null;
    const key = own || (f.functionName || '(native)') + ' <- ' + (caller || '?');
    by.set(key, (by.get(key) || 0) + n.selfSize); total += n.selfSize;
    for (const c of n.children || []) walk(c, own || caller);
  };
  walk(profile.head, null);
  return { totalMB: +(total / 1e6).toFixed(1), top: [...by].sort((a, b) => b[1] - a[1]).slice(0, 40).map(([k, v]) => [k, Math.round(v / 1024)]) };
}

export async function runCdp(o) {
  const W = o.width || 1600, H = o.height || 900;
  const prof = path.resolve(o.profile);        // (absolute: Chromium refuses remote debugging with a relative one)
  fs.mkdirSync(prof, { recursive: true });
  const flags = ['--headless=new', '--remote-debugging-port=' + o.port, '--user-data-dir=' + prof, '--no-first-run', '--no-default-browser-check',
    ...(o.gpu ? ['--use-angle=d3d11', '--ignore-gpu-blocklist'] : ['--enable-unsafe-swiftshader', '--use-angle=swiftshader']),
    '--autoplay-policy=no-user-gesture-required', '--window-size=' + W + ',' + H,
    ...(o.gc ? ['--js-flags=--expose-gc', '--enable-precise-memory-info'] : []), 'about:blank'];
  let proc = spawn(o.exe, flags, { stdio: 'ignore' });
  const ev = { console: [], exceptions: [], failed: [] };
  try {
    let ver = null;
    // (a start on a busy PC can outlast the wait of a minute: the browser is then stopped and started once more)
    for (let attempt = 0; attempt < 2 && !ver; attempt++) {
      if (attempt) { stopBrowser(proc, prof); await sleep(1000); proc = spawn(o.exe, flags, { stdio: 'ignore' }); }
      for (let i = 0; i < 300 && !ver; i++) { try { ver = await (await fetch(`http://127.0.0.1:${o.port}/json/version`)).json(); } catch { await sleep(200); } }
    }
    if (!ver) return { error: 'no DevTools connection on port ' + o.port + ' (two starts)', ...ev };
    const tgt = await (await fetch(`http://127.0.0.1:${o.port}/json/new?about:blank`, { method: 'PUT' })).json();
    const ws = new WebSocket(tgt.webSocketDebuggerUrl);
    await new Promise(r => ws.addEventListener('open', r));
    const pending = new Map(), reqUrl = new Map(); let id = 0;
    ws.addEventListener('message', e => {
      const m = JSON.parse(e.data);
      if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); return; }
      const p = m.params;
      if (m.method === 'Runtime.consoleAPICalled' && (p.type === 'error' || p.type === 'warning')) ev.console.push(p.type + ': ' + p.args.map(a => a.value ?? a.description).join(' ').slice(0, 240));
      if (m.method === 'Runtime.exceptionThrown') ev.exceptions.push(String(p.exceptionDetails.exception && p.exceptionDetails.exception.description || p.exceptionDetails.text).slice(0, 240));
      if (m.method === 'Network.requestWillBeSent') reqUrl.set(p.requestId, p.request.url);
      // alloc: the page's __alloc('start' | 'stop') runs the sampling heap profiler around what it measures
      if (m.method === 'Runtime.bindingCalled' && p.name === '__alloc') {
        if (p.payload === 'start') send('HeapProfiler.startSampling', { samplingInterval: 8192, includeObjectsCollectedByMajorGC: true, includeObjectsCollectedByMinorGC: true });
        else send('HeapProfiler.stopSampling').then(r => { allocTop = r.result ? allocSites(r.result.profile) : null; });
      }
      if (m.method === 'Network.loadingFailed' && !p.canceled) ev.failed.push(p.errorText + ' ' + (reqUrl.get(p.requestId) || p.requestId));
      if (m.method === 'Network.responseReceived' && p.response.status >= 400) ev.failed.push(p.response.status + ' ' + p.response.url.slice(0, 140));
    });
    const send = (method, params = {}) => new Promise(r => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
    let allocTop = null;
    await send('Runtime.enable'); await send('Network.enable'); await send('Page.enable');
    await send('Network.setCacheDisabled', { cacheDisabled: true });       // (the reused profile must not serve old modules)
    if (o.alloc) { await send('HeapProfiler.enable'); await send('Runtime.addBinding', { name: '__alloc' }); }
    await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false });
    // a fresh site storage (the profile is reused), then the page anew
    await send('Page.navigate', { url: o.url }); await sleep(1500);
    await send('Storage.clearDataForOrigin', { origin: new URL(o.url).origin, storageTypes: 'local_storage,session_storage,indexeddb,cache_storage' });
    ev.console.length = 0; ev.exceptions.length = 0; ev.failed.length = 0;
    await send('Page.navigate', { url: o.url }); await sleep(4000);
    if (o.inject) {
      const b64 = fs.readFileSync(o.inject).toString('base64');
      await send('Runtime.evaluate', { expression: 'window.__inject = ' + JSON.stringify({ name: path.basename(o.inject), b64 }) + ';' });
    }
    const t0 = Date.now();
    // input: the scenario's realInput steps as the browser's own mouse and keys
    const KEYS = { f: ['f', 'KeyF', 70, 'f'], ' ': [' ', 'Space', 32, ' '], ArrowRight: ['ArrowRight', 'ArrowRight', 39, ''] };
    const step = async s => {
      const mouse = (type, [x, y], extra) => send('Input.dispatchMouseEvent', { type, x, y, ...extra });
      if (s.move) await mouse('mouseMoved', s.move, held ? { button: 'left', buttons: 1 } : {});
      if (s.down) { held = true; await mouse('mousePressed', s.down, { button: 'left', buttons: 1, clickCount: 1 }); }
      if (s.up) { held = false; await mouse('mouseReleased', s.up, { button: 'left', clickCount: 1 }); }
      // touch: {touch: [[x, y], ...]} the fingers down or moved, {touch: []} all lifted
      if (s.touch) {
        const points = s.touch.map(([x, y], i) => ({ x, y, id: i }));
        await send('Input.dispatchTouchEvent', { type: !points.length ? 'touchEnd' : fingers !== points.length ? 'touchStart' : 'touchMove', touchPoints: points });
        fingers = points.length;
      }
      if (s.key) {
        const [key, code, vk, text] = KEYS[s.key];
        await send('Input.dispatchKeyEvent', { type: text ? 'keyDown' : 'rawKeyDown', key, code, windowsVirtualKeyCode: vk, text });
        await send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode: vk });
      }
    };
    if (o.input) { await send('Page.bringToFront'); await send('Emulation.setFocusEmulationEnabled', { enabled: true }); }
    let held = false, inputBusy = false, fingers = 0;
    const inputTimer = o.input && setInterval(async () => {
      if (inputBusy) return;
      inputBusy = true;
      const q = await send('Runtime.evaluate', { expression: 'JSON.stringify((window.__inputQ || []).splice(0))', returnByValue: true });
      for (const job of JSON.parse(q.result.result.value || '[]')) {
        for (const s of job.steps) await step(s);
        await send('Runtime.evaluate', { expression: '(window.__inputDone = window.__inputDone || {})[' + job.id + '] = true' });
      }
      inputBusy = false;
    }, 20);
    const r = await send('Runtime.evaluate', { expression: '(async () => {' + scenarioText(o.scenario, o.args) + '\n})()', awaitPromise: true, returnByValue: true,
      userGesture: o.gesture !== false, timeout: 1500000 });
    clearInterval(inputTimer);
    const res = r.result || {};
    let result = res.exceptionDetails ? { error: 'scenario: ' + String(res.exceptionDetails.exception && res.exceptionDetails.exception.description || res.exceptionDetails.text).slice(0, 400) } : res.result && res.result.value;
    if (typeof result === 'string') { try { result = JSON.parse(result); } catch { /* as is */ } }
    let instances = null;
    if (o.query) {
      await send('HeapProfiler.enable'); await send('HeapProfiler.collectGarbage'); await send('HeapProfiler.collectGarbage');
      instances = {};
      for (const [k, expr] of Object.entries(QUERY)) {
        const pr = await send('Runtime.evaluate', { expression: expr, objectGroup: 'leak' });
        const oid = pr.result && pr.result.result && pr.result.result.objectId;
        if (!oid) { instances[k] = null; continue; }
        const q = await send('Runtime.queryObjects', { prototypeObjectId: oid, objectGroup: 'leak' });
        const len = await send('Runtime.callFunctionOn', { objectId: q.result.objects.objectId, functionDeclaration: 'function () { return this.length; }', returnByValue: true });
        instances[k] = len.result.result.value;
        await send('Runtime.releaseObjectGroup', { objectGroup: 'leak' });     // (held results would keep what they count)
      }
      const heap = await send('Runtime.evaluate', { expression: 'performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1e6) : null', returnByValue: true });
      instances.heapMB = heap.result.result.value;
    }
    ws.close();
    if (o.alloc && result && typeof result === 'object') result.alloc = allocTop;
    return { browser: ver.Browser, secs: Math.round((Date.now() - t0) / 1000), result, instances, ...ev };
  } finally {
    stopBrowser(proc, prof);
  }
}
