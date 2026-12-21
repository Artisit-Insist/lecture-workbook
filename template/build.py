#!/usr/bin/env python3
"""slides.md -> dist/index.html (파일 하나, 외부 요청 0건). 표준 라이브러리만 쓴다."""
import base64, html, json, mimetypes, re, sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from wb_parse import parse, read_md  # noqa: E402
from wb_render import render  # noqa: E402

LIMIT = 5 * 1024 * 1024
FONTS = [(400, "WorkbookSans-400.woff2"), (700, "WorkbookSans-700.woff2"), (800, "WorkbookSans-800.woff2")]


def fail(msg):
    print(msg, file=sys.stderr)
    sys.exit(1)


def safe_read(folder, rel, what):  # folder: 이 밖으로 나가면 오류
    """폴더 밖(절대 경로, ..)은 읽지 않는다. 없으면 빌드 오류."""
    base = folder.resolve()
    p = (base / rel).resolve() if not Path(rel).is_absolute() else None
    if p is None or (p != base and base not in p.parents):
        fail("빌드 오류: %s '%s' 은(는) 허용된 폴더 밖이라 읽을 수 없습니다." % (what, rel))
    if not p.is_file():
        fail("빌드 오류: %s '%s' 파일이 없습니다." % (what, rel))
    return p.read_bytes()


def is_utf8(raw):
    """UTF-8 CSV 만 내려받을 때 BOM 을 붙인다(엑셀 한글). CP949 등은 그대로 둬야 엑셀이 제대로 읽는다."""
    try:
        raw.decode("utf-8")
        return True
    except UnicodeDecodeError:
        return False


MIME = {".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp",
        ".svg": "image/svg+xml", ".avif": "image/avif", ".csv": "text/csv"}


def mime_of(name):
    # 흔한 것은 여기서 정한다: mimetypes 는 윈도우 레지스트리·파이썬 버전에 따라 답이 달라진다(.csv 가 엑셀, .webp 없음)
    return MIME.get(Path(name).suffix.lower()) or mimetypes.guess_type(name)[0] or "application/octet-stream"


def js_json(obj):
    # <script> 안 JSON: 태그·주석을 열거나 닫을 수 있는 글자를 모두 유효한 JSON 이스케이프로 바꾼다
    t = json.dumps(obj, ensure_ascii=False)
    for ch, esc in (("<", "\\u003c"), (">", "\\u003e"), ("&", "\\u0026"), ("\u2028", "\\u2028"), ("\u2029", "\\u2029")):
        t = t.replace(ch, esc)
    return t


def b64(raw):
    return base64.b64encode(raw).decode("ascii")


def tpl_file(name):
    return (HERE / name).read_text(encoding="utf-8")


def font_css():
    out = []
    for w, f in FONTS:
        raw = (HERE / "fonts" / f).read_bytes()
        out.append('@font-face{font-family:"Workbook Sans";font-weight:%d;font-style:normal;font-display:swap;'
                   'src:url(data:font/woff2;base64,%s) format("woff2")}' % (w, b64(raw)))
    return "\n".join(out)


ICONS = ("copy", "done", "timer")


def vendor_read(rel):
    p = HERE / rel
    if not p.is_file():
        fail("빌드 오류: %s 파일이 없습니다. 스킬의 template 폴더를 통째로 다시 복사하세요." % rel)
    return p.read_bytes()


def icon_svg(name, cls):
    """정지 그림: 아이콘 자리에 먼저 그려 둔다(재생기가 안 떠도 보이게). 화면 읽기에서는 숨긴다."""
    svg = vendor_read("icons/%s.svg" % name).decode("utf-8").strip()
    return svg.replace("<svg ", '<svg class="%s" aria-hidden="true" focusable="false" ' % cls, 1)


def icon_spans(page):
    for k in ICONS:
        body = (icon_svg(k, "ico-s") if k == "timer"
                else icon_svg(k, "ico-s ico-off") + icon_svg(k + "-on", "ico-s ico-on"))
        page = page.replace('<span class="ico" data-icon="%s"></span>' % k, '<span class="ico" data-icon="%s">%s</span>' % (k, body))
    return page


def player_script():
    # 재생기는 최상위에 const 이름을 선언하므로 IIFE 로 감싼 따로 된 script 에 둔다(window.DotLottie 만 밖으로)
    return "<script>(function(){%s\n})();</script>\n" % vendor_read("vendor/dotlottie-player.js").decode("utf-8")


def progress_and_list(seq, parts):
    groups = []
    for i in range(len(parts)):
        ticks = "".join(
            '<button class="tk%s" data-go="%d" title="%s" aria-label="%s"></button>'
            % (" lb" if e["t"] == "l" else "", e["n"], html.escape(e["title"], True), html.escape(e["title"], True))
            for e in seq if e["part"] == i)
        groups.append('<div class="pgrp" data-part="%d">%s</div>' % (i, ticks))
    items = []
    for e in seq:
        name = ("실습 %s · " % e["no"] if e["t"] == "l" else "%d쪽 · " % e["pg"]) + e["title"]
        q = ("실습 %s %s p%s %s" % (e["no"], e["no"], e["no"], e["title"]) if e["t"] == "l"
             else "교안 %d쪽 %d %s" % (e["pg"], e["pg"], e["title"]))
        q = html.escape(q.lower(), True)
        items.append('<li data-q="%s"><button data-go="%d">%s</button></li>' % (q, e["n"], html.escape(name)))
    return "".join(groups), "\n".join(items)


def build(folder, check=False, md=None):
    folder = Path(folder).resolve()
    md_path = Path(md) if md else folder / "slides.md"
    if not md_path.is_file():
        fail("빌드 오류: %s 파일이 없습니다." % md_path)
    try:
        deck = parse(read_md(md_path))
    except ValueError as e:
        fail("빌드 오류: %s" % e)
    r = render(deck)
    meta = deck["meta"]

    slides, labs = r["slides_html"], icon_spans(r["labs_html"])
    for src in r["images"]:
        raw = safe_read(folder, src, "이미지")
        uri = "data:%s;base64,%s" % (mime_of(src), b64(raw))
        for h in ('src="%s"' % html.escape(src, True),):
            slides, labs = slides.replace(h, 'src="%s"' % uri), labs.replace(h, 'src="%s"' % uri)

    files = {}
    for n in r["files"]:
        raw = safe_read(folder / "files", n, "내려받기 파일")
        files[n] = {"mime": mime_of(n), "b64": b64(raw), "bom": n.lower().endswith(".csv") and is_utf8(raw)}
    prog, lst = progress_and_list(r["seq"], r["parts"])

    css = font_css() + "\n" + (folder / "styles.css").read_text(encoding="utf-8")
    if re.fullmatch(r"#[0-9a-fA-F]{3,8}", str(meta.get("accent", ""))):
        css += "\n:root{--mark:%s}" % meta["accent"]
    seq_data = {"id": meta.get("id", ""), "title": meta.get("title", ""), "org": meta.get("org", ""),
                "total": sum(1 for e in r["seq"] if e["t"] == "s"), "seq": r["seq"], "parts": r["parts"]}
    data = "".join('<script type="application/json" id="%s">%s</script>\n' % (i, js_json(o))
                   for i, o in (("wb-seq", seq_data), ("wb-files", files),
                                ("wb-icons", {k: b64(vendor_read("icons/%s.lottie" % k)) for k in ICONS}),
                                ("wb-wasm", b64(vendor_read("vendor/dotlottie-player.wasm")))))
    data += player_script()
    js = (folder / "engine.js").read_text(encoding="utf-8") + "\n" + (folder / "icons.js").read_text(encoding="utf-8")

    parts = {"<!--WB:TITLE-->": html.escape(meta.get("title", "")), "/*WB:CSS*/": css, "<!--WB:PROG-->": prog,
             "<!--WB:SLIDES-->": slides, "<!--WB:LABS-->": labs, "<!--WB:LIST-->": lst,
             "<!--WB:DATA-->": data, "/*WB:JS*/": js}
    # 한 번에 치환해야 본문 속 자리표시가 다시 치환되지 않는다
    shell = (folder / "shell.html").read_text(encoding="utf-8")
    for k in parts:
        if k not in shell:
            fail("빌드 오류: shell.html 에 자리표시 %s 가 없습니다." % k)
    page = re.sub("|".join(re.escape(k) for k in parts), lambda m: parts[m.group(0)], shell)
    if check:
        head, sep, tail = page.rpartition("</body>")  # 마지막 </body> 앞에만 넣는다
        page = head + "<script>%s</script>\n" % (folder / "selfcheck.js").read_text(encoding="utf-8") + sep + tail

    out = folder / "dist" / ("check.html" if check else "index.html")
    out.parent.mkdir(exist_ok=True)
    out.write_bytes(page.encode("utf-8"))  # 글자 모드로 쓰면 윈도우에서 줄바꿈이 바뀌어 결과가 OS 마다 달라진다
    size = out.stat().st_size
    print("dist/%s — %.2fMB (장 %d개)" % (out.name, size / 1024 / 1024, len(r["seq"])))
    if size > LIMIT:
        print("경고: 파일이 5MB를 넘었습니다. 이미지나 내려받기 파일을 줄이세요.")
    return out


def main(argv):
    check, md = False, None
    a = list(argv)
    while a:
        x = a.pop(0)
        if x == "--check":
            check = True
        elif x == "--md" and a:
            md = a.pop(0)
        else:
            fail("사용법: python3 build.py [--check] [--md 파일.md]")
    build(HERE, check=check, md=md)


if __name__ == "__main__":
    if hasattr(sys.stdout, "reconfigure"):
        for s in (sys.stdout, sys.stderr):  # 화면은 그대로(못 찍는 글자는 ?), 파이프·파일은 UTF-8: 에이전트가 UTF-8 로 읽는다
            s.reconfigure(errors="replace", **({} if s.isatty() else {"encoding": "utf-8"}))
    main(sys.argv[1:])
