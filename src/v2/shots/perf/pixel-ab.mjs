// [perf] 后期链逐像素核对（同页同帧）：页面按默认（合并链）打开，在同一页里用 __v2.perf.legacyChain() 原样重建原来的四遍链；
// 停掉主循环（场景状态不再变）、把 performance.now 定住，同一帧状态下两条链各画一遍到画布，gl.readPixels 读回逐像素比。
// 另外每条链自己连画两遍（量噪声底，应为 0）。跨两次打开页面的做法不可靠：两条链建的对象个数不同，three 起 UUID 用掉的 Math.random 次数不同，
// 后面随机驱动的粒子 / 闪点就错开了（不是后期链的差别）。
//   node src/v2/shots/perf/pixel-ab.mjs [--out dir]
import fs from 'node:fs'; import path from 'node:path'; import zlib from 'node:zlib';
import { launch, open, opt, sleep } from './lib.mjs';
const OUT = opt('out', 'src/v2/shots/perf/pixdiff');
fs.mkdirSync(OUT, { recursive: true });
const crcT = new Int32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c; });
const crc = (b) => { let c = -1; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; };
function encodePNG(w, h, rgba) {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) { const sy = h - 1 - y; raw[y * (w * 3 + 1)] = 0; for (let x = 0; x < w; x++) { const i = (sy * w + x) * 4, o = y * (w * 3 + 1) + 1 + x * 3; raw[o] = rgba[i]; raw[o + 1] = rgba[i + 1]; raw[o + 2] = rgba[i + 2]; } }
  const chunk = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
  const ih = Buffer.alloc(13); ih.writeUInt32BE(w, 0); ih.writeUInt32BE(h, 4); ih[8] = 8; ih[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ih), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
/** 页面里：两条链各画两遍，返回统计 + 原始像素（base64） */
const AB = (page, wantPx) => page.evaluate(async (wantPx) => {
  const v = window.__v2, R = v.ctx.renderer, gl = R.getContext();
  if (!window.__legacy) window.__legacy = await v.perf.legacyChain();
  const L = window.__legacy;
  R.setAnimationLoop(null);
  const now = performance.now.bind(performance), t0 = now(); performance.now = () => t0;
  if (L.rt.width !== v.ctx.rt.width || L.rt.height !== v.ctx.rt.height) { L.composer.setPixelRatio(R.getPixelRatio()); L.composer.setSize(innerWidth, innerHeight); }
  const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight;
  const shot = (c) => { c.render(1 / 60); const px = new Uint8Array(w * h * 4); gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px); return px; };
  const cmp = (a, b) => { let max = 0, n = 0, n1 = 0, sum = 0; for (let i = 0; i < a.length; i += 4) { const d = Math.max(Math.abs(a[i] - b[i]), Math.abs(a[i + 1] - b[i + 1]), Math.abs(a[i + 2] - b[i + 2])); if (d) { n++; sum += d; if (d > max) max = d; if (d > 1) n1++; } } return { max, pct: +(n / (w * h) * 100).toFixed(3), over1: n1, mean: +(sum / (w * h)).toFixed(5) }; };
  shot(L.composer); shot(v.composer);                       // 各先画一遍（第一次用到的中间目标在这里建好）
  const a1 = shot(L.composer), a2 = shot(L.composer), b1 = shot(v.composer), b2 = shot(v.composer), a3 = shot(L.composer);
  performance.now = now;
  const b64 = (px) => { let s = ''; const CH = 0x8000; for (let i = 0; i < px.length; i += CH) s += String.fromCharCode.apply(null, px.subarray(i, i + CH)); return btoa(s); };
  let lum = 0; for (let i = 0; i < b1.length; i += 4 * 97) lum += b1[i] + b1[i + 1] + b1[i + 2];
  return { w, h, noiseA: cmp(a1, a2), noiseB: cmp(b1, b2), ab: cmp(a1, b1), abAfter: cmp(a3, b2), notBlack: lum > 0, passesB: v.composer.passes.map((p) => p.constructor.name).join(' → '), passesA: L.composer.passes.map((p) => p.constructor.name).join(' → '), A: wantPx ? b64(a1) : null, B: wantPx ? b64(b1) : null };
}, wantPx);
const resume = (page) => page.evaluate(() => { const v = window.__v2; v.ctx.renderer.setAnimationLoop(v.perf.loop); });

const report = { method: 'same page, same frame state, both chains', scenes: {} };
let worst = 0;
async function run(name, launchOpt, query, steps) {
  const { browser, page, errs } = await launch(launchOpt);
  await open(page, `http://127.0.0.1:5210/v2.html?capture=1${query}`);
  await sleep(5000);
  const R = report.scenes[name] = { frames: {}, errs };
  const snap = async (tag, save = false) => {
    const r = await AB(page, save);
    if (save && r.A) { fs.writeFileSync(path.join(OUT, `${name}_${tag}_A.png`), encodePNG(r.w, r.h, Buffer.from(r.A, 'base64'))); fs.writeFileSync(path.join(OUT, `${name}_${tag}_B.png`), encodePNG(r.w, r.h, Buffer.from(r.B, 'base64'))); }
    delete r.A; delete r.B;
    R.frames[tag] = r; worst = Math.max(worst, r.ab.max, r.abAfter.max);
    console.log(`${name}/${tag}  ${r.w}x${r.h}  噪声底 A ${r.noiseA.max} B ${r.noiseB.max}  A↔B max ${r.ab.max}（不同 ${r.ab.pct}%，>1 的 ${r.ab.over1} 个，均值 ${r.ab.mean}）${r.notBlack ? '' : '  ⚠ 全黑'}`);
    await resume(page);
  };
  await steps(page, snap);
  R.passes = { A: Object.values(R.frames)[0].passesA, B: Object.values(R.frames)[0].passesB };
  if (errs.length) console.log('  errs', errs.slice(0, 3));
  await browser.close();
  fs.writeFileSync(path.join(OUT, 'pixel-ab.json'), JSON.stringify(report, null, 1));
}
const full = async (page, snap) => {
  await snap('default', true);
  await page.evaluate(() => window.__v2.spinTo(7.3)); await sleep(800); await snap('spin7');
  await page.evaluate(() => { const v = window.__v2; v.camGoal.dist = 13; v.camGoal.pol = 1.25; }); await sleep(2500); await snap('close_low', true);
  await page.evaluate(() => window.__v2.tapDome()); await sleep(700); await snap('snow_puff');
  await page.evaluate(() => window.__v2.resetView()); await sleep(2000);
  await page.evaluate(() => window.__v2.autoWind()); await sleep(9000); await snap('playing_9s', true);
  await sleep(14000); await snap('playing_23s');
  await sleep(16000); await snap('playing_39s');
  await page.evaluate(() => window.__v2.stopSong()); await sleep(1500);
  const kinds = await page.evaluate(() => window.__v2.RANDOM_KINDS);
  for (const k of kinds.slice(0, 4)) { await page.evaluate((k) => window.__v2.paintRandom(k, 7), k); await sleep(4000); await snap('random_' + k, k === kinds[0]); }
  for (const [i, l] of [[1, { style: 1, handle: 1, bg: 1 }], [2, { style: 2, handle: 2, bg: 2 }], [3, { style: 3, handle: 3, bg: 3 }]]) { await page.evaluate((l) => window.__v2.setLook(l, false), l); await sleep(3000); await snap('look' + i, i === 2); }
};
await run('desktop', { w: 1280, h: 800, dsf: 1 }, '', full);
await run('hidpi', { w: 1920, h: 1080, dsf: 1.5 }, '', async (page, snap) => { await snap('default'); await page.evaluate(() => window.__v2.autoWind()); await sleep(12000); await snap('playing'); });
await run('luxeOff', { w: 1280, h: 800, dsf: 1 }, '&ff=-luxeEnv,-luxeBase,-luxeGlass,-luxeFoot', async (page, snap) => { await snap('default'); });
await run('phone', { w: 390, h: 844, dsf: 3, phone: true }, '', async (page, snap) => { await snap('default', true); await page.evaluate(() => window.__v2.autoWind()); await sleep(12000); await snap('playing'); });
report.worst = worst;
fs.writeFileSync(path.join(OUT, 'pixel-ab.json'), JSON.stringify(report, null, 1));
console.log(worst <= 1 ? `通过：最大差 ${worst}/255` : `不过：最大差 ${worst}/255`);
process.exit(worst <= 1 ? 0 : 1);
