// p28 拍片模式：确定性逐帧截图的公用件（页面时钟垫片 + 合成层 + 机位 + 截帧）。产品代码一行不动。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';
export const HERE = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(HERE, '../../../..');
export const CLOCK = fs.readFileSync(path.join(HERE, '_clock.js'), 'utf8');
export const OVERLAY = fs.readFileSync(path.join(HERE, '_overlay.js'), 'utf8');
export const W = 540, H = 960, FPS = +(process.env.FPS || 30), DT = 1000 / FPS;
export const BASE = 'http://127.0.0.1:5210/v2.html';
export const QS = 'capture&perf=-cap,-rest,-dyn';
export const CHROME = '#ui, #helpbtn, #toast, #howto, #invite, #sgtip, #sealcta, #dragchip, #placechip, #facechip, #songs, #rz, #sizecard, #recv-now';
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const SEEN_ALL = JSON.stringify(['N1', 'N2', 'N3', 'N4', 'N5', 'N6', 'N10', 'N12', 'N17', 'N18', 'N19', 'N20', 'N21', 'festive', 'aurora', 'eve']);

export async function launch() {
  return puppeteer.launch({
    executablePath: process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: 'new',
    args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-webgl', '--enable-gpu-rasterization', '--autoplay-policy=no-user-gesture-required', `--window-size=${W},${H}`, '--disable-background-timer-throttling', '--disable-renderer-backgrounding'],
    protocolTimeout: 600000,
  });
}
/**
 * 开一段：注入时钟垫片，等页面 ready（还在跟真实时间走），注入合成层。
 * opts.seen = 预写「已发现」（去掉第一次发现慢一倍）；opts.waitReady = false 时不等 __v2（加载屏信封）
 */
export async function openSeg(browser, { url = `${BASE}?${QS}`, seen = false, waitReady = true, store = null, vw = W, vh = H, dpr = 2 } = {}) {
  const page = await browser.newPage();
  await page.setViewport({ width: vw, height: vh, deviceScaleFactor: dpr, isMobile: true, hasTouch: true });   // 有字的镜头用更窄的 CSS 视口 + 更高像素比：界面字相对画面放大，出图仍 ≥ 1080 宽
  const errs = [];
  page.on('pageerror', (e) => errs.push('pageerror ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 300)); });
  page.on('dialog', (d) => d.dismiss());
  await page.evaluateOnNewDocument((seen, SEEN_ALL, store) => {
    try { localStorage.clear(); if (seen) localStorage.setItem('musicbox.v2.seen', SEEN_ALL); if (store) for (const [k, v] of Object.entries(store)) localStorage.setItem(k, v); } catch (e) { /* */ }
    window.WebSocket = class { addEventListener() {} removeEventListener() {} send() {} close() {} };
  }, seen, SEEN_ALL, store);
  await page.evaluateOnNewDocument(CLOCK);
  await page.goto(url, { waitUntil: 'load' });
  if (waitReady) await page.waitForFunction('window.__v2 && window.__v2.ready === true', { timeout: 180000 });
  await page.addScriptTag({ content: OVERLAY });
  const ev = (fn, a) => page.evaluate(fn, a);
  if (waitReady) await ev(() => { const w = window.__v2.welcome; if (w && w.isOpen) w.close(); });
  return { page, ev, errs };
}
export const hide = (page, sel = CHROME) => page.evaluate((s) => window.__film.hide(s), sel);
export const freeze = (page) => page.evaluate(() => window.__clock.freeze());
export const advance = (page, ms = DT) => page.evaluate((ms) => window.__clock.advance(ms), ms);
export const run = (page, ms, step = DT) => page.evaluate(([ms, step]) => window.__clock.run(ms, step), [ms, step]);
/** 盒子坐标机位（cam / camGoal 同时写，不缓动）：{ az, pol, dist, tx, ty, tz }。fov 可选（镜头） */
export const setCam = (page, c) => page.evaluate((c) => {
  const v = window.__v2;
  for (const o of [v.cam, v.camGoal]) { o.az = c.az; o.pol = c.pol; o.dist = c.dist; o.target.set(c.tx, c.ty, c.tz); }
  if (c.fov && v.camera.fov !== c.fov) { v.camera.fov = c.fov; v.camera.updateProjectionMatrix(); }
}, c);
/** 世界坐标（岛）→ 盒子坐标（camGoal 用的那套）：绕 y 转 −α */
export const toBox = (page, x, z) => page.evaluate(([x, z]) => { const a = -window.__v2.alpha; return [x * Math.cos(a) + z * Math.sin(a), -x * Math.sin(a) + z * Math.cos(a)]; }, [x, z]);
export const lerp = (a, b, u) => a + (b - a) * u;
export const ease = (u) => (u <= 0 ? 0 : u >= 1 ? 1 : u * u * (3 - 2 * u));
export const easeOut = (u) => 1 - Math.pow(1 - Math.min(1, Math.max(0, u)), 3);
export function lerpCam(A, B, u) { const o = {}; for (const k of Object.keys(A)) o[k] = typeof A[k] === 'number' ? lerp(A[k], B[k] ?? A[k], u) : A[k]; return o; }
/** 截一帧到 dir/NNNN.jpg（全局帧号） */
export async function grab(page, dir, n) {
  await page.screenshot({ path: path.join(dir, String(n).padStart(4, '0') + '.jpg'), type: 'jpeg', quality: 94, optimizeForSpeed: true });
}
export function frameDir(name) { const d = path.join(ROOT, 'docs/宣传短片/成片/_frames', name); fs.rmSync(d, { recursive: true, force: true }); fs.mkdirSync(d, { recursive: true }); return d; }
