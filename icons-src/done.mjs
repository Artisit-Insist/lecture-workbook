// done.lottie: 실습 완료 아이콘(A안, 둥근 선). 96px 캔버스, 버튼 안 40px로 쓴다.
// 구간: done 0-22(초록 고리가 한 바퀴 그려지고 체크가 톡 튀어나옴) · undo 22-36(거꾸로 사라지고 처음 원으로)
// 입력: 불리언 on (완료 표시 상태 그대로). 저장된 완료로 열릴 때는 페이지가 done 구간의 마지막 프레임을 바로 보여 준다.
// 실행: node done.mjs
import { scene, keys, stroke, el, sh, poly, g, trim, slot, rgba, themeColor, toggleMachine, assertSamePose, writeDotLottie } from './lib.mjs';

const W = 96, T = 36, C = [48, 48];
const { layer, toJSON } = scene({ w: W, h: W, frames: T, name: 'Done' });

// 끈 상태: 포인트 색 버튼 위의 먹색 원
layer('ring_off', [g('ring_off', [el(0, 0, 68), stroke(slot('ink', rgba('#0A0A0C')), 8)])], {
  p: C, o: keys([[0, 100, 'inOut'], [8, 0], [27, 0, 'inOut'], [34, 100]]),
});
// 켠 상태: 12시에서 시계 방향으로 그려지는 초록 고리. 취소는 흐려지며 사라진 뒤 먹색 원이 나온다(겹치면 탁해진다).
layer('ring_on', [g('ring_on', [el(0, 0, 68), trim(0, keys([[0, 0, 'out'], [14, 100], [34, 100, 'hold'], [35, 0]])), stroke(slot('ok', rgba('#3DBE80')), 8)],
  { o: keys([[22, 100, 'inOut'], [27, 0], [34, 0, 'hold'], [35, 100]]) })], { p: C });
// 체크: 고리가 거의 닫힐 때 그려지며 살짝 커졌다 자리 잡음
layer('check', [g('check', [
  sh(poly([[-15.2, 1.2], [-4.8, 11.6], [15.2, -10]], false)),
  trim(0, keys([[8, 0, 'out'], [17, 100], [34, 100, 'hold'], [35, 0]])),
  stroke(slot('ok', rgba('#3DBE80')), 8),
], { s: keys([[0, [100, 100], 'hold'], [8, [80, 80], 'back'], [20, [100, 100]]]), o: keys([[22, 100, 'inOut'], [27, 0], [34, 0, 'hold'], [35, 100]]) })], { p: C });

const doc = toJSON([['done', 0, 22], ['undo', 22, 14]]);
assertSamePose(doc, [0, 35]);
assertSamePose(doc, [21, 22]);
const m = toggleMachine('on', 'done', 'undo');
m.interactions = []; // 버튼이 누름을 처리한다.
writeDotLottie(new URL('../template/icons/done.lottie', import.meta.url), doc, { icon: m }, {
  light: [themeColor('ink', '#0A0A0C'), themeColor('ok', '#3DBE80')],
});
