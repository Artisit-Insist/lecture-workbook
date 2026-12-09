/* 반응하는 아이콘: 실습 장의 복사·완료·타이머 아이콘. 듣기만 하고 실습 동작은 바꾸지 않는다.
   빌드가 아이콘 자리(.ico[data-icon])에 정지 그림(svg)을 먼저 넣어 둔다. 재생기가 3초 안에 뜨면
   html.wb-player 를 붙여 canvas 를 보이고 svg 를 숨긴다. 모션 줄이기·?noplayer=1 이면 재생기를 띄우지 않는다.
   정지 그림도 상태를 따른다(.ico.on, 타이머 호). canvas 의 data-v 는 재생기에 마지막으로 보낸 값. */
(function () {
  "use strict";
  var WB = window.WB, root = document.documentElement;
  var spans = Array.prototype.slice.call(document.querySelectorAll(".ico[data-icon]"));
  if (!WB || !spans.length) return;
  var SIZE = { copy: 28, done: 40, timer: 88 };
  var DONE_END = 21.9; // done 구간(0~22)의 끝: 저장된 완료로 열 때 모션 없이 여기로 간다

  /* ---- 상태: 정지 그림을 칠하고, 재생기가 있으면 입력을 보낸다 ---- */
  function paintSvg(s) {
    if (s.dataset.icon !== "timer") { s.classList.toggle("on", !!s._v); return; }
    var v = s._v, arc = s.querySelector(".arc"), hand = s.querySelector(".hand");
    // 12시에서 시계 방향으로 지난 몫은 비우고, 바늘에서 12시까지 남은 몫을 칠한다 (pathLength 100)
    if (arc) { arc.setAttribute("stroke-dasharray", v + " 100"); arc.setAttribute("stroke-dashoffset", String(v - 100)); }
    if (hand) hand.setAttribute("transform", "rotate(" + ((100 - v) * 3.6) + " 12 13.5)");
  }
  function send(s, still) {
    var p = s._p, v = s._v;
    if (!p) return;
    try {
      if (s.dataset.icon === "timer") p.stateMachineSetNumericInput("value", v);
      else {
        // 복사 아이콘 선은 버튼 글자색을 따른다: 복사한 블록의 버튼은 투명 바탕에 초록 글자라 기본 먹색이 묻힌다
        if (s.dataset.icon === "copy") p.setColorSlot("ink", cssColor(s.closest(".blk.is-done") ? "--okl" : "--ink"));
        p.stateMachineSetBooleanInput("on", !!v);
        if (still && v && s.dataset.icon === "done") p.setFrame(DONE_END);
      }
      s._c.dataset.v = typeof v === "number" ? String(v) : (v ? "on" : "off");
    } catch (e) {}
  }
  function cssColor(name) { return rgba(getComputedStyle(root).getPropertyValue(name)) || [0, 0, 0, 1]; }
  function rgba(hex) { // #rgb, #rrggbb, #rrggbbaa → [r,g,b,a] 0~1
    var h = String(hex || "").trim().replace(/^#/, "");
    if (h.length === 3) h = h.replace(/./g, "$&$&");
    if (!/^([0-9a-f]{6}|[0-9a-f]{8})$/i.test(h)) return null;
    return (h + (h.length === 6 ? "ff" : "")).match(/../g).map(function (x) { return parseInt(x, 16) / 255; });
  }
  function set(s, v, still) {
    if (!s || s._v === v) return;
    s._v = v;
    paintSvg(s);
    send(s, still);
  }
  var icoIn = function (el, sel) { return el && el.querySelector(sel + " .ico[data-icon]"); };
  var pressed = function (b) { return b.getAttribute("aria-pressed") === "true"; };

  // 처음 값: 완료는 엔진이 이미 저장값으로 칠해 둔 aria-pressed, 타이머는 가득(100)
  spans.forEach(function (s) {
    var k = s.dataset.icon;
    s._v = k === "timer" ? 100 : k === "done" ? pressed(s.closest(".btn-done")) : false;
    paintSvg(s);
  });

  WB.on("copied", function (d) {
    var s = icoIn(d.el, ".btn-copy");
    if (!s) return;
    clearTimeout(s._t);
    set(s, true);
    s._t = setTimeout(function () { set(s, false); }, 1600); // 버튼 글 "복사됨" 과 같은 1.6초
  });
  WB.on("done", function (d) { set(icoIn(document.getElementById(d.lab), ".btn-done"), !!d.on); });
  WB.on("timer", function (d) {
    if (d.total > 0) set(d.el.querySelector(".ico[data-icon]"), Math.round(d.left / d.total * 100));
  });
  // 이벤트 없이 다시 칠한 완료(저장값 되살리기)는 모션 없이 따라간다
  if (window.MutationObserver) {
    new MutationObserver(function (ms) {
      ms.forEach(function (m) {
        if (m.target.matches(".btn-done")) set(m.target.querySelector(".ico[data-icon]"), pressed(m.target), true);
      });
    }).observe(document.getElementById("labv") || document.body, { subtree: true, attributes: true, attributeFilter: ["aria-pressed"] });
  }

  /* ---- 재생기 ---- */
  var reduce = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (reduce || /[?&]noplayer=1(&|$)/.test(location.search) || !window.DotLottie) return;

  function json(id) { try { return JSON.parse(document.getElementById(id).textContent); } catch (e) { return null; } }
  function bytes(b64) { var b = atob(b64), u = new Uint8Array(b.length); for (var i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; }
  function load(s, D, icons, mark) {
    return new Promise(function (ok, no) {
      var k = s.dataset.icon, dpr = Math.min(2, window.devicePixelRatio || 1);
      if (!icons[k]) return no(new Error("아이콘 없음: " + k));
      var c = document.createElement("canvas");
      c.dataset.icon = k;
      c.setAttribute("aria-hidden", "true");
      c.width = c.height = Math.round(SIZE[k] * dpr);
      s.appendChild(c);
      var p = new D({ canvas: c, data: bytes(icons[k]).buffer, autoplay: false, loop: false });
      p.addEventListener("loadError", function (e) { no(e && e.error); });
      p.addEventListener("load", function () {
        try {
          if (!p.stateMachineLoad("icon") || !p.stateMachineStart()) return no(new Error("상태 머신 없음: " + k));
          if (mark) p.setColorSlot("accent", mark);
          s._p = p;
          s._c = c;
          send(s, true); // 지금 상태를 모션 없이
          ok();
        } catch (e) { no(e); }
      });
    });
  }

  try {
    var D = window.DotLottie, icons = json("wb-icons"), wasm = json("wb-wasm");
    if (!icons || !wasm) return;
    D.setWasmUrl(URL.createObjectURL(new Blob([bytes(wasm)], { type: "application/wasm" })));
    var mark = rgba(getComputedStyle(root).getPropertyValue("--mark"));
    var late = false, timer = setTimeout(function () { late = true; }, 3000);
    Promise.all(spans.map(function (s) { return load(s, D, icons, mark); })).then(function () {
      clearTimeout(timer);
      if (!late) root.classList.add("wb-player");
    }).catch(function (e) { clearTimeout(timer); console.warn("아이콘 재생기를 쓰지 않습니다:", e); });
  } catch (e) { console.warn("아이콘 재생기를 쓰지 않습니다:", e); }
})();
