#!/usr/bin/env python3
"""slides.md 자동 점검: lint(folder) -> [{"level","page","msg"}]. 표준 라이브러리만 쓴다.

저자가 쓴 마크다운의 실수를 강의 전에 찾는다. 잘못된 입력에도 예외를 내지 않고 아무것도 출력하지 않는다.
"""
import re, sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from wb_parse import parse, parse_meta, read_md, split_pages, cut_notes, LAB_MARK, KIND_MARK  # noqa: E402

NUM_UNIT = re.compile(r"\d[\d,.]*\s*(%|명|원|배|건|억|만)")
ERR, WARN = "오류", "경고"
LAB_MD = re.compile(r"^(\^\s|>\s?|\s*[-*+]\s|\s*\d+\.\s|\s*\||#{3,}\s|@(src|lab)\b|:::|\+\+\+\s*$)")  # 실습 장에서는 해석하지 않아 글자 그대로 보이는 문법
LAB_OK = "실습 장에는 #, ##, 목표:, 결과물:, 문단, ```copy·```type 블록, - [ ] 확인, 이미지, @file 만 씁니다"
INK = "0B0B0F"  # 강조색 위에 올라가는 글자색(styles.css 의 --ink)


def inside(base, rel):
    """rel이 base 안의 경로인가(절대 경로·..로 나가면 False). build.safe_read와 같은 규칙(build는 종료해서 재사용 못 함)."""
    if Path(rel).is_absolute():
        return None
    p = (base / rel).resolve()
    return p if (p == base or base in p.parents) else None


def visible_text(blocks):
    """본문 장에서 사람이 읽는 글(코드·프롬프트 제외)."""
    out = []
    for b in blocks:
        k = b["k"]
        if k == "p" or k == "call":
            out.append(b["text"])
        elif k == "ul":
            out += b["items"]
        elif k == "table":
            out += [c for row in b["rows"] for c in row]
        elif k == "cards":
            out += [c[f] for c in b["cards"] for f in ("label", "title", "body")]
        elif k == "flow":
            out += b["steps"]
        elif k == "row":
            for col in b["cols"]:
                out.append(visible_text(col))
    return "\n".join(x for x in out if x)


def walk(blocks):
    for b in blocks:
        if b["k"] == "row":
            for col in b["cols"]:
                yield from walk(col)
        else:
            yield b


def raw_pages(md):
    """(장 번호, 원래 줄들, 노트를 뺀 줄들). parse와 같은 방식으로 장을 센다."""
    _, body = parse_meta(md.replace("\r\n", "\n"), [])
    n = 0
    for chunk in split_pages(body.split("\n")):
        kept = cut_notes(chunk)
        if not any(x.strip() for x in kept):
            continue
        n += 1
        yield n, chunk, kept


def note_pages(md):
    """원문에서 `???` 노트가 있는 장 번호들."""
    return [n for n, chunk, kept in raw_pages(md) if len(kept) < len(chunk)]


def bad_marks(md):
    """첫 줄이 <!-- 로 시작하는데 아는 표시가 아닌 장: [(장 번호, 그 줄)]. 오타 난 실습 표시는 교안 장이 되어 글자로 보인다."""
    out = []
    for n, _, kept in raw_pages(md):
        first = next(x.strip() for x in kept if x.strip())
        if first.startswith("<!--") and not (LAB_MARK.match(first) or KIND_MARK.match(first)):
            out.append((n, first))
    return out


def luminance(rrggbb):
    """WCAG 상대 휘도."""
    def ch(v):
        v /= 255
        return v / 12.92 if v <= 0.03928 else ((v + 0.055) / 1.055) ** 2.4
    r, g, b = (ch(int(rrggbb[i:i + 2], 16)) for i in (0, 2, 4))
    return 0.2126 * r + 0.7152 * g + 0.0722 * b


def contrast(a, b):
    la, lb = sorted((luminance(a), luminance(b)), reverse=True)
    return (la + 0.05) / (lb + 0.05)


def lint(folder, md=None):
    folder = Path(folder).resolve()
    md_path = Path(md) if md else folder / "slides.md"
    res = []
    add = lambda level, page, msg: res.append({"level": level, "page": page, "msg": msg})
    try:
        text = read_md(md_path)
    except OSError:
        add(ERR, 0, "%s 파일을 읽을 수 없습니다. 파일이 있는지 확인하세요." % md_path.name)
        return res
    except ValueError as e:
        add(ERR, 0, str(e))
        return res
    deck = parse(text)
    pages = deck["pages"]

    for w in deck["warnings"]:  # 해석기가 알려 준 것은 모두 오류로 올린다
        add(ERR, w["page"], w["msg"])
    for n in note_pages(text):
        add(WARN, n, "노트(???)는 만들어진 페이지에 들어가지 않습니다.")
    for n, line in bad_marks(text):
        add(ERR, n, "'%s' 는 알 수 없는 표시라 교안 장이 되고 글자 그대로 보입니다. 실습 장은 <!-- lab 10분 --> 처럼 "
                    "소문자 lab, 콜론 없이, 분은 정수로 씁니다(그 밖에 <!-- title -->, <!-- section -->)." % line)

    accent = deck["meta"].get("accent", "")
    if accent and not re.fullmatch(r"#[0-9a-fA-F]{3,8}", accent):
        add(WARN, 0, "accent '%s' 는 색값이 아니라 쓰이지 않습니다. #RRGGBB 꼴로 쓰고 뒤에 설명을 붙이지 않습니다(예: accent: #F5C542)." % accent)
    elif accent and not re.fullmatch(r"#[0-9a-fA-F]{6}", accent):
        add(WARN, 0, "accent %s 는 대비를 검사하지 못합니다. #RRGGBB 여섯 자리로 쓰세요." % accent)
    elif accent and contrast(accent[1:], INK) < 4.5:
        add(WARN, 0, "accent %s 가 너무 어두워 그 위의 검은 글자(버튼·단계 번호)가 잘 안 보입니다(대비 %.1f, 4.5 이상 필요). "
                     "밝은 색을 쓰세요." % (accent, contrast(accent[1:], INK)))

    labs = [i for i, p in enumerate(pages) if p["t"] == "l"]
    if not labs:
        add(WARN, 0, "실습이 하나도 없습니다. 실습 장(<!-- lab -->)을 넣었는지 확인하세요.")

    def check_file(page, base, rel, what):
        if inside(base, rel) is None:
            add(ERR, page, "%s '%s' 파일 경로가 폴더 밖을 가리켜 쓸 수 없습니다." % (what, rel))
        elif not inside(base, rel).is_file():
            add(ERR, page, "%s '%s' 파일이 없습니다." % (what, rel))

    for i, p in enumerate(pages):
        n = i + 1
        if p["t"] == "s":
            body = p["kind"] == "body"
            if not p["title"]:
                add(WARN if body else ERR, n, "장에 제목(# 제목)이 없습니다.")
            if not p["src"] and NUM_UNIT.search(visible_text(p["blocks"]) + "\n" + p["title"]):
                add(WARN, n, "숫자 뒤에 단위가 붙은 글이 있는데 출처(@src)가 없습니다.")
            blocks = list(walk(p["blocks"]))
            if body:
                for b in blocks:
                    if (b["k"] == "ul" and len(b["items"]) >= 6) or (b["k"] == "table" and len(b["rows"]) >= 8) \
                            or (b["k"] == "cards" and len(b["cards"]) > 4) or (b["k"] == "flow" and len(b["steps"]) > 5):
                        add(WARN, n, "한 장에 들어간 내용이 많습니다(목록 6개·표 8행·카드 4개·단계 5개 기준). 장을 나누세요.")
            if p["lab_strip"] and not any(j > i for j in labs):
                add(WARN, n, "@lab이 있는데 뒤에 실습 장이 없어 안내 띠가 비어 있습니다.")
            for b in blocks:
                if b["k"] == "img":
                    check_file(n, folder, b["src"], "이미지")
        else:
            if not p["goal"]:
                add(ERR, n, "실습 장에 목표(목표: …)가 없습니다.")
            if not p["output"]:
                add(ERR, n, "실습 장에 결과물(결과물: …)이 없습니다.")
            items = [it for s in p["steps"] for it in s["items"]]
            if not any(it["k"] in ("copy", "type") for it in items):
                add(ERR, n, "실습 장에 복사·직접 입력 블록(프롬프트)이 하나도 없습니다.")
            if p["min"] == 0:
                add(WARN, n, "실습에 권장 시간이 없습니다(<!-- lab 12분 -->).")
            for f in p["files"]:
                check_file(n, folder / "files", f, "내려받기 파일")
                path = inside(folder / "files", f)
                if f.lower().endswith(".csv") and path and path.is_file():
                    try:
                        path.read_bytes().decode("utf-8")
                    except UnicodeDecodeError:
                        add(WARN, n, "내려받기 파일 '%s' 가 UTF-8이 아닙니다. 맥·구글 시트 등에서 한글이 깨질 수 있으니 "
                                     "UTF-8로 저장하세요." % f)
            for it in items:
                if it["k"] == "img":
                    check_file(n, folder, it["src"], "이미지")
                elif it["k"] == "text" and LAB_MD.match(it["text"]):
                    add(ERR, n, "실습 장에서는 이 줄이 해석되지 않고 글자 그대로 보입니다: '%s'. %s."
                        % (it["text"].split("\n")[0].strip(), LAB_OK))

    res.sort(key=lambda r: (r["page"], r["level"] != ERR))  # 정렬은 안정적이라 같은 장·수준은 발견 순
    return res


def main(argv):
    md, a = None, list(argv)
    while a:
        x = a.pop(0)
        if x == "--md" and a:
            md = a.pop(0)
        else:
            print("사용법: python3 lint.py [--md 파일.md]", file=sys.stderr)
            return 2
    res = lint(HERE, md=md)
    for r in res:
        print("[%s] %s: %s" % (r["level"], "%d장" % r["page"] if r["page"] else "전체", r["msg"]))
    e = sum(1 for r in res if r["level"] == ERR)
    print("오류 %d건, 경고 %d건" % (e, len(res) - e) if res else "문제 없음")
    return 1 if e else 0


if __name__ == "__main__":
    if hasattr(sys.stdout, "reconfigure"):
        for s in (sys.stdout, sys.stderr):  # 화면은 그대로(못 찍는 글자는 ?), 파이프·파일은 UTF-8: 에이전트가 UTF-8 로 읽는다
            s.reconfigure(errors="replace", **({} if s.isatty() else {"encoding": "utf-8"}))
    sys.exit(main(sys.argv[1:]))
