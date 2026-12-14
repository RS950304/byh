// [fb·p2a] 布置页第二期验收：node src/v2/shots/p9-phase2a/shots.mjs [--phone]
//   A 第一次进入：欢迎卡（手机两页）→ 关卡后钥匙邀请照常
//   B 外观 / 背景页签：点卡马上换、不改手里的工具
//   C 换景 → 撤销：整盒（含外观、歌、转速）回到原样
//   D 清空 → 撤销 → 放歌：不再重演首次发现的推镜头（相机距离日志）
//   E 手机竖屏推近：水晶球左右不出框（domeSpan ≤ 1）
//   程序数全程 82；控制台无报错
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, open, frames, sleep, BASE, writeJSON } from '../p3-ritual/_lib.mjs';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const phone = process.argv.includes('--phone');
const W = phone ? 390 : 1440, H = phone ? 844 : 900, D = phone ? 'phone' : 'desk';
const b = await launch(W, H);
const shot = (page, name, clip) => page.screenshot({ path: path.join(HERE, `${D}_${name}.jpg`), type: 'jpeg', quality: 86, ...(clip ? { clip } : {}) });
const ev = (page, fn, a) => page.evaluate(fn, a);
const tap = async (page, sel) => { const el = await page.$(sel); if (!el) throw new Error('没有 ' + sel); const bx = await el.boundingBox(); if (phone) await page.touchscreen.tap(bx.x + bx.width / 2, bx.y + bx.height / 2); else await page.mouse.click(bx.x + bx.width / 2, bx.y + bx.height / 2); };
const progs = (page) => ev(page, () => window.__v2.ctx.renderer.info.programs.length);
const R = { phone };
const { page, errs } = await open(b, BASE, { phone, W, H });

// —— A 第一次进入 ——
await sleep(4000);
R.A = await ev(page, () => ({ open: window.__v2.welcome.isOpen, page: window.__v2.welcome.page, scene: window.__v2.curScene, song: window.__v2.song.resolve(), origin: window.__v2.origin }));
await shot(page, phone ? 'A1_欢迎卡_第1页' : 'A1_欢迎卡');
if (phone) { await tap(page, '#welcome .wc-btns .gbtn:not(.sub)'); await sleep(500); await shot(page, 'A1b_欢迎卡_第2页'); R.A.page2 = await ev(page, () => window.__v2.welcome.page); }
await tap(page, '#welcome .pcard-x'); await sleep(2600);
R.A.after = await ev(page, () => ({ open: window.__v2.welcome.isOpen, inviting: document.body.classList.contains('inviting'), label: document.getElementById('invite').classList.contains('on'), scene: window.__v2.curScene }));
await shot(page, 'A2_关卡后_钥匙邀请');
R.A.progs = await progs(page);

// —— B 外观 / 背景 ——
const dock = phone ? { x: 0, y: H - 260, width: W, height: 260 } : { x: 0, y: H - 190, width: W, height: 190 };
await tap(page, '#ui .tab[data-cat="decor"]'); await sleep(200);
await tap(page, '#ui .pc[data-tool="lamp"]'); await sleep(200);           // 手里拿着小灯
await tap(page, '#ui .tab[data-cat="look"]'); await sleep(500);
await shot(page, 'B1_外观页签', dock);
await tap(page, '#ui .pc[data-pick="style"][data-v="2"]'); await sleep(300);
await tap(page, '#ui .pc[data-pick="handle"][data-v="1"]'); await sleep(900);
R.B = await ev(page, () => ({ look: window.__v2.look, tool: window.__v2.tool, checked: [...document.querySelectorAll('.pc[data-pick].on')].map((c) => c.dataset.pick + c.dataset.v) }));
await shot(page, 'B2_换孔雀心形');
await tap(page, '#ui .tab[data-cat="bg"]'); await sleep(400);
await tap(page, '#ui .pc[data-pick="bg"][data-v="1"]'); await sleep(900);
await shot(page, 'B3_背景页签_深蓝', dock);
R.B.after = await ev(page, () => ({ look: window.__v2.look, tool: window.__v2.tool }));
R.B.progs = await progs(page);
await tap(page, '#ui [data-tool="look"]'); await sleep(200);

// —— C 换景 → 撤销 ——
await ev(page, () => window.__v2.song.choose && window.__v2.song.choose(6));
const before = await ev(page, () => ({ code: window.__v2.encode(), look: window.__v2.look, song: window.__v2.song.forLink(false) }));
await tap(page, '#ui [data-act="scene"]'); await sleep(600);
await shot(page, 'C1_换景卡');
await tap(page, '#welcome .wc-pc[data-preset="pine"]'); await sleep(2200);
R.C = { before: { look: before.look, song: before.song }, applied: await ev(page, () => ({ scene: window.__v2.curScene, look: window.__v2.look, song: window.__v2.song.forLink(false), toast: document.getElementById('toast').textContent, props: window.__v2.props.filter((q) => !q.dying).length, wonders: window.__v2.getResult().wonders.map((w) => w.key) })) };
await shot(page, 'C2_换成挂灯的松');
await tap(page, '#toast .tst-act'); await sleep(2000);
R.C.undone = await ev(page, (c) => ({ same: window.__v2.encode() === c, scene: window.__v2.curScene, look: window.__v2.look, song: window.__v2.song.forLink(false) }), before.code);
await shot(page, 'C3_撤销换景');
R.C.progs = await progs(page);

// —— D 清空 → 撤销 → 放歌：相机距离 ——
await tap(page, '#ui [data-act="clear"]'); await sleep(900);
await tap(page, '#toast .tst-act'); await sleep(1200);
R.D = { restored: await ev(page, () => window.__v2.getResult().reactions.length), fx: await ev(page, () => { const f = window.__v2.ctx.fx; return f && f.api && f.api.stats ? f.api.stats() : (f && f.stats ? f.stats() : null); }) };
const camLog = [];
const d0 = await ev(page, () => +window.__v2.cam.dist.toFixed(3));
await ev(page, () => window.__v2.autoWind());
const t0 = Date.now();
while (Date.now() - t0 < 12000) { camLog.push(await ev(page, () => ({ d: +window.__v2.cam.dist.toFixed(3), g: +window.__v2.camGoal.dist.toFixed(3), f: window.__v2.focusInfo, st: window.__v2.music ? window.__v2.music.state : '-' }))); await sleep(400); }
R.D.dist0 = d0; R.D.minDist = Math.min(...camLog.map((c) => c.d)); R.D.pushed = camLog.some((c) => c.f && c.f.w > 0.05); R.D.log = camLog.map((c) => `${c.st}:${c.d}${c.f ? '*' + c.f.w : ''}`).join(' ');
await shot(page, 'D1_清空撤销后放歌');

// —— E 推近上限（手机竖屏）：放歌中直接对一个靠边的立件推近 0.3 ——
const e = await ev(page, async () => {
  const v = window.__v2, ps = v.props.filter((q) => !q.dying).sort((a, c) => c.r - a.r)[0];
  const span0 = v.domeSpan();
  v.ctx.cameraFocus.focus({ x: ps.x, y: ps.g.position.y + 0.4, z: ps.z }, 0.3, 0.6);
  let mx = span0, cap = null;
  for (let i = 0; i < 60; i++) { await new Promise((r) => requestAnimationFrame(r)); mx = Math.max(mx, v.domeSpan()); if (v.focusInfo) cap = v.focusInfo.cap; }
  v.ctx.cameraFocus.release(0.3);
  return { span0: +span0.toFixed(3), spanMax: +mx.toFixed(3), cap, focusOk: !!v.focusInfo || cap != null };
});
R.E = e;
await ev(page, () => window.__v2.stopSong());
await sleep(1500);
R.progsEnd = await progs(page);
R.errs = errs.slice(0, 10);
writeJSON(`p9-phase2a/report_${D}.json`.replace('p9-phase2a/', '../p9-phase2a/'), R);
console.log(JSON.stringify(R, (k, v) => (k === 'log' ? v.slice(0, 400) : v), 1));
await b.close();
