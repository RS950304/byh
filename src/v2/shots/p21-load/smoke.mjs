// [p21·加载] 冒烟：开一次页面，打印控制台错误和启动打点（排查卡住用）。node src/v2/shots/p21-load/smoke.mjs [url]
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import puppeteer from 'puppeteer-core';
const url = process.argv[2] || 'http://127.0.0.1:5321/musicbox/dist-p21/v2.html?capture=1';
const b = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new', userDataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'mbsmoke-')), args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-webgl'] });
const p = await b.newPage();
p.on('console', (m) => { if (/error|warn/.test(m.type())) console.log('[console]', m.type(), m.text().slice(0, 300)); });
p.on('pageerror', (e) => console.log('[pageerror]', e.message));
await p.goto(url, { waitUntil: 'domcontentloaded' });
for (let i = 0; i < 40; i++) { await new Promise((r) => setTimeout(r, 1000)); const s = await p.evaluate(() => ({ m: window.__boot && window.__boot.marks, ready: !!(window.__v2 && window.__v2.ready), failed: window.__boot && window.__boot.failed })); if (s.ready || s.failed || i === 39) { console.log(JSON.stringify(s)); break; } }
// [p21] 贴花层门控：揭开后多久放开、淡入完没有、程序数
for (let i = 0; i < 20; i++) {
  const d = await p.evaluate(() => { const v = window.__v2; const j = v.warmup.stats().find((x) => /decal/.test(x.name)); const m = v.scene.getObjectByName('fx-decal'); const u = m && m.material.userData; return { job: j || null, visible: m && m.visible, layers: m && m.layers.mask, programs: v.ctx.renderer.info.programs.length, t: Math.round(performance.now() - window.__boot.marks.revealed) }; });
  if (i === 0 || (d.job && d.job.done) || i === 19) { console.log('decal', JSON.stringify(d)); if (d.job && d.job.done) break; }
  await new Promise((r) => setTimeout(r, 500));
}
await b.close();
