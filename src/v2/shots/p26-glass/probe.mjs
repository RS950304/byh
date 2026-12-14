// [glass·p26] 探针：罩子材质现状、LOW / luxe 开关、程序数、截基线
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, open, sleep } from '../p3-ritual/_lib.mjs';
import { PRESETS } from '../../data/presets.js';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const phone = process.argv.includes('--phone');
const W = phone ? 390 : 1440, H = phone ? 844 : 900, D = phone ? 'phone' : 'desk';
const browser = await launch(W, H);
const { page, errs } = await open(browser, 'http://127.0.0.1:5210/v2.html?capture', { phone, W, H });
const ev = (fn, a) => page.evaluate(fn, a);
await ev(() => { const w = window.__v2.welcome; if (w && w.isOpen) w.close(); });
await ev((c) => window.__v2.applyCode(c), PRESETS.find((p) => p.id === 'pine').code);
await sleep(2500);
const info = await ev(() => {
  const v = window.__v2; let dome = null;
  v.caseRig.traverse((o) => { if (!dome && o.isMesh && o.material && o.material.uniforms && o.material.uniforms.uFrost) dome = o; });
  const m = dome.material;
  return { LOW: v.LOW, luxe: v.luxe, progs: v.ctx.renderer.info.programs.length, defines: m.defines, uniforms: Object.keys(m.uniforms), dpr: v.ctx.renderer.getPixelRatio(), look: v.look, stats: v.stats() };
});
console.log(JSON.stringify(info, null, 1));
await page.screenshot({ path: path.join(HERE, `_probe_${D}.jpg`), type: 'jpeg', quality: 85 });
console.log(errs.slice(0, 5));
await browser.close();
