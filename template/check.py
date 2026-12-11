#!/usr/bin/env python3
"""dist/check.html 을 헤드리스 Chrome 에서 열어 selfcheck.js 결과를 읽는다. 표준 라이브러리만 쓴다.

창 크기 플래그(--window-size)는 macOS 헤드리스에서 폭 500 아래로 내려가지 않아,
Chrome 을 --remote-debugging-pipe 로 띄우고 DevTools 명령(Emulation)으로 화면 크기와
모션 줄이기를 정한다. 웹소켓 없이 파이프(fd 3, 4)로 JSON 을 주고받는다.
"""
import json, os, select, shutil, subprocess, sys, tempfile, time
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from build import build  # noqa: E402

MAC_CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
# 환경변수 CHROME 이 있으면 그것만 쓴다. 없으면 맥 기본 위치, 그다음 PATH 의 Chrome·Chromium
CHROME = os.environ.get("CHROME") or (MAC_CHROME if os.path.isfile(MAC_CHROME) else next(
    filter(None, map(shutil.which, ("google-chrome", "google-chrome-stable", "chromium", "chromium-browser", "chrome"))), ""))
SIZES = [(1280, 720), (375, 812)]
WAIT = 60  # Chrome 을 한 번 띄워 모든 판을 마칠 때까지의 최대 초
# 이어서 하기 점검용 저장값. selfcheck.js 의 nav.resume 과 같은 식이어야 한다
SEED = "WB.seq.length > 1 && localStorage.setItem('wb:' + WB.meta.id + ':last', JSON.stringify(Math.min(3, WB.seq.length - 1)))"


class Timeout(Exception):
    pass


class Browser:
    def __init__(self, limit=WAIT):
        self.deadline = time.time() + limit  # 이 Chrome 으로 하는 모든 일의 마감
        self.p = self.out = self.inp = self.sid = None
        self.buf, self.mid = b"", 0
        self.dir = tempfile.mkdtemp(prefix="wbcheck-")
        try:
            self._start()
        except BaseException:
            self.close()
            raise

    def _start(self):
        r1, w1 = os.pipe()
        r2, w2 = os.pipe()

        def fds():  # Chrome 은 fd 3 에서 읽고 fd 4 에 쓴다
            a, b = os.dup(r1), os.dup(w2)
            os.dup2(a, 3)
            os.dup2(b, 4)

        self.p = subprocess.Popen(
            [CHROME, "--headless=new", "--disable-gpu", "--no-first-run", "--no-default-browser-check",
             "--remote-debugging-pipe", "--user-data-dir=" + self.dir,
             "--host-resolver-rules=MAP * ~NOTFOUND"]
            + (["--no-sandbox"] if os.geteuid() == 0 else [])  # root(컨테이너)에서는 Chrome 이 이것 없이 뜨지 않음
            + ["about:blank"],
            close_fds=False, preexec_fn=fds, stdin=subprocess.DEVNULL,
            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        os.close(r1)
        os.close(w2)
        self.out = os.fdopen(w1, "wb", buffering=0)
        self.inp = os.fdopen(r2, "rb", buffering=0)
        tid = next(t["targetId"] for t in self.send("Target.getTargets")["targetInfos"] if t["type"] == "page")
        self.sid = self.send("Target.attachToTarget", {"targetId": tid, "flatten": True})["sessionId"]

    def send(self, method, params=None, end=None):
        """명령 하나를 보내고 답을 기다린다. 마감(end, 기본은 이 Chrome 의 마감)을 넘기면 Timeout."""
        end = self.deadline if end is None else end
        self.mid += 1
        msg = {"id": self.mid, "method": method, "params": params or {}}
        if self.sid:
            msg["sessionId"] = self.sid
        self.out.write(json.dumps(msg).encode() + b"\0")
        while True:
            while b"\0" not in self.buf:
                left = end - time.time()
                if left <= 0 or not select.select([self.inp], [], [], left)[0]:
                    raise Timeout("응답 없음 (시간 초과)")
                chunk = self.inp.read(1 << 16)
                if not chunk:
                    raise RuntimeError("Chrome 이 응답 없이 닫혔습니다.")
                self.buf += chunk
            raw, self.buf = self.buf.split(b"\0", 1)
            d = json.loads(raw)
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
        for f in (self.out, self.inp):
            try:
                if f:
                    f.close()
            except OSError:
                pass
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
    if os.name == "nt":  # shortcut: Chrome 파이프 연결이 fd 3·4(POSIX)라 윈도우는 지원하지 않음 — 필요해지면 --remote-debugging-port 방식으로
        print("윈도우에서는 화면 점검(check.py)을 건너뜁니다(build.py·lint.py 결과는 그대로 유효). "
              "dist/index.html 을 브라우저로 직접 열어 확인하세요.", file=sys.stderr)
        return 2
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
    if hasattr(sys.stdout, "reconfigure"):  # 한글 윈도우 콘솔(cp949)에서 못 찍는 글자는 ? 로
        sys.stdout.reconfigure(errors="replace")
        sys.stderr.reconfigure(errors="replace")
    sys.exit(main(sys.argv[1:]))
