#!/usr/bin/env python3
"""dist/check.html 을 헤드리스 Chrome 에서 열어 selfcheck.js 결과를 읽는다. 표준 라이브러리만 쓴다.

창 크기 플래그(--window-size)는 macOS 헤드리스에서 폭 500 아래로 내려가지 않아,
Chrome 을 --remote-debugging-pipe 로 띄우고 DevTools 명령(Emulation)으로 화면 크기와
모션 줄이기를 정한다. 웹소켓 없이 파이프(fd 3, 4)로 JSON 을 주고받는다.
"""
import json, os, shutil, subprocess, sys, tempfile, time
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from build import build  # noqa: E402

CHROME = os.environ.get("CHROME", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome")
SIZES = [(1280, 720), (375, 812)]
WAIT = 60  # 한 번 열 때 결과를 기다리는 최대 초
# 이어서 하기 점검용 저장값. selfcheck.js 의 nav.resume 과 같은 식이어야 한다
SEED = "WB.seq.length > 1 && localStorage.setItem('wb:' + WB.meta.id + ':last', JSON.stringify(Math.min(3, WB.seq.length - 1)))"


class Browser:
    def __init__(self):
        self.dir = tempfile.mkdtemp(prefix="wbcheck-")
        r1, w1 = os.pipe()
        r2, w2 = os.pipe()

        def fds():  # Chrome 은 fd 3 에서 읽고 fd 4 에 쓴다
            a, b = os.dup(r1), os.dup(w2)
            os.dup2(a, 3)
            os.dup2(b, 4)

        self.p = subprocess.Popen(
            [CHROME, "--headless=new", "--disable-gpu", "--no-first-run", "--no-default-browser-check",
             "--remote-debugging-pipe", "--user-data-dir=" + self.dir,
             "--host-resolver-rules=MAP * ~NOTFOUND", "about:blank"],
            close_fds=False, preexec_fn=fds, stdin=subprocess.DEVNULL,
            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        os.close(r1)
        os.close(w2)
        self.out = os.fdopen(w1, "wb", buffering=0)
        self.inp = os.fdopen(r2, "rb", buffering=0)
        self.buf, self.mid, self.sid = b"", 0, None
        tid = next(t["targetId"] for t in self.send("Target.getTargets")["targetInfos"] if t["type"] == "page")
        self.sid = self.send("Target.attachToTarget", {"targetId": tid, "flatten": True})["sessionId"]

    def send(self, method, params=None):
        self.mid += 1
        msg = {"id": self.mid, "method": method, "params": params or {}}
        if self.sid:
            msg["sessionId"] = self.sid
        self.out.write(json.dumps(msg).encode() + b"\0")
        while True:
            while b"\0" not in self.buf:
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
        end = time.time() + WAIT
        while time.time() < end:
            v = self.eval("(function(){var e=document.getElementById('wb-check');return e&&e.textContent})()")
            if v:
                return json.loads(v)
            time.sleep(0.2)
        return None

    def close(self):
        try:
            self.send("Browser.close")
            self.p.wait(10)
        except Exception:
            self.p.kill()
            self.p.wait()
        for f in (self.out, self.inp):
            try:
                f.close()
            except OSError:
                pass
        shutil.rmtree(self.dir, ignore_errors=True)


def run_size(page, w, h):
    """한 크기에서 네 번 연다: 기본, 저장 막힘, 모션 줄이기, 이어서 하기. 결과 목록을 합쳐 돌려준다."""
    url = page.as_uri()
    b = Browser()
    results = []
    try:
        b.send("Emulation.setDeviceMetricsOverride", {"width": w, "height": h, "deviceScaleFactor": 1, "mobile": w < 768})
        motion = lambda v: b.send("Emulation.setEmulatedMedia", {"features": [{"name": "prefers-reduced-motion", "value": v}]})
        for label, q, rm in (("기본", "", "no-preference"), ("저장 막힘", "?nostore=1", "no-preference"),
                             ("모션 줄이기", "?pass=reduced", "reduce"), ("이어서 하기", "?pass=resume", "no-preference")):
            motion(rm)
            if q == "?pass=resume":
                b.eval(SEED)  # 앞 판과 같은 파일 주소라 같은 저장소를 쓴다
            r = b.open(url + q)
            if r is None:
                results.append({"name": "run." + label, "ok": False, "detail": "%d초 안에 결과가 없습니다" % WAIT})
                continue
            results += r.get("results", [])
            if r.get("width") != w:
                results.append({"name": "view.width", "ok": False,
                                "detail": "%s: 요청 폭 %d, 실제 innerWidth %s" % (label, w, r.get("width"))})
    finally:
        b.close()
    if not any(x["name"] == "view.width" for x in results):
        results.append({"name": "view.width", "ok": True, "detail": ""})
    return results


def main(argv):
    md = None
    a = list(argv)
    while a:
        x = a.pop(0)
        if x == "--md" and a:
            md = a.pop(0)
        else:
            print("사용법: python3 check.py [--md 파일.md]", file=sys.stderr)
            return 1
    if not os.path.isfile(CHROME):
        print("Chrome 을 찾지 못했습니다. 환경변수 CHROME 에 실행 파일 경로를 적어 주세요.", file=sys.stderr)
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
    return code


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
