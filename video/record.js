/* =====================================================================
 * video/record.js : 미리보기.zip 설명 영상을 만들어요. (1920x1080 MP4)
 *
 * 쓰는 법 (저장소 맨 위 폴더에서)
 *   node video/record.js                       ← 영상: video/out/miriboki-zip.mp4 (+ 자막 .srt, 장면 시각)
 *   FPS=10 SNAP=1 node video/record.js /tmp/p.mp4   ← 빠른 미리 보기 (장면마다 확인용 사진도 snaps/에)
 *   SOUND=0 node video/record.js              ← 소리 없이
 *   SITE=http://localhost:3000 node video/record.js ← 다른 주소의 앱으로 찍기 (카카오 지도 도메인 등록 필요)
 *
 * 필요한 것: Node.js, Playwright(Chromium), ffmpeg, (소리) Python 3와 numpy
 *
 * 어떻게 찍냐면
 *   - 배포된 진짜 사이트를 그대로 열어서 조작해요. 화면은 하나도 꾸미지 않아요.
 *   - stage.html(무대)을 사이트와 같은 주소로 띄우고, 그 안 iframe에 사이트를 열어요.
 *   - clock.js가 시계를 멈춰 두고 한 프레임씩 시간을 흘리면서 화면을 찍어요.
 *     서버 응답을 기다리는 시간은 영상에서 건너뛰어요. (로딩 표시가 잠깐만 보여요)
 *   - 비교 장면을 위해 찍기 전에 집 2곳을 저장해 두고, 다 찍은 뒤에는 저장한 집과 메모를 모두 지워요.
 *   - 자막 문구와 입력 글자는 captions.js, 장면 순서와 동작은 아래 '장면' 부분에서 고쳐요.
 * ===================================================================== */
const { chromium } = require('playwright');
const { spawn, spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const { PROGRESS, CAPTIONS, INPUTS, SETUP_HOUSES } = require('./captions');

const SITE = (process.env.SITE || 'https://neighborhood-preview-kzcj.vercel.app').replace(/\/$/, '');
const SITE_LABEL = process.env.SITE_LABEL || SITE.replace(/^https?:\/\//, '');
const OUT = path.resolve(process.argv[2] || path.join(__dirname, 'out', 'miriboki-zip.mp4'));
const FPS = Number(process.env.FPS || 30);
const DT = 1000 / FPS;
const SNAP = !!process.env.SNAP;
const KEEP = !!process.env.KEEP;          // KEEP=1 이면 다 찍은 뒤 저장한 집을 지우지 않아요

const clockSrc = fs.readFileSync(path.join(__dirname, 'clock.js'), 'utf8');
const stageSrc = fs.readFileSync(path.join(__dirname, 'stage.html'), 'utf8');

let page, ffmpeg, frameNo = 0, vt = 0;
const marks = [];     // 장면이 끝난 시각
const cues = [];      // 효과음: 언제(t초) 무슨 소리(kind)
const caps = [];      // 자막이 나온 시각 (srt 만들기)
const sleep = ms => new Promise(r => setTimeout(r, ms));
const q = s => JSON.stringify(s);
function cue(kind, at, pan, dur) { const c = { t: +(at / 1000).toFixed(3), kind, pan: pan || 0 }; if (dur) c.dur = +(dur / 1000).toFixed(3); cues.push(c); }

// ---------- 프레임 ----------
async function advanceAll(dt) {
  for (const f of page.frames()) await f.evaluate(d => { if (window.__advance) window.__advance(d); }, dt).catch(() => {});
}
// 날짜를 진짜 시각에 맞춰요 (장면이 끝날 때마다)
async function syncDates() {
  for (const f of page.frames()) await f.evaluate(() => window.__syncDate ? window.__syncDate() : 0).catch(() => {});
}
async function settleAll() {
  for (const f of page.frames()) await f.evaluate(() => window.__settle ? window.__settle() : null).catch(() => {});
}
async function frame() {
  await advanceAll(DT);
  await settleAll();
  const buf = await page.screenshot({ type: 'jpeg', quality: 92 });
  if (!ffmpeg.stdin.write(buf)) await new Promise(r => ffmpeg.stdin.once('drain', r));
  frameNo++;
  vt += DT;
}
// ms 동안 화면을 찍으며 기다려요
async function hold(ms) {
  const n = Math.max(1, Math.round(ms / DT));
  for (let i = 0; i < n; i++) await frame();
}
// 앱 화면(iframe) 안에서 실행
function appFrame() { return page.frames().find(f => f !== page.mainFrame() && f.parentFrame() === page.mainFrame()); }
async function A(fn, arg) { return appFrame().evaluate(fn, arg); }
// 조건이 맞을 때까지 기다려요. 영상에는 최대 showMs까지만 담고, 그 뒤로는 찍지 않고(영상에서 건너뛰고) 기다려요.
async function until(fn, showMs, label, timeoutMs) {
  const ok = async () => !!(await A(fn).catch(() => false));
  const start = vt;
  while (vt - start < (showMs || 0)) { if (await ok()) return true; await frame(); }
  const t0 = Date.now();
  while (Date.now() - t0 < (timeoutMs || 60000)) {
    if (await ok()) { await advanceAll(1); await settleAll(); return true; }
    await sleep(80);
    await advanceAll(80);   // 진짜 시간만큼만 흘려요 (앱의 시간 초과가 일찍 터지지 않게)
  }
  console.warn('  (기다리다 넘어감) ' + (label || fn.toString().slice(0, 80)));
  return false;
}
// 무대 조작: S.xxx(...) 를 그대로 불러요
async function S(expr) {
  const r = await page.evaluate('S.' + expr);
  if (r === false) console.warn('  (건너뜀) ' + expr);
  return r;
}

// ---------- 연출 도구 ----------
// 커서가 가서 누르기 (after: 누른 뒤 더 기다릴 시간)
async function click(sel, opt) {
  opt = opt || {};
  const ms = await S(`click(${q(sel)}, ${q({ dx: opt.dx, dy: opt.dy, dur: opt.dur })})`);
  if (ms === false) return false;
  cue('tap', vt + ms);
  await hold(ms + (opt.after == null ? 380 : opt.after));
  return true;
}
async function moveTo(sel, dur) { const ms = await S(`moveTo(${q(sel)}, ${dur || 'undefined'})`); if (ms) await hold(ms); }
async function ring(sel, dur, pad, wait) {
  await S(`ring(${q(sel)}, ${dur || 1600}, ${pad == null ? 6 : pad})`);
  if (wait !== false) await hold(wait == null ? (dur || 1600) : wait);
}
async function spot(sel, dur, pad) { return S(`spot(${q(sel)}, ${dur || 2000}, ${pad == null ? 8 : pad})`); }
async function type(sel, text, gap) {
  const ms = await S(`type(${q(sel)}, ${q(text)}, ${gap || 80})`);
  if (ms === false) return;
  Array.from(text).forEach((ch, i) => { if (ch.trim()) cue('key', vt + (i + 1) * (gap || 80)); });
  await hold(ms + 250);
}
// 스크롤: 휠이 한 칸 돌 때마다 '틱' (화면이 실제로 움직이는 때에 맞춰요)
async function scroll(box, target, dur, offset) {
  const r = await S(`scroll(${q(box)}, ${q(target)}, ${dur || 800}, ${offset || 0})`);
  if (r && r.ticks) r.ticks.forEach(ms => cue('wheel', vt + ms));
}
// 카메라 (3D): 각도 rx(위아래로 기울기), ry(좌우로 돌리기), rz(살짝 비틀기), 배율 s 또는 margin/max로 맞춤
//   빠르게 휙 옮길 때(dur 750ms 이하)는 작은 '슉' 소리를 넣어요. 도착한 뒤에는 저절로 천천히 흘러요(drift).
function swish(dur) { if (dur != null && dur <= 750) cue('swish', vt + dur * 0.35); }
const cam = {
  shot: (sel, o) => { o = o || {}; swish(o.dur); return S(`shot(${q(sel)}, ${q(o)})`); },
  look: (x, y, s, dur, o) => { swish(dur); return S(`look(${x}, ${y}, ${s}, ${dur == null ? 900 : dur}, ${q(o || {})})`); },
  wide: (dur, o) => { swish(dur); return S(`wide(${dur == null ? 900 : dur}, ${q(o || {})})`); },
  reset: dur => S(`reset(${dur == null ? 900 : dur})`),
  nudge: (o, dur) => S(`nudge(${q(o || {})}, ${dur == null ? 700 : dur})`)
};
// 자막
async function cap(id) {
  const c = id && CAPTIONS[id];
  if (!c) { caps.push({ at: vt, id: null }); return S(`caption('', '', '', '')`); }
  caps.push({ at: vt, id });
  return S(`caption(${q(c.chip || '')}, ${q(c.num || '')}, ${q(c.title)}, ${q(c.body || '')})`);
}
// 장 넘김: 화면이 휙 번지며 밀려났다가 새 자리에서 또렷해져요.
//   번진 사이에 during()으로 화면 준비(버튼 끄기, 페이지 이동, 카메라 자리 잡기)를 해요.
let cutDir = 1;
async function cut(during) {
  cutDir = -cutDir;
  cue('whoosh', vt - 40);
  await cam.nudge({ zoom: 0.16, dx: 120 * cutDir, ry: 7 * cutDir }, 280);
  await S(`whip(true, 280)`);
  await hold(280);
  if (during) await during();
  await S(`whip(false, 380)`);
  await hold(380);
}
// 켜진 버튼을 하나씩 꺼요. (한 번에 모두 누르면 React가 마지막 것만 반영해서, 한 번 누를 때마다 화면이 바뀌길 기다려요)
async function clickEach(selector) {
  for (let i = 0; i < 20; i++) {
    const ok = await A(s => { const b = document.querySelector(s); if (!b) return false; b.click(); return true; }, selector);
    if (!ok) return;
    await advanceAll(16); await settleAll();
  }
}
async function progress(i, ms) { await S(`progress(${i}, ${ms || 8000})`); }
// 글자로 버튼 찾기: 찾은 요소에 data-v="name" 표시를 달아 선택자로 쓸 수 있게 해요
async function tag(selector, text, name) {
  return A(([s, t, n]) => {
    const el = [...document.querySelectorAll(s)].find(e => e.textContent.replace(/\s+/g, ' ').includes(t));
    if (el) el.setAttribute('data-v', n);
    return !!el;
  }, [selector, text, name]);
}
// 조건에 맞는 마지막 요소에 data-v="name" 표시
async function tagLast(selector, name) {
  return A(([s, n]) => { const all = document.querySelectorAll(s); const el = all[all.length - 1]; if (el) el.setAttribute('data-v', n); return !!el; }, [selector, name]);
}
async function mark(name) {
  await syncDates();
  marks.push({ name, sec: (vt / 1000).toFixed(1) });
  console.log(`[${(vt / 1000).toFixed(1)}s] ${name}  (${frameNo}프레임)`);
  if (SNAP) {
    const dir = path.join(path.dirname(OUT), 'snaps');
    fs.mkdirSync(dir, { recursive: true });
    await page.screenshot({ path: path.join(dir, String(marks.length).padStart(2, '0') + '-' + name + '.jpg'), type: 'jpeg', quality: 80 });
  }
}

/* ===================================================================
 * 장면
 *  앱 화면은 1440x810, 카메라 배율 1이면 전체가 보여요.
 * =================================================================== */
const sel = {
  mapWin: '.map-wrap',
  mapBox: '.address-map',
  detail: '#detail',
  seg: n => `.map-seg .map-seg-btn:nth-child(${n})`,          // 1 생활, 2 교통, 3 소음, 4 치안
  tab: n => `.detail-tabs .detail-tab:nth-child(${n})`,         // 1 생활편의, 2 교통, 3 소음, 4 치안, 5 월세, 6 주요 장소
  popup: '.address-map .facility-popup'
};

async function intro() {
  await S(`scene('intro')`);
  cue('chime', vt + 250);
  await hold(3300);
  // 창이 기울어진 채로 날아 들어와요
  await S(`frameIn(1300, ${q({ s: 0.9, rx: 8, ry: 13, rz: -1.5, drift: { ry: -6, zoom: 0.03, dur: 4000 } })})`);
  await S(`hideScene('intro', 650)`);
  cue('whoosh', vt);
  await hold(1100);
  await mark('intro');
}

// 시작: 집 주소 검색
async function openAddress() {
  await S(`cursorAt(980, 520)`);
  await S(`cursor(true, 300)`);
  await cap('open');
  await S(`showProgress(true, 600)`);
  await hold(500);
  // 머리글의 '내 집'으로 비스듬히 다가가요
  await cam.shot('.mb-home-btn', { s: 2.1, dx: 70, dy: 80, rx: 9, ry: -11, rz: 0.8, dur: 1100, drift: { ry: 3, zoom: 0.04, dur: 6000 } });
  await hold(700);
  await click('.mb-home-btn', { after: 300 });
  await type('#address-query', INPUTS.home, 75);
  await click('.home-search button', { after: 100 });
  await until(() => !!document.querySelector('.home-drop .address-option'), 1200, '주소 검색 결과');
  await hold(300);
  await ring('.home-drop .address-option', 900, 4, 700);
  await click('.home-drop .address-option', { after: 200 });
  // 반대쪽으로 돌며 물러나서 화면 전체가 채워지는 걸 봐요
  await cam.wide(1400, { s: 0.93, rx: 5, ry: -11, rz: 0.8, drift: { ry: 7, zoom: 0.05, dur: 7000 } });
  await hold(500);
  // 지도, 시설, 월세, 정류장이 다 뜰 때까지
  await until(() => {
    const ready = document.querySelector('.kakao-map-canvas[data-map-ready="true"]');
    const pins = document.querySelectorAll('.facility-map-marker, .map-cluster').length;
    const rent = document.querySelector('#card-rent .card-value')?.textContent || '';
    const near = document.querySelector('.near-row strong')?.textContent || '';
    return ready && pins >= 6 && !/조회/.test(rent) && !/조회/.test(near);
  }, 2600, '주소 정보 불러오기');
  await hold(1000);
  await mark('address');
}

// 1. 생활
async function life() {
  await cut(async () => {
    // 스티커가 가린 사이: 생활 시설 종류를 모두 꺼 두고 하나씩 켜 보여 줘요 (이미 불러온 자료라 바로 나타나요)
    await cap('');
    await clickEach('.life-subs .map-sub[aria-pressed="true"]');
    await S(`cursorAt(700, 300)`);
    // 지도를 오른쪽에서 비스듬히 본 자리에서 시작해, 시설이 켜지는 동안 왼쪽으로 천천히 돌아요
    await cam.shot('.map-seg && .address-map', { margin: 14, max: 1.62, rx: 7, ry: 15, rz: -1.2, dur: 0, drift: { ry: -24, rx: 1, zoom: 0.07, dur: 8000 } });
  });
  await progress(0, 21000);
  await cap('life1');
  await hold(500);
  const all = await A(() => [...document.querySelectorAll('.life-subs .map-sub')].map(b => b.dataset.category));
  for (const [i, c] of all.entries()) {
    await click(`.life-subs .map-sub[data-category="${c}"]`, { after: i < 3 ? 480 : 180, dur: i < 3 ? undefined : 250 });
  }
  await hold(900);
  // 시설 하나 누르기: 혼자 있는 아이콘 중 다이소 → 없으면 아무거나
  await cap('life2');
  const pick = await A(() => {
    const box = document.querySelector('.address-map').getBoundingClientRect();
    const singles = [...document.querySelectorAll('.facility-map-marker')].filter(b => {
      const r = b.getBoundingClientRect();
      return r.left > box.left + 40 && r.right < box.right - 40 && r.top > box.top + 40 && r.bottom < box.bottom - 40;
    });
    const want = ['daiso', 'study', 'market', 'oliveyoung', 'print'];
    for (const w of want) { const b = singles.find(x => x.dataset.category === w); if (b) { b.setAttribute('data-v', 'pick'); return w; } }
    if (singles[0]) { singles[0].setAttribute('data-v', 'pick'); return singles[0].dataset.category; }
    return null;
  });
  console.log('  누른 시설:', pick);
  await click('[data-v="pick"]', { after: 200 });
  await until(() => !!document.querySelector('.address-map .facility-popup') && document.querySelector('#detail')?.classList.contains('is-open'), 600, '시설 상세');
  await until(() => /도보 \d+분/.test(document.querySelector('.address-map .facility-popup')?.textContent || ''), 1200, '도보 시간');
  // 왼쪽 위 팝업으로 휙 → 오른쪽 상세 창으로 휙
  await cam.shot(sel.popup, { s: 2.0, dy: 40, rx: 6, ry: 12, rz: -1, dur: 650 });
  await hold(500);
  await ring(sel.popup, 1400, 6, 1300);
  await cam.shot('.life-tiles .tile.is-selected', { s: 1.75, dy: 60, rx: 5, ry: -13, rz: 1, dur: 700 });
  await hold(450);
  await ring('.life-tiles .tile.is-selected', 1500, 5, 1400);
  // 상세 창에서 다른 시설 누르기 → 지도가 따라가요 (지도와 목록이 함께 보이게)
  await cap('life3');
  await cam.look(905, 430, 1.18, 900, { rx: 5, ry: -14, rz: 0.6, drift: { ry: 8, zoom: 0.04, dur: 7000 } });
  await hold(400);
  for (const c of ['oliveyoung', 'laundry']) {
    if (c === pick) continue;
    await click(`.life-tiles .tile[data-category="${c}"] .tile-name`, { after: 300 });
    await until(() => /도보 \d+분|직선/.test(document.querySelector('.address-map .facility-popup')?.textContent || ''), 900, '시설 상세 2');
    await hold(500);
    await ring(sel.popup, 1300, 6, 1200);
  }
  await hold(200);
  await mark('life');
}

// 2. 교통
async function transit() {
  await progress(1, 11000);
  await cap('transit1');
  // 지도 위로 반대 각도에서
  await cam.shot('.map-seg && .address-map', { margin: 14, max: 1.6, rx: 9, ry: -13, rz: 1.2, dur: 800, drift: { ry: 14, zoom: 0.05, dur: 6000 } });
  await hold(300);
  await click(sel.seg(2), { after: 200 });
  await A(() => document.querySelector('.facility-popup-close')?.click());
  await until(() => document.querySelectorAll('.transit-map-marker').length >= 2, 1200, '정류장 아이콘');
  await hold(700);
  await ring('.map-subs', 1400, 6, 1300);
  await cap('transit2');
  await click('.transit-map-marker[data-kind="bus"]', { after: 200 });
  await until(() => !!document.querySelector('.address-map .facility-popup') && /교통/.test(document.querySelector('#detail-title')?.textContent || ''), 900, '정류장 상세');
  await cam.shot(sel.popup, { s: 2.05, dy: 30, rx: 7, ry: 12, rz: -1, dur: 650 });
  await hold(450);
  await ring(sel.popup, 1500, 6, 1400);
  await cam.shot('#detail .station-layer-filters', { s: 1.8, dy: 40, rx: 5, ry: -12, rz: 1, dur: 700 });
  await hold(400);
  await ring('#detail .station-layer-filters', 1700, 6, 1600);
  await cam.look(905, 430, 1.18, 900, { rx: 6, ry: -13, rz: 0.5, drift: { ry: 7, zoom: 0.04, dur: 6000 } });
  await hold(300);
  await click('#detail .transit-station-list .facility-result[data-kind="subway"]', { after: 300 });
  await until(() => /도보|직선/.test(document.querySelector('.address-map .facility-popup')?.textContent || ''), 900, '역 상세');
  await hold(400);
  await ring(sel.popup, 1300, 6, 1200);
  await mark('transit');
}

// 3. 소음
async function noise() {
  await progress(2, 8000);
  await cap('noise1');
  await A(() => document.querySelector('.facility-popup-close')?.click());
  await cam.wide(800, { s: 0.98, rx: 7, ry: 9, rz: -1, drift: { ry: -5, zoom: 0.05, dur: 5000 } });
  await click(sel.seg(3), { after: 200 });
  await click(sel.tab(3), { after: 200 });
  await until(() => document.querySelectorAll('.noise-map-marker').length >= 1, 1000, '소음 아이콘');
  await hold(600);
  await click('.noise-map-marker', { after: 300 });
  await until(() => !!document.querySelector('.noise-popup'), 600, '소음 상세');
  await cam.shot('.noise-popup', { margin: 24, max: 1.75, rx: 5, ry: 13, rz: -1, dur: 650 });
  await hold(400);
  await ring('.noise-popup', 1600, 4, 1500);
  await cam.shot('#detail .detail-body > *:first-child', { margin: 24, max: 1.75, rx: 5, ry: -12, rz: 1, dur: 700 });
  await hold(400);
  await ring('#detail .detail-body > *:first-child', 1600, 4, 1500);
  await mark('noise');
}

// 4. 치안
async function safety() {
  await progress(3, 11000);
  await cap('safety1');
  await A(() => document.querySelector('.noise-popup .facility-popup-close')?.click());
  // 낮은 각도로 지도 위를 훑어요
  await cam.shot('.map-seg && .address-map', { margin: 14, max: 1.55, rx: 12, ry: 8, rz: -1, dur: 800, drift: { ry: -12, zoom: 0.05, dur: 6000 } });
  await hold(200);
  await click(sel.seg(4), { after: 200 });
  await click(sel.tab(4), { after: 200 });
  await until(() => document.querySelectorAll('.safety-infra-marker').length >= 1, 1200, '치안 아이콘');
  await hold(500);
  await ring('.map-subs [data-safety-kind]:nth-child(1)', 900, 4, 550);
  await ring('.map-subs [data-safety-kind]:nth-child(2)', 900, 4, 550);
  await click('.safety-infra-marker', { after: 300 });
  await cam.shot(sel.popup, { s: 2.0, dy: 30, rx: 6, ry: 12, rz: -1, dur: 650 });
  await hold(350);
  await ring(sel.popup, 1100, 6, 1000);
  await cam.shot('.map-sub-route', { s: 2.0, dx: 60, rx: 8, ry: -8, rz: 0.8, dur: 650 });
  await hold(300);
  await ring('.map-sub-route', 1200, 4, 1100);
  await cap('safety2');
  await cam.shot('.map-seg && .address-map', { margin: 14, max: 1.5, rx: 8, ry: -6, dur: 700, drift: { ry: 6, zoom: 0.03, dur: 5000 } });
  await click(sel.popup + ' .facility-popup-close', { after: 100, dur: 420 });
  await tag('.map-subs .map-sub', '주의구간 보기', 'crime');
  await click('[data-v="crime"]', { after: 200 });
  await until(() => {
    const i = document.querySelector('.safety-overlay img');
    const tiles = [...document.querySelectorAll('.kakao-map-canvas img')];
    return !!i && i.complete && i.naturalWidth > 0 && !!document.querySelector('.safety-map-legend') && tiles.every(t => t.complete);
  }, 600, '범죄주의구간', 30000);
  await hold(900);   // 지도가 범위에 맞춰 움직이는 동안은 그대로
  // 범죄주의구간이 깔린 지도를 낮게 깔린 각도로
  await cam.shot('.address-map', { margin: 10, max: 1.7, dy: 20, rx: 15, ry: -10, rz: 1, dur: 900, drift: { ry: 10, zoom: 0.05, dur: 5000 } });
  await hold(1100);
  await ring('.safety-map-legend', 1600, 5, 1600);
  await mark('safety');
}

// 5. 첫 화면 요약
async function summary() {
  await cut(async () => {
    await cap('');
    await clickEach('.address-map .facility-popup-close');
    await clickEach('#detail.is-open .detail-close');
    // 지도는 다시 '생활'로, 범죄주의구간은 꺼 둬요
    await A(() => { const b = [...document.querySelectorAll('.map-subs .map-sub')].find(x => x.textContent.includes('주의구간') && x.getAttribute('aria-pressed') === 'true'); b?.click(); });
    await A(() => document.querySelector('.map-seg .map-seg-btn:nth-child(1)')?.click());
    await advanceAll(16); await settleAll();
    // 요약 창 둘레를 오른쪽에서 왼쪽으로 돌아요
    await cam.shot('.s03', { margin: 30, max: 1.75, rx: 7, ry: 17, rz: -1.5, dur: 0, drift: { ry: -30, rx: -3, zoom: 0.06, dur: 7500 } });
  });
  await progress(4, 8000);
  await cap('summary');
  await hold(300);
  await spot('.s03', 6300, 6);
  await hold(600);
  for (const id of ['#card-rent', '#card-noise', '#card-life', '#card-safety']) await ring(id, 1000, 4, 800);
  await ring('.near-rows', 1300, 4, 1300);
  await hold(300);
  await mark('summary');
}

// 6. 주요 장소
async function places() {
  await cut(async () => {
    await cap('');
    await cam.shot('.s04', { margin: 60, max: 1.7, rx: 8, ry: -14, rz: 1, dur: 0, drift: { ry: 6, zoom: 0.05, dur: 4000 } });
  });
  await progress(5, 16000);
  await cap('places1');
  await hold(400);
  await click('.win-plus', { after: 550 });   // 상세 창이 다 열린 뒤에 다가가요
  await cam.shot('#detail .destination-form', { margin: 40, max: 2.05, rx: 9, ry: 11, rz: -1, dur: 800 });
  await hold(500);
  await click('#destination', { after: 100 });
  await type('#destination', INPUTS.school, 110);
  await click('.destination-search-line button', { after: 100 });
  await until(() => !!document.querySelector('.destination-results .address-option'), 1000, '장소 검색 결과');
  await hold(200);
  await click('.destination-results .address-option', { after: 300 });
  await cam.shot('#detail .detail-body', { margin: 20, max: 1.5, dy: -120, rx: 6, ry: -10, rz: 0.8, dur: 800 });
  await tag('.route-card button', '대중교통 경로 조회', 'route');
  await syncDates();   // 경로 응답의 유효 시각을 확인하므로 시계를 맞춰 두고 눌러요
  await click('[data-v="route"]', { after: 100 });
  await until(() => !!document.querySelector('.route-sum') && !!document.querySelector('.monthly-settings input'), 1300, '경로 조회');
  await hold(500);
  await ring('.route-sum', 1500, 6, 1400);
  await cap('places2');
  await scroll('#detail .detail-body', '.monthly-cost', 700, 30);
  await hold(750);
  // 교통비 칸을 위에서 내려다보듯
  await cam.shot('.monthly-cost', { margin: 40, max: 2.1, rx: 13, ry: 8, rz: -1, dur: 800 });
  await hold(800);
  await ring('.monthly-cost-result', 1100, 6, 1000);
  await click('.monthly-settings input[type="number"]', { after: 150 });
  await type('.monthly-settings input[type="number"]', INPUTS.days, 260);
  await hold(400);
  await ring('.monthly-cost-result', 1500, 6, 1500);
  await cam.wide(900, { s: 0.97, rx: 5, ry: -9, rz: 0.6 });
  await click('#detail .detail-close', { after: 300 });
  await cam.shot('.s04 .place-row', { s: 1.9, rx: 6, ry: 11, rz: -1, dur: 700 });
  await hold(300);
  await ring('.s04 .place-row', 1500, 5, 1400);
  await mark('places');
}

// 7. AI 챗봇
async function chat() {
  await cut(async () => {
    await cap('');
    await cam.shot('.chat-dock', { margin: 14, max: 1.5, rx: 6, ry: 15, rz: -1.5, dur: 0, drift: { ry: -6, zoom: 0.04, dur: 3000 } });
  });
  await progress(6, 15000);
  await cap('chat1');
  await hold(500);
  // 입력 칸으로 크게 들어가요
  await cam.shot('.chat-input', { margin: 30, max: 2.7, rx: 11, ry: 9, rz: -2, dur: 850, drift: { ry: -5, zoom: 0.05, dur: 6000 } });
  await click('.chat-input textarea', { after: 150 });
  await type('.chat-input textarea', INPUTS.question, 80);
  await click('.chat-input button[type="submit"]', { after: 150 });
  // 대화창으로 쑥 빠지며 반대 각도로
  await cam.shot('.chat-log', { margin: 16, max: 1.95, rx: 4, ry: -10, rz: 1, dur: 800, drift: { ry: 6, zoom: 0.04, dur: 9000 } });
  await until(() => !!document.querySelector('.chat-typing'), 400);
  await hold(900);
  const ok = await until(() => !!document.querySelector('.chat-bubble.chat-assistant:not(.chat-typing), .chat-bubble.chat-error'), 1500, 'AI 답변', 120000);
  if (ok) cue('ding', vt + 50);
  await cap('chat2');
  // 답변 처음부터 천천히 내려 읽기
  await tagLast('.chat-log .chat-bubble.chat-user', 'q');
  await scroll('.chat-log', '[data-v="q"]', 600, 8);
  await hold(1300);
  const h = await A(() => { const l = document.querySelector('.chat-log'); return l.scrollHeight - l.clientHeight - l.scrollTop; });
  await scroll('.chat-log', 99999, Math.min(5000, Math.max(1500, h * 9)));
  await hold(Math.min(5000, Math.max(1500, h * 9)) + 300);
  if (await tagLast('.chat-log .chat-bubble.chat-assistant .chat-sources', 'src')) {
    await click('[data-v="src"] summary', { after: 300 });
    await scroll('.chat-log', 99999, 900);
    await hold(1000);
    await ring('[data-v="src"]', 1600, 4, 1600);
  }
  await cam.wide(900, { s: 0.96, rx: 5, ry: 9, rz: -0.8 });
  await hold(500);
  await mark('chat');
}

// 8. 메모
async function memo() {
  await cut(async () => {
    await cap('');
    await cam.shot('.map-memo-guide', { s: 1.8, dx: -110, dy: 30, rx: 7, ry: 12, rz: -1, dur: 0, drift: { ry: -5, zoom: 0.04, dur: 3000 } });
  });
  await progress(7, 10000);
  await cap('memo');
  await hold(500);
  await ring('.memo-intro', 1100, 4, 900);
  await click('.map-memo-btn', { after: 700 });
  // 오른쪽에 열린 메모장을 왼쪽에서 비스듬히
  await cam.shot('#memo-panel .note-memo', { margin: 30, max: 1.85, rx: 6, ry: -14, rz: 1, dur: 850, drift: { ry: 6, zoom: 0.05, dur: 7000 } });
  await hold(700);
  await click('.note-memo textarea', { after: 150 });
  await type('.note-memo textarea', INPUTS.memo, 55);
  await click('.note-memo .memo-actions button', { after: 300 });
  await until(() => /저장됨/.test(document.querySelector('.note-memo .memo-actions')?.textContent || ''), 800, '메모 저장');
  cue('ding', vt);
  await ring('.note-memo .memo-actions', 1400, 4, 1500);
  await mark('memo');
}

// 9. 저장한 집
async function saved() {
  await progress(8, 10000);
  await cap('saved');
  await click('.memo-close', { after: 300 });
  await cam.shot('.map-home-actions', { margin: 60, max: 1.9, rx: 10, ry: 9, rz: -1, dur: 800 });
  await hold(500);
  await click('.map-home-actions .btn:nth-child(1)', { after: 500 });
  await until(() => /저장됨/.test(document.querySelector('.map-home-actions .btn:nth-child(1)')?.textContent || ''), 800, '집 저장');
  await click('.map-home-actions .btn:nth-child(2)', { after: 400 });
  await cam.shot('.menubar a[href="/saved"]', { s: 2.0, dy: 60, rx: 9, ry: -10, rz: 1, dur: 750 });
  await hold(300);
  await ring('.menubar a[href="/saved"]', 1100, 4, 900);
  await cut(async () => {
    await A(() => document.querySelector('.menubar a[href="/saved"]').click());
    // 목록을 위에서 내려다보는 각도
    await until(() => document.querySelectorAll('.dossier-card').length >= 3 && !!document.querySelector('.saved-map-canvas'), 0, '저장한 집 화면');
    await hold(200);
    await cam.look(720, 400, 1.25, 0, { rx: 17, ry: -7, rz: 1, drift: false });
  });
  await S(`cursorAt(1300, 360)`);
  await cam.look(720, 400, 1.3, 4500, { rx: 13, ry: 7, rz: -0.5, ease: 'linear', drift: { ry: 3, zoom: 0.03, dur: 4000 } });
  await hold(400);
  await ring('.saved-page .page-heading', 1200, 6, 1000);
  // 천천히 내려서 방금 저장한 집(메모 있는 카드)까지
  await tagLast('.dossier-card', 'lastcard');
  const lastCard = '[data-v="lastcard"]';
  await scroll(null, lastCard, 2600, 150);
  await hold(2700);
  await ring(lastCard + ' textarea', 1600, 4, 1600);
  await mark('saved');
}

// 10. 주소 비교
async function compare() {
  await cut(async () => {
    await cap('');
    await cam.wide(0, { s: 1.02, rx: 6, ry: 10, rz: -1, drift: { ry: -6, zoom: 0.04, dur: 4000 } });
  });
  await progress(9, 15000);
  await cap('compare1');
  await click('.comparison-tray .ui-button.selected', { after: 300 });
  await until(() => !!document.querySelector('.comparison-controls'), 800, '비교 화면');
  await hold(600);
  await tag('.comparison-controls button', '같은 조건으로 비교 조회', 'run');
  await syncDates();
  await click('[data-v="run"]', { after: 300 });
  await scroll(null, '.matrix-scroll', 1100, 70);
  await hold(1100);
  await until(() => {
    const cells = [...document.querySelectorAll('.comparison-matrix tbody td')];
    return cells.length >= 18 && !cells.some(c => /조회 중|확인 중|비교 조회를 눌러/.test(c.textContent));
  }, 700, '비교표 채우기', 120000);
  // 표를 왼쪽 열에서 오른쪽 열로 훑어요
  await cam.look(520, 380, 1.4, 800, { rx: 9, ry: 13, rz: -1, drift: false });
  await hold(500);
  await ring('.comparison-matrix thead', 1400, 4, 600);
  await cam.look(960, 400, 1.4, 4200, { rx: 7, ry: -12, rz: 1, ease: 'linear', drift: false });
  await scroll(null, '.comparison-matrix tbody tr:nth-child(3)', 2200, 90);
  await hold(2300);
  await cam.wide(1800, { s: 1.12, rx: 10, ry: -4, rz: 0.5, drift: { ry: 6, zoom: 0.04, dur: 6000 } });
  await scroll(null, '.comparison-matrix tbody tr:last-child', 1900, 260);
  await hold(2000);
  // AI 집 비교 요약이 나오면 짧게
  const ai = await until(() => { const s = document.querySelector('.cmp-summary'); return !!s && s.textContent.replace(/\s+/g, '').length > 120 && !/요약하는 중|정리 중/.test(s.textContent); }, 600, 'AI 비교 요약', 90000);
  if (ai) {
    await cap('compare2');
    await scroll(null, '.cmp-summary', 1300, 80);
    await cam.look(720, 330, 1.3, 1100, { rx: 8, ry: 9, rz: -0.8, drift: { ry: -8, zoom: 0.04, dur: 5000 } });
    await hold(1400);
    await ring('.cmp-summary', 2200, 6, 2400);
  }
  await mark('compare');
}

// 11. 로그인
async function login() {
  await cut(async () => {
    await cap('');
    await A(() => window.scrollTo(0, 0));
    await cam.wide(0, { s: 0.98, rx: 6, ry: -9, rz: 0.8, drift: false });
  });
  await progress(10, 7000);
  await cap('login');
  await click('.user-menu-button', { after: 300 });
  await cam.shot('#mb-acct-drop', { margin: 70, max: 2.05, dy: 20, rx: 10, ry: -10, rz: 1, dur: 850, drift: { ry: 8, zoom: 0.05, dur: 6000 } });
  await hold(800);
  await ring('#mb-acct-drop .drop-label', 2200, 6, 2200);
  await ring('#mb-acct-drop .header-login', 900, 4, 700);
  await ring('#mb-acct-drop .header-signup', 900, 4, 900);
  await mark('login');
}

// 12. 메인 화면으로 돌아와 마무리
async function ending() {
  await A(() => document.querySelector('.user-menu-button')?.click());
  await cam.shot('.menubar a[href="/"]:not(.menubar-brand)', { s: 1.9, dy: 60, rx: 8, ry: 9, rz: -1, dur: 700 });
  await hold(200);
  await click('.menubar a[href="/"]:not(.menubar-brand)', { after: 200 });
  await S(`progress(11, 300)`);
  await cap('end');
  // 천천히 물러나며 처음처럼 비스듬한 전체 화면으로
  await cam.wide(1800, { s: 0.9, rx: 7, ry: 12, rz: -1.2, drift: { ry: -7, zoom: 0.03, dur: 6000 } });
  await until(() => !!document.querySelector('.kakao-map-canvas[data-map-ready="true"]') && document.querySelectorAll('.facility-map-marker, .map-cluster').length >= 4, 1200, '메인 화면');
  await S(`cursor(false, 400)`);
  await hold(2700);
  await mark('main');
  await cap('');
  await S(`showProgress(false, 400)`);
  await S(`scene('outro')`);
  cue('chime', vt + 250);
  await hold(5200);
  await mark('outro');
}

// ---------- 촬영 전 준비, 촬영 뒤 정리 (영상에는 안 나와요) ----------
async function prepare(context) {
  const p = await context.newPage();
  await p.goto(SITE + '/', { waitUntil: 'networkidle' });
  for (const [query, note] of SETUP_HOUSES) {
    await p.click('.mb-home-btn');
    await p.fill('#address-query', query);
    await p.click('.home-search button');
    await p.waitForSelector('.home-drop .address-option', { timeout: 30000 });
    await p.click('.home-drop .address-option');
    await p.waitForSelector('.map-home-actions .btn:not([disabled])', { timeout: 30000 });
    await p.waitForTimeout(1500);
    if (!(await p.textContent('.map-home-actions .btn:nth-child(1)')).includes('저장됨')) await p.click('.map-home-actions .btn:nth-child(1)');
    await p.waitForFunction(() => /저장됨/.test(document.querySelector('.map-home-actions .btn:nth-child(1)')?.textContent || ''), null, { timeout: 30000 });
    if ((await p.getAttribute('.map-home-actions .btn:nth-child(2)', 'aria-pressed')) !== 'true') await p.click('.map-home-actions .btn:nth-child(2)');
    if (note) {
      await p.click('.map-memo-btn');
      await p.fill('.note-memo textarea', note);
      await p.click('.note-memo .memo-actions button');
      await p.waitForFunction(() => /저장됨/.test(document.querySelector('.note-memo .memo-actions')?.textContent || ''), null, { timeout: 30000 });
      await p.click('.memo-close');
    }
    console.log('  준비: 저장 + 비교함 ' + query);
  }
  await p.waitForTimeout(2000);
  await p.close();
}

// 촬영 처음 상태: 고른 집 없음, 메모 안내 말풍선 보이기, 주요 장소 없음
async function resetStart() {
  await page.evaluate(() => {
    const k = 'neighborhood-preview-v2';
    const v = JSON.parse(localStorage.getItem(k) || '{}');
    Object.assign(v, { selectedId: null, search: '', mapCenter: null, destination: '', destinationName: '', destinationType: 'school', destinationLocation: null, commuteDays: 20, commuteRoundTrip: true });
    localStorage.setItem(k, JSON.stringify(v));
    localStorage.removeItem('neighborhood-preview-memo-intro-v1');
  });
}

async function cleanup(context) {
  const p = await context.newPage();
  try {
    await p.goto(SITE + '/saved', { waitUntil: 'networkidle' });
    await p.waitForTimeout(3000);
    for (let i = 0; i < 8; i++) {
      const has = await p.evaluate(() => [...document.querySelectorAll('.dossier-card textarea')].some(t => t.value.trim()));
      if (!has) break;
      await p.evaluate(() => { const t = [...document.querySelectorAll('.dossier-card textarea')].find(e => e.value.trim()); t.closest('.memo-editor').querySelectorAll('.ui-button')[1].click(); });
      await p.waitForTimeout(2000);
    }
    for (let i = 0; i < 8; i++) {
      const b = await p.$('.dossier-card .card-heading .ui-button.selected');
      if (!b) break;
      await b.click();
      await p.waitForTimeout(2500);
    }
    const left = await p.$$eval('.dossier-card', e => e.length);
    console.log(left ? `정리: 저장한 집 ${left}곳이 남았어요. ${SITE}/saved 에서 확인해 주세요.` : '정리: 촬영 때 저장한 집과 메모를 모두 지웠어요.');
  } catch (e) { console.warn('정리하지 못했어요:', e.message); }
  await p.close();
}

// ---------- 자막 파일 ----------
function srtTime(ms) {
  const h = Math.floor(ms / 3600000), m = Math.floor(ms / 60000) % 60, s = Math.floor(ms / 1000) % 60, x = Math.floor(ms % 1000);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},${String(x).padStart(3, '0')}`;
}
function writeSrt(file) {
  const strip = s => (s || '').replace(/<[^>]+>/g, '');
  const out = [];
  caps.forEach((c, i) => {
    if (!c.id) return;
    const end = (caps[i + 1] ? caps[i + 1].at : vt);
    const t = CAPTIONS[c.id];
    out.push(`${out.length + 1}\n${srtTime(c.at)} --> ${srtTime(end)}\n${strip(t.title)}${t.body ? '\n' + strip(t.body) : ''}\n`);
  });
  fs.writeFileSync(file, out.join('\n'));
}

(async () => {
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1, locale: 'ko-KR', timezoneId: 'Asia/Seoul', serviceWorkers: 'block' });
  // 무대 페이지는 사이트와 같은 주소로 보여 줘요 (그래야 iframe 안을 조작할 수 있어요)
  await context.route(SITE + '/__video/stage.html', route => route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: stageSrc }));

  console.log('촬영 준비: 비교용 집 저장 중…');
  await prepare(context);

  page = await context.newPage();
  await page.addInitScript({ content: clockSrc });
  page.on('pageerror', e => console.error('페이지 오류:', e.message));
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) console.error('콘솔:', m.text().slice(0, 200)); });
  await page.goto(SITE + '/__video/stage.html');
  await resetStart();
  await page.evaluate(([src, label, prog]) => S.setup(src, label, prog), [SITE + '/', SITE_LABEL, PROGRESS]);
  // 앱이 다 뜰 때까지 (가상 시계라서 진짜 시간으로 기다리며 조금씩 흘려요)
  for (let i = 0; ; i++) {
    const ready = await A(() => document.readyState === 'complete' && !!document.querySelector('.logo-start') && !!window.__vclock).catch(() => false);
    if (ready) break;
    if (i > 300) throw new Error('앱 화면이 열리지 않아요: ' + SITE);
    await sleep(100); await advanceAll(100);
  }
  await page.evaluate(() => Promise.all([document.fonts.ready, S.doc().fonts.ready]));
  for (let i = 0; i < 20; i++) { await sleep(100); await advanceAll(100); }

  ffmpeg = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(FPS), '-c:v', 'mjpeg', '-i', '-',
    '-c:v', 'libx264', '-preset', 'medium', '-crf', String(process.env.CRF || 20), '-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-r', String(FPS), OUT],
    { stdio: ['pipe', 'inherit', 'inherit'] });
  const done = new Promise(r => ffmpeg.on('close', r));

  const t0 = Date.now();
  try {
    await intro();
    await openAddress();
    await life(); await transit(); await noise(); await safety();
    await summary(); await places(); await chat(); await memo();
    await saved(); await compare(); await login(); await ending();
  } finally {
    await hold(200);
    ffmpeg.stdin.end();
    await done;
    if (!KEEP) await cleanup(context);
    await browser.close();
  }

  const base = OUT.replace(/\.mp4$/, '');
  fs.writeFileSync(base + '-chapters.txt', marks.map(m => m.sec + 's  ' + m.name).join('\n') + '\n');
  fs.writeFileSync(base + '-sound.json', JSON.stringify({ duration: +(vt / 1000).toFixed(3), marks, cues }, null, 1) + '\n');
  writeSrt(base + '.srt');
  console.log(`끝났어요: ${OUT} (${frameNo}프레임, ${(vt / 1000).toFixed(1)}초, 만드는 데 ${((Date.now() - t0) / 1000).toFixed(0)}초)`);

  if (process.env.SOUND !== '0') {
    const r = spawnSync('python3', [path.join(__dirname, 'sound.py'), OUT], { stdio: 'inherit' });
    if (r.status !== 0) console.warn('소리를 넣지 못했어요. python3, numpy, ffmpeg가 있는지 확인해 주세요. (영상은 소리 없이 만들어졌어요)');
  }
})().catch(e => { console.error(e); process.exit(1); });
