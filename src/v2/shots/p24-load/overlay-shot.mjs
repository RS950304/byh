// [p24·加载] ③ 测速浮层截图：?perf=show 打开做礼物 / 收礼（电脑 / 手机），揭开后 6 秒截一张；顺带看「不带参数时浮层不出现、浮层代码不下载」。
//   node src/v2/shots/p24-load/overlay-shot.mjs [--base http://127.0.0.1:5210/v2.html]
//   产出：docs/第二批/加载/p24/overlay_<dev>_<make|recv>.jpg + 本目录 overlay.json
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, sleep } from '../p3-ritual/_lib.mjs';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2), opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
const BASE = opt('base', 'http://127.0.0.1:5210/v2.html');
const OUT = path.resolve(HERE, '../../../../docs/第二批/加载/p24');
fs.mkdirSync(OUT, { recursive: true });
const link = fs.readFileSync(path.join(HERE, '../p23-load-fable/link.txt'), 'utf8').trim();
const rep = {};
for (const phone of [false, true]) for (const recv of [false, true]) for (const show of [true, false]) {
  const W = phone ? 390 : 1440, H = phone ? 844 : 900, D = phone ? 'phone' : 'desk', tag = `${D}_${recv ? 'recv' : 'make'}${show ? '' : '_noparam'}`;
  const browser = await launch(W, H);
  const page = await browser.newPage();
  await page.setViewport({ width: W, height: H, deviceScaleFactor: phone ? 2 : 1, isMobile: phone, hasTouch: phone });
  const reqs = [];
  page.on('request', (q) => reqs.push(q.url()));
  await page.evaluateOnNewDocument(() => { try { localStorage.clear(); } catch (e) { /* */ } window.WebSocket = class { addEventListener() {} removeEventListener() {} send() {} close() {} }; });
  await page.goto(`${BASE}?${show ? 'perf=show' : 'capture'}${recv ? '#' + link : ''}`, { waitUntil: 'load', timeout: 300000 });
  await page.waitForFunction('window.__v2 && window.__v2.ready === true', { timeout: 280000 });
  await sleep(6000);
  const r = await page.evaluate(() => { const b = document.getElementById('perf-show'); return { on: !!b, text: b ? b.innerText : null }; });
  r.overlayRequested = reqs.some((u) => /perf-overlay/.test(u));
  rep[tag] = r;
  if (show) await page.screenshot({ path: path.join(OUT, `overlay_${tag}.jpg`), type: 'jpeg', quality: 86 });
  console.log(tag, show ? (r.on ? 'overlay on' : 'NO OVERLAY') : (r.on || r.overlayRequested ? 'LEAK overlay without param' : 'no overlay, not downloaded'));
  await browser.close();
}
fs.writeFileSync(path.join(HERE, 'overlay.json'), JSON.stringify(rep, null, 1));
