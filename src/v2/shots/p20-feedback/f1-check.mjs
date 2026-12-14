// [fb·F1] 走查：图章四选一 → 进链接 → 收礼端同一枚；老链接照旧猜字；新明信片；所有给 TA 看的画面（写信页邮票 / 预览 / 送礼成功页 / 收礼首屏）是同一面
//   node src/v2/shots/p20-feedback/f1-check.mjs [--phone]   需要 dev 服务（5210）
//   产出：docs/反馈五条方案/F1/<dev>_*.jpg、qr_<dev>_*.jpg（几种长度链接的明信片，给 f1-decode.py 扫）+ check_<dev>.json
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, open, sleep } from '../p3-ritual/_lib.mjs';
import { PRESETS } from '../../data/presets.js';
import { decodeBox3, encodeBox3 } from '../../data/codec3.js';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.resolve(HERE, '../../../../docs/反馈五条方案/F1');
fs.mkdirSync(OUT, { recursive: true });
const phone = process.argv.includes('--phone');
const W = phone ? 390 : 1440, H = phone ? 844 : 900, D = phone ? 'phone' : 'desk';
const BASE = 'http://127.0.0.1:5210/v2.html';
const ev = (page, fn, a) => page.evaluate(fn, a);
const rep = { checks: {}, data: {} };
const ok = (k, v, extra) => { rep.checks[k] = { pass: !!v, extra }; console.log(v ? 'ok  ' : 'FAIL', k, v ? '' : JSON.stringify(extra || '').slice(0, 400)); };
const shot = (page, n, clip) => page.screenshot({ path: path.join(OUT, `${D}_${n}.jpg`), type: 'jpeg', quality: 86, ...(clip ? { clip } : {}) });
const view = (page) => ev(page, () => { const v = window.__v2, TAU = Math.PI * 2; const a = ((v.alpha % TAU) + TAU) % TAU; return { alpha: +a.toFixed(3), az: +v.cam.az.toFixed(3), face: v.face ?? null }; });
const angEq = (a, b) => { const d = Math.abs(a - b) % (Math.PI * 2); return Math.min(d, Math.PI * 2 - d) < 0.03; };
const dataUrlTo = (u, n) => { const m = /^data:image\/\w+;base64,(.*)$/.exec(u || ''); if (m) fs.writeFileSync(path.join(OUT, n), Buffer.from(m[1], 'base64')); };
const browser = await launch(W, H);
let code;
{
  const { page, errs } = await open(browser, BASE + '?capture', { phone, W, H });
  await ev(page, () => { const w = window.__v2.welcome; if (w && w.isOpen) w.close(); });
  await ev(page, (c) => window.__v2.applyCode(c), PRESETS.find((p) => p.id === 'pine').code);
  await sleep(2500);
  // 放一首、中途停（岛停在半路），再把视角拖到别处：这是原来四处各看一面的情形
  await ev(page, () => window.__v2.autoWind()); await sleep(9000);
  await ev(page, () => window.__v2.stopSong()); await sleep(2500);
  await ev(page, () => { const v = window.__v2; v.camGoal.az = v.cam.az + 1.9; }); await sleep(1500);
  await ev(page, () => window.__v2.setFace(9));   // 朝向 = 拍位 9 那一面（F2 才有设置界面；这里直接设，验链接和呈现偏移）
  rep.data.edit = await view(page);
  // 写信页
  await page.click('[data-act="seal"]'); await sleep(3200);
  await ev(page, () => { const s = document.querySelector('.rt-sheet'), [to, fr] = s.querySelectorAll('input'), tx = s.querySelector('textarea'); const put = (e, v) => { e.value = v; e.dispatchEvent(new Event('input')); }; put(to, '小满'); put(tx, '圣诞快乐！拧一下钥匙，听听我给你做的这只盒子。'); put(fr, '小燕子'); tx.blur(); });
  await sleep(900);
  rep.data.write = await view(page);
  const pk = () => ev(page, () => ({ pick: window.__v2.ritual.sealPick, chips: [...document.querySelectorAll('.rt-sheet .rt-pk')].map((b) => ({ st: b.dataset.seal, on: b.classList.contains('on'), hidden: b.hidden, label: b.textContent })) }));
  const p0 = await pk();
  ok('S1 写信页四枚图章，默认星星，首字写「燕」', p0.chips.length === 4 && p0.pick.style === 'star' && p0.chips[0].on && p0.chips[3].label.includes('燕') && !p0.chips[3].hidden, p0);
  await shot(page, '写信页_图章_默认星星');
  const row = await ev(page, () => { const r = document.querySelector('.rt-sheet .rt-sealpick').getBoundingClientRect(), f = document.querySelector('.rt-sheet .rt-foot').getBoundingClientRect(); return { x: Math.max(0, Math.min(r.left, f.left) - 8), y: f.top - 8, width: Math.min(innerWidth, Math.max(r.right, f.right) + 8) - Math.max(0, Math.min(r.left, f.left) - 8), height: r.bottom - f.top + 16, rowR: r.right, sheetR: document.querySelector('.rt-sheet').getBoundingClientRect().right }; });
  ok('S2 图章一排不出信纸', row.rowR <= row.sheetR + 1, row);
  const tapChip = (st) => ev(page, (st) => document.querySelector(`.rt-sheet .rt-pk[data-seal="${st}"]`).click(), st);
  await tapChip('initial'); await sleep(200); const p1 = await pk();
  await tapChip('initial'); await sleep(200); const p2 = await pk();
  ok('S3 点「首字」= 燕，再点换成「子」', p1.pick.style === 'initial' && p1.chips[3].label.includes('燕') && p2.chips[3].label.includes('子'), { p1: p1.pick, l1: p1.chips[3].label, p2: p2.pick, l2: p2.chips[3].label });
  await shot(page, '写信页_图章_首字子', { x: row.x, y: row.y, width: row.width, height: row.height });
  await tapChip('pine'); await sleep(300);
  const p3 = await pk();
  ok('S4 选松枝', p3.pick.style === 'pine' && p3.chips[1].on, p3.pick);
  await shot(page, '写信页_图章_松枝', { x: row.x, y: row.y, width: row.width, height: row.height });
  dataUrlTo(await ev(page, () => window.__v2.ritual.stampURL), `${D}_邮票_送的人.png`);
  // 预览
  await ev(page, () => window.__v2.ritual.enterPreview('write')); await sleep(3500);
  rep.data.preview = { ...(await view(page)), seal: await ev(page, () => window.__v2.ritual.recvSeal) };
  ok('S5 预览里的印 = 松枝', rep.data.preview.seal === 'pine', rep.data.preview);
  await shot(page, '预览');
  await ev(page, () => window.__v2.ritual.exitPreview()); await sleep(1500);
  // 封存
  await ev(page, () => document.querySelector('#rt-write .rt-btn.main').click());
  await page.waitForFunction(() => window.__v2.ritual.state === 'sealed', { timeout: 40000 });
  await sleep(2200);
  rep.data.done = await view(page);
  code = await ev(page, () => window.__v2.ritual.sealed.code);
  const box = decodeBox3(code).box;
  ok('S6 链接带图章字段 = 松枝、朝向 = 9', box.seal && box.seal.style === 'pine' && box.face === 9, { seal: box.seal, face: box.face });
  rep.data.face = box.face;
  // 明信片
  await page.click('#rt-done .rt-pcb');
  await page.waitForFunction(() => document.querySelector('#pc-card.on img'), { timeout: 20000 });
  await sleep(800);
  await shot(page, '明信片面板');
  const out = await ev(page, async () => {
    const im = document.querySelector('#pc-card img');
    const b = await (await fetch(im.src)).blob();
    const buf = new Uint8Array(await b.arrayBuffer());
    let s = ''; for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
    return { b64: btoa(s), url: window.__v2.ritual.linkOf(window.__v2.ritual.sealed.code), nat: [im.naturalWidth, im.naturalHeight] };
  });
  fs.writeFileSync(path.join(OUT, `qr_${D}_real.jpg`), Buffer.from(out.b64, 'base64'));
  rep.data.urls = { real: out.url };
  ok('S7 明信片 1080×1440', out.nat[0] === 1080 && out.nat[1] === 1440, out.nat);
  await ev(page, () => window.__v2.ritual.postcard.close()); await sleep(500);
  // 几种长度的链接各画一张（真实照片 + 补长的链接），给 f1-decode.py 用微信引擎扫
  const synth = await ev(page, async (base) => {
    const { drawPostcard } = await import('/src/v2/ritual/postcard.js');
    const v = window.__v2, src = v.grab(0.95), im = new Image(); im.src = src; await im.decode();
    const c = document.createElement('canvas'); c.width = im.width; c.height = im.height; c.getContext('2d').drawImage(im, 0, 0);
    const res = {};
    for (const n of [450, 500, 501, 700, 900]) {
      const url = base + 'x'.repeat(Math.max(0, n - base.length));
      res[n] = { url, jpg: drawPostcard({ shot: c, seal: null, letter: { to: '小满', from: '小燕子' }, url, paper: null }).toDataURL('image/jpeg', 0.93) };
    }
    return res;
  }, out.url);
  for (const [n, r] of Object.entries(synth)) { dataUrlTo(r.jpg, `qr_${D}_${n}.jpg`); rep.data.urls[n] = r.url; }
  rep.errsMake = errs.filter((e) => !/wish/.test(e)).slice(0, 6);
  await page.close();
}
{
  const { page, errs } = await open(browser, `${BASE}?capture#${code}`, { phone, W, H });
  await page.waitForFunction(() => document.querySelector('.rt-env'), { timeout: 30000 }); await sleep(2500);
  rep.data.recv = { ...(await view(page)), seal: await ev(page, () => window.__v2.ritual.recvSeal) };
  ok('R1 收礼端的印 = 松枝', rep.data.recv.seal === 'pine', rep.data.recv);
  await shot(page, '收礼首屏');
  await sleep(1200);
  dataUrlTo(await ev(page, () => window.__v2.ritual.stampURL), `${D}_邮票_TA那边.png`);
  rep.errsRecv = errs.filter((e) => !/wish/.test(e)).slice(0, 6);
  await page.close();
}
{
  // 老链接：去掉图章字段 = 老规则（落款猜字：小燕子 → 燕）
  const { codecV, ...b } = decodeBox3(code).box; void codecV;
  const old = encodeBox3({ ...b, seal: null });
  const { page } = await open(browser, `${BASE}?capture#${old}`, { phone, W, H });
  await page.waitForFunction(() => document.querySelector('.rt-env'), { timeout: 30000 }); await sleep(1500);
  const s = await ev(page, () => window.__v2.ritual.recvSeal);
  ok('R2 没有图章字段的老链接：照旧取「燕」', s === '燕', s);
  await page.close();
}
const V = rep.data;
const KT = 0.4813, wantA = (((KT - 9 * Math.PI / 16) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
ok('F1 给 TA 看的画面同一面（= 朝向 9）：写信页 = 预览 = 送礼成功页 = 收礼首屏', angEq(V.write.alpha, wantA) && angEq(V.write.alpha, V.preview.alpha) && angEq(V.preview.alpha, V.done.alpha) && angEq(V.done.alpha, V.recv.alpha), { write: V.write, preview: V.preview, done: V.done, recv: V.recv, edit: V.edit });
ok('E 无报错', !(rep.errsMake || []).length && !(rep.errsRecv || []).length, [rep.errsMake, rep.errsRecv]);
fs.writeFileSync(path.join(OUT, `check_${D}.json`), JSON.stringify(rep, null, 1));
console.log(D, Object.values(rep.checks).every((c) => c.pass) ? 'ALL OK' : 'HAS FAIL');
await browser.close();
