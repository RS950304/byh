// [p17] 桌上居民的投影影子：做礼物侧一首放完 → 居民站稳（全景 + 特写）→ 转两个视角（特写）。node vis.mjs <label> [--phone]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, open, frames, sleep } from '../p3-ritual/_lib.mjs';
import { encodeBox3, decodeBox3 } from '../../data/codec3.js';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../../../..');
const label = process.argv[2] || 'x';
const phone = process.argv.includes('--phone');
const W = phone ? 390 : 1440, H = phone ? 844 : 900, D = phone ? 'phone' : 'desk';
const REAL = JSON.parse(fs.readFileSync(path.join(ROOT, 'lab/review/round9-人格/data/real-links.json'), 'utf8'));
const demo = decodeBox3(REAL.demo).box; delete demo.codecV;
const P = (kind, step, rq) => ({ kind, step, rq, yaw: 0 });
const WARM = encodeBox3({ ...demo, persona: null, props: [...demo.props, P('lamp', 5, 110), P('lamp', 13, 100), P('lamp', 21, 120), P('guest', 5, 118)] });
const ev = (page, fn, a) => page.evaluate(fn, a);
const out = (n) => path.join(HERE, `vis_${label}_${D}_${n}.jpg`);
const browser = await launch(W, H);
const rep = {};
try {
  const { page, errs } = await open(browser, 'http://127.0.0.1:5210/v2.html?capture', { phone, W, H });
  await ev(page, () => { const v = window.__v2; if (v.welcome && v.welcome.close) v.welcome.close(); });
  await ev(page, (c) => window.__v2.applyCode(c), WARM); await frames(page, 20); await sleep(1800);
  await ev(page, () => { const v = window.__v2; v.bus.emit('song:start', { laps: 4 }); v.persona.capture(); v.bus.emit('song:over', { why: 'end' }); });
  await page.waitForFunction(() => window.__v2.persona.visitor && window.__v2.persona.visitor.ready, { timeout: 20000 });
  await sleep(800);
  const crop = async (n) => {
    const r = await ev(page, () => window.__v2.persona.visitor.rect);
    if (!r) return;
    const w = r.x1 - r.x0, h = r.y1 - r.y0, x = Math.max(0, r.x0 - w * 1.1), y = Math.max(0, r.y0 + h * 0.35);
    await page.screenshot({ path: out(n), type: 'jpeg', quality: 92, clip: { x, y, width: Math.min(W - x, w * 3.2), height: Math.min(H - y, h * 0.95), scale: phone ? 1 : 2 } });
  };
  await page.screenshot({ path: out('01_站稳_全景'), type: 'jpeg', quality: 88 });
  await crop('02_站稳_特写');
  rep.prog = await ev(page, () => window.__v2.ctx.renderer.info.programs.length);
  // 转视角：绕到左边、再绕到右边（影子方向固定在盒子坐标里，纸片只绕竖轴转向镜头）
  for (const [n, daz] of [['03_转到左边', -0.9], ['04_转到右边', 0.9]]) {
    await ev(page, async (daz) => {
      const R = performance.getEntriesByType('resource').map((e) => e.name);
      const m = await import(R.find((u) => u.includes('lab/camera.js')));
      const v = window.__v2, c = v.cam;
      m.SHOTS.p17v = { az: 0.32 + daz, pol: c.pol, dist: c.dist, target: c.target.toArray() };
      v.setShot('p17v');
    }, daz);
    await frames(page, 10); await sleep(700);
    await page.screenshot({ path: out(n + '_全景'), type: 'jpeg', quality: 88 });
    await crop(n + '_特写');
  }
  rep.errs = errs.slice(0, 5);
  await page.close();
} finally { await browser.close(); }
console.log(JSON.stringify(rep));
