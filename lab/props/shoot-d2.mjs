// D2 立件验收截图 + 实测（第六轮 M2）。需要 dev 服务在 127.0.0.1:5210。
//   node lab/props/shoot-d2.mjs <输出目录> [--only 名字前缀] [--perf] [--stall]
//   不带 --perf/--stall 时只拍图；带了只跑实测（写 perf.json / stall.json）
//   --box：改开 v2.html（1920×1080、默认机位 wide），在前排放一只小住客，拍「蜷着（静）/ 坐着（拧了钥匙）」两张全屏 + 狐狸周围 1:1 裁切
import fs from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

const args = process.argv.slice(2);
const out = args[0];
if (!out) { console.error('缺少输出目录'); process.exit(1); }
const has = (k) => args.includes('--' + k);
const only = (() => { const i = args.indexOf('--only'); return i >= 0 ? args[i + 1] : null; })();
fs.mkdirSync(out, { recursive: true });

const L = [1.15, 0.55];   // 旁边那盏灯
export const SHOTS = [
  // 小松（v2：缩 0.8 + 雪顶；灯串 builder 画）
  ['tree_0_normal', 'tree', {}],
  ['tree_1_frost_half', 'tree', { frost: 0.5 }],
  ['tree_2_frost_full_cedar', 'tree', { frost: 1 }],
  ['tree_3_grown', 'tree', { grow: 1 }],
  ['tree_4_lit_warm', 'tree', { lit: 1, tone: 0, litProg: 1 }],
  ['tree_5_lit_warm_prog_half_tiers', 'tree', { lit: 1, tone: 0, litProg: 0.5, litMode: 0 }],
  ['tree_6_lit_cold_spiral_half', 'tree', { lit: 1, tone: 1, litProg: 0.5, litMode: 1 }],
  ['tree_7_lit_cold_to_warm_mid', 'tree', { lit: 1, tone: 0.5, litProg: 1, litMode: 1 }],
  ['tree_8_festive_lamp_grown_lit', 'tree', { grow: 1, lit: 1, tone: 0, litProg: 1 }],
  ['tree_9_festive_cedar_frost_grown_cold', 'tree', { grow: 1, frost: 1, lit: 1, tone: 1, litProg: 1, litMode: 1 }],
  ['tree_10_eve_redgold', 'tree', { grow: 1, lit: 1, litProg: 1, fest: 1 }],
  // 铃兰
  ['lily_0_normal', 'lily', {}],
  ['lily_1_frost', 'lily', { frost: 1 }],
  ['lily_2_grown', 'lily', { grow: 1 }],
  ['lily_3_lit_warm', 'lily', { lit: 1, tone: 0, litProg: 1 }],
  ['lily_4_lit_cold', 'lily', { lit: 1, tone: 1, litProg: 1 }],
  ['lily_5_lit_relay_half', 'lily', { lit: 1, tone: 0, litProg: 0.5 }],
  ['lily_6_grown_lit_frost', 'lily', { grow: 1, lit: 1, tone: 1, frost: 1 }],
  ['lily_7_eve_redgold', 'lily', { grow: 1, lit: 1, fest: 1 }],
  ['lily_8_cross_nod_u035', 'lily', {}, { cross: 0.35 }],
  ['lily_9_cross_nod_u065', 'lily', {}, { cross: 0.65 }],
  ['lily_10_side', 'lily', {}, { yaw: Math.PI / 2 }],
  // 小住客（小红狐）
  ['guest_0_curled_sleep', 'guest', { pose: 0 }],
  ['guest_1_curled_side', 'guest', { pose: 0 }, { yaw: -1.2 }],
  ['guest_2_half', 'guest', { pose: 0.5, ear: 0.6 }],
  ['guest_3_sit_listen', 'guest', { pose: 1, ear: 1 }],
  ['guest_4_sit_side', 'guest', { pose: 1, ear: 1 }, { yaw: -1.3 }],
  ['guest_5_sit_look_lamp', 'guest', { pose: 1, ear: 1 }, { lamp: L, look: 'lamp' }],
  ['guest_6_curled_peek_lamp', 'guest', { pose: 0, ear: 0.5 }, { lamp: L, look: 'lamp' }],
  ['guest_7_cross_ears', 'guest', { pose: 1, ear: 0.2 }, { cross: 0.3 }],
  // 小住客精装（第七轮 E）：近景，新旧对照用（--only fox）
  ['fox_0_curl_close', 'guest', { pose: 0 }, { frame: [0.03, 0.2, 0.05, 0.5, 0.95, 0.35, 1.12] }],
  ['fox_1_curl_close_front', 'guest', { pose: 0 }, { yaw: 1.1, frame: [0.03, 0.2, 0.05, 0.5, 0.95, 0.35, 1.12] }],
  ['fox_2_curl_lamp', 'guest', { pose: 0 }, { yaw: 0.8, lamp: [-0.9, -0.55], frame: [0.03, 0.2, 0.05, 0.5, 0.95, 0.35, 1.12] }],
  ['fox_3_sit_front', 'guest', { pose: 1, ear: 1 }, { frame: [0, 0.6, 0.02, 1.25, 0.9, 0.05, 1.08] }],
  ['fox_4_sit_34', 'guest', { pose: 1, ear: 1 }, { yaw: -0.55, frame: [0, 0.6, 0.02, 1.25, 0.9, 0.05, 1.08] }],
  ['fox_5_sit_side', 'guest', { pose: 1, ear: 1 }, { yaw: -1.4, frame: [0, 0.6, 0.02, 1.25, 1.0, 0.05, 1.08] }],
  ['fox_6_sit_head', 'guest', { pose: 1, ear: 1 }, { yaw: -0.4, frame: [0, 0.93, 0.12, 0.56, 0.56, 0.05, 1.1] }],
  ['fox_7_sit_lamp', 'guest', { pose: 1, ear: 1 }, { yaw: -0.3, lamp: [-0.95, 0.35], look: 'lamp', frame: [0, 0.6, 0.02, 1.25, 0.9, 0.05, 1.08] }],
  // 雪人
  ['snowman_0_normal', 'snowman', {}],
  ['snowman_1_frost', 'snowman', { frost: 1 }],
  ['snowman_2_hearth_look_lamp', 'snowman', { hearth: 1 }, { lamp: L, look: 'lamp', yaw: 0.2 }],
  ['snowman_3_hearth_close', 'snowman', { hearth: 1 }, { lamp: L, look: 'lamp', yaw: 0.2, frame: [0.12, 1.3, 0.05, 0.95, 1.1, 0.55, 1.12] }],
  ['snowman_4_hearth_off_with_lamp', 'snowman', {}, { lamp: L, yaw: 0.2 }],
];

const browser = await puppeteer.launch({
  executablePath: process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: 'new',
  args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-webgl', '--enable-gpu-rasterization', '--window-size=1920,1080'],
  protocolTimeout: 300000,
});
const errs = [];
const page = await browser.newPage();
await page.setViewport({ width: has('perf') || has('stall') ? 1920 : 1280, height: has('perf') || has('stall') ? 1080 : 960, deviceScaleFactor: 1 });
page.on('pageerror', (e) => errs.push('pageerror ' + e.message));
page.on('response', (r) => { if (r.status() >= 400) errs.push('http ' + r.status() + ' ' + r.url()); });
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errs.push(m.type() + ' ' + m.text().slice(0, 600)); });
await page.evaluateOnNewDocument(() => { try { localStorage.clear(); } catch (e) { /* */ } window.WebSocket = class { addEventListener() {} removeEventListener() {} send() {} close() {} }; });   // 关掉 vite 热更新：别的线改文件时页面不重载
if (has('box')) {
  // —— 真盒子里的小住客：默认机位、玩家看到的尺度 ——
  await page.setViewport({ width: 1920, height: 1080, deviceScaleFactor: 1 });
  await page.goto('http://127.0.0.1:5210/v2.html?capture=1&q=high', { waitUntil: 'load' });
  await page.waitForFunction('window.__v2 && window.__v2.ready === true', { timeout: 120000 });
  await page.addStyleTag({ content: '#hint,#toast{display:none!important}' });
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  await sleep(1500);
  const at = (process.env.FOX_AT || '0.2,2.9').split(',').map(Number);
  console.log('pickable', await page.evaluate(() => window.__v2.modules.pickable.join(',')));
  await page.evaluate(() => window.__v2.selectTool('guest'));
  // 从 at 起找一个「点得到地面、不在立件 / 钥匙上」的点（同 shoot-v2 的 bareStart）
  const pt = await page.evaluate(([x, z]) => {
    const v = window.__v2, s = v.worldScreen(x, v.terrain.height(x, z), z);
    for (let d = 0; d < 200; d += 6) for (const [dx, dy] of [[d, 0], [0, d], [-d, 0], [0, -d], [d, d], [-d, d]]) { const h = v.hitTest(s.x + dx, s.y + dy); if (h.ground && h.prop == null && !h.key) return { x: s.x + dx, y: s.y + dy }; }
    return s;
  }, at);
  await page.mouse.move(pt.x, pt.y); await sleep(200);
  await page.mouse.click(pt.x, pt.y);
  await sleep(600);
  console.log('placed', await page.evaluate(() => window.__v2.props.map((p) => p.type).join(',')));
  await page.evaluate(() => window.__v2.selectTool('grass'));
  await page.mouse.move(5, 5);
  // 朝向：放下时是随机的；拍图时转成「侧对相机偏 0.6」，两次运行可比（FOX_YAW 可改）
  const info = await page.evaluate((dy) => {
    const v = window.__v2, p = v.props.find((q) => q.type === 'guest');
    if (!p) return null;
    const c = v.camera.position; p.g.rotation.y = Math.atan2(c.x - p.g.position.x, c.z - p.g.position.z) + dy;
    return { id: p.id, x: +p.x.toFixed(2), z: +p.z.toFixed(2) };
  }, +(process.env.FOX_YAW || 0.6));
  if (!info) { console.log('没放上小住客'); process.exit(1); }
  await sleep(1500);
  const crop = async (name) => {
    const sc = await page.evaluate((id) => window.__v2.propScreen(id), info.id);
    await page.screenshot({ path: path.join(out, name + '_full.jpg'), type: 'jpeg', quality: 92 });
    const w = 320, h = 240, x = Math.max(0, Math.round(sc.x - w / 2)), y = Math.max(0, Math.round(sc.y - h * 0.6));
    await page.screenshot({ path: path.join(out, name + '_crop.png'), type: 'png', clip: { x, y, width: w, height: h } });
    return { x: Math.round(sc.x), y: Math.round(sc.y) };
  };
  const res = { fox: info };
  res.curl = await crop('box_0_curl');
  const kk = await page.evaluate(() => window.__v2.keyScreen()); await page.mouse.click(kk.x, kk.y);
  await sleep(2600);
  res.pose = await page.evaluate((id) => +window.__v2.props.find((q) => q.id === id).g.userData.state.pose.toFixed(2), info.id);
  res.sit = await crop('box_1_sit');
  fs.writeFileSync(path.join(out, 'box.json'), JSON.stringify(res, null, 1));
  console.log(JSON.stringify(res));
  if (errs.length) console.log('errors', JSON.stringify(errs.slice(0, 20), null, 1));
  await browser.close();
  process.exit(0);
}
await page.goto('http://127.0.0.1:5210/lab/props/d2.html', { waitUntil: 'load' });
await page.waitForFunction('window.__d2 && window.__d2.ready === true', { timeout: 120000 });
const frames = (n) => page.evaluate((n) => new Promise((r) => { let k = 0; const f = () => (++k >= n ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n);
const save = (name, dataUrl) => fs.writeFileSync(path.join(out, name), Buffer.from(dataUrl.split(',')[1], 'base64'));

if (has('stall')) {
  const res = await page.evaluate(() => window.__d2.stall({ pre: true, n: 12 }));
  fs.writeFileSync(path.join(out, 'stall.json'), JSON.stringify(res, null, 1));
  console.log(JSON.stringify(res));
} else if (has('perf')) {
  const res = await page.evaluate(() => window.__d2.perf());
  fs.writeFileSync(path.join(out, 'perf.json'), JSON.stringify(res, null, 1));
  console.log(JSON.stringify(res));
} else {
  await frames(5);
  await page.evaluate(() => window.__d2.setTime(1.3));
  for (const [name, kind, st, opts] of SHOTS) {
    if (only && !name.startsWith(only)) continue;
    await page.evaluate((k, s, o) => window.__d2.show(k, s, o || {}), kind, st, opts);
    await frames(3);
    save(name + '.jpg', await page.evaluate(() => window.__d2.grab()));
  }
  if (!only || 'all'.startsWith(only) || only.startsWith('all')) {
    await page.evaluate(() => window.__d2.all(0));
    await frames(3);
    save('all_scene.jpg', await page.evaluate(() => window.__d2.grab()));
  }
}
if (errs.length) console.log('errors', JSON.stringify(errs.slice(0, 20), null, 1));
await browser.close();
