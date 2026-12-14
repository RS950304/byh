// [p23·加载·Fable] 估「松鼠几何离线烘焙」的下载量：把场景里松鼠（陪伴的那只 + 摆件那只）的顶点数据取出来，原样 Float32 和 16 位量化两种各 gzip 一遍。
//   node src/v2/shots/p23-load-fable/bake-size.mjs --base http://127.0.0.1:5347/v2.html [--phone]
// 形变目标（morph）不算：它是底形的拷贝 / 由代码改写，加载时可以照旧现算。
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import zlib from 'node:zlib';
import puppeteer from 'puppeteer-core';
const args = process.argv.slice(2);
const base = args[args.indexOf('--base') + 1], phone = args.includes('--phone');
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new', userDataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'mbp23bake-')), args: ['--use-angle=d3d11', '--ignore-gpu-blocklist'], protocolTimeout: 300000 });
const page = await browser.newPage();
await page.setViewport(phone ? { width: 390, height: 844, deviceScaleFactor: 3, isMobile: true, hasTouch: true } : { width: 1920, height: 1080 });
await page.evaluateOnNewDocument(() => { try { localStorage.clear(); } catch (e) { /* */ } });
await page.goto(base + '?capture=1', { waitUntil: 'load' });
await page.waitForFunction('window.__v2 && window.__v2.ready === true', { timeout: 280000 });
const parts = await page.evaluate(() => {
  const seen = new Set(), out = [];
  const b64 = (u8) => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); };
  window.__v2.ctx.scene.traverse((o) => {
    let e = o, sq = false; while (e) { if (/squirrel/i.test(e.name || '')) sq = true; e = e.parent; }
    const g = o.geometry; if (!sq || !g || seen.has(g)) return; seen.add(g);
    for (const [k, a] of Object.entries(g.attributes)) out.push({ k, item: a.itemSize, n: a.count, type: a.array.constructor.name, data: b64(new Uint8Array(a.array.buffer, a.array.byteOffset, a.array.byteLength)) });
    if (g.index) out.push({ k: 'index', item: 1, n: g.index.count, type: g.index.array.constructor.name, data: b64(new Uint8Array(g.index.array.buffer, g.index.array.byteOffset, g.index.array.byteLength)) });
  });
  return out;
});
await browser.close();
let raw = [], q = [], verts = 0;
for (const p of parts) {
  const buf = Buffer.from(p.data, 'base64'); raw.push(buf);
  if (p.k === 'position') verts += p.n;
  if (p.type === 'Float32Array') {   // 量化：按各自的最小最大值线性映射到 16 位（不是逐字节相同，只用来估大小）
    const f = new Float32Array(buf.buffer, buf.byteOffset, buf.byteLength / 4); let lo = Infinity, hi = -Infinity; for (const v of f) { if (v < lo) lo = v; if (v > hi) hi = v; }
    const u = new Uint16Array(f.length), s = hi > lo ? 65535 / (hi - lo) : 0; for (let i = 0; i < f.length; i++) u[i] = Math.round((f[i] - lo) * s); q.push(Buffer.from(u.buffer));
  } else q.push(buf);
}
const R = Buffer.concat(raw), Q = Buffer.concat(q);
const kb = (b) => (b.length / 1024).toFixed(0) + ' KB';
console.log(`松鼠几何 ${parts.filter((p) => p.k === 'position').length} 块，共 ${verts} 顶点；属性：${[...new Set(parts.map((p) => p.k))].join(',')}`);
console.log(`原样 Float32：${kb(R)} → gzip ${kb(zlib.gzipSync(R, { level: 9 }))}`);
console.log(`16 位量化：  ${kb(Q)} → gzip ${kb(zlib.gzipSync(Q, { level: 9 }))}`);
