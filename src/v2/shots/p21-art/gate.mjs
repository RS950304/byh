// [art·12-08 闸门] 不改源码，在 5210 页面里运行时换上「书桌」背景和后期过的守盒人，截新旧对比。
//   node src/v2/shots/p21-art/gate.mjs [--phone] [--new] [--plates=<目录>]
//   --new    换新：背景 = assets-src/bg-desk/out/public/ui/bg（横版 <名>_1600 / 手机竖版 <名>_v1350，可用 --plates 指到 C 的出图目录）
//            守盒人 = assets-src/persona-matte/out/public/ui/persona（拦截 ui/persona/<code>.webp 请求）
//   背景怎么换：找到场景里所有带 uBgTex 的材质（全屏背景片 + 3D 摄影棚，共用同一组 uniform），把贴图换成新图、uTexAspect 换成新图比例、uBgCx 归 0.5。
//   只在这一页的内存里换，look.set() 一调就会被换回去，所以每次换主题 / 进收礼页之后都要再换一次。
//   产出：docs/背景与材质方向/正式/gate/<dev>_<old|new>_*.jpg
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, sleep } from '../p3-ritual/_lib.mjs';
import { PRESETS } from '../../data/presets.js';
import { encodeBox3, decodeBox3 } from '../../data/codec3.js';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../../../..');
const OUT = path.join(ROOT, 'docs/背景与材质方向/正式/gate');
fs.mkdirSync(OUT, { recursive: true });
const phone = process.argv.includes('--phone'), NEW = process.argv.includes('--new');
const PLATES = (process.argv.find((a) => a.startsWith('--plates=')) || '').slice(9) || path.join(ROOT, 'assets-src/bg-desk/out/public/ui/bg');
const GUARDS = path.join(ROOT, 'assets-src/persona-matte/out/public/ui/persona');
const W = phone ? 390 : 1440, H = phone ? 844 : 900, D = phone ? 'phone' : 'desk', TAG = NEW ? 'new' : 'old';
const BASE = 'http://127.0.0.1:5210/v2.html';
const SLOTS = ['warm', 'snowfield', 'town', 'table', 'window', 'studio'];   // = contract.js LOOK_BGS
const ev = (page, fn, a) => page.evaluate(fn, a);
const shot = (page, n) => page.screenshot({ path: path.join(OUT, `${D}_${TAG}_${n}.jpg`), type: 'jpeg', quality: 86 });
const closeWelcome = (page) => ev(page, () => { const w = window.__v2.welcome; if (w && w.isOpen) w.close(); });
const REAL = JSON.parse(fs.readFileSync(path.join(ROOT, 'lab/review/round9-人格/data/real-links.json'), 'utf8'));
const demo = decodeBox3(REAL.demo).box; delete demo.codecV;
const PP = (kind, step, rq) => ({ kind, step, rq, yaw: 0 });
const WARM = encodeBox3({ ...demo, persona: null, props: [...demo.props, PP('lamp', 5, 110), PP('lamp', 13, 100), PP('lamp', 21, 120), PP('guest', 5, 118)] });
const LETTER = { to: '小满', text: '圣诞快乐！拧一下钥匙，听听我给你做的这只盒子。', from: '阿树' };

async function open(browser, url) {
  const page = await browser.newPage();
  await page.setViewport({ width: W, height: H, deviceScaleFactor: phone ? 2 : 1, isMobile: phone, hasTouch: phone });
  const errs = [];
  page.on('pageerror', (e) => errs.push('pageerror ' + e.message));
  await page.evaluateOnNewDocument(() => { try { localStorage.clear(); } catch (e) { /* */ } window.WebSocket = class { addEventListener() {} removeEventListener() {} send() {} close() {} }; });
  if (NEW) {
    await page.setRequestInterception(true);
    page.on('request', (r) => {
      const m = /\/ui\/persona\/([wc][dg][io][kx])\.webp/.exec(r.url());
      const f = m && path.join(GUARDS, `${m[1]}.webp`);
      if (f && fs.existsSync(f)) r.respond({ status: 200, contentType: 'image/webp', body: fs.readFileSync(f) });
      else r.continue();
    });
  }
  await page.goto(url, { waitUntil: 'load' });
  await page.waitForFunction('window.__v2 && window.__v2.ready === true', { timeout: 150000 });
  return { page, errs };
}
/** 把当前背景槽换成新图（--new 时）；返回槽名 */
async function swapBg(page) {
  const slot = SLOTS[await ev(page, () => window.__v2.look.bg)] || 'warm';
  if (!NEW) return slot;
  const f = path.join(PLATES, phone ? `${slot}_v1350.webp` : `${slot}_1600.webp`);
  if (!fs.existsSync(f)) { console.log('no plate', f); return slot; }
  const url = 'data:image/webp;base64,' + fs.readFileSync(f).toString('base64');
  await ev(page, async (url) => {
    const img = new Image(); img.src = url; await img.decode();
    const mats = []; window.__v2.scene.traverse((o) => { const u = o.material && o.material.uniforms; if (u && u.uBgTex && !mats.includes(o.material)) mats.push(o.material); });
    // 新建一张贴图（clone() 会和原贴图共用同一份 Source，改 image 会连原图一起改，而且被 look.js 晚到的下载回调覆盖时分不清）
    const T0 = mats[0].uniforms.uBgTex.value, nt = new T0.constructor(img);
    nt.colorSpace = T0.colorSpace; nt.minFilter = T0.minFilter; nt.magFilter = T0.magFilter; nt.generateMipmaps = false; nt.needsUpdate = true;
    window.__gateTex = nt;
    for (const m of mats) { m.uniforms.uBgTex.value = nt; m.uniforms.uTexAspect.value = img.width / img.height; m.uniforms.uBgCx.value = 0.5; }
  }, url);
  await sleep(1500);   // look.js 的背景图下载回调可能晚到、把贴图换回去：再确认一次
  await ev(page, () => { const nt = window.__gateTex; window.__v2.scene.traverse((o) => { const u = o.material && o.material.uniforms; if (u && u.uBgTex && u.uBgTex.value !== nt) { u.uBgTex.value = nt; u.uTexAspect.value = nt.image.width / nt.image.height; u.uBgCx.value = 0.5; } }); });
  await sleep(300);
  return slot;
}

const browser = await launch(W, H);
const report = { phone, NEW, plates: PLATES, themes: {} };
{ // 五个主题，编辑态（带界面）
  const { page, errs } = await open(browser, BASE + '?capture');
  await closeWelcome(page);
  for (const P of PRESETS) {
    await ev(page, (c) => window.__v2.applyCode(c), P.code);
    await sleep(2600); await ev(page, () => window.__v2.resetView()); await sleep(2400);
    report.themes[P.id] = await swapBg(page);
    await shot(page, `T_${P.id}`);
  }
  // 做礼物：守盒人来串门 → 写信页（炉边 + 示范盒加灯）
  await ev(page, (c) => window.__v2.applyCode(c), WARM); await sleep(2600); await ev(page, () => window.__v2.resetView()); await sleep(1800);
  await swapBg(page);
  await ev(page, () => { const v = window.__v2; v.bus.emit('song:start', { laps: 4 }); v.persona.capture(); v.bus.emit('song:over', { why: 'end' }); });
  await sleep(3200); await shot(page, 'G2_守盒人来串门');
  await ev(page, () => document.querySelector('[data-act="seal"]').click()); await sleep(3000);
  await ev(page, (L) => { const s = document.querySelector('.rt-sheet'), [to, fr] = s.querySelectorAll('input'), tx = s.querySelector('textarea'); const put = (e, v) => { e.value = v; e.dispatchEvent(new Event('input')); }; put(to, L.to); put(tx, L.text); put(fr, L.from); tx.blur(); }, LETTER);
  await ev(page, () => document.querySelector('#rt-write .rt-btn.main').click());
  await page.waitForFunction(() => window.__v2.ritual.state === 'sealed', { timeout: 40000 });
  report.code = await ev(page, () => window.__v2.ritual.sealed.code);
  report.errsMake = errs.slice(0, 5);
  await page.close();
}
{ // 收礼：首屏 → 听完守盒人出来
  const { page, errs } = await open(browser, `${BASE}?capture#${report.code}`);
  await page.waitForFunction(() => document.querySelector('.rt-env'), { timeout: 30000 }); await sleep(2200);
  await swapBg(page);
  await shot(page, 'R1_收礼首屏');
  await ev(page, () => window.__v2.ritual.unseal());
  await page.waitForFunction(() => window.__v2.ritual.state === 'recv-open', { timeout: 20000 }); await sleep(500);
  await ev(page, () => window.__v2.ritual.putAway()); await sleep(1600);
  await ev(page, () => { const v = window.__v2; v.bus.emit('song:start', { laps: 4 }); v.bus.emit('song:over', { why: 'end' }); });
  await sleep(3400); await shot(page, 'R3_守盒人出来');
  report.errsRecv = errs.slice(0, 5);
  await page.close();
}
fs.writeFileSync(path.join(OUT, `report_${D}_${TAG}.json`), JSON.stringify(report, null, 1));
await browser.close();
console.log('done', D, TAG, JSON.stringify(report.themes), JSON.stringify([report.errsMake, report.errsRecv]));
