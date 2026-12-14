// [p23·加载·Fable] 场景里各几何体的顶点数据量：估「离线算好、打成二进制下载」要多大。
//   node src/v2/shots/p23-load-fable/geo-size.mjs --base http://127.0.0.1:5347/v2.html [--phone]
// 按几何体去重，列最大的 30 个（原始字节，未压缩、未量化），并给出总量。实例化的（草、花、石头）只算一份模板 + 实例矩阵。
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import puppeteer from 'puppeteer-core';
const args = process.argv.slice(2);
const base = args[args.indexOf('--base') + 1], phone = args.includes('--phone');
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new', userDataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'mbp23geo-')), args: ['--use-angle=d3d11', '--ignore-gpu-blocklist'], protocolTimeout: 300000 });
const page = await browser.newPage();
await page.setViewport(phone ? { width: 390, height: 844, deviceScaleFactor: 3, isMobile: true, hasTouch: true } : { width: 1920, height: 1080 });
await page.evaluateOnNewDocument(() => { try { localStorage.clear(); } catch (e) { /* */ } });
await page.goto(base + '?capture=1', { waitUntil: 'load' });
await page.waitForFunction('window.__v2 && window.__v2.ready === true', { timeout: 280000 });
const r = await page.evaluate(() => {
  const seen = new Map();
  const pathOf = (o) => { const a = []; let e = o; while (e && a.length < 5) { a.push(e.name || e.type); e = e.parent; } return a.reverse().join('/'); };
  window.__v2.ctx.scene.traverse((o) => {
    const g = o.geometry; if (!g || seen.has(g)) return;
    let bytes = 0, verts = g.attributes.position ? g.attributes.position.count : 0; const attrs = [];
    for (const [k, a] of Object.entries(g.attributes)) { bytes += a.array.byteLength; attrs.push(k); }
    for (const [k, arr] of Object.entries(g.morphAttributes || {})) for (const a of arr) { bytes += a.array.byteLength; attrs.push('morph:' + k); }
    if (g.index) bytes += g.index.array.byteLength;
    let inst = 0; if (o.isInstancedMesh) inst = o.instanceMatrix.array.byteLength + (o.instanceColor ? o.instanceColor.array.byteLength : 0);
    seen.set(g, { path: pathOf(o), verts, kb: Math.round(bytes / 1024), instKb: Math.round(inst / 1024), n: o.isInstancedMesh ? o.count : 1, attrs: attrs.join(',') });
  });
  const all = [...seen.values()].sort((a, b) => b.kb - a.kb);
  return { n: all.length, totalKb: all.reduce((s, x) => s + x.kb, 0), instKb: all.reduce((s, x) => s + x.instKb, 0), top: all.slice(0, 30) };
});
console.log(`几何体 ${r.n} 个，顶点数据共 ${r.totalKb} KB，实例矩阵 ${r.instKb} KB`);
for (const x of r.top) console.log(String(x.kb).padStart(6) + ' KB', String(x.verts).padStart(7) + ' 顶点', ('×' + x.n).padStart(6), x.path, '[' + x.attrs + ']');
await browser.close();
