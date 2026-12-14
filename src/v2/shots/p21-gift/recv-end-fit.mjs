// [gift] 收礼听完后那一块（「亲手摆的」+ 再听一遍 + 我也做一个）在矮的电脑窗口里完整可见：node src/v2/shots/p21-gift/recv-end-fit.mjs
//   每个尺寸截「改后」，再在同一页里把这次的两处改动撤掉（按钮竖排、不往上提）截「改前」做对比
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, open, sleep } from '../p3-ritual/_lib.mjs';
import { PRESETS } from '../../data/presets.js';
import { decodeBox3, encodeBox3 } from '../../data/codec3.js';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.resolve(HERE, '../../../../docs/第二批/礼物链');
const b = decodeBox3(PRESETS.find((p) => p.id === 'pine').code).box;
const code = encodeBox3({ ...b, codecV: undefined, props: b.props.map((p, i) => (i < 2 ? { ...p, hand: true } : p)), letter: { to: '小满', text: '圣诞快乐！拧一下钥匙，听听我给你做的这只盒子。', from: '阿树' } });
const SIZES = [[1440, 900], [1440, 800], [1366, 768], [1280, 720], [1440, 700]];
const rep = [];
for (const [W, H] of SIZES) {
  const browser = await launch(W, H);
  try {
    const { page, errs } = await open(browser, `http://127.0.0.1:5210/v2.html?capture#${code}`, { W, H });
    await sleep(2500);
    await page.evaluate(() => window.__v2.ritual.unseal()); await sleep(3200);
    await page.evaluate(() => window.__v2.ritual.putAway()); await sleep(1500);
    await page.evaluate(() => window.__v2.autoWind()); await sleep(4000);
    await page.evaluate(() => window.__v2.stopSong());
    await page.waitForFunction(() => window.__v2.hand.line && window.__v2.hand.line.lit, { timeout: 12000 }).catch(() => {});
    await sleep(1200);
    const geo = () => page.evaluate(() => { const g = (s) => { const e = document.querySelector(s); if (!e) return null; const r = e.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top), Math.round(r.right), Math.round(r.bottom)]; }; return { end: g('#recv-end'), hand: g('#recv-end .re-hand'), again: g('#recv-end .re-again'), make: g('#recv-end .re-make'), letter: g('#letter'), lift: +document.documentElement.dataset.reLift || 0, wide: document.body.classList.contains('rt-recv-l') }; });
    const a = await geo();
    const bottom = Math.max(...[a.hand, a.again, a.make].filter(Boolean).map((r) => r[3]));
    const overlap = a.letter && a.end && !(a.end[1] >= a.letter[3] - 1 || a.end[0] >= a.letter[2] || a.end[2] <= a.letter[0]);
    const ok = a.wide && bottom <= H - 8 && a.letter[1] >= 0 && !overlap && !!a.hand;
    await page.screenshot({ path: path.join(OUT, `desk_D_听完_${W}x${H}_改后.jpg`), type: 'jpeg', quality: 86 });
    // 改前：按钮竖排、信笺不提
    await page.evaluate((lift) => { const st = document.documentElement.style; const px = (k) => parseFloat(st.getPropertyValue(k)); st.setProperty('--rl-b', `${px('--rl-b') - lift}px`); st.setProperty('--re-t', `${px('--re-t') + lift}px`); const e = document.getElementById('recv-end'); e.style.display = 'flex'; }, a.lift);
    await sleep(900);
    const bf = await geo();
    const bottom0 = Math.max(...[bf.hand, bf.again, bf.make].filter(Boolean).map((r) => r[3]));
    await page.screenshot({ path: path.join(OUT, `desk_D_听完_${W}x${H}_改前.jpg`), type: 'jpeg', quality: 86 });
    rep.push({ size: `${W}x${H}`, ok, bottom, bottom0, lift: a.lift, after: a, errs: errs.slice(0, 3) });
    console.log(ok ? 'ok  ' : 'FAIL', `${W}x${H}`, '按钮底边', bottom, '/', H, '（改前', bottom0, '）提', a.lift, overlap ? '压信笺' : '');
  } finally { await browser.close(); }
}
fs.writeFileSync(path.join(HERE, 'report_recv-end-fit.json'), JSON.stringify(rep, null, 2));
