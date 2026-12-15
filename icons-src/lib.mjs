// Small authoring layer for Lottie JSON and dotLottie files. No dependencies.
// A scene script composes shapes into layers (back to front), animates them, then writes the file.
import { writeFileSync, readFileSync, readdirSync, mkdtempSync, mkdirSync, rmSync, copyFileSync, existsSync, statSync } from 'node:fs';
import { deflateRawSync, inflateRawSync } from 'node:zlib';
import { execFileSync } from 'node:child_process';
import { tmpdir, homedir } from 'node:os';
import { join, basename, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert';

export const TAU = Math.PI * 2;
export const r2 = n => Math.round(n * 100) / 100;
export const hex = h => [1, 3, 5].map(i => Math.round(parseInt(h.slice(i, i + 2), 16) / 255 * 1000) / 1000);
export const lerp = (a, b, k) => a + (b - a) * k, clamp01 = k => Math.max(0, Math.min(1, k));
export const sm = k => { k = clamp01(k); return k * k * (3 - 2 * k); };
// seeded random, so a scene renders the same every run
export const rng = seed => (a = 0, b = 1) => { seed = (seed * 1664525 + 1013904223) >>> 0; return a + (b - a) * seed / 4294967296; };

// ---------- properties ----------
export const S = k => ({ a: 0, k });
const P = v => (v && typeof v === 'object' && !Array.isArray(v) ? v : S(v));
const LIN = { i: { x: [1], y: [1] }, o: { x: [0], y: [0] } };
const tf = ({ p = [0, 0], a = [0, 0], s = [100, 100], r = 0, o = 100 } = {}) => ({ p: P(p), a: P(a), s: P(s), r: P(r), o: P(o) });

// Hand-placed keyframes with cubic-bezier easing: keys([[frame, value, ease?], ...]).
// ease names the curve leaving that keyframe, or gives it as [x1, y1, x2, y2]; 'hold' keeps the value until the next one.
// soft is the gentle ease of illustrated loops (a character's idle sway, floating cards); inOut is firmer, for UI
// transitions and stickers of a second or two.
export const EASE = { linear: [0, 0, 1, 1], out: [0.16, 1, 0.3, 1], in: [0.7, 0, 0.84, 0], inOut: [0.65, 0, 0.35, 1], soft: [0.33, 0, 0.67, 1], back: [0.34, 1.56, 0.64, 1] };
export function keys(list) {
  return { a: 1, k: list.map(([t, v, ease = 'inOut'], i) => {
    const k = { t, s: [].concat(v) };
    if (i === list.length - 1) return k;
    if (ease === 'hold') return { ...k, h: 1 };
    const curve = Array.isArray(ease) ? ease : EASE[ease];
    if (!curve || curve.length !== 4) throw new Error(`keys: unknown ease ${JSON.stringify(ease)} at frame ${t}; use ${Object.keys(EASE).join(', ')}, 'hold' or [x1, y1, x2, y2]`);
    const [x1, y1, x2, y2] = curve;
    // path keyframes (shape morphs) take plain numbers, every other property takes one-element arrays
    const isPath = v && typeof v === 'object' && !Array.isArray(v);
    return isPath ? { ...k, o: { x: x1, y: y1 }, i: { x: x2, y: y2 } } : { ...k, o: { x: [x1], y: [y1] }, i: { x: [x2], y: [y2] } };
  }) };
}

// ---------- loops: lists for keys() ----------
// n swings lo -> hi -> lo across a loop of T frames. Give each body part its own n (prop 6, limbs 4, torso 3) so
// they never line up, and pass the list through cycle() to start it mid-swing.
export const wave = (lo, hi, n, T, ease = 'soft') => Array.from({ length: 2 * n + 1 }, (_, i) => [Math.round(i * T / (2 * n)), i % 2 ? hi : lo, ease]);
// Shifts a looping list (frame 0 to frame T, ending on the value it starts with) by `offset` frames and wraps it at
// the loop end, so the result at frame t shows what the list showed at t - offset. Use it to delay a trailing part
// by a frame or two (cycle(sway, 2, T)), to space copies of one motion evenly (cycle(rise, i * T / 4, T)), and so
// that frame 0 already shows the scene in full swing. The eased segment the loop end cuts is split exactly.
export function cycle(list, offset, T) {
  assert(list[0][0] === 0 && list.at(-1)[0] === T, `cycle: the list must run from frame 0 to frame ${T}`);
  const d = ((Math.round(offset) % T) + T) % T, mix = (a, b, k) => (Array.isArray(a) ? a.map((x, j) => r2(x + (b[j] - x) * k)) : r2(a + (b - a) * k));
  if (!d) return list;
  const segs = [];
  for (let i = 0; i + 1 < list.length; i++) {
    const [t0, v0, ease = 'inOut'] = list[i], [t1, v1] = list[i + 1], a = t0 + d, b = t1 + d;
    if (b <= T) segs.push([a, v0, ease, v1]);
    else if (a >= T) segs.push([a - T, v0, ease, v1]);
    else if (ease === 'hold') segs.push([a, v0, ease, v0], [0, v0, ease, v1]);
    else {
      const curve = Array.isArray(ease) ? ease : EASE[ease];
      assert(curve, `cycle: unknown ease ${JSON.stringify(ease)} at frame ${t0}`);
      const [first, second, k] = splitEase(curve, (T - a) / (b - a)), vm = mix(v0, v1, k);
      segs.push([a, v0, first, vm], [0, vm, second, v1]);
    }
  }
  segs.sort((p, q) => p[0] - q[0]);
  return [...segs.map(([t, v, ease]) => [t, v, ease]), [T, segs.at(-1)[3]]];
}
// Cuts a timing curve where it has used the fraction x of its time: the two halves as curves of their own, and the
// progress k reached at the cut.
function splitEase([x1, y1, x2, y2], x) {
  const X = u => 3 * (1 - u) ** 2 * u * x1 + 3 * (1 - u) * u ** 2 * x2 + u ** 3, mid = (p, q, u) => [p[0] + (q[0] - p[0]) * u, p[1] + (q[1] - p[1]) * u];
  let lo = 0, hi = 1;
  for (let i = 0; i < 40; i++) { const u = (lo + hi) / 2; if (X(u) < x) lo = u; else hi = u; }
  const u = (lo + hi) / 2, A = mid([0, 0], [x1, y1], u), B = mid([x1, y1], [x2, y2], u), C = mid([x2, y2], [1, 1], u), D = mid(A, B, u), E = mid(B, C, u), F = mid(D, E, u);
  // each half is stretched back to a unit box; a half that covers no progress is flat, so any curve will do
  const unit = (p, o, w, h) => [(p[0] - o[0]) / w, h ? (p[1] - o[1]) / h : (p[0] - o[0]) / w].map(v => Math.round(v * 1000) / 1000);
  return [[...unit(A, [0, 0], F[0], F[1]), ...unit(D, [0, 0], F[0], F[1])], [...unit(E, F, 1 - F[0], 1 - F[1]), ...unit(C, F, 1 - F[0], 1 - F[1])], F[1]];
}

// ---------- shapes (x,y of el/rc are centers) ----------
export const rgba = c => [...hex(c), 1];
const colour = c => (typeof c === 'string' ? S(rgba(c)) : c); // a hex string, or a ready property (keys(), slot())
export const fill = (c, o = 100) => ({ ty: 'fl', c: colour(c), o: P(o), r: 1 });
export const stroke = (c, w, o = 100) => ({ ty: 'st', c: colour(c), o: P(o), w: P(w), lc: 2, lj: 2 });
// Slot: names a property so it can be replaced from outside — by a theme in the .lottie file (dark mode, brand
// colours) or by the page at run time (player.setColorSlot / setScalarSlot / setVectorSlot: live data).
//   fill(slot('accent', rgba('#2563eb')))      stroke(slot('ink', rgba('#111827')), 6)
//   g('bar', [...], { s: slot('level', [100, 40]) })
export const slot = (id, value) => ({ ...(value && value.a !== undefined ? value : S(value)), sid: id });
// stops: [[pos, '#hex', alpha?], ...]
// gradient stroke (an iridescent rim, a rainbow ring): same stops as grad(), plus the line width
export function gstroke(stops, s, e, w, radial) {
  const f = grad(stops, s, e, radial);
  return { ...f, ty: 'gs', w: P(w), lc: 2, lj: 2, ml: 4 };
}
export function grad(stops, s, e, radial) {
  const col = stops.flatMap(([p, c]) => [p, ...hex(c)]);
  const al = stops.some(x => x[2] !== undefined) ? stops.flatMap(([p, , a = 1]) => [p, a]) : [];
  return { ty: 'gf', o: S(100), r: 1, t: radial ? 2 : 1, s: S(s), e: S(e), g: { p: stops.length, k: S([...col, ...al]) }, ...(radial ? { h: S(0), a: S(0) } : {}) };
}
// w may be an animated size property instead of a number; h is then ignored
const size = (w, h) => (typeof w === 'number' ? [w, h] : w);
export const el = (x, y, w, h = w) => ({ ty: 'el', p: S([x, y]), s: P(size(w, h)), d: 1 });
export const rc = (x, y, w, h, r = 0) => ({ ty: 'rc', p: S([x, y]), s: P(size(w, h)), r: P(r), d: 1 });
export const poly = (pts, c = true) => ({ c, v: pts.map(p => p.map(r2)), i: pts.map(() => [0, 0]), o: pts.map(() => [0, 0]) });
export function smooth(pts, c = false) {
  const n = pts.length, at = j => (c ? pts[(j + n) % n] : pts[Math.max(0, Math.min(n - 1, j))]);
  const tan = pts.map((_, j) => [(at(j + 1)[0] - at(j - 1)[0]) / 6, (at(j + 1)[1] - at(j - 1)[1]) / 6]);
  return { c, v: pts.map(p => p.map(r2)), i: tan.map(d => [r2(-d[0]), r2(-d[1])]), o: tan.map(d => d.map(r2)) };
}
export const sh = d => ({ ty: 'sh', ks: d.a === 1 ? d : S(d) });
// trim path: start/end in percent, offset in degrees. Place it after the paths it trims.
export const trim = (s, e, o = 0) => ({ ty: 'tm', s: P(s), e: P(e), o: P(o), m: 1 });
export const g = (nm, it, t) => ({ ty: 'gr', nm, it: [...it, { ty: 'tr', ...tf(t), sk: S(0), sa: S(0) }] });

// ---------- isometric scenes ----------
// A projection plus box-drawing helpers. +x runs down-right, +y runs down-left, +z is up; `unit` is pixels per unit.
//   const world = isometric([600, 450], 46)     static scenery, in canvas pixels
//   const local = isometric([0, 0], 46)         a layer that moves: draw around the origin, animate the layer's p
//   layer('house', [...world.box('walls', [-2, 4], [-5, -1], [0, 3], fill('#FBF3E4'))])
// box() paints one flat colour and lays translucent black over the two side faces, so a box recoloured through a
// slot or a theme keeps its shading. A sixth argument lays translucent white over the top as well (30-40 reads as
// three tones: top, +y face, +x face). Draw order is yours to get right: see references/isometric.md.
export function isometric(origin, unit) {
  const C = Math.cos(Math.PI / 6);
  const at = (x, y, z = 0) => [origin[0] + (x - y) * C * unit, origin[1] + (x + y) * 0.5 * unit - z * unit];
  const face = (nm, pts, paint) => g(nm, [sh(poly(pts.map(q => at(...q)))), paint]);
  const shaded = (nm, pts, paint, dark) => [face(nm, pts, paint), face(nm + '-shade', pts, fill('#000000', dark))];
  const top = (nm, z, [x0, x1], [y0, y1], paint) => face(nm, [[x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z]], paint);
  const left = (nm, y, [x0, x1], [z0, z1], paint) => face(nm, [[x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0]], paint); // the +y face
  const right = (nm, x, [y0, y1], [z0, z1], paint) => face(nm, [[x, y0, z1], [x, y1, z1], [x, y1, z0], [x, y0, z0]], paint); // the +x face
  const box = (nm, [x0, x1], [y0, y1], [z0, z1], paint, lift = 0) => [
    face(nm, [[x0, y0, z1], [x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [x0, y1, z1]], paint),
    ...(lift ? [top(nm + '-t', z1, [x0, x1], [y0, y1], fill('#ffffff', lift))] : []),
    left(nm + '-l', y1, [x0, x1], [z0, z1], fill('#000000', 12)),
    right(nm + '-r', x1, [y0, y1], [z0, z1], fill('#000000', 27)),
  ];
  return { at, face, shaded, top, left, right, box };
}

// ---------- scene ----------
export function scene({ w, h, frames: T, fr = 30, name }) {
  const layers = [];
  // Sample fn every frame, linear in between. cut(t) marks a jump after frame t (hold, so players
  // rendering between frames never show a half-way value). Unchanged stretches are dropped.
  // tol > 0 also drops frames that straight lines between their neighbours reproduce within tol
  // (in the property's own units: px, degrees, percent). 0.3-0.5 usually shrinks a file 2-4x invisibly.
  function bake(fn, cut, tol = 0) {
    let all = [];
    for (let t = 0; t <= T; t++) all.push({ t, s: [].concat(fn(t)).map(r2) });
    if (tol > 0) {
      const kept = [all[0]];
      for (let i = 1; i < all.length - 1; i++) {
        const a = kept[kept.length - 1], b = all[i + 1];
        // keep frame i if any frame between the last kept one and i+1 strays from the straight line
        const off = all.slice(all.indexOf(a) + 1, i + 1).some(m => m.s.some((v, j) => Math.abs(v - (a.s[j] + (b.s[j] - a.s[j]) * (m.t - a.t) / (b.t - a.t))) > tol));
        if (off || (cut && cut(all[i].t))) kept.push(all[i]);
      }
      kept.push(all[all.length - 1]);
      all = kept;
    }
    const same = (a, b) => a && b && a.s.join() === b.s.join();
    const ks = all.filter((k, i) => !(same(k, all[i - 1]) && same(k, all[i + 1])));
    if (ks.length === 2 && same(ks[0], ks[1])) return S(ks[0].s.length === 1 ? ks[0].s[0] : ks[0].s);
    return { a: 1, k: ks.map((k, i) => (i === ks.length - 1 ? k : cut && cut(k.t) ? { ...k, h: 1 } : { ...k, ...LIN })) };
  }
  const bakePath = fn => ({ a: 1, k: Array.from({ length: T + 1 }, (_, t) => (t === T ? { t, s: [fn(t)] } : { t, s: [fn(t)], i: { x: 1, y: 1 }, o: { x: 0, y: 0 } })) });
  const lin = (a, b) => ({ a: 1, k: [{ t: 0, s: [].concat(a), ...LIN }, { t: T, s: [].concat(b) }] });
  // Layers are created back-to-front; shapes inside a layer are also listed back-to-front.
  const add = (nm, ty, ks, parent, extra) => {
    const L = { ddd: 0, ind: layers.length + 1, ty, nm, sr: 1, ks: tf(ks), ao: 0, ip: 0, op: T, st: 0, bm: 0, ...extra };
    if (parent) L.parent = parent.ind;
    layers.push(L);
    return L;
  };
  // { matte: [groups] } shows the layer only inside those shapes: a chart that grows inside a monitor, dots inside a
  // speech bubble. The window is a layer of its own ("<nm>-window") on the same parent, so it stays with the frame
  // while this layer moves; matteKs gives it a transform when the window itself has to move.
  function layer(nm, shapes, ks, parent, { matte, matteKs } = {}) {
    if (matte) {
      assert(shapes, `layer "${nm}": only a shape layer can sit behind a matte`);
      const content = layer(nm, shapes, ks, parent);
      content.tt = 1; // alpha matte: the next layer up is the window
      layer(nm + '-window', matte, matteKs, parent).td = 1;
      return content;
    }
    if (!shapes) return add(nm, 3, ks, parent);
    // a layer's list is flipped into Lottie's order, so a bare [path, fill] would become [fill, path] and draw
    // nothing (silently). Requiring groups keeps every path next to its own fill: g(name, [path, fill]).
    const bare = shapes.find(x => x.ty !== 'gr');
    if (bare) throw new Error(`layer "${nm}": wrap shapes in g(name, [path, fill]) — found a bare "${bare.ty}" item`);
    return add(nm, 4, ks, parent, { shapes: shapes.slice().reverse() });
  }
  // ---------- media: a picture, a line of text, a sound ----------
  // The files travel inside the .lottie (i/ images, f/ fonts, u/ sounds); writeDotLottie packs them. Paths are
  // files on disk (a string or a URL). See references/dotlottie-features.md for when media is worth its weight.
  const assets = [], fonts = [], files = {}; // files: path inside the .lottie -> file on disk
  const bundle = (folder, file) => {
    const from = file instanceof URL ? fileURLToPath(file) : resolve(file), inside = `${folder}/${basename(from)}`;
    assert(!files[inside] || files[inside] === from, `two different files are both named ${basename(from)}: rename one`);
    files[inside] = from;
    return basename(from);
  };
  // [w, h] is the size the picture is drawn at. Like el/rc, the layer's position is the picture's centre.
  function image(nm, file, [iw, ih], ks = {}, parent) {
    const id = 'image_' + assets.length;
    assets.push({ id, w: iw, h: ih, u: '/i/', p: bundle('i', file), e: 0 });
    return add(nm, 2, { a: [iw / 2, ih / 2], ...ks }, parent, { refId: id });
  }
  // Text is set in Pretendard unless you say otherwise: text() finds Pretendard-Regular (or { font: 'Pretendard-Bold' },
  // any weight) on this machine and packs only the letters used. For another typeface, name it with a file first:
  // font('Brand', 'Brand.ttf'), then { font: 'Brand' }. font(name) without a file leaves it to the player's built-in
  // font, which has Latin letters only (no Hangul), unless the page registers one: DotLottie.registerFont(name, url).
  const glyphs = {}; // font file inside the .lottie -> the letters set in it
  const font = (name, file) => { fonts.push({ fName: name, fFamily: name, fStyle: 'Regular', ascent: 75, fPath: file ? bundle('f', file) : '', origin: file ? 3 : 0 }); return name; };
  // The layer's position is on the text's baseline; `align` says which end of the line sits there.
  function text(nm, string, { font: f = 'Pretendard-Regular', size = 48, color = '#000000', align = 'center' } = {}, ks, parent) {
    if (!fonts.some(x => x.fName === f) && f.startsWith('Pretendard-')) font(f, findFont(f));
    const declared = fonts.find(x => x.fName === f);
    assert(declared, `text "${nm}": declare the font first with font('${f}', file?)`);
    if (declared.fPath) glyphs['f/' + declared.fPath] = (glyphs['f/' + declared.fPath] ?? '') + string;
    const doc = { s: size, f, t: string, j: { left: 0, right: 1, center: 2 }[align], tr: 0, lh: r2(size * 1.2), ls: 0, fc: hex(color) };
    return add(nm, 5, ks, parent, { t: { d: { k: [{ s: doc, t: 0 }] }, p: {}, m: { g: 1, a: S([0, 0]) }, a: [] } });
  }
  // Plays while the playhead is between `from` and `to` (frames). Browsers only let sound start after the visitor
  // has clicked or tapped the page, so tie it to a press, not to autoplay.
  function sound(nm, file, { from = 0, to = T, level = 100 } = {}) {
    const id = 'sound_' + assets.length;
    assets.push({ id, u: '/u/', p: bundle('u', file), e: 0 });
    return add(nm, 6, {}, null, { refId: id, au: { lv: S([level, level]) }, ip: from, op: to, st: from });
  }
  // markers: [[name, startFrame, durationFrames], ...] — named segments a state machine can play
  const toJSON = (markers = []) => {
    const doc = { v: '5.7.0', fr, ip: 0, op: T, w, h, nm: name, ddd: 0, assets, layers: layers.slice().reverse(), markers: markers.map(([cm, tm, dr]) => ({ cm, tm, dr })) };
    // every slotted property is listed at the root with its default value, as the Lottie slots spec asks
    const slots = {};
    (function walk(o) { if (!o || typeof o !== 'object') return; if (o.sid && o.k !== undefined) { const { sid, ...p } = o; slots[sid] ??= { p }; } for (const k in o) walk(o[k]); })(doc.layers);
    if (Object.keys(slots).length) doc.slots = slots;
    if (fonts.length) doc.fonts = { list: fonts };
    Object.defineProperty(doc, 'files', { value: files }); // not part of the JSON: writeDotLottie reads these two
    Object.defineProperty(doc, 'glyphs', { value: glyphs });
    return doc;
  };
  return { T, layers, bake, bakePath, lin, layer, image, font, text, sound, toJSON };
}

// Where an installed font lives: a fonts/ folder next to this file, $LOTTIE_FONTS, then the usual user and system folders.
function findFont(name) {
  const dirs = [fileURLToPath(new URL('./fonts', import.meta.url)), process.env.LOTTIE_FONTS, join(homedir(), 'Library/Fonts'), '/Library/Fonts',
    join(homedir(), '.local/share/fonts'), join(homedir(), '.fonts'), join(process.env.LOCALAPPDATA ?? '', 'Microsoft/Windows/Fonts'), 'C:/Windows/Fonts'].filter(Boolean);
  const hit = dirs.flatMap(d => ['.otf', '.ttf'].map(ext => join(d, name + ext))).find(existsSync);
  assert(hit, `${name} is not installed. Install Pretendard (https://github.com/orioncactus/pretendard, or: brew install --cask font-pretendard), `
    + `put ${name}.otf in a fonts/ folder next to lib.mjs, or name your own font: font('Brand', 'Brand.ttf')`);
  return hit;
}
// Packs only the letters used (subset-font.py, which needs fontTools). Returns false when that cannot run.
function subsetFont(from, to, letters) {
  const script = fileURLToPath(new URL('./subset-font.py', import.meta.url)), args = [script, from, to, [...new Set(letters)].join(''), 'Lottie Text'];
  for (const [cmd, pre] of [['python3', []], ['python', []], ['py', []], ['uvx', ['-q', '--with', 'fonttools', 'python']]]) { // py, python: Windows
    try { execFileSync(cmd, [...pre, ...args], { stdio: 'ignore' }); return true; } catch { /* try the next way */ }
  }
  console.log(`${basename(from)}: packed whole (${(statSync(from).size / 1048576).toFixed(1)} MB). To pack only the letters used, keep subset-font.py next to lib.mjs and install fontTools (pip install fonttools)`);
  return false;
}

// ---------- state machine pieces (dotLottie v2) ----------
// A state plays one named segment; transitions leave it when their guard passes.
export const playback = (name, transitions, extra) => ({ name, type: 'PlaybackState', animation: '', autoplay: true, segment: name, transitions, ...extra });
export const onEvent = (inputName, toState) => ({ type: 'Transition', toState, guards: [{ type: 'Event', inputName }] });
export const onBool = (inputName, compareTo, toState) => ({ type: 'Transition', toState, guards: [{ type: 'Boolean', inputName, conditionType: 'Equal', compareTo }] });
export const fire = inputName => [{ type: 'Fire', inputName }];
// A two-way switch on one boolean input, flipped by a press anywhere on the canvas (the host page can set it too).
// With only onSegment, turning off plays that segment in reverse. "rest" shows frame 0 without playing.
export function toggleMachine(input, onSegment, offSegment) {
  const st = (name, extra, transitions) => ({ name, type: 'PlaybackState', animation: '', ...extra, transitions });
  return {
    initial: 'rest',
    states: [
      st('rest', {}, [onBool(input, true, 'on')]),
      st('on', { autoplay: true, segment: onSegment }, [onBool(input, false, 'off')]),
      st('off', { autoplay: true, ...(offSegment ? { segment: offSegment } : { segment: onSegment, mode: 'Reverse' }) }, [onBool(input, true, 'on')]),
    ],
    interactions: [{ type: 'PointerDown', actions: [{ type: 'Toggle', inputName: input }] }],
    inputs: [{ type: 'Boolean', name: input, value: false }],
  };
}
export const events = (...names) => names.map(name => ({ type: 'Event', name }));
// Data-driven: the animation's position follows a number the page sets (0-100) — a gauge, a progress ring, a chart
// bar. Author the timeline so that frame = value, then: player.stateMachineSetNumericInput(input, 62).
// The state re-enters itself whenever the number differs from the one it last showed.
// (dotlottie-web 0.83 reads SetProgress as 0-100, although the spec text says 0-1.)
export function followInput(input = 'value', initial = 0) {
  const shown = input + '_shown', ref = name => '$' + name;
  return {
    initial: 'follow',
    states: [{ name: 'follow', type: 'PlaybackState', animation: '', autoplay: false,
      entryActions: [{ type: 'SetNumeric', inputName: shown, value: ref(input) }, { type: 'SetProgress', value: ref(input) }],
      transitions: [{ type: 'Transition', toState: 'follow', guards: [{ type: 'Numeric', inputName: input, conditionType: 'NotEqual', compareTo: ref(shown) }] }] }],
    interactions: [],
    inputs: [{ type: 'Numeric', name: input, value: initial }, { type: 'Numeric', name: shown, value: -1 }],
  };
}

// ---------- checks + output ----------
// Every animated property must end where it starts, unless its path matches `except` (e.g. scrolling layers).
export function assertLoops(doc, except = /$^/) {
  const drift = [];
  (function walk(o, path) {
    if (!o || typeof o !== 'object') return;
    if (o.a === 1 && Array.isArray(o.k) && typeof o.k[0].s[0] === 'number') {
      const a = o.k[0].s, b = o.k[o.k.length - 1].s;
      if (a.some((x, i) => Math.abs(x - b[i]) > (path.endsWith('.r') ? 0 : 1) && Math.abs(Math.abs(x - b[i]) % 360) > 1)) drift.push(path);
    }
    for (const k in o) walk(o[k], path + '.' + (o[k]?.nm || k));
  })(doc, '');
  assert.deepStrictEqual(drift.filter(p => !except.test(p)), [], 'properties that do not loop');
}
// The player jumps straight to a segment's first frame when the state changes, so frames that hand over
// to each other must show the same picture. Pass those frames, e.g. the idle start and the end of "press".
// `except` skips paths that are invisible at those frames anyway (e.g. /sparks/ while their opacity is 0).
export function assertSamePose(doc, frames, except = /$^/) {
  (function walk(o, path) {
    if (!o || typeof o !== 'object') return;
    if (o.a === 1 && Array.isArray(o.k) && !except.test(path)) {
      const at = f => {
        const i = o.k.findLastIndex(k => k.t <= f), k0 = o.k[Math.max(i, 0)], k1 = o.k[i + 1];
        assert(i < 0 || !k1 || k0.t === f || k0.h || JSON.stringify(k0.s) === JSON.stringify(k1.s), `${path} is still moving at frame ${f}`);
        return JSON.stringify(path.endsWith('.r') ? k0.s.map(v => ((v % 360) + 360) % 360) : k0.s); // two full turns look like none
      };
      for (const f of frames) assert.equal(at(f), at(frames[0]), `${path} at frame ${f} differs from frame ${frames[0]}`);
    }
    for (const k in o) walk(o[k], path + '.' + (o[k]?.nm || k));
  })(doc, '');
}
// A state machine is only as good as its references: segments, target states, inputs and layers must exist.
export function assertStateMachine(doc, machine) {
  const names = a => new Set(a.map(x => x.name ?? x.nm ?? x.cm));
  const states = names(machine.states), inputs = names(machine.inputs), segs = names(doc.markers), layerNames = names(doc.layers);
  assert(states.has(machine.initial), `initial state "${machine.initial}" is not defined`);
  for (const s of machine.states) {
    assert(!s.segment || segs.has(s.segment), `state "${s.name}" plays missing segment "${s.segment}"`);
    for (const t of s.transitions) {
      assert(states.has(t.toState), `state "${s.name}" goes to missing state "${t.toState}"`);
      for (const gd of t.guards ?? []) assert(inputs.has(gd.inputName), `guard uses missing input "${gd.inputName}"`);
    }
  }
  for (const i of machine.interactions) {
    assert(!i.layerName || layerNames.has(i.layerName), `interaction targets missing layer "${i.layerName}"`);
    assert(!i.stateName || states.has(i.stateName), `interaction watches missing state "${i.stateName}"`);
    for (const a of i.actions) assert(!a.inputName || inputs.has(a.inputName), `action uses missing input "${a.inputName}"`);
  }
  // every state must be reachable, and must offer a way out unless it loops or is marked final
  const seen = new Set([machine.initial, ...machine.states.filter(s => s.type === 'GlobalState').map(s => s.name)]);
  for (const name of seen) for (const t of machine.states.find(s => s.name === name).transitions) seen.add(t.toState);
  for (const s of machine.states) {
    assert(seen.has(s.name), `state "${s.name}" can never be reached`);
    assert(s.transitions.length || s.loop || s.final, `state "${s.name}" has no way out (add a transition, or mark it final)`);
  }
}
const stringify = doc => { const json = JSON.stringify(doc); assert(!json.includes('null'), 'NaN or undefined leaked into the animation'); return json; };
export function writeJSON(url, doc) {
  assert(!Object.keys(doc.files ?? {}).length, 'this animation uses image, font or sound files: they only travel in a .lottie (writeDotLottie)');
  const json = stringify(doc);
  writeFileSync(url, json);
  console.log(`${fileURLToPath(url).split('/').pop()}: ${(json.length / 1024).toFixed(0)} KB, ${doc.layers.length} layers`);
}
// Theme rules (dotLottie v2): each replaces one slotted property. A theme is a list of rules.
export const themeColor = (id, c) => ({ id, type: 'Color', value: hex(c) });
export const themeScalar = (id, value) => ({ id, type: 'Scalar', value });
export const themeVector = (id, value) => ({ id, type: 'Vector', value });
// dotLottie v2: a zip with manifest.json, a/<id>.json animations, s/<id>.json state machines and t/<id>.json themes.
//   writeDotLottie(url, doc)                                 one animation
//   writeDotLottie(url, { idle: docA, success: docB })       several animations in one file (player.loadAnimation(id))
//   writeDotLottie(url, doc, { button: machine }, { dark: [themeColor('ink', '#ffffff')] })
// Pictures, fonts and sounds a scene added with image() / font() / sound() are packed in as i/, f/ and u/.
export function writeDotLottie(url, docs, machines = {}, themes = {}) {
  const out = fileURLToPath(url), dir = mkdtempSync(join(tmpdir(), 'lottie-'));
  const animations = docs.layers ? { animation: docs } : docs, ids = Object.keys(animations);
  const all = Object.values(animations), merged = { markers: all.flatMap(d => d.markers ?? []), layers: all.flatMap(d => d.layers) };
  const slotIds = new Set(all.flatMap(d => Object.keys(d.slots ?? {})));
  mkdirSync(join(dir, 'a'));
  for (const [id, doc] of Object.entries(animations)) writeFileSync(join(dir, 'a', `${id}.json`), stringify(doc));
  const themeIds = Object.keys(themes);
  const manifest = { version: '2', generator: 'lottie-maker', animations: ids.map(id => ({ id, ...(themeIds.length ? { themes: themeIds } : {}) })) };
  if (themeIds.length) {
    mkdirSync(join(dir, 't'));
    manifest.themes = themeIds.map(id => ({ id }));
    for (const [id, rules] of Object.entries(themes)) {
      for (const r of rules) assert(slotIds.has(r.id), `theme "${id}" sets slot "${r.id}", which no property in the animation is tagged with`);
      writeFileSync(join(dir, 't', `${id}.json`), JSON.stringify({ rules }));
    }
  }
  if (Object.keys(machines).length) {
    mkdirSync(join(dir, 's'));
    manifest.stateMachines = Object.keys(machines).map(id => ({ id }));
    for (const [id, m] of Object.entries(machines)) { assertStateMachine(merged, m); writeFileSync(join(dir, 's', `${id}.json`), JSON.stringify(m)); }
  }
  const media = Object.assign({}, ...all.map(d => d.files));
  const letters = {};
  for (const d of all) for (const [inside, used] of Object.entries(d.glyphs ?? {})) letters[inside] = (letters[inside] ?? '') + used;
  for (const [inside, from] of Object.entries(media)) {
    mkdirSync(join(dir, dirname(inside)), { recursive: true });
    if (!(letters[inside] && subsetFont(from, join(dir, inside), letters[inside]))) copyFileSync(from, join(dir, inside));
  }
  writeFileSync(join(dir, 'manifest.json'), JSON.stringify(manifest));
  rmSync(out, { force: true });
  const tops = ['manifest.json', 'a', ...(manifest.stateMachines ? ['s'] : []), ...(manifest.themes ? ['t'] : []), ...new Set(Object.keys(media).map(f => dirname(f)))];
  const walk = rel => (statSync(join(dir, rel)).isDirectory() ? readdirSync(join(dir, rel)).sort().flatMap(f => walk(`${rel}/${f}`)) : [[rel, readFileSync(join(dir, rel))]]);
  zipFiles(out, tops.flatMap(walk));
  rmSync(dir, { recursive: true });
  const n = all.reduce((k, d) => k + d.layers.length, 0);
  console.log(`${basename(out)}: ${ids.length > 1 ? ids.length + ' animations, ' : ''}${n} layers, ${Object.keys(machines).length} state machine(s)${themeIds.length ? `, ${themeIds.length} theme(s)` : ''}${Object.keys(media).length ? `, ${Object.keys(media).length} media file(s)` : ''}`);
}

// ---------- zip, Chrome: Node only, so the same scripts run on macOS, Windows and Linux ----------
const CRC = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xEDB88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
const crc32 = b => { let c = ~0; for (const x of b) c = CRC[(c ^ x) & 255] ^ (c >>> 8); return ~c >>> 0; };
// Writes a zip of [[name inside, Buffer], ...] (deflate, UTF-8 names, fixed 1980-01-01 date: same input, same bytes).
export function zipFiles(out, files) {
  const body = [], central = []; let at = 0;
  for (const [name, data] of files) {
    const n = Buffer.from(name), z = deflateRawSync(data, { level: 9 }), crc = crc32(data);
    const local = Buffer.alloc(30), entry = Buffer.alloc(46);
    local.writeUInt32LE(0x04034b50, 0); entry.writeUInt32LE(0x02014b50, 0); entry.writeUInt16LE(20, 4);
    for (const [b, o] of [[local, 4], [entry, 6]]) {
      b.writeUInt16LE(20, o); b.writeUInt16LE(0x800, o + 2); b.writeUInt16LE(8, o + 4); b.writeUInt16LE(0x21, o + 8);
      b.writeUInt32LE(crc, o + 10); b.writeUInt32LE(z.length, o + 14); b.writeUInt32LE(data.length, o + 18); b.writeUInt16LE(n.length, o + 22);
    }
    entry.writeUInt32LE(at, 42);
    body.push(local, n, z); central.push(entry, n); at += 30 + n.length + z.length;
  }
  const dir = Buffer.concat(central), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(dir.length, 12); end.writeUInt32LE(at, 16);
  writeFileSync(out, Buffer.concat([...body, dir, end]));
}
// Reads a zip (stored or deflate) into { name inside: Buffer }.
export function unzipFiles(path) {
  const b = readFileSync(path), e = b.lastIndexOf(Buffer.from([0x50, 0x4b, 5, 6])), out = {};
  assert(e >= 0, `${path} is not a zip`);
  for (let i = 0, p = b.readUInt32LE(e + 16); i < b.readUInt16LE(e + 10); i++) {
    const nl = b.readUInt16LE(p + 28), off = b.readUInt32LE(p + 42), size = b.readUInt32LE(p + 20);
    const start = off + 30 + b.readUInt16LE(off + 26) + b.readUInt16LE(off + 28), raw = b.subarray(start, start + size);
    out[b.toString('utf8', p + 46, p + 46 + nl)] = b.readUInt16LE(p + 10) === 8 ? inflateRawSync(raw) : Buffer.from(raw);
    p += 46 + nl + b.readUInt16LE(p + 30) + b.readUInt16LE(p + 32);
  }
  return out;
}
// Chrome or Chromium, or Edge (always there on Windows). $CHROME wins.
export function findChrome() {
  const win = ['PROGRAMFILES', 'PROGRAMFILES(X86)', 'LOCALAPPDATA'].map(k => process.env[k]).filter(Boolean)
    .flatMap(b => [join(b, 'Google', 'Chrome', 'Application', 'chrome.exe'), join(b, 'Microsoft', 'Edge', 'Application', 'msedge.exe')]);
  return [process.env.CHROME, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Chromium.app/Contents/MacOS/Chromium',
    ...win, '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find(p => p && existsSync(p));
}
