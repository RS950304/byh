// 低档满载：36 样 + 8 根线 + 四个奇观同时成立，一圈里逐拍取绘制调用的最大值；另存两张回放截图（setTime 应能看到流星）。
import fs from 'node:fs';
import puppeteer from 'puppeteer-core';
const out = process.argv[2] || 'review/reactions';
const N = (kind, ring, step) => ({ kind, ring, step });
const ALL = [
  N('pond', 4, 2), N('shroom', 4, 3), N('pine', 4, 4), N('snow', 6, 4), N('star', 4, 5),
  ...[10, 11, 12, 13].flatMap((s) => [N('pond', 3, s), N('snow', 1, s)]), N('star', 3, 9),
  N('star', 0, 18), N('star', 2, 18), N('star', 4, 18), N('star', 6, 18),
  N('lamp', 3, 24), N('stone', 3, 25), N('pond', 3, 26), N('stone', 3, 27), N('lamp', 3, 28),
  N('gift', 0, 0), N('bell', 0, 6), N('mill', 0, 8), N('bell', 0, 15), N('pine', 0, 21), N('lamp', 0, 22), N('shroom', 0, 25), N('mill', 0, 29),
  N('gift', 7, 14), N('bell', 7, 20), N('shroom', 7, 22), N('pine', 1, 0), N('bell', 1, 30),
];
const wires = [[24, 25], [25, 26], [26, 27], [27, 28], [29, 30], [30, 31], [31, 33], [33, 34]].map(([from, to]) => ({ from, to }));
const b = await puppeteer.launch({ executablePath: process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new', args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-webgl'], protocolTimeout: 300000 });
const p = await b.newPage();
await p.setViewport({ width: 390, height: 844, deviceScaleFactor: 1.5, isMobile: true, hasTouch: true });
p.on('pageerror', (e) => console.log('pageerror', e.message));
await p.evaluateOnNewDocument(() => { window.WebSocket = class { addEventListener() {} removeEventListener() {} send() {} close() {} }; });
await p.goto('http://127.0.0.1:5210/index.html?capture=1&quality=low', { waitUntil: 'load' });
await p.waitForFunction('window.__mb && window.__mb.ready');
const r = await p.evaluate((items, wires) => {
  const mb = window.__mb;
  mb.app.setMode('make'); mb.app.setUiVisible(false);
  const l = mb.load({ items, wires });
  let max = 0, at = 0;
  const bs = mb.app.player.beatSec;
  for (let i = 0; i <= 32 * 4; i++) { mb.setTime((32 + i / 4) * bs); const c = mb.world.stats().calls; if (c > max) { max = c; at = i / 4; } }
  mb.setTime((32 + 18) * bs + 0.9);
  const img = mb.grab(), q = mb.world.wonders.stats();
  const st = mb.stats();
  return { l, items: items.length, wires: wires.length, wonders: mb.derived().wonderIds, max, at, q, frameMs: st.frameMs, tris: st.triangles, pl: mb.world.wonders.active().length, img };
}, ALL, wires);
fs.writeFileSync(out + '/load_low_meteor.jpg', Buffer.from(r.img.split(',')[1], 'base64'));
delete r.img;
console.log(JSON.stringify(r));
await b.close();
