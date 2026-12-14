// 复现：播放中出现笔刷圈 → 停下后笔刷刷不动、工具跳到路灯
import puppeteer from 'puppeteer-core';
const W = 1600, H = 900;
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new',
  args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-webgl', '--autoplay-policy=no-user-gesture-required', `--window-size=${W},${H}`] });
const page = await browser.newPage();
await page.setViewport({ width: W, height: H });
const errs = []; page.on('pageerror', (e) => errs.push(e.message)); page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errs.push(m.text()); });
await page.goto('http://127.0.0.1:5210/v2.html', { waitUntil: 'networkidle0' });
await page.evaluate(() => localStorage.clear());
await page.goto('http://127.0.0.1:5210/v2.html#', { waitUntil: 'networkidle0' });
await page.waitForFunction(() => window.__v2 && window.__v2.ready, { timeout: 30000 });
await new Promise((r) => setTimeout(r, 2500));
const S = () => page.evaluate(() => {
  const rs = window.__v2.scene.children.filter((o) => o.renderOrder === 999 && o.material && o.material.depthTest === false); const ring = rs[0];
  return { tool: document.querySelector('[data-tool].on')?.dataset.tool, ring: ring?.visible, music: window.__v2.music?.state, nRing: rs.length, camDist: +window.__v2.camera.position.length().toFixed(2), camDistGoal: +window.__v2.camGoal.dist.toFixed(2), rc: JSON.stringify(window.__rc), stamps: window.__st, h: +window.__v2.terrain.height(-1.2, 1.5).toFixed(3), h2: +window.__v2.terrain.height(1.5, 2.5).toFixed(3) };
});
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
await page.evaluate(() => { window.__v2.selectTool('raise'); const t = window.__v2.terrain; const o = t.raycast.bind(t); window.__rc = { n: 0, hit: 0, last: null }; t.raycast = (r) => { const p = o(r); window.__rc.n++; if (p) { window.__rc.hit++; window.__rc.last = [+p.x.toFixed(2), +p.z.toFixed(2)]; } else window.__rc.miss = [r.origin, r.direction, window.__v2.camera.position, new r.origin.constructor(-window.__v2.camera.matrixWorld.elements[8], -window.__v2.camera.matrixWorld.elements[9], -window.__v2.camera.matrixWorld.elements[10])].map((v) => [v.x, v.y, v.z].map((q) => +q.toFixed(2))); return p; };
 const st = t.stamp.bind(t); window.__st = 0; t.stamp = (...a) => { window.__st++; return st(...a); };
 for (const ev of ['pointerdown','pointerup']) window.__v2.renderer?.domElement?.addEventListener(ev, () => {}); });
console.log('start', await S());
const k = await page.evaluate(() => window.__v2.keyScreen());
await page.mouse.click(k.x, k.y); await wait(4000);
console.log('playing', await S());
// 鼠标停在岛上
await page.mouse.move(W * 0.5, H * 0.45); await wait(1200);
console.log('hover while playing', await S());
// 刷一笔（播放中）
await page.mouse.down(); for (let i = 0; i < 15; i++) { await page.mouse.move(W * 0.5 + i * 6, H * 0.45); await wait(30); } await page.mouse.up(); await wait(1800);
console.log('after paint while playing', await S());
// 停
await page.mouse.click(k.x, k.y); await wait(2500);
const k2 = await page.evaluate(() => window.__v2.keyScreen());
console.log('stopped', await S(), 'key', k, k2);
const before = await page.evaluate(() => window.__v2.encode());
await page.mouse.move(W * 0.42, H * 0.5); await wait(300);
await page.mouse.down(); for (let i = 0; i < 20; i++) { await page.mouse.move(W * 0.42 + i * 6, H * 0.5); await wait(30); } await page.mouse.up(); await wait(1500);
const after = await page.evaluate(() => window.__v2.encode());
console.log('paint after stop changed?', before !== after, await S());
await page.screenshot({ path: process.argv[2] || 'repro.png' });
console.log('errors', errs.slice(0, 10));
await browser.close();
