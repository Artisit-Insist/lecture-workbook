/* 장 넘김·길 안내 엔진. 전역 WB 하나만 만든다. 외부 요청 없음. */
(function () {
  "use strict";
  var $ = function (s) { return document.querySelector(s); };
  var $$ = function (s) { return Array.prototype.slice.call(document.querySelectorAll(s)); };

  var data = JSON.parse(document.getElementById("wb-seq").textContent);
  var seq = data.seq || [];
  var meta = { id: data.id, title: data.title, org: data.org, total: data.total, parts: data.parts };

  /* ---- 저장: 절대 예외를 던지지 않는다. 막히면 메모리에만 둔다 ---- */
  var noStore = new URLSearchParams(location.search).get("nostore") === "1";
  var pre = "wb:" + data.id + ":", mem = {};
  function ls() { if (noStore) throw new Error("저장 막힘"); return window.localStorage; }
  var store = {
    get: function (k, d) {
      var v = null, ok = false;
      try { v = ls().getItem(pre + k); ok = true; } catch (e) {}
      if (!ok) v = mem[k]; // 메모리는 저장소가 막혔을 때만: 지워진 키가 메모리에서 되살아나지 않게
      if (v == null) return d;
      try { return JSON.parse(v); } catch (e) { return d; }
    },
    set: function (k, v) {
      var s = JSON.stringify(v);
      mem[k] = s;
      try { ls().setItem(pre + k, s); } catch (e) {}
    }
  };

  /* ---- 이벤트 ---- */
  var subs = {};
  function on(name, fn) { (subs[name] = subs[name] || []).push(fn); }
  function emit(name, d) {
    (subs[name] || []).forEach(function (fn) { try { fn(d); } catch (e) { console.error(e); } });
  }

  var el = {
    stage: $("#stage"), view: $("#view"), labv: $("#labv"), pill: $("#pill"), sr: $("#sr"),
    prev: $("#prev"), next: $("#next"), wipe: $("#wipe"), toast: $("#toast"), scrim: $("#scrim"),
    dl: $("#dl"), dh: $("#dh"), q: $("#q")
  };
  var ticks = $$("#prog .tk[data-go]");
  var reduced = function () { return window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches; };

  var place = function (e) { return e.t === "s" ? "교안 " + e.pg + "쪽" : "실습 " + e.no; };
  var pillText = function (e) { return e.t === "s" ? "교안 " + e.pg + " / " + meta.total + "쪽" : "실습 " + e.no; };
  var hashOf = function (e) { return e.t === "s" ? "#" + e.pg : "#p" + e.no; };
  var sectionOf = function (e) { return e && document.getElementById(e.id); };

  var home = $("#home"); // 상단 막대의 강의 제목. 누르면 첫 장
  if (home && meta.title) { home.textContent = meta.title; home.setAttribute("aria-label", "첫 장으로 — " + meta.title); }
  ticks.forEach(function (t) {
    var e = seq[+t.dataset.go];
    if (e) t.setAttribute("aria-label", place(e) + " · " + e.title);
  });

  /* ---- 무대 맞춤: 1920×1080 을 #view 안에 가운데로 ---- */
  function fit() {
    if (!el.stage || !el.view || el.view.hidden) return;
    var w = el.view.clientWidth, h = el.view.clientHeight;
    if (!w || !h) return;
    var s = Math.min(w / 1920, h / 1080);
    el.stage.style.width = "1920px";
    el.stage.style.height = "1080px";
    el.stage.style.transformOrigin = "0 0";
    el.stage.style.transform = "translate(" + (w - 1920 * s) / 2 + "px," + (h - 1080 * s) / 2 + "px) scale(" + s + ")";
  }
  window.addEventListener("resize", fit);

  /* ---- 해시 ---- */
  function fromHash(h) {
    var s = h.replace(/^#/, ""), m, i;
    try { s = decodeURIComponent(s); } catch (e) {}
    if (/^\d+$/.test(s)) {
      for (i = 0; i < seq.length; i++) if (seq[i].t === "s" && seq[i].pg === +s) return i;
    } else if ((m = /^p(\d+)$/.exec(s))) {
      for (i = 0; i < seq.length; i++) if (seq[i].t === "l" && +seq[i].no === +m[1]) return i;
    }
    return -1;
  }
  function syncHash() {
    var h = hashOf(seq[cur]);
    if (location.hash !== h) { try { history.replaceState(null, "", h); } catch (e) {} }
  }

  /* ---- 가림막: 교안↔실습이 바뀔 때만, 넘김을 막지 않는다 ---- */
  var wipeT;
  function wipe() {
    if (reduced() || !el.wipe) return;
    clearTimeout(wipeT);
    el.wipe.style.pointerEvents = "none";
    el.wipe.hidden = false;
    if (el.wipe.animate) el.wipe.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 420, easing: "ease-out" });
    wipeT = setTimeout(function () { el.wipe.hidden = true; }, 420);
  }

  /* ---- 버튼 문구 ---- */
  function labels(n) {
    var e = seq[n], p = seq[n - 1], x = seq[n + 1];
    var prev = !p ? "‹ 이전" : e.t === "l" ? (p.t === "s" ? "‹ 교안 " + p.pg + "쪽" : "‹ 실습 " + p.no) : "‹ 이전";
    var next = !x ? "끝" : x.t === "l" ? "실습 " + x.no + " 시작 ▶" : e.t === "l" ? "교안 " + x.pg + "쪽 ›" : "다음 ›";
    return [prev, next];
  }

  /* ---- 장 보여 주기 ---- */
  var cur = -1, saveLast = true;
  function show(n) {
    var old = cur, oe = seq[old], e = seq[n], sec = sectionOf(e), osec = sectionOf(oe);
    if (oe && oe.t !== e.t) wipe();
    if (osec && osec !== sec) { osec.hidden = true; osec.classList.remove("play"); }
    cur = n;
    if (sec) {
      sec.hidden = false;
      sec.classList.remove("play");
      requestAnimationFrame(function () { if (cur === n) sec.classList.add("play"); });
    }
    var lab = e.t === "l";
    document.body.classList.toggle("m-lab", lab);
    document.body.classList.toggle("m-lec", !lab);
    if (el.view) el.view.hidden = lab;
    if (el.labv) { el.labv.hidden = !lab; if (lab) el.labv.scrollTop = 0; }
    fit();
    ticks.forEach(function (t) {
      var k = +t.dataset.go;
      t.classList.toggle("on", k === n);
      t.classList.toggle("seen", k < n);
      if (k === n) t.setAttribute("aria-current", "true"); else t.removeAttribute("aria-current");
    });
    var p = pillText(e);
    if (el.pill) el.pill.textContent = p;
    if (el.sr) el.sr.textContent = p;
    var lb = labels(n);
    if (el.prev) { el.prev.textContent = lb[0]; el.prev.disabled = n === 0; }
    if (el.next) { el.next.textContent = lb[1]; el.next.disabled = n === seq.length - 1; }
    if (saveLast) store.set("last", n);
    saveLast = true;
    emit("show", { n: n, entry: e, el: sec, prev: old });
  }
  function go(n) {
    if (!seq.length) return 0;
    n = Math.max(0, Math.min(seq.length - 1, Math.round(+n) || 0));
    if (n !== cur) show(n);
    syncHash();
    return n;
  }

  /* ---- 알림 ---- */
  var toastT;
  function hideToast() { if (el.toast) el.toast.hidden = true; }
  function toast(text, act) {
    if (!el.toast) return;
    el.toast.textContent = "";
    var span = document.createElement("span");
    span.textContent = text;
    el.toast.appendChild(span);
    if (act && act.label) {
      var b = document.createElement("button");
      b.type = "button";
      b.textContent = act.label;
      b.addEventListener("click", function () { hideToast(); if (act.fn) act.fn(); });
      el.toast.appendChild(b);
    }
    el.toast.hidden = false;
    say(text); // 화면 읽기 알림은 #sr 하나로만 (#toast 에는 role 을 두지 않는다)
    clearTimeout(toastT);
    toastT = setTimeout(hideToast, act && act.label ? 12000 : 4500); // 버튼이 있으면 누를 시간을 넉넉히
  }

  /* ---- 서랍 ---- */
  var opener = null;
  function openDrawer() { return el.dl && !el.dl.hidden ? el.dl : el.dh && !el.dh.hidden ? el.dh : null; }
  function open(d, from) {
    if (!d) return;
    if (openDrawer()) close(true);
    opener = from || document.activeElement;
    d.hidden = false;
    if (el.scrim) el.scrim.hidden = false;
    (d === el.dl && el.q ? el.q : d).focus();
  }
  function close(keepOpener) {
    [el.dl, el.dh, el.scrim].forEach(function (x) { if (x) x.hidden = true; });
    if (!keepOpener && opener && opener.focus) opener.focus();
    if (!keepOpener) opener = null;
  }
  function filter() {
    var v = el.q.value.trim().toLowerCase();
    $$("#dl li[data-q]").forEach(function (li) {
      // data-q 에는 "실습" 낱말이 없어 버튼 글(예: "실습 01 · 제목")까지 함께 찾는다
      var t = (li.getAttribute("data-q") + " " + li.textContent).toLowerCase();
      li.hidden = !!v && t.indexOf(v) < 0;
    });
  }

  function fullscreen() {
    try {
      var p = document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen();
      if (p && p.catch) p.catch(function () {});
    } catch (e) {}
  }

  /* ---- 입력 ---- */
  function bind(sel, fn) { var x = $(sel); if (x) x.addEventListener("click", fn); }
  bind("#prev", function () { go(cur - 1); });
  bind("#next", function () { go(cur + 1); });
  bind("#home", function () { go(0); });
  bind("#bList", function () { open(el.dl, this); });
  bind("#bHelp", function () { open(el.dh, this); });
  bind("#bFs", fullscreen);
  bind("#scrim", function () { close(); });
  bind("#prog", function (ev) {
    var t = ev.target.closest && ev.target.closest("[data-go]");
    if (t) go(+t.dataset.go);
  });
  bind("#dl", function (ev) {
    var t = ev.target.closest && ev.target.closest("button[data-go]");
    if (t) { close(); go(+t.dataset.go); }
  });
  if (el.q) el.q.addEventListener("input", filter);

  document.addEventListener("keydown", function (ev) {
    if (ev.ctrlKey || ev.metaKey || ev.altKey) return;
    if (openDrawer()) {
      if (ev.key === "Escape") { ev.preventDefault(); close(); }
      return;
    }
    var t = ev.target;
    if (t && t.closest && (t.closest("input,textarea,select") || t.isContentEditable)) return;
    // 실습 장은 세로로 긴 페이지라 쪽 넘김 키는 스크롤에 맡긴다
    if (document.body.classList.contains("m-lab") && /^(PageDown|PageUp|Home|End)$/.test(ev.key)) return;
    // 한글 자판에서도 L·F 가 되도록 자판 위치(code)도 본다
    switch (ev.code === "KeyL" ? "l" : ev.code === "KeyF" ? "f" : ev.key) {
      case "ArrowRight": case "PageDown": go(cur + 1); break;
      case "ArrowLeft": case "PageUp": go(cur - 1); break;
      case "Home": go(0); break;
      case "End": go(seq.length - 1); break;
      case "l": case "L": open(el.dl, $("#bList")); break;
      case "?": open(el.dh, $("#bHelp")); break;
      case "f": case "F": fullscreen(); break;
      default: return;
    }
    ev.preventDefault();
  });

  // 쓸어넘기기: 가로 70px 이상, 세로의 1.5배 이상. 코드·표·가로로 스크롤되는 곳에서 시작하면 무시
  var sx = null, sy = 0;
  function scrollsX(n) {
    for (; n && n !== document.body && n.nodeType === 1; n = n.parentNode) {
      if (/^(PRE|TABLE)$/.test(n.tagName)) return true;
      var o = getComputedStyle(n).overflowX;
      if ((o === "auto" || o === "scroll") && n.scrollWidth > n.clientWidth) return true;
    }
    return false;
  }
  document.addEventListener("touchstart", function (ev) {
    var p = ev.touches[0];
    sx = ev.touches.length === 1 && !openDrawer() && !scrollsX(ev.target) ? p.clientX : null;
    sy = p.clientY;
  }, { passive: true });
  document.addEventListener("touchend", function (ev) {
    if (sx == null) return;
    var p = ev.changedTouches[0], dx = p.clientX - sx, dy = p.clientY - sy;
    sx = null;
    if (Math.abs(dx) >= 70 && Math.abs(dx) >= 1.5 * Math.abs(dy)) go(cur + (dx < 0 ? 1 : -1));
  }, { passive: true });

  window.addEventListener("hashchange", function () {
    var n = fromHash(location.hash);
    go(n < 0 ? 0 : n);
  });

  /* ---- 실습 장: 복사·직접 입력·체크·완료·타이머·내려받기 ----
     저장: "lab:<장 id>" = {b: [완료한 블록 data-i], c: [켜진 체크 data-c]}, "done" = [완료한 실습 장 id] */
  function say(t) { if (el.sr) el.sr.textContent = t; }
  function arr(v) { return Array.isArray(v) ? v : []; }
  function labSt(id) { var s = store.get("lab:" + id, null) || {}; return { b: arr(s.b), c: arr(s.c) }; }
  function doneList() { return arr(store.get("done", [])); }
  function flip(a, v, on) { var i = a.indexOf(v); if (on && i < 0) a.push(v); if (!on && i >= 0) a.splice(i, 1); return a; }
  function labNo(sec) { var e = seq[+sec.dataset.n]; return e ? e.no : sec.id.replace(/^p/, ""); }
  var pressed = function (x) { return x.getAttribute("aria-pressed") === "true"; };

  function paint(sec) {
    var st = labSt(sec.id), dn = doneList().indexOf(sec.id) >= 0;
    sec.querySelectorAll(".blk").forEach(function (b) {
      var on = st.b.indexOf(+b.dataset.i) >= 0, t = b.querySelector(".btn-typed");
      b.classList.toggle("is-done", on);
      if (t) t.setAttribute("aria-pressed", String(on));
    });
    sec.querySelectorAll(".chk").forEach(function (c) { c.setAttribute("aria-pressed", String(st.c.indexOf(+c.dataset.c) >= 0)); });
    var all = sec.querySelectorAll(".blk, .chk").length;
    var got = sec.querySelectorAll(".blk.is-done, .chk[aria-pressed=true]").length;
    var pn = sec.querySelector(".prog-n");
    if (pn) { pn.textContent = got + " / " + all; pn.parentNode.hidden = !all; }
    var d = sec.querySelector(".btn-done");
    if (d) {
      d.setAttribute("aria-pressed", String(dn));
      var l = d.querySelector(".lbl");
      if (l) l.textContent = dn ? "완료됨 · 취소" : "실습 완료로 표시";
    }
    $$('#prog .tk[data-go="' + sec.dataset.n + '"], #dl button[data-go="' + sec.dataset.n + '"]').forEach(function (x) {
      (x.classList.contains("tk") ? x : x.parentNode).classList.toggle("dn", dn);
    });
  }
  function setBlk(sec, i, on) { var st = labSt(sec.id); flip(st.b, i, on); store.set("lab:" + sec.id, st); paint(sec); }

  function copyText(text) {
    function fallback() {
      var ta = document.createElement("textarea"), f = document.activeElement, ok = false;
      ta.value = text;
      ta.setAttribute("readonly", "");
      ta.style.cssText = "position:fixed;left:0;top:0;opacity:0;pointer-events:none";
      document.body.appendChild(ta);
      ta.select();
      try { ok = document.execCommand("copy") === true; } catch (e) {}
      ta.remove();
      if (f && f.focus) f.focus();
      return ok;
    }
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        return navigator.clipboard.writeText(text).then(function () { return true; }, fallback);
      }
    } catch (e) {}
    return Promise.resolve(fallback());
  }
  function copyBlk(sec, btn) {
    var b = btn.closest(".blk"), text = b.getAttribute("data-text"), lbl = btn.querySelector(".lbl") || btn;
    var p;
    try { p = Promise.resolve(window.WB.copyText(text)); } catch (e) { p = Promise.resolve(false); }
    p.catch(function () { return false; }).then(function (ok) {
      if (!ok) {
        toast("복사하지 못했습니다. 글을 직접 선택해 복사해 주세요.");
        var t = b.querySelector(".blk-t"), r = document.createRange();
        if (t) { r.selectNodeContents(t); getSelection().removeAllRanges(); getSelection().addRange(r); }
        return;
      }
      setBlk(sec, +b.dataset.i, true);
      lbl.textContent = "복사됨";
      clearTimeout(btn._wbT);
      btn._wbT = setTimeout(function () { lbl.textContent = "복사"; }, 1600);
      toast("복사했습니다. AI 도구 입력창에 붙여 넣으세요.");
      emit("copied", { el: b, lab: sec.id, i: +b.dataset.i, text: text });
    });
  }

  /* 타이머: 남은 시간을 Date.now() 로 계산한다(뒤로 간 탭에서도 맞게). 저장하지 않는다 */
  var timers = {};
  var pad = function (x) { return (x < 10 ? "0" : "") + x; };
  function tOf(sec) {
    var x = sec.querySelector(".timer[data-min]");
    if (!x) return null;
    if (!timers[sec.id]) { timers[sec.id] = { el: x, sec: sec }; tReset(timers[sec.id], true); }
    return timers[sec.id];
  }
  function tEmit(t, state) { emit("timer", { lab: t.sec.id, el: t.el, state: state, left: Math.ceil(t.left / 1000), total: t.total / 1000 }); }
  function tBtn(t, s) { t.el.querySelector(".t-go").textContent = s; }
  function tStop(t) { clearInterval(t.iv); t.iv = null; t.end = null; }
  function tDraw(t) {
    if (t.end) t.left = Math.max(0, t.end - Date.now());
    var s = Math.ceil(t.left / 1000);
    t.el.querySelector(".t-clk").textContent = pad(Math.floor(s / 60)) + ":" + pad(s % 60);
    if (s !== t.ls) { t.ls = s; tEmit(t, "tick"); } // 표시 초가 바뀔 때마다(아이콘이 남은 비율을 따라간다)
    if (t.end && t.left <= 0) {
      tStop(t);
      t.el.classList.add("is-over");
      tBtn(t, "시작");
      toast("시간이 다 됐습니다");
      tEmit(t, "over");
    }
  }
  function tReset(t, quiet) {
    tStop(t);
    t.total = Math.round((parseFloat(t.el.dataset.min) || 0) * 60000);
    t.left = t.total;
    t.el.classList.remove("is-over");
    tBtn(t, "시작");
    tDraw(t);
    if (!quiet) { say("타이머를 처음으로 되돌렸습니다"); tEmit(t, "reset"); }
  }
  function tPause(t) {
    t.left = Math.max(0, t.end - Date.now());
    tStop(t);
    tDraw(t);
    tBtn(t, "계속");
    say("타이머를 멈췄습니다");
    tEmit(t, "pause");
  }
  function tGo(t) {
    if (t.end) return tPause(t);
    if (t.left <= 0) tReset(t, true);
    t.end = Date.now() + t.left;
    t.iv = setInterval(function () { tDraw(t); }, 250);
    tBtn(t, "일시정지");
    say("타이머를 시작했습니다");
    tEmit(t, "start");
  }
  on("show", function (d) { // 실습 장을 떠나면 멈춘다
    Object.keys(timers).forEach(function (id) { var t = timers[id]; if (t.end && t.sec !== d.el) tPause(t); });
  });

  function download(name) {
    var f = null;
    try { f = JSON.parse(document.getElementById("wb-files").textContent)[name]; } catch (e) {}
    if (!f || typeof f.b64 !== "string") { toast("파일을 찾지 못했습니다"); return; }
    var bin = atob(f.b64), u8 = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    var mime = f.mime || "application/octet-stream";
    // 빌드가 UTF-8 CSV 라고 표시한 것만 BOM 을 붙인다(엑셀 한글). JSON 등은 바이트 그대로 (이미 있으면 그대로)
    var bom = f.bom === true && !(u8[0] === 0xEF && u8[1] === 0xBB && u8[2] === 0xBF);
    var url = URL.createObjectURL(new Blob(bom ? ["﻿", u8] : [u8], { type: mime }));
    var a = document.createElement("a");
    a.href = url;
    a.download = name;
    a.hidden = true;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    say(name + " 내려받기를 시작했습니다");
  }

  document.addEventListener("click", function (ev) {
    var b = ev.target.closest && ev.target.closest("button"), sec = b && b.closest("section.lab");
    if (!sec) return;
    var t;
    if (b.matches(".btn-copy")) copyBlk(sec, b);
    else if (b.matches(".btn-typed")) {
      var on1 = !pressed(b);
      setBlk(sec, +b.closest(".blk").dataset.i, on1);
      say(on1 ? "입력했다고 표시했습니다" : "입력 표시를 풀었습니다");
    } else if (b.matches(".chk")) {
      var on2 = !pressed(b), st = labSt(sec.id);
      flip(st.c, +b.dataset.c, on2);
      store.set("lab:" + sec.id, st);
      paint(sec);
      say(on2 ? "확인했습니다" : "확인을 풀었습니다");
    } else if (b.matches(".btn-done")) {
      var on3 = !pressed(b), no = labNo(sec), nx = +sec.dataset.n + 1;
      store.set("done", flip(doneList(), sec.id, on3));
      paint(sec);
      if (!on3) say("실습 " + no + " 완료 표시를 풀었습니다");
      else toast("실습 " + no + " 완료로 표시했습니다.", nx < seq.length ? { label: "다음 →", fn: function () { go(nx); } } : null);
      emit("done", { lab: sec.id, done: on3, id: sec.id, on: on3 });
    } else if (b.matches(".t-go") && (t = tOf(sec))) tGo(t);
    else if (b.matches(".t-rst") && (t = tOf(sec))) tReset(t);
    else if (b.matches(".btn-file")) download(b.dataset.file);
  });
  // 직접 입력 블록: 손으로 치게 하려고 복사·잘라내기·끌기·선택을 막는다
  ["copy", "cut", "contextmenu", "selectstart", "dragstart"].forEach(function (k) {
    document.addEventListener(k, function (ev) {
      var n = ev.target && ev.target.nodeType === 1 ? ev.target : ev.target && ev.target.parentNode;
      if (n && n.closest && n.closest(".blk.type")) ev.preventDefault();
    });
  });
  function labSync() { $$("section.lab").forEach(function (s) { paint(s); var t = tOf(s); if (t) tReset(t, true); }); }
  labSync(); // 첫 show 보다 먼저 모든 실습의 상태를 되살린다

  window.WB = {
    seq: seq, meta: meta, store: store, on: on, toast: toast, go: go,
    cur: function () { return cur; },
    copyText: copyText, labSync: labSync
  };

  /* ---- 시작: 올바른 해시가 이기고, 해시가 없을 때만 이어서 하기를 묻는다 ---- */
  if (seq.length) {
    var h = fromHash(location.hash), last = store.get("last", 0);
    var offer = !location.hash && typeof last === "number" && last > 0 && last < seq.length;
    saveLast = !offer; // 알림만 띄운 채 닫아도 지난 위치가 남도록
    go(h < 0 ? 0 : h);
    if (offer) toast("지난번 보던 곳: " + place(seq[last]), { label: "이어서 하기", fn: function () { go(last); } });
  }
})();
