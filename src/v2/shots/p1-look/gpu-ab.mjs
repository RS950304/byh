// 同一页面里交替开关，量精装各部分的 GPU 时间（排除跨进程 / 跨次运行的显卡争用噪声）：node src/v2/shots/p1-look/gpu-ab.mjs [--phone]
//   A = 全开（默认）；noGlassCopy = 罩子不拷帧缓冲、不折射（回到假玻璃分支）；noBase = 藏掉精装底座车削件 + 封口；noFoot = 藏掉罩脚环
//   每档 3 轮 × 50 帧，取中位数。时间是 EXT_disjoint_timer_query 包住整条后期链的一帧
import fs from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer-core';
const phone = process.argv.includes('--phone');
const OUT = path.dirname(new URL(import.meta.url).pathname).replace(/^\/([A-Za-z]:)/, '$1');
const W = phone ? 390 : 1920, H = phone ? 844 : 1080;
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new', args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-webgl', `--window-size=${W},${H}`], protocolTimeout: 600000 });
const page = await browser.newPage();
await page.setViewport({ width: W, height: H, deviceScaleFactor: phone ? 2 : 1, isMobile: phone, hasTouch: phone });
await page.evaluateOnNewDocument(() => { window.WebSocket = class { addEventListener() {} removeEventListener() {} send() {} close() {} }; });
await page.goto(`http://127.0.0.1:5210/v2.html?capture=1${phone ? '&ff=luxeGlass' : '&q=high'}`, { waitUntil: 'load' });
await page.waitForFunction('window.__v2 && window.__v2.ready === true', { timeout: 180000 });
await page.evaluate(() => new Promise((r) => setTimeout(r, 1500)));
const res = await page.evaluate(async () => {
  const V = window.__v2, gl = V.ctx.renderer.getContext();
  const ext = gl.getExtension('EXT_disjoint_timer_query_webgl2');
  if (!ext) return { error: 'no timer query' };
  let dome = null, foot = null; const baseMeshes = [];
  V.caseRig.traverse((o) => {
    if (o.isMesh && o.material && o.material.uniforms && o.material.uniforms.uRefr) dome = o;
    if (o.name === 'luxe-footRing') foot = o;
    if (o.isMesh && o.material && o.material.isMeshPhysicalMaterial && o.material.clearcoat > 0) baseMeshes.push(o);
  });
  const obr = dome ? dome.onBeforeRender : null;
  const set = (mode) => {
    if (dome) { dome.onBeforeRender = mode === 'noGlassCopy' ? () => { dome.material.uniforms.uHave.value = 0; } : obr; }
    for (const m of baseMeshes) m.visible = mode !== 'noBase';
    if (foot) foot.visible = mode !== 'noFoot';
  };
  const time = async (n) => {
    const qs = [];
    for (let i = 0; i < n; i++) { const q = gl.createQuery(); gl.beginQuery(ext.TIME_ELAPSED_EXT, q); V.composer.render(0.016); gl.endQuery(ext.TIME_ELAPSED_EXT); qs.push(q); await new Promise((r) => requestAnimationFrame(r)); }
    await new Promise((r) => setTimeout(r, 300));
    const v = [];
    for (const q of qs) { if (gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE) && !gl.getParameter(ext.GPU_DISJOINT_EXT)) v.push(gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6); gl.deleteQuery(q); }
    v.sort((a, b) => a - b); return v[v.length >> 1];
  };
  const modes = ['all', 'noGlassCopy', 'noBase', 'noFoot'], acc = {};
  for (let round = 0; round < 3; round++) for (const m of modes) { set(m); await time(10); (acc[m] ||= []).push(await time(50)); }
  set('all');
  const med = (a) => a.slice().sort((x, y) => x - y)[a.length >> 1];
  const out = { found: { dome: !!dome, foot: !!foot, baseMeshes: baseMeshes.length }, luxe: V.luxe };
  for (const m of modes) out[m] = { median: +med(acc[m]).toFixed(3), rounds: acc[m].map((x) => +x.toFixed(2)) };
  return out;
});
await browser.close();
fs.writeFileSync(path.join(OUT, `gpu_ab${phone ? '_phone' : ''}.json`), JSON.stringify(res, null, 1));
console.log(JSON.stringify(res, null, 1));
