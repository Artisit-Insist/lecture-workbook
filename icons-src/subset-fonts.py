"""Pretendard 세 굵기를 "Workbook Sans" woff2로 줄인다 (ASCII + KS X 1001 한글 2,350자 + 기호).
Pretendard는 OFL 예약 이름이라 고친 글꼴에는 원래 이름을 쓰지 못해 이름을 바꾼다.

맥·윈도우·리눅스 공통. fontTools·brotli 가 필요하다:
  uvx --with fonttools --with brotli python icons-src/subset-fonts.py
  (또는 pip install fonttools brotli 후 python3 icons-src/subset-fonts.py, 윈도우는 py)
Pretendard-Regular/Bold/ExtraBold.otf 를 PRETENDARD_DIR, 사용자·시스템 글꼴 폴더 순으로 찾는다.
"""
import os, sys
from pathlib import Path

from fontTools import subset
from fontTools.ttLib import TTFont

ROOT = Path(__file__).resolve().parent.parent
NAME = "Workbook Sans"
DIRS = [os.environ.get("PRETENDARD_DIR"), Path.home() / "Library/Fonts", "/Library/Fonts", Path.home() / ".local/share/fonts",
        Path.home() / ".fonts", Path(os.environ.get("LOCALAPPDATA", "")) / "Microsoft/Windows/Fonts", "C:/Windows/Fonts"]


def letters():
    s = "".join(chr(c) for c in range(0x20, 0x7F))
    for lead in range(0xB0, 0xC9):  # EUC-KR 한글 영역
        for trail in range(0xA1, 0xFF):
            try:
                s += bytes([lead, trail]).decode("euc_kr")
            except UnicodeDecodeError:
                pass
    return s + "·…—–‘’“”「」『』〈〉→←↑↓↔▶◀▲▼✓✕※①②③④⑤⑥⑦⑧⑨⑩℃%‰₩"


def make(weight, out, text):
    src = next((Path(d) / ("Pretendard-%s.otf" % weight) for d in DIRS if d and (Path(d) / ("Pretendard-%s.otf" % weight)).is_file()), None)
    if not src:
        sys.exit("Pretendard-%s.otf 를 찾지 못했습니다. 설치하거나 PRETENDARD_DIR 에 폴더를 적으세요." % weight)
    font = TTFont(src)
    opts = subset.Options()
    opts.name_IDs = ["*"]  # 저작권(0)·라이선스(13, 14) 기록은 남긴다
    opts.notdef_outline = True
    sub = subset.Subsetter(opts)
    sub.populate(text=text)
    sub.subset(font)
    ps = NAME.replace(" ", "")
    for rec in font["name"].names:
        if rec.nameID in (1, 4, 16):
            rec.string = NAME
        elif rec.nameID in (3, 6):
            rec.string = ps
    if "CFF " in font:  # PostScript 윤곽 글꼴은 여기에도 이름이 있다
        cff = font["CFF "].cff
        cff.fontNames[0] = ps
        cff[0].FullName = cff[0].FamilyName = NAME
    font.flavor = "woff2"
    font.save(out)
    print(out)


if __name__ == "__main__":
    text = letters()
    for weight, num in (("Regular", 400), ("Bold", 700), ("ExtraBold", 800)):
        make(weight, ROOT / "template" / "fonts" / ("WorkbookSans-%d.woff2" % num), text)
