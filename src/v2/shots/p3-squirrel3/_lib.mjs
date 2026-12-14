// [sq3] p3-squirrel3 走查的公用件：开页面、把相机推到松鼠跟前（真页面、岛上的光、完整后期链），截图
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, open, frames, sleep, BASE } from '../p3-ritual/_lib.mjs';
export { launch, open, frames, sleep, BASE };
export const HERE = path.dirname(fileURLToPath(import.meta.url));
export const shot = (page, name, clip) => page.screenshot({ path: path.join(HERE, name), type: 'jpeg', quality: 92, ...(clip ? { clip } : {}) });
export const writeJSON = (name, o) => fs.writeFileSync(path.join(HERE, name), JSON.stringify(o, null, 1));
/**
 * 近景机位（盒子坐标）：对准松鼠（root 位置 + 高 h），从它朝向转 rel 的方向看过去（0 = 正脸，+ = 往它左手边绕），俯角 pol（从竖直量），距离 dist。
 * follow = true：每帧跟着松鼠挪（它跳的时候）；false：只摆一次
 */
export async function closeCam(page, { rel = -0.6, pol = 1.32, dist = 5.2, h = 1.15, follow = false } = {}) {
  await page.evaluate((o) => {
    const v = window.__v2, r = v.companion.squirrel.root;
    const set = () => {
      const p = r.position, yaw = r.rotation.y + o.rel;
      for (const c of [v.cam, v.camGoal]) { c.az = yaw; c.pol = o.pol; c.dist = o.dist; c.target.set(p.x, o.baseY + o.h, p.z); }
    };
    o.baseY = r.position.y;
    window.__closeSet = set;
    set();
    if (o.follow && !window.__closeFollow) { window.__closeFollow = true; const f = () => { if (window.__closeFollow) { window.__closeSet(); requestAnimationFrame(f); } }; requestAnimationFrame(f); }
  }, { rel, pol, dist, h, follow });
}
/** 固定机位（盒子坐标）：对准台面上方位 az0、半径 r0 的点（高 h），相机在方位 azc、俯角 pol、距离 dist */
export async function rimCam(page, { az0 = -0.16, r0 = 8.3, h = 1.0, azc = -0.05, pol = 1.33, dist = 9.5 } = {}) {
  await page.evaluate((o) => {
    const v = window.__v2, y = v.companion.squirrel.root.position.y;
    for (const c of [v.cam, v.camGoal]) { c.az = o.azc; c.pol = o.pol; c.dist = o.dist; c.target.set(Math.sin(o.az0) * o.r0, y + o.h, Math.cos(o.az0) * o.r0); }
  }, { az0, r0, h, azc, pol, dist });
}
export async function stopFollow(page) { await page.evaluate(() => { window.__closeFollow = false; }); }
