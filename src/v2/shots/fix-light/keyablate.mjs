// [fixlight] 钥匙柄过曝：静止，锁住钥匙转角，扫盒子方位 α × 钥匙转角找最亮的组合，再逐项关（月光 / 路灯点光 / 环境反射 / 泛光 / 精装）看是谁
import { openPage, buildBox, settle, setCam, frames, sleep } from './lib.mjs';
import fs from 'node:fs';
const q = process.argv[2] || '';
const out = process.argv[3];
const { browser, page } = await openPage({ query: q });
await buildBox(page); await settle(page, 1500);
await setCam(page, { reset: true });
await page.evaluate(() => {
  const k = window.__v2.key.rotation;
  Object.defineProperty(k, 'x', { get() { return this._x; }, set(v) { if (window.__keyLock == null) { this._x = v; this._onChangeCallback(); } }, configurable: true });
  window.__setKey = (a) => { k._x = a; k._onChangeCallback(); window.__keyLock = a; };
});
const stat = (buf) => page.evaluate(async (b64) => {
  const img = new Image(); img.src = 'data:image/png;base64,' + b64; await img.decode();
  const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const g = c.getContext('2d'); g.drawImage(img, 0, 0);
  const d = g.getImageData(0, 0, c.width, c.height).data; let white = 0, n = 0, hot = 0;
  for (let i = 0; i < d.length; i += 4) { n++; const mn = Math.min(d[i], d[i + 1], d[i + 2]); if (mn >= 235) white++; if (d[i] >= 250 && d[i + 1] >= 200) hot++; }
  return { white: +(white / n * 100).toFixed(2), hot: +(hot / n * 100).toFixed(2) };
}, buf.toString('base64'));
const meas = async (name) => {
  await frames(page, 4);
  const ks = await page.evaluate(() => window.__v2.keyScreen());
  const clip = { x: Math.max(0, Math.round(ks.x - 140)), y: Math.max(0, Math.round(ks.y - 130)), width: 280, height: 260 };
  const buf = await page.screenshot({ type: 'png', clip });
  if (out && name) fs.writeFileSync(`${out}_${name}.png`, buf);
  return stat(buf);
};
let worst = null;
for (let pos = 0; pos < 32; pos += 2) for (let ka = 0; ka < 360; ka += 45) {
  await page.evaluate(([pos, ka]) => { window.__v2.spinTo(pos); window.__setKey(-ka * Math.PI / 180); }, [pos, ka]);
  const s = await meas();
  if (!worst || s.hot > worst.hot) worst = { pos, ka, ...s };
}
console.log('worst', JSON.stringify(worst));
await page.evaluate(([pos, ka]) => { window.__v2.spinTo(pos); window.__setKey(-ka * Math.PI / 180); }, [worst.pos, worst.ka]);
const abl = {};
abl.base = await meas('base');
const toggle = (what, on) => page.evaluate(([what, on]) => {
  const v = window.__v2, S = window.__abl || (window.__abl = {});
  const lights = []; v.scene.traverse((o) => { if (o.isLight) lights.push(o); });
  if (what === 'moon') for (const l of lights) if (l.isDirectionalLight) { if (!on) { l.userData._i = l.intensity; l.intensity = 0; } else l.intensity = l.userData._i; }
  if (what === 'points') for (const l of lights) if (l.isPointLight || l.isSpotLight) { if (!on) { l.userData._i = l.intensity; l.intensity = 0; l.userData._lock = true; } else { l.userData._lock = false; } }
  if (what === 'bloom') { const b = v.composer.passes.find((p) => /Bloom/.test(p.constructor.name)); b.enabled = on; if (b.strength != null) { if (!on) { S.bs = b.strength; b.strength = 0; } else b.strength = S.bs; } }
  if (what === 'env') v.key.traverse((o) => { if (o.material && o.material.envMapIntensity != null) { if (!on) { o.material.userData._e = o.material.envMapIntensity; o.material.envMapIntensity = 0; } else o.material.envMapIntensity = o.material.userData._e; } });
  return lights.map((l) => l.type + ':' + (+l.intensity).toFixed(2));
}, [what, on]);
for (const w of ['moon', 'env', 'bloom']) { await toggle(w, false); abl['no_' + w] = await meas('no_' + w); await toggle(w, true); }
console.log(JSON.stringify(abl));
console.log(JSON.stringify(await page.evaluate(() => { const L = []; window.__v2.scene.traverse((o) => { if (o.isLight) L.push(o.type + ':' + (+o.intensity).toFixed(2) + ':' + (o.parent && o.parent.name)); }); const b = window.__v2.composer.passes.map((p) => p.constructor.name + (p.threshold != null ? ' th' + p.threshold + ' s' + p.strength + ' r' + p.radius : '')); return { L, b }; })));
await browser.close();
