// 拆礼物测量的「背景」：不放歌、礼物不开，把盒子转到礼物过线前后同样的拍位置，量同一个裁切框里的暖亮像素（shoot-v2 新手 D 段的口径）
import puppeteer from 'puppeteer-core';
const url = process.argv[2];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new', args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--window-size=1920,1080'] });
const page = await browser.newPage();
await page.setViewport({ width: 1920, height: 1080 });
await page.evaluateOnNewDocument(() => { try { localStorage.clear(); } catch (e) { /* */ } });
await page.goto(url, { waitUntil: 'load' });
await page.waitForFunction('window.__v2 && window.__v2.ready === true', { timeout: 120000 });
await sleep(2500);
const gid = await page.evaluate(() => window.__v2.props.find((p) => p.type === 'gift').id);
const step = await page.evaluate((id) => window.__v2.props.find((p) => p.id === id).step, gid);
const rows = [];
for (let d = -3; d <= 6.01; d += 0.5) {            // d = 过线后几拍（负 = 还没到线）
  const info = await page.evaluate(([id, pos]) => { const v = window.__v2; v.spinTo(pos); const p = v.props.find((q) => q.id === id), s = v.worldScreen(p.x, p.g.position.y + 0.5, p.z);
    const lamps = v.props.filter((q) => q.type === 'lamp').map((q) => v.worldScreen(q.x, q.g.position.y + (q.g.userData.lightY || 2), q.z)); return { x: s.x, y: s.y, lamps }; }, [gid, step + 32 + d]);
  await sleep(120);
  await page.evaluate(([id, pos]) => window.__v2.spinTo(pos), [gid, step + 32 + d]);
  const clip = { x: Math.round(info.x - 60), y: Math.round(info.y - 80), width: 145, height: 125 };
  const b64 = await page.screenshot({ type: 'png', clip, encoding: 'base64' });
  const warm = await page.evaluate(async (f) => { const img = new Image(); img.src = 'data:image/png;base64,' + f.b64; await img.decode(); const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const g = c.getContext('2d'); g.drawImage(img, 0, 0);
    const dd = g.getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 0; i < dd.length; i += 4) { const px = (i / 4) % c.width + f.clip.x, py = Math.floor(i / 4 / c.width) + f.clip.y; if (f.lamps.some((l) => (px - l.x) ** 2 + (py - l.y) ** 2 < 1600)) continue; const L = (dd[i] * 3 + dd[i + 1] * 6 + dd[i + 2]) / 10; if (L > 215 && dd[i] - dd[i + 2] > 40) n++; } return n; }, { b64, clip, lamps: info.lamps });
  rows.push(`${d}:${warm}`);
}
console.log(process.argv[3], rows.join(' '));
await browser.close();
