import base64, json, re, shutil, sys, tempfile, unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "template"))
import contextlib, io  # noqa: E402
from build import build as _build  # noqa: E402


def build(*a, **k):
    """성공 한 줄이 테스트 출력에 섞이지 않게 막는다(출력 확인 테스트는 _build 를 직접 쓴다)."""
    with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
        return _build(*a, **k)

FIX = ROOT / "tests" / "fixtures"
VENDOR_JS = (ROOT / "template" / "vendor" / "dotlottie-player.js").read_text(encoding="utf-8")
PNG = base64.b64decode(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==")


def make_deck(md="basic.md", text=None):
    d = Path(tempfile.mkdtemp())
    shutil.copytree(ROOT / "template", d / "deck", ignore=shutil.ignore_patterns("__pycache__"))
    deck = d / "deck"
    (deck / "slides.md").write_text(text if text is not None else (FIX / md).read_text(encoding="utf-8"), encoding="utf-8")
    return deck


def data(h, i):
    return json.loads(re.search(r'id="%s">(.*?)</script>' % i, h, re.S).group(1))


class BuildTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.deck = make_deck()
        cls.out = build(cls.deck)
        cls.h = cls.out.read_text(encoding="utf-8")

    def test_output_path(self):
        self.assertEqual(self.out, self.deck.resolve() / "dist" / "index.html")

    def test_single_file_no_external(self):
        d = make_deck(text=(FIX / "basic.md").read_text(encoding="utf-8").replace("@src 예시 자료, 2026", "![x](assets/a.png)"))
        (d / "assets" / "a.png").write_bytes(PNG)
        h = build(d).read_text(encoding="utf-8")
        self.assertIn("data:image/png", h)
        self.assertIn("수요조사_예시.csv", h)
        pat = (r'<script[^>]+src=|<link[^>]+href=|url\(\s*["\']?https?:|@import|\bfetch\s*\('
               r'|XMLHttpRequest|sendBeacon|WebSocket|EventSource|import\s*\(')
        # 내장 재생기(체크섬 고정 사본)는 fetch( 를 10번 담고 있다(src/URL 을 줄 때만 쓰는 길, 우리는 data 만 준다).
        # 그 블록이 원본과 바이트까지 같은지 확인한 뒤 그 블록만 빼고 같은 패턴으로 본다.
        self.assertEqual(h.count(VENDOR_JS), 1)
        h = h.replace(VENDOR_JS, "")
        m = re.search(pat, h, re.I)
        self.assertIsNone(m, m and h[max(0, m.start() - 60):m.end() + 60])

    def test_noindex_and_title(self):
        self.assertIn('<meta name="robots" content="noindex">', self.h)
        self.assertIn("<title>회의록 요약, AI로 5분 만에</title>", self.h)

    def test_font_embedded(self):
        self.assertEqual(self.h.count("@font-face"), 3)
        self.assertIn("font/woff2;base64,", self.h)

    def test_no_placeholder_left(self):
        self.assertNotRegex(self.h, r"WB:[A-Z]+")

    def test_seq_json_parses(self):
        d = data(self.h, "wb-seq")
        self.assertEqual((d["id"], d["total"], len(d["seq"])), ("basic-01", 4, 5))
        self.assertEqual(set(d), {"id", "title", "org", "total", "seq", "parts"})

    def test_file_embedded(self):
        f = data(self.h, "wb-files")
        self.assertIn("수요조사_예시.csv", f)
        raw = base64.b64decode(f["수요조사_예시.csv"]["b64"]).decode("utf-8")
        self.assertTrue(raw.startswith("부서,"))
        self.assertTrue(f["수요조사_예시.csv"]["mime"])

    def test_icons_embedded(self):
        ic = data(self.h, "wb-icons")
        self.assertEqual(set(ic), {"copy", "done", "timer"})
        for k, v in ic.items():
            raw = base64.b64decode(v)
            self.assertTrue(raw.startswith(b"PK"), k)  # .lottie 는 zip
            self.assertEqual(raw, (ROOT / "template" / "icons" / (k + ".lottie")).read_bytes(), k)

    def test_icon_budget(self):
        for k in ("copy", "done", "timer"):
            self.assertLessEqual((ROOT / "template" / "icons" / (k + ".lottie")).stat().st_size, 20 * 1024, k)

    def test_wasm_and_player_embedded(self):
        wasm = base64.b64decode(data(self.h, "wb-wasm"))
        self.assertEqual(wasm, (ROOT / "template" / "vendor" / "dotlottie-player.wasm").read_bytes())
        self.assertEqual(self.h.count(VENDOR_JS), 1)
        # 재생기 JS 는 IIFE 로 감싼 따로 된 <script> 하나 (최상위 이름이 페이지 스크립트와 부딪치지 않게)
        self.assertIn("<script>(function(){" + VENDOR_JS, self.h)

    def test_fallback_svg_inline(self):
        for k in ("copy", "done", "timer"):
            spans = re.findall(r'<span class="ico" data-icon="%s">(.*?)</span>' % k, self.h, re.S)
            self.assertTrue(spans, k)
            for body in spans:
                self.assertIn("<svg", body, k)
                self.assertIn('aria-hidden="true"', body, k)
        self.assertRegex(self.h, r'data-icon="copy">[^<]*<svg[^>]*class="ico-s ico-off".*?<svg[^>]*class="ico-s ico-on"')
        self.assertNotRegex(self.h, r'<span class="ico" data-icon="\w+"></span>')

    def test_bom_flag_only_for_utf8_csv(self):
        text = (FIX / "basic.md").read_text(encoding="utf-8") + "\n@file 옛.csv\n@file d.json\n"
        deck = make_deck(text=text)
        (deck / "files" / "옛.csv").write_bytes("부서,인원\n".encode("cp949"))
        (deck / "files" / "d.json").write_text('{"a": 1}', encoding="utf-8")
        f = data(build(deck).read_text(encoding="utf-8"), "wb-files")
        self.assertIs(f["수요조사_예시.csv"]["bom"], True)
        self.assertIs(f["옛.csv"]["bom"], False)
        self.assertIs(f["d.json"]["bom"], False)

    def test_accent_after_styles(self):
        own = self.h.index("--mark:")  # styles.css 자신의 선언이 먼저
        add = self.h.index(":root{--mark:#F5C542}")
        self.assertLess(own, add)
        self.assertEqual(self.h.rindex("--mark:"), add + len(":root{"))

    def test_bad_accent_ignored(self):
        for bad in ("red;}body{x", "display:none"):
            h = build(make_deck(text=(FIX / "basic.md").read_text(encoding="utf-8").replace("#F5C542", bad))).read_text(encoding="utf-8")
            self.assertNotIn(bad, h)
            own = (ROOT / "template" / "styles.css").read_text(encoding="utf-8").count("--mark:")
            self.assertEqual(h.count("--mark:"), own)  # 빌드가 덧붙인 선언 없음

    def test_ticks_and_list(self):
        self.assertEqual(self.h.count('class="pgrp"'), 2)
        self.assertIn('<button class="tk lb" data-go="4"', self.h)
        self.assertEqual(self.h.count("<li data-q="), 5)

    def test_list_search_keys(self):
        qs = re.findall(r'<li data-q="([^"]*)"', self.h)
        self.assertEqual(qs[2], "교안 3쪽 3 요약은 이렇게 달라집니다")
        self.assertEqual(qs[4], "실습 01 01 p01 회의록 한 장 요약")

    def test_normal_build_has_no_check(self):
        self.assertNotIn("WBCHECK", self.h)

    def test_check_build_differs(self):
        sc = self.deck / "selfcheck.js"
        sc.write_text("/* WBCHECK */\n", encoding="utf-8")
        try:
            p = build(self.deck, check=True)
        finally:
            sc.write_text("", encoding="utf-8")
        self.assertEqual(p.name, "check.html")
        self.assertIn("WBCHECK", p.read_text(encoding="utf-8"))

    HOSTILE = "</script><script>alert(1)</script> <!-- x --> ]]> &amp; \u2028 한글 문장입니다"

    # 머리 주석 안이라 제목에는 `-->` 를 쓸 수 없다(문법 한계). 나머지는 모두 포함.
    TITLE = HOSTILE.replace(" --> ", " ")

    def _hostile_build(self):
        md = (FIX / "basic.md").read_text(encoding="utf-8")
        md = md.replace("title: 회의록 요약, AI로 5분 만에", "title: " + self.TITLE)
        md = md.replace("다음 회의록을 결정사항, 할 일, 미정 항목으로 나눠 줘.", self.HOSTILE)
        d = make_deck(text=md)
        (d / "files" / "수요조사_예시.csv").write_text(self.HOSTILE, encoding="utf-8")
        return build(d).read_text(encoding="utf-8")

    def test_hostile_json_roundtrip(self):
        h = self._hostile_build()
        self.assertEqual(data(h, "wb-seq")["title"], self.TITLE)
        raw = base64.b64decode(data(h, "wb-files")["수요조사_예시.csv"]["b64"]).decode("utf-8")
        self.assertEqual(raw, self.HOSTILE)

    def test_hostile_script_count_same(self):
        self.assertEqual(self._hostile_build().count("<script"), self.h.count("<script"))

    def test_no_raw_lt_in_json_scripts(self):
        h = self._hostile_build()
        for i in ("wb-seq", "wb-files", "wb-icons", "wb-wasm"):
            body = re.search(r'id="%s">(.*?)</script>' % i, h, re.S).group(1)
            self.assertNotIn("<", body, i)
            self.assertNotIn("\u2028", body, i)

    def test_title_escaped_in_title_tag(self):
        h = self._hostile_build()
        self.assertIn("<title>&lt;/script&gt;&lt;script&gt;", h)

    def test_copy_block_with_script_tag(self):
        base = self.h.count("<script")
        md = (FIX / "nasty.md").read_text(encoding="utf-8")
        self.assertIn("</script>", md)
        h = build(make_deck(text=md)).read_text(encoding="utf-8")
        self.assertEqual(h.count("<script"), base)

    def test_missing_file_is_error(self):
        d = make_deck()
        (d / "files" / "수요조사_예시.csv").unlink()
        with self.assertRaises(SystemExit):
            build(d)

    def test_missing_image_is_error(self):
        d = make_deck(text=(FIX / "basic.md").read_text(encoding="utf-8").replace("@src 예시 자료, 2026", "![x](assets/none.png)"))
        with self.assertRaises(SystemExit):
            build(d)

    def test_image_inlined(self):
        d = make_deck(text=(FIX / "basic.md").read_text(encoding="utf-8").replace("@src 예시 자료, 2026", "![x](assets/a.png)"))
        (d / "assets" / "a.png").write_bytes(PNG)
        h = build(d).read_text(encoding="utf-8")
        self.assertIn('src="data:image/png;base64,', h)
        self.assertNotIn('src="assets/', h)

    def test_path_escape_is_error(self):
        for ref in ("../secret.png", "/etc/hosts"):
            d = make_deck(text=(FIX / "basic.md").read_text(encoding="utf-8").replace("@src 예시 자료, 2026", "![x](%s)" % ref))
            (d.parent / "secret.png").write_bytes(PNG)
            with self.assertRaises(SystemExit, msg=ref):
                build(d)
        d = make_deck(text=(FIX / "basic.md").read_text(encoding="utf-8").replace("@file 수요조사_예시.csv", "@file ../x.csv"))
        (d / "x.csv").write_text("a", encoding="utf-8")
        with self.assertRaises(SystemExit):
            build(d)

    def test_absolute_file_and_symlink_are_errors(self):
        base = (FIX / "basic.md").read_text(encoding="utf-8")
        with self.assertRaises(SystemExit):
            build(make_deck(text=base.replace("@file 수요조사_예시.csv", "@file /etc/hosts")))
        d = make_deck()
        out = d.parent / "outside.csv"
        out.write_text("a", encoding="utf-8")
        link = d / "files" / "수요조사_예시.csv"
        link.unlink()
        link.symlink_to(out)
        with self.assertRaises(SystemExit):
            build(d)

    def test_missing_placeholder_is_error(self):
        d = make_deck()
        sh = d / "shell.html"
        sh.write_text(sh.read_text(encoding="utf-8").replace("<!--WB:LIST-->", ""), encoding="utf-8")
        err = io.StringIO()
        with contextlib.redirect_stderr(err), self.assertRaises(SystemExit):
            _build(d)
        self.assertIn("<!--WB:LIST-->", err.getvalue())

    def test_missing_md_message_has_path(self):
        err = io.StringIO()
        with contextlib.redirect_stderr(err), self.assertRaises(SystemExit):
            _build(make_deck(), md="nowhere/x.md")
        self.assertIn(str(Path("nowhere/x.md")), err.getvalue())  # 윈도우는 nowhere\\x.md

    def test_check_script_before_last_body_only(self):
        d = make_deck()
        (d / "selfcheck.js").write_text("var s='</body>';/*WBCHECK*/", encoding="utf-8")
        h = build(d, check=True).read_text(encoding="utf-8")
        self.assertTrue(h.rstrip().endswith("</body>\n</html>") or h.rstrip().endswith("</html>"))
        self.assertLess(h.rindex("WBCHECK"), h.rindex("</body>"))

    def test_md_option(self):
        d = make_deck()
        (d / "other.md").write_text((FIX / "nolab.md").read_text(encoding="utf-8"), encoding="utf-8")
        h = build(d, md=d / "other.md").read_text(encoding="utf-8")
        self.assertEqual(data(h, "wb-files"), {})

    def test_nolab_and_twolabs_build(self):
        for n in ("nolab.md", "twolabs.md"):
            build(make_deck(n))

    def test_size_warning_over_5mb(self):
        d = make_deck()
        (d / "files" / "수요조사_예시.csv").write_bytes(b"x" * (5 * 1024 * 1024))
        buf = io.StringIO()
        with contextlib.redirect_stdout(buf):
            _build(d)
        self.assertIn("5MB", buf.getvalue())
        self.assertIn("dist/index.html — ", buf.getvalue())


if __name__ == "__main__":
    unittest.main()
