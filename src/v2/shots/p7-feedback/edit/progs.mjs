// 切外观 / 背景 / 清空 前后的程序数和耗时（只读）
import { launch, open, frames, sleep, BASE } from '../../p3-ritual/_lib.mjs';
const phone = process.argv.includes('--phone');
const W = phone ? 390 : 1440, H = phone ? 844 : 900;
const b = await launch(W, H);
const { page } = await open(b, BASE, { phone, W, H });
await frames(page, 30);
const r = await page.evaluate(async () => {
  const v = window.__v2, P = () => v.ctx.renderer.info.programs.length, raf = () => new Promise((r) => requestAnimationFrame(() => r()));
  const out = { p0: P() };
  for (const [k, l] of [['style1', { style: 1, handle: 0, bg: 0 }], ['style2', { style: 2, handle: 1, bg: 0 }], ['bg1', { style: 2, handle: 1, bg: 1 }], ['back', { style: 0, handle: 0, bg: 0 }]]) {
    const t0 = performance.now(); v.setLook(l); await raf(); await raf(); out[k] = { ms: Math.round(performance.now() - t0), progs: P() };
  }
  const t0 = performance.now(); v.clear(); await raf(); await raf(); out.clear = { ms: Math.round(performance.now() - t0), progs: P() };
  const t1 = performance.now(); await v.paintDemo(false); await raf(); await raf(); out.demo = { ms: Math.round(performance.now() - t1), progs: P() };
  out.code = v.encode().length;
  return out;
});
console.log(phone ? 'phone' : 'desk', JSON.stringify(r));
await b.close();
