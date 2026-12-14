// 玩家评审用：常驻浏览器，用 HTTP 命令操作。node tools/playtest-server.mjs <端口> <phone|desktop> <截图目录>
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import puppeteer from 'puppeteer-core';
const [port, kind, dir] = process.argv.slice(2); fs.mkdirSync(dir, { recursive: true });
const b = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new', protocolTimeout: 120000,
  args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-webgl', '--window-size=1600,900'] });
const g = await b.newPage(); const phone = kind === 'phone';
await g.setViewport(phone ? { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true } : { width: 1440, height: 810, deviceScaleFactor: 1 });
await b.defaultBrowserContext().overridePermissions('http://127.0.0.1:5211', ['clipboard-read', 'clipboard-write']).catch(() => {});
const errs = []; g.on('pageerror', (e) => errs.push(e.message)); g.on('console', (m) => m.type() === 'error' && errs.push(m.text().slice(0, 200)));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)); const ts = () => g.touchscreen; const ms = g.mouse;
const C = {
  goto: async ({ url }) => { await g.goto(url.startsWith('http') ? url : 'http://127.0.0.1:5211/' + url, { waitUntil: 'load' }); await sleep(2500); },
  tap: async ({ x, y }) => { phone ? await ts().tap(x, y) : await ms.click(x, y); },
  hold: async ({ x, y, ms: t = 2000 }) => { if (phone) { const h = await ts().touchStart(x, y); await sleep(t); await h.end(); } else { await ms.move(x, y); await ms.down(); await sleep(t); await ms.up(); } },
  // path: [[x,y],...]，step 毫秒一段；shotAt 可在第几段抓图
  drag: async ({ path: p, step = 60, shotAt, name }) => { let h; if (phone) h = await ts().touchStart(...p[0]); else { await ms.move(...p[0]); await ms.down(); }
    for (let i = 1; i < p.length; i++) { phone ? await h.move(...p[i]) : await ms.move(...p[i]); await sleep(step); if (shotAt === i) await g.screenshot({ path: path.join(dir, (name || 'drag') + '.png') }); }
    phone ? await h.end() : await ms.up(); },
  circle: async ({ x, y, r = 45, turns = 1.2, seconds = 3 }) => { const n = Math.round(seconds * 30), p = []; for (let i = 0; i <= n; i++) { const a = i / n * turns * Math.PI * 2; p.push([x + Math.cos(a) * r, y + Math.sin(a) * r]); } await C.drag({ path: p, step: 30 }); },
  wheel: async ({ x, y, dy }) => { await ms.move(x, y); await ms.wheel({ deltaY: dy }); },
  hover: async ({ x, y }) => ms.move(x, y),
  type: async ({ text }) => g.keyboard.type(text), key: async ({ key }) => g.keyboard.press(key),
  wait: async ({ ms: t }) => sleep(Math.min(t, 60000)),
  shot: async ({ name }) => { const f = path.join(dir, name + '.png'); await g.screenshot({ path: f }); return f; },
  // 连拍 n 张拼不了图，逐张存
  burst: async ({ name, n = 6, every = 400 }) => { const o = []; for (let i = 0; i < n; i++) { const f = path.join(dir, `${name}_${i}.png`); await g.screenshot({ path: f }); o.push(f); await sleep(every); } return o; },
  clipboard: async () => g.evaluate(() => navigator.clipboard.readText()), url: async () => g.url(), errors: async () => errs.splice(0),
};
http.createServer((q, s) => { let d = ''; q.on('data', (c) => d += c); q.on('end', async () => { try { const list = JSON.parse(d); const out = []; for (const c of [].concat(list)) out.push(await C[c.do](c) ?? 'ok'); s.end(JSON.stringify(out)); } catch (e) { s.end('ERR ' + e.message); } }); }).listen(+port, '127.0.0.1', () => console.log('ready', port));
