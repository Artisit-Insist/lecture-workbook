// timer.lottie: 타이머 아이콘(A안, 둥근 선). 96px 캔버스, 타이머 칸 안 88px로 쓴다.
// 값을 따라간다: 프레임 = 남은 시간 비율(0~100). 100이면 포인트 색 호가 가득, 바늘은 12시.
// 시간이 흐르면(값이 줄면) 바늘이 시계 방향으로 돌고, 남은 호는 바늘에서 12시까지만 남는다.
// 0이 됐을 때의 흔들림은 페이지 CSS가 한 번 한다(.timer.end canvas).
// 입력: 숫자 value 0~100. 실행: node timer.mjs
import { scene, keys, stroke, el, sh, poly, g, trim, slot, rgba, themeColor, followInput, writeDotLottie } from './lib.mjs';

const W = 96, T = 100, C = [48, 54];
const { layer, toJSON } = scene({ w: W, h: W, frames: T, name: 'Timer' });
const lin = (a, b) => keys([[0, a, 'linear'], [T, b]]);
const ink = (w = 8) => stroke(slot('ink', rgba('#E9EAEC')), w);

layer('face', [g('face', [el(0, 0, 60), ink()])], { p: C });
layer('stem', [g('stem', [sh(poly([[-8, -42], [8, -42]], false)), ink()])], { p: C });
// 남은 시간: 바늘 위치(12시에서 (100-value)% 지난 곳)에서 12시까지 시계 방향으로
layer('left', [g('left', [el(0, 0, 60), trim(lin(100, 0), 100), stroke(slot('accent', rgba('#F5C542')), 12)])], { p: C });
layer('hand', [g('hand', [sh(poly([[0, 0], [0, -18]], false)), ink()])], { p: C, r: lin(360, 0) });

writeDotLottie(new URL('../template/icons/timer.lottie', import.meta.url), toJSON(), { icon: followInput('value', 100) }, {
  light: [themeColor('ink', '#0A0A0C'), themeColor('accent', '#C9930A')],
});
