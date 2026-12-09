// copy.lottie: 복사 버튼 아이콘(A안, 둥근 선). 24 격자를 4배로 그린 96px 캔버스, 버튼 안 28px로 쓴다.
// 구간: copy 0-24(앞 장이 뒷장 쪽으로 겹쳤다 튀어 돌아오며 포인트 색이 차고 체크가 그려짐) · uncopy 24-36(조용히 원래대로)
// 입력: 불리언 on (페이지가 copied 때 true, 잠시 뒤 false). 클릭은 버튼이 처리하므로 아이콘 자체 반응은 뺀다.
// 실행: node copy.mjs
import { scene, keys, fill, stroke, rc, sh, poly, g, trim, slot, rgba, themeColor, toggleMachine, assertSamePose, writeDotLottie } from './lib.mjs';

const W = 96, T = 36;
const { layer, toJSON } = scene({ w: W, h: W, frames: T, name: 'Copy' });
const ink = () => stroke(slot('ink', rgba('#0A0A0C')), 8);

// 뒷장: 왼쪽 아래에서 올라와 모서리를 둥글게 돌아 오른쪽으로 (24 격자의 M5 15V6.5A2.5 2.5 0 0 1 7.5 4H15)
const back = sh({ c: false, v: [[20, 60], [20, 26], [30, 16], [60, 16]], i: [[0, 0], [0, 0], [-5.52, 0], [0, 0]], o: [[0, 0], [0, -5.52], [0, 0], [0, 0]] });
const nudge = keys([[0, [0, 0], 'out'], [5, [-6, -6], 'back'], [15, [0, 0]], [24, [0, 0]]]);
const fillO = keys([[3, 0, 'out'], [9, 100], [24, 100, 'inOut'], [33, 0]]);
// 체크는 그려지며 나타나고, 돌아갈 때는 거꾸로 지우지 않고 흐려지며 사라진다(지우면 토막이 남아 보인다).
const checkE = keys([[8, 0, 'out'], [18, 100], [31, 100, 'hold'], [32, 0]]);
const checkO = keys([[24, 100, 'inOut'], [31, 0, 'hold'], [32, 100]]);

layer('back', [g('back', [back, ink()])], {});
layer('front_fill', [g('front_fill', [rc(58, 58, 44, 44, 10), fill(slot('accent', rgba('#F5C542')))], { p: nudge, o: fillO })], {});
layer('front', [g('front', [rc(58, 58, 44, 44, 10), ink()], { p: nudge })], {});
layer('check', [g('check', [sh(poly([[47.2, 58.4], [54.8, 66], [68.8, 50.4]], false)), trim(0, checkE), ink()], { p: nudge, o: checkO })], {});

const doc = toJSON([['copy', 0, 24], ['uncopy', 24, 12]]);
assertSamePose(doc, [0, 35]);
assertSamePose(doc, [23, 24]);
const m = toggleMachine('on', 'copy', 'uncopy');
m.interactions = []; // 버튼이 누름을 처리한다. 캔버스까지 토글하면 두 번 바뀐다.
writeDotLottie(new URL('../template/icons/copy.lottie', import.meta.url), doc, { icon: m }, {
  light: [themeColor('ink', '#0A0A0C'), themeColor('accent', '#F5C542')],
});
