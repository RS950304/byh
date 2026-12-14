// [fb·p1] 收礼页点东西出不出声（沿用 p7-feedback/share/recv-tap.mjs 的探针）：真鼠标点立件 / 罩子，分三段记
//   拧之前（应出声）→ 放歌中（不出声，但立件照样弹、罩子照样扬雪）→ 停下之后（应出声）；另记玻璃声的音高和当前曲调。
//   node src/v2/shots/p8-phase1/recv-tap.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, open, frames, sleep } from '../p3-ritual/_lib.mjs';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const boxes = JSON.parse(fs.readFileSync(path.join(HERE, '../p7-feedback/share/boxes.json'), 'utf8'));
const code = boxes.find((x) => x.kind === 'demo').plain;   // 不带信：直接能拧
const browser = await launch(1440, 900);
const { page, errs } = await open(browser, `http://127.0.0.1:5210/v2.html#${code}`, { W: 1440, H: 900 });
await sleep(2500);
// 先点一下空处：解锁音频、建好 music
await page.mouse.click(1300, 120);
await page.waitForFunction(() => !!window.__v2.music, { timeout: 20000 });
await page.evaluate(() => {
  const v = window.__v2; window.__taps = []; window.__phase = 'pre';
  const log = (o) => window.__taps.push({ phase: window.__phase, state: v.music ? v.music.state : 'none', ...o });
  const pv = v.music.preview.bind(v.music); v.music.preview = (...a) => { log({ tag: 'music.preview', args: a }); return pv(...a); };
  const tr = v.audio.trigger.bind(v.audio); v.audio.trigger = (o) => { if (o && o.voice === 'glass') log({ tag: 'glass', freq: +o.freq.toFixed(1) }); return tr(o); };
  const hit = v.stage.hit.bind(v.stage); v.stage.hit = (o) => { log({ tag: 'stage.hit', kind: o && o.kind }); return hit(o); };
  const pf = v.snow.puff.bind(v.snow); v.snow.puff = (p) => { log({ tag: 'snow.puff' }); return pf(p); };
  v.bus.on('tap:prop', () => log({ tag: 'bus.tap:prop' }));
});
const targets = await page.evaluate(() => { const v = window.__v2; return v.props.filter((p) => !p.dying).slice(0, 5).map((p) => ({ id: p.id, kind: p.type, ...v.propScreen(p.id) })); });
const dome = await page.evaluate(() => { const v = window.__v2; for (let y = 160; y < 400; y += 8) for (let x = 500; x < 940; x += 8) { const h = v.hitTest(x, y); if (h.dome && !h.ground && h.prop == null) return { x, y }; } return null; });
async function tapAll(n = targets.length) { for (const t of targets.slice(0, n)) { await page.mouse.click(t.x, t.y); await sleep(450); } if (dome) { await page.mouse.click(dome.x, dome.y); await sleep(600); } }
// 1 拧之前
await tapAll(2);
// 2 放歌中
await page.evaluate(() => { window.__phase = 'playing'; window.__v2.autoWind(); });
await page.waitForFunction(() => window.__v2.music.state === 'playing', { timeout: 30000 });
await sleep(1500);
await tapAll();
// 3 停下之后
await page.evaluate(() => { window.__phase = 'stopping'; window.__v2.stopSong(); });
await page.waitForFunction(() => window.__v2.music.state === 'idle', { timeout: 20000 });
await page.evaluate(() => { window.__phase = 'after'; });
await sleep(400);
await tapAll(2);
const res = await page.evaluate(() => ({ appState: window.__v2.appState, tune: window.__v2.music.tune && { key: window.__v2.music.tune.key, name: window.__v2.music.tune.name }, taps: window.__taps }));
const count = (ph, tag) => res.taps.filter((t) => t.phase === ph && t.tag === tag).length;
res.summary = Object.fromEntries(['pre', 'playing', 'after'].map((ph) => [ph, Object.fromEntries(['music.preview', 'glass', 'stage.hit', 'snow.puff', 'bus.tap:prop'].map((tg) => [tg, count(ph, tg)]))]));
res.glassFreqs = [...new Set(res.taps.filter((t) => t.tag === 'glass').map((t) => t.freq))];
res.targets = targets; res.dome = dome; res.errs = errs.slice(0, 5);
console.log(JSON.stringify({ appState: res.appState, tune: res.tune, summary: res.summary, glassFreqs: res.glassFreqs, errs: res.errs }, null, 1));
fs.writeFileSync(path.join(HERE, 'recv_tap.json'), JSON.stringify(res, null, 1));
await frames(page, 2);
await browser.close();
