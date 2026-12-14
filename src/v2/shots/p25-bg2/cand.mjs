// [bg2·12-09] 背景二轮候选：不改源码，在 5210 页面里运行时把背景贴图换成候选图，截做礼物 / 收礼首屏（手机另加「凑近」）。
//   python -I src/v2/shots/p25-bg2/prev.py   先把 assets-src/bg2/cand/*.png 出成预览 webp（assets-src/bg2/prev/）
//   node src/v2/shots/p25-bg2/cand.mjs [--phone] [--only=warm_a,town_b]
//   电脑用横版候选（<槽>_<a|b>.webp），手机用竖版候选（<槽>_<a|b>_v.webp）。
//   换图做法同 p21-art/gate.mjs：场景里所有带 uBgTex 的材质（全屏背景片 + 3D 摄影棚）换贴图、uTexAspect 换比例、uBgCx 归 0.5。
//   做礼物页先 setLook 到该候选的槽（房间色 / 环境反射跟槽走），再换图。
//   产出：docs/背景二轮/shots/<desk|phone>_<候选>_<make|near|recv>.jpg + report_<dev>.json
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, sleep } from '../p3-ritual/_lib.mjs';
import { encodeBox3, decodeBox3 } from '../../data/codec3.js';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../../../..');
const OUT = path.join(ROOT, 'docs/背景二轮/shots'); fs.mkdirSync(OUT, { recursive: true });
const PREV = path.join(ROOT, 'assets-src/bg2/prev');
const phone = process.argv.includes('--phone');
const only = ((process.argv.find((a) => a.startsWith('--only=')) || '').slice(7)).split(',').filter(Boolean);
const W = phone ? 390 : 1440, H = phone ? 844 : 900, D = phone ? 'phone' : 'desk';
const BASE = 'http://127.0.0.1:5210/v2.html';
const SLOTS = ['warm', 'snowfield', 'town', 'table', 'window', 'studio'];   // = contract.js LOOK_BGS
const ev = (page, fn, a) => page.evaluate(fn, a);
const shot = (page, n) => page.screenshot({ path: path.join(OUT, `${D}_${n}.jpg`), type: 'jpeg', quality: 86 });
const REAL = JSON.parse(fs.readFileSync(path.join(ROOT, 'lab/review/round9-人格/data/real-links.json'), 'utf8'));
const demo = decodeBox3(REAL.demo).box; delete demo.codecV;
const PP = (kind, step, rq) => ({ kind, step, rq, yaw: 0 });
const DEMO = encodeBox3({ ...demo, persona: null, props: [...demo.props, PP('lamp', 5, 110), PP('lamp', 13, 100), PP('lamp', 21, 120), PP('guest', 5, 118)] });
const RECV = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs/背景与材质方向/正式/gate/report_phone_new.json'), 'utf8')).code;   // 12-08 闸门封好的一只（带信）

const cands = fs.readdirSync(PREV).filter((f) => f.endsWith('.webp')).map((f) => f.slice(0, -5))
  .filter((n) => (phone ? /_v\d*$/.test(n) : !/_v\d*$/.test(n)))
  .filter((n) => !only.length || only.some((o) => n.startsWith(o)));

async function open(browser, url) {
  const page = await browser.newPage();
  await page.setViewport({ width: W, height: H, deviceScaleFactor: phone ? 2 : 1, isMobile: phone, hasTouch: phone });
  const errs = [];
  page.on('pageerror', (e) => errs.push('pageerror ' + e.message));
  await page.evaluateOnNewDocument(() => { try { localStorage.clear(); } catch (e) { /* */ } window.WebSocket = class { addEventListener() {} removeEventListener() {} send() {} close() {} }; });
  await page.goto(url, { waitUntil: 'load' });
  await page.waitForFunction('window.__v2 && window.__v2.ready === true', { timeout: 150000 });
  return { page, errs };
}
async function swap(page, file) {
  const url = 'data:image/webp;base64,' + fs.readFileSync(file).toString('base64');
  const put = async () => ev(page, async (url) => {
    if (!window.__bg2 || window.__bg2.src !== url) {
      const img = new Image(); img.src = url; await img.decode();
      const mats = []; window.__v2.scene.traverse((o) => { const u = o.material && o.material.uniforms; if (u && u.uBgTex && !mats.includes(o.material)) mats.push(o.material); });
      const T0 = mats[0].uniforms.uBgTex.value, nt = new T0.constructor(img);
      nt.colorSpace = T0.colorSpace; nt.minFilter = T0.minFilter; nt.magFilter = T0.magFilter; nt.generateMipmaps = false; nt.needsUpdate = true;
      window.__bg2 = { src: url, tex: nt };
    }
    const nt = window.__bg2.tex;
    window.__v2.scene.traverse((o) => { const u = o.material && o.material.uniforms; if (u && u.uBgTex) { u.uBgTex.value = nt; u.uTexAspect.value = nt.image.width / nt.image.height; u.uBgCx.value = 0.5; } });
  }, url);
  await put(); await sleep(1500); await put(); await sleep(300);   // look.js 的下载回调可能晚到、把贴图换回去：再盖一次
}
const slotOf = (n) => n.split('_')[0];

const browser = await launch(W, H);
const report = { phone, cands, errs: {} };
{ // 做礼物（编辑态，带界面）；手机另截「凑近」
  const { page, errs } = await open(browser, BASE + '?capture');
  await ev(page, () => { const w = window.__v2.welcome; if (w && w.isOpen) w.close(); });
  await ev(page, (c) => window.__v2.applyCode(c), DEMO); await sleep(2600); await ev(page, () => window.__v2.resetView()); await sleep(2000);
  for (const n of cands) {
    await ev(page, (bg) => { const v = window.__v2; v.setLook({ ...v.look, bg }, false); }, SLOTS.indexOf(slotOf(n)));
    await sleep(1200);
    await swap(page, path.join(PREV, `${n}.webp`));
    await shot(page, `${n}_make`);
    if (phone) {
      await ev(page, () => document.querySelector('#ui .fl-near').click()); await sleep(1600);
      await shot(page, `${n}_near`);
      await ev(page, () => document.querySelector('#ui .fl-near').click()); await sleep(1600);
    }
  }
  report.errs.make = errs.slice(0, 5);
  await page.close();
}
{ // 收礼首屏（信封在桌上）
  const { page, errs } = await open(browser, `${BASE}?capture#${RECV}`);
  await page.waitForFunction(() => document.querySelector('.rt-env'), { timeout: 30000 }); await sleep(2200);
  for (const n of cands) { await swap(page, path.join(PREV, `${n}.webp`)); await shot(page, `${n}_recv`); }
  report.errs.recv = errs.slice(0, 5);
  await page.close();
}
fs.writeFileSync(path.join(OUT, `report_${D}.json`), JSON.stringify(report, null, 1));
await browser.close();
console.log('done', D, cands.length, JSON.stringify(report.errs));
