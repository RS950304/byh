// 反应连拍：每条反应在灯下与暗处各拍一条六格（放下最后一样之后的若干时刻），另有连锁甲、乙的八格连拍。
// 用法：node tools/react-shots.mjs <输出目录> [--only N1,N3,jia] [--qs quality=low] [--w 400 --h 280]
// 需要 dev 服务在 127.0.0.1:5210。每个用例存一张 <名字>.jpg：上排灯下，下排暗处（右前方）。
import fs from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

const args = process.argv.slice(2);
const out = args[0];
const opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
const only = opt('only', '').split(',').filter(Boolean);
const W = +opt('w', 400), H = +opt('h', 280);
fs.mkdirSync(out, { recursive: true });
const I = (kind, ring, step) => ({ kind, ring, step });
const T6 = [0.25, 0.55, 0.85, 1.2, 1.7, 2.6];
// base 先摆好的；put 最后放下的；at 镜头对着的格位；play：放完让转盘走（看触发）；known：先做过一次（不放慢）
const CASES = {
  N1: { base: [I('snow', 4, 3)], put: ['lamp', 4, 4], at: [4, 3.4] },
  N1b: { base: [I('snow', 4, 3)], put: ['lamp', 2, 3], at: [3.4, 3] },
  N2: { base: [I('pond', 4, 3)], put: ['snow', 4, 4], at: [4, 3.4] },
  N3: { base: [I('bell', 4, 3)], put: ['pond', 4, 4], at: [4, 3.4] },
  N3s: { base: [I('shroom', 4, 3), I('bell', 4, 2)], put: ['pond', 4, 4], at: [4, 3] },
  N3p: { base: [I('pine', 4, 3)], put: ['pond', 4, 4], at: [4, 3.4] },
  N4: { base: [I('pine', 4, 3)], put: ['snow', 4, 4], at: [4, 3.4] },
  N4b: { base: [I('bell', 4, 3), I('shroom', 6, 4)], put: ['snow', 5, 3], at: [5, 3.4] },
  N5: { base: [I('pine', 4, 3)], put: ['star', 4, 4], at: [4, 3.4] },
  N5b: { base: [I('bell', 4, 3), I('shroom', 2, 3)], put: ['star', 3, 3], at: [3, 3] },
  N6: { base: [I('shroom', 4, 3)], put: ['lamp', 4, 4], at: [4, 3.4] },
  N6s: { base: [I('bell', 4, 3), I('stone', 4, 4)], put: ['lamp', 4, 5], at: [4, 3.8] },
  N7: { base: [I('stone', 4, 3)], put: ['lamp', 4, 4], at: [4, 3.4] },
  N8: { base: [I('pond', 4, 3), I('snow', 3, 2)], put: ['star', 4, 4], at: [4, 3.2] },
  N9: { base: [I('bell', 4, 3)], put: ['mill', 4, 4], at: [4, 3.4], play: true, times: [0.65, 0.8, 0.95, 1.15, 1.4, 1.7], dist: 7 },
  N10: { base: [I('gift', 4, 3)], put: ['star', 4, 4], at: [4, 3.4] },
  N10s: { base: [I('gift', 4, 3)], put: ['stone', 4, 4], at: [4, 3.4] },
  N11: { base: [I('pond', 4, 3)], put: ['stone', 4, 4], at: [4, 3.4] },
  N11b: { base: [I('pond', 4, 3)], put: ['stone', 4, 2], at: [4, 2.6] },
  N12: { base: [I('pond', 4, 3)], put: ['star', 4, 4], at: [4, 3.4] },
  jia: { base: [I('stone', 4, 1), I('stone', 4, 2), I('snow', 4, 3), I('bell', 4, 4)], put: ['lamp', 4, 0], at: [4, 2], known: true, dist: 8.5, times: [0.08, 0.23, 0.38, 0.53, 0.68, 0.83, 1.1, 1.8] },
  yi: { base: [I('pond', 5, 9), I('pine', 5, 10), I('pine', 5, 11), I('star', 5, 8)], put: ['snow', 3, 9], at: [4.6, 9.5], known: true, dist: 8.5, times: [0.08, 0.23, 0.38, 0.53, 0.68, 0.83, 1.1, 1.8] },
  jiaOut: { base: [I('lamp', 4, 0), I('stone', 4, 1), I('stone', 4, 2), I('snow', 4, 3), I('bell', 4, 4)], cut: [4, 0], at: [4, 2], known: true, dist: 8.5, times: [0.08, 0.23, 0.38, 0.53, 0.68, 0.83, 1.1, 1.8] },
};

const browser = await puppeteer.launch({
  executablePath: process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new',
  args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-webgl', '--autoplay-policy=no-user-gesture-required'], protocolTimeout: 300000,
});
const page = await browser.newPage();
await page.setViewport({ width: W, height: H, deviceScaleFactor: 1 });
const errs = [];
page.on('pageerror', (e) => errs.push('pageerror ' + e.message));
page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 300)); });
await page.evaluateOnNewDocument(() => { window.WebSocket = class { addEventListener() {} removeEventListener() {} send() {} close() {} }; });
const url = `http://127.0.0.1:5210/index.html?capture=1&quality=high&preset=thaw${opt('qs', '') ? '&' + opt('qs', '') : ''}`;
await page.goto(url, { waitUntil: 'load' });
await page.waitForFunction('window.__mb && window.__mb.ready === true', { timeout: 120000 });
for (const [name, c] of Object.entries(CASES)) {
  if (only.length && !only.includes(name)) continue;
  const data = await page.evaluate(async (c, W, H, T6) => {
    const mb = window.__mb;
    mb.app.setMode('make'); mb.app.setUiVisible(false);
    const times = c.times || T6;
    const sheet = document.createElement('canvas');
    sheet.width = W * times.length; sheet.height = H * 2;
    const g = sheet.getContext('2d');
    for (const row of [0, 1]) {
      mb.ui('reset-journal');
      mb.load({ items: c.base });
      mb.setTime(10);
      const step = c.at[1];
      const beat = row ? step - (c.play ? 1.6 : 9.5) : step - (c.play ? 1.6 : 0);
      mb.app.player.seek(beat);
      if (!c.play) mb.app.player.stop({ instant: true });
      const ang = ((row && !c.play ? 9.5 : c.play ? 0.4 : 0) / 32) * Math.PI * 2 + mb.world.lanternWorldAngle;
      const r = 6.7 - 0.6 * c.at[0];
      mb.world.shots.near = { target: [Math.sin(ang) * r, 0.35, Math.cos(ang) * r], pitch: 34, yaw: row ? 22 : -22, dist: c.dist || 5.6 };
      mb.setShot('near');
      const act = () => (c.cut ? mb.live.remove(...c.cut) : mb.live.place(...c.put));
      if (c.known) { act(); mb.live.undo(); mb.setTime(10); mb.app.player.seek(beat); mb.app.player.stop({ instant: true }); mb.setShot('near'); }
      mb.frame(10);
      act();
      let t = 10;
      times.forEach((dt, i) => {
        while (t < 10 + dt - 1e-6) {
          t = Math.min(10 + dt, t + 1 / 60);
          if (c.play) { const a = ((step - mb.app.player.beat()) / 32) * Math.PI * 2 + mb.world.lanternWorldAngle; mb.world.shots.near.target = [Math.sin(a) * r, 0.35, Math.cos(a) * r]; mb.world.setShot('near'); }
          mb.frame(t);
        }
        g.drawImage(mb.world.renderer.domElement, 0, 0, mb.world.renderer.domElement.width, mb.world.renderer.domElement.height, i * W, row * H, W, H);
        g.fillStyle = '#fff'; g.font = '14px sans-serif'; g.fillText(`${dt.toFixed(2)}s`, i * W + 6, row * H + 16);
      });
      if (c.play) mb.app.player.stop({ instant: true });
    }
    return { img: sheet.toDataURL('image/jpeg', 0.9), chain: mb.chain() };
  }, c, W, H, T6);
  fs.writeFileSync(path.join(out, name + '.jpg'), Buffer.from(data.img.split(',')[1], 'base64'));
  console.log('ok', name, data.chain.map((x) => `${x.kind}(${x.ring},${x.step}) 第${x.depth}步 ${x.delay}s`).join(' → '));
}
if (errs.length) console.log('errors', JSON.stringify(errs.slice(0, 10)));
await browser.close();
