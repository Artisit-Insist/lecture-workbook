lecture-deck 기준 체크섬: 341c50fc5a24e60e547f12b2794b93d6a0871866

# dotLottie 재생기 내장 크기 (@lottiefiles/dotlottie-web 0.83.2, 기본 2D 캔버스 빌드)

| 파일 | 바이트 | base64 |
|---|---|---|
| dotlottie-player.js | 160,974 | 214,632 |
| dotlottie-player.wasm | 1,225,695 | 1,634,260 |
| 합계 | 1,386,669 | 1,848,892 |

관문(base64 합 2.3MB = 2,300,000 바이트) 이하: 통과 (1,848,892 바이트).

## 내장 방법 (Task 9 참고)

- `dist/index.js`(ES 모듈) 끝의 `export{_e as DotLottie,Se as DotLottieWorker};`를 `window.DotLottie=_e;window.DotLottieWorker=Se;`로 바꾸고 sourceMappingURL 줄을 지운 사본이 `dotlottie-player.js`다. 일반 `<script>`에 그대로 넣으면 전역 `DotLottie`가 생긴다.
- wasm은 base64를 `Blob`(type `application/wasm`)의 `URL.createObjectURL`로 만들어 `DotLottie.setWasmUrl(url)`에 넘긴다. 이 호출은 `new DotLottie()`보다 먼저 해야 한다. 애니메이션은 `data`에 `ArrayBuffer`(.lottie 바이트)를 준다.
- 주의: 재생기 JS가 최상위에 `const p` 같은 이름을 선언하므로, 같은 페이지의 다른 스크립트가 같은 이름을 쓰면 `SyntaxError`가 난다. 재생기 `<script>`는 `(function(){ … })();`로 감싸서 넣는다(전역 대입은 `window.`라서 그대로 동작).


# Workbook Sans 글꼴 (Pretendard 부분집합, woff2)

| 파일 | 바이트 | base64 |
|---|---|---|
| WorkbookSans-400.woff2 | 181,260 | 241,680 |
| WorkbookSans-700.woff2 | 185,132 | 246,844 |
| WorkbookSans-800.woff2 | 188,156 | 250,876 |
| 글꼴 합계 | 554,548 | 739,400 |

재생기 + 글꼴 base64 합: 2,588,292 바이트 (관문 3MB = 3,000,000 바이트): 통과.


# 아이콘을 넣은 뒤 페이지 크기 (Task 9)

재생기 JS(IIFE로 감싼 따로 된 `<script>`), wasm base64(`wb-wasm`), 아이콘 세 개 base64(`wb-icons`), 정지 그림 svg 를 넣은 빌드.

| 빌드 | 바이트 | 빌드가 찍은 줄 |
|---|---|---|
| `template/slides.md` → dist/index.html | 2,615,861 | `dist/index.html — 2.49MB (장 9개)` |
| `tests/fixtures/check.md` → dist/check.html (점검 스크립트 포함) | — | `dist/check.html — 2.53MB (장 8개)` |

아이콘 파일: copy.lottie 1,711 · done.lottie 1,650 · timer.lottie 1,565 바이트(각 20KB 이하).
관문 3MB(3,000,000 바이트) 이하: 통과.
