// [sq3] 每帧成本：松鼠 update（含 CPU 蒙皮）耗时、蒙皮顶点数、松鼠的绘制次数（主 + 阴影）、程序数
import { launch, open, frames, sleep, BASE } from './_lib.mjs';
const phone = process.argv.includes('--phone');
const browser = await launch(phone ? 390 : 1440, phone ? 844 : 900);
const { page, errs } = await open(browser, BASE + '?capture', { W: phone ? 390 : 1440, H: phone ? 844 : 900, phone });
await frames(page, 30); await sleep(2500);
const r = await page.evaluate(async () => {
  const v = window.__v2, c = v.companion, sq = c.squirrel, R = v.ctx.renderer;
  const u = c.update;
  // 1 update 耗时（平时坐着 + 做小事），2000 次 × 1/60 s
  let t0 = performance.now();
  for (let i = 0; i < 2000; i++) u(1 / 60, 0, 0);
  const upd = (performance.now() - t0) / 2000;
  t0 = performance.now();
  for (let i = 0; i < 2000; i++) sq.skin.update();
  const skin = (performance.now() - t0) / 2000;
  const nV = sq.skin.P.count;
  const verts = { body: sq.parts.body.geometry.attributes.position.count, head: sq.parts.head.geometry.attributes.position.count, limbs: nV };
  // 绘制次数：一帧里有 / 没有松鼠
  const calls = async () => { await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); R.info.autoReset = false; R.info.reset(); await new Promise((r) => requestAnimationFrame(r)); const n = R.info.render.calls; R.info.autoReset = true; return n; };
  const on = await calls(); c.group.visible = false; const off = await calls(); c.group.visible = true;
  return { updMs: +upd.toFixed(4), skinMs: +skin.toFixed(4), verts, callsOn: on, callsOff: off, extra: on - off, programs: R.info.programs.length };
});
console.log(JSON.stringify({ phone, ...r, errs: errs.slice(0, 4) }));
await browser.close();
