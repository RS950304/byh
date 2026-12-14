// [scene·r2] B 第 3 批漏项走查：新刷的雪面亮一下 / 小住客、小鸟、小松鼠落地后朝镜头看一眼 / 换外观底座扫一道光；外加程序数
//   node src/v2/shots/p21-scene/b3.mjs [--phone]   需要 dev 服务（5210）→ docs/第二批/场景/b3_<dev>_*.jpg + b3_<dev>.json
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, open, sleep, frames } from '../p3-ritual/_lib.mjs';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.resolve(HERE, '../../../../docs/第二批/场景');
const phone = process.argv.includes('--phone');
const W = phone ? 390 : 1440, H = phone ? 844 : 900, D = phone ? 'phone' : 'desk';
const ev = (page, fn, a) => page.evaluate(fn, a);
const rep = { dev: D, checks: {}, info: {} };
const ok = (k, v, extra) => { rep.checks[k] = { pass: !!v, extra }; console.log(v ? 'ok  ' : 'FAIL', k, JSON.stringify(extra ?? '').slice(0, 300)); };
const shot = (page, n, clip) => page.screenshot({ path: path.join(OUT, `b3_${D}_${n}.jpg`), type: 'jpeg', quality: 86, ...(clip ? { clip } : {}) });
async function tapAt(page, x, y) { if (phone) await page.touchscreen.tap(x, y); else { await page.mouse.move(x, y); await page.mouse.down(); await sleep(60); await page.mouse.up(); } }
async function stroke(page, pts, stepMs = 28) {
  const [x0, y0] = pts[0];
  if (phone) await page.touchscreen.touchStart(x0, y0); else { await page.mouse.move(x0, y0); await page.mouse.down(); }
  for (const [x, y] of pts.slice(1)) { if (phone) await page.touchscreen.touchMove(x, y); else await page.mouse.move(x, y); await sleep(stepMs); }
  if (phone) await page.touchscreen.touchEnd(); else await page.mouse.up();
}
async function uiTap(page, sel) { await ev(page, (s) => document.querySelector(s).click(), sel); await sleep(250); }
async function pickTool(page, cat, tool) { await uiTap(page, `.tab[data-cat="${cat}"]`); await uiTap(page, `.pc[data-tool="${tool}"]`); }
const freeSpots = (page) => ev(page, () => {
  const v = window.__v2, dock = document.getElementById('ui').getBoundingClientRect().top, pts = [];
  for (let y = Math.round(innerHeight * 0.2); y < dock - 10; y += 8) for (let x = 10; x < innerWidth - 10; x += 8) { const h = v.hitTest(x, y); if (h.ground && h.prop == null && !h.key && Math.hypot(h.gx, h.gz) < 4.5) pts.push([x, y]); }
  return pts;
});

const browser = await launch(W, H);
try {
  const { page, errs } = await open(browser, 'http://127.0.0.1:5210/v2.html?ff=-welcome,-hint60', { phone, W, H });
  await frames(page, 30); await sleep(2500);
  rep.info.programs0 = await ev(page, () => window.__v2.firstFramePrograms);
  ok('P0 首帧程序数不涨（≤ 73）', rep.info.programs0 <= 73, rep.info.programs0);
  // —— 1 新刷的雪面亮一下（在「糖梅花园」的草地上刷：雪和草的反差看得清） ——
  await ev(page, () => window.__v2.applyCode(window.__v2.presets.find((p) => p.id === 'garden').code)); await sleep(2500);
  await pickTool(page, 'surface', 'snow'); await sleep(2200);   // 手机拿起工具会自动凑近（镜头车道 B4）：等镜头停稳再找落笔点
  const pts = (await freeSpots(page)).filter(Boolean);
  const ys = [...new Set(pts.map((p) => p[1]))].sort((a, b) => a - b), ym = ys[Math.floor(ys.length * 0.55)];
  const row = pts.filter((p) => p[1] === ym).sort((a, b) => a[0] - b[0]);
  const run = row.slice(Math.floor(row.length * 0.2), Math.floor(row.length * 0.8));
  const t0 = await ev(page, () => window.__v2.ctx.terrain.uTime.value);
  await stroke(page, run);
  const clip = { x: Math.max(0, run[0][0] - 40), y: Math.max(0, ym - 60), width: Math.min(W - Math.max(0, run[0][0] - 40), run[run.length - 1][0] - run[0][0] + 80), height: 120 };
  await sleep(250); await shot(page, '1a_刷雪_抬手0.25秒', clip);
  const fresh = await ev(page, ({ t0 }) => { const T = window.__v2.ctx.terrain, a = T.aSnowT.array; let n = 0; for (let i = 0; i < a.length; i++) if (a[i] >= t0 + 10) n++; return { n, on: T.freshSnow, k: T.uFreshSnow.value }; }, { t0 });
  await sleep(2800); await shot(page, '1b_刷雪_3秒后', clip);
  ok('B1 刷雪记下了新雪的时刻、提亮打开', fresh.n > 20 && fresh.on && fresh.k === 1, fresh);

  // —— 2 小住客、小鸟、小松鼠落地后朝镜头看一眼 ——
  await ev(page, () => window.__v2.clear()); await sleep(1200);
  await sleep(1500); const spots = await freeSpots(page);
  const pick = (k) => spots[Math.floor(spots.length * k)];
  const lookOf = (kind) => ev(page, (kind) => { const v = window.__v2, p = v.props.find((q) => q.type === kind && !q.dying); if (!p) return null; const s = p.g.userData.state || {}; return { yaw: +(s.headYaw ?? 0).toFixed(3), pitch: +(s.headPitch ?? 0).toFixed(3), body: +(p.g.rotation.y - p.yaw).toFixed(3) }; }, kind);
  await pickTool(page, 'life', 'guest'); await sleep(phone ? 2000 : 300); const g0 = pick(0.35); await tapAt(page, g0[0], g0[1]);
  await sleep(700); const gMid = await lookOf('guest'); await shot(page, '2a_小住客落地_0.7秒');
  await sleep(2200); const gEnd = await lookOf('guest');
  ok('B2 小住客落地后转头看镜头，再转回来', gMid && Math.abs(gMid.yaw) > 0.05 && Math.abs(gEnd.yaw) < Math.abs(gMid.yaw), { gMid, gEnd });
  await pickTool(page, 'life', 'bird'); const b0 = pick(0.65); await tapAt(page, b0[0], b0[1]);
  await sleep(700); const bMid = await lookOf('bird'); await shot(page, '2b_小鸟落地_0.7秒');
  await sleep(1800); const bEnd = await lookOf('bird');
  ok('B3 小鸟落地后转头看镜头（看完接着平时随机转头）', bMid && (Math.abs(bMid.yaw) > 0.05 || Math.abs(bMid.pitch) > 0.05) , { bMid, bEnd });
  await pickTool(page, 'life', 'squirrel'); const s0 = pick(0.5); await tapAt(page, s0[0], s0[1]);
  await sleep(700); await shot(page, '2c_小松鼠落地_0.7秒');
  const lands = await ev(page, () => window.__v2.touch.stats.lands);
  ok('B4 三只都走了落地（touch:land）', lands >= 3, lands);

  // —— 3 换外观：底座扫一道光 ——
  await uiTap(page, '.tab[data-cat="look"]');
  const sw0 = await ev(page, () => window.__v2.touch.stats.sweeps);
  await ev(page, () => document.querySelector('.pc[data-pick="style"][data-v="1"]').click());
  await sleep(300);
  const swMid = await ev(page, () => window.__v2.touch.sweep.map((x) => +x.toFixed(3)));
  await shot(page, '3a_换礼盒款_扫光中');
  await sleep(900);
  const swEnd = await ev(page, () => window.__v2.touch.sweep[1]);
  await shot(page, '3b_换礼盒款_扫完');
  const sw1 = await ev(page, () => window.__v2.touch.stats.sweeps);
  await ev(page, () => document.querySelector('.pc[data-pick="bg"][data-v="2"]').click()); await sleep(300);
  const swBg = await ev(page, () => window.__v2.touch.sweep[1]);
  ok('B5 换礼盒款：底座扫一道光（0.75 秒扫完）；换背景不扫', sw1 === sw0 + 1 && swMid[1] > 0.2 && swEnd === 0 && swBg === 0, { swMid, swEnd, swBg });

  rep.info.programsEnd = await ev(page, () => window.__v2.ctx.renderer.info.programs.length);
  rep.errs = errs.filter((e) => !/wish/.test(e)).slice(0, 8);
  ok('E 没有页面错误', rep.errs.length === 0, rep.errs);
} finally { await browser.close(); }
fs.writeFileSync(path.join(OUT, `b3_${D}.json`), JSON.stringify(rep, null, 1));
const c = Object.values(rep.checks);
console.log(D, 'checks', c.length, 'fail', c.filter((x) => !x.pass).length, 'programs', rep.info.programs0, rep.info.programsEnd);
