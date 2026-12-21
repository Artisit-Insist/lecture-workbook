"""slides.md 해석기: parse(md) -> {"meta", "pages", "warnings"}. 표준 라이브러리만 쓴다.

글자 안의 **굵게**, `코드`는 해석하지 않고 원문 그대로 둔다(그리는 쪽이 처리).
"""
import re

FENCE_OPEN = re.compile(r"^(`{3,}|~{3,})\s*(\S*)\s*$")
HEADER = re.compile(r"\A\s*<!--\s*workbook\b(.*?)-->", re.S)
LAB_MARK = re.compile(r"^<!--\s*lab(?:\s+(\d+)\s*분?)?\s*-->\s*$")
KIND_MARK = re.compile(r"^<!--\s*(title|section|center)\s*-->\s*$")
IMG = re.compile(r'^!\[([^\]]*)\]\(([^)\s]+)(?:\s+"([^"]*)")?\)\s*$')
TABLE_ROW = re.compile(r"^\s*\|.*\|\s*$")
TABLE_SEP = re.compile(r"^\s*\|[-:\s|]+\|\s*$")
LIST_ITEM = re.compile(r"^\s*[-*]\s+(.*)$")
CHECK = re.compile(r"^\s*-\s+\[ \]\s+(.*)$")
STAT = re.compile(r"^::\s+\S")
BLOCK_START = re.compile(r"^(#{1,6}\s|>\s?|\s*[-*]\s|\s*\d+\.\s|`{3,}|~{3,}|\s*\||::|\^\s|@\w+|\+\+\+\s*$|\?\?\?)")


def read_md(path):
    """slides.md 를 글자로 읽는다. UTF-8 이 기본이고, 윈도우 도구가 흔히 만드는 BOM 붙은 UTF-8·UTF-16·CP949 도 받는다.

    어느 것으로도 못 읽으면 ValueError(사람이 읽을 한 줄).
    """
    with open(path, "rb") as f:
        raw = f.read()
    for enc in (("utf-16",) if raw[:2] in (b"\xff\xfe", b"\xfe\xff") else ("utf-8-sig", "cp949")):
        try:
            return raw.decode(enc)
        except UnicodeDecodeError:
            pass
    raise ValueError("%s 파일의 글자 인코딩을 알 수 없습니다. UTF-8 로 다시 저장하세요." % getattr(path, "name", path))


def fence_close(line, ch, n):
    """닫는 펜스 줄인가: 같은 글자 n개 이상이고 그 외 글자가 없다."""
    s = line.strip()
    return len(s) >= n and s == ch * len(s)


def split_pages(lines):
    """펜스 밖의 단독 `---` 줄로 장을 나눈다.

    펜스를 3글자로 연 경우 안에서 빈 줄·`---`·빈 줄을 만나면 펜스와 장이 거기서 끝난다
    (닫히지 않은 펜스, parse가 경고). 4글자 이상으로 연 펜스는 닫는 줄까지 구분 줄을 품을 수 있다.
    """
    sep = re.compile(r"^---+\s*$")
    blank = lambda i: i < 0 or i >= len(lines) or not lines[i].strip()
    pages, cur, fence = [], [], None
    for idx, ln in enumerate(lines):
        if fence:
            if fence_close(ln, *fence):
                fence = None
            elif fence[1] == 3 and sep.match(ln) and blank(idx - 1) and blank(idx + 1):
                fence = None
                pages.append(cur)
                cur = []
                continue
            cur.append(ln)
            continue
        m = FENCE_OPEN.match(ln)
        if m:
            fence = (m.group(1)[0], len(m.group(1)))
        elif sep.match(ln):
            pages.append(cur)
            cur = []
            continue
        cur.append(ln)
    pages.append(cur)
    return pages


def has_unclosed_fence(lines):
    fence = None
    for ln in lines:
        if fence:
            if fence_close(ln, *fence):
                fence = None
        else:
            m = FENCE_OPEN.match(ln)
            if m:
                fence = (m.group(1)[0], len(m.group(1)))
    return fence is not None


def cut_notes(lines):
    """펜스 밖의 `???` 줄부터 끝까지 버린다. 경고는 올리지 않는다."""
    fence = None
    for i, ln in enumerate(lines):
        if fence:
            if fence_close(ln, *fence):
                fence = None
        else:
            m = FENCE_OPEN.match(ln)
            if m:
                fence = (m.group(1)[0], len(m.group(1)))
            elif ln.startswith("???"):
                return lines[:i]
    return lines


def read_fence(lines, i):
    """lines[i]가 여는 펜스. (태그, 본문, 다음 줄 번호). 닫는 줄이 없으면 끝까지."""
    m = FENCE_OPEN.match(lines[i])
    ch, n, tag = m.group(1)[0], len(m.group(1)), m.group(2)
    buf, i = [], i + 1
    while i < len(lines) and not fence_close(lines[i], ch, n):
        buf.append(lines[i])
        i += 1
    return tag, "\n".join(buf), i + 1


def read_until_close(lines, i):
    """`:::` 블록 안쪽 줄들과 다음 줄 번호."""
    buf = []
    while i < len(lines) and lines[i].strip() != ":::":
        buf.append(lines[i])
        i += 1
    return buf, i + 1


def table_cells(r):
    return [c.strip() for c in re.sub(r"^\s*\||\|\s*$", "", r).split("|")]


class Warn:
    def __init__(self, out, page):
        self.out, self.page = out, page

    def __call__(self, msg):
        self.out.append({"page": self.page, "msg": msg})

    def line(self, ln):
        """한 줄이 lecture-deck 전용 문법이면 경고하고 True."""
        if STAT.match(ln):
            self(":: 큰숫자는 지원하지 않는 문법이라 건너뜁니다: " + ln.strip())
        elif re.match(r"^@img\b", ln):
            self("@img는 지원하지 않는 문법이라 건너뜁니다: " + ln.strip())
        elif re.match(r"^(bg|accent):", ln):
            self("장 단위 " + ln.split(":")[0] + "는 지원하지 않는 문법이라 건너뜁니다")
        else:
            return False
        return True


def parse_cards(buf):
    cards = []
    for chunk in re.split(r"(?m)^\+\+\+\s*$", "\n".join(buf)):
        c = {"label": "", "title": "", "body": ""}
        body = []
        for ln in chunk.strip().split("\n"):
            m = re.match(r"^###\s+(.*)$", ln)
            t = re.match(r"^\*\*(.+)\*\*\s*$", ln)
            if m and not c["label"]:
                c["label"] = m.group(1).strip()
            elif t and not c["title"]:
                c["title"] = t.group(1).strip()
            else:
                body.append(ln)
        c["body"] = "\n".join(body).strip()
        cards.append(c)
    return cards


def parse_slide(lines, kind, warn):
    page = {"t": "s", "kind": kind, "kicker": "", "title": "", "blocks": [], "src": "", "lab_strip": False}
    blocks, cols, i = [], None, 0
    while i < len(lines):
        ln = lines[i]
        if not ln.strip():
            i += 1
            continue
        if FENCE_OPEN.match(ln):
            tag, text, i = read_fence(lines, i)
            blocks.append({"k": "code", "text": text})
            continue
        m = re.match(r"^:::\s*(\w+)\s*$", ln)
        if m:
            name = m.group(1).lower()
            buf, i = read_until_close(lines, i + 1)
            if name == "cards":
                blocks.append({"k": "cards", "cards": parse_cards(buf)})
            elif name == "flow":
                steps = [s.strip() for s in re.split(r"→|->", " ".join(buf)) if s.strip()]
                blocks.append({"k": "flow", "steps": steps})
            else:
                warn("::: " + name + "는 지원하지 않는 문법이라 건너뜁니다")
            continue
        if ln.strip() == "+++":
            cols = (cols or []) + [blocks]
            blocks = []
            i += 1
            continue
        if ln.strip() == "@lab":
            page["lab_strip"] = True
            i += 1
            continue
        m = re.match(r"^@src\s+(.+)$", ln)
        if m:
            page["src"] = m.group(1).strip()
            i += 1
            continue
        m = re.match(r"^\^\s+(.+)$", ln)
        if m:
            page["kicker"] = m.group(1).strip()
            i += 1
            continue
        m = re.match(r"^#{1,2}\s+(.*)$", ln)
        if m and not page["title"]:
            page["title"] = m.group(1).strip()
            i += 1
            continue
        if warn.line(ln):
            i += 1
            continue
        if TABLE_ROW.match(ln) and i + 1 < len(lines) and TABLE_SEP.match(lines[i + 1]):
            rows = [table_cells(ln)]
            i += 2
            while i < len(lines) and TABLE_ROW.match(lines[i]):
                rows.append(table_cells(lines[i]))
                i += 1
            blocks.append({"k": "table", "rows": rows})
            continue
        if re.match(r"^>\s?", ln):
            buf = []
            while i < len(lines) and re.match(r"^>\s?", lines[i]):
                buf.append(re.sub(r"^>\s?", "", lines[i]))
                i += 1
            blocks.append({"k": "call", "text": "\n".join(buf)})
            continue
        if LIST_ITEM.match(ln):
            items = []
            while i < len(lines) and LIST_ITEM.match(lines[i]):
                items.append(LIST_ITEM.match(lines[i]).group(1))
                i += 1
            blocks.append({"k": "ul", "items": items})
            continue
        m = IMG.match(ln)
        if m:
            blocks.append({"k": "img", "src": m.group(2), "alt": m.group(1), "cap": m.group(3) or ""})
            i += 1
            continue
        buf = [ln]
        i += 1
        while i < len(lines) and lines[i].strip() and not BLOCK_START.match(lines[i]):
            buf.append(lines[i])
            i += 1
        blocks.append({"k": "p", "text": "\n".join(buf)})
    if cols is not None:
        blocks = [{"k": "row", "cols": cols + [blocks]}]  # shortcut: +++ 는 본문 전체를 열로 나눈다
    page["blocks"] = blocks
    return page


def parse_lab(lines, minutes, warn):
    page = {"t": "l", "title": "", "min": minutes, "goal": "", "output": "", "steps": [], "files": []}
    step, i = None, 0

    def cur():
        nonlocal step
        if step is None:  # 첫 ## 앞의 글이 있을 때만 제목 없는 첫 단계를 만든다
            step = {"title": "", "items": []}
            page["steps"].append(step)
        return step["items"]

    while i < len(lines):
        ln = lines[i]
        if not ln.strip():
            i += 1
            continue
        if FENCE_OPEN.match(ln):
            tag, text, i = read_fence(lines, i)
            cur().append({"k": "type" if tag == "type" else "copy", "text": text})
            continue
        m = re.match(r"^##\s+(.*)$", ln)
        if m:
            step = {"title": m.group(1).strip(), "items": []}
            page["steps"].append(step)
            i += 1
            continue
        m = re.match(r"^#\s+(.*)$", ln)
        if m and not page["title"]:
            page["title"] = m.group(1).strip()
            i += 1
            continue
        m = re.match(r"^(목표|결과물):\s*(.*)$", ln)
        if m:
            page["goal" if m.group(1) == "목표" else "output"] = m.group(2).strip()
            i += 1
            continue
        m = re.match(r"^@file\s+(.+)$", ln)
        if m:
            page["files"].append(m.group(1).strip())
            cur().append({"k": "file", "text": m.group(1).strip()})  # 버튼은 적은 자리에 그린다
            i += 1
            continue
        if warn.line(ln):
            i += 1
            continue
        m = CHECK.match(ln)
        if m:
            cur().append({"k": "check", "text": m.group(1).strip()})
            i += 1
            continue
        m = IMG.match(ln)
        if m:
            cur().append({"k": "img", "text": m.group(1), "src": m.group(2), "cap": m.group(3) or ""})
            i += 1
            continue
        buf = [ln]
        i += 1
        while i < len(lines) and lines[i].strip() and not BLOCK_START.match(lines[i]):
            buf.append(lines[i])
            i += 1
        cur().append({"k": "text", "text": "\n".join(buf)})
    return page


def parse_meta(md, warnings):
    meta = {"title": "", "id": "", "org": "", "accent": ""}
    m = HEADER.match(md)
    if m:
        for ln in m.group(1).split("\n"):
            kv = re.match(r"^\s*(\w+)\s*:\s*(.*?)\s*$", ln)
            if kv and kv.group(1) in meta:
                meta[kv.group(1)] = kv.group(2)
        md = md[m.end():]
    if not meta["id"]:
        warnings.append({"page": 0, "msg": "<!-- workbook --> 머리말에 id가 없습니다. 진도 저장 키로 필요합니다."})
    return meta, md


def parse(md):
    warnings = []
    meta, md = parse_meta(md.replace("\r\n", "\n"), warnings)
    pages = []
    for chunk in split_pages(md.split("\n")):
        lines = cut_notes(chunk)
        while lines and not lines[0].strip():
            lines = lines[1:]
        if not any(x.strip() for x in lines):
            continue
        warn = Warn(warnings, len(pages) + 1)
        if has_unclosed_fence(lines):
            warn("닫히지 않은 코드펜스입니다. 펜스 안에 빈 줄·---·빈 줄을 쓰려면 백틱 네 개(````)로 여세요.")
        kind, minutes = "body", None
        m = LAB_MARK.match(lines[0].strip())
        if m:
            minutes, lines = int(m.group(1) or 0), lines[1:]
        else:
            m = KIND_MARK.match(lines[0].strip())
            if m:
                lines = lines[1:]
                if m.group(1) == "center":
                    warn("<!-- center -->는 지원하지 않는 문법이라 건너뜁니다")
                else:
                    kind = m.group(1)
        if minutes is not None:
            pages.append(parse_lab(lines, minutes, warn))
        else:
            pages.append(parse_slide(lines, kind, warn))
    return {"meta": meta, "pages": pages, "warnings": warnings}
