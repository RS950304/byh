// p7 反馈·收礼放歌时点东西出声：用真鼠标点立件 / 罩子，记录 music.preview 与玻璃声是否被调用、调用时的拍位相位、当时的歌状态。
//   node src/v2/shots/p7-feedback/share/recv-tap.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, open, frames, sleep } from '../../p3-ritual/_lib.mjs';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const boxes = JSON.parse(fs.readFileSync(path.join(HERE, 'boxes.json'), 'utf8'));
const code = boxes.find((x) => x.kind === 'demo').stamped;   // 不带信：直接能拧
const browser = await launch(1440, 900);
const { page, errs } = await open(browser, `http://127.0.0.1:5210/v2.html#${code}`, { W: 1440, H: 900 });
await sleep(2500);
await page.evaluate(() => {
  const v = window.__v2; window.__taps = [];
  const wrap = (obj, name, tag) => { const f = obj[name].bind(obj); obj[name] = (...a) => { const m = v.music, t = v.audio.now(), pos = m ? m.pos(t) : null; window.__taps.push({ tag, state: m ? m.state : 'none', pos: pos == null ? null : +pos.toFixed(3), frac: pos == null ? null : +(pos - Math.round(pos)).toFixed(3), args: a.map((x) => (typeof x === 'object' ? '[obj]' : x)) }); return f(...a); }; };
  const hook = () => { if (v.music && !v.music.__w) { wrap(v.music, 'preview', 'music.preview'); v.music.__w = 1; } };
  hook(); window.__hook = hook;
  const tr = v.audio.trigger.bind(v.audio); v.audio.trigger = (o) => { window.__taps.push({ tag: 'audio.trigger', voice: o.voice, freq: o.freq, state: v.music ? v.music.state : 'none' }); return tr(o); };
});
await page.evaluate(() => window.__v2.autoWind());
await page.waitForFunction(() => window.__v2.music && window.__v2.music.state === 'playing', { timeout: 30000 });
await page.evaluate(() => window.__hook());
await sleep(2000);
const targets = await page.evaluate(() => { const v = window.__v2; return v.props.filter((p) => !p.dying).slice(0, 6).map((p) => ({ id: p.id, kind: p.type, ...v.propScreen(p.id) })); });
for (const t of targets) { await page.mouse.click(t.x, t.y); await sleep(450); }
// 罩子玻璃上空处（岛上方）点两下
const dome = await page.evaluate(() => { const v = window.__v2; for (let y = 160; y < 400; y += 8) for (let x = 500; x < 940; x += 8) { const h = v.hitTest(x, y); if (h.dome && !h.ground && h.prop == null) return { x, y }; } return null; });
if (dome) { await page.mouse.click(dome.x, dome.y); await sleep(700); }
const res = await page.evaluate(() => ({ appState: window.__v2.appState, taps: window.__taps, tune: window.__v2.music && window.__v2.music.tune && { key: window.__v2.music.tune.key, mode: window.__v2.music.tune.mode, name: window.__v2.music.tune.name } }));
res.targets = targets; res.dome = dome; res.errs = errs.slice(0, 5);
console.log(JSON.stringify(res, null, 1));
fs.writeFileSync(path.join(HERE, 'recv_tap.json'), JSON.stringify(res, null, 1));
await frames(page, 2);
await browser.close();
