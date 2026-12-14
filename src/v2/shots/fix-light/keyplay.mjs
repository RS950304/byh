// [fixlight] 钥匙柄过曝：放一首，每 0.6 秒量一次钥匙框的白 / 热像素 + 当时的圈、拍位置、夜色 env、钥匙转角
import { openPage, buildBox, settle, setCam, frames, sleep } from './lib.mjs';
import fs from 'node:fs';
const q = process.argv[2] || '';
const cam = process.argv[3] || 'def';
const out = process.argv[4];
const empty = process.argv.includes('--empty');
const { browser, page, errs } = await openPage({ query: q });
if (!empty) { await buildBox(page); await settle(page, 1500); }
if (cam === 'low') await setCam(page, { reset: true, pol: 1.38, dist: 30 });
else await setCam(page, { reset: true });
const stat = (buf) => page.evaluate(async (b64) => {
  const img = new Image(); img.src = 'data:image/png;base64,' + b64; await img.decode();
  const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const g = c.getContext('2d'); g.drawImage(img, 0, 0);
  const d = g.getImageData(0, 0, c.width, c.height).data; let white = 0, n = 0, hot = 0;
  for (let i = 0; i < d.length; i += 4) { n++; const mn = Math.min(d[i], d[i + 1], d[i + 2]); if (mn >= 235) white++; if (d[i] >= 250 && d[i + 1] >= 200) hot++; }
  return { white: +(white / n * 100).toFixed(2), hot: +(hot / n * 100).toFixed(2) };
}, buf.toString('base64'));
await page.evaluate(() => { window.__lap = -1; window.__v2.bus.on('song:lap', (m) => { window.__lap = m.lap; }); window.__v2.autoWind(); });
const res = [];
const t0 = Date.now();
let worst = null;
while (Date.now() - t0 < (process.argv.includes('--short') ? 30000 : 110000)) {
  await sleep(450);
  const info = await page.evaluate(() => { const v = window.__v2; const ks = v.keyScreen(); return { ks, lap: window.__lap, m: v.music && v.music.state, kx: +v.key.rotation.x.toFixed(2), alpha: +v.alpha.toFixed(2), env: +(v.ctx.look && v.ctx.look.night ? v.ctx.look.night.env : -1), pr: v.composer.renderer.getPixelRatio() }; });
  const clip = { x: Math.max(0, Math.round(info.ks.x - 140)), y: Math.max(0, Math.round(info.ks.y - 130)), width: 280, height: 260 };
  const buf = await page.screenshot({ type: 'png', clip });
  const s = await stat(buf);
  const r = { t: +((Date.now() - t0) / 1000).toFixed(1), ...s, lap: info.lap, kx: info.kx, alpha: info.alpha, env: info.env };
  res.push(r);
  if (!worst || r.hot > worst.hot) { worst = r; if (out) fs.writeFileSync(`${out}_worst.png`, buf); }
  if (info.m === 'idle' && res.length > 10) break;
}
fs.writeFileSync(`${out || 'keyplay'}.json`, JSON.stringify(res));
const hs = res.map((r) => r.hot).sort((a, b) => a - b);
console.log(q || 'default', cam, 'n', res.length, 'median hot', hs[hs.length >> 1], 'max hot', hs[hs.length - 1], 'worst', JSON.stringify(worst), 'frac>5%', (res.filter((r) => r.hot > 5).length / res.length).toFixed(2));
console.log('errs', errs.length);
await browser.close();
