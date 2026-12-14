// 单个程序的编译耗时二分：同一个页面里同步编译若干个变体（每个加随机注释，避开浏览器程序缓存），各编 2 次取小
//   node src/v2/shots/p2-load/shader-bisect.mjs <variants.json>   variants.json = [{ name, vs, fs }]
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import puppeteer from 'puppeteer-core';
const variants = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new', userDataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'mbbis-')),
  args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-webgl'], protocolTimeout: 600000 });
const page = await browser.newPage();
await page.goto('about:blank');
for (const v of variants) {
  const r = await page.evaluate(({ vs, fs, reps }) => {
    const gl = (window.__gl ||= document.createElement('canvas').getContext('webgl2'));
    const out = [];
    for (let i = 0; i < reps; i++) {
      const nonce = `\n// ${Math.random()}\n`;
      const mk = (t, s) => { const x = gl.createShader(t); gl.shaderSource(x, s.replace(/\n/, '\n' + nonce)); gl.compileShader(x); return x; };
      const t0 = performance.now();
      const a = mk(gl.VERTEX_SHADER, vs), b = mk(gl.FRAGMENT_SHADER, fs);
      const p = gl.createProgram(); gl.attachShader(p, a); gl.attachShader(p, b); gl.linkProgram(p);
      const ok = gl.getProgramParameter(p, gl.LINK_STATUS);
      out.push({ ms: Math.round(performance.now() - t0), ok, log: ok ? '' : (gl.getProgramInfoLog(p) + gl.getShaderInfoLog(b)).slice(0, 300) });
    }
    return out;
  }, { vs: v.vs, fs: v.fs, reps: v.reps || 1 });
  console.log(v.name.padEnd(28), r.map((x) => x.ms).join(' / '), r[0].ok ? '' : 'FAIL ' + r[0].log);
}
await browser.close();
