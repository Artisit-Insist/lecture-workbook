"""윈도우에서도 도는가: 한글 윈도우 콘솔(cp949) 출력, 화면 점검 건너뛰기, 새 강의 폴더 만들기(셸 명령 없이)."""
import os, shutil, subprocess, sys, tempfile, unittest
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parent.parent
TPL = ROOT / "template"


def run(args, cwd, **env):
    return subprocess.run([sys.executable] + args, cwd=cwd, capture_output=True,
                          env=dict(os.environ, **env), encoding="utf-8", errors="replace")


class Cp949ConsoleTest(unittest.TestCase):
    """한글 윈도우 콘솔은 cp949 라 '—' 같은 글자를 찍다 멈추면 안 된다."""

    def test_build_and_lint_print_on_cp949(self):
        d = Path(tempfile.mkdtemp())
        try:
            r = run([str(ROOT / "new_deck.py"), str(d / "강의")], ROOT)
            self.assertEqual(r.returncode, 0, r.stderr)
            for script in ("build.py", "lint.py"):
                r = run([script], d / "강의", PYTHONIOENCODING="cp949")
                self.assertEqual(r.returncode, 0, script + r.stderr)
                self.assertNotIn("Traceback", r.stderr)
        finally:
            shutil.rmtree(d)


class NewDeckTest(unittest.TestCase):
    def test_copies_template_without_dist(self):
        d = Path(tempfile.mkdtemp())
        try:
            (TPL / "dist").mkdir(exist_ok=True)
            r = run([str(ROOT / "new_deck.py"), str(d / "새 강의")], ROOT)
            self.assertEqual(r.returncode, 0, r.stderr)
            for f in ("slides.md", "build.py", "lint.py", "check.py", "fonts", "vendor", "files"):
                self.assertTrue((d / "새 강의" / f).exists(), f)
            self.assertFalse((d / "새 강의" / "dist").exists())
        finally:
            shutil.rmtree(d)

    def test_refuses_to_overwrite_existing_slides(self):
        d = Path(tempfile.mkdtemp())
        try:
            (d / "slides.md").write_text("내 강의안", encoding="utf-8")
            r = run([str(ROOT / "new_deck.py"), str(d)], ROOT)
            self.assertEqual(r.returncode, 1)
            self.assertEqual((d / "slides.md").read_text(encoding="utf-8"), "내 강의안")
            self.assertFalse((d / "build.py").exists())
        finally:
            shutil.rmtree(d)


class CheckOnWindowsTest(unittest.TestCase):
    def test_windows_skips_with_one_line(self):
        sys.path.insert(0, str(TPL))
        import check
        with mock.patch.object(check.os, "name", "nt"), mock.patch.object(check, "build") as b, \
                mock.patch("sys.stderr") as err:
            self.assertEqual(check.main([]), 2)
        b.assert_not_called()
        self.assertIn("윈도우", "".join(str(c.args[0]) for c in err.write.call_args_list))

    def test_chrome_that_cannot_start_skips(self):
        # ChatGPT 샌드박스처럼 Chrome 파일은 있는데 실행이 안 되면 실패(1)가 아니라 건너뜀(2)
        sys.path.insert(0, str(TPL))
        import check
        with mock.patch.object(check.os, "name", "posix"), mock.patch.object(check, "CHROME", __file__), \
                mock.patch.object(check, "Browser", side_effect=RuntimeError("Chrome 이 응답 없이 닫혔습니다.")), \
                mock.patch.object(check, "build") as b, mock.patch("sys.stderr") as err:
            self.assertEqual(check.main([]), 2)
        b.assert_not_called()
        self.assertIn("건너뜁니다", "".join(str(c.args[0]) for c in err.write.call_args_list))


if __name__ == "__main__":
    unittest.main()
