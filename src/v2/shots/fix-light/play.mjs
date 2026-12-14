// [fixlight] 放一首，每 3.5 秒在指定机位截一张（文件名带圈号）：node play.mjs <输出目录> low|top|def。before_play/ = 修之前（低机位，钥匙柄过曝、罩左下金扇、树穿罩都在里面）
import { openPage, buildBox, settle, setCam, shot, sleep } from './lib.mjs';
const out = process.argv[2] || 'src/v2/shots/fix-light/after_play';
const view = process.argv[3] || 'low';
const q = process.argv[4] || '';
const { browser, page, errs } = await openPage({ query: q });
await buildBox(page); await settle(page, 2000);
const CAMS = {
  low: { reset: true, pol: 1.38, dist: 30 },
  top: { reset: true, pol: 1.15, dist: 24, target: [1.0, 3.2, 0.5] },
  def: { reset: true },
};
await setCam(page, CAMS[view]);
await page.evaluate(() => { window.__lap = -1; window.__v2.bus.on('song:lap', (m) => { window.__lap = m.lap; }); window.__v2.autoWind(); });
for (let k = 0; k < 26; k++) {
  await sleep(3500);
  const st = await page.evaluate(() => ({ lap: window.__lap, m: window.__v2.music && window.__v2.music.state }));
  await shot(page, out, `${view}_${String(k).padStart(2, '0')}_lap${st.lap}`);
  if (st.m === 'idle' && k > 3) break;
}
console.log('errs', errs);
await browser.close();
