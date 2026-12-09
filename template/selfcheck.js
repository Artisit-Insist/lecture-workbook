/* WBCHECK — check.html 전용 화면 점검. 배포본(index.html)에는 들어가지 않는다.
   check.py 가 같은 페이지를 네 판으로 연다: 기본(main), ?nostore=1(nostore), ?pass=reduced, ?pass=resume.
   각 판에서는 그 판에 속한 항목만 돈다. 결과는 script#wb-check 에 {"WBCHECK": true, "results": T, "width": innerWidth}.

   항목 더하는 법: check("이름", async function () { ... }, "판")  — 판을 빼면 main.
   - 통과: 그냥 끝내면 된다. 해당 없음: return "건너뜀".
   - 실패: must(조건, "설명") 이 예외를 던진다. 다른 예외도 실패로 적힌다(멈추지 않음, 항목당 5초 제한).
   - 항목이 끝나면 장 위치·열린 서랍·wb:<id>: 저장값이 항목 시작 전으로 돌아간다. */
(function () {
  "use strict";
  var T = [], Q = [];
  var P = new URLSearchParams(location.search);
  var PASS = P.get("nostore") === "1" ? "nostore" : (P.get("pass") || "main");
  var errors = [];
  window.addEventListener("error", function (e) { errors.push(String(e.message || e)); });
  window.addEventListener("unhandledrejection", function (e) { errors.push(String(e.reason)); });

  function check(name, fn, pass) { Q.push({ name: name, fn: fn, pass: pass || "main" }); }
  function must(c, msg) { if (!c) throw new Error(msg); }
  var $ = function (s) { return document.querySelector(s); };
  var $$ = function (s) { return Array.prototype.slice.call(document.querySelectorAll(s)); };
  var sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  var frame = function () { return new Promise(function (r) { requestAnimationFrame(function () { r(); }); }); };
  async function until(f, ms) { var end = Date.now() + (ms || 1000); while (!f() && Date.now() < end) await sleep(20); return f(); }

  // 순서표에서 기대값을 계산하는 도우미 (강의안 내용에 기대지 않는다)
  var seq = function () { return WB.seq; };
  var last = function () { return WB.seq.length - 1; };
  var labs = function () { return WB.seq.filter(function (e) { return e.t === "l"; }); };
  var hashOf = function (e) { return e.t === "s" ? "#" + e.pg : "#p" + e.no; };
  var pillOf = function (e) { return e.t === "s" ? "교안 " + e.pg + " / " + WB.meta.total + "쪽" : "실습 " + e.no; };
  var placeOf = function (e) { return e.t === "s" ? "교안 " + e.pg + "쪽" : "실습 " + e.no; };
  // 조건에 맞는 장마다 버튼 글이 기대값인지 본다. 맞는 장이 없으면 "건너뜀"
  function eachPage(pick, sel, want) {
    var hit = 0;
    for (var n = 0; n < seq().length; n++) {
      if (!pick(seq()[n], seq()[n - 1], seq()[n + 1])) continue;
      hit++;
      WB.go(n);
      var w = want(seq()[n], seq()[n - 1], seq()[n + 1]);
      must(txt(sel) === w, n + "번 장 " + sel + " '" + txt(sel) + "', 기대 '" + w + "'");
    }
    return hit ? undefined : "건너뜀";
  }
  var txt = function (s) { var el = $(s); return el ? el.textContent.trim() : null; };
  var visible = function (el) { return !!el && !el.hidden && !el.closest("[hidden]"); };
  function key(target, k) { target.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true })); }
  async function setHash(h) { location.hash = h; await sleep(50); await frame(); }

  /* ---- 장 넘김 (Task 6) ---- */
  check("nav.first-page", async function () {
    must(WB.cur() === 0, "cur()=" + WB.cur());
    must(location.hash === hashOf(seq()[0]), "해시 " + location.hash + ", 기대 " + hashOf(seq()[0]));
    must(visible(document.getElementById(seq()[0].id)), "첫 장이 보이지 않음");
  });
  check("nav.next-prev", async function () {
    if (last() < 1) return "건너뜀";
    WB.go(1);
    must(WB.cur() === 1, "go(1) 뒤 cur()=" + WB.cur());
    $("#prev").click();
    must(WB.cur() === 0, "이전 클릭 뒤 cur()=" + WB.cur());
  });
  check("nav.clamp", async function () {
    WB.go(-5);
    must(WB.cur() === 0, "go(-5) → " + WB.cur());
    WB.go(999);
    must(WB.cur() === last(), "go(999) → " + WB.cur());
  });
  check("nav.hash-slide", async function () {
    var ss = seq().filter(function (e) { return e.t === "s" && e.n > 0; });
    var e = ss.filter(function (x) { return x.pg === 3; })[0] || ss[ss.length - 1];
    if (!e) return "건너뜀";
    await setHash("#" + e.pg);
    must(await until(function () { return WB.cur() === e.n; }), "#" + e.pg + " → cur()=" + WB.cur() + ", 기대 " + e.n);
    must(visible(document.getElementById(e.id)), e.id + " 가 보이지 않음");
  });
  check("nav.hash-lab", async function () {
    var e = labs()[0];
    if (!e) return "건너뜀";
    await setHash("#p" + e.no);
    must(await until(function () { return WB.cur() === e.n; }), "#p" + e.no + " → cur()=" + WB.cur());
    must(document.body.classList.contains("m-lab") && !document.body.classList.contains("m-lec"), "body 클래스: " + document.body.className);
    must(visible(document.getElementById(e.id)), e.id + " 가 보이지 않음");
  });
  check("nav.hash-bad", async function () {
    var bad = ["#999", "#p99", "#아무말"];
    for (var i = 0; i < bad.length; i++) {
      WB.go(last());
      await setHash(bad[i]);
      must(await until(function () { return WB.cur() === 0; }), bad[i] + " → cur()=" + WB.cur());
      must(location.hash === hashOf(seq()[0]), bad[i] + " 뒤 해시가 " + location.hash);
    }
  });
  check("nav.pill-slide", async function () {
    var e = seq().filter(function (x) { return x.t === "s"; }).pop();
    if (!e) return "건너뜀";
    WB.go(e.n);
    must(txt("#pill") === pillOf(e), "위치 표시 '" + txt("#pill") + "', 기대 '" + pillOf(e) + "'");
    must(txt("#sr") === pillOf(e), "화면 읽기 알림 '" + txt("#sr") + "'");
  });
  check("nav.pill-lab", async function () {
    var e = labs()[0];
    if (!e) return "건너뜀";
    WB.go(e.n);
    must(txt("#pill") === pillOf(e), "위치 표시 '" + txt("#pill") + "', 기대 '" + pillOf(e) + "'");
  });
  check("nav.pill-reduced", async function () {
    must(matchMedia("(prefers-reduced-motion: reduce)").matches, "모션 줄이기가 켜져 있지 않음");
    for (var n = 0; n < seq().length; n++) {
      WB.go(n);
      must(txt("#pill") === pillOf(seq()[n]), n + "번 장 위치 표시 '" + txt("#pill") + "'");
    }
    must($("#wipe").hidden, "모션 줄이기인데 가림막이 보임");
  }, "reduced");
  check("nav.next-label-lab", async function () { // 교안→실습, 실습→실습 모두
    return eachPage(function (e, p, x) { return x && x.t === "l"; }, "#next",
      function (e, p, x) { return "실습 " + x.no + " 시작 ▶"; });
  });
  check("nav.next-label-to-slide", async function () { // 실습→교안
    return eachPage(function (e, p, x) { return e.t === "l" && x && x.t === "s"; }, "#next",
      function (e, p, x) { return "교안 " + x.pg + "쪽 ›"; });
  });
  check("nav.prev-label-lab", async function () { // 실습의 이전: 앞 교안 쪽번호, 앞이 실습이면 그 번호
    return eachPage(function (e, p) { return e.t === "l" && p; }, "#prev",
      function (e, p) { return p.t === "s" ? "‹ 교안 " + p.pg + "쪽" : "‹ 실습 " + p.no; });
  });
  check("nav.label-default", async function () { // 교안→교안은 기본 문구
    var a = eachPage(function (e, p, x) { return e.t === "s" && x && x.t === "s"; }, "#next", function () { return "다음 ›"; });
    var b = eachPage(function (e, p) { return e.t === "s"; }, "#prev", function () { return "‹ 이전"; });
    return a && b;
  });
  check("nav.next-label-last", async function () {
    WB.go(last());
    must(txt("#next") === "끝", "다음 버튼 '" + txt("#next") + "'");
    must($("#next").disabled, "마지막 장에서 다음 버튼이 켜져 있음");
  });
  check("nav.labels", async function () { // 처음·끝에서만 버튼이 꺼진다
    for (var n = 0; n < seq().length; n++) {
      WB.go(n);
      must($("#prev").disabled === (n === 0) && $("#next").disabled === (n === last()), n + "번 장 비활성 상태가 틀림");
    }
  });
  check("nav.bar-title", async function () {
    if (!WB.meta.title) return txt("#home") === "처음" ? "건너뜀" : (function () { throw new Error("제목 없는데 '" + txt("#home") + "'"); })();
    must(txt("#home") === WB.meta.title, "상단 제목 '" + txt("#home") + "', 기대 '" + WB.meta.title + "'");
    must($("#home").getAttribute("aria-label") === "첫 장으로 — " + WB.meta.title, "aria-label '" + $("#home").getAttribute("aria-label") + "'");
    WB.go(last());
    $("#home").click();
    must(WB.cur() === 0, "제목을 눌러도 첫 장으로 가지 않음");
  });
  check("nav.key-right", async function () {
    if (last() < 1) return "건너뜀";
    WB.go(0);
    key(document.body, "ArrowRight");
    must(WB.cur() === 1, "ArrowRight 뒤 cur()=" + WB.cur());
    key(document.body, "ArrowLeft");
    must(WB.cur() === 0, "ArrowLeft 뒤 cur()=" + WB.cur());
    key(document.body, "End");
    must(WB.cur() === last(), "End 뒤 cur()=" + WB.cur());
    var sl = seq().findIndex(function (e, i) { return i > 0 && e.t === "s"; });
    if (sl > 0) {
      WB.go(sl);
      key(document.body, "Home");
      must(WB.cur() === 0, "Home 뒤 cur()=" + WB.cur());
    }
  });
  check("nav.lab-page-keys-scroll", async function () { // 실습 장에서는 쪽 넘김 키를 스크롤에 맡긴다
    var n = seq().findIndex(function (e) { return e.t === "l"; });
    if (n < 0) return "건너뜀";
    ["PageDown", "PageUp", "Home", "End"].forEach(function (k) {
      WB.go(n);
      var ev = new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true });
      document.body.dispatchEvent(ev);
      must(WB.cur() === n && !ev.defaultPrevented, k + " 를 가로챔: cur()=" + WB.cur());
    });
    WB.go(0);
  });
  check("nav.korean-layout-keys", async function () { // 한글 자판: key 는 'ㅣ', code 는 KeyL
    WB.go(0);
    document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "ㅣ", code: "KeyL", bubbles: true, cancelable: true }));
    must(visible($("#dl")), "한글 자판 L 로 목록이 열리지 않음");
    key(document.body, "Escape");
    must(!visible($("#dl")), "목록이 닫히지 않음");
  });
  check("nav.key-in-input", async function () {
    if (last() < 1) return "건너뜀";
    WB.go(0);
    key($("#q"), "ArrowRight");
    must(WB.cur() === 0, "검색 칸의 ArrowRight 로 넘어감: cur()=" + WB.cur());
    document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", metaKey: true, bubbles: true }));
    must(WB.cur() === 0, "Cmd+ArrowRight 로 넘어감");
  });
  check("nav.no-click-advance", async function () {
    if (last() < 1) return "건너뜀";
    WB.go(0);
    var el = document.elementFromPoint(innerWidth / 2, innerHeight / 2) || document.body;
    el.click();
    $("#view").click();
    must(WB.cur() === 0, "클릭으로 넘어감: cur()=" + WB.cur());
  });
  check("nav.ticks", async function () {
    var tk = $$("#prog .tk[data-go]");
    must(tk.length === seq().length, "눈금 " + tk.length + "개, 장 " + seq().length + "개");
    var k = Math.min(2, last());
    WB.go(k);
    var on = tk.filter(function (t) { return t.classList.contains("on"); });
    must(on.length === 1 && +on[0].dataset.go === k, ".on 눈금이 " + on.length + "개");
    must(on[0].getAttribute("aria-current") === "true", "현재 눈금에 aria-current 없음");
    must(tk.every(function (t) { return t.classList.contains("seen") === (+t.dataset.go < k); }), ".seen 이 틀림");
    tk[last()].click();
    must(WB.cur() === last(), "눈금 클릭으로 이동하지 않음");
  });
  check("nav.list-search", async function () {
    var ls = labs();
    if (!ls.length) return "건너뜀";
    $("#bList").click();
    must(visible($("#dl")), "목록 서랍이 열리지 않음");
    must(document.activeElement === $("#q"), "검색 칸으로 초점이 가지 않음");
    var q = $("#q");
    q.value = "실습";
    q.dispatchEvent(new Event("input", { bubbles: true }));
    var shown = $$("#dl li[data-q]").filter(function (li) { return !li.hidden; });
    var labN = ls.map(function (e) { return e.n; });
    must(labN.every(function (n) { return shown.some(function (li) { return +li.querySelector("[data-go]").dataset.go === n; }); }), "실습 항목이 숨겨짐");
    must(shown.every(function (li) { return labN.indexOf(+li.querySelector("[data-go]").dataset.go) >= 0 || li.textContent.indexOf("실습") >= 0; }), "실습이 아닌 항목이 보임");
    shown[0].querySelector("[data-go]").click();
    must(WB.cur() === labN[0], "항목 선택으로 이동하지 않음");
    must($("#dl").hidden, "항목 선택 뒤 서랍이 닫히지 않음");
    q.value = "";
    q.dispatchEvent(new Event("input", { bubbles: true }));
    $("#bHelp").click();
    must(visible($("#dh")), "도움말 서랍이 열리지 않음");
    key(document.body, "Escape");
    must($("#dh").hidden && $("#scrim").hidden, "Escape 로 도움말이 닫히지 않음");
    must(document.activeElement === $("#bHelp"), "닫은 뒤 초점이 도움말 버튼으로 돌아오지 않음");
  });
  check("nav.resume", async function () {
    if (last() < 1) return "건너뜀";
    var L = Math.min(3, last()); // check.py 의 SEED 와 같은 값
    must(WB.cur() === 0, "이어서 하기 전에 cur()=" + WB.cur());
    must(visible($("#toast")), "이어서 하기 알림이 없음");
    var want = "지난번 보던 곳: " + placeOf(seq()[L]);
    must($("#toast").textContent.indexOf(want) >= 0, "알림 '" + $("#toast").textContent + "', 기대 '" + want + "'");
    var b = $("#toast button");
    must(b && b.textContent.trim() === "이어서 하기", "이어서 하기 버튼이 없음");
    b.click();
    must(WB.cur() === L, "이어서 하기 뒤 cur()=" + WB.cur() + ", 기대 " + L);
  }, "resume");
  check("net.none", async function () {
    var ext = performance.getEntriesByType("resource").filter(function (e) { return /^http/.test(e.name); });
    must(ext.length === 0, "외부 요청: " + ext.map(function (e) { return e.name; }).join(", "));
  });
  check("store.blocked", async function () {
    var key0 = "wb:" + WB.meta.id + ":last", before = localStorage.getItem(key0);
    WB.store.set("probe", { a: 1 });
    var v = WB.store.get("probe", null);
    must(v && v.a === 1, "메모리 대체 저장이 안 됨");
    if (last() >= 1) {
      WB.go(1);
      must(WB.cur() === 1, "go(1) 실패");
      $("#prev").click();
      $("#next").click();
      must(WB.cur() === 1, "버튼 클릭 뒤 cur()=" + WB.cur());
    }
    must(localStorage.getItem(key0) === before && localStorage.getItem("wb:" + WB.meta.id + ":probe") === null, "저장이 막혔는데 localStorage 에 썼음");
    must(errors.length === 0, "오류: " + errors.join(" / "));
  }, "nostore");
  check("js.errors", async function () {
    must(errors.length === 0, "오류: " + errors.join(" / "));
  });

  /* ---- 생김새 (Task 7) ---- */
  // 보이는 장의 모션을 끝 상태로 돌려 둔다: 올라오는 중인 transform 이 넘침 측정을 흐리지 않게
  function settle(el) { if (el && el.getAnimations) el.getAnimations({ subtree: true }).forEach(function (a) { try { a.finish(); } catch (e) {} }); }
  var slides = function () { return WB.seq.filter(function (e) { return e.t === "s"; }); };
  var bg = function (el) { return getComputedStyle(el).backgroundColor; };
  check("look.slide-fits", async function () {
    var bad = [];
    var ss = slides();
    for (var i = 0; i < ss.length; i++) {
      var e = ss[i];
      WB.go(e.n);
      await frame();
      var sec = document.getElementById(e.id);
      settle(sec);
      var bd = sec.querySelector(".s-bd"), ft = sec.querySelector(".s-ft"), src = sec.querySelector(".s-src");
      if (!bd || !ft) { bad.push(e.pg + "쪽: .s-bd 나 .s-ft 없음"); continue; }
      var b = bd.getBoundingClientRect(), f = ft.getBoundingClientRect();
      if (bd.scrollHeight > bd.clientHeight + 1) bad.push(e.pg + "쪽: 본문 세로 넘침 " + bd.scrollHeight + " > " + bd.clientHeight);
      if (bd.scrollWidth > bd.clientWidth + 1) bad.push(e.pg + "쪽: 본문 가로 넘침 " + bd.scrollWidth + " > " + bd.clientWidth);
      if (b.bottom > f.top + 0.5) bad.push(e.pg + "쪽: 본문 아래 끝 " + b.bottom.toFixed(1) + " 이 바닥글 위 끝 " + f.top.toFixed(1) + " 아래");
      if (src) {
        var s = src.getBoundingClientRect();
        if (s.top < b.bottom - 0.5 || s.bottom > f.top + 0.5) bad.push(e.pg + "쪽: 출처 줄이 본문이나 바닥글과 겹침");
      }
    }
    must(!bad.length, bad.join(" / "));
  });
  check("look.stage-inside", async function () {
    var e = slides()[0];
    if (!e) return "건너뜀";
    WB.go(e.n);
    await frame();
    var s = $("#stage").getBoundingClientRect(), v = $("#view").getBoundingClientRect();
    must(v.width > 0 && v.height > 0, "#view 크기가 0");
    must(s.left >= v.left - 1 && s.top >= v.top - 1 && s.right <= v.right + 1 && s.bottom <= v.bottom + 1,
      "무대 " + [s.left, s.top, s.right, s.bottom].map(Math.round) + " 가 #view " + [v.left, v.top, v.right, v.bottom].map(Math.round) + " 밖");
  });
  check("look.paper", async function () {
    var ss = slides(), body = null, cover = null;
    ss.forEach(function (e) {
      var el = document.getElementById(e.id);
      if (!el.classList.contains("dk")) body = body || e;
      else if (!el.querySelector(".s-num")) cover = cover || e;
    });
    if (!body && !cover) return "건너뜀";
    if (body) {
      WB.go(body.n);
      var c = bg(document.getElementById(body.id));
      must(c === "rgb(250, 250, 247)", "본문 장 배경 " + c);
    }
    if (cover) {
      WB.go(cover.n);
      var d = bg(document.getElementById(cover.id));
      must(d === "rgb(11, 11, 15)", "표지 배경 " + d);
    }
  });
  check("look.lab-dark", async function () {
    var e = labs()[0];
    if (!e) return "건너뜀";
    WB.go(e.n);
    must(bg(document.body) === "rgb(14, 17, 22)", "실습일 때 body 배경 " + bg(document.body));
    var s = slides()[0];
    if (s) { WB.go(s.n); must(bg(document.body) !== "rgb(14, 17, 22)", "교안으로 돌아와도 body 가 어두움"); }
  });
  check("look.font", async function () {
    await document.fonts.load('700 24px "Workbook Sans"');
    await document.fonts.ready;
    must(document.fonts.check('700 24px "Workbook Sans"') === true, "fonts.check 가 false");
    var loaded = Array.from(document.fonts).some(function (f) {
      return f.family.replace(/["']/g, "") === "Workbook Sans" && String(f.weight) === "700" && f.status === "loaded";
    });
    must(loaded, "Workbook Sans 700 이 내장 글꼴로 읽히지 않음");
    var t = $(".slide .s-ttl");
    if (t) must(/^"?Workbook Sans/.test(getComputedStyle(t).fontFamily), "제목 글꼴 " + getComputedStyle(t).fontFamily);
  });
  check("look.accent-var", async function () {
    var want = null, sheet = document.querySelector("style").sheet, rules = sheet.cssRules, r = rules[rules.length - 1];
    if (r && r.selectorText === ":root" && r.style.getPropertyValue("--mark")) want = r.style.getPropertyValue("--mark").trim();
    var got = getComputedStyle(document.documentElement).getPropertyValue("--mark").trim();
    if (!want) {
      must(got.toUpperCase() === "#F5C542", "강조색을 주지 않았는데 --mark=" + got);
      return "건너뜀";
    }
    must(got.toLowerCase() === want.toLowerCase(), "--mark=" + got + ", 기대 " + want);
    // 변수만 있고 쓰이지 않으면 소용없다: 현재 눈금이 그 색으로 칠해지는지 본다
    var probe = document.createElement("i");
    probe.style.background = "var(--mark)";
    document.body.appendChild(probe);
    var rgb = bg(probe);
    probe.remove();
    WB.go(0);
    await sleep(350); // 눈금 색은 0.2초 동안 바뀐다
    var on = $("#prog .tk.on");
    must(on && getComputedStyle(on, "::before").backgroundColor === rgb, "현재 눈금 색 " + (on && getComputedStyle(on, "::before").backgroundColor) + ", 강조색 " + rgb);
  });

  /* ---- 실습 장 (Task 8) ---- 강의안 내용에 기대지 않는다: 첫 실습·첫 블록을 찾아 쓴다 */
  var secOf = function (e) { return document.getElementById(e.id); };
  var progN = function (sec) { var p = sec.querySelector(".prog-n"); return p ? +p.textContent.split("/")[0] : NaN; };
  function labWith(sel) { // sel 이 있는 첫 실습으로 가서 [장, 요소, 순서표 행]
    var l = labs().filter(function (e) { return secOf(e).querySelector(sel); })[0];
    if (!l) return null;
    WB.go(l.n);
    return [secOf(l), secOf(l).querySelector(sel), l];
  }
  // navigator.clipboard / execCommand 를 잠시 바꿔 끼운다. 끝나면 꼭 되돌린다
  async function withClip(write, exec, fn) {
    var oldExec = document.execCommand;
    Object.defineProperty(navigator, "clipboard", { value: write === undefined ? undefined : { writeText: write }, configurable: true });
    if (exec) document.execCommand = exec;
    try { return await fn(); } finally { delete navigator.clipboard; document.execCommand = oldExec; }
  }
  async function withClock(fn) { // Date.now 를 앞당길 수 있게
    var real = Date.now, c = { off: 0 };
    Date.now = function () { return real.call(Date) + c.off; };
    try { return await fn(c); } finally { Date.now = real; }
  }
  var clk = function (sec) { return sec.querySelector(".t-clk").textContent; };
  var mmss = function (s) { return String(Math.floor(s / 60)).padStart(2, "0") + ":" + String(s % 60).padStart(2, "0"); };

  async function copyOk() {
    var r = labWith(".blk.copy .btn-copy");
    if (!r) return "건너뜀";
    var b = r[1].closest(".blk"), got = null, before = progN(r[0]);
    await withClip(function (t) { got = t; return Promise.resolve(); }, null, async function () {
      r[1].click();
      must(await until(function () { return b.classList.contains("is-done"); }), "블록에 is-done 이 붙지 않음");
    });
    must(got === b.getAttribute("data-text"), "받은 글이 data-text 와 다름");
    must(r[1].textContent.trim() === "복사됨", "버튼 글 '" + r[1].textContent.trim() + "'");
    must(progN(r[0]) === before + 1, "진행 " + before + " → " + progN(r[0]));
  }
  check("lab.copy-ok", copyOk);
  async function copyAll() {
    var n = 0;
    for (var i = 0; i < labs().length; i++) {
      WB.go(labs()[i].n);
      var bs = Array.from(secOf(labs()[i]).querySelectorAll(".blk.copy"));
      for (var j = 0; j < bs.length; j++) {
        var got = null, b = bs[j];
        await withClip(function (t) { got = t; return Promise.resolve(); }, null, async function () {
          b.querySelector(".btn-copy").click();
          await until(function () { return got !== null; });
        });
        must(got === b.getAttribute("data-text"), labs()[i].id + " 블록 " + b.dataset.i + " 받은 글이 data-text 와 다름 (" + (got || "").length + "/" + b.getAttribute("data-text").length + "자)");
        n++;
      }
    }
    return n ? undefined : "건너뜀";
  }
  check("lab.copy-nasty", copyAll);
  check("lab.copy-exact", copyAll);
  check("lab.copy-fallback", async function () {
    var got = null;
    var ok = await withClip(undefined, function (c) { got = document.activeElement && document.activeElement.value; return c === "copy"; }, function () {
      return WB.copyText("가<b>&\n줄");
    });
    must(ok === true, "execCommand 길에서 " + ok);
    must(got === "가<b>&\n줄", "숨긴 칸의 글이 다름: " + JSON.stringify(got));
  });
  check("lab.copy-blocked", async function () {
    var r = labWith(".blk.copy .btn-copy");
    if (!r) return "건너뜀";
    var old = WB.copyText, b = r[1].closest(".blk");
    WB.copyText = function () { return Promise.resolve(false); };
    try {
      r[1].click();
      must(await until(function () { return /복사하지 못했습니다/.test(txt("#toast")) && visible($("#toast")); }), "안내 알림 없음: " + txt("#toast"));
      must(!b.classList.contains("is-done"), "실패했는데 is-done");
    } finally { WB.copyText = old; }
  });
  check("lab.copy-fallback-toast", async function () {
    var r = labWith(".blk.copy .btn-copy");
    if (!r) return "건너뜀";
    var b = r[1].closest(".blk");
    await withClip(function () { return Promise.reject(new Error("막힘")); }, function () { return false; }, async function () {
      r[1].click();
      must(await until(function () { return txt("#toast") === "복사하지 못했습니다. 글을 직접 선택해 복사해 주세요."; }), "알림 '" + txt("#toast") + "'");
    });
    must(!b.classList.contains("is-done"), "실패했는데 is-done");
    must(String(getSelection()).length > 0, "블록 글이 선택되지 않음");
    must(!errors.length, "오류: " + errors.join(" | "));
  });
  check("lab.type-no-button", async function () {
    var t = $$(".lab .blk.type");
    if (!t.length) return "건너뜀";
    t.forEach(function (b) { must(!b.querySelector(".btn-copy"), "직접 입력 블록 " + b.dataset.i + " 에 복사 버튼"); });
  });
  check("lab.type-copy-denied", async function () {
    var r = labWith(".blk.type .blk-t");
    if (!r) return "건너뜀";
    ["copy", "cut", "contextmenu", "selectstart", "dragstart"].forEach(function (k) {
      var ev = new Event(k, { bubbles: true, cancelable: true });
      r[1].dispatchEvent(ev);
      must(ev.defaultPrevented, k + " 이벤트가 막히지 않음");
    });
    must(getComputedStyle(r[1]).userSelect === "none", "user-select " + getComputedStyle(r[1]).userSelect);
  });
  check("lab.type-toggle", async function () {
    var r = labWith(".blk.type .btn-typed");
    if (!r) return "건너뜀";
    var b = r[1].closest(".blk");
    r[1].click();
    must(r[1].getAttribute("aria-pressed") === "true" && b.classList.contains("is-done"), "켜지지 않음");
    r[1].click();
    must(r[1].getAttribute("aria-pressed") === "false" && !b.classList.contains("is-done"), "꺼지지 않음");
  });
  check("lab.check-toggle", async function () {
    var r = labWith("button.chk");
    if (!r) return "건너뜀";
    var n0 = progN(r[0]);
    r[1].click();
    must(r[1].getAttribute("aria-pressed") === "true", "체크가 켜지지 않음");
    must(progN(r[0]) === n0 + 1, "진행 " + n0 + " → " + progN(r[0]));
    r[1].click();
    must(r[1].getAttribute("aria-pressed") === "false" && progN(r[0]) === n0, "체크가 꺼지지 않음");
  });
  check("lab.persist", async function () {
    var r = labWith("button.chk");
    if (!r) return "건너뜀";
    var sec = r[0], id = sec.id, c = +r[1].dataset.c, done = sec.querySelector(".btn-done");
    r[1].click();
    done.click();
    var st = WB.store.get("lab:" + id);
    must(st && Array.isArray(st.b) && Array.isArray(st.c) && st.c.indexOf(c) >= 0, "store lab:" + id + " = " + JSON.stringify(st));
    must((WB.store.get("done") || []).indexOf(id) >= 0, "store done = " + JSON.stringify(WB.store.get("done")));
    WB.go(0); WB.go(r[2].n);
    must(r[1].getAttribute("aria-pressed") === "true" && done.getAttribute("aria-pressed") === "true", "다시 그린 뒤 상태가 사라짐");
    // 화면만 지운 뒤 저장값으로 다시 칠한다 (다시 읽기와 같은 길)
    r[1].setAttribute("aria-pressed", "false"); done.setAttribute("aria-pressed", "false");
    WB.labSync();
    must(r[1].getAttribute("aria-pressed") === "true" && done.getAttribute("aria-pressed") === "true", "labSync 가 저장값을 되살리지 못함");
  });
  async function doneCheck() {
    var r = labWith(".btn-done");
    if (!r) return "건너뜀";
    var sec = r[0], n = r[2].n, tk = $('#prog .tk[data-go="' + n + '"]'), li = $('#dl button[data-go="' + n + '"]').parentNode;
    r[1].click();
    must(r[1].getAttribute("aria-pressed") === "true", "완료가 눌리지 않음");
    must(tk.classList.contains("dn") && li.classList.contains("dn"), "눈금·목록에 dn 없음");
    must((WB.store.get("done") || []).indexOf(sec.id) >= 0, "store done 에 " + sec.id + " 없음");
    must(/실습 \d+ 완료로 표시했습니다/.test(txt("#sr")), "알림 문구 '" + txt("#sr") + "'");
    r[1].click();
    must(!tk.classList.contains("dn") && (WB.store.get("done") || []).indexOf(sec.id) < 0, "다시 눌러도 풀리지 않음");
  }
  check("lab.done", doneCheck);
  check("lab.done-tick", doneCheck);
  async function timerRun() {
    var r = labWith(".timer[data-min]");
    if (!r) return "건너뜀";
    var sec = r[0], total = Math.round(parseFloat(r[1].dataset.min) * 60);
    await withClock(async function (c) {
      sec.querySelector(".t-go").click();
      must(sec.querySelector(".t-go").textContent.trim() === "일시정지", "버튼 글 " + sec.querySelector(".t-go").textContent);
      c.off = 3000;
      must(await until(function () { return clk(sec) === mmss(total - 3); }), "표시 " + clk(sec) + ", 기대 " + mmss(total - 3));
      sec.querySelector(".t-go").click();
      must(sec.querySelector(".t-go").textContent.trim() === "계속", "멈춘 뒤 버튼 글 " + sec.querySelector(".t-go").textContent);
    });
  }
  check("lab.timer-run", timerRun);
  check("lab.timer-wallclock", async function () {
    var r = labWith(".timer[data-min]");
    if (!r) return "건너뜀";
    var sec = r[0], total = Math.round(parseFloat(r[1].dataset.min) * 60);
    if (total < 62) return "건너뜀";
    await withClock(async function (c) {
      sec.querySelector(".t-go").click();
      c.off = 61000;
      must(await until(function () { return clk(sec) === mmss(total - 61); }), "표시 " + clk(sec) + ", 기대 " + mmss(total - 61));
    });
  });
  check("lab.timer-leave", async function () {
    var r = labWith(".timer[data-min]");
    if (!r) return "건너뜀";
    var sec = r[0], go = sec.querySelector(".t-go");
    await withClock(async function (c) {
      go.click();
      WB.go(r[2].n === 0 ? 1 : 0);
      must(go.textContent.trim() === "계속", "다른 장으로 가도 멈추지 않음 (" + go.textContent + ")");
      var t = clk(sec);
      c.off = 5000;
      await sleep(400);
      must(clk(sec) === t, "멈췄는데 시간이 흐름 " + t + " → " + clk(sec));
    });
  });
  check("lab.timer-end", async function () {
    var r = labWith(".timer[data-min]");
    if (!r) return "건너뜀";
    var sec = r[0], old = r[1].dataset.min, got = null;
    WB.on("timer", function (d) { if (d.state === "over") got = d; });
    r[1].dataset.min = "0.05";
    try {
      sec.querySelector(".t-rst").click();
      must(clk(sec) === "00:03", "0.05분 표시 " + clk(sec));
      await withClock(async function (c) {
        sec.querySelector(".t-go").click();
        c.off = 4000;
        must(await until(function () { return r[1].classList.contains("is-over"); }), "is-over 없음, 표시 " + clk(sec));
      });
      must(clk(sec) === "00:00", "끝 표시 " + clk(sec));
      must(txt("#toast") === "시간이 다 됐습니다", "알림 '" + txt("#toast") + "'");
      must(got && got.lab === sec.id, "timer over 이벤트 없음");
    } finally { r[1].dataset.min = old; sec.querySelector(".t-rst").click(); }
  });
  check("lab.file", async function () {
    var r = labWith(".btn-file[data-file]");
    if (!r) return "건너뜀";
    var a = null, href = "";
    function grab(ev) { var x = ev.target; if (x.tagName === "A" && x.hasAttribute("download")) { a = x.getAttribute("download"); href = x.href; ev.preventDefault(); } }
    document.addEventListener("click", grab, true);
    try { r[1].click(); } finally { document.removeEventListener("click", grab, true); }
    must(a === r[1].dataset.file, "download='" + a + "', 기대 '" + r[1].dataset.file + "'");
    must(/^blob:/.test(href), "주소가 blob 이 아님: " + href);
    var f = JSON.parse(document.getElementById("wb-files").textContent)[a];
    var u8 = new Uint8Array(await (await fetch(href)).arrayBuffer());
    var hasBom = u8[0] === 0xEF && u8[1] === 0xBB && u8[2] === 0xBF;
    must(hasBom === (f.bom === true), "BOM " + hasBom + ", 빌드 표시 bom=" + f.bom);
  });
  check("lab.keyboard", async function () {
    if (!labs().length) return "건너뜀";
    $$(".lab .btn-copy, .lab .btn-typed, .lab .chk, .lab .btn-done, .lab .btn-file, .lab .t-go, .lab .t-rst").forEach(function (x) {
      must(x.tagName === "BUTTON" || x.tabIndex >= 0, "키보드로 못 가는 조작 " + x.className);
    });
  });
  check("lab.narrow", async function () {
    if (!labs().length) return "건너뜀";
    for (var i = 0; i < labs().length; i++) {
      WB.go(labs()[i].n);
      await frame();
      var v = $("#labv"), s = secOf(labs()[i]);
      must(v.scrollWidth <= v.clientWidth, labs()[i].id + " #labv 가로 넘침 " + v.scrollWidth + " > " + v.clientWidth);
      must(document.documentElement.scrollWidth <= innerWidth, labs()[i].id + " 페이지 가로 넘침 " + document.documentElement.scrollWidth);
      must(s.scrollWidth <= s.clientWidth, labs()[i].id + " 장 가로 넘침 " + s.scrollWidth + " > " + s.clientWidth);
    }
  });
  check("lab.isolated", async function () {
    var r = labWith(".btn-done");
    if (!r) return "건너뜀";
    var k = "wb:other:done";
    try {
      localStorage.setItem(k, '["zz"]');
      r[1].click(); r[1].click();
      must(localStorage.getItem(k) === '["zz"]', "다른 강의안 키가 바뀜: " + localStorage.getItem(k));
    } finally { localStorage.removeItem(k); }
  });

  /* ---- 반응하는 아이콘 (Task 9) ---- icons.js 는 듣기만 한다. canvas 의 data-v 는 재생기에 마지막으로 보낸 값 */
  var root = document.documentElement;
  var shown = function (el) { return !!el && getComputedStyle(el).display !== "none" && el.getBoundingClientRect().width > 0; };
  var cv = function (sec, sel) { return sec.querySelector(sel + " canvas[data-icon]"); };
  check("icon.player-up", async function () {
    if (!$$(".ico[data-icon]").length) return "건너뜀";
    must(await until(function () { return root.classList.contains("wb-player"); }, 3500), "html.wb-player 가 붙지 않음");
    var picks = [["copy", ".btn-copy"], ["done", ".btn-done"], ["timer", ".timer"]], seen = {};
    labs().forEach(function (e) {
      WB.go(e.n);
      picks.forEach(function (k) {
        var c = cv(secOf(e), k[1]);
        if (!c) return;
        must(c.getAttribute("aria-hidden") === "true" && getComputedStyle(c).pointerEvents === "none", k[0] + " canvas 가 숨김/클릭 막힘이 아님");
        must(shown(c) && c.width > 0 && c.height > 0, e.id + " " + k[0] + " canvas 크기가 0");
        must(!shown(c.parentNode.querySelector(".ico-s")), e.id + " " + k[0] + " 재생기가 떴는데 정지 그림이 보임");
        seen[k[0]] = 1;
      });
    });
    must(seen.done, "done canvas 가 하나도 없음");
  });
  check("icon.offline", async function () {
    await until(function () { return root.classList.contains("wb-player"); }, 3500);
    var ext = performance.getEntriesByType("resource").filter(function (e) { return /^http/.test(e.name); });
    must(ext.length === 0, "외부 요청: " + ext.map(function (e) { return e.name; }).join(", "));
  });
  check("icon.copy-reacts", async function () {
    var r = labWith(".blk.copy .btn-copy");
    if (!r) return "건너뜀";
    must(await until(function () { return root.classList.contains("wb-player"); }, 3500), "재생기가 뜨지 않음");
    var c = cv(r[0], ".btn-copy");
    await withClip(function () { return Promise.resolve(); }, null, async function () {
      r[1].click();
      must(await until(function () { return c.dataset.v === "on"; }), "복사 뒤 data-v " + c.dataset.v);
    });
    await sleep(1300);
    must(c.dataset.v === "on", "1.3초에 벌써 " + c.dataset.v);
    must(await until(function () { return c.dataset.v === "off"; }, 900), "1.6초 뒤 data-v " + c.dataset.v);
  });
  check("icon.done-restored", async function () {
    var r = labWith(".btn-done");
    if (!r) return "건너뜀";
    must(await until(function () { return root.classList.contains("wb-player"); }, 3500), "재생기가 뜨지 않음");
    var c = cv(r[0], ".btn-done");
    WB.store.set("done", [r[0].id]);
    WB.labSync(); // 다시 읽기와 같은 길: 이벤트 없이 저장값으로 칠한다
    must(await until(function () { return c.dataset.v === "on"; }), "저장된 완료로 칠한 뒤 data-v " + c.dataset.v);
    r[1].click(); // 사용자가 풀면 따라 꺼진다
    must(await until(function () { return c.dataset.v === "off"; }), "완료를 푼 뒤 data-v " + c.dataset.v);
  });
  check("icon.timer-follows", async function () {
    var r = labWith(".timer[data-min]");
    if (!r) return "건너뜀";
    must(await until(function () { return root.classList.contains("wb-player"); }, 3500), "재생기가 뜨지 않음");
    var sec = r[0], c = cv(sec, ".timer"), total = Math.round(parseFloat(r[1].dataset.min) * 60);
    must(c.dataset.v === "100", "처음 data-v " + c.dataset.v);
    await withClock(async function (k) {
      sec.querySelector(".t-go").click();
      k.off = total * 500;
      must(await until(function () { return Math.abs(+c.dataset.v - 50) <= 1; }, 1500), "절반 지났을 때 data-v " + c.dataset.v);
      sec.querySelector(".t-rst").click();
      must(c.dataset.v === "100", "다시 뒤 data-v " + c.dataset.v);
    });
  });
  // 정지 그림 판: 모션 줄이기 판에서 돈다(재생기를 안 띄우는 길은 ?noplayer=1 과 같다)
  check("icon.reduced", async function () {
    await sleep(300);
    must(!root.classList.contains("wb-player"), "모션 줄이기인데 wb-player");
  }, "reduced");
  check("icon.fallback", async function () {
    if (!labs().length) return "건너뜀";
    must(!root.classList.contains("wb-player"), "wb-player 가 붙음");
    $$(".ico[data-icon]").forEach(function (s) {
      var c = s.querySelector("canvas");
      must(!c || getComputedStyle(c).display === "none", s.dataset.icon + " canvas 가 보임");
    });
    var r = labWith(".btn-done");
    must(shown(r[0].querySelector(".btn-done .ico-off")) && !shown(r[0].querySelector(".btn-done .ico-on")), "완료 전 정지 그림이 done.svg 가 아님");
    await doneCheck(); // 누르고 → 풀기
    r[1].click();
    must(shown(r[0].querySelector(".btn-done .ico-on")), "완료 뒤 done-on.svg 가 안 보임");
    if (labWith(".blk.copy .btn-copy")) {
      await copyOk();
      var b = $$(".lab:not([hidden]) .btn-copy")[0];
      must(shown(b.querySelector(".ico-on")), "복사 뒤 copy-on.svg 가 안 보임");
      must(await until(function () { return shown(b.querySelector(".ico-off")); }, 2000), "1.6초 뒤 copy.svg 로 돌아오지 않음");
    }
    var t = labWith(".timer[data-min]");
    if (t) {
      await timerRun();
      var arc = t[1].querySelector(".arc"), total = Math.round(parseFloat(t[1].dataset.min) * 60);
      var want = (total - 3) / total * 100 - 100;
      must(Math.abs(parseFloat(arc.getAttribute("stroke-dashoffset")) - want) <= 1, "남은 호 dashoffset " + arc.getAttribute("stroke-dashoffset") + ", 기대 " + want.toFixed(1));
    }
  }, "reduced");

  /* ---- 실행기 ---- */
  function snapshot() {
    var pre = "wb:" + WB.meta.id + ":", s = {};
    try { for (var i = 0; i < localStorage.length; i++) { var k = localStorage.key(i); if (k.indexOf(pre) === 0) s[k] = localStorage.getItem(k); } } catch (e) {}
    return { n: WB.cur(), store: s, pre: pre };
  }
  async function restore(s) {
    if (!$("#dl").hidden || !$("#dh").hidden) key(document.body, "Escape");
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    WB.go(s.n);
    try {
      for (var i = localStorage.length - 1; i >= 0; i--) { var k = localStorage.key(i); if (k.indexOf(s.pre) === 0 && !(k in s.store)) localStorage.removeItem(k); }
      Object.keys(s.store).forEach(function (k) { localStorage.setItem(k, s.store[k]); });
    } catch (e) {}
    if (WB.labSync) WB.labSync(); // 실습 화면(체크·완료·타이머)을 되돌린 저장값대로 다시 칠한다
    await frame();
  }
  async function run() {
    if (document.readyState !== "complete") await new Promise(function (r) { addEventListener("load", r); });
    await frame(); await frame();
    if (!window.WB) T.push({ name: "engine.load", ok: false, detail: "window.WB 가 없음" });
    for (var i = 0; window.WB && i < Q.length; i++) {
      var q = Q[i];
      if (q.pass !== PASS) continue;
      var s = snapshot(), r = { name: q.name, ok: true, detail: "" };
      try {
        var v = await Promise.race([Promise.resolve().then(q.fn), sleep(5000).then(function () { throw new Error("5초 시간 초과"); })]);
        if (typeof v === "string") r.detail = v;
      } catch (e) { r.ok = false; r.detail = String(e && e.message || e); }
      T.push(r);
      try { await restore(s); } catch (e) {}
    }
    var out = document.createElement("script");
    out.type = "application/json";
    out.id = "wb-check";
    out.textContent = JSON.stringify({ WBCHECK: true, pass: PASS, width: innerWidth, results: T });
    document.body.appendChild(out);
  }
  run();
})();
