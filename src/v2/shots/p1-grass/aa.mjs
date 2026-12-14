// 草叶抗锯齿对照：同一档（默认 A）、同一帧，只切细线抗锯齿（uMinPx 0 = 原来的硬几何 / 1 = 撑到 1 像素 + alphaToCoverage）
//   cd /d/moyu/musicbox && node src/v2/shots/p1-grass/aa.mjs [--ff grassB]
// 产物：aa_<档>_px0_*.png / aa_<档>_px1_*.png（默认全景、近景）；风停、时钟冻住，两张只差这一项
import path from 'node:path';
import puppeteer from 'puppeteer-core';
const args = process.argv.slice(2);
const ff = args.includes('--ff') ? args[args.indexOf('--ff') + 1] : '';
const tier = (ff.includes('grassB') ? 'B' : ff.includes('grassOld') ? 'old' : 'A') + (ff.includes('-luxeGlass') ? '_noglass' : '');
const OUT = 'src/v2/shots/p1-grass';
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new',
  args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-webgl', '--enable-gpu-rasterization', '--window-size=1920,1080'], protocolTimeout: 300000 });
try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1920, height: 1080 });
  await page.evaluateOnNewDocument(() => { try { localStorage.clear(); } catch (e) { /* */ } window.WebSocket = class { addEventListener() {} removeEventListener() {} send() {} close() {} }; });
  await page.goto(`http://127.0.0.1:5210/v2.html?capture=1&q=high${ff ? '&ff=' + ff : ''}`, { waitUntil: 'load' });
  await page.waitForFunction('window.__v2 && window.__v2.ready === true', { timeout: 120000 });
  await page.addStyleTag({ content: '#hint,#toast,.toolbar,#toolbar,#ui{display:none!important}' });
  const frames = (n) => page.evaluate((n) => new Promise((r) => { let k = 0; const f = () => (++k >= n ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n);
  await frames(40);
  await page.evaluate(() => { let g = null; window.__v2.scene.traverse((o) => { if (o.userData?.grass) g = o.userData.grass; }); window.__g = g; g.uniforms.uWindAmp.value = 0; });
  const setCam = (az, pol, dist, t) => page.evaluate(([az, pol, dist, t]) => { const v = window.__v2; for (const c of [v.cam, v.camGoal]) { c.az = az; c.pol = pol; c.dist = dist; c.target.set(...t); } }, [az, pol, dist, t]);
  const c0 = await page.evaluate(() => { const c = window.__v2.cam; return [c.az, c.pol, c.dist, c.target.toArray()]; });
  for (const [name, cam] of [['wide', c0], ['near', [c0[0] - 0.6, 1.3, 10.5, [1.5, 0.4, 2.5]]]]) {
    await setCam(...cam); await frames(60);
    for (const px of [0, 1]) {
      await page.evaluate((px) => { window.__g.uniforms.uMinPx.value = px; }, px);
      await frames(4);
      await page.screenshot({ path: path.join(OUT, `aa_${tier}_px${px}_${name}.png`), type: 'png' });
    }
  }
} finally { await browser.close(); }
console.log('done');
