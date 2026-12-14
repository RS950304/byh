// 加载过程截图：做 / 收 × 桌面 / 手机，每隔一段截一张，直到揭开完成；再截两种退路（没有 WebGL 2、启动出错）和 iPhone 静音提示。
//   node src/v2/shots/p2-load/shoot-load.mjs [输出目录=src/v2/shots/p2-load]
// 截图用 CDP 的 screencast 帧（不拖慢页面）；每组拼一张联系表 sheet_*.jpg（python tools/sheet.py 不依赖，这里直接存单帧）。
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import puppeteer from 'puppeteer-core';
const out = process.argv[2] || 'src/v2/shots/p2-load';
fs.mkdirSync(out, { recursive: true });
const link = '#' + fs.readFileSync('src/v2/shots/p2-load/link.txt', 'utf8').trim();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const report = {};
async function run(name, { phone = false, hash = '', pre = null, waitReady = true, extra = '' }) {
  const W = phone ? 390 : 1440, H = phone ? 844 : 900;
  const browser = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new', userDataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'mbshot-')),
    args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-webgl', '--autoplay-policy=no-user-gesture-required', `--window-size=${W},${H}`], protocolTimeout: 300000 });
  const page = await browser.newPage();
  await page.setViewport({ width: W, height: H, deviceScaleFactor: phone ? 2 : 1, isMobile: phone, hasTouch: phone });
  const errs = []; page.on('pageerror', (e) => errs.push(e.message));
  await page.evaluateOnNewDocument((pre) => { try { localStorage.clear(); localStorage.setItem('musicbox.v2.onboard', JSON.stringify({ done: true, howto: true, invite: 9 })); } catch (e) {} if (pre) (0, eval)(pre); }, pre);
  const cdp = await page.createCDPSession();
  const frames = [];
  cdp.on('Page.screencastFrame', async (f) => { frames.push({ t: Date.now(), data: f.data }); try { await cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }); } catch (e) {} });
  await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 82, everyNthFrame: 1 });
  const t0 = Date.now();
  await page.goto(`http://127.0.0.1:5210/v2.html?x=1${extra}${hash}`, { waitUntil: 'domcontentloaded' });
  if (waitReady) { try { await page.waitForFunction('window.__v2 && window.__v2.ready === true', { timeout: 280000, polling: 100 }); } catch (e) { errs.push('not ready'); } await sleep(2500); }
  else await sleep(4000);
  await cdp.send('Page.stopScreencast');
  const marks = await page.evaluate(() => (window.__boot ? window.__boot.marks : null));
  const origin = await page.evaluate(() => performance.timeOrigin);
  // 挑帧：加载屏刚出来、阶段变化、揭开中、揭开后
  const pick = [];
  // 时刻（墙钟毫秒）：加载屏刚出来、各阶段、揭开过程每 ~150 ms 一张、揭开后
  const T = (k) => (marks && marks[k] != null ? origin + marks[k] : null);
  const want = [];
  if (frames.length) want.push(frames[0].t);
  if (waitReady && marks) {
    for (const k of ['modules', 'layers', 'sceneBuilt']) if (T(k)) want.push(T(k) + 50);
    if (T('sceneBuilt') && T('compiled')) for (const q of [0.3, 0.7]) want.push(T('sceneBuilt') + (T('compiled') - T('sceneBuilt')) * q);
    if (T('firstFramePainted')) for (let d = -100; d <= 1300; d += 150) want.push(T('firstFramePainted') + d);
  }
  if (frames.length) want.push(frames[frames.length - 1].t);
  for (const tt of want) { let best = null; for (const f of frames) if (!best || Math.abs(f.t - tt) < Math.abs(best.t - tt)) best = f; if (best && !pick.includes(best)) pick.push(best); }
  pick.forEach((f, i) => fs.writeFileSync(path.join(out, `${name}_${String(i).padStart(2, '0')}_${((f.t - t0) / 1000).toFixed(1)}s.jpg`), Buffer.from(f.data, 'base64')));
  report[name] = { frames: frames.length, picked: pick.length, marks, errors: errs };
  console.log(name, frames.length, 'frames', errs.length ? errs : '');
  await browser.close();
}
await run('make_desktop', {});
await run('recv_desktop', { hash: link });
await run('make_phone', { phone: true });
await run('recv_phone', { phone: true, hash: link });
await run('fail_nogl_phone', { phone: true, hash: link, waitReady: false, pre: 'delete window.WebGL2RenderingContext;' });
await run('fail_wechat_nogl_phone', { phone: true, waitReady: false, pre: "delete window.WebGL2RenderingContext; Object.defineProperty(navigator, 'userAgent', { get: () => 'Mozilla/5.0 (iPhone) MicroMessenger/8.0' });" });
await run('fail_ctx_desktop', { waitReady: false, pre: "HTMLCanvasElement.prototype.getContext = function () { return null; };" });
fs.writeFileSync(path.join(out, 'shoot-load.json'), JSON.stringify(report, null, 1));
