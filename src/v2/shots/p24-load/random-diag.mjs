// [p24·加载] 「画面不变」的逐像素证明：同一组确定性画面（时间冻结、随机数同种子、帧手动推进），在改前 / 改后两份生产包上各渲一遍，逐像素比。
//   由 p2-load/pixel-diff.mjs 改来：场景换成这一轮要证的（做礼物默认画面、手机默认画面、示范两课、收礼首屏 / 拆信读完、精装关）。
//   node src/v2/shots/p24-load/pixel-diff.mjs <A url> <B url> [输出目录] [--only 名字]
//   先 A 对 A 跑一遍量噪声底（应为 0）。收礼场景用本目录的 link.txt（没有就用 p23-load-fable/link.txt）。
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const LINK = fs.readFileSync(fs.existsSync(path.join(HERE, 'link.txt')) ? path.join(HERE, 'link.txt') : path.join(HERE, '../p23-load-fable/link.txt'), 'utf8').trim();
import puppeteer from 'puppeteer-core';

const args = process.argv.slice(2);
const [UA, UB] = args;
const out = args[2] && !args[2].startsWith('--') ? args[2] : 'src/v2/shots/p24-load/pixdiff';
const only = args.includes('--only') ? args[args.indexOf('--only') + 1] : null;
fs.mkdirSync(out, { recursive: true });

const FREEZE = () => {
  try { localStorage.clear(); localStorage.setItem('musicbox.v2.onboard', JSON.stringify({ done: true, howto: true, invite: 9 })); } catch (e) { /* */ }
  window.WebSocket = class { addEventListener() {} removeEventListener() {} send() {} close() {} };
  let s = 0x2f6b3a1d;
  Math.random = () => { s |= 0; s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  let T = 1000;
  performance.now = () => T;
  const D0 = 1767225600000; Date.now = () => D0 + T;   // 固定的「现在」（午夜钟等不会因真实时间不同而触发）
  const q = [];
  window.requestAnimationFrame = (cb) => { q.push(cb); return q.length; };
  window.cancelAnimationFrame = () => {};
  window.__rafN = () => q.length;
  window.__step = (n = 1) => { for (let i = 0; i < n; i++) { T += 1000 / 60; const cbs = q.splice(0); for (const cb of cbs) { try { cb(T); } catch (e) { console.error(e); } } } return T; };
};


const step = (page, n) => page.evaluate((n) => window.__step(n), n);
async function run(url) {
  const browser = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new', userDataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'mbpx-')), args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-webgl', '--window-size=1280,800'], protocolTimeout: 600000 });
  const page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 800 });
  await page.evaluateOnNewDocument(FREEZE);
  await page.evaluateOnNewDocument(() => { const r0 = Math.random; window.__rc = []; Math.random = function () { const st = (new Error().stack || '').split('\n').slice(2, 4).map((l) => l.trim().replace(/\(.*\/(assets\/)?/, '(').slice(0, 70)).join(' < '); if (!/three-/.test(st.split(' < ')[0])) window.__rc.push(st); return r0(); }; });
  await page.goto(`${url}?capture=1`, { waitUntil: 'load' });
  let revStepped = false;
  for (let i = 0; i < 2400; i++) {
    const st = await page.evaluate(() => { const m = (window.__boot && window.__boot.marks) || {}; return { ready: !!(window.__v2 && window.__v2.ready), rev: m.reveal != null }; });
    if (st.ready) break;
    if (st.rev && !revStepped) { await step(page, 2); revStepped = true; }
    await new Promise((r) => setTimeout(r, 100));
  }
  await step(page, 5);
  let last = -1;
  for (let i = 0; i < 80; i++) { await new Promise((r) => setTimeout(r, 250)); const n = await page.evaluate(() => window.__v2.ctx.renderer.info.programs.length); if (n === last && i > 8) break; last = n; }
  await step(page, 90);
  const r = await page.evaluate(() => ({ rc: window.__rc, act: window.__v2.companion.act, cue: window.__v2.companion.cue }));
  await browser.close();
  return r;
}
const a = await run(UA), b = await run(UB);
console.log('A calls', a.rc.length, 'act', a.act, '| B calls', b.rc.length, 'act', b.act);
for (let i = 0; i < Math.max(a.rc.length, b.rc.length); i++) console.log(i, 'A:', (a.rc[i] || '').slice(0, 90), '| B:', (b.rc[i] || '').slice(0, 90));
let k = 0; while (k < Math.min(a.rc.length, b.rc.length) && a.rc[k].replace(/-[\w]{8}\.js/g, '') === b.rc[k].replace(/-[\w]{8}\.js/g, '')) k++;
console.log('first divergence at', k);
for (let i = Math.max(0, k - 3); i < k + 8; i++) console.log(i, 'A:', a.rc[i], '\n   B:', b.rc[i]);
