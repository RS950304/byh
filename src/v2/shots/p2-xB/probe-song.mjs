// xB 放歌探针：雪人对望的一问一答（gaze:beat、歪头）、小住客跟着雪人视线、小桥过线（bridge:cross 与那一拍对齐）。
//   node src/v2/shots/p2-xB/probe-song.mjs   → src/v2/shots/p2-xB/probe-song.json + 12_一问一答_歪头.jpg
import fs from 'node:fs';
import puppeteer from 'puppeteer-core';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await puppeteer.launch({
  executablePath: process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: 'new', args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required', '--window-size=1600,1000'], protocolTimeout: 300000,
});
const page = await browser.newPage();
await page.setViewport({ width: 1600, height: 1000 });
const errs = [];
page.on('pageerror', (e) => errs.push('pageerror ' + e.message));
page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 300)); });
await page.evaluateOnNewDocument(() => { try { localStorage.clear(); } catch (e) { /* */ } window.WebSocket = class { addEventListener() {} removeEventListener() {} send() {} close() {} }; });
await page.goto('http://127.0.0.1:5210/v2.html?edit&capture&q=high', { waitUntil: 'load' });
await page.waitForFunction(() => window.__v2 && window.__v2.ready, { timeout: 120000 });
await sleep(1500);
const out = await page.evaluate(async () => {
  const C = await import('/src/v2/data/codec3.js');
  const v = window.__v2, OUT = 255, KI = { snow: 2, water: 3, path: 5 };
  const cxz = (n) => [-7 + ((n % 48) + 0.5) * (14 / 48), -7 + (((n / 48) | 0) + 0.5) * (14 / 48)];
  const g = new Uint8Array(2304).fill(OUT); for (let n = 0; n < 2304; n++) if (C.inside(n % 48, (n / 48) | 0)) g[n] = C.sym(KI.snow, 0);
  const seg = (x0, z0, x1, z1, hw, k) => { const vx = x1 - x0, vz = z1 - z0, L2 = vx * vx + vz * vz; for (let n = 0; n < 2304; n++) { if (g[n] === OUT) continue; const [x, z] = cxz(n), t = Math.max(0, Math.min(1, ((x - x0) * vx + (z - z0) * vz) / L2)), dx = x - x0 - vx * t, dz = z - z0 - vz * t; if (dx * dx + dz * dz <= hw * hw) g[n] = C.sym(KI[k], 0); } };
  seg(-1.5, 1.6, 5.5, 1.6, 0.32, 'path'); seg(2.6, -6.9, 2.6, 6.9, 0.3, 'water');
  const P = (kind, x, z, yaw = 0) => { const r = Math.hypot(x, z), step = ((Math.round(Math.atan2(z, x) / (Math.PI / 16)) % 32) + 32) % 32; return { kind, step, rq: Math.round(r / 0.03), yaw }; };
  const cam = v.camera.position, face = (p) => { const r = p.rq * 0.03, th = p.step * Math.PI / 16; p.yaw = Math.atan2(cam.x - r * Math.cos(th), cam.z - r * Math.sin(th)); return p; };
  v.applyCode(C.encodeBox3({ grid: g, props: [face(P('snowman', -1.9, -2.6)), face(P('snowman', -3.1, -1.9)), P('guest', -3.4, -3.1), P('tree', 0.5, 3.5), P('lamp', 4.5, 3.0)], speed: 1 }));
  await new Promise((r) => setTimeout(r, 2000));
  const log = { gaze: [], cross: [], props: [], tilt: {}, follow: 0, stepOfs: null };
  const B = v.bus;
  B.on('gaze:beat', (e) => log.gaze.push({ id: e.id, other: e.other, when: +e.when.toFixed(3), answer: +e.answer.toFixed(3) }));
  B.on('bridge:cross', (e) => log.cross.push({ ...e, t: +v.audio.now().toFixed(3), pos: +v.ctx.pos().toFixed(3) }));
  B.on('react:result', () => {});
  B.on(B.names.MUSIC, (e) => { if (e.type === 'prop') log.props.push({ id: e.id, kind: e.kind, step: e.step, when: +e.when.toFixed(3) }); });
  v.autoWind();
  const res = v.getResult(), sm = v.props.filter((p) => p.type === 'snowman');
  const fox = v.props.find((p) => p.type === 'guest');
  const t0 = performance.now();
  let shotAt = null;
  await new Promise((r) => {
    const f = () => {
      for (const p of sm) log.tilt[p.id] = Math.max(log.tilt[p.id] || 0, Math.abs(p.g.userData.state.tilt || 0));
      const yaw = fox.g.userData.state.headYaw; log.foxYawMin = Math.min(log.foxYawMin ?? 9, yaw); log.foxYawMax = Math.max(log.foxYawMax ?? -9, yaw);
      if (performance.now() - t0 < 26000) requestAnimationFrame(f); else r();
    };
    requestAnimationFrame(f);
  });
  log.stepOfs = v.ctx.fx.bridges.stats().stepOfs;
  log.bridgeStep = res.bridges[0]?.step;
  log.reactions = res.reactions.filter((x) => /N19|N20|N21/.test(x.rid)).map((x) => x.key);
  log.music = v.music ? v.music.state : null;
  return log;
});
out.errs = errs;
fs.writeFileSync('src/v2/shots/p2-xB/probe-song.json', JSON.stringify(out, null, 1));
console.log(JSON.stringify({ ...out, props: out.props.slice(0, 12) }, null, 1).slice(0, 3000));
await browser.close();
