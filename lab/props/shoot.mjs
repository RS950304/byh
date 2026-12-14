// 立件验收截图（任务二）。需要 dev 服务在 127.0.0.1:5210。
//   node lab/props/shoot.mjs <输出目录> [--scene 1] [--close 1] [--sil 1] [--perf 1]
//   --scene  在 brush.html 示范场景里拍：全景 wide + 机位 prop_lamp / prop_snowman（相机参数在下面 PROP_SHOTS，不改 camera.js）
//   --close  特写页 lab/props/closeup.html：lamp / snowman 近景、转台四向
//   --sil    特写页的 24 像素剪影检查（黑剪影，高 24px，再最近邻放大 8 倍便于看）
//   --perf   特写页每件的绘制调用 / 三角面
//   --cmp    笔触前后对比：已有冷杉、苔石（cmp_brush_tree / cmp_brush_stone）
import fs from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

const args = process.argv.slice(2);
const out = args[0];
if (!out) { console.error('缺少输出目录'); process.exit(1); }
const opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? (args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : '1') : d; };
const all = !['scene', 'close', 'sil', 'perf', 'cmp'].some((k) => args.includes('--' + k));
const doScene = all || opt('scene', '0') === '1', doClose = all || opt('close', '0') === '1', doSil = all || opt('sil', '0') === '1', doPerf = all || opt('perf', '0') === '1', doCmp = all || opt('cmp', '0') === '1';
fs.mkdirSync(out, { recursive: true });

// 示范场景里的立件机位（灯在 (2.15, 3.35)，雪人在 (3.7, -0.5)，见 demo.js）
export const PROP_SHOTS = {
  prop_lamp: { az: 0.55, pol: 1.22, dist: 5.6, target: [2.15, 1.15, 3.35] },
  prop_snowman: { az: 0.3, pol: 1.2, dist: 6.5, target: [3.7, 0.85, -0.5] },
  // 与参考 4K 裁片同尺度（立件约 500–700 像素高），给并排对比用
  prop_lamp_ref: { az: 0.55, pol: 1.15, dist: 8.0, target: [2.15, 1.2, 3.35] },
  prop_snowman_ref: { az: 0.3, pol: 1.15, dist: 7.2, target: [3.7, 0.8, -0.5] },
  prop_both: { az: 0.42, pol: 1.12, dist: 10.5, target: [2.9, 0.9, 1.3] },
};

const browser = await puppeteer.launch({
  executablePath: process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: 'new',
  args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-webgl', '--enable-gpu-rasterization', '--window-size=1920,1080'],
  protocolTimeout: 300000,
});
const errs = [];
async function open(url, ready) {
  const page = await browser.newPage();
  await page.setViewport({ width: 1920, height: 1080, deviceScaleFactor: 1 });
  page.on('pageerror', (e) => errs.push('pageerror ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errs.push(m.type() + ' ' + m.text().slice(0, 400)); });
  await page.evaluateOnNewDocument(() => { window.WebSocket = class { addEventListener() {} removeEventListener() {} send() {} close() {} }; });
  await page.goto(url, { waitUntil: 'load' });
  await page.waitForFunction(ready, { timeout: 120000 });
  return page;
}
const frames = (page, n) => page.evaluate((n) => new Promise((r) => { let k = 0; const f = () => (++k >= n ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n);
const save = (name, dataUrl) => fs.writeFileSync(path.join(out, name), Buffer.from(dataUrl.split(',')[1], 'base64'));

if (doScene) {
  const page = await open('http://127.0.0.1:5210/lab/brush.html?capture=1', 'window.__lab && window.__lab.ready === true');
  await page.addStyleTag({ content: '#ui,#hint{display:none!important}' });
  await frames(page, 20);
  await page.evaluate(() => window.__lab.setShot('wide'));
  await frames(page, 8);
  await page.screenshot({ path: path.join(out, 'scene_wide.jpg'), type: 'jpeg', quality: 92 });
  for (const [name, s] of Object.entries(PROP_SHOTS)) {
    await page.evaluate((s) => {
      const L = window.__lab;
      L.rig.shot = 'prop';
      for (const c of [L.rig.cam, L.rig.goal]) { c.az = s.az; c.pol = s.pol; c.dist = s.dist; c.target.set(...s.target); }
      L.rig.apply();
    }, s);
    await frames(page, 8);
    await page.screenshot({ path: path.join(out, `scene_${name}.jpg`), type: 'jpeg', quality: 92 });
  }
  console.log('scene stats', JSON.stringify(await page.evaluate(() => window.__lab.stats())));
  await page.close();
}

if (doClose || doSil || doPerf || doCmp) {
  const page = await open('http://127.0.0.1:5210/lab/props/closeup.html?capture=1', 'window.__props && window.__props.ready === true');
  await frames(page, 10);
  if (doClose) {
    for (const v of ['lamp', 'snowman', 'pair']) {
      await page.evaluate((v) => window.__props.setView(v, 0), v);
      await frames(page, 6);
      save(`close_${v}.jpg`, await page.evaluate(() => window.__props.grab()));
    }
    for (const v of ['lamp', 'snowman']) for (let a = 1; a < 4; a++) {
      await page.evaluate((v, a) => window.__props.setView(v, a * Math.PI / 2), v, a);
      await frames(page, 4);
      save(`turn_${v}_${a * 90}.jpg`, await page.evaluate(() => window.__props.grab()));
    }
  }
  if (doSil) {
    for (const v of ['lamp', 'snowman']) for (const a of [0, 1]) {
      save(`sil_${v}_${a}.png`, await page.evaluate((v, a) => window.__props.silhouette(v, a * Math.PI / 2, 24, 8), v, a));
    }
  }
  if (doPerf) console.log('perf', JSON.stringify(await page.evaluate(() => window.__props.perf())));
  if (doCmp) for (const k of ['tree', 'stone']) {   // 笔触前后对比：树 左现状/右加笔触；苔石 现状/接色阶/接色阶+笔触
    await page.evaluate((k) => window.__props.setCompare(k), k);
    await frames(page, 6);
    save(`cmp_brush_${k}.jpg`, await page.evaluate(() => window.__props.grab()));
  }
  await page.close();
}
if (errs.length) console.log('errors', JSON.stringify(errs.slice(0, 20), null, 1));
await browser.close();
