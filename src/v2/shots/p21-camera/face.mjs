// [cam·F2] 朝向设置走查：拖视角停手 1 秒 →「设为 TA 的第一眼」小签 → 点它：镜头缓回默认方位、岛反向转同样的角度（花园不动）→ 封存的链接带这一面；
//   写信页「换一面」回到布置并浮出小签；呈现偏移 ≠ 0 时小松鼠、小鸟不挪窝，放歌时偏移归 0、立件过线和经线对齐。
//   node src/v2/shots/p21-camera/face.mjs [--phone]   需要 dev 服务（5210）。产出：docs/第二批/镜头与界面/face_<dev>_*.jpg + face_<dev>.json
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, open, sleep } from '../p3-ritual/_lib.mjs';
import { PRESETS } from '../../data/presets.js';
import { decodeBox3 } from '../../data/codec3.js';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.resolve(HERE, '../../../../docs/第二批/镜头与界面');
fs.mkdirSync(OUT, { recursive: true });
const phone = process.argv.includes('--phone');
const W = phone ? 390 : 1440, H = phone ? 844 : 900, D = phone ? 'phone' : 'desk';
const BASE = 'http://127.0.0.1:5210/v2.html';
const ev = (page, fn, a) => page.evaluate(fn, a);
const rep = { dev: D, checks: {} };
const ok = (k, v, extra) => { rep.checks[k] = { pass: !!v, extra }; console.log(v ? 'ok  ' : 'FAIL', k, v ? '' : JSON.stringify(extra ?? '').slice(0, 400)); };
const shot = (n) => page.screenshot({ path: path.join(OUT, `face_${D}_${n}.jpg`), type: 'jpeg', quality: 82 });
const TAU = Math.PI * 2, angD = (a, b) => { const d = (((a - b) % TAU) + TAU * 1.5) % TAU - TAU / 2; return Math.abs(d); };
const browser = await launch(W, H);
const { page, errs } = await open(browser, BASE + '?capture', { phone, W, H });
await ev(page, () => { const w = window.__v2.welcome; if (w && w.isOpen) w.close(); });
await ev(page, (c) => window.__v2.applyCode(c), (PRESETS.find((p) => p.id === 'pine') || PRESETS[0]).code);
await sleep(2000);
// 节日大松自带小松鼠和一只落在松上的小鸟：看偏移会不会让它们挪窝
const world = () => ev(page, () => { const v = window.__v2, out = {}; for (const p of v.props.filter((q) => !q.dying && (q.type === 'squirrel' || q.type === 'bird'))) { const w = p.g.getWorldPosition(new v.ctx.THREE.Vector3()); out[p.type + p.id] = w.toArray().map((x) => +x.toFixed(3)); } const c = v.companion; if (c && c.host) { const w = c.host.getWorldPosition(new v.ctx.THREE.Vector3()); out.companionHost = w.toArray().map((x) => +x.toFixed(3)); } return out; });
const view = () => ev(page, () => { const v = window.__v2, TAU = Math.PI * 2; return { pol: +v.cam.pol.toFixed(4), dist: +v.cam.dist.toFixed(3), tgt: v.cam.target.toArray().map((x) => +x.toFixed(3)), keyRot: +v.key.rotation.x.toFixed(3), az: +v.cam.az.toFixed(4), alpha: +(((v.alpha % TAU) + TAU) % TAU).toFixed(4), world: +((((v.cam.az + v.alpha) % TAU) + TAU) % TAU).toFixed(4), face: v.face, presOff: +v.presOff.toFixed(3), diff: +v.faceDiff().toFixed(3), chip: { on: v.faceChip.on, hint: v.faceChip.hinting, text: document.querySelector('#facechip button').textContent } }; });
const keyAt = () => ev(page, () => { const v = window.__v2, w = v.key.getWorldPosition(new v.ctx.THREE.Vector3()); return v.worldScreen(w.x, w.y, w.z); });   // 钥匙轴心（keyScreen 用世界轴对齐包围盒，盒子一转中心会偏）
await shot('01_默认_TA那一面');
const v0 = await view(), k0 = await keyAt();
// 真的拖视角：转大约 100°
const cx = W / 2, cy = H * (phone ? 0.3 : 0.4);
const drag = async (dx) => {
  if (phone) { await page.touchscreen.touchStart(cx, cy); for (let i = 1; i <= 12; i++) { await page.touchscreen.touchMove(cx + (dx * i) / 12, cy); await sleep(24); } await page.touchscreen.touchEnd(); }
  else { await page.mouse.move(cx, cy); await page.mouse.down(); for (let i = 1; i <= 12; i++) { await page.mouse.move(cx + (dx * i) / 12, cy); await sleep(24); } await page.mouse.up(); }
};
await drag(-290);
await sleep(500);
const vMid = await view();
ok('F2-1 停手不到 1 秒：小签还没出', !vMid.chip.on, vMid);
await sleep(900);
const v1 = await view();
ok('F2-2 拖过视角停手 1 秒：浮出「设为 TA 的第一眼」', v1.chip.on && !v1.chip.hint && /第一眼/.test(v1.chip.text), v1);
await shot('02_拖过视角_小签');
const chipR = await ev(page, () => { const r = document.querySelector('#facechip button').getBoundingClientRect(), d = window.__v2.domeRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, top: r.top, bottom: r.bottom, l: r.left, r: r.right, yCut: d.yCut, uiTop: document.getElementById('ui').getBoundingClientRect().top }; });
ok('F2-3 小签在罩子下沿、整枚在屏幕里、不压底部界面', chipR.top >= chipR.yCut - 2 && chipR.l >= 0 && chipR.r <= W && chipR.bottom <= chipR.uiTop, chipR);
const w0 = await world();
// 点它
if (phone) await page.touchscreen.tap(chipR.x, chipR.y); else await page.mouse.click(chipR.x, chipR.y);
const mids = [];
for (let i = 0; i < 4; i++) { await sleep(220); mids.push(await view()); }
await sleep(800);
const v2 = await view(), k2 = await keyAt();
await shot('03_设好_花园不动_钥匙回原位');
const toast = await ev(page, () => document.getElementById('toast').textContent);
ok('F2-4 设好：朝向变了，小签收起，提示「TA 打开时，先看到这一面 · 撤销」', v2.face !== v0.face && !v2.chip.on && /先看到这一面/.test(toast) && /撤销/.test(toast), { v2, toast });
ok('F2-5 过程中花园不动（世界里看过去的方位 ±6°）', [v1, ...mids, v2].every((s) => angD(s.world, v1.world) < 0.105), [v1, ...mids, v2].map((s) => s.world));
ok('F2-6 镜头回到默认方位、钥匙回到老位置', angD(v2.az, v0.az) < 0.01 && Math.hypot(k2.x - k0.x, k2.y - k0.y) < (phone ? 6 : 10), { v0, v2, k0, k2 });
ok('F2-7 现在看到的就是 TA 那一面（差 ≤ 半拍）', Math.abs(v2.diff) < 0.1, v2.diff);
const w1 = await world();
ok('F2-8 呈现偏移 ≠ 0：小松鼠、小鸟在世界里不挪窝', v2.presOff !== 0 && Object.keys(w0).every((k) => w1[k] && w0[k].every((x, i) => Math.abs(x - w1[k][i]) < 1e-3)), { presOff: v2.presOff, w0, w1 });
// 放歌：偏移归 0，立件过线时经线正好在它那一拍上
await ev(page, () => { const v = window.__v2; window.__al = []; const f = () => { if (!window.__alOn) return; const m = v.music; if (m) window.__al.push([v.audio.now(), m.pos(v.audio.now()), v.presOff, v.alpha]); requestAnimationFrame(f); }; window.__alOn = true; requestAnimationFrame(f); v.autoWind(); });
await sleep(phone ? 26000 : 22000);
const al = await ev(page, () => { window.__alOn = false; const v = window.__v2, BEAT = Math.PI * 2 / 32, TAU = Math.PI * 2, ev = v.eventLog.filter((e) => e.type === 'prop' && e.when); const A = window.__al; const errs = []; let maxOff = 0;
  for (const s of A) if (v.music && v.music.state === 'playing') maxOff = Math.max(maxOff, Math.abs(s[2]));
  for (const e of ev) { let best = null; for (const s of A) if (!best || Math.abs(s[0] - e.when) < Math.abs(best[0] - e.when)) best = s; if (!best || Math.abs(best[0] - e.when) > 0.05) continue; const p = v.props.find((q) => q.id === e.id); if (!p) continue; const line = v.KEY_THETA - best[3]; const d = (((line - p.step * BEAT) % TAU) + TAU * 1.5) % TAU - TAU / 2; errs.push(+Math.abs(d / BEAT).toFixed(2)); }
  return { n: errs.length, maxBeats: errs.length ? Math.max(...errs) : null, maxPresOffPlaying: +maxOff.toFixed(4), presOffNow: v.presOff }; });
ok('F2-9 放歌时呈现偏移归 0，立件过线和经线对齐（≤ 0.5 拍）', al.n > 3 && al.maxBeats <= 0.5 && al.presOffNow === 0, al);
await ev(page, () => window.__v2.stopSong()); await sleep(2500);
// 写信页「换一面」
await ev(page, () => document.querySelector('[data-act="seal"]').click()); await sleep(3000);
const fb = await ev(page, () => { const b = document.querySelector('.rt-sheet .rt-face'); if (!b) return null; const r = b.getBoundingClientRect(); return { text: b.textContent, x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width }; });
ok('F2-10 写信页邮票下有「换一面」', fb && fb.text === '换一面' && fb.w > 0, fb);
const vw = await view();
ok('F2-11 写信页摆的是 TA 那一面', Math.abs(vw.diff) < 0.1, vw);
await shot('04_写信页_换一面');
if (fb) { if (phone) await page.touchscreen.tap(fb.x, fb.y); else await page.mouse.click(fb.x, fb.y); }
await sleep(1200);
const v3 = await view();
const writing = await ev(page, () => window.__v2.ritual.state);
ok('F2-12 点「换一面」：回到布置，浮出提示小签', writing === 'open' && v3.chip.on && v3.chip.hint, { writing, chip: v3.chip });
await shot('05_换一面_回到布置_提示');
await drag(220); await sleep(1500);
const v4 = await view();
ok('F2-13 拖过之后换成可点的「设为 TA 的第一眼」', v4.chip.on && !v4.chip.hint, v4.chip);
await shot('06_换一面_拖过_小签');
// 双击回正 = 回到 TA 那一面
const tap2 = async () => { const x = W * 0.08, y = H * 0.12; for (let i = 0; i < 2; i++) { if (phone) await page.touchscreen.tap(x, y); else await page.mouse.click(x, y); await sleep(120); } };
await tap2(); await sleep(1600);
const v5 = await view();
ok('F2-14 连点两下回正：回到 TA 的那一面，小签收起', Math.abs(v5.diff) < 0.1 && !v5.chip.on, v5);
// 封存：链接里是设的那一面
const face = v5.face;
await ev(page, () => document.querySelector('[data-act="seal"]').click()); await sleep(2600);
await ev(page, () => { const s = document.querySelector('.rt-sheet'), [to, fr] = s.querySelectorAll('input'), tx = s.querySelector('textarea'); const put = (e, v) => { e.value = v; e.dispatchEvent(new Event('input')); }; put(to, '小满'); put(tx, '圣诞快乐'); put(fr, '阿树'); tx.blur(); });
await ev(page, () => document.querySelector('#rt-write .rt-btn.main').click());
await page.waitForFunction(() => window.__v2.ritual.state === 'sealed', { timeout: 40000 });
const code = await ev(page, () => window.__v2.ritual.sealed.code);
const box = decodeBox3(code).box;
ok('F2-15 封存的链接带这一面', box.face === face, { face, link: box.face });
const { page: rp } = await open(browser, `${BASE}?capture#${code}`, { phone, W, H });
await sleep(2500);
const rv = await ev(rp, () => { const v = window.__v2; return { diff: +v.faceDiff().toFixed(3), face: v.face }; });
ok('F2-16 TA 打开时就是这一面', Math.abs(rv.diff) < 0.06 && rv.face === face, rv);
await rp.screenshot({ path: path.join(OUT, `face_${D}_07_TA打开.jpg`), type: 'jpeg', quality: 82 });
rep.errs = errs.filter((e) => !/favicon|WebSocket|405|wish/.test(e));
ok('页面没有报错', rep.errs.length === 0, rep.errs.slice(0, 5));
fs.writeFileSync(path.join(OUT, `face_${D}.json`), JSON.stringify(rep, null, 1));
const c = Object.values(rep.checks);
console.log(D, 'checks', c.length, 'fail', c.filter((x) => !x.pass).length);
await browser.close();
