// [fb·p1] 分享卡片封面 public/og-v2.jpg（1200×630，< 200KB）：真页面截一帧 —— 收礼页刚揭开、罩子上方一只封着酒红蜡的信封。
//   node src/v2/shots/p8-phase1/og-cover.mjs [--q=82]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, open, frames, sleep, BASE } from '../p3-ritual/_lib.mjs';
import { encodeBox3, decodeBox3 } from '../../data/codec3.js';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../../../..');
const q = +((process.argv.find((a) => a.startsWith('--q=')) || '--q=82').slice(4));
const REAL = JSON.parse(fs.readFileSync(path.join(ROOT, 'lab/review/round9-人格/data/real-links.json'), 'utf8'));
const demo = decodeBox3(REAL.demo).box;
const box = { ...demo, props: [...demo.props, { kind: 'lamp', step: 5, rq: 110, yaw: 0 }, { kind: 'lamp', step: 13, rq: 100, yaw: 0 }, { kind: 'lamp', step: 21, rq: 120, yaw: 0 }, { kind: 'guest', step: 5, rq: 118, yaw: 0 }],
  letter: { to: '你', text: '圣诞快乐', from: '我' }, song: 2 };
const code = encodeBox3(box);
const W = 1200, H = 630;
const b = await launch(W, H);
const { page, errs } = await open(b, BASE + '?capture#' + code, { W, H });
await page.waitForFunction(() => document.querySelector('.rt-env') && document.querySelector('.rt-cap'), { timeout: 30000 });
await sleep(2200);
// 信封挪到左边、略斜，露出整只罩子；提示字不要
await page.evaluate(() => {
  const env = document.querySelector('.rt-env'), cap = document.querySelector('.rt-cap');
  if (cap) cap.style.display = 'none';
  const r = env.getBoundingClientRect();
  env.style.transformOrigin = '50% 50%';
  env.style.left = `${parseFloat(env.style.left) - r.left + 96}px`;
  env.style.top = `${parseFloat(env.style.top) - r.top + innerHeight - r.height - 92}px`;
  env.style.transform = 'rotate(-6deg)';
  env.style.filter = 'drop-shadow(0 14px 22px rgba(0,0,0,.55))';
  for (const a of env.getAnimations({ subtree: true })) { try { a.finish(); } catch (e) { /* 呼吸是无限循环：留着 */ } }
});
await frames(page, 20); await sleep(500);
const out = path.join(ROOT, 'public/og-v2.jpg');
await page.screenshot({ path: out, type: 'jpeg', quality: q });
const kb = Math.round(fs.statSync(out).size / 1024);
console.log(JSON.stringify({ out, kb, q, errs: errs.slice(0, 5) }));
await b.close();
