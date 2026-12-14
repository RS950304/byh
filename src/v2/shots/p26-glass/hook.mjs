// [glass·p26] 接入验证（look.js 接好之前用的临时钩子）：真实页面里换背景槽 → 等 look.js 自己把大图换上 →
//   用那张图调 lab/dome.js 的 setGlassRoom(image, GLASS_LIGHTS[槽][h|v])。每张背景截「接入前」（房间关、厚度关 = 原来的画面）和「接入后」。
//   node src/v2/shots/p26-glass/hook.mjs [--phone] [--bg=warm,window] [--near]   需要 dev 服务（5210）
//   产出：docs/玻璃罩质感/接入/raw/<dev>_<槽>_<wide|near>_<before|after>.jpg + hook_<dev>.json（程序数、报错）
//   --live：不截「接入前」，只截看 look.js 已经接好的效果（接入后回归用）
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, sleep } from '../p3-ritual/_lib.mjs';
import { encodeBox3, decodeBox3 } from '../../data/codec3.js';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../../../..');
const OUT = path.join(ROOT, 'docs/玻璃罩质感/接入/raw'); fs.mkdirSync(OUT, { recursive: true });
const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3).split(',').filter(Boolean) : d; };
const phone = process.argv.includes('--phone'), live = process.argv.includes('--live');
const SLOTS = ['warm', 'snowfield', 'town', 'table', 'window', 'studio'];
const BGS = arg('bg', SLOTS);
const NEAR = arg('near', ['warm', 'window']);
const W = phone ? 390 : 1440, H = phone ? 844 : 900, D = phone ? 'phone' : 'desk';
const REAL = JSON.parse(fs.readFileSync(path.join(ROOT, 'lab/review/round9-人格/data/real-links.json'), 'utf8'));
const demo = decodeBox3(REAL.demo).box; delete demo.codecV;
const PP = (kind, step, rq) => ({ kind, step, rq, yaw: 0 });
const DEMO = encodeBox3({ ...demo, persona: null, props: [...demo.props, PP('lamp', 5, 110), PP('lamp', 13, 100), PP('lamp', 21, 120), PP('guest', 5, 118)] });

const browser = await launch(W, H);
const page = await browser.newPage();
await page.setViewport({ width: W, height: H, deviceScaleFactor: phone ? 2 : 1, isMobile: phone, hasTouch: phone });
const errs = [];
page.on('pageerror', (e) => errs.push('pageerror ' + e.message));
page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 400)); });
await page.evaluateOnNewDocument(() => { try { localStorage.clear(); } catch (e) { /* */ } window.WebSocket = class { addEventListener() {} removeEventListener() {} send() {} close() {} }; });
await page.goto('http://127.0.0.1:5210/v2.html?capture', { waitUntil: 'load' });
await page.waitForFunction('window.__v2 && window.__v2.ready === true', { timeout: 150000 });
const ev = (fn, a) => page.evaluate(fn, a);
await ev(() => { const w = window.__v2.welcome; if (w && w.isOpen) w.close(); });
await ev((c) => window.__v2.applyCode(c), DEMO); await sleep(2600);
await ev(() => { document.getElementById('ui').style.visibility = 'hidden'; });
const rep = { dev: D, progs0: await ev(() => window.__v2.ctx.renderer.info.programs.length), runs: [] };
const progs = () => ev(() => window.__v2.ctx.renderer.info.programs.length);

async function setBg(slot) {
  await ev((bg) => { const v = window.__v2; v.setLook({ ...v.look, bg }, false); }, SLOTS.indexOf(slot));
  // 等 look.js 把大图换上（内联小图只有 48 / 32 宽）
  await page.waitForFunction(() => { let t = null; window.__v2.scene.traverse((o) => { const u = o.material && o.material.uniforms; if (!t && u && u.uBgTex) t = u.uBgTex.value; }); return t && t.image && t.image.width >= 800; }, { timeout: 30000 });
  await sleep(600);
}
async function room(slot, on) {
  return ev(async ({ slot, on, live }) => {
    const v = window.__v2;
    const durl = (performance.getEntriesByType('resource').map((e) => e.name).find((n) => /\/lab\/dome\.js(\?|$)/.test(n)) || '/lab/dome.js');   // 和页面同一个模块实例（改过的文件 vite 会带 ?t=）
    const { setGlassRoom } = await import(durl);
    const { GLASS_LIGHTS } = await import('/src/v2/data/glassLights.js');
    let dome = null; v.caseRig.traverse((o) => { if (!dome && o.userData && o.userData.U && o.userData.U.uFrost) dome = o; });
    const U = dome.userData.U;
    let img = null; v.scene.traverse((o) => { const u = o.material && o.material.uniforms; if (!img && u && u.uBgTex) img = u.uBgTex.value.image; });
    const L = GLASS_LIGHTS[slot][v.camera.aspect < 1 ? 'v' : 'h'];
    if (!live) { if (on) setGlassRoom(img, L); else setGlassRoom(null); U.uThick.value = U.uFootK.value = on ? 1 : 0; }
    return { roomOn: U.uRoomOn.value, img: img && [img.width, img.height], lights: L.length };
  }, { slot, on, live });
}
async function view(kind) {
  if (kind === 'wide') { await ev(() => window.__v2.resetView()); await sleep(1800); return; }
  await ev(() => { const v = window.__v2; v.camDir.go(v.camDir.shots().meridian, 0.05); }); await sleep(1500);
}
for (const slot of BGS) {
  await setBg(slot);
  const views = ['wide', ...(NEAR.includes(slot) ? ['near'] : [])];
  for (const state of live ? ['live'] : ['before', 'after']) {
    const r = await room(slot, state !== 'before');
    for (const vw of views) {
      await view(vw);
      await page.screenshot({ path: path.join(OUT, `${D}_${slot}_${vw}_${state}.jpg`), type: 'jpeg', quality: 90 });
    }
    rep.runs.push({ slot, state, ...r, progs: await progs() }); console.log(JSON.stringify(rep.runs.at(-1)));
  }
}
rep.errs = errs.filter((e) => !/wish|favicon/.test(e)).slice(0, 10);
fs.writeFileSync(path.join(ROOT, `docs/玻璃罩质感/接入/hook_${D}.json`), JSON.stringify(rep, null, 1));
console.log('progs0', rep.progs0, 'errs', rep.errs);
await browser.close();
