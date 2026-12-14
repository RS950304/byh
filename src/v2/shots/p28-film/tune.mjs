// p28 拍片：机位试拍（几个候选机位各截一张，拼一张小图看）。node tune.mjs --job=w1b|b1|b2|k2|w1a|p1
import fs from 'node:fs';
import path from 'node:path';
import { launch, openSeg, hide, freeze, advance, run, setCam, toBox, sleep, ROOT, CHROME } from './_film.mjs';
import { FULL, enc, encGrid, GREEN_GRID, FULL_PROPS, BASE_PROPS, STAR, LAMP2 } from './_box.mjs';
const job = (process.argv.find((a) => a.startsWith('--job=')) || '').slice(6);
const OUT = path.join(ROOT, 'docs/宣传短片/成片/_tune'); fs.mkdirSync(OUT, { recursive: true });
const browser = await launch();
async function page0(code, bg) {
  const s = await openSeg(browser, { seen: true });
  await s.ev((c) => window.__v2.applyCode(c), code); await sleep(2600);
  if (bg != null) { await s.ev((b) => window.__v2.setLook({ bg: b }), bg); await sleep(2600); }
  await hide(s.page, CHROME); await s.ev(() => { window.__v2.camDir.update = () => {}; });
  return s;
}
const propsOf = (ev) => ev(() => window.__v2.props.filter((p) => !p.dying).map((p) => ({ id: p.id, type: p.type, step: p.step, x: p.x, z: p.z, y: p.g.position.y, h: (p.g.userData.height || 1) * p.g.scale.y })));
async function shoot(page, cams, tag, before) {
  const fov0 = await page.evaluate(() => window.__v2.camera.fov);
  for (const [k, c] of cams.entries()) {
    if (before) await before(c);
    await setCam(page, { ...c, fov: (c.fk || 1) * fov0 }); await advance(page, 33); await advance(page, 33);
    await page.screenshot({ path: path.join(OUT, `${tag}_${k}.jpg`), type: 'jpeg', quality: 80 });
  }
  console.log(tag, cams.length, 'fov0', fov0);
}
if (job === 'w1b') {
  const step = +(process.env.GSTEP || 7);
  const { page, ev } = await page0(FULL, 0);
  await freeze(page); await ev(() => window.__v2.autoWind());
  for (let k = 0; k < 600; k++) { const pos = await ev(() => window.__v2.music.pos(window.__v2.audio.now())); if (pos >= step + 0.25) break; await run(page, 33.3, 33.3); }
  await run(page, 550, 33.3);
  const g = (await propsOf(ev)).find((p) => p.type === 'gift' && p.step === step);
  const [bx, bz] = await toBox(page, g.x, g.z); const az = Math.atan2(bx, bz);
  const cams = [];
  for (const [daz, pol, dist, ty] of [[Math.PI, 1.3, 14, 0.8], [Math.PI - 0.45, 1.3, 14, 0.8], [Math.PI + 0.45, 1.3, 14, 0.8], [Math.PI, 1.42, 12, 0.6], [2.2, 1.25, 15, 0.9], [-2.2, 1.25, 15, 0.9], [Math.PI, 1.15, 16, 0.9], [1.6, 1.3, 15, 0.9]]) cams.push({ az: az + daz, pol, dist, tx: bx, ty, tz: bz, fk: 0.7 });
  await shoot(page, cams, 'w1b');
  const opened = await ev(() => window.__v2.props.filter((p) => p.type === 'gift').map((p) => p.id));
  console.log('gift', g.id, opened);
}
if (job === 'b1') {
  const { page, ev } = await page0(encGrid(GREEN_GRID, []));
  const w = await ev(() => { const v = window.__v2; v.resetView(); const c = v.cam; return { az: c.az, pol: c.pol, dist: c.dist, tx: c.target.x, ty: c.target.y, tz: c.target.z }; });
  await sleep(800); await freeze(page);
  const cams = [];
  for (const [pol, k, dz] of [[0.95, 0.62, 0], [0.9, 0.58, 1.5], [0.85, 0.55, 2.5], [1.0, 0.66, 1.0]]) cams.push({ ...w, pol, dist: w.dist * k, tz: w.tz + dz * Math.cos(w.az), tx: w.tx + dz * Math.sin(w.az), ty: -1.5 });
  await shoot(page, cams, 'b1');
}
if (job === 'b2') {
  const pre = [...BASE_PROPS, LAMP2];
  const { page, ev } = await page0(enc(pre));
  await freeze(page);
  await ev(() => { const v = window.__v2; v.stage.setState('playing'); v.spinTo(25); });
  const A = 25 * Math.PI * 2 / 32; const [mx, mz] = await toBox(page, Math.cos(A), Math.sin(A)); const mer = Math.atan2(mx, mz);
  console.log('mer', mer);
  const cams = [];
  for (const [daz, pol, dist, r, ty] of [[1.2, 1.3, 32, 4.2, 5.5], [-1.2, 1.3, 32, 4.2, 5.5], [0.8, 1.28, 36, 4.2, 6.0], [-0.8, 1.28, 36, 4.2, 6.0], [1.5, 1.32, 28, 4.4, 5.0], [-1.5, 1.32, 28, 4.4, 5.0]]) cams.push({ az: mer + daz, pol, dist, tx: r * Math.sin(mer), ty, tz: r * Math.cos(mer), fk: 0.75 });
  await shoot(page, cams, 'b2', async () => { await ev(() => { const v = window.__v2, p = v.props.find((q) => q.step === 25 && q.type === "stone"); if (p) v.stage.hit({ obj: p.g, kind: p.type, band: p.band, when: v.audio.now() }); }); await advance(page, 120); });
}
if (job === 'w1a' || job === 'k2') {
  const { page, ev } = await page0(FULL, 0);
  await freeze(page); await ev(() => window.__v2.autoWind());
  for (let k = 0; k < 400; k++) { await run(page, 500, 100); const pos = await ev(() => window.__v2.music.pos(window.__v2.audio.now())); if (pos >= 70) break; }
  const t = (await propsOf(ev)).find((p) => p.type === 'tree' && p.step === 5);
  const cams = [];
  for (const [daz, pol, dist, ty, fk] of [[0.3, 1.38, 30, t.h - 1.9, 0.62], [0.3, 1.42, 40, t.h - 2.8, 0.55], [-0.4, 1.2, 50, t.h * 0.55, 0.62], [-0.4, 1.3, 62, t.h * 0.5, 0.6], [0.9, 1.35, 46, t.h * 0.6, 0.55], [0.3, 1.43, 34, t.h * 0.78, 0.5]]) {
    const [bx, bz] = await toBox(page, t.x, t.z);
    cams.push({ az: Math.atan2(bx, bz) + daz, pol, dist, tx: bx, ty, tz: bz, fk });
  }
  await shoot(page, cams, 'tree');
}
if (job === 'p1') {
  const { page, ev } = await page0(FULL);
  await ev(() => window.__v2.resetView()); await sleep(1200);
  await ev(() => { const v = window.__v2; v.bus.emit('song:start', { laps: 4 }); v.persona.capture(); v.bus.emit('song:over', { why: 'end' }); });
  await sleep(3500);
  const vis = await ev(() => ({ v: window.__v2.persona.visitor, pts: window.__v2.persona.visitorPts() }));
  console.log(JSON.stringify(vis).slice(0, 800));
}
await browser.close();
