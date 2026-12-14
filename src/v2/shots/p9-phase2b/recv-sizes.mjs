// [fb·p2b] 手机收礼首屏在三种屏幕上的构图：球 + 信封 + 提示字当一组竖向居中、球尽量大、信封只压底座前沿、不压玻璃、避开钥匙；
//   拆开收起后信笺和「再听一遍 / 我也做一个」的位置。
//   node src/v2/shots/p9-phase2b/recv-sizes.mjs   （需要先跑过 walk.mjs 生成的封存链接：读 report_phone.json 里没有链接，这里自己编一个）
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, open, sleep } from '../p3-ritual/_lib.mjs';
import { encodeBox3, decodeBox3 } from '../../data/codec3.js';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../../../..');
const REAL = JSON.parse(fs.readFileSync(path.join(ROOT, 'lab/review/round9-人格/data/real-links.json'), 'utf8'));
const demo = decodeBox3(REAL.demo).box; delete demo.codecV;
const code = encodeBox3({ ...demo, persona: null, letter: { to: '小满', text: '圣诞快乐！拧一下钥匙，听听我给你做的这只盒子。小松鼠会一直陪着你。', from: '阿树' }, song: 2 });
const SIZES = process.env.ONLY ? [[390, 844]] : [[360, 740], [390, 844], [430, 932]];
const Q = process.env.Q || "";
const out = [];
const browser = await launch(430, 932);
for (const [W, H] of SIZES) {
  const { page, errs } = await open(browser, `http://127.0.0.1:5210/v2.html?capture${Q}#${code}`, { phone: true, W, H });
  await page.waitForFunction(() => document.querySelector('.rt-env'), { timeout: 30000 });
  await sleep(1900);
  const tag = `${W}x${H}`;
  await page.screenshot({ path: path.join(HERE, `phone_${tag}_R1_收礼首屏.jpg`), type: 'jpeg', quality: 86 });
  const m = await page.evaluate(() => {
    const v = window.__v2, T = v.camera;
    const rect = (filter) => { let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9; v.caseRig.traverse((q) => { if (!q.isMesh || !q.visible || !q.geometry || !q.geometry.attributes.position) return; if (!q.geometry.boundingSphere) q.geometry.computeBoundingSphere(); const sc = q.getWorldScale(new (q.position.constructor)()); if (q.geometry.boundingSphere.radius * Math.max(sc.x, sc.y, sc.z) > 14) return; if (filter && !filter(q)) return; const pa = q.geometry.attributes.position, st = Math.max(1, Math.floor(pa.count / 300)); for (let i = 0; i < pa.count; i += st) { const w = q.localToWorld(new (q.position.constructor)(pa.getX(i), pa.getY(i), pa.getZ(i))).project(T); if (w.z > 1) continue; const sx = (w.x + 1) / 2 * innerWidth, sy = (1 - w.y) / 2 * innerHeight; x0 = Math.min(x0, sx); x1 = Math.max(x1, sx); y0 = Math.min(y0, sy); y1 = Math.max(y1, sy); } }); return { x0: Math.round(x0), x1: Math.round(x1), y0: Math.round(y0), y1: Math.round(y1) }; };
    let keyIn = false; const isKey = (q) => { let p = q; while (p) { if (p === v.key) return true; p = p.parent; } return false; };
    const box = rect(), key = rect(isKey);
    const e = document.querySelector('.rt-env .rt-back').getBoundingClientRect(), c = document.querySelector('.rt-cap').getBoundingClientRect();
    void keyIn;
    return { box, key, env: { x0: Math.round(e.left), x1: Math.round(e.right), y0: Math.round(e.top), y1: Math.round(e.bottom) }, capBottom: Math.round(c.bottom), G: v.ritual.recvLayout() };
  });
  m.size = tag;
  m.topGap = m.box.y0; m.bottomGap = H - m.capBottom;
  m.sideGap = [m.box.x0, W - m.box.x1];
  m.keyClear = m.key.y1 < m.env.y0 || m.key.x0 > m.env.x1 || m.key.x1 < m.env.x0;
  m.overBase = m.box.y1 - m.env.y0;   // 信封压住底座的像素（底座下沿 - 信封上沿）
  // 拆开 → 收起 → 停歌出按钮
  await page.evaluate(() => window.__v2.ritual.unseal());
  await page.waitForFunction(() => window.__v2.ritual.state === 'recv-open', { timeout: 20000 });
  await sleep(500);
  await page.screenshot({ path: path.join(HERE, `phone_${tag}_R2_信展开.jpg`), type: 'jpeg', quality: 86 });
  await page.evaluate(() => window.__v2.ritual.putAway());
  await sleep(1600);
  await page.evaluate(() => window.__v2.autoWind());
  await page.waitForFunction(() => window.__v2.music && window.__v2.music.state === 'playing', { timeout: 20000 });
  await sleep(1000);
  await page.evaluate(() => window.__v2.stopSong());
  await sleep(1700);
  await page.screenshot({ path: path.join(HERE, `phone_${tag}_R3_信笺与听完按钮.jpg`), type: 'jpeg', quality: 86 });
  const n = await page.evaluate(() => { const l = document.querySelector('#letter').getBoundingClientRect(), e = document.querySelector('#recv-end.on'); const r = e && e.getBoundingClientRect(); return { note: [Math.round(l.top), Math.round(l.bottom)], end: r ? [Math.round(r.top), Math.round(r.bottom)] : null }; });
  m.note = n.note; m.end = n.end;
  m.noteEndGap = n.end ? n.end[0] - n.note[1] : null;
  m.noteGlass = n.note[0] - (m.box.y1 - 60);   // 粗看：信笺上沿不该高过底座
  m.errs = errs.slice(0, 5);
  out.push(m);
  console.log(tag, JSON.stringify({ top: m.topGap, bottom: m.bottomGap, side: m.sideGap, overBase: m.overBase, keyClear: m.keyClear, noteEndGap: m.noteEndGap, note: m.note, end: m.end }));
  await page.close();
}
fs.writeFileSync(path.join(HERE, 'recv_sizes.json'), JSON.stringify(out, null, 1));
await browser.close();
