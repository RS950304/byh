// [sq4·2] 罩子避让：坐着不动时整只被往外推了多少（hop.push，世界单位，上限 0.4），以及是哪个网格最贴罩子
import { launch, open, frames, sleep, BASE } from './_lib.mjs';
for (const phone of [false, true]) {
  const W = phone ? 390 : 1440, H = phone ? 844 : 900;
  const browser = await launch(W, H);
  const { page } = await open(browser, BASE + '?capture' + (process.argv[2] || ''), { W, H, phone });
  await frames(page, 30); await sleep(2500);
  const r = await page.evaluate(() => {
    const v = window.__v2, c = v.companion;
    c.doAct('look'); for (let i = 0; i < 240; i++) c.update(1 / 60, 0, 0);
    const pushRest = c.hop.push;
    // 每个网格单独量离罩面最近的点（盒子坐标的超椭圆，同 index.js domePen）
    const inv = v.caseRig.matrixWorld.clone().invert(), out = {}, V3 = v.camera.position.constructor, q = new V3();
    c.group.updateMatrixWorld(true);
    c.group.traverse((o) => { if (!o.isMesh) return; const P = o.geometry.attributes.position; let best = -1e9;
      for (let i = 0; i < P.count; i += 3) { q.fromBufferAttribute(P, i).applyMatrix4(o.matrixWorld).applyMatrix4(inv); best = Math.max(best, -Math.hypot(q.x, q.z)); }
      out[o.name] = +(-best).toFixed(3); });
    return { pushRest, maxRadiusByMesh: out };
  });
  console.log(phone ? 'phone' : 'desk', JSON.stringify(r));
  await browser.close();
}
