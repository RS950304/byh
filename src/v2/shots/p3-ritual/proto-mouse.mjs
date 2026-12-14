// 原型：把小田鼠 + 曲柄注入真页面（不改 main.js），在几个方位角试摆，截默认机位
import { launch, open, shot, frames, sleep, BASE } from './_lib.mjs';
const phone = process.argv.includes('--phone');
const W = phone ? 390 : 1440, H = phone ? 844 : 900;
const AZ = (process.argv.find((a) => a.startsWith('--az=')) || '--az=-0.45').slice(5).split(',').map(Number);
const S = +((process.argv.find((a) => a.startsWith('--s=')) || '--s=1').slice(4));
const browser = await launch(W, H);
const { page, errs } = await open(browser, BASE + '?capture', { phone, W, H });
for (const az of AZ) {
  await page.evaluate(async ([az, S]) => {
    const v = window.__v2, T = v.ctx.THREE;
    const { buildMouse, buildCrank } = await import('/src/v2/companion/mouse.js');
    const { METAL_MATS } = await import('/lab/pedestal.js');
    if (window.__proto) v.caseRig.remove(window.__proto);
    const g = new T.Group(); window.__proto = g; v.caseRig.add(g);
    const m = buildMouse({ low: v.LOW }), c = buildCrank([...METAL_MATS.main][0], { low: v.LOW });
    const R = new T.Vector3(Math.sin(az), 0, Math.cos(az)), Tn = new T.Vector3(Math.cos(az), 0, -Math.sin(az)), Y = new T.Vector3(0, 1, 0);
    const r = 8.1, y0 = -0.38;
    m.root.position.copy(R).multiplyScalar(r).addScaledVector(Tn, 0.1 * S); m.root.position.y = y0;
    const cd = new T.Vector3(Math.sin(0.32), 0, Math.cos(0.32)).multiplyScalar(0.8).addScaledVector(Tn, -0.35).normalize();
    m.root.rotation.y = Math.atan2(cd.x, cd.z); m.root.scale.setScalar(S);
    c.group.position.copy(R).multiplyScalar(r).addScaledVector(Tn, -0.3 * S); c.group.position.y = y0;
    c.group.quaternion.setFromRotationMatrix(new T.Matrix4().makeBasis(R, Y, new T.Vector3().crossVectors(R, Y)));
    c.group.scale.setScalar(S);
    // 摆个摇把手的姿势：站起、手伸向把手
    m.parts.hip.position.y = 0.22; m.parts.hip.rotation.x = 0.18;
    m.parts.neck.rotation.y = 0.1; m.parts.hip.rotation.z = -0.12;
    c.rotor.rotation.x = 0.9;
    g.add(m.root, c.group);
    g.updateMatrixWorld(true);
    const hw = c.HANDLE.clone(); c.rotor.localToWorld(hw);
    for (const a of [m.parts.armR]) {
      const s = a.getWorldPosition(new T.Vector3());
      const d = hw.clone().sub(s);
      const loc = d.clone(); a.parent.worldToLocal(loc.add(a.parent.getWorldPosition(new T.Vector3())));
      const q = new T.Quaternion().setFromUnitVectors(new T.Vector3(0, -1, 0), loc.clone().normalize());
      a.quaternion.copy(q); a.scale.set(1, Math.min(1.5, d.length() / (0.2 * S)), 1);
    }
  }, [az, S]);
  await frames(page, 6);
  await shot(page, `proto_${phone ? 'phone' : 'desk'}_az${az}_s${S}.jpg`);
  const sp = await page.evaluate(() => { const v = window.__v2, T = v.ctx.THREE; const p = window.__proto.children[0].getWorldPosition(new T.Vector3()); return v.worldScreen(p.x, p.y + 0.6, p.z); });
  const cw = phone ? 160 : 300;
  await shot(page, `proto_${phone ? 'phone' : 'desk'}_az${az}_s${S}_zoom.jpg`, { x: Math.max(0, sp.x - cw / 2), y: Math.max(0, sp.y - cw / 2), width: cw, height: cw, scale: phone ? 2 : 2 });
}
console.log(JSON.stringify({ errs: errs.slice(0, 5) }));
await browser.close();
