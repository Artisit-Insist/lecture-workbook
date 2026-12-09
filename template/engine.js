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
      var v = null;
      try { v = ls().getItem(pre + k); } catch (e) {}
      if (v == null) v = mem[k];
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
    clearTimeout(toastT);
    toastT = setTimeout(hideToast, 4500);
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
    switch (ev.key) {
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

  window.WB = {
    seq: seq, meta: meta, store: store, on: on, toast: toast, go: go,
    cur: function () { return cur; }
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
