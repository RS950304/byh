// 方案对比：把岛上的小狐狸（立件 guest）缩小放到同一个位置（代替小田鼠），看「重复」感
import { launch, open, shot, frames, sleep, BASE } from './_lib.mjs';
const browser = await launch(1440, 900);
const { page } = await open(browser, BASE + '?capture', { W: 1440, H: 900 });
await frames(page, 20); await sleep(1500);
const z = async (name) => { const f = await page.evaluate(() => window.__v2.companion.screen()); const cw = 260; await shot(page, name, { x: f.x - cw * 0.55, y: f.y - cw * 0.4, width: cw, height: cw, scale: 2 }); };
await page.evaluate(async () => {
  const v = window.__v2;
  const { buildGuest } = await import('/lab/props/guest.js');
  // 岛上也放一只狐狸（小住客），看两只同时在画面里
  const m = v.companion.mouse.root;
  const fox = buildGuest({ low: v.LOW }); fox.userData.applyState({ pose: 1, ear: 1 });
  fox.position.copy(m.position); fox.rotation.y = m.rotation.y; fox.scale.setScalar(1.5);
  m.visible = false; m.parent.add(fox);
});
await frames(page, 6);
await z('option_fox_rim.jpg');
await shot(page, 'option_fox_wide.jpg');
await browser.close();
