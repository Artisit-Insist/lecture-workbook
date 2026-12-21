#!/usr/bin/env python3
"""dist/check.html 을 헤드리스 Chrome(또는 Edge) 에서 열어 selfcheck.js 결과를 읽는다. 표준 라이브러리만 쓴다.

창 크기 플래그(--window-size)는 macOS 헤드리스에서 폭 500 아래로 내려가지 않아,
Chrome 을 --remote-debugging-port 로 띄우고 DevTools 명령(Emulation)으로 화면 크기와
모션 줄이기를 정한다. 맥·윈도우·리눅스가 같은 길(127.0.0.1 웹소켓)로 JSON 을 주고받는다.
"""
import base64, json, os, select, shutil, socket, subprocess, sys, tempfile, time
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from build import build  # noqa: E402


def find_chrome():
    """환경변수 CHROME 이 있으면 그것만 쓴다. 없으면 맥·윈도우 기본 위치(윈도우는 늘 깔린 Edge 까지), 그다음 PATH."""
    if os.environ.get("CHROME"):
        return os.environ["CHROME"]
    places = ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/Applications/Chromium.app/Contents/MacOS/Chromium"]
    for base in filter(None, (os.environ.get(k) for k in ("PROGRAMFILES", "PROGRAMFILES(X86)", "LOCALAPPDATA"))):
        places += [os.path.join(base, "Google", "Chrome", "Application", "chrome.exe"),
                   os.path.join(base, "Microsoft", "Edge", "Application", "msedge.exe")]
    names = ("google-chrome", "google-chrome-stable", "chromium", "chromium-browser", "chrome", "msedge")
    return next((x for x in places if os.path.isfile(x)), None) or next(filter(None, map(shutil.which, names)), "")


CHROME = find_chrome()
SIZES = [(1280, 720), (375, 812)]
WAIT = 60  # Chrome 을 한 번 띄워 모든 판을 마칠 때까지의 최대 초
# 이어서 하기 점검용 저장값. selfcheck.js 의 nav.resume 과 같은 식이어야 한다
SEED = "WB.seq.length > 1 && localStorage.setItem('wb:' + WB.meta.id + ':last', JSON.stringify(Math.min(3, WB.seq.length - 1)))"


class Timeout(Exception):
    pass


class Browser:
    def __init__(self, limit=WAIT):
        self.deadline = time.time() + limit  # 이 Chrome 으로 하는 모든 일의 마감
        self.p = self.sock = self.sid = None
        self.buf, self.mid = bytearray(), 0
        self.dir = tempfile.mkdtemp(prefix="wbcheck-")
        try:
            self._start()
        except BaseException:
            self.close()
            raise

    def _start(self):
        root = getattr(os, "geteuid", lambda: 1)() == 0  # root(컨테이너)에서는 Chrome 이 --no-sandbox 없이 뜨지 않음
        self.p = subprocess.Popen(
            [CHROME, "--headless=new", "--disable-gpu", "--no-first-run", "--no-default-browser-check",
             "--remote-debugging-port=0", "--user-data-dir=" + self.dir,
             "--host-resolver-rules=MAP * ~NOTFOUND"] + (["--no-sandbox"] if root else []) + ["about:blank"],
            stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        # Chrome 은 빈 포트를 골라 user-data-dir/DevToolsActivePort 에 "포트\n/devtools/browser/…" 로 적는다
        port_file = Path(self.dir) / "DevToolsActivePort"
        while True:
            try:  # 아직 없거나, 윈도우에서 Chrome 이 쓰는 도중이면 못 읽는다: 다시 본다
                lines = port_file.read_text(encoding="utf-8").split("\n")
            except OSError:
                lines = []
            if len(lines) >= 2 and lines[1].strip():
                break
            if self.p.poll() is not None:
                raise RuntimeError("Chrome 이 응답 없이 닫혔습니다.")
            if time.time() > self.deadline:
                raise Timeout("Chrome 이 디버깅 포트를 열지 않음 (시간 초과)")
            time.sleep(0.05)
        port, path = lines[0].strip(), lines[1].strip()
        self.sock = socket.create_connection(("127.0.0.1", int(port)), timeout=10)
        self.sock.settimeout(None)  # 이후 기다림은 select 와 마감으로
        key = base64.b64encode(os.urandom(16)).decode()
        self.sock.sendall(("GET %s HTTP/1.1\r\nHost: 127.0.0.1:%s\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n"
                           "Sec-WebSocket-Key: %s\r\nSec-WebSocket-Version: 13\r\n\r\n" % (path, port, key)).encode())
        while b"\r\n\r\n" not in self.buf:
            self._fill(self.deadline)
        head, _, rest = bytes(self.buf).partition(b"\r\n\r\n")
        self.buf = bytearray(rest)
        if b" 101 " not in head.split(b"\r\n", 1)[0]:
            raise RuntimeError("DevTools 웹소켓 연결 거절: %s" % head.split(b"\r\n", 1)[0].decode(errors="replace"))
        tid = next(t["targetId"] for t in self.send("Target.getTargets")["targetInfos"] if t["type"] == "page")
        self.sid = self.send("Target.attachToTarget", {"targetId": tid, "flatten": True})["sessionId"]

    def _fill(self, end):
        """소켓에서 한 번 더 읽어 buf 에 붙인다. 마감을 넘기면 Timeout."""
        left = end - time.time()
        if left <= 0 or not select.select([self.sock], [], [], left)[0]:
            raise Timeout("응답 없음 (시간 초과)")
        chunk = self.sock.recv(1 << 16)
        if not chunk:
            raise RuntimeError("Chrome 이 응답 없이 닫혔습니다.")
        self.buf += chunk

    def _take(self, n, end):
        while len(self.buf) < n:
            self._fill(end)
        out = bytes(self.buf[:n])
        del self.buf[:n]
        return out

    def _frame(self, data):
        """웹소켓 글 한 통(클라이언트는 가려서 보낸다, RFC 6455)."""
        n, mask = len(data), os.urandom(4)
        head = bytes([0x81]) + (bytes([0x80 | n]) if n < 126 else bytes([0xFE]) + n.to_bytes(2, "big") if n < 65536
                                else bytes([0xFF]) + n.to_bytes(8, "big"))
        key = int.from_bytes((mask * (n // 4 + 1))[:n], "big")
        body = (int.from_bytes(data, "big") ^ key).to_bytes(n, "big") if n else b""
        self.sock.sendall(head + mask + body)

    def _message(self, end):
        """웹소켓 글 한 통을 받는다(조각난 글은 이어 붙이고 ping·pong 은 버린다)."""
        parts = []
        while True:
            b0, b1 = self._take(2, end)
            n = b1 & 0x7F
            if n >= 126:
                n = int.from_bytes(self._take(2 if n == 126 else 8, end), "big")
            mask = self._take(4, end) if b1 & 0x80 else None
            data = self._take(n, end)
            if mask:
                data = bytes(c ^ mask[i & 3] for i, c in enumerate(data))
            op = b0 & 0x0F
            if op == 8:
                raise RuntimeError("Chrome 이 응답 없이 닫혔습니다.")
            if op in (9, 10):
                continue
            parts.append(data)
            if b0 & 0x80:
                return b"".join(parts)

    def send(self, method, params=None, end=None):
        """명령 하나를 보내고 답을 기다린다. 마감(end, 기본은 이 Chrome 의 마감)을 넘기면 Timeout."""
        end = self.deadline if end is None else end
        self.mid += 1
        msg = {"id": self.mid, "method": method, "params": params or {}}
        if self.sid:
            msg["sessionId"] = self.sid
        self._frame(json.dumps(msg).encode())
        while True:
            d = json.loads(self._message(end))
            if d.get("id") == self.mid:  # 이벤트는 버린다
                if "error" in d:
                    raise RuntimeError("%s: %s" % (method, d["error"].get("message")))
                return d.get("result", {})

    def eval(self, expr):
        r = self.send("Runtime.evaluate", {"expression": expr, "returnByValue": True})
        return r.get("result", {}).get("value")

    def open(self, url):
        """주소를 열고 selfcheck.js 가 써 넣은 결과(dict)를 돌려준다. 시간 안에 없으면 None."""
        self.send("Page.navigate", {"url": url})
        while True:  # 마감을 넘기면 send 가 Timeout 을 던진다
            v = self.eval("(function(){var e=document.getElementById('wb-check');return e&&e.textContent})()")
            if v:
                return json.loads(v)
            time.sleep(0.2)

    def close(self):
        if self.p:
            try:
                self.sid = None  # Browser.close 는 페이지가 아니라 브라우저에 보낸다
                self.send("Browser.close", end=time.time() + 5)
                self.p.wait(10)
            except Exception:
                self.p.kill()
                self.p.wait()
        if self.sock:
            self.sock.close()
        shutil.rmtree(self.dir, ignore_errors=True)


def run_size(page, w, h):
    """한 크기에서 네 번 연다: 기본, 저장 막힘, 모션 줄이기, 이어서 하기. 결과 목록을 합쳐 돌려준다."""
    url = page.as_uri()
    results, b, label = [], None, "시작"
    try:
        b = Browser()
        b.send("Emulation.setDeviceMetricsOverride", {"width": w, "height": h, "deviceScaleFactor": 1, "mobile": w < 768})
        motion = lambda v: b.send("Emulation.setEmulatedMedia", {"features": [{"name": "prefers-reduced-motion", "value": v}]})
        for label, q, rm, want in (("기본", "", "no-preference", "main"), ("저장 막힘", "?nostore=1", "no-preference", "nostore"),
                                   ("모션 줄이기", "?pass=reduced", "reduce", "reduced"),
                                   ("이어서 하기", "?pass=resume", "no-preference", "resume")):
            motion(rm)
            if q == "?pass=resume":
                b.eval(SEED)  # 앞 판과 같은 파일 주소라 같은 저장소를 쓴다
            r = b.open(url + q)
            if r.get("pass") != want or not r.get("results"):  # 판이 실제로 돌았는지
                results.append({"name": "run." + label, "ok": False,
                                "detail": "판 '%s' 이(가) 돌지 않음 (받은 판 %r, 항목 %d개)" % (want, r.get("pass"), len(r.get("results") or []))})
                continue
            results += r["results"]
            if r.get("width") != w:
                results.append({"name": "view.width", "ok": False,
                                "detail": "%s: 요청 폭 %d, 실제 innerWidth %s" % (label, w, r.get("width"))})
    except Timeout as e:
        results.append({"name": "run." + label, "ok": False, "detail": "%s — %d초 마감" % (e, WAIT)})
    except Exception as e:
        results.append({"name": "run." + label, "ok": False, "detail": "Chrome 오류: %s" % e})
    finally:
        if b:
            b.close()
    if not any(x["name"] == "view.width" for x in results):
        results.append({"name": "view.width", "ok": True, "detail": ""})
    return results


def shots(page, out):
    """눈으로 보는 확인용 PNG: 교안 장마다 1280x720(s<pg>.png), 실습마다 위쪽을 두 크기로(p<no>-1280/-375.png),
    첫 장을 375x812(s1-375.png). 모션 줄이기로 열어 끝 상태를 찍는다."""
    import base64
    out.mkdir(parents=True, exist_ok=True)
    for old in out.glob("*.png"):
        old.unlink()
    url = page.as_uri()
    b = None
    try:
        b = Browser(limit=300)  # 장마다 찍으므로 점검보다 길게
        b.send("Emulation.setEmulatedMedia", {"features": [{"name": "prefers-reduced-motion", "value": "reduce"}]})
        for w, h in SIZES:
            b.send("Emulation.setDeviceMetricsOverride", {"width": w, "height": h, "deviceScaleFactor": 1, "mobile": w < 768})
            if b.eval("location.protocol") == "file:":
                b.eval("localStorage.clear()")  # 앞 크기에서 남은 위치 때문에 '이어서 하기' 알림이 찍히지 않게
            b.send("Page.navigate", {"url": url})
            while not b.eval("!!window.WB && document.readyState === 'complete'"):
                time.sleep(0.1)
            b.send("Runtime.evaluate", {"expression": "document.fonts.ready.then(function(){return 1})", "awaitPromise": True})
            seq = b.eval("WB.seq.map(function(e){return [e.n, e.t, e.pg, e.no]})") or []
            for n, t, pg, no in seq:
                if w != 1280 and not (n == 0 or t == "l"):
                    continue
                b.eval("WB.go(%d)" % n)
                time.sleep(0.3)
                name = ("s%d.png" % pg if w == 1280 else "s%d-375.png" % pg) if t == "s" else "p%s-%d.png" % (no, w)
                png = b.send("Page.captureScreenshot", {"format": "png"})["data"]
                (out / name).write_bytes(base64.b64decode(png))
    except Timeout as e:
        print("화면 찍기 중단: %s — 300초 마감" % e, file=sys.stderr)
    except Exception as e:
        print("화면 찍기 중단: Chrome 오류: %s" % e, file=sys.stderr)
    finally:
        if b:
            b.close()
    print("화면 %d장 — %s" % (len(list(out.glob("*.png"))), out))


def main(argv):
    md, want_shots = None, False
    a = list(argv)
    while a:
        x = a.pop(0)
        if x == "--md" and a:
            md = a.pop(0)
        elif x == "--shots":
            want_shots = True
        else:
            print("사용법: python3 check.py [--md 파일.md] [--shots]", file=sys.stderr)
            return 1
    if not CHROME or not os.path.isfile(CHROME):
        print("Chrome/Chromium 을 찾지 못해 화면 점검을 건너뜁니다(build.py·lint.py 결과는 그대로 유효). "
              "있으면 환경변수 CHROME 에 실행 파일 경로를 적어 다시 실행하세요.", file=sys.stderr)
        return 2
    try:  # 파일은 있어도 실행이 안 되는 환경(ChatGPT 샌드박스 등)은 실패가 아니라 건너뜀
        Browser(limit=30).close()
    except Exception as e:
        print("Chrome 을 띄우지 못해 화면 점검을 건너뜁니다(%s). build.py·lint.py 결과는 그대로 유효합니다. "
              "dist/index.html 을 브라우저로 직접 열어 확인하세요." % e, file=sys.stderr)
        return 2
    page = build(HERE, check=True, md=md)
    code = 0
    for w, h in SIZES:
        res = run_size(page, w, h)
        bad = [x for x in res if not x.get("ok")]
        size = "%dx%d" % (w, h)
        if bad:
            code = 1
            print("FAIL %d/%d (%s)" % (len(res) - len(bad), len(res), size))
            for x in bad:
                print("  %s — %s" % (x["name"], x.get("detail", "")))
        else:
            print("PASS %d/%d (%s)" % (len(res), len(res), size))
    if want_shots:
        shots(build(HERE, md=md), HERE / "dist" / "shots")
    return code


if __name__ == "__main__":
    if hasattr(sys.stdout, "reconfigure"):
        for s in (sys.stdout, sys.stderr):  # 화면은 그대로(못 찍는 글자는 ?), 파이프·파일은 UTF-8: 에이전트가 UTF-8 로 읽는다
            s.reconfigure(errors="replace", **({} if s.isatty() else {"encoding": "utf-8"}))
    sys.exit(main(sys.argv[1:]))
