// [gift] 礼物链车道走查：亲手痕迹（B 第 5 批）、明信片 2× 照片、收礼首屏「X 给你封了一只八音盒」。真实输入（电脑鼠标 / 手机触屏）。
//   node src/v2/shots/p21-gift/check.mjs [--phone]     需要 dev 服务（5210）
//   产出：docs/第二批/礼物链/<dev>_*.jpg（改前改后对比）+ src/v2/shots/p21-gift/report_<dev>.json
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, open, sleep, frames } from '../p3-ritual/_lib.mjs';
import { PRESETS } from '../../data/presets.js';
import { decodeBox3, encodeBox3 } from '../../data/codec3.js';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.resolve(HERE, '../../../../docs/第二批/礼物链');
fs.mkdirSync(OUT, { recursive: true });
const phone = process.argv.includes('--phone');
const W = phone ? 390 : 1440, H = phone ? 844 : 900, D = phone ? 'phone' : 'desk';
const BASE = 'http://127.0.0.1:5210/v2.html';
const rep = { checks: {}, info: {} };
const ok = (k, v, extra) => { rep.checks[k] = { pass: !!v, ...(extra !== undefined ? { extra } : {}) }; console.log(v ? 'ok  ' : 'FAIL', k, v ? '' : JSON.stringify(extra ?? '').slice(0, 500)); };
const ev = (page, fn, a) => page.evaluate(fn, a);
const progs = (page) => ev(page, () => window.__v2.ctx.renderer.info.programs.length);
const shot = (page, n, clip) => page.screenshot({ path: path.join(OUT, `${D}_${n}.jpg`), type: 'jpeg', quality: 88, ...(clip ? { clip: { scale: phone ? 1 : 1, ...clip } } : {}) });
const saveData = (u, n) => { const m = /^data:image\/\w+;base64,(.*)$/.exec(u || ''); if (m) fs.writeFileSync(path.join(OUT, n), Buffer.from(m[1], 'base64')); };
async function tapAt(page, x, y) { if (phone) await page.touchscreen.tap(x, y); else { await page.mouse.move(x, y); await page.mouse.down(); await sleep(60); await page.mouse.up(); } }
async function drag(page, pts, stepMs = 24) {
  const [x0, y0] = pts[0];
  if (phone) await page.touchscreen.touchStart(x0, y0); else { await page.mouse.move(x0, y0); await page.mouse.down(); }
  for (const [x, y] of pts.slice(1)) { if (phone) await page.touchscreen.touchMove(x, y); else await page.mouse.move(x, y); await sleep(stepMs); }
  if (phone) await page.touchscreen.touchEnd(); else await page.mouse.up();
}
async function uiTap(page, sel) { if (phone) await page.tap(sel); else await page.click(sel); await sleep(250); }
async function pickTool(page, cat, tool) { await uiTap(page, `.tab[data-cat="${cat}"]`); await uiTap(page, `.pc[data-tool="${tool}"]`); }
const freeSpots = (page) => ev(page, () => {
  const v = window.__v2, dock = document.getElementById('ui').getBoundingClientRect().top, pts = [];
  for (let y = Math.round(innerHeight * 0.2); y < dock - 10; y += 8) for (let x = 10; x < innerWidth - 10; x += 8) { const h = v.hitTest(x, y); if (h.ground && h.prop == null && !h.key && Math.hypot(h.gx, h.gz) < 5.2) pts.push([x, y]); }
  const props = v.props.filter((p) => !p.dying).map((p) => v.propScreen(p.id)).filter(Boolean);
  const score = (p) => Math.min(...props.map((q) => Math.hypot(q.x - p[0], q.y - p[1])));
  return pts.sort((a, b) => score(b) - score(a)).slice(0, 40);
});
const findRun = (page, len, step = phone ? 4 : 6) => ev(page, ({ len, step }) => {
  const v = window.__v2, dock = document.getElementById('ui').getBoundingClientRect().top, runs = [];
  for (let y = Math.round(innerHeight * 0.25); y < dock - 10; y += step) {
    let run = [];
    for (let x = 10; x < innerWidth - 10; x += step) { const h = v.hitTest(x, y); if (h.ground && h.prop == null && !h.key) run.push([x, y]); else { if (run.length > 3) runs.push(run); run = []; } }
    if (run.length > 3) runs.push(run);
  }
  runs.sort((a, b) => b.length - a.length);
  return runs.slice(0, 1).map((r) => r.slice(0, Math.ceil(len / step)));
}, { len, step });
/** 几件立件在屏幕上的外接框（截图用） */
const propsBox = (page, ids, pad) => ev(page, ({ ids, pad }) => {
  const v = window.__v2, s = ids.map((id) => v.propScreen(id)).filter(Boolean);
  const x0 = Math.max(0, Math.min(...s.map((p) => p.x)) - pad), y0 = Math.max(0, Math.min(...s.map((p) => p.y)) - pad);
  return { x: x0, y: y0, width: Math.min(innerWidth - x0, Math.max(...s.map((p) => p.x)) - x0 + pad), height: Math.min(innerHeight - y0, Math.max(...s.map((p) => p.y)) - y0 + pad) };
}, { ids, pad });
const rectOf = (page, sel) => ev(page, (sel) => { const e = document.querySelector(sel); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.left, y: r.top, width: r.width, height: r.height, text: e.textContent, cls: e.className }; }, sel);
const clipAround = (r, padX, padY) => ({ x: Math.max(0, r.x - padX), y: Math.max(0, r.y - padY), width: Math.min(W - Math.max(0, r.x - padX), r.width + padX * 2), height: Math.min(H - Math.max(0, r.y - padY), r.height + padY * 2) });

const browser = await launch(W, H);
let sealed = null, lampIdx = [];
try {
  // ———————— A 做礼物 ————————
  {
    const { page, errs } = await open(browser, BASE + '?ff=-welcome,-hint60', { phone, W, H });
    await frames(page, 20); await sleep(2000);
    rep.info.programsFirst = await ev(page, () => window.__v2.firstFramePrograms);
    await ev(page, () => window.__v2.applyPreset(window.__v2.presets.find((p) => p.id === 'pine')));
    await sleep(2600);
    ok('A1 换成现成盒之后：一件亲手的都没有', (await ev(page, () => window.__v2.hand.count())) === 0);
    // 放两盏小灯（真实点击），刷一笔花
    await pickTool(page, 'decor', 'lamp');
    const before = await ev(page, () => window.__v2.props.filter((p) => !p.dying).map((p) => p.id));
    const spots = await freeSpots(page);
    let placed = 0;
    for (const sp of spots) {
      if (placed >= 2) break;
      const n0 = await ev(page, () => window.__v2.props.filter((p) => !p.dying).length);
      await tapAt(page, sp[0], sp[1]); await sleep(700);
      if ((await ev(page, () => window.__v2.props.filter((p) => !p.dying).length)) > n0) placed++;
    }
    const newIds = await ev(page, (b) => window.__v2.props.filter((p) => !p.dying && !b.includes(p.id)).map((p) => p.id), before);
    ok('A2 真实点击放下两盏小灯', newIds.length === 2, newIds);
    const run = (await findRun(page, phone ? 110 : 200))[0];
    if (run) { await pickTool(page, 'surface', 'flower'); await drag(page, run.filter((_, i) => i % 2 === 0), 30); }
    await ev(page, () => window.__v2.selectTool('look'));
    await sleep(1500);
    const st = await ev(page, () => ({ ids: window.__v2.hand.ids, sum: window.__v2.hand.summary(), stats: { ...window.__v2.hand.stats } }));
    rep.info.make = st;
    ok('A3 亲手的 = 新放的两盏灯（和起步盒比对）', st.ids.length === 2 && newIds.every((id) => st.ids.includes(id)), st);
    ok('A4 刷了至少 1 处', st.sum.spots >= 1 && st.sum.props === 2, st.sum);
    // 静止：几乎看不出（零星一两粒）；转视角：整圈闪一下
    const box = await propsBox(page, newIds, phone ? 70 : 110);
    await sleep(2500);
    await shot(page, 'A1_金粉圈_静止', box);
    const tw = await ev(page, () => window.__v2.hand.stats.twinkles);
    ok('A5 静止时偶尔闪一两粒', tw > st.stats.twinkles, { tw, was: st.stats.twinkles });
    const f0 = await ev(page, () => window.__v2.hand.stats.flashes);
    const y = Math.round(H * 0.12);
    await drag(page, Array.from({ length: 14 }, (_, i) => [Math.round(W * 0.3 + i * (phone ? 6 : 10)), y]), 20);
    await sleep(phone ? 160 : 200);
    await shot(page, 'A2_金粉圈_转视角闪一下', await propsBox(page, newIds, phone ? 70 : 110));
    const f1 = await ev(page, () => window.__v2.hand.stats.flashes);
    ok('A6 转视角：整圈闪一下', f1 > f0, { f0, f1 });
    await sleep(800);
    // 放歌：铃排扫过亲手的那件 → 一圈金粉
    const r0 = await ev(page, () => window.__v2.hand.stats.rings);
    await ev(page, () => window.__v2.autoWind());
    await sleep(phone ? 16000 : 14000);
    const r1 = await ev(page, () => window.__v2.hand.stats.rings);
    await ev(page, () => window.__v2.stopSong()); await sleep(2500);
    ok('A7 放歌时扫过亲手的那件出一圈金粉', r1 > r0, { r0, r1 });
    rep.info.programsMake0 = await progs(page);
    // 写信页
    await uiTap(page, '[data-act="seal"]'); await sleep(3200);
    const hl = await rectOf(page, '.rt-sheet .rt-hand');
    rep.info.handLine = hl && hl.text;
    ok('A8 写信页：「这只盒子里，你亲手放了 2 件、刷了 N 处」', hl && /^这只盒子里，你亲手放了 2 件、刷了 \d+ 处$/.test(hl.text), hl);
    await ev(page, () => { const s = document.querySelector('.rt-sheet'), [to, fr] = s.querySelectorAll('input'), tx = s.querySelector('textarea'); const put = (e, v) => { e.value = v; e.dispatchEvent(new Event('input')); }; put(to, '小满'); put(tx, '圣诞快乐！拧一下钥匙，听听我给你做的这只盒子。'); put(fr, '阿树'); tx.blur(); });
    await sleep(900);
    const foot = await rectOf(page, '.rt-sheet .rt-foot');
    const fclip = clipAround(foot, 10, 12);
    await shot(page, 'A3_写信页_改后', fclip);
    await ev(page, () => { document.querySelector('.rt-sheet .rt-hand').style.display = 'none'; window.dispatchEvent(new Event('resize')); });
    await sleep(500);
    await shot(page, 'A3_写信页_改前', fclip);
    await ev(page, () => { document.querySelector('.rt-sheet .rt-hand').style.display = ''; window.dispatchEvent(new Event('resize')); });
    await sleep(500);
    await shot(page, 'A3_写信页_整页');
    // 封存 → 链接里逐件标出亲手的两件
    await ev(page, () => document.querySelector('#rt-write .rt-btn.main').click());
    await sleep(900);   // 信纸缩小、往信封里滑的那几拍
    const vis = await ev(page, () => [...document.querySelectorAll('.rt-sheet .rt-sealpick, .rt-sheet .rt-hand')].map((e) => getComputedStyle(e).visibility));
    await shot(page, 'A4_封存_信纸滑进信封');
    ok('A10 封存动画里图章选择那排、亲手小结都藏起来', vis.length >= 1 && vis.every((v) => v === 'hidden'), vis);
    await page.waitForFunction(() => window.__v2.ritual.state === 'sealed', { timeout: 40000 });
    await sleep(2500);
    sealed = await ev(page, () => window.__v2.ritual.sealed.code);
    const order = await ev(page, () => window.__v2.props.filter((p) => !p.dying).map((p) => p.id));
    lampIdx = order.map((id, i) => (newIds.includes(id) ? i : -1)).filter((i) => i >= 0);
    const sbox = decodeBox3(sealed).box;
    const flags = sbox.props.map((p, i) => (p.hand ? i : -1)).filter((i) => i >= 0);
    ok('A9 封存的链接：HAND 位正好是那两盏灯', JSON.stringify(flags) === JSON.stringify(lampIdx), { flags, lampIdx, seal: sbox.seal, face: sbox.face, persona: sbox.persona });
    // 明信片：改前（按屏幕分辨率截）/ 改后（按需 2× 画一帧再截）
    const pc = await ev(page, async () => {
      const v = window.__v2;
      const { captureBox, silRect } = await import('/src/v2/ui/snap.js');
      const { drawPostcard } = await import('/src/v2/ritual/postcard.js');
      const rect = silRect(v.boxFrame);
      const opt = { rect, aspect: 1080 / 900, pad: 1.08, maxW: 1600, keep: true };
      const scale = v.ctx.renderer.domElement.width / innerWidth;
      const old = captureBox({ grab: () => { v.composer.render(0.016); return v.ctx.renderer.domElement; }, ...opt });
      const need = 1080 / ((rect.x1 - rect.x0) * 1.08 * scale);
      const hi = v.grabHi((cv) => captureBox({ grab: () => cv, ...opt }), Math.min(2, need));
      const after = v.ctx.renderer.domElement.width / innerWidth;
      const L = { to: '小满', from: '阿树' }, url = 'https://example.invalid/v2.html#' + v.ritual.sealed.code;
      const cv0 = drawPostcard({ shot: old, seal: null, letter: L, url, paper: null }), cv1 = drawPostcard({ shot: hi, seal: null, letter: L, url, paper: null });
      // 照片区清晰度：拉普拉斯方差（照片中间一块）
      const sharp = (cv) => { const g = cv.getContext('2d'), d = g.getImageData(240, 200, 600, 500).data, w = 600; let s = 0, s2 = 0, n = 0; for (let y = 1; y < 499; y++) for (let x = 1; x < 599; x++) { const i = (y * w + x) * 4, L0 = (k) => 0.3 * d[k] + 0.59 * d[k + 1] + 0.11 * d[k + 2]; const l = 4 * L0(i) - L0(i - 4) - L0(i + 4) - L0(i - w * 4) - L0(i + w * 4); s += l; s2 += l * l; n++; } return +(s2 / n - (s / n) ** 2).toFixed(1); };
      return { scale, need: +need.toFixed(2), restored: after === scale, oldW: old.width, hiW: hi.width, sharp0: sharp(cv0), sharp1: sharp(cv1), u0: cv0.toDataURL('image/jpeg', 0.9), u1: cv1.toDataURL('image/jpeg', 0.9),
        c0: (() => { const c = document.createElement('canvas'); c.width = 540; c.height = 450; c.getContext('2d').drawImage(cv0, 270, 220, 540, 450, 0, 0, 540, 450); return c.toDataURL('image/png'); })(),
        c1: (() => { const c = document.createElement('canvas'); c.width = 540; c.height = 450; c.getContext('2d').drawImage(cv1, 270, 220, 540, 450, 0, 0, 540, 450); return c.toDataURL('image/png'); })() };
    });
    saveData(pc.u0, `${D}_B1_明信片_改前.jpg`); saveData(pc.u1, `${D}_B1_明信片_改后.jpg`);
    saveData(pc.c0, `${D}_B2_明信片照片局部_改前.png`); saveData(pc.c1, `${D}_B2_明信片照片局部_改后.png`);
    rep.info.postcard = { scale: pc.scale, need: pc.need, oldW: pc.oldW, hiW: pc.hiW, sharp0: pc.sharp0, sharp1: pc.sharp1, restored: pc.restored };
    ok('B1 明信片照片：截下来的像素宽 ≥ 照片宽 1080 的 0.95（或原本就够）', pc.hiW >= Math.min(1080 * 0.95, pc.oldW * Math.min(2, pc.need) * 0.95) && (pc.need <= 1.05 || pc.hiW > pc.oldW * 1.2), rep.info.postcard);
    ok('B2 截完分辨率换回原样', pc.restored, rep.info.postcard);
    // 真点「明信片」：走 ritual 的那条路
    const opened = await ev(page, () => window.__v2.ritual.postcard.open());
    await sleep(800);
    const img = await ev(page, () => { const im = window.__v2.ritual.postcard.img; return im ? { w: im.naturalWidth, h: im.naturalHeight } : null; });
    ok('B3 明信片面板能打开（1080 × 1440）', opened && img && img.w === 1080 && img.h === 1440, { opened, img });
    await ev(page, () => window.__v2.ritual.postcard.close());
    rep.info.programsMake = await progs(page);
    rep.info.errsMake = errs.slice(0, 20);
    ok('A0 做礼物这一侧没有报错', !errs.filter((e) => !/favicon|ERR_|WebSocket/.test(e)).length, errs);
    await page.close();
  }

  // ———————— C 收礼 ————————
  {
    // 链接里补一枚人格戳（守盒人要它）：测「守盒人站稳 → 那一行再出来」
    const b = decodeBox3(sealed).box;
    const code = b.persona ? sealed : encodeBox3({ ...b, persona: { v: 2, index: 3 } });
    rep.info.recvHasPersona = !!b.persona;
    const { page, errs } = await open(browser, `${BASE}?capture#${code}`, { phone, W, H });
    page.on('pageerror', (e) => errs.push('stack ' + String(e.stack || '').split(String.fromCharCode(10)).slice(0, 5).join(' | ')));
    await page.evaluate(() => { window.__ev = []; const t0 = performance.now(); for (const n of ['song:start', 'song:over', 'guard:shown', 'hand:line', 'hand:spotlight']) window.__v2.bus.on(n, (e) => window.__ev.push({ n, t: Math.round(performance.now() - t0), e: e && (e.why || e.shown || e.n || (e.ids && e.ids.length)) })); });
    await sleep(2800);
    const who = await rectOf(page, '#rt-stage .rt-who');
    ok('C1 收礼首屏：信封下面「阿树给你封了一只八音盒」', who && who.text === '阿树给你封了一只八音盒' && who.y + who.height <= H - 8, who);
    const cap = await rectOf(page, '#rt-stage .rt-cap:not(.rt-who)');
    ok('C2 「轻点封蜡，拆开」在它下面、不出屏', cap && who && cap.y >= who.y + who.height - 2 && cap.y + cap.height <= H - 4, { who, cap });
    await shot(page, 'C1_收礼首屏_改后');
    await ev(page, () => { const w = document.querySelector('#rt-stage .rt-who'), c = [...document.querySelectorAll('#rt-stage .rt-cap')].find((e) => !e.classList.contains('rt-who')); const dy = w.offsetHeight + 6; w.style.visibility = 'hidden'; const m = /translate\(([-\d.]+)px, ([-\d.]+)px\)/.exec(c.style.transform); if (m) c.style.transform = `translate(${m[1]}px, ${+m[2] - dy}px)`; });
    await sleep(200);
    await shot(page, 'C1_收礼首屏_改前');
    await ev(page, () => window.location.reload());
    await page.waitForFunction('window.__v2 && window.__v2.ready === true', { timeout: 150000 });
    await page.evaluate(() => { window.__ev = []; const t0 = performance.now(); for (const n of ['song:start', 'song:over', 'guard:shown', 'hand:line', 'hand:spotlight']) window.__v2.bus.on(n, (e) => window.__ev.push({ n, t: Math.round(performance.now() - t0), e: e && (e.why || e.shown || e.n || (e.ids && e.ids.length)) })); });
    await sleep(2500);
    await ev(page, () => window.__v2.ritual.unseal()); await sleep(3200);
    await ev(page, () => window.__v2.ritual.putAway()); await sleep(1800);
    const rid = await ev(page, () => window.__v2.hand.ids);
    ok('C3 收礼端从链接认出亲手的两件', rid.length === 2, rid);
    rep.info.programsRecv0 = await progs(page);
    // 拧满一首（点钥匙 = 整首），听完
    const k = await ev(page, () => window.__v2.keyScreen());
    await tapAt(page, k.x, k.y);
    await sleep(1500);
    const started = await ev(page, () => window.__ev.some((x) => x.n === 'song:start'));
    if (!started) await ev(page, () => window.__v2.autoWind());
    await page.waitForFunction(() => window.__ev.some((x) => x.n === 'song:over'), { timeout: 200000, polling: 500 });
    const warm = await ev(page, () => window.__v2.hand.stats.warm);
    ok('C4 放歌时亲手的那几件落光换暖金', warm >= 2, { warm });
    await page.waitForFunction(() => window.__v2.hand.line && window.__v2.hand.line.lit, { timeout: 15000, polling: 200 }).catch(() => {});
    await sleep(1000);
    const evs = await ev(page, () => window.__ev);
    rep.info.events = evs;
    const tOver = (evs.find((x) => x.n === 'song:over') || {}).t, tGuard = (evs.find((x) => x.n === 'guard:shown') || {}).t, tLine = (evs.find((x) => x.n === 'hand:line' && x.e === true) || {}).t;
    ok('C5 「亲手摆的」那一行在守盒人站稳之后才出来', tLine != null && (tGuard == null ? tLine - tOver >= 1000 : tLine >= tGuard), { tOver, tGuard, tLine });
    const line = await rectOf(page, '#recv-end .re-hand');
    const again = await rectOf(page, '#recv-end .re-again');
    ok('C6 那一行 =「里面有 2 样，是阿树亲手摆的」，在「再听一遍」上方', line && line.text === '里面有 2 样，是阿树亲手摆的' && again && line.y + line.height <= again.y + 1 && line.x >= 0 && line.x + line.width <= W, { line, again });
    const letter = await rectOf(page, '#letter');
    ok('C7 不压信笺', !(line && letter) || line.y >= letter.y + letter.height - 1 || line.x >= letter.x + letter.width || line.x + line.width <= letter.x, { line, letter });
    await shot(page, 'C2_听完_亲手摆的一行_改后');
    await ev(page, () => { const e = document.querySelector('#recv-end .re-hand'); if (e) e.style.display = 'none'; });
    await sleep(150);
    await shot(page, 'C2_听完_改前');
    await ev(page, () => { const e = document.querySelector('#recv-end .re-hand'); if (e) e.style.display = ''; });
    await sleep(300);
    // 点那一行：这几样依次亮一遍
    const s0 = await ev(page, () => ({ ...window.__v2.hand.stats }));
    if (line) await tapAt(page, line.x + line.width / 2, line.y + line.height / 2);
    await sleep(650);
    await shot(page, 'C3_点那一行_依次亮');
    await sleep(900);
    const s1 = await ev(page, () => ({ ...window.__v2.hand.stats }));
    ok('C8 点那一行：发 hand:spotlight，两件依次亮', s1.spot === s0.spot + 1 && s1.rings >= s0.rings + 2 && s1.warm >= s0.warm + 2, { s0, s1 });
    rep.info.programsRecv = await progs(page);
    rep.info.errsRecv = errs.slice(0, 20);
    ok('C0 收礼这一侧没有报错', !errs.filter((e) => !/favicon|ERR_|WebSocket/.test(e)).length, errs);
    await page.close();
  }
  // ———————— D 老链接：不区分，不出那一行 ————————
  {
    const b = decodeBox3(PRESETS.find((p) => p.id === 'pine').code).box;
    const code = encodeBox3({ ...b, codecV: undefined, letter: { to: '', text: '老链接', from: '老王' } });
    const { page, errs } = await open(browser, `${BASE}?capture#${code}`, { phone, W, H });
    await sleep(2500);
    await ev(page, () => window.__v2.ritual.unseal()); await sleep(3200);
    await ev(page, () => window.__v2.ritual.putAway()); await sleep(1500);
    ok('D1 老链接：一件都不算亲手的', (await ev(page, () => window.__v2.hand.count())) === 0);
    await ev(page, () => window.__v2.autoWind()); await sleep(6000);
    await ev(page, () => window.__v2.stopSong()); await sleep(3000);
    ok('D2 老链接：听完没有那一行、落光照旧', !(await rectOf(page, '#recv-end .re-hand')) && (await ev(page, () => window.__v2.hand.stats.warm)) === 0);
    ok('D0 没有报错', !errs.filter((e) => !/favicon|ERR_|WebSocket/.test(e)).length, errs);
    await page.close();
  }
} catch (e) {
  console.error(e); rep.error = String(e && e.stack || e);
} finally {
  await browser.close();
  fs.writeFileSync(path.join(HERE, `report_${D}.json`), JSON.stringify(rep, null, 2));
  const c = Object.values(rep.checks);
  console.log(D, 'checks', c.length, 'fail', c.filter((x) => !x.pass).length, 'programs first/make/recv', rep.info.programsFirst, rep.info.programsMake, rep.info.programsRecv);
}
