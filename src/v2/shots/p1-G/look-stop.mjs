// 核对：第 2 圈中途按住钥匙停下（没有 song:end），look 的夜色会不会回到第 1 圈（lap 0）
import puppeteer from 'puppeteer-core';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new', args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 800 });
await page.evaluateOnNewDocument(() => { try { localStorage.clear(); } catch (e) { /* */ } });
await page.goto('http://127.0.0.1:5210/v2.html?capture=1', { waitUntil: 'load' });
await page.waitForFunction('window.__v2 && window.__v2.ready === true', { timeout: 120000 });
await sleep(1200);
const k = await page.evaluate(() => window.__v2.keyScreen());
await page.mouse.click(k.x, k.y); await page.mouse.move(5, 5);
for (let i = 0; i < 400; i++) { const s = await page.evaluate(() => { const m = window.__v2.music, sg = m && m.song; return sg ? (m.pos() - sg.lapStart) / 32 : -1; }); if (s >= 1.5) break; await sleep(100); }
const before = await page.evaluate(() => ({ lap: window.__v2.ctx.look.night.lap, pos: window.__v2.music.pos(), lapStart: window.__v2.music.song.lapStart }));
await page.mouse.move(k.x, k.y); await page.mouse.down(); await sleep(600); await page.mouse.up(); await page.mouse.move(5, 5);
const trace = [];
for (let i = 0; i < 40; i++) { trace.push(await page.evaluate(() => { const v = window.__v2, n = v.ctx.look.night; return `${v.music.state}/${n.lap}`; })); await sleep(250); }
console.log(JSON.stringify({ before, app: await page.evaluate(() => window.__v2.appState), trace: trace.join(' ') }));
await browser.close();
