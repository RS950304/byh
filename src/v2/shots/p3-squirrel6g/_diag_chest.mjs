// [sq4·2g] 诊断：默认机位胸口下面那块深色是什么 —— 原样 / 松鼠不收月光阴影 / 藏四肢 / 藏身子
import { launch, open, frames, sleep, BASE, shot } from './_lib.mjs';
const browser = await launch(1440, 900);
const { page } = await open(browser, BASE + '?capture', { W: 1440, H: 900 });
await page.addStyleTag({ content: '#ui,#toast,#hint,#recv,.toolbar{display:none!important}' });
await frames(page, 20); await sleep(1000);
await page.evaluate(() => { const c = window.__v2.companion; c.update = () => {}; });
await frames(page, 4);
const f = await page.evaluate(() => window.__v2.companion.screen());
const clip = { x: f.x - 60, y: f.y - 30, width: 120, height: 140, scale: 4 };
const set = async (js, name) => { await page.evaluate(js); await frames(page, 4); await page.screenshot({ path: new URL(`./_chest_${name}.png`, import.meta.url).pathname.slice(1), clip, captureBeyondViewport: false }); };
await set('0', '0base');
await set(`window.__v2.companion.group.traverse((o) => { if (o.isMesh) o.receiveShadow = false; })`, '1noshadow');
await set(`window.__v2.companion.group.traverse((o) => { if (o.isMesh) o.receiveShadow = true; }); window.__v2.companion.squirrel.parts.limbs.visible = false`, '2nolimbs');
await set(`window.__v2.companion.squirrel.parts.limbs.visible = true; window.__v2.companion.squirrel.parts.limbs.castShadow = false`, '3limbsnocast');
await browser.close();
