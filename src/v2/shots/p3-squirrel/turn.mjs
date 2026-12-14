// 迭代用：冻住陪伴角色的 update，把松鼠放大摆几个朝向 / 姿势看造型（不改页面代码）
//   node src/v2/shots/p3-squirrel/turn.mjs [tag] [--big=6]
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, open, frames, sleep, BASE } from '../p3-ritual/_lib.mjs';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const tag = process.argv.slice(2).find((a) => !a.startsWith('--')) || 'turn';
const big = +((process.argv.find((a) => a.startsWith('--big=')) || '--big=7').slice(6));
const W = 1440, H = 900;
const browser = await launch(W, H);
const { page, errs } = await open(browser, BASE + '?capture', { W, H });
await frames(page, 20); await sleep(1200);
const shot = (name, clip) => page.screenshot({ path: path.join(HERE, name), type: 'jpeg', quality: 90, ...(clip ? { clip } : {}) });
await page.evaluate((big) => { const c = window.__v2.companion; c._upd = c.update; c.update = () => {}; c.squirrel.root.scale.setScalar(big); }, big);
const POSES = [
  ['sit_front', { yaw: 0.25 }],
  ['sit_34', { yaw: 0.9 }],
  ['side', { yaw: 1.57 }],
  ['back34', { yaw: 2.6 }],
  ['hop', { yaw: 1.57, pitch: 0.9, t1x: -0.7, t2x: -0.3 }],
  ['curl', { yaw: 0.9, t1x: 0.38, t2x: 1.15 }],
];
for (const [name, p] of POSES) {
  await page.evaluate((p) => {
    const v = window.__v2, sq = v.companion.squirrel, P = sq.parts, T = v.ctx.THREE;
    const cam = v.caseRig.worldToLocal(v.camera.getWorldPosition(new T.Vector3()));
    const r = sq.root; r.rotation.y = Math.atan2(cam.x - r.position.x, cam.z - r.position.z) - (p.yaw - 0.0) + 0.0;
    r.rotation.y += p.yaw === 0.25 ? 0 : 0;
    P.hip.rotation.set(p.pitch || -0.06, 0, 0);
    P.tail1.rotation.set(p.t1x || 0, 0, 0); P.tail2.rotation.set(p.t2x || 0, 0, 0);
    P.neck.rotation.set(-(p.pitch || 0) * 0.85, 0, 0);
    for (const a of [P.armL, P.armR]) { a.quaternion.setFromEuler(new T.Euler(-1.0, 0, 0)); a.scale.set(1, 1, 1); }
    r.updateMatrixWorld(true);
  }, { ...p, yaw: p.yaw });
  await frames(page, 4);
  const f = await page.evaluate(() => { const v = window.__v2, T = v.ctx.THREE, r = v.companion.squirrel.root; const w = r.localToWorld(new T.Vector3(0, 0.33, 0)); const s = w.project(v.camera); return { x: (s.x + 1) / 2 * innerWidth, y: (1 - s.y) / 2 * innerHeight }; });
  const cw = 420;
  await shot(`_${tag}_${name}.jpg`, { x: Math.max(0, f.x - cw / 2), y: Math.max(0, f.y - cw / 2), width: cw, height: cw, scale: 1 });
}
console.log(JSON.stringify({ errs: errs.slice(0, 5) }));
await browser.close();
