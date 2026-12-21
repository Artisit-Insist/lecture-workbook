"""SKILL.md 앞머리가 Agent Skills 형식(여러 에이전트 도구 공통)을 지키는가, check.py 가 브라우저 없이 깔끔히 끝나는가."""
import os, re, subprocess, sys, unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SKILL = (ROOT / "SKILL.md").read_text(encoding="utf-8")


def front_matter(text):
    m = re.match(r"\A---\n(.*?)\n---\n", text, re.S)
    assert m, "앞머리(--- … ---)가 없습니다"
    meta, key = {}, None
    for ln in m.group(1).split("\n"):
        kv = re.match(r"^(\w[\w-]*):\s*(.*)$", ln)
        if kv:
            key = kv.group(1)
            meta[key] = "" if kv.group(2) in (">-", ">", "|", "|-") else kv.group(2)
        elif key and ln.startswith(" "):
            meta[key] = (meta[key] + " " + ln.strip()).strip()
    return meta


class SkillMdTest(unittest.TestCase):
    def test_name_and_description(self):
        meta = front_matter(SKILL)
        self.assertRegex(meta.get("name", ""), r"^[a-z0-9]+(-[a-z0-9]+)*$")
        self.assertLessEqual(len(meta["name"]), 64)
        self.assertEqual(meta["name"], "lecture-workbook")  # 내려받은 폴더 이름(…-main)과는 다를 수 있다
        self.assertTrue(meta.get("description"))
        self.assertLessEqual(len(meta["description"]), 1024)
        self.assertIn("실습 통합본", meta["description"])  # 부르는 말이 남아 있다

    def test_no_tool_specific_bits(self):
        for word in ("~/.claude", "황코치", "lecture-deck", "lecture-site", "Bash", "Read 도구"):
            self.assertFalse(word in SKILL, word)


class CheckWithoutBrowserTest(unittest.TestCase):
    def test_missing_chrome_exits_2_with_one_line(self):
        env = dict(os.environ, CHROME=str(ROOT / "없는-브라우저"))
        r = subprocess.run([sys.executable, str(ROOT / "template" / "check.py")], capture_output=True, encoding="utf-8", env=env)
        self.assertEqual(r.returncode, 2)
        self.assertNotIn("Traceback", r.stderr)
        self.assertEqual(len(r.stderr.strip().splitlines()), 1, r.stderr)
        self.assertIn("CHROME", r.stderr)
        self.assertEqual(r.stdout, "")  # 빌드도 하지 않는다


if __name__ == "__main__":
    unittest.main()
