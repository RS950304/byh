// [fb·p1] 诊断：手机放歌时盒子被放大裁边，是哪一步引起的。node src/v2/shots/p8-phase1/diag-cam.mjs [--desk]
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, open, frames, sleep, BASE } from '../p3-ritual/_lib.mjs';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const desk = process.argv.includes('--desk');
const W = desk ? 1440 : 390, H = desk ? 900 : 844, phone = !desk;
const b = await launch(W, H);
const cam = (page) => page.evaluate(() => { const v = window.__v2; return { dist: +v.cam.dist.toFixed(2), goal: +v.camGoal.dist.toFixed(2), az: +v.cam.az.toFixed(2), pol: +v.cam.pol.toFixed(2), app: v.appState, st: v.music ? v.music.state : '-' }; });
async function run(name, prep) {
  const { page } = await open(b, BASE + '?capture', { phone, W, H });
  await frames(page, 30); await sleep(2000);
  const log = { name, idle0: await cam(page) };
  await prep(page);
  log.afterPrep = await cam(page);
  await page.evaluate(() => window.__v2.autoWind());
  await page.waitForFunction(() => window.__v2.music && window.__v2.music.state === 'playing', { timeout: 30000 });
  for (const [k, ms] of [['p0', 0], ['p1.8', 1800], ['p6', 4200], ['p15', 9000]]) { await sleep(ms); log[k] = await cam(page); }
  await page.screenshot({ path: path.join(HERE, `diag_${desk ? 'desk' : 'phone'}_${name}.jpg`), type: 'jpeg', quality: 70 });
  console.log(JSON.stringify(log));
  await page.close();
}
await run('plain', async () => {});
await run('songcard', async (p) => { await p.click('#songbtn'); await sleep(500); await p.keyboard.press('Escape'); await sleep(400); });
await run('clearUndo', async (p) => { await p.evaluate(() => document.body.classList.remove('capture')); await p.click('.pnl-common > [data-act="clear"]'); await sleep(700); await p.click('#toast button'); await sleep(900); });
await run('clickPlay', async (p) => {});
await b.close();
