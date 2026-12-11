# lecture-workbook

마크다운 한 파일(`slides.md`)로 강사용 교안 슬라이드와 수강생용 실습 페이지를 HTML 한 파일에 담는 에이전트 스킬. 결과물은 인터넷 없이 열리고, 진도는 수강생 브라우저에만 저장된다. 쓰는 법은 `SKILL.md`에 있다.

## 필요한 것

- Python 3.9 이상(표준 라이브러리만). 빌드에 네트워크·Node가 필요 없다. 맥·윈도우·리눅스 모두 된다(윈도우는 `python3` 대신 `py`).
- Claude 웹·ChatGPT 웹에서 쓸 때는 파이썬이 그쪽 실행 환경에서 돌아가므로 내 컴퓨터에 설치할 것이 없다.
- 화면 점검(`check.py`)만 Chrome 또는 Chromium(맥·리눅스). 다른 위치면 `CHROME=/경로/chrome`. 없거나 윈도우면 건너뛰고 `dist/index.html`을 브라우저로 직접 열어 본다.
- `icons-src/*.mjs`는 아이콘을 다시 만들 때만 쓰는 원본이라 Node가 필요하다. 평소에는 쓰지 않는다.

## 설치

이 폴더(`lecture-workbook/`)를 통째로 아래 위치에 복사한다. 폴더 이름은 바꾸지 않는다.

| 도구 | 위치 |
|---|---|
| Claude Code | `~/.claude/skills/lecture-workbook/` (프로젝트별: `.claude/skills/`) |
| Codex | `~/.agents/skills/` 또는 `~/.codex/skills/`, 저장소별: `.agents/skills/` |
| Gemini CLI | `~/.gemini/skills/` 또는 `~/.agents/skills/` (설정에서 skills 기능을 켜야 함) |
| Antigravity | 작업 폴더 `.agents/skills/`(예전 `.agent/skills/`), 전체: `~/.gemini/config/skills/` |
| Claude 웹 | Customize → Skills → Upload a skill 에 zip 올리기(아래) |
| ChatGPT 웹 | Skills → Add(Create) → Upload 에 zip 올리기(아래) |

Claude 웹(Customize → Skills → Upload a skill)과 ChatGPT 웹(Skills → Upload)에는 배포용 `lecture-workbook.zip`을 그대로 올린다(폴더 하나에 SKILL.md 하나, 50MB·500개 이하). Claude 웹은 Settings → Capabilities에서 코드 실행을 켜야 한다.

ChatGPT 샌드박스에서는 Chrome이 뜨지 않는다. `check.py`가 스스로 건너뛰고(종료 코드 2) 빌드·lint 결과만으로 충분하다. ChatGPT에서는 스킬 업로드 대신 zip을 채팅에 첨부해 "압축 풀고 SKILL.md대로 만들어 줘"라고 요청한다(업로드한 스킬 파일은 실행 환경에 들어가지 않음, 2026-12 Plus에서 확인).

## 명령

새 강의 폴더를 만든 뒤 그 안에서:

```
python3 <스킬 폴더>/new_deck.py 강의명   # template/ 복사 (윈도우: py)
python3 build.py     # dist/index.html
python3 lint.py      # 문법·파일·분량 점검
python3 check.py     # 헤드리스 Chrome 화면 점검 (선택)
```

스킬 자체 시험: 이 폴더에서 `python3 -m unittest discover -s tests`.

## 라이선스

스킬 코드는 MIT(`LICENSE`). `template/fonts/`(Pretendard 부분집합, OFL 1.1)와 `template/vendor/`(dotlottie-web, MIT)는 각자의 라이선스를 따른다.
