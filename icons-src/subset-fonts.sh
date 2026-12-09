#!/bin/bash
# Pretendard 세 굵기를 "Workbook Sans" woff2로 줄인다 (ASCII + KS X 1001 한글 2,350자 + 기호).
# Pretendard는 OFL 예약 이름이라 고친 글꼴에는 원래 이름을 쓰지 못해 이름을 바꾼다.
set -euo pipefail
cd "$(dirname "$0")/.."
KIT="$HOME/.claude/skills/lottie-maker/kit/subset-font.py"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

# 글자 목록: ASCII 0x20-0x7E + KS X 1001 한글(EUC-KR 리드 0xB0-0xC8, 트레일 0xA1-0xFE) + 기호
TEXT="$(python3 - <<'PY'
import sys
s = ''.join(chr(c) for c in range(0x20, 0x7F))
for l in range(0xB0, 0xC9):
    for t in range(0xA1, 0xFF):
        try: s += bytes([l, t]).decode('euc_kr')
        except UnicodeDecodeError: pass
s += '·…—–‘’“”「」『』〈〉→←↑↓↔▶◀▲▼✓✕※①②③④⑤⑥⑦⑧⑨⑩℃%‰₩'
sys.stdout.write(s)
PY
)"

run() { # 원본 굵기 이름, 출력 굵기
  local src="$HOME/Library/Fonts/Pretendard-$1.otf" out="template/fonts/WorkbookSans-$2.woff2"
  uvx --with fonttools --with brotli python3 "$KIT" "$src" "$TMP/$2.otf" "$TEXT" "Workbook Sans"
  # subset-font.py는 입력 형식(otf)으로 저장하므로 woff2로 한 번 더 변환한다
  uvx --with fonttools --with brotli python3 -c \
    "from fontTools.ttLib import TTFont as T;f=T('$TMP/$2.otf');f.flavor='woff2';f.save('$out')"
}
run Regular 400
run Bold 700
run ExtraBold 800
