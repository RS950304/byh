// 小鸟复审截图（12-02 协调人）：node src/v2/shots/p2-xA/shoot-bird.mjs [--phone]
//   四个落点（松顶、灯顶、雪人帽顶、地上）近景，小鸟完整在画面里；默认机位；和小狐狸同距离并排。输出 bird/（手机 bird-phone/）
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { encodeBox3, inside, sym } from '../../data/codec3.js';
import { forCells } from '../../react/geom.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const phone = process.argv.includes('--phone');
const W = phone ? 390 : 1600, H = phone ? 844 : 900;
const OUT = path.join(HERE, phone ? 'bird-phone' : 'bird');
fs.mkdirSync(OUT, { recursive: true });
const TH = (s) => (s * Math.PI * 2) / 32, XZ = (step, rq) => [rq * 0.03 * Math.cos(TH(step)), rq * 0.03 * Math.sin(TH(step))];
const g = new Uint8Array(2304).fill(255);
for (let n = 0; n < 2304; n++) if (inside(n % 48, (n / 48) | 0)) g[n] = sym(2, 0);                    // 雪
{ const [x, z] = XZ(22, 115); forCells(x, z, 1.6 * 1.6, (n) => { if (g[n] !== 255) g[n] = sym(1, 0); }); }   // 一块草地（小鸟、小狐狸站这）
const P = (kind, step, rq, yaw = 0.6) => ({ kind, step, rq, r: rq * 0.03, yaw });
const BOX = encodeBox3({ grid: g, speed: 1, props: [
  P('tree', 6, 110), P('bird', 6, 110), P('lamp', 27, 100), P('bird', 27, 100), P('snowman', 18, 90, 2.2), P('bird', 18, 90),
  P('bird', 22, 125), P('guest', 20, 125, 3.6), P('stone', 13, 60),
] });

const browser = await puppeteer.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new',
  args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-webgl', `--window-size=${W},${H}`],
  defaultViewport: { width: W, height: H, deviceScaleFactor: phone ? 2 : 1, isMobile: phone, hasTouch: phone },
});
const page = await browser.newPage();
const errors = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
await page.goto(`http://127.0.0.1:5210/v2.html?edit&capture${phone ? '&q=low' : ''}`, { waitUntil: 'load' });
await page.waitForFunction(() => window.__v2 && window.__v2.ready && (!window.__v2.warmup || window.__v2.warmup.idle()), { timeout: 240000 });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const p0 = await page.evaluate(() => __v2.ctx.renderer.info.programs.length);
await page.evaluate((c) => { __v2.applyCode(c); __v2.spinTo(0); __v2.resetView(); const g = __v2.camGoal, c0 = __v2.cam; c0.az = g.az; c0.pol = g.pol; c0.dist = g.dist; c0.target.copy(g.target); }, BOX);
await sleep(2500);
await page.screenshot({ path: path.join(OUT, '0_默认机位.jpg'), type: 'jpeg', quality: 90 });
const wide = await page.evaluate(() => ({ ...__v2.camGoal, target: __v2.camGoal.target.toArray() }));
/** 小鸟 / 小狐狸身体的世界位置 */
const where = () => page.evaluate(() => __v2.props.filter((p) => !p.dying && (p.type === 'bird' || p.type === 'guest')).map((p) => {
  const T = __v2.ctx.THREE, v = new T.Vector3(), o = p.type === 'bird' ? p.g.userData.parts.body : p.g;
  o.getWorldPosition(v);
  const host = __v2.getResult().propStates[p.id].partner.host;
  return { id: p.id, type: p.type, host: host != null ? __v2.props.find((q) => q.id === host).type : 'ground', x: v.x, y: v.y, z: v.z };
}));
async function look(t, dist, yOff) {
  await page.evaluate((t, dist, yOff, wide) => {
    const T = __v2.ctx.THREE, v = new T.Vector3(t.x, t.y + yOff, t.z).applyAxisAngle(new T.Vector3(0, 1, 0), -__v2.alpha);
    for (const c of [__v2.camGoal, __v2.cam]) { c.az = wide.az; c.pol = Math.min(wide.pol, 1.05); c.target.copy(v); c.dist = dist; }
  }, t, dist, yOff, wide);
  await sleep(1600);   // 小鸟转过来对着镜头
}
const NAME = { tree: '松顶', lamp: '灯顶', snowman: '雪人帽顶', ground: '地上' };
const ws = await where();
const D = phone ? 4.2 : 3.0;
for (const b of ws.filter((w) => w.type === 'bird')) {
  await look(b, D, 0.2);
  await page.screenshot({ path: path.join(OUT, `1_小鸟在${NAME[b.host]}_近景.jpg`), type: 'jpeg', quality: 90 });
}
// 和小狐狸同一距离各一张（并排图由下面拼），再来一张两个同框
const fox = ws.find((w) => w.type === 'guest'), gb = ws.find((w) => w.type === 'bird' && w.host === 'ground');
await look(fox, D, 0.35); await page.screenshot({ path: path.join(OUT, '2_小狐狸_同距离.jpg'), type: 'jpeg', quality: 90 });
await look(gb, D, 0.2); await page.screenshot({ path: path.join(OUT, '2_小鸟_同距离.jpg'), type: 'jpeg', quality: 90 });
await look({ x: (fox.x + gb.x) / 2, y: (fox.y + gb.y) / 2, z: (fox.z + gb.z) / 2 }, D * 1.5, 0.3);
await page.screenshot({ path: path.join(OUT, '3_小鸟和小狐狸同框.jpg'), type: 'jpeg', quality: 90 });
const report = { phone, errors, programsDelta: (await page.evaluate(() => __v2.ctx.renderer.info.programs.length)) - p0, birds: ws, stats: await page.evaluate(() => __v2.stats()) };
fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(report, null, 1));
console.log(JSON.stringify({ errors, programsDelta: report.programsDelta, hosts: ws.map((w) => w.host), fps: report.stats.fps }));
await browser.close();
