import json
import os
import sys
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", "template"))
from wb_parse import parse  # noqa: E402


def read(name):
    with open(os.path.join(HERE, "fixtures", name), encoding="utf-8") as f:
        return f.read()


BASIC = read("basic.md")
NASTY = read("nasty.md")
d = parse(BASIC)
n = parse(NASTY)


class ParseTest(unittest.TestCase):
    def test_meta(self):
        self.assertEqual(d["meta"]["id"], "basic-01")
        self.assertEqual(d["meta"]["title"], "회의록 요약, AI로 5분 만에")
        self.assertEqual(d["meta"]["org"], "예시기관 · 2026.12.03")
        self.assertEqual(d["meta"]["accent"], "#F5C542")
        self.assertEqual(d["warnings"], [])

    def test_page_kinds(self):
        self.assertEqual(
            [(p["t"], p.get("kind")) for p in d["pages"]],
            [("s", "title"), ("s", "section"), ("s", "body"), ("s", "body"), ("l", None)])

    def test_title_and_kicker(self):
        p = d["pages"][0]
        self.assertEqual((p["kicker"], p["title"]), ("오늘의 강의", "회의록 요약, AI로 5분 만에"))
        self.assertEqual(p["blocks"][0], {"k": "p", "text": "긴 회의록을 한 장으로 줄이는 법"})

    def test_table_and_call(self):
        p = d["pages"][2]
        self.assertEqual([b["k"] for b in p["blocks"]], ["table", "call"])
        self.assertEqual(p["blocks"][0]["rows"][0], ["방식", "걸리는 시간"])
        self.assertEqual(p["blocks"][0]["rows"][2], ["AI 요약", "**5분**"])  # 굵게는 원문 그대로
        self.assertEqual(p["src"], "예시 자료, 2026")

    def test_cards(self):
        c = d["pages"][3]["blocks"][0]
        self.assertEqual(c["k"], "cards")
        self.assertEqual(c["cards"][0], {"label": "하나", "title": "결정사항", "body": "무엇을 정했나"})
        self.assertEqual(len(c["cards"]), 2)

    def test_lab_strip_flag(self):
        self.assertTrue(d["pages"][3]["lab_strip"])
        self.assertFalse(d["pages"][2]["lab_strip"])

    def test_lab_fields(self):
        lab = d["pages"][4]
        self.assertEqual((lab["min"], lab["goal"] != "", lab["files"]), (12, True, ["수요조사_예시.csv"]))
        self.assertEqual([i["k"] for s in lab["steps"] for i in s["items"]].count("check"), 2)
        self.assertEqual([s["title"] for s in lab["steps"]], ["", "회의록 붙여 넣기", "내 말로 바꾸기"])  # 첫 ## 앞 @file 은 제목 없는 첫 단계
        self.assertEqual(lab["title"], "회의록 한 장 요약")
        kinds = [i["k"] for s in lab["steps"] for i in s["items"]]
        self.assertEqual(kinds, ["file", "text", "copy", "type", "check", "check"])

    def test_nasty_text_survives(self):
        t = [i for s in n["pages"][-1]["steps"] for i in s["items"] if i["k"] == "copy"][0]["text"]
        self.assertIn("</script>", t)
        self.assertIn("```", t)
        self.assertIn("<b>&amp;", t)
        self.assertIn("\n---\n", t)  # 펜스 안의 --- 는 장 구분이 아니다
        self.assertTrue(any(len(line) >= 250 for line in t.split("\n")))
        self.assertEqual(len(n["pages"]), 1)
        self.assertFalse(t.endswith("\n"))

    def test_tilde_fence_with_shorter_inner(self):
        items = [i for s in n["pages"][-1]["steps"] for i in s["items"] if i["k"] == "type"]
        self.assertEqual(items[0]["text"], "~~~ 세 개짜리 물결은 닫는 줄이 아니다")

    def test_notes_dropped(self):
        self.assertNotIn("이렇게 말하세요", json.dumps(d, ensure_ascii=False))
        self.assertEqual(d["warnings"], [])  # ??? 는 경고 없이 버린다

    def test_unsupported_warned(self):
        w = parse(BASIC + "\n\n---\n\n## x\n\n:: 90%\n\n::: bars\na | 1\n:::\n")["warnings"]
        self.assertEqual(len(w), 2)
        self.assertTrue(all("지원하지" in x["msg"] for x in w))
        self.assertTrue(all(x["page"] == 6 for x in w))

    def test_more_unsupported(self):
        md = "<!-- workbook\nid: a\n-->\n\n<!-- center -->\n\n## t\n\nbg: #000\naccent: red\n\n@img 그림\n"
        w = parse(md)["warnings"]
        self.assertEqual(len(w), 4)

    def test_missing_id_warned(self):
        self.assertTrue(any("id" in w["msg"] for w in parse("# 제목만")["warnings"]))

    def test_slide_code_and_row_and_flow(self):
        md = ("<!-- workbook\nid: a\n-->\n\n## 제목\n\n::: flow\n받기 → 줄이기 -> 확인\n:::\n\n"
              "```\n코드 <b>\n```\n\n+++\n\n![설명](assets/x.png \"캡션\")\n")
        p = parse(md)["pages"][0]
        self.assertEqual(p["blocks"][0]["k"], "row")
        cols = p["blocks"][0]["cols"]
        self.assertEqual(cols[0][0], {"k": "flow", "steps": ["받기", "줄이기", "확인"]})
        self.assertEqual(cols[0][1]["k"], "code")
        self.assertEqual(cols[0][1]["text"], "코드 <b>")
        self.assertEqual(cols[1][0], {"k": "img", "src": "assets/x.png", "alt": "설명", "cap": "캡션"})

    def test_lab_without_minutes_and_untagged_fence(self):
        md = ("<!-- workbook\nid: a\n-->\n\n<!-- lab -->\n\n# 실습\n\n앞글\n\n## 단계\n\n```\n그냥 펜스\n```\n")
        lab = parse(md)["pages"][0]
        self.assertEqual(lab["min"], 0)
        self.assertEqual(lab["steps"][1]["items"], [{"k": "copy", "text": "그냥 펜스"}])

    def test_lab_implicit_first_step(self):
        md = "<!-- workbook\nid: a\n-->\n\n<!-- lab 5분 -->\n\n# 실습\n\n앞글\n\n## 단계\n\n- [ ] 확인\n"
        lab = parse(md)["pages"][0]
        self.assertEqual([s["title"] for s in lab["steps"]], ["", "단계"])
        self.assertEqual(lab["min"], 5)

    HEAD = "<!-- workbook\nid: a\n-->\n\n"

    def titles(self, r):
        return [p["title"] for p in r["pages"]]

    def unclosed(self, r):
        return [w["page"] for w in r["warnings"] if "닫히지" in w["msg"]]

    def test_unclosed_fence_keeps_later_pages(self):
        md = self.HEAD + "## 하나\n\n---\n\n## 둘\n\n```\n닫지 않음\n\n---\n\n## 셋\n\n---\n\n## 넷\n"
        r = parse(md)
        self.assertEqual(self.titles(r), ["하나", "둘", "셋", "넷"])
        self.assertEqual(self.unclosed(r), [2])
        self.assertEqual(r["pages"][1]["blocks"][0], {"k": "code", "text": "닫지 않음\n"})

    def test_probe_g_unclosed_then_normal_fence(self):
        md = self.HEAD + "## 하나\n\n```\nx\n\n---\n\n## 둘\n\n```py\ncode\n```\n\n---\n\n## 셋\n\n---\n\n## 넷\n"
        r = parse(md)
        self.assertEqual(self.titles(r), ["하나", "둘", "셋", "넷"])
        self.assertEqual(self.unclosed(r), [1])
        self.assertEqual(r["pages"][1]["blocks"], [{"k": "code", "text": "code"}])

    def test_probe_e_two_unclosed_fences(self):
        md = self.HEAD + "## 하나\n\n```\nx\n\n---\n\n## 둘\n\n```\ny\n\n---\n\n## 셋\n"
        r = parse(md)
        self.assertEqual(self.titles(r), ["하나", "둘", "셋"])
        self.assertEqual(self.unclosed(r), [1, 2])

    def test_three_char_fence_with_separator_is_split_and_warned(self):
        md = self.HEAD + "## 하나\n\n```\n위\n\n---\n\n아래\n```\n"
        r = parse(md)
        self.assertEqual(self.unclosed(r), [1, 2])  # 둘째 장의 남은 닫는 ```가 새 펜스로 읽혀 한 번 더 경고
        self.assertTrue(any("````" in w["msg"] for w in r["warnings"]))

    def test_dash_line_inside_three_char_fence_not_surrounded_stays_text(self):
        r = parse(self.HEAD + "## 하나\n\n```\n위\n---\n아래\n```\n")
        self.assertEqual(len(r["pages"]), 1)
        self.assertEqual(r["pages"][0]["blocks"][0]["text"], "위\n---\n아래")
        self.assertEqual(r["warnings"], [])

    def test_four_char_fence_may_contain_separator(self):
        r = parse(self.HEAD + "## 하나\n\n````\n위\n\n---\n\n아래\n````\n")
        self.assertEqual(len(r["pages"]), 1)
        self.assertEqual(r["pages"][0]["blocks"][0]["text"], "위\n\n---\n\n아래")
        self.assertEqual(r["warnings"], [])

    def test_four_char_fence_never_closed_warns(self):
        r = parse(self.HEAD + "## 하나\n\n````\n위\n\n---\n\n아래\n")
        self.assertEqual(self.unclosed(r), [1])
        self.assertEqual(len(r["pages"]), 1)

    def test_unbalanced_fence_in_note_keeps_later_pages(self):
        md = "<!-- workbook\nid: a\n-->\n\n## 하나\n\n??? \n비밀메모\n```\n\n---\n\n## 둘\n"
        r = parse(md)
        self.assertEqual([p["title"] for p in r["pages"]], ["하나", "둘"])
        self.assertNotIn("비밀메모", json.dumps(r, ensure_ascii=False))

    def test_closed_fence_with_separator_is_one_page(self):
        self.assertEqual(len(n["pages"]), 1)  # nasty.md: 닫힌 펜스 안의 ---
        self.assertEqual(n["warnings"], [])

    def test_empty_input(self):
        r = parse("")
        self.assertEqual(r["pages"], [])


if __name__ == "__main__":
    unittest.main()
