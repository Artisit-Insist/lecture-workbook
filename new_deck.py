"""새 강의 폴더 만들기: python3 new_deck.py <대상폴더>  (윈도우는 py new_deck.py <대상폴더>)

template/ 을 대상폴더로 복사한다(남은 dist/ 는 빼고). 셸 명령(cp, mkdir) 없이 맥·윈도우·리눅스에서 똑같이 돈다.
대상폴더에 이미 slides.md 가 있으면 덮어쓰지 않고 멈춘다.
"""
import shutil, sys
from pathlib import Path

TPL = Path(__file__).resolve().parent / "template"


def main(argv):
    if len(argv) != 1:
        print("사용법: python3 new_deck.py <대상폴더>", file=sys.stderr)
        return 1
    dst = Path(argv[0])
    if (dst / "slides.md").exists():
        print("%s 에 이미 slides.md 가 있어 멈춥니다(덮어쓰지 않음)." % dst, file=sys.stderr)
        return 1
    shutil.copytree(TPL, dst, dirs_exist_ok=True, ignore=shutil.ignore_patterns("dist", "__pycache__"))
    print("만들었습니다: %s" % dst.resolve())
    return 0


if __name__ == "__main__":
    if hasattr(sys.stdout, "reconfigure"):
        for s in (sys.stdout, sys.stderr):  # 화면은 그대로(못 찍는 글자는 ?), 파이프·파일은 UTF-8: 에이전트가 UTF-8 로 읽는다
            s.reconfigure(errors="replace", **({} if s.isatty() else {"encoding": "utf-8"}))
    sys.exit(main(sys.argv[1:]))
