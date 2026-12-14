// 复现：放第一首 → 点「停下」 → 再点播放 / 钥匙没反应
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import puppeteer from 'puppeteer-core';
const url = process.argv[2] || 'http://127.0.0.1:5210/v2.html';
const b = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new', userDataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'mbstop-')),
  args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-webgl', '--autoplay-policy=no-user-gesture-required'] });
const p = await b.newPage(); await p.setViewport({ width: 1440, height: 900 });
p.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') console.log('[console]', m.type(), m.text().slice(0, 300)); });
p.on('pageerror', (e) => console.log('[pageerror]', e.message));
await p.goto(url, { waitUntil: 'domcontentloaded' });
await p.waitForFunction('window.__v2 && window.__v2.ready && window.__boot.marks.revealed', { timeout: 120000, polling: 200 });
await new Promise((r) => setTimeout(r, 1500));
const st = () => p.evaluate(() => { const v = window.__v2; return { music: v.music ? v.music.state : 'none', app: v.appState, mode: v.mode, btn: document.getElementById('playbtn').className, welcome: !!(v.welcome && v.welcome.el && v.welcome.el.classList.contains('on')) }; });
console.log('start', await st());
// 关欢迎卡（第一次来）
await p.evaluate(() => { const v = window.__v2; if (v.welcome && v.welcome.el.classList.contains('on')) v.welcome.close(); });
const W = (ms) => new Promise((r) => setTimeout(r, ms));
const clickPlay = () => p.click('#playbtn');
await clickPlay(); for (let i = 0; i < 6; i++) { await W(1000); console.log('after play', i, await st()); }
await clickPlay(); await W(500); console.log('after stop 0.5s', await st());
await clickPlay(); for (let i = 0; i < 4; i++) { await W(1000); console.log('replay', i, await st()); }
// 钥匙
await clickPlay(); await W(500); console.log('stop2 0.5s', await st());
const k = await p.evaluate(() => window.__v2.keyScreen && window.__v2.keyScreen());
console.log('key at', k);
if (k) { await p.mouse.click(k.x, k.y); for (let i = 0; i < 4; i++) { await W(1000); console.log('key', i, await st()); } }
await b.close();
