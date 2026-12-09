import base64, json, re, shutil, sys, tempfile, unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "template"))
from build import build  # noqa: E402

FIX = ROOT / "tests" / "fixtures"
PNG = base64.b64decode(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==")


def make_deck(md="basic.md", text=None):
    d = Path(tempfile.mkdtemp())
    shutil.copytree(ROOT / "template", d / "deck", ignore=shutil.ignore_patterns("vendor", "__pycache__"))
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
        self.assertIsNone(re.search(r'<script[^>]+src=|<link[^>]+href=|url\(\s*["\']?https?:|@import', self.h))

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

    def test_icons_wasm_placeholders(self):
        self.assertEqual(data(self.h, "wb-icons"), {})
        self.assertEqual(data(self.h, "wb-wasm"), "")

    def test_accent_after_styles(self):
        self.assertIn(":root{--mark:#F5C542}", self.h)

    def test_bad_accent_ignored(self):
        h = build(make_deck(text=(FIX / "basic.md").read_text(encoding="utf-8").replace("#F5C542", "red;}body{x"))).read_text(encoding="utf-8")
        self.assertNotIn("--mark", h)

    def test_ticks_and_list(self):
        self.assertEqual(self.h.count('class="pgrp"'), 2)
        self.assertIn('<button class="tk lb" data-go="4"', self.h)
        self.assertEqual(self.h.count("<li data-q="), 5)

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
        import io, contextlib
        buf = io.StringIO()
        with contextlib.redirect_stdout(buf):
            build(d)
        self.assertIn("5MB", buf.getvalue())
        self.assertIn("dist/index.html — ", buf.getvalue())


if __name__ == "__main__":
    unittest.main()
