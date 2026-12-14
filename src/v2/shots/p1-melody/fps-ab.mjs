// [melody] 播放帧率 A/B：旋律版（song 跟推荐）vs ?song=0（老的生成式），同一台机器先后各跑两次。node src/v2/shots/p1-melody/fps-ab.mjs
import puppeteer from 'puppeteer-core';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new', args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-webgl', '--autoplay-policy=no-user-gesture-required', '--window-size=1920,1080'] });
async function run(q) {
  const p = await b.newPage(); await p.setViewport({ width: 1920, height: 1080 });
  await p.evaluateOnNewDocument(() => { try { localStorage.clear(); } catch (e) { /* */ } window.WebSocket = class { addEventListener() {} removeEventListener() {} send() {} close() {} }; });   // 关掉 Vite 热更新：别的线改文件时页面不重载
  await p.goto(`http://127.0.0.1:5210/v2.html?capture&ff=-invite,-howto${q}`, { waitUntil: 'load' });
  await p.waitForFunction(() => window.__v2 && window.__v2.ready, { timeout: 120000 });
  await sleep(2500);
  await p.evaluate(() => __v2.autoWind()); await sleep(3000);
  const r = await p.evaluate(async () => { let n = 0; const t0 = performance.now(); while (performance.now() - t0 < 4000) { await new Promise((r) => requestAnimationFrame(r)); n++; } return { fps: +(n / ((performance.now() - t0) / 1000)).toFixed(1), song: __v2.buildScore().song, state: __v2.music.state }; });
  await p.close(); return r;
}
for (const q of ['', '&song=0', '', '&song=0']) console.log(q || 'melody', JSON.stringify(await run(q)));
await b.close();
