// [perf] 一帧里各部分的 GPU 时间：逐项关掉量差值（只在探针里关，不改页面代码）
//   node src/v2/shots/perf/breakdown.mjs [--dsf 1.5] [--extra "q=low"] [--phone] [--out file.json]
import fs from 'node:fs';
import { launch, open, syncFrame, opt, has, sleep } from './lib.mjs';
const phone = has('phone');
const dsf = +opt('dsf', phone ? 3 : 1.5), extra = opt('extra', '');
const { browser, page, errs } = await launch(phone ? { w: 390, h: 844, dsf, phone: true } : { dsf });
await open(page, `http://127.0.0.1:5210/v2.html?${extra}`);
await sleep(9000);
await page.evaluate(() => { window.__v2.ctx.renderer.setAnimationLoop(null); });   // 停掉主循环：只量探针自己画的帧
await sleep(300);
const M = async (label, on, off) => {
  if (on) await page.evaluate(on);
  await syncFrame(page, 4);
  const r = await syncFrame(page, 24);
  if (off) await page.evaluate(off);
  return { label, ...r };
};
const rows = [];
rows.push(await M('基线（整帧）'));
rows.push(await M('阴影图不重画', () => { window.__v2.ctx.renderer.shadowMap.autoUpdate = false; }, () => { window.__v2.ctx.renderer.shadowMap.autoUpdate = true; }));
rows.push(await M('关泛光', () => { const c = window.__v2.composer; c.passes[1].enabled = false; }, () => { window.__v2.composer.passes[1].enabled = true; }));
rows.push(await M('罩子不画（含折射拷贝）', () => { const v = window.__v2; v.__hid = []; v.scene.traverse((o) => { if (o.onBeforeRender && String(o.onBeforeRender).includes('grabScene')) { v.__hid.push(o); o.visible = false; } }); }, () => { for (const o of window.__v2.__hid) o.visible = true; }));
// 只关拷贝、罩子照画
rows.push(await M('罩子照画、不拷帧缓冲', () => { const v = window.__v2; v.__ob = []; v.scene.traverse((o) => { if (o.onBeforeRender && String(o.onBeforeRender).includes('grabScene')) { v.__ob.push([o, o.onBeforeRender]); o.onBeforeRender = () => {}; } }); }, () => { for (const [o, f] of window.__v2.__ob) o.onBeforeRender = f; }));
const hideByName = (re) => `(() => { const v = window.__v2; v.__hid = []; v.scene.traverse((o) => { if ((o.isMesh || o.isPoints) && o.visible && ${re}.test((o.name || '') + '|' + (o.parent && o.parent.name || '') + '|' + (o.material && o.material.name || '') + '|' + (o.constructor.name))) { v.__hid.push(o); o.visible = false; } }); return v.__hid.length; })()`;
const unhide = () => { for (const o of window.__v2.__hid) o.visible = true; };
// 按三角形数排出最大的几件，逐件关
const big = await page.evaluate(() => {
  const v = window.__v2, out = []; let id = 0;
  v.scene.traverse((o) => {
    if (!(o.isMesh || o.isPoints) || !o.geometry) return;
    let vis = true; for (let p = o; p; p = p.parent) if (!p.visible) vis = false;
    if (!vis) return;
    const g = o.geometry, n = (g.index ? g.index.count : g.attributes.position ? g.attributes.position.count : 0) / 3;
    const inst = o.isInstancedMesh ? o.count : (g.isInstancedBufferGeometry ? (g.instanceCount === Infinity ? (g._maxInstanceCount || 1) : g.instanceCount) : 1);
    o.__pid = ++id;
    const path = []; for (let p = o; p && path.length < 4; p = p.parent) path.push(p.name || p.type);
    out.push({ id, tris: Math.round(n * inst), inst, cast: !!o.castShadow, transparent: !!(o.material && o.material.transparent), path: path.join(' < ') });
  });
  return out.sort((a, b) => b.tris - a.tris).slice(0, 14);
});
for (const b of big.slice(0, 9)) {
  const r = await M(`不画：${b.path}（${b.tris} 三角${b.cast ? '，投影' : ''}）`, `(() => { const v = window.__v2; v.scene.traverse((o) => { if (o.__pid === ${b.id}) { v.__one = o; o.visible = false; } }); })()`, () => { window.__v2.__one.visible = true; });
  rows.push(r);
}
// 分辨率 / 多重采样
rows.push(await M('像素比 1.0（现 ' + dsf + ' 封顶后）', () => { const v = window.__v2, R = v.ctx.renderer; v.__pr = R.getPixelRatio(); R.setPixelRatio(1); v.composer.setPixelRatio(1); v.composer.setSize(innerWidth, innerHeight); }, () => { const v = window.__v2, R = v.ctx.renderer; R.setPixelRatio(v.__pr); v.composer.setPixelRatio(v.__pr); v.composer.setSize(innerWidth, innerHeight); }));
rows.push(await M('多重采样 4→2', () => { const v = window.__v2; for (const t of [v.ctx.rt, v.composer.renderTarget1, v.composer.renderTarget2]) { t.__s = t.samples; t.samples = Math.min(2, t.samples); t.dispose(); } }, null));
rows.push(await M('多重采样 →0', () => { const v = window.__v2; for (const t of [v.ctx.rt, v.composer.renderTarget1, v.composer.renderTarget2]) { t.samples = 0; t.dispose(); } }, () => { const v = window.__v2; for (const t of [v.ctx.rt, v.composer.renderTarget1, v.composer.renderTarget2]) { t.samples = t.__s; t.dispose(); } }));
rows.push(await M('基线复测'));
// 只画后期（场景全藏）= 后期链底价
rows.push(await M('场景全藏（只剩后期链）', () => { const v = window.__v2; v.__vis = v.scene.children.map((c) => c.visible); v.scene.children.forEach((c) => { c.visible = false; }); }, () => { const v = window.__v2; v.scene.children.forEach((c, i) => { c.visible = v.__vis[i]; }); }));
const info = await page.evaluate(() => { const v = window.__v2, R = v.ctx.renderer; const s = R.getDrawingBufferSize(new v.ctx.THREE.Vector2()); return { buf: [s.x, s.y], pr: R.getPixelRatio(), low: v.LOW, luxe: v.luxe, samples: v.ctx.rt.samples, rtSamples: [v.composer.renderTarget1.samples, v.composer.renderTarget2.samples], shadow: v.scene.children.filter((c) => c.isDirectionalLight).map((l) => l.shadow.mapSize.x), passes: v.composer.passes.map((p) => p.constructor.name + (p.enabled ? '' : '(off)')) }; });
const base = rows[0].gpuMs;
for (const r of rows) r.saveGpuMs = +(base - r.gpuMs).toFixed(2);
const out = { info, big, rows, errs };
if (opt('out')) fs.writeFileSync(opt('out'), JSON.stringify(out, null, 1));
console.log(JSON.stringify(info)); console.table(rows.map((r) => ({ 项: r.label.slice(0, 70), gpuMs: r.gpuMs, 省: r.saveGpuMs, wall: r.wallMs, submit: r.submitMs })));
console.log(big.map((b) => `${b.tris}\t${b.inst}\t${b.cast ? 'cast' : ''}\t${b.path}`).join('\n'));
await browser.close();
