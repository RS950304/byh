// 找坏点：把场景画进半精度多重采样缓冲（桌面高档的后期就是这样画的），扫非数、负值、超亮，并按物体归因。
// 用法：node tools/nan-scan.mjs [现成盒子] [机位] [帧数] [天气]   环境变量 BASE 指定服务地址
import puppeteer from 'puppeteer-core';
const [preset = 'christmas-eve', shot = 'close', n = '6', theme = '-1'] = process.argv.slice(2);
const BASE = process.env.BASE || 'http://127.0.0.1:5210';
const browser = await puppeteer.launch({ executablePath: process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new', args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--no-proxy-server'], protocolTimeout: 300000 });
const page = await browser.newPage();
await page.setViewport({ width: 1600, height: 900, deviceScaleFactor: 1 });
await page.evaluateOnNewDocument(() => { window.WebSocket = class { addEventListener() {} removeEventListener() {} send() {} close() {} }; });
page.on('pageerror', (e) => console.log('pageerror', e.message));
await page.goto(`${BASE}/index.html?capture=1&quality=high&preset=${preset}`, { waitUntil: 'load' });
await page.waitForFunction('window.__mb && window.__mb.ready === true', { timeout: 60000 });
const r = await page.evaluate((shot, n, theme) => {
  const mb = window.__mb, w = mb.world;
  mb.app.setMode('make'); mb.app.setUiVisible(false);
  if (theme >= 0 && w.setTheme) w.setTheme(theme, { animate: false });
  mb.setShot(shot);
  const rt = w.post.composer.renderTarget1.clone();
  const W = rt.width, H = rt.height, buf = new Uint16Array(W * H * 4), R = w.renderer;
  const h2f = (h) => { const s = h & 0x8000 ? -1 : 1, e = (h >> 10) & 31, f = h & 1023; return e === 0 ? s * f * 2 ** -24 : e === 31 ? (f ? NaN : s * Infinity) : s * 2 ** (e - 15) * (1 + f / 1024); };
  // 半精度位型直接判：符号位且非零 → 负；指数全 1 → 非数或无穷；大于 4.0 (0x4400) → 超亮
  const badBits = (h) => ((h & 0x8000) && (h & 0x7fff) > 0x1400) || (h & 0x7fff) >= 0x4400;
  const scan = () => {
    R.setRenderTarget(rt); R.clear(); R.render(w.scene, w.camera); R.setRenderTarget(null);
    R.readRenderTargetPixels(rt, 0, 0, W, H, buf);
    const bad = [];
    for (let i = 0; i < buf.length; i += 4) if (badBits(buf[i]) || badBits(buf[i + 1]) || badBits(buf[i + 2])) bad.push([(i / 4) % W, H - 1 - Math.floor(i / 4 / W), [buf[i], buf[i + 1], buf[i + 2]].map((x) => String(Math.round(h2f(x) * 1000) / 1000))]);
    return bad;
  };
  let total = 0, kinds = { neg: 0, nan: 0, hot: 0 }, sample = null;
  for (let k = 0; k < n; k++) {
    mb.setTime(2 + k * 0.61); mb.grab();
    const b = scan(); total += b.length;
    for (const x of b) { const v = x[2].map(Number); if (v.some((q) => Number.isNaN(q))) kinds.nan++; else if (v.some((q) => q < 0)) kinds.neg++; else kinds.hot++; }
    const weird = b.filter((x) => x[2].some((q) => !(Number(q) >= 0)));
    if (weird.length && (!sample || weird.length > sample.n)) sample = { k, n: weird.length, b: weird.slice(0, 6) };
  }
  const out = [];
  if (sample) {
    mb.setTime(2 + sample.k * 0.61); mb.grab();
    const meshes = []; w.scene.traverseVisible((o) => { if ((o.isMesh || o.isPoints || o.isSprite) && o.material) meshes.push(o); });
    const cnt = () => scan().filter((x) => x[2].some((q) => !(Number(q) >= 0))).length;
    const base = cnt();
    for (const m of meshes) { m.visible = false; const c = cnt(); m.visible = true; if (c < base) { let nm = m.name, p = m; while (!nm && p.parent) { p = p.parent; nm = p.name; } out.push([nm, m.type, base - c]); } }
    out.sort((a, b) => b[2] - a[2]);
  }
  return { frames: n, total, kinds, sample, culprit: out.slice(0, 6) };
}, shot, +n, +theme);
console.log(preset, shot, theme, JSON.stringify(r));
await browser.close();
