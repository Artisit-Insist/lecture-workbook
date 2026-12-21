import io, shutil, subprocess, sys, tempfile, unittest
from contextlib import redirect_stdout
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "template"))
import lint as L  # noqa: E402
from lint import lint  # noqa: E402

FIX = ROOT / "tests" / "fixtures"
CSV = ROOT / "template" / "files" / "수요조사_예시.csv"
HEAD = "<!-- workbook\ntitle: t\nid: x-01\n-->\n\n"
LAB = "<!-- lab 5분 -->\n\n# 실습\n\n목표: 가\n결과물: 나\n\n```copy\n글\n```\n"


class Base(unittest.TestCase):
    def deck(self, md, csv=False):
        t = tempfile.TemporaryDirectory()
        self.addCleanup(t.cleanup)
        d = Path(t.name)
        (d / "slides.md").write_text(md, encoding="utf-8")
        if csv:
            (d / "files").mkdir()
            shutil.copy(CSV, d / "files")
        return d

    def find(self, res, word, level=None, page=None):
        return [r for r in res if word in r["msg"] and (level is None or r["level"] == level)
                and (page is None or r["page"] == page)]


class BadDeckTest(Base):
    @classmethod
    def setUpClass(cls):
        cls.res = lint(FIX, md=FIX / "bad.md")

    def has(self, word, level, page=None):
        self.assertTrue(self.find(self.res, word, level, page), (word, level, page, self.res))

    def test_id(self):
        self.has("id", "오류", 0)

    def test_unsupported(self):
        self.has("지원하지", "오류", 8)

    def test_unclosed_fence(self):
        self.has("닫히지", "오류", 9)

    def test_missing_image_and_outside(self):
        self.has("없음.png", "오류", 10)
        self.has("파일", "오류", 10)
        self.has("폴더 밖", "오류", 10)

    def test_missing_attachment_and_outside(self):
        self.has("없는파일.csv", "오류", 11)
        self.has("폴더 밖", "오류", 11)

    def test_lab_fields(self):
        self.has("목표", "오류", 11)
        self.has("결과물", "오류", 11)
        self.has("프롬프트", "오류", 11)
        self.has("권장 시간", "경고", 11)

    def test_body_without_title_is_warning(self):
        self.has("제목", "경고", 2)

    def test_number_without_source(self):
        self.has("출처", "경고", 3)

    def test_too_much(self):
        for p in (4, 5, 6, 7):  # 목록 6개, 표 8행(머리글 포함), 카드 5개, 단계 6개
            self.has("많습니다", "경고", p)

    def test_note(self):
        self.has("노트", "경고", 4)

    def test_order_by_page_then_errors_first(self):
        keys = [(r["page"], r["level"] != "오류") for r in self.res]
        self.assertEqual(keys, sorted(keys))


class RuleEdgeTest(Base):
    def run_md(self, body, **kw):
        return lint(self.deck(HEAD + body, **kw))

    def test_no_labs_warns_deck_level(self):
        r = self.run_md("## 장\n\n내용\n")
        self.assertTrue(self.find(r, "실습이", "경고", 0))

    def test_lab_strip_without_lab(self):
        r = self.run_md("## 장\n\n내용\n\n@lab\n")
        self.assertTrue(self.find(r, "@lab", "경고", 1))
        r = self.run_md("## 장\n\n내용\n\n@lab\n\n---\n\n" + LAB)
        self.assertFalse(self.find(r, "@lab"))

    def test_title_slide_without_title_is_error(self):
        r = self.run_md("<!-- title -->\n\n부제만\n")
        self.assertTrue(self.find(r, "제목", "오류", 1))

    def test_unit_rule_ignores_code_and_labs_and_src(self):
        r = self.run_md("## 장\n\n```\n100% 120명\n```\n")
        self.assertFalse(self.find(r, "출처"))
        r = self.run_md("## 장\n\n점유율 30%\n\n@src 통계청\n")
        self.assertFalse(self.find(r, "출처"))
        r = self.run_md("## 장\n\n- 매출 3억\n")
        self.assertTrue(self.find(r, "출처", "경고", 1))
        r = self.run_md("<!-- lab 5분 -->\n\n# 실습\n\n목표: 100명 모으기\n결과물: 나\n\n```copy\n글\n```\n")
        self.assertFalse(self.find(r, "출처"))

    def test_thresholds(self):
        five = "\n".join("- %d" % i for i in range(5))
        self.assertFalse(self.find(self.run_md("## 장\n\n" + five + "\n"), "많습니다"))
        rows = "\n".join("| %d | x |" % i for i in range(6))  # 머리글 + 6행 = 7행
        self.assertFalse(self.find(self.run_md("## 장\n\n| a | b |\n|---|---|\n" + rows + "\n"), "많습니다"))
        self.assertTrue(self.find(self.run_md("## 장\n\n| a | b |\n|---|---|\n" + rows + "\n| 6 | x |\n"), "많습니다"))

    def test_note_inside_fence_is_not_a_note(self):
        r = self.run_md("## 장\n\n````\n???\n````\n")
        self.assertFalse(self.find(r, "노트"))

    def test_existing_files_pass(self):
        d = self.deck(HEAD + "## 장\n\n![그림](assets/a.png)\n\n---\n\n" + LAB + "\n@file 수요조사_예시.csv\n", csv=True)
        (d / "assets").mkdir()
        (d / "assets" / "a.png").write_bytes(b"x")
        self.assertEqual(self.find(lint(d), "파일"), [])

    def test_absolute_image_path_is_outside(self):
        r = self.run_md("## 장\n\n![x](/etc/hosts)\n")
        self.assertTrue(self.find(r, "폴더 밖", "오류", 1))

    def test_missing_slides_md(self):
        t = tempfile.TemporaryDirectory()
        self.addCleanup(t.cleanup)
        r = lint(Path(t.name))
        self.assertEqual([(x["level"], x["page"]) for x in r], [("오류", 0)])
        r = lint(Path(t.name), md=Path(t.name) / "없음.md")
        self.assertEqual(len(r), 1)

    def test_never_prints(self):
        buf = io.StringIO()
        with redirect_stdout(buf):
            lint(self.deck(HEAD + "\x00\n```\n"))
        self.assertEqual(buf.getvalue(), "")


class GoodFixturesTest(Base):
    def levels(self, name):
        r = lint(self.deck((FIX / name).read_text(encoding="utf-8"), csv=True))
        return [x for x in r if x["level"] == "오류"], [x for x in r if x["level"] == "경고"]

    def test_basic_and_nolab_have_no_errors(self):
        for name in ("basic.md", "nolab.md"):
            with self.subTest(name):
                self.assertEqual(self.levels(name)[0], [])

    def test_twolabs_and_check_only_have_lab_field_errors(self):
        # 이 두 예시는 해석 시험용이라 실습 장이 일부러 짧다(목표·결과물·프롬프트 없음). 그 밖의 오류는 없어야 한다.
        for name in ("twolabs.md", "check.md"):
            with self.subTest(name):
                errs, _ = self.levels(name)
                self.assertTrue(errs)
                for e in errs:
                    self.assertTrue(any(w in e["msg"] for w in ("목표", "결과물", "프롬프트")), e)


class FinalRulesTest(Base):
    """마지막 검토에서 나온 규칙: 실습 장의 마크다운, 표시 오타, 강조색."""
    def run_md(self, body, head=HEAD, **kw):
        return lint(self.deck(head + body, **kw))

    def test_lab_markdown_is_error(self):
        for ln in ("1. 첫 단계", "- 목록", "* 목록", "> 인용", "| a | b |", "- [x] 끝냄", "^ 라벨", "  - 들여 쓴 목록"):
            with self.subTest(ln):
                r = self.run_md(LAB + "\n" + ln + "\n")
                hit = self.find(r, "실습 장에서는", "오류", 1)
                self.assertTrue(hit, r)
                self.assertIn("- [ ]", hit[0]["msg"])  # 쓸 수 있는 것을 알려 준다

    def test_lab_allowed_syntax_is_clean(self):
        ok = LAB + "\n## 단계\n\n문단입니다.\n둘째 줄.\n\n```type\n- 목록처럼 보여도 펜스 안\n```\n\n- [ ] 확인\n"
        self.assertFalse(self.find(self.run_md(ok), "실습 장에서는"))

    def test_slide_markdown_is_not_flagged(self):
        r = self.run_md("## 장\n\n1. 하나\n- 둘\n> 셋\n\n---\n\n" + LAB)
        self.assertFalse(self.find(r, "실습 장에서는"))

    def test_marker_typos_are_errors(self):
        for mark in ("<!-- Lab 10분 -->", "<!-- lab 1.5분 -->", "<!-- lab: 10분 -->", "<!-- lab 10min -->", "<!-- 메모 -->"):
            with self.subTest(mark):
                r = self.run_md("## 장\n\n내용\n\n---\n\n" + mark + "\n\n# 실습\n")
                hit = self.find(r, "<!-- lab 10분 -->", "오류", 2)
                self.assertTrue(hit, r)
                self.assertIn(mark, hit[0]["msg"])

    def test_known_markers_are_clean(self):
        md = "<!-- title -->\n\n# 표지\n\n---\n\n<!-- section -->\n\n# 파트\n\n---\n\n" + LAB + "\n---\n\n<!-- lab -->\n\n# 둘\n"
        self.assertFalse(self.find(self.run_md(md), "<!-- lab 10분 -->"))

    def test_dark_accent_warns(self):
        r = self.run_md(LAB, head=HEAD.replace("-->", "accent: #1E3A8A\n-->"))
        self.assertTrue(self.find(r, "대비", "경고", 0), r)
        for good in ("#F5C542", "#FFFFFF"):
            r = self.run_md(LAB, head=HEAD.replace("-->", "accent: %s\n-->" % good))
            self.assertFalse(self.find(r, "accent"), (good, r))

    def test_accent_format_warns(self):
        for bad in ("#F5C542          (선택, 강조색)", "yellow", "#FC4"):
            with self.subTest(bad):
                r = self.run_md(LAB, head=HEAD.replace("-->", "accent: %s\n-->" % bad))
                self.assertTrue(self.find(r, "#RRGGBB", "경고", 0), r)
        self.assertFalse(self.find(self.run_md(LAB), "accent"))  # 없으면 조용히 기본색

    def test_non_utf8_csv_warns(self):
        d = self.deck(HEAD + LAB + "\n@file a.csv\n@file b.csv\n")
        (d / "files").mkdir()
        (d / "files" / "a.csv").write_bytes("부서,인원\n".encode("cp949"))
        (d / "files" / "b.csv").write_bytes("부서,인원\n".encode("utf-8"))
        r = lint(d)
        self.assertTrue(self.find(r, "a.csv", "경고", 1), r)
        self.assertFalse(self.find(r, "b.csv"), r)

    def test_template_example_has_no_errors(self):
        r = lint(ROOT / "template")
        self.assertEqual([x for x in r if x["level"] == "오류"], [])


class CliTest(Base):
    def run_cli(self, *args, cwd=None):
        return subprocess.run([sys.executable, str(ROOT / "template" / "lint.py"), *args],
                              capture_output=True, encoding="utf-8", cwd=cwd)

    def test_bad_deck_exit_1_and_format(self):
        r = self.run_cli("--md", str(FIX / "bad.md"))
        self.assertEqual(r.returncode, 1)
        self.assertIn("[오류] 8장: ", r.stdout)
        self.assertIn("[경고] 2장: ", r.stdout)
        self.assertIn("[오류] 전체: ", r.stdout.replace("0장", "전체"))  # 전체 줄은 아래에서 따로 확인
        self.assertRegex(r.stdout.strip().splitlines()[-1], r"^오류 \d+건, 경고 \d+건$")

    def test_deck_level_label_and_exit_0(self):
        r = self.run_cli("--md", str(FIX / "nolab.md"))
        self.assertEqual(r.returncode, 0)
        self.assertIn("[경고] 전체: ", r.stdout)

    def test_clean_prints_ok(self):
        f = self.deck(HEAD + "## 장\n\n내용\n\n---\n\n" + LAB)
        buf = io.StringIO()
        with redirect_stdout(buf):
            code = L.main(["--md", str(f / "slides.md")])
        self.assertEqual((code, buf.getvalue().strip()), (0, "문제 없음"))


if __name__ == "__main__":
    unittest.main()
