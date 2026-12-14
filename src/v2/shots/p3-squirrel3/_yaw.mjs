import { launch, open, frames, sleep, BASE, shot, closeCam } from './_lib.mjs';
const browser = await launch(1280, 960);
const { page } = await open(browser, BASE + '?capture', { W: 1280, H: 960 });
await page.addStyleTag({ content: '#ui,#toast,#hint{display:none!important}' });
await frames(page, 20); await sleep(1000);
await page.evaluate(() => { const c = window.__v2.companion; c.doAct('glance'); });
await sleep(2000);
await page.evaluate(() => { const c = window.__v2.companion; c._u = c.update; c.update = () => {}; window.__yaw0 = c.squirrel.root.rotation.y; });
for (const dy of [-2.2]) {
  await page.evaluate((dy) => { const r = window.__v2.companion.squirrel.root; r.rotation.y = window.__yaw0 + dy; r.updateMatrixWorld(true); }, dy);
  await closeCam(page, { rel: 0.8, dist: 5.4, pol: 1.36, h: 0.95 });
  await frames(page, 25); await sleep(200);
  await shot(page, `_yaw_${dy}.jpg`);
}
await browser.close();
