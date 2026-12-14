// p7 反馈·拆礼物首屏：现状截图 + 实测信封 / 水晶球在屏幕上的位置与重叠。
//   node src/v2/shots/p7-feedback/share/recv-shots.mjs [--phone]
// 礼物 = 示范盒 + 典型信（与 link-len.mjs 同一份），盖人格戳、带歌号。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, open, frames, sleep } from '../../p3-ritual/_lib.mjs';
import { encodeBox3, decodeBox3 } from '../../../data/codec3.js';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const phone = process.argv.includes('--phone');
const W = phone ? 390 : 1440, H = phone ? 844 : 900, tag = phone ? 'phone' : 'desk';
const boxes = JSON.parse(fs.readFileSync(path.join(HERE, 'boxes.json'), 'utf8'));
const demo = decodeBox3(boxes.find((x) => x.kind === 'demo').stamped).box;
const code = encodeBox3({ ...demo, letter: { to: '小雨', text: '今年冬天给你做了一只会响的小盒子，拧一下钥匙就能听到。圣诞快乐，明年也要一起看雪呀。', from: '阿森' } });
const browser = await launch(W, H);
const { page, errs } = await open(browser, `http://127.0.0.1:5210/v2.html#${code}`, { phone, W, H });
await page.waitForFunction(() => document.querySelector('.rt-env'), { timeout: 30000 });
await sleep(1800); await frames(page, 4);
const shot = (n) => page.screenshot({ path: path.join(HERE, `${tag}_${n}.jpg`), type: 'jpeg', quality: 88 });
await shot('R1_收礼首屏_现状');
const m = await page.evaluate(() => {
  const v = window.__v2, T = v.camera;
  // 罩子 + 底座的屏幕包围框（世界包围盒 8 角 + 密一点的采样：用网格包围盒）
  const THREE = v.scene.constructor; void THREE;
  const rectOf = (objs) => {
    let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
    for (const o of objs) o.traverse((q) => {
      if (!q.isMesh || !q.visible || !q.geometry) return;
      const pa = q.geometry.attributes.position; if (!pa) return;
      const step = Math.max(1, Math.floor(pa.count / 400));
      for (let i = 0; i < pa.count; i += step) {
        const p = { x: pa.getX(i), y: pa.getY(i), z: pa.getZ(i) };
        const w = q.localToWorld(new (q.position.constructor)(p.x, p.y, p.z));
        const s = w.project(T);
        if (s.z > 1) continue;
        const sx = (s.x + 1) / 2 * innerWidth, sy = (1 - s.y) / 2 * innerHeight;
        x0 = Math.min(x0, sx); x1 = Math.max(x1, sx); y0 = Math.min(y0, sy); y1 = Math.max(y1, sy);
      }
    });
    return { x0: Math.round(x0), x1: Math.round(x1), y0: Math.round(y0), y1: Math.round(y1) };
  };
  const rig = v.caseRig;
  const dome = rig.children.find((c) => c.name !== 'caseRig' && c.type === 'Group' && c.children.some((k) => k.material && k.material.transparent)) || null;
  const env = document.querySelector('.rt-env').getBoundingClientRect();
  const cap = document.querySelector('.rt-cap') && document.querySelector('.rt-cap').getBoundingClientRect();
  const all = rectOf([rig]);
  const key = v.keyScreen ? v.keyScreen() : null;
  return { vw: innerWidth, vh: innerHeight, env: { x0: Math.round(env.left), x1: Math.round(env.right), y0: Math.round(env.top), y1: Math.round(env.bottom) }, cap: cap && { y1: Math.round(cap.bottom) }, caseRigRect: all, key, domeFound: !!dome };
});
const ov = (a, b) => Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) * Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));
m.overlapPxOfEnvelope = ov(m.env, m.caseRigRect);
m.envOverlapShare = +(m.overlapPxOfEnvelope / ((m.env.x1 - m.env.x0) * (m.env.y1 - m.env.y0))).toFixed(2);
m.globeCoveredRows = { from: Math.max(m.env.y0, m.caseRigRect.y0), to: Math.min(m.env.y1, m.caseRigRect.y1), globeHeight: m.caseRigRect.y1 - m.caseRigRect.y0 };
console.log(JSON.stringify(m));
fs.writeFileSync(path.join(HERE, `${tag}_recv_measure.json`), JSON.stringify(m, null, 1));
// 拆开 → 读信 → 收起 → 信笺在顶上：顺手截一张收起后的样子
await page.evaluate(() => window.__v2.ritual.unseal());
await page.waitForFunction(() => window.__v2.ritual.state === 'recv-open', { timeout: 20000 });
await sleep(600); await shot('R2_信展开');
await page.evaluate(() => window.__v2.ritual.putAway());
await sleep(1500); await shot('R3_收起_信笺');
console.log('errs', errs.slice(0, 5));
await browser.close();
