"""Headless Chrome over the DevTools protocol for the benchmark and the quality checks - Python stdlib only (the
WebSocket client and the browser's path are tools/shoot.py's; Chrome only: Firefox does not speak the protocol). Own
temporary profile and debugging port: only this browser instance is started and killed. Collects console messages,
exceptions, failed requests and the network log while waiting."""
import ctypes, json, os, shutil, subprocess, sys, tempfile, time, urllib.request
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
from shoot import WS, browser_path  # noqa: E402


class Page:
    def __init__(self, ws):
        self.ws, self.n, self.events = ws, 0, []
        self.net = {}            # requestId -> {url, type, status, mime, bytes (on the wire), body (decoded), cached, t0, t1}

    def _event(self, m):
        meth, p = m['method'], m.get('params', {})
        if meth == 'Network.requestWillBeSent':
            self.net[p['requestId']] = {'url': p['request']['url'], 'type': p.get('type'), 't0': p.get('timestamp'), 'bytes': 0, 'body': 0}
        elif meth == 'Network.responseReceived':
            r = self.net.setdefault(p['requestId'], {'url': p['response']['url'], 'bytes': 0, 'body': 0})
            rs = p['response']
            r.update(status=rs.get('status'), mime=rs.get('mimeType'), cached=bool(rs.get('fromDiskCache') or rs.get('fromMemoryCache') or rs.get('fromServiceWorker')),
                     enc=(rs.get('headers') or {}).get('Content-Encoding') or (rs.get('headers') or {}).get('content-encoding'))
        elif meth == 'Network.dataReceived':
            r = self.net.get(p['requestId'])
            if r is not None:
                r['body'] += p.get('dataLength', 0)
        elif meth == 'Network.loadingFinished':
            r = self.net.get(p['requestId'])
            if r is not None:
                r['bytes'] = p.get('encodedDataLength', 0)
                r['t1'] = p.get('timestamp')
        elif meth == 'Network.requestServedFromCache':
            r = self.net.get(p['requestId'])
            if r is not None:
                r['cached'] = True
        elif meth == 'Network.loadingFailed':
            r = self.net.get(p['requestId'])
            if r is not None:
                r['failed'] = p.get('errorText')
                r['failInfo'] = {k: p.get(k) for k in ('canceled', 'blockedReason', 'corsErrorStatus', 'type', 'timestamp')}
        if not meth.startswith('Network.') or meth == 'Network.responseReceived':
            self.events.append(m)

    def call(self, method, timeout=600, **params):
        self.n += 1
        my = self.n
        self.ws.send(json.dumps({'id': my, 'method': method, 'params': params}))
        t0 = time.time()
        while True:
            m = json.loads(self.ws.recv())
            if m.get('id') == my:
                if 'error' in m:
                    raise RuntimeError('%s: %s' % (method, m['error']))
                return m.get('result', {})
            if 'method' in m:
                self._event(m)
            if time.time() - t0 > timeout:
                raise TimeoutError(method)

    def ev(self, expr, timeout=600):
        r = self.call('Runtime.evaluate', timeout=timeout, expression=expr, returnByValue=True, awaitPromise=True)
        if 'exceptionDetails' in r:
            d = r['exceptionDetails']
            raise RuntimeError('JS: %s' % (d.get('exception', {}).get('description') or d.get('text')))
        return r.get('result', {}).get('value')

    def evj(self, expr, timeout=600):
        """an expression whose value is JSON text -> the parsed value"""
        v = self.ev(expr, timeout)
        return json.loads(v) if isinstance(v, str) else v

    def wait(self, expr, timeout=300, step=0.1):
        t0 = time.time()
        while not self.ev('!!(%s)' % expr):
            if time.time() - t0 > timeout:
                raise TimeoutError(expr)
            time.sleep(step)

    def log(self, clear=True):
        out = []
        for m in self.events:
            p = m.get('params', {})
            if m['method'] == 'Runtime.consoleAPICalled' and p.get('type') in ('error', 'warning', 'warn', 'assert'):
                out.append('console.%s: %s' % (p['type'], ' '.join(str(a.get('value', a.get('description', ''))) for a in p.get('args', []))[:400]))
            elif m['method'] == 'Runtime.exceptionThrown':
                d = p.get('exceptionDetails', {})
                out.append('exception: %s' % (d.get('exception', {}).get('description') or d.get('text', ''))[:400])
            elif m['method'] == 'Log.entryAdded' and p.get('entry', {}).get('level') in ('error', 'warning'):
                e = p['entry']
                out.append('log.%s: %s %s' % (e['level'], e.get('text', '')[:300], e.get('url', '')))
            elif m['method'] == 'Network.responseReceived' and p.get('response', {}).get('status', 200) >= 400:
                out.append('HTTP %d %s' % (p['response']['status'], p['response']['url']))
        if clear:
            self.events = []
        return [x for x in out if 'FrameManager' not in x and 'chrome://' not in x]

    def net_reset(self):
        self.net = {}

    def net_summary(self, base=''):
        """the requests since net_reset: count, bytes on the wire, decoded bytes, per kind"""
        rows = [r for r in self.net.values() if r.get('url', '').startswith('http') and r.get('status')]
        kinds = {}
        for r in rows:
            u = r['url'].split('?')[0]
            ext = os.path.splitext(u)[1].lower() or '(none)'
            k = kinds.setdefault(ext, {'n': 0, 'wire': 0, 'body': 0, 'cached': 0})
            k['n'] += 1
            k['wire'] += r.get('bytes', 0)
            k['body'] += r.get('body', 0)
            k['cached'] += 1 if r.get('cached') else 0
        return {'requests': len(rows), 'wire': sum(r.get('bytes', 0) for r in rows), 'body': sum(r.get('body', 0) for r in rows),
                'cached': sum(1 for r in rows if r.get('cached')), 'failed': [r['url'] for r in self.net.values() if r.get('failed')],
                'kinds': kinds,
                'files': sorted(([r['url'].replace(base, ''), r.get('bytes', 0), r.get('body', 0), bool(r.get('cached'))] for r in rows), key=lambda x: -x[2])}


class Browser:
    """flags: extra command line switches; uncapped: rAF not limited to the display rate (frame time = the work)"""
    def __init__(self, port, gpu=True, size=(1600, 900), flags=(), uncapped=False, prof=None):
        exe = browser_path()
        self.port = port
        self.own_prof = prof is None
        self.prof = prof or tempfile.mkdtemp(prefix='bench-')
        extra = ['--disable-frame-rate-limit', '--disable-gpu-vsync'] if uncapped else []
        self.proc = subprocess.Popen([exe, '--headless=new', '--remote-debugging-port=%d' % port, '--user-data-dir=' + self.prof,
                                      '--hide-scrollbars', '--no-first-run', '--no-default-browser-check', '--mute-audio',
                                      '--autoplay-policy=no-user-gesture-required', '--enable-precise-memory-info',
                                      '--disable-background-timer-throttling', '--disable-renderer-backgrounding',
                                      '--disable-backgrounding-occluded-windows', '--disable-features=CalculateNativeWinOcclusion',
                                      *(['--enable-gpu', '--ignore-gpu-blocklist'] if gpu else ['--use-angle=swiftshader', '--enable-unsafe-swiftshader']),
                                      '--window-size=%d,%d' % size, *extra, *flags, 'about:blank'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        page = None
        for _ in range(600):
            try:
                tabs = json.load(urllib.request.urlopen('http://127.0.0.1:%d/json' % port))
                page = next(t for t in tabs if t['type'] == 'page')
                break
            except Exception:
                time.sleep(0.2)
        if not page:
            self.close()
            raise RuntimeError('browser did not start')
        self.page = Page(WS(page['webSocketDebuggerUrl']))
        for d in ('Runtime', 'Log', 'Network', 'Page', 'Performance'):
            self.page.call(d + '.enable')
        self.page.call('Network.setCacheDisabled', cacheDisabled=False)
        self.page.call('Emulation.setDeviceMetricsOverride', width=size[0], height=size[1], deviceScaleFactor=1, mobile=False)
        self.size = size

    def browser_call(self, method, **params):
        v = json.load(urllib.request.urlopen('http://127.0.0.1:%d/json/version' % self.port))
        ws = WS(v['webSocketDebuggerUrl'])
        ws.send(json.dumps({'id': 1, 'method': method, 'params': params}))
        while True:
            m = json.loads(ws.recv())
            if m.get('id') == 1:
                ws.s.close()
                if 'error' in m:
                    raise RuntimeError('%s: %s' % (method, m['error']))
                return m.get('result', {})

    def processes(self):
        """{type: [pid, ...]} of this browser (renderer, GPU, browser, utility)"""
        out = {}
        try:
            for p in self.browser_call('SystemInfo.getProcessInfo')['processInfo']:
                out.setdefault(p['type'], []).append(p['id'])
        except Exception:
            pass
        return out

    def memory(self):
        """the private bytes and the peak working set (MB) per process type (Windows), summed over its processes"""
        out = {}
        for kind, pids in self.processes().items():
            tot = {'private': 0, 'peakWS': 0, 'ws': 0}
            for pid in pids:
                m = proc_memory(pid)
                if m:
                    for k in tot:
                        tot[k] += m[k]
            out[kind] = {k: round(v / 1048576, 1) for k, v in tot.items()}
        return out

    def goto(self, url, wait="document.readyState == 'complete'", timeout=180):
        self.page.call('Page.navigate', url=url)
        time.sleep(0.3)
        self.page.wait(wait, timeout)

    def set_file(self, selector, path):
        """a file into an <input type=file> as a user's choice would (its change event fires)"""
        doc = self.page.call('DOM.getDocument', depth=1)
        node = self.page.call('DOM.querySelector', nodeId=doc['root']['nodeId'], selector=selector)['nodeId']
        self.page.call('DOM.setFileInputFiles', nodeId=node, files=[os.path.abspath(path)])

    def close(self):
        subprocess.run(['taskkill', '/F', '/T', '/PID', str(self.proc.pid)], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        if self.own_prof:
            time.sleep(0.5)
            shutil.rmtree(self.prof, ignore_errors=True)


class _PMC(ctypes.Structure):
    _fields_ = [('cb', ctypes.c_ulong), ('PageFaultCount', ctypes.c_ulong), ('PeakWorkingSetSize', ctypes.c_size_t),
                ('WorkingSetSize', ctypes.c_size_t), ('QuotaPeakPagedPoolUsage', ctypes.c_size_t), ('QuotaPagedPoolUsage', ctypes.c_size_t),
                ('QuotaPeakNonPagedPoolUsage', ctypes.c_size_t), ('QuotaNonPagedPoolUsage', ctypes.c_size_t),
                ('PagefileUsage', ctypes.c_size_t), ('PeakPagefileUsage', ctypes.c_size_t), ('PrivateUsage', ctypes.c_size_t)]


def proc_memory(pid):
    if os.name != 'nt':
        return None
    k32, psapi = ctypes.windll.kernel32, ctypes.windll.psapi
    h = k32.OpenProcess(0x1000 | 0x0010, False, pid)        # PROCESS_QUERY_LIMITED_INFORMATION | PROCESS_VM_READ
    if not h:
        return None
    try:
        c = _PMC()
        c.cb = ctypes.sizeof(c)
        if not psapi.GetProcessMemoryInfo(h, ctypes.byref(c), c.cb):
            return None
        return {'private': c.PrivateUsage, 'peakWS': c.PeakWorkingSetSize, 'ws': c.WorkingSetSize}
    finally:
        k32.CloseHandle(h)
