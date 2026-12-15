# lecture-workbook

마크다운 한 파일(`slides.md`)로 강사용 교안 슬라이드와 수강생용 실습 페이지를 HTML 한 파일에 담는 에이전트 스킬. 결과물은 인터넷 없이 열리고, 진도는 수강생 브라우저에만 저장된다. 쓰는 법은 `SKILL.md`에 있다.

## 내려받기

**https://github.com/Artisit-Insist/lecture-workbook/releases/latest/download/lecture-workbook.zip**

| 어디서 | 하는 법 |
|---|---|
| Claude 웹 | 위 zip을 받아 플러그인 → 추가 → 플러그인 업로드에 한 번 올린다. 이후 "실습 통합본 만들어줘" |
| ChatGPT 웹 | 위 zip을 대화마다 채팅에 첨부하고 "압축 풀고 SKILL.md대로 만들어 줘" |
| Codex·Claude Code 등 데스크톱 | 위 링크를 붙여 넣고 "이 스킬 설치해 줘". 이후 "실습 통합본 만들어줘" |

## 에이전트가 설치할 때 (사용자가 zip이나 링크를 주며 "설치해 줘"라고 하면)

사용자는 개발자가 아니다. 사용자에게 명령을 치게 하지 말고 아래를 직접 한다. 스킬 파일은 고치지 않는다.

1. **파이썬 확인.** 윈도우는 `py --version`(없으면 `python --version`), 맥은 `python3 --version`. 3.9 이상이 없으면 그때만 사용자에게 아래 한 줄을 PowerShell(맥은 터미널)에 붙여 넣게 하고, 창을 닫았다 다시 연 뒤 알려 달라고 한다.
   - 윈도우: `winget install Python.Python.3.12` (Node는 필요 없다)
   - 맥: `xcode-select --install`
2. **풀기.** 링크를 받았으면 먼저 `py -c "import urllib.request as u; u.urlretrieve('https://github.com/Artisit-Insist/lecture-workbook/releases/latest/download/lecture-workbook.zip', 'lecture-workbook.zip')"`(맥은 `python3`)로 임시 폴더에 내려받는다. 탐색기·Finder의 압축 풀기 대신 `py -m zipfile -e lecture-workbook.zip <임시폴더>`(맥은 `python3`)로 푼다. 한글 파일명이 깨지지 않는다.
3. **복사.** 풀린 `lecture-workbook` 폴더를 이름 그대로 자기 도구의 스킬 폴더에 넣는다(아래 "설치" 표). 이미 있으면 사용자에게 바꿔도 되는지 묻는다. 셸 명령이 다르면 `py -c "import shutil; shutil.copytree(r'<원본>', r'<대상>')"`로 복사해도 된다.
4. **시험.** 설치한 폴더에서 `py -m unittest discover -s tests`(맥은 `python3`). 끝에 `OK`가 나와야 한다. 이어서 임시 폴더에 `new_deck.py` → `build.py` → `lint.py` → `check.py`를 돌린다. `check.py`가 종료 코드 2로 끝나면 화면 점검을 건너뛴 것이라 실패가 아니다.
5. **알리기.** 쉬운 말로 짧게: 설치한 위치, 시험 결과(통과·건너뜀), 쓰는 법("실습 통합본 만들어줘"라고 말하면 된다), 도구를 다시 시작해야 스킬이 보일 수 있다는 점. 오류가 나면 우회하지 말고 오류 원문을 그대로 보여 준다.

## 필요한 것

- Python 3.9 이상(표준 라이브러리만). 빌드에 네트워크·Node가 필요 없다. 맥·윈도우·리눅스에서 명령이 같다(윈도우는 `python3` 대신 `py`).
- Claude 웹·ChatGPT 웹에서 쓸 때는 파이썬이 그쪽 실행 환경에서 돌아가므로 내 컴퓨터에 설치할 것이 없다.
- 화면 점검(`check.py`)만 Chrome·Chromium·Edge 중 하나. 맥·윈도우 기본 위치를 스스로 찾고, 윈도우는 기본으로 깔린 Edge로도 된다. 다른 위치면 환경변수 `CHROME`에 경로를 적는다(맥: `CHROME=/경로/chrome python3 check.py`, 윈도우 PowerShell: `$env:CHROME="C:\경로\chrome.exe"; py check.py`). 브라우저가 없으면 건너뛰고(종료 코드 2) `dist/index.html`을 직접 열어 본다.
- `icons-src/`는 Lottie 아이콘(`.lottie`)과 글꼴을 다시 만들 때만 쓴다. 평소에는 필요 없다(아래 "아이콘 다시 만들기").

## 어디서 쓰나

| 도구 | 맥 | 윈도우 | 비고 |
|---|---|---|---|
| Claude Code | ○ | ○ | 전체(빌드·점검·화면 점검) |
| Codex | ○ | ○ | 전체 |
| Antigravity | ○ | ○ | 전체 |
| Gemini CLI | ○ | ○ | 전체 |
| Claude 웹·데스크톱 앱 | ○ | ○ | 코드 실행 환경에서 빌드·점검까지. 화면 점검은 건너뛸 수 있음 |
| ChatGPT 웹 | ○ | ○ | zip을 채팅에 첨부하는 방식만(아래) |
| Gemini 웹 | × | × | 스킬 업로드·폴더 실행이 없어 지원하지 않음. Gemini CLI나 Antigravity를 쓴다 |

Lottie 아이콘을 새로 만드는 작업(`icons-src/`, Node)은 Claude Code·Codex·Antigravity·Gemini CLI처럼 내 컴퓨터에서 명령을 돌리는 도구에서만 한다.

### 웹으로 쓸까, 데스크톱 앱으로 쓸까

| | 웹(claude.ai, chatgpt.com) | 데스크톱 앱(Claude 앱의 Code 탭, ChatGPT 앱의 Codex 등) |
|---|---|---|
| 설치 | 없음 | 앱과 Python 설치(붙여넣기 한 줄) |
| 작업하는 곳 | 회사 서버의 임시 공간 | 내 컴퓨터 |
| 결과물 | `index.html`을 내려받아야 함 | 내 폴더에 바로 저장 |
| 나중에 고치기 | 파일을 다시 올려야 함 | 폴더가 남아 있어 "3번 실습 15분으로 바꿔 줘"처럼 바로 고침 |
| 화면 점검(`check.py`) | 건너뛸 때가 많음 | 됨(윈도우는 Edge) |

한두 번 만들어 보기에는 웹, 학기 내내 고쳐 쓰기에는 데스크톱 앱이 맞다. 회사들이 데스크톱 앱 설치를 권하는 것도 파일을 직접 만들고 고치는 기능이 내 컴퓨터에 접근해야 제대로 돌기 때문이다. ChatGPT의 Work 모드(Chat과 합쳐지는 중)에서는 아직 시험하지 않았다.

## 설치

이 폴더(`lecture-workbook/`)를 통째로 아래 위치에 복사한다. 폴더 이름은 바꾸지 않는다. `~`는 맥에서 `/Users/이름`, 윈도우에서 `C:\Users\이름`이다.

| 도구 | 위치 |
|---|---|
| Claude Code | `~/.claude/skills/lecture-workbook/` (프로젝트별: `.claude/skills/`) |
| Codex | `~/.agents/skills/` 또는 `~/.codex/skills/`, 저장소별: `.agents/skills/` |
| Gemini CLI | `~/.gemini/skills/` 또는 `~/.agents/skills/` (설정에서 skills 기능을 켜야 함) |
| Antigravity | 작업 폴더 `.agents/skills/`(예전 `.agent/skills/`), 전체: `~/.gemini/config/skills/` |
| Claude 웹 | 플러그인 → 추가 → 플러그인 업로드에 zip 올리기(아래) |
| ChatGPT 웹 | zip을 채팅에 첨부(아래) |

Claude 웹에는 배포용 `lecture-workbook.zip`을 그대로 올린다(폴더 하나에 SKILL.md 하나, 50MB·500개 이하). 설정에서 코드 실행을 켜야 한다. 파이썬 없는 윈도우 PC의 브라우저에서도 빌드·점검까지 돈다(2026-12 확인).

ChatGPT는 스킬로 올려도 실행 환경에 파일이 들어가지 않는다(2026-12 Plus에서 확인). 대신 zip을 채팅에 첨부해 "압축 풀고 SKILL.md대로 만들어 줘"라고 요청한다. 샌드박스에서는 Chrome이 뜨지 않아 `check.py`가 스스로 건너뛰고(종료 코드 2) 빌드·lint 결과만으로 충분하다.

## 명령

새 강의 폴더를 만든 뒤 그 안에서:

```
python3 <스킬 폴더>/new_deck.py 강의명   # template/ 복사 (윈도우: py)
python3 build.py     # dist/index.html
python3 lint.py      # 문법·파일·분량 점검
python3 check.py     # 헤드리스 Chrome 화면 점검 (선택)
```

스킬 자체 시험: 이 폴더에서 `python3 -m unittest discover -s tests`(윈도우: `py -m unittest discover -s tests`).

## 아이콘 다시 만들기 (선택)

Node 18 이상만 있으면 맥·윈도우·리눅스에서 같다(zip·Chrome 찾기도 Node 안에서 한다).

```
node icons-src/copy.mjs      # template/icons/copy.lottie (done.mjs, timer.mjs 도 같음)
node icons-src/snapshot.mjs copy.lottie 0,12,24 out.png   # 눈으로 확인 (icons-src 에 .lottie 를 두고, Chrome·Edge 필요)
```

글꼴(`template/fonts/`)은 Pretendard를 설치한 뒤 `uvx --with fonttools --with brotli python icons-src/subset-fonts.py`(또는 `pip install fonttools brotli` 후 `python3`/`py`)로 다시 만든다.

## 라이선스

스킬 코드는 MIT(`LICENSE`). `template/fonts/`(Pretendard 부분집합, OFL 1.1)와 `template/vendor/`(dotlottie-web, MIT)는 각자의 라이선스를 따른다.
