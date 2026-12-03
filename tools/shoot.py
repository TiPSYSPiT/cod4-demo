"""Screenshots with headless Chrome over the DevTools protocol (Chrome only: Firefox does not speak it) - Python
stdlib only.

    py shoot.py URL OUT.png [--size 1920x1080] [--wait JS] [--delay S] [--eval JS] [--clip CSS-SELECTOR]
    py shoot.py --batch jobs.json [--gpu]   (a list of {url, out, size, dpr, wait, delay, eval, clip, result, timeout})

--wait: an expression polled until truthy (default: document.readyState == 'complete'),
--eval: run before the shot (e.g. switch a mode class), --clip: shoot only that element.
One browser serves all jobs of a batch. Used to render the mockups and to grab real 2D/3D views
of the app (index.html?demo=...&view=3d&t=...). dpr: the device pixel ratio (1.25 = browser zoom 125 %
at a CSS size of the window / 1.25). result: an expression whose value (a string, or JSON of it) is
written to `out` instead of a screenshot (test pages: their report). --gpu: the real graphics card
instead of SwiftShader. Chrome: the usual install paths, or the environment variable CHROME."""
import argparse, base64, json, os, socket, struct, subprocess, sys, tempfile, time, urllib.request

# the same places as tools/audit/browser/common.mjs looks in
BROWSERS = [r"C:\Program Files\Google\Chrome\Application\chrome.exe",
            r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
            "/usr/bin/google-chrome"]
PORT = 9333


def browser_path():
    """the Chrome to start: the environment variable CHROME, else the first install path that exists (also for
    tools/bench/cdp.py)"""
    exe = os.environ.get("CHROME") or next((p for p in BROWSERS if os.path.exists(p)), None)
    if not exe:
        sys.exit("Chrome was not found - set the environment variable CHROME to its executable")
    return exe


class WS:
    """the smallest WebSocket client CDP needs: text frames, masked, fragments joined"""
    def __init__(self, url):
        host, rest = url[len("ws://"):].split("/", 1)
        h, p = host.split(":")
        self.s = socket.create_connection((h, int(p)))
        key = base64.b64encode(os.urandom(16)).decode()
        self.s.sendall(("GET /%s HTTP/1.1\r\nHost: %s\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n"
                        "Sec-WebSocket-Key: %s\r\nSec-WebSocket-Version: 13\r\n\r\n" % (rest, host, key)).encode())
        buf = b""
        while b"\r\n\r\n" not in buf:
            buf += self.s.recv(4096)
        head, self.buf = buf.split(b"\r\n\r\n", 1)
        if b" 101 " not in head.split(b"\r\n")[0]:
            raise RuntimeError(head.decode(errors="replace"))
        self.n = 0

    def _read(self, k):
        while len(self.buf) < k:
            c = self.s.recv(1 << 20)
            if not c:
                raise EOFError
            self.buf += c
        out, self.buf = self.buf[:k], self.buf[k:]
        return out

    def send(self, text):
        data = text.encode()
        head = bytes([0x81])
        n = len(data)
        head += bytes([0x80 | n]) if n < 126 else (bytes([0x80 | 126]) + struct.pack(">H", n) if n < 65536 else bytes([0x80 | 127]) + struct.pack(">Q", n))
        mask = os.urandom(4)
        self.s.sendall(head + mask + bytes(b ^ mask[i % 4] for i, b in enumerate(data)))

    def recv(self):
        parts = []
        while True:
            b0, b1 = self._read(2)
            n = b1 & 0x7F
            if n == 126:
                n = struct.unpack(">H", self._read(2))[0]
            elif n == 127:
                n = struct.unpack(">Q", self._read(8))[0]
            payload = self._read(n)
            if b0 & 0x0F == 8:
                raise EOFError
            parts.append(payload)
            if b0 & 0x80:
                return b"".join(parts).decode()

    def call(self, method, **params):
        self.n += 1
        my = self.n
        self.send(json.dumps({"id": my, "method": method, "params": params}))
        while True:
            m = json.loads(self.recv())
            if m.get("id") == my:
                if "error" in m:
                    raise RuntimeError("%s: %s" % (method, m["error"]))
                return m.get("result", {})


def evaluate(ws, expr):
    r = ws.call("Runtime.evaluate", expression=expr, returnByValue=True, awaitPromise=True)
    if "exceptionDetails" in r:
        raise RuntimeError("JS: %s" % r["exceptionDetails"].get("exception", {}).get("description", r["exceptionDetails"]))
    return r.get("result", {}).get("value")


def shoot(ws, job):
    w, h = (int(v) for v in job.get("size", "1920x1080").split("x"))
    ws.call("Emulation.setDeviceMetricsOverride", width=w, height=h, deviceScaleFactor=job.get("dpr", 1), mobile=False)
    ws.call("Page.navigate", url=job["url"])
    time.sleep(0.5)
    wait = job.get("wait") or "document.readyState == 'complete'"
    t0 = time.time()
    while not evaluate(ws, "!!(%s)" % wait):
        if time.time() - t0 > job.get("timeout", 180):
            raise TimeoutError("waiting for %s" % wait)
        time.sleep(0.5)
    evaluate(ws, "document.fonts ? document.fonts.ready.then(() => 1) : 1")
    if job.get("eval"):
        evaluate(ws, job["eval"])
    if job.get("result"):
        v = evaluate(ws, job["result"])
        os.makedirs(os.path.dirname(os.path.abspath(job["out"])), exist_ok=True)
        with open(job["out"], "w", encoding="utf-8", newline="\n") as f:
            f.write(v if isinstance(v, str) else json.dumps(v, indent=1))
        print("%s  %.1f s" % (job["out"], time.time() - t0), flush=True)
        return
    time.sleep(job.get("delay", 0.8))
    params = {"format": "png", "captureBeyondViewport": False}
    if job.get("clip"):
        r = evaluate(ws, "(() => { const r = document.querySelector(%s).getBoundingClientRect();"
                         " return [r.x, r.y, r.width, r.height]; })()" % json.dumps(job["clip"]))
        params["clip"] = {"x": r[0], "y": r[1], "width": r[2], "height": r[3], "scale": job.get("scale", 1)}
    data = base64.b64decode(ws.call("Page.captureScreenshot", **params)["data"])
    os.makedirs(os.path.dirname(os.path.abspath(job["out"])), exist_ok=True)
    with open(job["out"], "wb") as f:
        f.write(data)
    print("%s  %d KB  %.1f s" % (job["out"], len(data) // 1024, time.time() - t0), flush=True)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("url", nargs="?")
    ap.add_argument("out", nargs="?")
    ap.add_argument("--size", default="1920x1080")
    ap.add_argument("--wait")
    ap.add_argument("--delay", type=float, default=0.8)
    ap.add_argument("--eval")
    ap.add_argument("--clip")
    ap.add_argument("--batch")
    ap.add_argument("--gpu", action="store_true")
    ap.add_argument("--flag", action="append", default=[], help="an extra browser switch (repeatable), e.g. --flag=--host-resolver-rules=...")
    a = ap.parse_args()
    jobs = json.load(open(a.batch, encoding="utf-8")) if a.batch else [
        {"url": a.url, "out": a.out, "size": a.size, "wait": a.wait, "delay": a.delay, "eval": a.eval, "clip": a.clip}]
    exe = browser_path()
    prof = tempfile.mkdtemp(prefix="shoot-")
    proc = subprocess.Popen([exe, "--headless=new", "--remote-debugging-port=%d" % PORT, "--user-data-dir=" + prof,
                             "--hide-scrollbars", "--no-first-run", "--mute-audio", "--autoplay-policy=no-user-gesture-required",
                             *(["--enable-gpu", "--ignore-gpu-blocklist"] if a.gpu else ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"]),
                             "--window-size=1920,1080", *a.flag, "about:blank"],
                            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        for _ in range(100):
            try:
                tabs = json.load(urllib.request.urlopen("http://127.0.0.1:%d/json" % PORT))
                page = next(t for t in tabs if t["type"] == "page")
                break
            except Exception:
                time.sleep(0.2)
        ws = WS(page["webSocketDebuggerUrl"])
        for job in jobs:
            try:
                shoot(ws, job)
            except Exception as e:
                print("FAILED %s: %s" % (job["out"], e), flush=True)
    finally:
        # only the headless instance started here (its own profile) and its child processes
        subprocess.run(["taskkill", "/F", "/T", "/PID", str(proc.pid)], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


if __name__ == "__main__":
    main()
