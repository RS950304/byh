// 地表与天气的截图与自检。用法：
//   node tools/theme-shots.mjs <输出目录> [--q low,high] [--themes -1,0,1,2,3] [--preset auto|id] [--shots wide] [--t 3] [--black 1]
// themes=-1 表示不调 setTheme（看改动前的样子）；preset=auto 用与主题对应的现成盒子。输出 <主题>_<档>_<机位>.jpg
import fs from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer-core';
const args = process.argv.slice(2), out = args[0];
const opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
const PRESETS = ['christmas-eve', 'thaw', 'one-star', 'spring'];
const qs = opt('q', 'low,high').split(','), themes = opt('themes', '0,1,2,3').split(',').map(Number);
const shots = opt('shots', 'wide').split(','), T = opt('t', '3').split(',').map(Number), preset = opt('preset', 'auto');
const size = opt('size', '');
fs.mkdirSync(out, { recursive: true });
const browser = await puppeteer.launch({
  executablePath: process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new',
  args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-webgl', '--no-proxy-server', '--autoplay-policy=no-user-gesture-required'], protocolTimeout: 600000,
});
for (const q of qs) {
  let [W, H, dpr] = q === 'low' ? [390, 844, 1.5] : [1600, 900, 1];
  if (size) [W, H] = size.split('x').map(Number);
  const page = await browser.newPage();
  await page.setViewport({ width: W, height: H, deviceScaleFactor: dpr });
  page.on('pageerror', (e) => console.log('pageerror', e.stack));
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warn') console.log(m.type(), m.text().slice(0, 400)); });
  await page.evaluateOnNewDocument(() => { window.WebSocket = class { addEventListener() {} removeEventListener() {} send() {} close() {} }; });
  for (const th of themes) {
    const id = preset === 'auto' ? PRESETS[Math.max(0, th)] : preset;
    await page.goto(`http://127.0.0.1:5210/index.html?capture=1&quality=${q}${id === 'none' ? '' : `&preset=${id}`}`, { waitUntil: 'load' });
    await page.waitForFunction('window.__mb && window.__mb.ready === true', { timeout: 40000 });
    const info = await page.evaluate((th) => {
      const mb = window.__mb, r = {};
      mb.app.setMode('make'); mb.app.setUiVisible(false);
      for (const o of mb.world.box.lid.children) if (![mb.world.box.lidShell, mb.world.box.lidSky].includes(o) && o.name !== 'lidStars') o.visible = false;      // 礼物流程另贴的星与云（src/gift/night.js）不算在内
      if (th >= 0 && mb.world.setTheme) {
        const t0 = performance.now(); mb.world.setTheme(th, { animate: false }); r.themeMs = +(performance.now() - t0).toFixed(1);
        mb.load(mb.getBox());           // 重新落位，让水洼按新雪面抬高
      }
      return r;
    }, th);
    for (const s of shots) for (const t of T) {
      const r = await page.evaluate((s, t, scan) => {
        const mb = window.__mb; mb.setShot(s); mb.setTime(t);
        const img = mb.grab(), o = { img };
        if (scan) {
          const e = mb.world.renderer.domElement, c = document.createElement('canvas'); c.width = e.width; c.height = e.height;
          const g = c.getContext('2d'); o.black = [];
          for (let k = 0; k < scan; k++) {
            mb.setTime(t + k * 0.37); mb.grab(); g.drawImage(e, 0, 0);
            const d = g.getImageData(0, 0, c.width, c.height).data;
            for (let i = 0; i < d.length; i += 4) if (d[i] + d[i + 1] + d[i + 2] < 12) o.black.push([k, (i / 4) % c.width, Math.floor(i / 4 / c.width)]);
          }
        }
        return o;
      }, s, t, +opt('black', 0));
      const name = `${th < 0 ? 'base' : th}_${q}_${s}${T.length > 1 ? '_t' + t : ''}`;
      fs.writeFileSync(path.join(out, name + '.jpg'), Buffer.from(r.img.split(',')[1], 'base64'));
      if (r.black) console.log(name, 'black', r.black.length, JSON.stringify(r.black.slice(0, 12)));
    }
    const st = await page.evaluate(() => { const s = window.__mb.stats(); return { calls: s.calls, triangles: s.triangles, blades: s.blades, snow: s.snowCoverage, frameMs: s.frameMs, items: s.items }; });
    console.log(id, q, JSON.stringify({ ...info, ...st }));
  }
  await page.close();
}
await browser.close();
