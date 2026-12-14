// p3-squirrel 走查：陪伴角色换成雪地松鼠（12-03 用户）。
//   node src/v2/shots/p3-squirrel/walk.mjs [--phone]
// 产出（本目录）：<dev>_0_默认全景.jpg、<dev>_1_平时.jpg、<dev>_I_<小事>_<k>.jpg（平时的随机小事逐帧）、
//   <dev>_P_跳_<k>.jpg（放歌中逐帧）、<dev>_J_第3圈_<k>.jpg、<dev>_R_渐慢停下_<k>.jpg、report_<dev>.json；strip.py 拼成条。
// 每一帧都量：所有顶点离罩面的距离（pen > 0 = 穿进罩子）、屏上包围框、跳的状态（离地、这一拍做什么、拍号、转速）。
// 需要 dev 服务（5210）。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, open, frames, sleep, BASE } from '../p3-ritual/_lib.mjs';
import { encodeBox3, decodeBox3 } from '../../data/codec3.js';

const HERE0 = path.dirname(fileURLToPath(import.meta.url));
const dirArg = process.argv.find((a) => a.startsWith('--dir='));   // [sq2] --dir=p3-squirrel2：证据写到别的目录
const HERE = dirArg ? path.resolve(HERE0, '..', dirArg.slice(6)) : HERE0;
const phone = process.argv.includes('--phone');
const W = phone ? 390 : 1440, H = phone ? 844 : 900;
const D = phone ? 'phone' : 'desk';
const ROOT = path.resolve(HERE0, '../../../..');
const REAL = JSON.parse(fs.readFileSync(path.join(ROOT, 'lab/review/round9-人格/data/real-links.json'), 'utf8'));
const demo = decodeBox3(REAL.demo).box;
const warm = encodeBox3({ ...demo, speed: 2, props: [...demo.props, { kind: 'lamp', step: 5, rq: 110, yaw: 0 }, { kind: 'guest', step: 5, rq: 118, yaw: 0 }] });
const ev = (page, fn, arg) => page.evaluate(fn, arg);
const report = { phone, frames: {} };
const browser = await launch(W, H);
const { page, errs } = await open(browser, BASE + '?capture', { phone, W, H });
const shot = (name, clip) => page.screenshot({ path: path.join(HERE, name), type: 'jpeg', quality: 90, ...(clip ? { clip } : {}) });

/** 一帧的量：罩子穿插、屏上框、跳的状态 */
const measure = () => ev(page, () => {
  const v = window.__v2, T = v.ctx.THREE, c = v.companion, g = c.group, RD = 7.8, BT = -0.38;
  v.caseRig.updateMatrixWorld(true);
  const inv = new T.Matrix4().copy(v.caseRig.matrixWorld).invert(), p = new T.Vector3(), s = new T.Vector3();
  let pen = -1e9; const box = { x0: 1e9, y0: 1e9, x1: -1e9, y1: -1e9 };
  g.traverse((o) => {
    if (!o.isMesh || !o.visible) return;
    let vis = true; o.traverseAncestors((a) => { if (!a.visible) vis = false; }); if (!vis) return;
    const P = o.geometry.attributes.position;
    for (let i = 0; i < P.count; i += 2) {
      p.fromBufferAttribute(P, i).applyMatrix4(o.matrixWorld);
      s.copy(p).project(v.camera);
      const x = (s.x + 1) / 2 * innerWidth, y = (1 - s.y) / 2 * innerHeight;
      box.x0 = Math.min(box.x0, x); box.x1 = Math.max(box.x1, x); box.y0 = Math.min(box.y0, y); box.y1 = Math.max(box.y1, y);
      p.applyMatrix4(inv);
      const r = Math.hypot(p.x, p.z), h = p.y - BT, dr = h < RD ? Math.sqrt(RD * RD - h * h) : 0;
      pen = Math.max(pen, dr - r);
    }
  });
  const m = v.music, now = v.audio.now();
  return { pen: +pen.toFixed(3), box: { x: Math.round(box.x0), y: Math.round(box.y0), w: Math.round(box.x1 - box.x0), h: Math.round(box.y1 - box.y0) }, hop: c.hop, cue: c.cue, act: c.act,
    rate: m ? +m.rate(now).toFixed(3) : 0, pos: m ? +m.pos(now).toFixed(3) : 0, st: m ? m.state : 'none', key: v.keyScreen() };
});
/** 松鼠附近的一块（放大 2 倍）：框住它跳的整段弧 */
async function zoom(name) {
  const f = await ev(page, () => window.__v2.companion.screen());
  const cw = phone ? 150 : 300;
  await shot(name, { x: Math.max(0, f.x - cw * 0.5), y: Math.max(0, f.y - cw * 0.42), width: cw, height: cw, scale: 2 });
}
const progs = () => ev(page, () => window.__v2.ctx.renderer.info.programs.length);
async function seq(tag, n, gap, pre = null) {
  const out = [];
  for (let k = 0; k < n; k++) {
    if (pre) await pre(k);
    const m = await measure();
    await zoom(`${D}_${tag}_${String(k).padStart(2, '0')}.jpg`);
    out.push({ k, t: Date.now(), ...m });
    await sleep(gap);
  }
  return out;
}

await ev(page, (c) => window.__v2.applyCode(c), warm);
await frames(page, 40);
await sleep(4000);
report.programs0 = await progs();
report.shared = await ev(page, () => {
  const v = window.__v2, r = v.ctx.renderer, out = {};
  v.companion.group.traverse((o) => { if (!o.isMesh) return; const p = r.properties.get(o.material).currentProgram; if (p) out[o.material.type + ':' + (p.cacheKey || '').slice(0, 12)] = p.usedTimes; });
  return out;
});
// —— 默认机位 ——
await shot(`${D}_0_默认全景.jpg`);
report.rest = await measure();
await zoom(`${D}_1_平时.jpg`);

// —— 平时的随机小事：每件逐帧 ——
report.idle = {};
for (const name of ['look', 'wash', 'nibble', 'flick', 'scratch', 'curl', 'glance', 'hop']) {
  await ev(page, (n) => window.__v2.companion.doAct(n), name);
  const dur = { look: 3.0, wash: 2.4, nibble: 4.6, flick: 1.5, scratch: 2.0, curl: 4.6, glance: 2.0, hop: 1.4 }[name];
  const n = 5, gap = Math.max(60, (dur * 1000) / n - 160);
  report.idle[name] = (await seq(`I_${name}`, n, gap)).map((f) => ({ pen: f.pen, act: f.act, lift: f.hop.lift, az: f.hop.az }));
  await sleep(500);
}
// 平时不拖住「歇着」另见 rest.mjs（?capture 下 pacer 不歇，这里量不了）

// —— 放歌：逐帧 ——
await ev(page, () => window.__v2.autoWind());
await sleep(450);
report.winding = await measure();
await zoom(`${D}_W_拧钥匙.jpg`);
await page.waitForFunction(() => window.__v2.music && window.__v2.music.state === 'playing' && window.__v2.music.rate() > 0.5, { timeout: 30000 });
await sleep(1200);
report.frames.play = await seq('P_跳', phone ? 12 : 18, 40);
await shot(`${D}_P_全景_跳.jpg`);
// 帧率、绘制：放歌中，有 / 没有陪伴
if (!phone) {
  const fps = () => ev(page, () => new Promise((r) => { let n = 0; const t0 = performance.now(); const f = () => { n++; if (performance.now() - t0 < 3000) requestAnimationFrame(f); else r(+(n * 1000 / (performance.now() - t0)).toFixed(1)); }; requestAnimationFrame(f); }));
  await sleep(1500);   // 截图刚停：先等一下再量（截图本身拖帧）；交替多轮的量法见 fps.mjs
  await ev(page, () => window.__v2.resetPerf());
  const fpsOn = await fps(), cpuOn = await ev(page, () => window.__v2.stats().cpuRenderMs), callsOn = await ev(page, () => window.__v2.stats().calls);
  await ev(page, () => { window.__v2.companion.group.visible = false; window.__v2.resetPerf(); });
  const fpsOff = await fps(), cpuOff = await ev(page, () => window.__v2.stats().cpuRenderMs), callsOff = await ev(page, () => window.__v2.stats().calls);
  await ev(page, () => { window.__v2.companion.group.visible = true; });
  report.perf = { fpsOn, fpsOff, cpuOn, cpuOff, callsOn, callsOff, extraCalls: callsOn - callsOff };
}
// 跳的轨迹（不截图，密一点）：拍号、这一拍做什么、离地、方位、转速
report.track = [];
for (let i = 0; i < 60; i++) { const m = await ev(page, () => { const v = window.__v2; return { ...v.companion.hop, rate: +v.music.rate(v.audio.now()).toFixed(3), pos: +v.music.pos(v.audio.now()).toFixed(3) }; }); report.track.push(m); await sleep(50); }
// 第 3 圈（高潮）
const laps = await ev(page, () => window.__v2.music.song && window.__v2.music.song.laps);
report.laps = laps;
if (laps >= 3) {
  await page.waitForFunction(() => { const v = window.__v2, s = v.music.song; if (!s) return false; const p = v.music.pos(v.audio.now()); return p >= s.lapStart + 64 + 4; }, { timeout: 120000 });
  report.frames.joy = await seq('J_第3圈', phone ? 10 : 14, 40);
  await shot(`${D}_J_全景_第3圈.jpg`);
}
// 渐慢、停下：最后 6 拍起逐帧，直到停住
await page.waitForFunction(() => { const v = window.__v2, s = v.music.song; if (!s) return true; return v.music.pos(v.audio.now()) >= s.end - 6; }, { timeout: 150000 });
report.frames.rit = await seq('R_渐慢停下', phone ? 14 : 20, 140);
await page.waitForFunction(() => window.__v2.appState === 'make' && window.__v2.companion.cue === 'rest', { timeout: 60000 }).catch(() => {});
report.frames.bow = await seq('R_鞠躬', 4, 500);
report.programs1 = await progs();
report.errs = errs.slice(0, 10);
const all = Object.values(report.frames).flat().map((f) => f.pen).concat(Object.values(report.idle).flat().map((f) => f.pen));
report.penMax = Math.max(...all);
fs.writeFileSync(path.join(HERE, `report_${D}.json`), JSON.stringify(report, null, 2));
console.log(JSON.stringify({ penMax: report.penMax, rest: report.rest, perf: report.perf, programs: [report.programs0, report.programs1], laps, errs: report.errs }, null, 1));
await browser.close();
