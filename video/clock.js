/* =====================================================================
 * video/clock.js : 설명 영상 촬영용 '가상 시계'와 연출 도구 (앱 코드에는 쓰이지 않아요)
 *
 * record.js가 촬영할 때 모든 화면(무대 stage.html, 그 안의 앱 iframe)에 먼저 넣어요.
 *   - 시계(Date, setTimeout, setInterval, requestAnimationFrame, CSS 움직임)를
 *     진짜 시간이 아니라 __advance(밀리초)를 부를 때만 흐르게 해요.
 *     그래서 화면을 찍는 데 오래 걸려도 영상 속 움직임은 매끄러워요.
 *   - 서버 응답(fetch)은 진짜 시간으로 와요. 기다리는 동안은 record.js가 알아서 건너뛰어요.
 *   - 앱 화면 위 연출 도구: 마우스 커서(__click), 강조(__ring: 강조할 곳만 밝게, 주변은 부드럽게 어둡게), 스포트라이트(__spot),
 *     글자 입력(__type), 선택 상자(__select), 부드러운 스크롤(__scrollTo)
 * Heyhyehye/day-app 의 video/clock.js 를 이 앱(Next.js, 카카오 지도)에 맞게 고쳤어요.
 * ===================================================================== */
(function () {
  if (window.__vclock) return;
  window.__vclock = true;

  var RealDate = Date;
  var BASE = RealDate.now();       // 이 화면이 열린 진짜 시각에서 시작해요
  var t = 0;                       // 이 화면이 열린 뒤 흐른 가상 시간 (밀리초)
  var shift = 0;                   // 날짜(Date)만 진짜 시각에 맞추려고 더한 시간
  function nowMs() { return BASE + t + shift; }
  // 찍는 데 시간이 걸려서 가상 시계가 진짜 시각보다 늦어지면, 날짜만 진짜 시각으로 당겨요.
  // (앱이 서버 응답의 유효 시각을 이 기기 시계와 비교하기 때문이에요. 움직임과 타이머는 그대로예요)
  window.__syncDate = function () { var gap = RealDate.now() - nowMs(); if (gap > 0) shift += gap; return gap; };

  // ----- 시계 -----
  function VDate() {
    var a = Array.prototype.slice.call(arguments);
    if (!(this instanceof VDate)) return new RealDate(nowMs()).toString();
    return a.length ? new (Function.prototype.bind.apply(RealDate, [null].concat(a)))() : new RealDate(nowMs());
  }
  VDate.prototype = RealDate.prototype;
  VDate.now = nowMs;
  VDate.UTC = RealDate.UTC;
  VDate.parse = RealDate.parse;
  window.Date = VDate;
  try { performance.now = function () { return t; }; } catch (e) { /* 무시 */ }

  // ----- 타이머 -----
  var RealSetTimeout = window.setTimeout;   // 진짜 타이머 (__settle에서만 써요)
  var timers = [];
  var seq = 1;
  window.setTimeout = function (fn, ms) {
    var id = seq++;
    timers.push({ id: id, at: t + Math.max(0, Number(ms) || 0), fn: fn, args: Array.prototype.slice.call(arguments, 2) });
    return id;
  };
  window.setInterval = function (fn, ms) {
    var id = seq++;
    var every = Math.max(16, Number(ms) || 0);
    timers.push({ id: id, at: t + every, fn: fn, every: every, args: Array.prototype.slice.call(arguments, 2) });
    return id;
  };
  window.clearTimeout = window.clearInterval = function (id) {
    timers = timers.filter(function (x) { return x.id !== id; });
  };
  var rafs = [];
  var rafSeq = 1;
  window.requestAnimationFrame = function (fn) { var id = rafSeq++; rafs.push({ id: id, fn: fn }); return id; };
  window.cancelAnimationFrame = function (id) { rafs = rafs.filter(function (x) { return x.id !== id; }); };

  // ----- 움직임 (tween) -----
  var tweens = [];
  function ease(k, e) {
    if (e === 'linear') return k;
    if (e === 'out') return 1 - Math.pow(1 - k, 3);
    if (e === 'in') return k * k * k;
    if (e === 'back') { var c = 1.5; return 1 + (c + 1) * Math.pow(k - 1, 3) + c * Math.pow(k - 1, 2); }
    return k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;   // 기본: 부드럽게 들어가고 나가기
  }
  // __tween({ from, to, dur, delay, ease, apply(v, k), done })  from/to는 숫자 또는 숫자 배열
  window.__tween = function (o) {
    tweens.push({ s: t + (o.delay || 0), d: Math.max(1, o.dur || 1), from: o.from, to: o.to, e: o.ease, apply: o.apply, done: o.done });
  };
  function runTweens() {
    var list = tweens;
    tweens = [];
    var keep = list.filter(function (x) {
      if (t < x.s) return true;
      var k = Math.min(1, (t - x.s) / x.d);
      var e = ease(k, x.e);
      var v = Array.isArray(x.from)
        ? x.from.map(function (f, i) { return f + (x.to[i] - f) * e; })
        : x.from + (x.to - x.from) * e;
      try { x.apply(v, k); } catch (err) { /* 무시 */ }
      if (k >= 1) { if (x.done) { try { x.done(); } catch (err) { console.error(err); } } return false; }
      return true;
    });
    tweens = keep.concat(tweens);
  }

  // CSS 애니메이션과 전환도 가상 시계에 맞춰 멈춰 두고 직접 시간을 넣어요
  function syncAnimations() {
    if (!document.getAnimations) return;
    document.getAnimations().forEach(function (a) {
      try {
        if (a.__vs == null) { a.__vs = t; a.pause(); }
        var local = t - a.__vs;
        var timing = a.effect && a.effect.getComputedTiming ? a.effect.getComputedTiming() : null;
        if (timing && isFinite(timing.endTime) && local >= timing.endTime) { a.finish(); return; }
        a.currentTime = local;
      } catch (e) { /* 무시 */ }
    });
  }

  // 가상 시간을 dt만큼 흘려요 (record.js가 프레임마다 불러요)
  window.__advance = function (dt) {
    var end = t + dt;
    for (var guard = 0; guard < 800; guard++) {
      timers.sort(function (a, b) { return a.at - b.at; });
      var n = timers[0];
      if (!n || n.at > end) break;
      t = Math.max(t, n.at);
      if (n.every) n.at += n.every; else timers.shift();
      try { if (typeof n.fn === 'function') n.fn.apply(window, n.args); } catch (e) { console.error(e); }
    }
    t = end;
    var cbs = rafs; rafs = [];
    cbs.forEach(function (cb) { try { cb.fn(t); } catch (e) { console.error(e); } });
    runTweens();
    syncAnimations();
  };
  window.__now = function () { return t; };

  // 사진 찍기 직전에 불러요: 밀린 일(React 렌더, 이벤트)을 먼저 처리하고 새 움직임도 가상 시계에 맞춰 멈춰 둬요
  window.__settle = function () {
    return new Promise(function (resolve) {
      RealSetTimeout.call(window, function () {
        RealSetTimeout.call(window, function () { syncAnimations(); resolve(); }, 0);
      }, 0);
    });
  };

  // ===== 앱 화면 연출 도구 (앱 iframe 안에서 써요) =====
  var YELLOW = '#ffd84d', INK = '#2a2a28';
  function $(sel) { return typeof sel === 'string' ? document.querySelector(sel) : sel; }
  function overlay(css) {
    var d = document.createElement('div');
    d.setAttribute('data-video', '');
    d.style.cssText = 'position:fixed;pointer-events:none;z-index:2147483600;' + css;
    document.body.appendChild(d);
    return d;
  }
  function center(el) { var r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, r: r }; }

  // ----- 마우스 커서 -----
  var cur = null, cx = 720, cy = 470;
  function cursorEl() {
    if (cur && cur.isConnected) return cur;
    cur = document.createElement('div');
    cur.id = '__vcursor';
    cur.setAttribute('data-video', '');
    cur.style.cssText = 'position:fixed;left:0;top:0;width:30px;height:30px;pointer-events:none;z-index:2147483646;transform-origin:0 0;opacity:0;';
    cur.innerHTML = '<svg width="30" height="30" viewBox="0 0 30 30"><path d="M4 2 L4 24 L9.6 18.8 L13.4 27.4 L17.4 25.6 L13.7 17.2 L21.4 17.2 Z" fill="' + INK + '" stroke="#fbf9f5" stroke-width="2" stroke-linejoin="round"/></svg>';
    document.body.appendChild(cur);
    placeCursor();
    return cur;
  }
  window.__camScale = 1;   // 무대 카메라 배율 (커서가 확대돼도 같은 크기로 보이게 나눠 줘요)
  function placeCursor(press) {
    if (!cur) return;
    var s = (press || 1) / (window.__camScale || 1);
    cur.style.transform = 'translate(' + cx + 'px,' + cy + 'px) scale(' + s + ')';
  }
  window.__placeCursor = placeCursor;
  window.__cursorShow = function (on, dur) {
    var el = cursorEl();
    __tween({ from: Number(el.style.opacity || 0), to: on ? 1 : 0, dur: dur || 250, apply: function (v) { el.style.opacity = v; } });
  };
  window.__cursorAt = function (x, y) { cursorEl(); cx = x; cy = y; placeCursor(); };
  // 커서를 (x, y)로 움직여요. 거리에 따라 시간이 달라져요
  function glide(x, y, dur, done) {
    cursorEl();
    var d = Math.hypot(x - cx, y - cy);
    var ms = dur != null ? dur : Math.min(800, 260 + d * 0.55);
    __tween({ from: [cx, cy], to: [x, y], dur: ms, ease: 'inout', apply: function (v) { cx = v[0]; cy = v[1]; placeCursor(); }, done: done });
    return ms;
  }
  window.__moveTo = function (sel, dur, dx, dy) {
    var el = $(sel);
    if (!el) { console.error('moveTo: 못 찾음 ' + sel); return false; }
    var c = center(el);
    return glide(c.x + (dx || 0), c.y + (dy || 0), dur);
  };
  // 누른 자리에 노란 물결
  function ripple(x, y) {
    var dot = overlay('left:' + (x - 26) + 'px;top:' + (y - 26) + 'px;width:52px;height:52px;border-radius:50%;' +
      'background:rgba(255,216,77,.45);box-shadow:0 0 0 3px ' + INK + ';opacity:0;');
    __tween({ from: [0.3, 0], to: [1, 1], dur: 160, ease: 'out', apply: function (v) { dot.style.transform = 'scale(' + v[0] + ')'; dot.style.opacity = v[1]; } });
    __tween({ from: [1, 1], to: [1.5, 0], dur: 420, delay: 200, ease: 'out', apply: function (v) { dot.style.transform = 'scale(' + v[0] + ')'; dot.style.opacity = v[1]; }, done: function () { dot.remove(); } });
  }
  function press() {
    __tween({ from: 1, to: 0.82, dur: 90, apply: function (v) { placeCursor(v); } });
    __tween({ from: 0.82, to: 1, dur: 140, delay: 100, apply: function (v) { placeCursor(v); } });
  }
  // 커서가 가서 누르기: 움직이는 데 걸리는 시간(ms)을 돌려줘요. 누르는 순간 요소를 다시 찾아요(화면이 새로 그려졌을 수 있어서)
  window.__click = function (sel, opt) {
    opt = opt || {};
    var el = $(sel);
    if (!el) { console.error('click: 못 찾음 ' + sel); return false; }
    var c = center(el);
    var x = c.x + (opt.dx || 0), y = c.y + (opt.dy || 0);
    var ms = glide(x, y, opt.dur, function () {
      press();
      ripple(x, y);
      setTimeout(function () {
        var now = (el.isConnected ? el : $(sel)) || el;
        if (opt.native) now.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
        now.click();
      }, 60);
    });
    return ms + 60;
  };
  // 커서 없이 바로 누르기 (화면 밖 준비용)
  window.__rawClick = function (sel) { var el = $(sel); if (!el) return false; el.click(); return true; };

  // 화면에 실제로 보이는 부분만 재요 (스크롤 상자 밖으로 잘린 부분은 빼요)
  function visibleRect(el) {
    var r = el.getBoundingClientRect();
    var L = r.left, T = r.top, R = r.right, B = r.bottom;
    for (var p = el.parentElement; p && p !== document.body && p !== document.documentElement; p = p.parentElement) {
      var cs = getComputedStyle(p), clipX = /hidden|auto|scroll|clip/.test(cs.overflowX), clipY = /hidden|auto|scroll|clip/.test(cs.overflowY);
      if (!clipX && !clipY) continue;
      var pr = p.getBoundingClientRect();
      if (clipX) { L = Math.max(L, pr.left + p.clientLeft); R = Math.min(R, pr.left + p.clientLeft + p.clientWidth); }
      if (clipY) { T = Math.max(T, pr.top + p.clientTop); B = Math.min(B, pr.top + p.clientTop + p.clientHeight); }
      // 스크롤 상자 위·아래에 붙어 있는 머리글(sticky)이 가리는 부분도 빼요 (예: AI 챗봇 위쪽 안내 카드)
      for (var i = 0; i < p.children.length; i++) {
        var c = p.children[i];
        if (c === el || c.contains(el) || getComputedStyle(c).position !== 'sticky') continue;
        var cr = c.getBoundingClientRect();
        if (!cr.height || cr.right <= L || cr.left >= R) continue;
        if (cr.top <= T + 1 && cr.bottom > T) T = cr.bottom;
        else if (cr.bottom >= B - 1 && cr.top < B) B = cr.top;
      }
    }
    var cut = { l: L > r.left + 0.5 || L < 0, t: T > r.top + 0.5 || T < 0, r: R < r.right - 0.5 || R > innerWidth, b: B < r.bottom - 0.5 || B > innerHeight };
    L = Math.max(L, 0); T = Math.max(T, 0); R = Math.min(R, innerWidth); B = Math.min(B, innerHeight);
    return { left: L, top: T, right: R, bottom: B, width: Math.max(0, R - L), height: Math.max(0, B - T), cut: cut };
  }
  // 강조할 상자: 여백(pad)만큼 바깥으로, 잘린 쪽은 바깥으로 넘치지 않게 안쪽으로 붙여요
  function focusBox(el, pad, radius) {
    var v = visibleRect(el);
    if (v.width < 4 || v.height < 4) return null;
    var x = v.cut.l ? v.left + 3 : v.left - pad, y = v.cut.t ? v.top + 3 : v.top - pad;
    var w = (v.cut.r ? v.right - 3 : v.right + pad) - x, h = (v.cut.b ? v.bottom - 3 : v.bottom + pad) - y;
    var rad = radius != null ? radius : (parseFloat(getComputedStyle(el).borderTopLeftRadius) || 10) + pad;
    return { x: x, y: y, w: w, h: h, r: Math.max(4, Math.min(rad, w / 2, h / 2)) };
  }

  // ----- 강조: 강조할 곳만 밝게 두고 나머지를 부드럽게 어둡게 해요 (선은 그리지 않아요) -----
  //   밝은 자리의 가장자리는 흐릿하게 번져요. 연달아 강조하면 밝은 자리가 다음 요소로 스르륵 옮겨 가고,
  //   요소가 움직이면(스크롤 등) 따라가요. 스포트라이트(__spot)는 한 겹 더 깔려서, 그 안에서 또 강조할 수 있어요.
  var SVGNS = 'http://www.w3.org/2000/svg', focusCount = 0;
  function Focus(level, z) { this.level = level; this.z = z; this.el = null; this.b = null; this.a = 0; this.tok = 0; this.id = 'vf' + (++focusCount); }
  Focus.prototype.draw = function () {
    if (!this.el) this.el = overlay('left:0;top:0;width:100vw;height:100vh;z-index:' + this.z + ';');
    if (!this.b || this.a < 0.003) { this.el.innerHTML = ''; return; }
    var W = innerWidth, H = innerHeight, b = this.b, id = this.id;
    this.el.innerHTML = '<svg xmlns="' + SVGNS + '" width="' + W + '" height="' + H + '" style="display:block"><defs>' +
      '<filter id="' + id + 'f" filterUnits="userSpaceOnUse" x="0" y="0" width="' + W + '" height="' + H + '"><feGaussianBlur stdDeviation="6"/></filter>' +
      '<mask id="' + id + 'm" maskUnits="userSpaceOnUse" x="0" y="0" width="' + W + '" height="' + H + '">' +
      '<rect width="' + W + '" height="' + H + '" fill="#fff"/>' +
      '<rect x="' + b.x.toFixed(1) + '" y="' + b.y.toFixed(1) + '" width="' + b.w.toFixed(1) + '" height="' + b.h.toFixed(1) + '" rx="' + b.r.toFixed(1) + '" fill="#000" filter="url(#' + id + 'f)"/></mask></defs>' +
      '<rect width="' + W + '" height="' + H + '" fill="rgb(30,30,28)" fill-opacity="' + (this.level * this.a).toFixed(3) + '" mask="url(#' + id + 'm)"/></svg>';
  };
  Focus.prototype.go = function (el, pad, radius, dur) {
    var self = this, tok = ++this.tok;
    var target = function () { return focusBox(el, pad, radius); };
    if (!target()) return;
    var from = this.b && this.a > 0.05 ? this.b : null, a0 = from ? this.a : 0;
    var IN = from ? 480 : 340, OUT = 380, D = Math.max(IN + 300 + OUT, dur);
    __tween({ from: 0, to: D, dur: D, ease: 'linear', apply: function (ms) {
      if (tok !== self.tok) return;
      var cur = target() || self.b;
      if (ms < IN) {
        var e = ease(ms / IN, from ? undefined : 'out');
        self.b = from ? { x: from.x + (cur.x - from.x) * e, y: from.y + (cur.y - from.y) * e, w: from.w + (cur.w - from.w) * e,
          h: from.h + (cur.h - from.h) * e, r: from.r + (cur.r - from.r) * e } : cur;
        self.a = a0 + (1 - a0) * e;
      } else {
        self.b = cur;
        self.a = ms > D - OUT ? ease((D - ms) / OUT) : 1;
      }
      self.draw();
    }, done: function () { if (tok === self.tok) { self.a = 0; self.draw(); } } });
  };
  var RING = new Focus(0.3, 2147483420), SPOT = new Focus(0.34, 2147483400);

  window.__ring = function (sel, dur, pad, radius) {
    var el = $(sel);
    if (!el) { console.error('ring: 못 찾음 ' + sel); return false; }
    RING.go(el, (pad == null ? 6 : pad) + 6, radius, dur || 1600);
    return true;
  };
  window.__spot = function (sel, dur, pad, radius) {
    var el = $(sel);
    if (!el) { console.error('spot: 못 찾음 ' + sel); return false; }
    SPOT.go(el, (pad == null ? 8 : pad) + 6, radius, dur || 2000);
    return true;
  };

  // ----- 입력 (React가 알아채도록 원래 value 설정 함수를 써요) -----
  function setNative(el, value) {
    var proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, value);
  }
  window.__setValue = function (sel, value) {
    var el = $(sel);
    if (!el) { console.error('setValue: 못 찾음 ' + sel); return false; }
    setNative(el, value);
    el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
    return true;
  };
  window.__select = window.__setValue;
  // 한 글자씩 입력해요. 끝나는 데 걸리는 시간(ms)을 돌려줘요
  window.__type = function (sel, text, gap, keep) {
    var el = $(sel);
    if (!el) { console.error('type: 못 찾음 ' + sel); return false; }
    el.focus({ preventScroll: true });
    if (!keep) { setNative(el, ''); el.dispatchEvent(new Event('input', { bubbles: true })); }
    var chars = Array.from(text);
    chars.forEach(function (ch, i) {
      setTimeout(function () {
        var now = (el.isConnected ? el : $(sel)) || el;
        setNative(now, now.value + ch);
        now.dispatchEvent(new Event('input', { bubbles: true }));
      }, (i + 1) * (gap || 90));
    });
    return (chars.length + 1) * (gap || 90);
  };

  // ----- 부드러운 스크롤 -----
  // box: 스크롤 상자 선택자 (없으면 문서 전체). target: 숫자(px) 또는 '이 요소가 위에서 offset px에 오게'
  window.__scrollTo = function (boxSel, target, dur, offset) {
    var box = boxSel ? $(boxSel) : document.scrollingElement;
    if (!box) { console.error('scroll: 못 찾음 ' + boxSel); return false; }
    var to = target;
    if (typeof target === 'string') {
      var el = $(target);
      if (!el) { console.error('scroll target: 못 찾음 ' + target); return false; }
      var top = boxSel ? box.getBoundingClientRect().top : 0;
      to = box.scrollTop + el.getBoundingClientRect().top - top - (offset || 0);
    }
    to = Math.max(0, Math.min(to, box.scrollHeight - box.clientHeight));
    var from = box.scrollTop, d = dur || 800, NOTCH = 60, ticks = [], last = 0;
    __tween({ from: from, to: to, dur: d, apply: function (v) { box.scrollTop = v; } });
    // 휠 한 칸(60px)을 지날 때마다 그 시각(ms)을 적어 둬요: 소리를 화면이 실제로 움직이는 때에 맞춰요
    for (var i = 1; i <= 400; i++) {
      var n = Math.floor(Math.abs(to - from) * ease(i / 400) / NOTCH);
      if (n > last) { ticks.push(Math.round(d * i / 400)); last = n; }
    }
    return { dist: Math.round(Math.abs(to - from)), ticks: ticks };
  };
})();
