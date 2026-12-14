// 小项检查：①落地声 placeFeel（解锁前不响、放下响、70 ms 间隔由 music 守）②封存仪式期间的长帧 / 程序数 ③收礼拆封期间的长帧
//   node src/v2/shots/p3-ritual/checks.mjs [--phone]
import { launch, open, frames, sleep, BASE, writeJSON } from './_lib.mjs';
const phone = process.argv.includes('--phone');
const W = phone ? 390 : 1440, H = phone ? 844 : 900;
const browser = await launch(W, H);
const out = { phone };
const ev = (page, fn, a) => page.evaluate(fn, a);
const longFrames = (page) => ev(page, () => { window.__lf = { max: 0, n: 0, over50: 0, at: [] }; const t0 = performance.now(); let last = t0; const f = () => { const t = performance.now(), d = t - last; last = t; window.__lf.max = Math.max(window.__lf.max, d); window.__lf.n++; if (d > 50) { window.__lf.over50++; window.__lf.at.push([Math.round(last - t0), Math.round(d)]); } window.__lfRaf = requestAnimationFrame(f); }; window.__lfRaf = requestAnimationFrame(f); });
const stopLF = (page) => ev(page, () => { cancelAnimationFrame(window.__lfRaf); return { max: +window.__lf.max.toFixed(1), frames: window.__lf.n, over50: window.__lf.over50, at: window.__lf.at }; });
{
  const { page, errs } = await open(browser, BASE, { phone, W, H });
  await frames(page, 20); await sleep(3000);
  // ① 解锁前：直接让 xa 给一件立件做着地 → 不响
  out.feel0 = await ev(page, () => { const v = window.__v2, p = v.props.find((q) => !q.dying && q.type === 'lamp'); v.ctx.xa.puff(p); return { feel: v.ctx.xa.stats().feel, unlocked: v.audio.unlocked, music: !!v.music }; });
  // 真手势放一盏灯：选「小灯」，点一块空地
  await page.click('[data-tool="lamp"]');
  const spot = await ev(page, () => { const v = window.__v2; for (let y = innerHeight * 0.3; y < innerHeight * 0.75; y += 6) for (let x = innerWidth * 0.15; x < innerWidth * 0.85; x += 6) { const h = v.hitTest(x, y); if (h.ground && h.prop == null && !h.key) return { x, y }; } return null; });
  if (phone) await page.touchscreen.tap(spot.x, spot.y); else await page.mouse.click(spot.x, spot.y);
  await sleep(1500);
  out.feel1 = await ev(page, () => ({ feel: window.__v2.ctx.xa.stats().feel, unlocked: window.__v2.audio.unlocked, music: !!window.__v2.music, props: window.__v2.props.filter((q) => !q.dying).length }));
  // 连着 5 下（间隔 20 ms）：70 ms 间隔里只响 1 下
  out.feelBurst = await ev(page, async () => { const v = window.__v2, p = v.props.find((q) => !q.dying && q.type === 'lamp'), a = v.ctx.xa.stats().feel; for (let i = 0; i < 5; i++) { v.ctx.xa.puff(p); await new Promise((r) => setTimeout(r, 20)); } return v.ctx.xa.stats().feel - a; });
  await page.click('[data-tool="look"]');
  // ② 封存仪式：长帧 + 程序数
  const p0 = await ev(page, () => window.__v2.ctx.renderer.info.programs.length);
  await page.click('[data-act="seal"]');
  await sleep(600);
  await ev(page, () => { const s = document.querySelector('.rt-sheet'), tx = s.querySelector('textarea'); tx.value = '圣诞快乐'; tx.dispatchEvent(new Event('input')); });
  out.pacer0 = await ev(page, () => window.__v2.perf && window.__v2.perf.state);
  await longFrames(page);
  await ev(page, () => document.querySelector('#rt-write .rt-btn.main').click());
  await page.waitForFunction(() => window.__v2.ritual.state === 'sealed', { timeout: 20000 });
  out.sealFrames = await stopLF(page);
  out.pacer1 = await ev(page, () => window.__v2.perf && window.__v2.perf.state);
  out.sealPrograms = { before: p0, after: await ev(page, () => window.__v2.ctx.renderer.info.programs.length) };
  out.timeline = await ev(page, () => window.__v2.ritual.timeline);
  out.code = await ev(page, () => window.__v2.ritual.sealed.code);
  out.errsMake = errs.slice(0, 10);
  await page.close();
}
{
  const { page, errs } = await open(browser, BASE + '#' + out.code, { phone, W, H });
  await sleep(1500);
  const p0 = await ev(page, () => window.__v2.ctx.renderer.info.programs.length);
  await longFrames(page);
  await ev(page, () => window.__v2.ritual.unseal());
  await page.waitForFunction(() => window.__v2.ritual.state === 'recv-open', { timeout: 20000 });
  await ev(page, () => window.__v2.ritual.putAway());
  await sleep(800);
  out.unsealFrames = await stopLF(page);
  out.unsealPrograms = { before: p0, after: await ev(page, () => window.__v2.ctx.renderer.info.programs.length) };
  // 放歌中帧率（收礼页，小田鼠在摇）
  await ev(page, () => window.__v2.autoWind());
  await page.waitForFunction(() => window.__v2.music && window.__v2.music.state === 'playing', { timeout: 20000 });
  await sleep(1500);
  out.recvPlayFps = await ev(page, () => new Promise((r) => { let n = 0; const t0 = performance.now(); const f = () => { n++; if (performance.now() - t0 < 3000) requestAnimationFrame(f); else r(+(n * 1000 / (performance.now() - t0)).toFixed(1)); }; requestAnimationFrame(f); }));
  out.errsRecv = errs.slice(0, 10);
  await page.close();
}
writeJSON(`checks_${phone ? 'phone' : 'desk'}.json`, out);
console.log(JSON.stringify(out, null, 1));
await browser.close();
