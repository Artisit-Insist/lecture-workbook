"""장 HTML 그리기: render(deck) -> {"seq", "parts", "slides_html", "labs_html", "files", "images"}.

파일을 읽지 않는다. 표준 라이브러리만 쓴다. 모든 글자는 html.escape를 거친 뒤
**굵게**, `코드`, {빈칸}만 태그로 바꾼다(원본 HTML 통과 없음).
"""
import html
import re

CIRCLED = "①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳"
PH = re.compile(r"\{[^{}\n]+\}")


def esc(s):
    return html.escape(s, quote=True)


def ph(escaped):
    return PH.sub(lambda m: '<mark class="ph">' + m.group(0) + "</mark>", escaped)


def inline(s):
    t = esc(s)
    t = re.sub(r"\*\*(.+?)\*\*", r"<b>\1</b>", t)
    t = re.sub(r"`([^`]+)`", r"<code>\1</code>", t)
    return ph(t)


def para(s):
    return "<br>".join(inline(x) for x in s.split("\n"))


def attr_text(s):
    # 줄바꿈을 &#10;으로 써야 HTML 속성이 원문 그대로 되살아난다
    return esc(s).replace("\r", "&#13;").replace("\n", "&#10;")


class Ctx:
    def __init__(self):
        self.images, self.files = [], []

    def image(self, src):
        if src not in self.images:
            self.images.append(src)

    def file(self, name):
        if name not in self.files:
            self.files.append(name)


def fig(b, ctx):
    ctx.image(b["src"])
    cap = "<figcaption>" + inline(b["cap"]) + "</figcaption>" if b["cap"] else ""
    alt = b.get("alt", b.get("text", ""))
    return '<figure class="c-img"><img src="%s" alt="%s">%s</figure>' % (esc(b["src"]), esc(alt), cap)


def block(b, ctx):
    k = b["k"]
    if k == "p":
        return "<p>" + para(b["text"]) + "</p>"
    if k == "ul":
        return "<ul>" + "".join("<li>" + inline(i) + "</li>" for i in b["items"]) + "</ul>"
    if k == "table":
        rows = b["rows"]
        head = "<thead><tr>" + "".join("<th>" + inline(c) + "</th>" for c in rows[0]) + "</tr></thead>"
        body = "".join("<tr>" + "".join("<td>" + inline(c) + "</td>" for c in r) + "</tr>" for r in rows[1:])
        return '<table class="c-tb">' + head + "<tbody>" + body + "</tbody></table>"
    if k == "call":
        return '<div class="c-call">' + para(b["text"]) + "</div>"
    if k == "cards":
        out = ""
        for c in b["cards"]:
            out += '<div class="c-card">'
            if c["label"]:
                out += '<div class="c-lb">' + inline(c["label"]) + "</div>"
            if c["title"]:
                out += '<div class="c-ti">' + inline(c["title"]) + "</div>"
            if c["body"]:
                out += '<div class="c-tx">' + para(c["body"]) + "</div>"
            out += "</div>"
        return '<div class="c-cards">' + out + "</div>"
    if k == "flow":
        return '<div class="c-flow">' + "".join('<div class="c-step">' + inline(s) + "</div>" for s in b["steps"]) + "</div>"
    if k == "code":
        return '<pre class="c-code">' + ph(esc(b["text"])) + "</pre>"
    if k == "img":
        return fig(b, ctx)
    if k == "row":
        return '<div class="c-row">' + "".join(
            '<div class="c-col">' + "".join(block(x, ctx) for x in col) + "</div>" for col in b["cols"]) + "</div>"
    return ""


def next_lab(pages, i):
    for p in pages[i + 1:]:
        if p["t"] == "l":
            return p
    return None


def build_seq(pages):
    """순서표와 파트 목록. seq[i]["part"]는 항상 parts의 유효한 인덱스다.

    구분 장보다 앞에 장이 있으면 parts[0]은 "시작"이고, 없으면 parts[0]이 첫 구분 장이다.
    라벨의 번호는 인덱스가 아니라 지금까지 나온 구분 장의 개수(1부터)다.
    """
    seq, parts, secs, pg, labs, nsec = [], [], {}, 0, 0, 0
    for i, p in enumerate(pages):
        is_sec = p["t"] == "s" and p["kind"] == "section"
        if is_sec:
            nsec += 1
            secs[i] = nsec
            parts.append({"label": "파트 %d" % nsec, "long": p["title"]})
        elif not parts:
            parts.append({"label": "시작", "long": ""})
        part = len(parts) - 1
        if p["t"] == "s":
            pg += 1
            seq.append({"t": "s", "n": len(seq), "pg": pg, "part": part, "id": "s%d" % pg, "no": "", "title": p["title"], "min": 0})
        else:
            labs += 1
            no = "%02d" % labs
            seq.append({"t": "l", "n": len(seq), "pg": pg, "part": part, "id": "p" + no, "no": no, "title": p["title"], "min": p["min"] or 0})
    return seq, parts, secs


def strip(lab, no):
    mn = '<span class="c-min">권장 %d분</span>' % lab["min"] if lab["min"] else ""
    goal = '<span class="c-goal">' + inline(lab["goal"]) + "</span>" if lab["goal"] else ""
    return ('<div class="c-strip"><span class="c-no">실습 %s</span><span class="c-ti">%s</span>%s%s</div>'
            % (no, inline(lab["title"]), mn, goal))


def slide_html(p, e, deck_title, strip_html, ctx, secno=0, org=""):
    dk = " dk" if p["kind"] in ("title", "section") else ""
    hd = ""
    if p["kicker"] or p["title"] or p["kind"] == "section":
        hd = '<div class="s-hd">'
        if p["kind"] == "section":
            hd += '<div class="s-num">%02d</div>' % secno
        if p["kicker"]:
            hd += '<div class="s-kick">' + inline(p["kicker"]) + "</div>"
        if p["title"]:
            hd += '<h2 class="s-ttl">' + inline(p["title"]) + "</h2>"
        hd += "</div>"
    bd = '<div class="s-bd">' + "".join(block(b, ctx) for b in p["blocks"]) + strip_html + "</div>"
    org_html = '<p class="s-org">' + esc(org) + "</p>" if org else ""
    src = '<div class="s-src">' + inline(p["src"]) + "</div>" if p["src"] else ""
    ft = '<div class="s-ft"><span class="s-deck">%s</span><span class="s-pg">%d</span></div>' % (inline(deck_title), e["pg"])
    return '<section class="slide%s" id="%s" data-n="%d" hidden>%s%s%s%s%s</section>' % (dk, e["id"], e["n"], hd, bd, src, org_html, ft)


def lab_html(p, e, ctx):
    for f in p["files"]:
        ctx.file(f)
    nblk = sum(1 for s in p["steps"] for i in s["items"] if i["k"] in ("copy", "type"))
    nchk = sum(1 for s in p["steps"] for i in s["items"] if i["k"] == "check")
    h = '<div class="lab-h"><span class="lab-no">실습 %s</span>' % e["no"]
    if p["min"]:
        h += '<span class="lab-min">권장 %d분</span>' % p["min"]
    if e["pg"]:
        h += '<span class="lab-from">교안 %d쪽 다음</span>' % e["pg"]
    h += '<h2 class="lab-ti">' + inline(p["title"]) + "</h2></div>"
    main = h
    if p["goal"]:
        main += '<div class="lab-goal"><b>목표</b> ' + inline(p["goal"]) + "</div>"
    if p["output"]:
        main += '<div class="lab-out"><b>결과물</b> ' + inline(p["output"]) + "</div>"
    bi = ci = si = 0
    for s in p["steps"]:
        main += '<div class="step">'
        if s["title"]:
            main += '<div class="step-h"><span class="step-n">%s</span><span class="step-t">%s</span></div>' % (
                CIRCLED[si] if si < len(CIRCLED) else str(si + 1), inline(s["title"]))
            si += 1
        for it in s["items"]:
            k = it["k"]
            if k == "text":
                main += "<p>" + para(it["text"]) + "</p>"
            elif k == "img":
                main += fig(it, ctx)
            elif k == "file":
                main += ('<div class="lab-files"><button type="button" class="btn-file" data-file="%s">'
                         '<span class="lbl">%s 내려받기</span></button></div>' % (esc(it["text"]), esc(it["text"])))
            elif k == "check":
                main += '<button type="button" class="chk" aria-pressed="false" data-c="%d">%s</button>' % (ci, inline(it["text"]))
                ci += 1
            else:
                letter = chr(ord("A") + bi) if bi < 26 else str(bi + 1)
                if k == "copy":
                    label = letter + " · 복사"
                    btn = ('<button type="button" class="btn-copy" aria-label="%s 블록 복사"><span class="ico" data-icon="copy"></span>'
                           '<span class="lbl">복사</span></button>' % letter)
                else:
                    label = letter + " · 직접 입력"
                    btn = '<button type="button" class="btn-typed" aria-pressed="false"><span class="lbl">입력했어요</span></button>'
                main += '<div class="blk %s" data-i="%d" data-text="%s"><span class="blk-l">%s</span><pre class="blk-t">%s</pre>%s</div>' % (
                    k, bi, attr_text(it["text"]), label, ph(esc(it["text"])), btn)
                bi += 1
        main += "</div>"
    side = ""
    if p["min"]:
        side += ('<div class="timer" data-min="%d"><span class="ico" data-icon="timer"></span><b class="t-clk">%d:00</b>'
                 '<button type="button" class="t-go">시작</button><button type="button" class="t-rst">다시</button></div>' % (p["min"], p["min"]))
    side += '<div class="prog"><b class="prog-n">0 / %d</b></div>' % (nblk + nchk)
    side += ('<button type="button" class="btn-done" aria-pressed="false"><span class="ico" data-icon="done"></span>'
             '<span class="lbl">실습 완료로 표시</span></button>')
    return '<section class="lab" id="%s" data-n="%d" hidden><div class="lab-main">%s</div><aside class="lab-side">%s</aside></section>' % (
        e["id"], e["n"], main, side)


def render(deck):
    pages, ctx = deck["pages"], Ctx()
    seq, parts, secs = build_seq(pages)
    title = deck["meta"]["title"]
    slides, labs, org_done = [], [], False
    for i, (p, e) in enumerate(zip(pages, seq)):
        if p["t"] == "s":
            org = ""
            if p["kind"] == "title" and not org_done:
                org, org_done = deck["meta"].get("org", ""), True
            nl = next_lab(pages, i) if p["lab_strip"] else None
            nl_no = ""
            if nl is not None:
                nl_no = next(x["no"] for x in seq[i + 1:] if x["t"] == "l")
            slides.append(slide_html(p, e, title, strip(nl, nl_no) if nl is not None else "", ctx, secs.get(i, 0), org))
        else:
            labs.append(lab_html(p, e, ctx))
    return {"seq": seq, "parts": parts, "slides_html": "\n".join(slides), "labs_html": "\n".join(labs),
            "files": ctx.files, "images": ctx.images}
