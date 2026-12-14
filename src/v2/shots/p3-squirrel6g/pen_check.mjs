// [sq4·2d] 罩子穿插 + 往外让复核：放一首歌到第 3 圈 + 渐慢停下，每帧同时量两种：
//   walk 用的球（RD 7.8、底 −0.38）和松鼠自己避让用的真实罩形（[globe·r12] lab/dome.js 的 glassR：这一高度玻璃的半径，水晶球 / 老罩形通用），记最深的那个点在哪个网格、尾巴 s 多少
import { launch, open, frames, sleep, BASE, writeJSON } from './_lib.mjs';
const phone = process.argv.includes('--phone');
const browser = await launch(phone ? 390 : 1440, phone ? 844 : 900);
const { page } = await open(browser, BASE + '?capture', { W: phone ? 390 : 1440, H: phone ? 844 : 900, phone });
await frames(page, 20); await sleep(800);
const info = await page.evaluate(async () => {
  const v = window.__v2, d = await import('/lab/dome.js'), DOME = d.DOME;
  window.__pc = { best: { sphere: -9, real: -9 }, at: {}, n: 0, push: 0, D: { name: DOME.name, H: DOME.H, p: DOME.p, glass: !!DOME.glass, seatR: v.companion.seatR } };
  const T = v.ctx.THREE, c = v.companion, inv = new T.Matrix4(), p = new T.Vector3();
  const BT = v.ctx.BASE_TOP ?? -0.38, RD = 7.8, H = DOME.H || RD, pw = DOME.p || 2;
  const tick = () => {
    const pc = window.__pc; pc.n++;
    v.caseRig.updateMatrixWorld(true); inv.copy(v.caseRig.matrixWorld).invert();
    c.group.updateMatrixWorld(true);
    const perMesh = {};
    c.group.traverse((o) => {
      if (!o.isMesh || !o.visible) return;
      const P = o.geometry.attributes.position; let mm = -9, mi = -1;
      for (let i = 0; i < P.count; i++) {
        p.fromBufferAttribute(P, i).applyMatrix4(o.matrixWorld).applyMatrix4(inv);
        const r = Math.hypot(p.x, p.z), h = p.y - BT;
        const ds = h < RD ? Math.sqrt(RD * RD - h * h) - r : -9;
        const dr = h < H ? d.glassR(h) - r : -9;
        if (ds > pc.best.sphere) { pc.best.sphere = ds; pc.at.sphere = { mesh: o.name, i, h: +h.toFixed(2), hop: c.hop }; }
        if (dr > pc.best.real) { pc.best.real = dr; pc.at.real = { mesh: o.name, i, h: +h.toFixed(2), hop: c.hop }; }
        if (dr > mm) { mm = dr; mi = i; }
      }
      perMesh[o.name] = [+mm.toFixed(3), mi];
    });
    if (c.hop.push > pc.push) { pc.push = c.hop.push; pc.at.push = { perMesh, hop: c.hop, restYaw: +c.squirrel.skin.restYaw.toFixed(3), fluff: +c.squirrel.skin.fluff.toFixed(3), bend: Array.from(c.squirrel.skin.bend, (x) => +x.toFixed(2)), side: Array.from(c.squirrel.skin.side, (x) => +x.toFixed(2)) }; }
    const ph = c.hop.push; pc.hist = pc.hist || [0, 0, 0, 0, 0]; pc.hist[Math.min(4, Math.floor(ph / 0.1))]++;
    if (!pc.stop) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  return { BT, H, pw };
});
await page.evaluate(() => window.__v2.autoWind());
await page.waitForFunction(() => { const v = window.__v2, s = v.music.song; return s && s.laps >= 3 && v.music.pos(v.audio.now()) >= s.lapStart + 64; }, { timeout: 150000 });
await page.waitForFunction(() => { const v = window.__v2, s = v.music.song; if (!s) return true; return v.music.pos(v.audio.now()) >= s.end - 1; }, { timeout: 200000 });
await sleep(2500);
const r = await page.evaluate(() => { window.__pc.stop = true; return window.__pc; });
console.log(JSON.stringify({ phone, dome: info, ...r }));
writeJSON(`pen_check_${phone ? 'phone' : 'desk'}.json`, { dome: info, ...r });
await browser.close();
