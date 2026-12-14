// [fb·p2a] 缩略图：现成盒（默认机位实拍，4:3）→ public/ui/presets/<id>.webp；背景卡（真实背景虚化）→ public/ui/postcard/bg_<name>.webp
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { launch, open, frames, sleep, BASE } from '../p3-ritual/_lib.mjs';
import { PRESETS } from '../../data/presets.js';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../../../..');
const RAW = path.join(HERE, 'thumb_raw'); fs.mkdirSync(RAW, { recursive: true });
const b = await launch(1440, 900);
const { page } = await open(b, BASE + '?capture', { W: 1440, H: 900 });
await page.addStyleTag({ content: '#ui, #helpbtn, #toast { visibility: hidden !important; }' });
await frames(page, 20); await sleep(2500);
for (const p of PRESETS) {
  await page.evaluate((c) => { window.__v2.applyCode(c); window.__v2.resetView(); }, p.code);
  await frames(page, 90); await sleep(1500);
  // [fb·12-07] 按整只盒子取景（罩顶 → 底座底，屏幕上的投影），罩形 / 底座变了也框得住
  const box = await page.evaluate(() => { const v = window.__v2, b = new (v.camera.position.constructor)(), q = []; v.caseRig.updateMatrixWorld(true);
    const top = v.worldScreen(0, 14.3, 0); let y1 = -1e9, x0 = 1e9, x1 = -1e9;
    for (let k = 0; k < 48; k++) { const a = k / 48 * Math.PI * 2, p = v.worldScreen(Math.cos(a) * 9.3, -3.0, Math.sin(a) * 9.3); y1 = Math.max(y1, p.y); x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); }   // 底座底沿一圈（含前沿）
    return { cx: (x0 + x1) / 2, cy: (top.y + y1) / 2, hh: Math.abs(y1 - top.y) }; });
  const h = Math.round(box.hh * 1.06), w = Math.round(h * 4 / 3);
  const clip = { x: Math.round(box.cx - w / 2), y: Math.round(box.cy - h * 0.5), width: w, height: h };
  await page.screenshot({ path: path.join(RAW, `${p.id}.png`), clip });
  console.log(p.id, JSON.stringify(clip));
}
for (const [i, name] of []) {   // [fb·p3] 背景卡缩略图改由 lab/review/round13-背景/export.py 从背景图裁（暖光卡沿用原图）
  await page.evaluate((i) => window.__v2.setLook({ ...window.__v2.look, bg: i }, false), i);
  await frames(page, 30); await sleep(800);
  await page.screenshot({ path: path.join(RAW, `bg_${name}.png`) });
}
await b.close();
execFileSync('python', ['-I', path.join(HERE, 'thumbs.py')], { stdio: 'inherit' });
