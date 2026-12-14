// 迭代用：node probe.mjs <ff> <out.jpg> [cam=wide|key|rim]
import { open, grab } from '../m2-F/_base.mjs';
const [ff = '', file = 'probe.jpg', cam = 'wide'] = process.argv.slice(2);
const o = await open({ url: `http://127.0.0.1:5210/v2.html?capture=1&q=high${ff ? '&ff=' + ff : ''}` });
await o.frames(20);
const info = await o.page.evaluate((cam) => {
  const V = window.__v2;
  if (cam !== 'wide') {
    const kw = new V.key.position.constructor(); V.key.getWorldPosition(kw); V.caseRig.worldToLocal(kw);
    const C = cam === 'key' ? { az: -0.42 + 1.09 - 0.25, pol: 1.32, dist: 14, target: [kw.x * 0.95, kw.y + 0.7, kw.z * 0.95] }
      : { az: 0.32, pol: 1.43, dist: 12, target: [6.45, 0.7, -2.0] };
    for (const k of [V.cam, V.camGoal]) { k.az = C.az; k.pol = C.pol; k.dist = C.dist; k.target.set(...C.target); }
  }
  return { luxe: V.luxe, stats: V.stats() };
}, cam);
await o.frames(15);
await grab(o.page, file);
console.log(JSON.stringify(info), o.errs);
await o.browser.close();
