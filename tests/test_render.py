import html
import os
import re
import sys
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", "template"))
from wb_parse import parse  # noqa: E402
from wb_render import render  # noqa: E402


def read(name):
    with open(os.path.join(HERE, "fixtures", name), encoding="utf-8") as f:
        return f.read()


BASIC, NASTY, NOLAB, TWOLABS = read("basic.md"), read("nasty.md"), read("nolab.md"), read("twolabs.md")
r = render(parse(BASIC))
rn = render(parse(NASTY))
NASTY_COPY = parse(NASTY)["pages"]
NASTY_COPY = next(i["text"] for p in NASTY_COPY if p["t"] == "l" for s in p["steps"] for i in s["items"] if i["k"] == "copy")


class RenderTest(unittest.TestCase):
    def test_seq_shape(self):
        self.assertEqual([(e["t"], e["id"], e["pg"], e["no"]) for e in r["seq"]],
                         [("s", "s1", 1, ""), ("s", "s2", 2, ""), ("s", "s3", 3, ""), ("s", "s4", 4, ""), ("l", "p01", 4, "01")])

    def test_seq_fields(self):
        self.assertEqual([e["n"] for e in r["seq"]], [0, 1, 2, 3, 4])
        self.assertEqual(r["seq"][4]["min"], 12)
        self.assertEqual(r["seq"][4]["title"], "회의록 한 장 요약")

    def test_parts_start_at_section(self):
        self.assertEqual([e["part"] for e in r["seq"]], [0, 1, 1, 1, 1])
        self.assertEqual(r["parts"], [{"label": "시작", "long": ""}, {"label": "파트 1", "long": "줄이는 기본기"}])

    def test_section_first_deck(self):
        x = render(parse("<!-- section -->\n# 가\n\n---\n\n## 나\n"))
        self.assertEqual([e["part"] for e in x["seq"]], [0, 0])
        self.assertEqual(x["parts"], [{"label": "파트 1", "long": "가"}])
        self.assertIn('class="s-num">01<', x["slides_html"])

    def test_no_section_one_part(self):
        x = render(parse(NOLAB))
        self.assertEqual(x["parts"], [{"label": "시작", "long": ""}])
        self.assertEqual([e["part"] for e in x["seq"]], [0, 0, 0])

    def test_second_section_label_and_num(self):
        x = render(parse("## 앞\n\n---\n\n<!-- section -->\n# 가\n\n---\n\n<!-- section -->\n# 나\n"))
        self.assertEqual([e["part"] for e in x["seq"]], [0, 1, 2])
        self.assertEqual([q["label"] for q in x["parts"]], ["시작", "파트 1", "파트 2"])
        self.assertIn('class="s-num">02<', x["slides_html"])

    def test_part_is_valid_index_for_all_fixtures(self):
        for name in ("basic.md", "nasty.md", "nolab.md", "twolabs.md"):
            x = render(parse(read(name)))
            self.assertTrue(all(0 <= e["part"] < len(x["parts"]) for e in x["seq"]), name)

    def test_lab_strip_filled(self):
        self.assertRegex(r["slides_html"], r'(?s)class="c-strip".*실습 01.*12분')

    def test_section_and_title_dark_and_num(self):
        self.assertRegex(r["slides_html"], r'class="slide dk"')
        self.assertRegex(r["slides_html"], r'class="s-num">01<')
        self.assertIn('id="s1"', r["slides_html"])
        self.assertIn('data-n="0" hidden', r["slides_html"])

    def test_footer_has_title_and_page(self):
        self.assertIn('<span class="s-pg">3</span>', r["slides_html"])
        self.assertIn("회의록 요약, AI로 5분 만에", r["slides_html"])

    def test_inline_format_and_escape(self):
        self.assertIn("<b>5분</b>", r["slides_html"])
        self.assertIn("<code>맡길 것</code>", r["slides_html"])
        self.assertNotIn("<script", rn["slides_html"] + rn["labs_html"])

    def test_copy_text_roundtrip(self):
        m = re.search(r'class="blk copy"[^>]*data-text="([^"]*)"', rn["labs_html"])
        self.assertEqual(html.unescape(m.group(1)), NASTY_COPY)

    def test_no_raw_script_close(self):
        self.assertNotIn("</script>", rn["labs_html"])

    def test_placeholder_marked(self):
        x = render(parse("<!-- lab -->\n# t\n\n```copy\n안녕 {기관명} 님\n```\n"))
        self.assertIn('<mark class="ph">{기관명}</mark>', x["labs_html"])

    def test_type_block_has_no_copy_button(self):
        blk = re.search(r'<div class="blk type".*?</div>\s*</div>', r["labs_html"], re.S).group(0)
        self.assertNotIn("btn-copy", blk)
        self.assertIn("btn-typed", blk)

    def test_block_index_labels_and_progress(self):
        self.assertIn('data-i="0"', r["labs_html"])
        self.assertIn('data-i="1"', r["labs_html"])
        self.assertIn("A · 복사", r["labs_html"])
        self.assertIn("B · 직접 입력", r["labs_html"])
        self.assertIn('<b class="prog-n">0 / 4</b>', r["labs_html"])  # 블록 2 + 체크 2
        self.assertIn('data-c="1"', r["labs_html"])

    def test_lab_header_and_layout(self):
        h = r["labs_html"]
        for s in ('class="lab-no">실습 01<', "권장 12분", "교안 4쪽 다음", 'class="lab-ti">회의록 한 장 요약<',
                  '<div class="lab-main">', '<aside class="lab-side">', 'class="timer" data-min="12"',
                  'class="btn-done"', 'data-file="수요조사_예시.csv"', "①", 'id="p01"'):
            self.assertIn(s, h)
        self.assertEqual(r["files"], ["수요조사_예시.csv"])

    def test_file_button_where_written(self):
        md = "<!-- lab 5분 -->\n# 실\n목표: a\n결과물: b\n\n## 하나\n\n@file a.csv\n\n## 둘\n\n- [ ] 확인\n"
        h = render(parse(md))["labs_html"]
        self.assertEqual(h.count('class="btn-file"'), 1)
        self.assertLess(h.index('data-file="a.csv"'), h.index(">둘<"))  # 적은 단계 안에, 다음 단계보다 앞

    def test_no_time_no_timer(self):
        x = render(parse(TWOLABS))
        first = x["labs_html"].split("</section>")[0]
        self.assertNotIn("lab-min", first)
        self.assertNotIn('class="timer"', first)
        self.assertIn('class="timer"', x["labs_html"])

    def test_images_collected(self):
        x = render(parse("## a\n\n![그림](assets/x.png \"캡션\")\n\n---\n\n## b\n\n![](assets/x.png)\n"))
        self.assertEqual(x["images"], ["assets/x.png"])
        self.assertIn('<figure class="c-img"><img src="assets/x.png" alt="그림"><figcaption>캡션</figcaption></figure>', x["slides_html"])

    def test_org_on_first_title_only(self):
        md = "<!-- workbook\nid: a\norg: 가상교육청 · 2026.12.03\n-->\n\n<!-- title -->\n# 가\n\n---\n\n<!-- title -->\n# 나\n\n---\n\n<!-- section -->\n# 다\n\n---\n\n## 라\n"
        secs = render(parse(md))["slides_html"].split("</section>")
        self.assertEqual(secs[0].count('class="s-org"'), 1)
        self.assertIn('<p class="s-org">가상교육청 · 2026.12.03</p><div class="s-ft">', secs[0])
        self.assertEqual("".join(secs[1:]).count("s-org"), 0)

    def test_org_empty_none(self):
        self.assertNotIn("s-org", render(parse("<!-- title -->\n# 가\n"))["slides_html"])

    def test_org_escaped(self):
        x = render(parse('<!-- workbook\nid: a\norg: <b>&"\n-->\n\n<!-- title -->\n# 가\n'))
        self.assertIn('<p class="s-org">&lt;b&gt;&amp;&quot;</p>', x["slides_html"])

    def test_no_labs(self):
        x = render(parse(NOLAB))
        self.assertEqual(x["labs_html"], "")
        self.assertEqual(len(x["seq"]), 3)

    def test_two_labs_in_a_row(self):
        x = render(parse(TWOLABS))
        self.assertEqual([e["no"] for e in x["seq"] if e["t"] == "l"], ["01", "02"])
        self.assertEqual([e["pg"] for e in x["seq"] if e["t"] == "l"], [1, 1])

    def test_lab_strip_without_following_lab_is_dropped(self):
        self.assertNotIn("c-strip", render(parse(NOLAB + "\n@lab\n"))["slides_html"])


if __name__ == "__main__":
    unittest.main()
