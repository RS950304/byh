// [sq4·2d] 动作条（拉近，3/4，固定模拟步长逐帧）：洗脸、啃松果、平时的小跳；再放一首歌，按真实时间截跟拍的跳（踩拍）。
//   产出 act_<name>_NN.jpg，拼图 action_strip.jpg 由 action_sheet.py 做。node src/v2/shots/p3-squirrel5/action.mjs
import { launch, open, frames, sleep, BASE, closeCam } from '../p3-squirrel6g/_lib.mjs';
import path from 'node:path'; import { fileURLToPath } from 'node:url';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const shot = (page, name) => page.screenshot({ path: path.join(HERE, name), type: 'jpeg', quality: 90 });
const browser = await launch(1280, 960);
const { page, errs } = await open(browser, BASE + '?capture', { W: 1280, H: 960 });
await page.addStyleTag({ content: '#ui,#toast,#hint,#recv,.toolbar{display:none!important}' });
await frames(page, 20); await sleep(1000);
await page.evaluate(() => { const c = window.__v2.companion; c._u = c.update; c.update = () => {}; window.__step = (dt) => c._u(dt, 0, 0); for (let i = 0; i < 120; i++) window.__step(1 / 60); });
await closeCam(page, { rel: -0.9, dist: 8.5, pol: 1.36, h: 0.9, follow: true });   // 罩子外面、松鼠前 3/4
await frames(page, 20);
const sub = 1 / 120;
const step = (dt) => page.evaluate((o) => { for (let t = 0; t < o.dt - 1e-6; t += o.sub) window.__step(o.sub); }, { dt, sub });
const log = {};
const PFX = process.env.PFX || 'act';   // [sq4·2f] PFX=act_f ONLY=hop,beat：只拍小跳和放歌踩拍两行
const ONLY = (process.env.ONLY || '').split(',').filter(Boolean);
for (const [name, n, dt, t0] of [['wash', 8, 0.17, 0.3], ['nibble', 8, 0.5, 0.2], ['hop', 9, 0.1, 0.1]].filter(([nm]) => !ONLY.length || ONLY.includes(nm))) {
  await page.evaluate((w) => window.__v2.companion.doAct(w), name);
  await step(t0);
  log[name] = [];
  for (let k = 0; k < n; k++) { await frames(page, 2); await shot(page, `${PFX}_${name}_${String(k).padStart(2, '0')}.jpg`); log[name].push(await page.evaluate(() => window.__v2.companion.hop)); await step(dt); }
  await step(3);
}
// 放歌：壳推进（真实时间），跟拍，每 0.12 秒一张
await page.evaluate(() => { const c = window.__v2.companion; c.update = c._u; });
await page.evaluate(() => window.__v2.autoWind());
await page.waitForFunction(() => window.__v2.music && window.__v2.music.state === 'playing', { timeout: 20000 });
await sleep(3500);
log.beat = [];
for (let k = 0; k < 12; k++) { await shot(page, `${PFX}_beat_${String(k).padStart(2, '0')}.jpg`); log.beat.push(await page.evaluate(() => window.__v2.companion.hop)); await sleep(90); }
// 第 3 圈（高潮）：每小节最后一拍原地大跳；等到第 3 圈开头再截，每 0.09 秒一张（大跳的 kind = 'big'，记下来挑）
if (ONLY.length && !ONLY.includes('big')) { console.log(JSON.stringify({ lifts: Object.fromEntries(Object.entries(log).map(([k, v]) => [k, v.map((h) => h.lift)])), errs: errs.slice(0, 5) })); await browser.close(); process.exit(0); }
const laps = await page.evaluate(() => window.__v2.music.song && window.__v2.music.song.laps);
log.big = [];
if (laps >= 3) {
  await page.waitForFunction(() => { const v = window.__v2, s = v.music.song; if (!s) return false; return v.music.pos(v.audio.now()) >= s.lapStart + 64 + 3.2; }, { timeout: 150000 });
  for (let k = 0; k < 14; k++) { await shot(page, `act_big_${String(k).padStart(2, '0')}.jpg`); log.big.push(await page.evaluate(() => window.__v2.companion.hop)); await sleep(60); }
}
// 渐慢、停下：最后 6 拍起，每 0.2 秒一张
await page.waitForFunction(() => { const v = window.__v2, s = v.music.song; if (!s) return true; return v.music.pos(v.audio.now()) >= s.end - 6; }, { timeout: 150000 });
log.rit = [];
for (let k = 0; k < 12; k++) { await shot(page, `act_rit_${String(k).padStart(2, '0')}.jpg`); log.rit.push(await page.evaluate(() => window.__v2.companion.hop)); await sleep(200); }
console.log(JSON.stringify({ laps, lifts: Object.fromEntries(Object.entries(log).map(([k, v]) => [k, v.map((h) => h.lift)])), kinds: { big: log.big.map((h) => h.kind), rit: log.rit.map((h) => h.kind) }, errs: errs.slice(0, 5) }));
await browser.close();
