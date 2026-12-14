// [gift] 排查 hitTest 慢在哪一段
import { launch, open, sleep } from '../p3-ritual/_lib.mjs';
const browser = await launch(1440, 900);
const { page } = await open(browser, 'http://127.0.0.1:5210/v2.html?ff=-welcome,-hint60', { W: 1440, H: 900 });
await sleep(3000);
console.log(await page.evaluate(() => {
  const v = window.__v2, T = v.ctx.THREE, rc = new T.Raycaster(), t = {};
  rc.setFromCamera(new T.Vector2(0, -0.2), v.camera);
  let a = performance.now(); for (let i = 0; i < 10; i++) v.terrain.raycast(rc.ray); t.terrain = (performance.now() - a) / 10;
  a = performance.now(); for (let i = 0; i < 10; i++) rc.intersectObject(v.key, true); t.key = (performance.now() - a) / 10;
  a = performance.now(); for (let i = 0; i < 10; i++) v.hitTest(720, 600); t.hit = (performance.now() - a) / 10;
  const [dome, base] = v.boxFrame().objects;
  a = performance.now(); for (let i = 0; i < 10; i++) rc.intersectObjects([dome], true); t.dome = (performance.now() - a) / 10;
  a = performance.now(); for (let i = 0; i < 10; i++) rc.intersectObjects([base], true); t.base = (performance.now() - a) / 10;
  const groups = v.props.filter((p) => !p.dying).map((p) => p.g);
  a = performance.now(); for (let i = 0; i < 10; i++) rc.intersectObjects(groups, true); t.props = (performance.now() - a) / 10;
  const cnt = (o) => { let n = 0, m = 0; o.traverse((q) => { if (q.isMesh || q.isPoints || q.isInstancedMesh) { m++; n += (q.geometry.index ? q.geometry.index.count / 3 : (q.geometry.attributes.position?.count || 0) / 3) * (q.count || 1); } }); return { meshes: m, tris: Math.round(n) }; };
  t.baseGeo = cnt(base); t.domeGeo = cnt(dome);
  const objs = []; v.scene.traverse((o) => { if (o.isMesh && o.geometry && o.geometry.attributes.position && o.geometry.attributes.position.count > 50000) objs.push([o.name || o.type, o.geometry.attributes.position.count]); });
  return { t, big: objs.slice(0, 10) };
}));
await browser.close();
