// 抓下每个程序的完整着色器源码（按片元长度排名前几个）
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import puppeteer from 'puppeteer-core';
const outDir = process.argv[2];
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new', userDataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'mbcap-')),
  args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-webgl', '--enable-privileged-webgl-extensions', '--window-size=1280,720'], protocolTimeout: 300000 });
const page = await browser.newPage(); await page.setViewport({ width: 1280, height: 720 });
await page.evaluateOnNewDocument(() => {
  try { localStorage.clear(); } catch (e) {}
  const proto = WebGL2RenderingContext.prototype, ss = proto.shaderSource, at = proto.attachShader, lp = proto.linkProgram;
  const src = new WeakMap(); window.__cap = []; const att = new WeakMap();
  proto.shaderSource = function (s, t) { src.set(s, t); return ss.call(this, s, t); };
  proto.attachShader = function (p, s) { const a = att.get(p) || []; a.push(s); att.set(p, a); return at.call(this, p, s); };
  proto.linkProgram = function (p) { const t0 = performance.now(); lp.call(this, p); this.getProgramParameter(p, this.LINK_STATUS); const ms = performance.now() - t0;
    const dbg = this.getExtension('WEBGL_debug_shaders'); const [a, b] = att.get(p) || [];
    window.__cap.push({ ms, vs: src.get(a), fs: src.get(b), hv: dbg ? dbg.getTranslatedShaderSource(a) : null, hf: dbg ? dbg.getTranslatedShaderSource(b) : null }); };
});
await page.goto('http://127.0.0.1:5210/v2.html?capture=1', { waitUntil: 'load' });
await page.waitForFunction('window.__v2 && window.__v2.ready === true', { timeout: 280000 });
const caps = await page.evaluate(() => window.__cap.map((c) => ({ ...c, ms: Math.round(c.ms) })));
caps.sort((a, b) => b.ms - a.ms);
fs.mkdirSync(outDir, { recursive: true });
caps.slice(0, 6).forEach((c, i) => { fs.writeFileSync(path.join(outDir, `p${i}_${c.ms}.vs`), c.vs || ''); fs.writeFileSync(path.join(outDir, `p${i}_${c.ms}.fs`), c.fs || ''); if (c.hf) fs.writeFileSync(path.join(outDir, `p${i}_${c.ms}.hlsl`), c.hf); });
console.log(caps.slice(0, 6).map((c) => [c.ms, (c.fs || '').length, c.hf ? c.hf.length : null]));
await browser.close();
