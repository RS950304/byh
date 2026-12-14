// 站点图：public/og.jpg（1200×630，用封面的取景与排字，写片名）、favicon-32.png、icon-180.png。改了片名、封面或 favicon.svg 之后重跑。
// 用法：node tools/og.mjs （需要 dev 服务在 127.0.0.1:5210）
import fs from 'node:fs';
import puppeteer from 'puppeteer-core';
import { TITLE, SUB } from '../src/app/brand.js';
const b = await puppeteer.launch({ executablePath: process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new', args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-webgl'], protocolTimeout: 300000 });
const page = await b.newPage();
await page.setViewport({ width: 1200, height: 630, deviceScaleFactor: 1 });
await page.evaluateOnNewDocument(() => { window.WebSocket = class { addEventListener() {} removeEventListener() {} send() {} close() {} }; });
await page.goto('http://127.0.0.1:5210/index.html?quality=high&edit=1', { waitUntil: 'load' });
await page.waitForFunction('window.__mb && window.__mb.ready && window.__gift', { timeout: 120000 });
await new Promise((r) => setTimeout(r, 1500));
const url = await page.evaluate(async (title, sub) => {
  const [{ createBridge }, { createDirector }, { coverAim, paintCover }, { readyBox }] = await Promise.all(['/src/gift/app-bridge.js', '/src/gift/director.js', '/src/gift/cover.js', '/src/core/presets.js'].map((u) => import(u)));
  const bridge = createBridge(window.__mb.app), director = createDirector(window.__mb.world);
  const box = readyBox('christmas-eve'), info = { title };
  bridge.loadBox(box);
  // 1920×1008 出图再缩：与横封面同一套字号
  const cv = bridge.snapshot(1920, 1008, box, coverAim({ director, world: bridge.world, ratio: '16:9' }, info));
  paintCover(cv, { to: '', text: sub, from: '' }, '16:9', info);
  const o = document.createElement('canvas'); o.width = 1200; o.height = 630;
  const g = o.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(cv, 0, 0, 1200, 630);
  return o.toDataURL('image/jpeg', 0.86);
}, TITLE, SUB);
fs.writeFileSync('public/og.jpg', Buffer.from(url.split(',')[1], 'base64'));
const svg = fs.readFileSync('public/favicon.svg', 'utf8');
for (const [name, s] of [['favicon-32', 32], ['icon-180', 180]]) {
  const p = await b.newPage();
  await p.setViewport({ width: s, height: s, deviceScaleFactor: 1 });
  // 桌面图标系统自己切圆角，底铺满
  await p.setContent(`<style>html,body{margin:0;background:${s > 100 ? '#1B2B4C' : 'transparent'}}svg{display:block;width:${s}px;height:${s}px}</style>${svg}`);
  await p.screenshot({ path: `public/${name}.png`, omitBackground: s < 100 });
  await p.close();
}
await b.close();
console.log('og.jpg', fs.statSync('public/og.jpg').size, '字节');
