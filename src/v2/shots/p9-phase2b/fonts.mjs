// [fb·p2b] 蜡封花押：不同落款 × 字体（桌面衬线 / 模拟安卓只有 sans 的回退）出一张对照
//   node src/v2/shots/p9-phase2b/fonts.mjs
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch } from '../p3-ritual/_lib.mjs';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const browser = await launch(1200, 700);
const page = await browser.newPage();
await page.setViewport({ width: 1200, height: 700 });
await page.goto('http://127.0.0.1:5210/v2.html?capture', { waitUntil: 'domcontentloaded' });
const out = await page.evaluate(async () => {
  const m = await import('/src/v2/ritual/sigil.js');
  await m.loadSealArt();
  const names = ['阿树', '小满', '张三', '老王', 'Anna Smith', 'zoë', 'J', '', '🎄', '李'];
  const c = document.createElement('canvas'); c.width = 1200; c.height = 330;
  const g = c.getContext('2d'); g.fillStyle = '#f4ead6'; g.fillRect(0, 0, 1200, 330);
  const rows = [m.SEAL_FONTS.han, 'sans-serif'];
  const latRows = [m.SEAL_FONTS.lat, 'sans-serif'];
  const mono = [];
  for (let r = 0; r < 2; r++) {
    m.SEAL_FONTS.han = rows[r]; m.SEAL_FONTS.lat = latRows[r];
    names.forEach((n, i) => { const sp = m.sealSpec(n + (r ? ' ' : '')); if (!r) mono.push(sp.mono ? sp.mono.chars.join('') : '*'); m.drawSeal(g, 60 + i * 118, 80 + r * 165, 38, sp, { press: 1 }); g.fillStyle = '#3a2e22'; g.font = '13px sans-serif'; g.textAlign = 'center'; g.fillText(n || '(空)', 60 + i * 118, 150 + r * 165); });
  }
  return { url: c.toDataURL('image/jpeg', 0.9), mono };
});
const fs = await import('node:fs');
fs.writeFileSync(path.join(HERE, 'fonts_花押对照.jpg'), Buffer.from(out.url.split(',')[1], 'base64'));
console.log(JSON.stringify(out.mono));
await browser.close();
