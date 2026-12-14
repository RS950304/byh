// [fixlight] 12-03 光的显示 + 树顶穿罩 复现 / 验证共用：开页、造「用户那种」满盒、量每件的最终可见高度、机位、截图。
//   node src/v2/shots/fix-light/repro.mjs …（见 repro.mjs）
import fs from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const BASE = `http://127.0.0.1:${process.env.PORT || 5210}/v2.html`;   // PORT=5299 = 修之前的快照（scratchpad/before）

export async function openPage({ W = 1920, H = 1080, dpr = 1, query = '', hash = '', mobile = false } = {}) {
  const browser = await puppeteer.launch({
    executablePath: process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: 'new',
    args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-webgl', '--enable-gpu-rasterization', '--autoplay-policy=no-user-gesture-required', `--window-size=${W},${H}`],
    protocolTimeout: 300000,
  });
  const page = await browser.newPage();
  await page.setViewport({ width: W, height: H, deviceScaleFactor: dpr, isMobile: mobile, hasTouch: mobile });
  const errs = [];
  page.on('pageerror', (e) => errs.push('pageerror ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errs.push(m.type() + ' ' + m.text().slice(0, 300)); });
  await page.evaluateOnNewDocument(() => {
    try { localStorage.clear(); localStorage.setItem('musicbox.v2.onboard', JSON.stringify({ done: true, howto: true, invite: 9 })); } catch (e) { /* */ }
    window.WebSocket = class { addEventListener() {} removeEventListener() {} send() {} close() {} };
  });
  await page.goto(`${BASE}?capture=1${query ? '&' + query : ''}${hash ? '#' + hash : ''}`, { waitUntil: 'load' });
  await page.waitForFunction('window.__v2 && window.__v2.ready', { timeout: 180000 });
  await page.addStyleTag({ content: '#hint,#toast,.howto,#howto{display:none!important}' });
  return { browser, page, errs };
}

export const frames = (page, n) => page.evaluate((n) => new Promise((r) => { let k = 0; const f = () => (++k >= n ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n);

/**
 * 「用户那种」满盒（确定性，编码成链接）：后半圈一级台地上靠罩边的两棵大松（缠灯串 + 挂星 + 礼物 = 平安夜 / 节日树），
 * 中圈几棵松（灯串、星、小鸟），前景大池 + 两个雪人（冻成一整片 → 极光），路灯、礼物、小狐狸、苔石。共 36 件以内。
 */
export async function buildBox(page) {
  return page.evaluate(async () => {
    const C = await import('/src/v2/data/codec3.js');
    const KI = Object.fromEntries(C.KINDS.map((k, i) => [k, i]));
    const g = new Uint8Array(C.GRID * C.GRID).fill(C.OUT);
    const each = (fn) => { for (let j = 0; j < C.GRID; j++) for (let i = 0; i < C.GRID; i++) { const [x, z] = C.cellCenter(i, j); if (Math.hypot(x, z) < C.GRID_R) fn(j * C.GRID + i, x, z); } };
    const B = 2 * Math.PI / 32;
    const pol = (step, r) => [r * Math.cos(step * B), r * Math.sin(step * B)];
    each((n) => { g[n] = C.sym(KI.snowgrass, 0); });
    // 台地：第 9–15 拍、半径 4.2 以外（靠罩边一圈）抬一级
    each((n, x, z) => { const a = ((Math.atan2(z, x) / B) % 32 + 32) % 32, r = Math.hypot(x, z); if (a > 8.6 && a < 15.4 && r > 4.3) g[n] = C.sym(KI.snowgrass, 1); });
    // 台地上两棵松边上的小池（节日树要 0.9 内有水）
    const disk = (cx, cz, rad, kind, lv) => each((n, x, z) => { if (Math.hypot(x - cx, z - cz) <= rad) g[n] = C.sym(KI[kind], lv); });
    { const [x, z] = pol(10.5, 5.4); disk(x, z, 0.55, 'water', 2); }
    { const [x, z] = pol(13.5, 5.4); disk(x, z, 0.55, 'water', 2); }
    // 前景大池（两个雪人冻整片 → 极光 ≥ 64 格）
    { const [x, z] = pol(26, 3.0); disk(x, z, 1.7, 'water', 2); }
    // 中圈松边的小溪
    { const [x, z] = pol(20.5, 3.6); disk(x, z, 0.5, 'water', 2); }
    { const [x, z] = pol(3.5, 3.6); disk(x, z, 0.5, 'water', 2); }
    const P = (kind, step, r) => ({ kind, step, r: Math.round(r / 0.03) * 0.03, rq: Math.round(r / 0.03), yaw: 0 });
    const props = [
      // 靠罩边台地上的大松：灯串 + 星 + 路灯 + 礼物
      P('tree', 10, 5.85), P('lights', 10, 5.85), P('star', 10, 5.85), P('lamp', 11, 4.6), P('gift', 9, 5.3),
      P('tree', 14, 5.85), P('lights', 14, 5.85), P('star', 14, 5.85), P('lamp', 13, 4.6), P('gift', 15, 5.3),
      P('tree', 12, 6.3), P('lights', 12, 6.3),
      // 中圈：节日树 + 星（平安夜） + 礼物
      P('tree', 20, 4.2), P('lights', 20, 4.2), P('star', 20, 4.2), P('lamp', 21, 3.2), P('gift', 19, 3.6),
      P('tree', 4, 4.2), P('lights', 4, 4.2), P('star', 4, 4.2), P('lamp', 3, 3.0),
      P('tree', 0, 2.4), P('lights', 0, 2.4), P('bird', 0, 2.4),
      P('tree', 7, 6.0), P('star', 7, 6.0),
      // 前景池 + 雪人 → 结冰 → 极光
      P('snowman', 24, 4.9), P('snowman', 28, 4.9), P('snowman', 26, 1.2),
      P('guest', 23, 2.0), P('stone', 30, 5.0), P('gift', 2, 5.2),
    ];
    const code = C.encodeBox3({ grid: g, props, speed: 1 });
    const e = window.__v2.applyCode(code);
    return { code, err: e && (e.message || String(e)), n: props.length };
  });
}

export async function settle(page, ms = 1500) {
  await frames(page, 30);
  await page.evaluate(() => window.__v2.settle());
  await sleep(ms);
  await frames(page, 10);
}

/**
 * 每件立件「最终可见」的外形相对玻璃内表面的余量：遍历它组里所有可见网格（含挂上的星、灯串、小鸟这些独立立件本身），
 * 按真实世界矩阵取顶点（含滋长 ×1.25、整件缩放、台地高度），算「这一高度玻璃半径 − 离轴距离」（[globe·r12] 原 RD − |p − 罩心|）。负数 = 穿出玻璃。
 * 精灵 / 光点层（PointsMaterial 等）另报（它们不是几何体积）。
 */
export async function measure(page) {
  return page.evaluate(async () => {
    const T = await import('/lab/terrain.js'), D = await import('/lab/dome.js');   // [globe·r12] 余量按真实罩形（glassR），不再按 RD 半球
    const v = window.__v2;
    const out = [], P = new v.camera.position.constructor();
    for (const p of v.props) {
      if (p.dying) continue;
      p.g.updateMatrixWorld(true);
      let minGap = Infinity, top = -Infinity, at = null;
      p.g.traverse((o) => {
        if (!o.visible || !o.geometry || !o.geometry.attributes.position || o.isSprite || o.isPoints) return;
        let vis = true; for (let q = o; q; q = q.parent) if (!q.visible) { vis = false; break; }
        if (!vis) return;
        const a = o.geometry.attributes.position, dr = o.geometry.drawRange, n0 = dr ? dr.start : 0, n1 = dr && Number.isFinite(dr.count) ? Math.min(a.count, dr.start + dr.count) : a.count;
        const idx = o.geometry.index;
        const step = Math.max(1, Math.floor((n1 - n0) / 6000));
        if (idx && dr && Number.isFinite(dr.count)) {
          for (let k = dr.start; k < Math.min(idx.count, dr.start + dr.count); k += step) { P.fromBufferAttribute(a, idx.getX(k)).applyMatrix4(o.matrixWorld); const gap = D.glassR(P.y - T.BASE_TOP) - Math.hypot(P.x, P.z); if (gap < minGap) { minGap = gap; at = o.name || o.type; } top = Math.max(top, P.y); }
        } else {
          for (let k = n0; k < n1; k += step) { P.fromBufferAttribute(a, k).applyMatrix4(o.matrixWorld); const gap = D.glassR(P.y - T.BASE_TOP) - Math.hypot(P.x, P.z); if (gap < minGap) { minGap = gap; at = o.name || o.type; } top = Math.max(top, P.y); }
        }
      });
      const st = p.g.userData.state || {};
      out.push({ id: p.id, type: p.type, step: p.step, r: +p.r.toFixed(2), y: +p.g.position.y.toFixed(2), scale: +p.g.scale.x.toFixed(3), fit: p.fitScale, growMax: p.growMax, grow: st.grow != null ? +(+st.grow).toFixed(2) : null, top: +top.toFixed(2), gap: +minGap.toFixed(3), at });
    }
    return out;
  });
}

/** 机位（盒子坐标：az/pol/dist/target 直接写 camGoal） */
export async function setCam(page, c) {
  await page.evaluate((c) => { const v = window.__v2; if (c.reset) v.resetView(); if (c.az != null) v.camGoal.az = c.az; if (c.pol != null) v.camGoal.pol = c.pol; if (c.dist != null) v.camGoal.dist = c.dist; if (c.target) v.camGoal.target.set(...c.target); }, c);
  await sleep(c.wait ?? 1600);
}

export async function shot(page, out, name) {
  fs.mkdirSync(out, { recursive: true });
  await frames(page, 3);
  await page.screenshot({ path: path.join(out, name + '.jpg'), type: 'jpeg', quality: 90 });
  console.log('shot', name);
}
