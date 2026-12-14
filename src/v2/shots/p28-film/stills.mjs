// [p28·拍片] 40 秒宣传短片的 12 镜静帧分镜：真页面（540×960 @2x = 1080×1920 手机竖屏）按方案 v3 摆出每一镜的代表帧，
//   合成层（霜字 / 音符 / 指尖光点 / 片尾卡）注入页面后一起截（_overlay.js）。不改产品代码。
//   node src/v2/shots/p28-film/stills.mjs [--only=K1,B2,...]   需要 dev 服务（5210）
//   产出：docs/宣传短片/分镜/NN_<镜号>.jpg（终版）+ 分镜/_raw/<镜号>*.jpg（不带合成层 / 备选）+ 分镜/_raw/stills.json
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, open, frames, sleep } from '../p3-ritual/_lib.mjs';
import { FULL, GIFT, enc, FULL_PROPS, BASE_PROPS, STAR, LAMP2, LETTER } from './_box.mjs';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../../../..');
const OUT = path.join(ROOT, 'docs/宣传短片/分镜'), RAW = path.join(OUT, '_raw');
fs.mkdirSync(RAW, { recursive: true });
const OVERLAY = fs.readFileSync(path.join(HERE, '_overlay.js'), 'utf8');
const W = 540, H = 960, BASE = 'http://127.0.0.1:5210/v2.html';
const only = ((process.argv.find((a) => a.startsWith('--only=')) || '').slice(7)).split(',').filter(Boolean);
const want = (k) => !only.length || only.includes(k);
const ORDER = ['K1', 'K2', 'K3', 'B1', 'B2', 'B3', 'W1', 'W2', 'P1', 'S1', 'R1', 'R2'];
const fin = (id) => path.join(OUT, `${String(ORDER.indexOf(id) + 1).padStart(2, '0')}_${id}.jpg`);
const repFile = path.join(RAW, 'stills.json');
const rep = fs.existsSync(repFile) ? JSON.parse(fs.readFileSync(repFile, 'utf8')) : {};
const log = (k, v) => { rep[k] = v; console.log(k, JSON.stringify(v).slice(0, 600)); fs.writeFileSync(repFile, JSON.stringify(rep, null, 1)); };
// 剪辑工具栏 / 帮助 / 提示：除 B1 外都藏（收礼页的信笺、「我也做一个」、人格卡不在这里，照常显示）
const CHROME = '#ui, #helpbtn, #toast, #howto, #invite, #sgtip, #sealcta, #dragchip, #placechip, #facechip, #songs, #rz, #sizecard';

const browser = await launch(W, H);
async function make(url = `${BASE}?capture`) {
  const { page, errs } = await open(browser, url, { phone: true, W, H });
  const ev = (fn, a) => page.evaluate(fn, a);
  await ev(() => { const w = window.__v2.welcome; if (w && w.isOpen) w.close(); });
  await page.addScriptTag({ content: OVERLAY });
  return { page, errs, ev };
}
const jpg = (page, file) => page.screenshot({ path: file, type: 'jpeg', quality: 93 });
const raw = (page, name) => jpg(page, path.join(RAW, name + '.jpg'));
/** 盒子坐标 → 机位（同 shoot-eve.mjs 的 frameOn）；jump = 直接到位不缓动 */
async function frameOn(page, { x = 0, y = 2, z = 0, dist, pol, daz = 0, az = null, jump = true }) {
  await page.evaluate(([x, y, z, dist, pol, daz, az, jump]) => {
    const v = window.__v2, a = -v.alpha, bx = x * Math.cos(a) + z * Math.sin(a), bz = -x * Math.sin(a) + z * Math.cos(a);
    v.camGoal.target.set(bx, y, bz); v.camGoal.az = az != null ? az : Math.atan2(bx, bz) + daz; v.camGoal.pol = pol; v.camGoal.dist = dist;
    if (jump) { v.cam.target.copy(v.camGoal.target); v.cam.az = v.camGoal.az; v.cam.pol = v.camGoal.pol; v.cam.dist = v.camGoal.dist; }
  }, [x, y, z, dist, pol, daz, az, jump]);
  await frames(page, 4);
}
const propsOf = (page) => page.evaluate(() => window.__v2.props.filter((p) => !p.dying).map((p) => ({ id: p.id, type: p.type, step: p.step, x: +p.x.toFixed(2), z: +p.z.toFixed(2) })));
const fxProg = (page) => page.evaluate(() => { const f = window.__v2.ctx.fx; return f && f.progress ? f.progress() : null; });
const hideChrome = (page) => page.evaluate((s) => window.__film.hide(s), CHROME);

// ———————————————— K3：倒放的终点 = 空罩子，玻璃起雾，霜字「从一只空罩子开始」 ————————————————
if (want('K3')) {
  const { page, ev } = await make();
  await ev(() => window.__v2.clear()); await ev(() => window.__v2.setLook({ bg: 3 }));
  await frames(page, 30); await sleep(2500);
  await hideChrome(page); await ev(() => window.__v2.resetView()); await sleep(1500);
  await raw(page, 'K3_raw');
  const d = await ev(() => window.__v2.domeRect());
  await ev((d) => { window.__film.clear(); window.__film.fog(d.cx, d.cy + d.r * 0.05, d.r * 0.92, d.r * 0.88, 0.75); window.__film.frost('从一只空罩子开始', { x: d.cx, y: d.cy - d.r * 0.22, size: 31 }); }, d);
  await frames(page, 3); await jpg(page, fin('K3'));
  log('K3', { dome: d });
  await page.close();
}

// ———————————————— B1：地形刷好、一件还没放；托盘升起，手指从托盘拿起「小松」按进罩子（虚影） ————————————————
if (want('B1')) {
  const { page, ev } = await make();
  await ev((c) => window.__v2.applyCode(c), enc([])); await frames(page, 30); await sleep(2500);
  await page.evaluate((s) => window.__film.hide(s), '#helpbtn, #toast, #howto, #invite, #sgtip, #sealcta, #dragchip, #placechip, #facechip, #rz, #sizecard');
  const tab = await ev(() => { const t = [...document.querySelectorAll('#ui .tab')].find((q) => q.textContent.includes('摆件')); const r = t.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
  await page.touchscreen.tap(tab.x, tab.y); await sleep(1400);
  const card = await ev(() => { const b = [...document.querySelectorAll('#ui .pc')].find((q) => q.dataset.tool === 'tree' && !q.classList.contains('off')); const r = b.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, top: r.y }; });
  await page.touchscreen.tap(card.x, card.y); await sleep(1500);
  await raw(page, 'B1_tray');
  // 按进罩子：落点 = 第 5 拍大松的位置；真实触屏按住不放 → 放置虚影。真机上手指一碰画面托盘就收成手持条，这里用 dock.setTray(true) 再升起（拍片驱动）
  const tgt = await ev(() => { const v = window.__v2; const a = (5 / 32) * Math.PI * 2, r = 3.45; const x = r * Math.cos(a), z = r * Math.sin(a); const sp = v.worldScreen(x, v.terrain.height(x, z), z); return { x: sp.x, y: sp.y, wx: x, wz: z }; });
  await page.touchscreen.touchStart(tgt.x, tgt.y + 30);
  for (let i = 1; i <= 6; i++) { await page.touchscreen.touchMove(tgt.x, tgt.y + 30 - i * 5); await sleep(40); }
  await sleep(300);
  await ev(() => window.__v2.dock.setTray(true)); await sleep(900);
  const tgt2 = await ev(([x, z]) => { const v = window.__v2; const sp = v.worldScreen(x, v.terrain.height(x, z), z); return { x: sp.x, y: sp.y }; }, [tgt.wx, tgt.wz]);
  await page.touchscreen.touchMove(tgt2.x, tgt2.y); await sleep(500);
  const held = await ev(() => ({ mode: window.__v2.mode, tool: window.__v2.tool, tray: window.__v2.dock.tray }));
  await raw(page, 'B1_held_raw');
  const trail = [];
  for (let i = 0; i <= 18; i++) { const u = i / 18, e = u * u * (3 - 2 * u); trail.push([card.x + (tgt2.x - card.x) * e + Math.sin(Math.PI * u) * 40, card.y - 14 + (tgt2.y - card.y + 14) * e - Math.sin(Math.PI * u) * 40]); }
  await ev(([x, y, tr]) => { window.__film.clear(); window.__film.finger(x, y, { ripple: 1, trail: tr }); }, [tgt2.x, tgt2.y, trail]);
  await frames(page, 2); await jpg(page, fin('B1'));
  await page.touchscreen.touchEnd(); await sleep(1500);
  await ev(() => window.__film.clear()); await raw(page, 'B1_after_release');
  log('B1', { tab, card, tgt, held, props: (await propsOf(page)).length });
  await page.close();
}


/** 每件「独立」立件头顶的屏幕位置（挂在树上的星 / 灯串 / 小鸟跟树算一件） */
const propTops = (page) => page.evaluate(() => {
  const v = window.__v2, FB = { lamp: 2.1, snowman: 1.8, stone: 0.7, gift: 0.9, tree: 5, star: 1, lily: 1, guest: 1.2 };
  const live = v.props.filter((p) => !p.dying && p.type !== 'squirrel');
  const hungOn = (p) => ['lights', 'bird', 'star'].includes(p.type) && live.some((q) => q.type === 'tree' && q.step === p.step && Math.abs(q.x - p.x) < 0.05 && Math.abs(q.z - p.z) < 0.05);
  return live.filter((p) => !hungOn(p)).map((p) => {
    const h = (p.g.userData.height || FB[p.type] || 1) * p.g.scale.y;
    const s = v.worldScreen(p.g.position.x, p.g.position.y + h + 0.35, p.g.position.z);
    return { id: p.id, type: p.type, step: p.step, x: s.x, y: s.y };
  });
});
const vec = (page, expr) => page.evaluate(new Function(`const v = window.__v2, V = v.camera.position.constructor; return (${expr});`));

// ———————————————— B2：一件件摆好，转盘转一圈依次弹响：金铃弧落光打在正经过它的那件；每件头顶一个音符；雪人旁的灯把雪人照暖 ————————————————
if (want('B2')) {
  const { page, ev } = await make();
  await ev((c) => window.__v2.applyCode(c), enc([...BASE_PROPS, LAMP2])); await frames(page, 30); await sleep(2500);
  await hideChrome(page);
  const res = await ev(() => window.__v2.getResult().reactions.map((r) => r.key));
  const variants = [];
  for (const [k, pos, pol, dist] of [['a', 20.6, 1.08, 78], ['b', 20.6, 1.18, 74], ['c', 4.6, 1.1, 76]]) {
    await ev((pos) => { const v = window.__v2; v.resetView(); v.stage.setState('playing'); v.spinTo(pos); }, pos);
    await sleep(900);
    await ev(([pol, k]) => { const v = window.__v2; v.camGoal.pol = v.cam.pol = pol; v.camGoal.dist = v.cam.dist = v.cam.dist * k; }, [pol, dist / 80]);
    await frames(page, 4);
    await sleep(600);
    // 正经过金铃弧的那件：pos ≈ 它的拍（雪人 21 拍 / 灯 20 拍；大松 5 拍）
    const hotStep = Math.round(pos);
    const hot = await ev((st) => { const v = window.__v2; const p = v.props.find((q) => !q.dying && q.step === st && q.type !== 'lights' && q.type !== 'bird'); if (!p) return null; v.stage.hit({ obj: p.g, kind: p.type, band: p.band, when: v.audio.now() }); return { id: p.id, type: p.type }; }, hotStep);
    await sleep(170);
    await raw(page, `B2_${k}_raw`);
    const tops = await propTops(page);
    const d = await ev(() => window.__v2.domeRect());
    await ev(([tops, hot, d]) => {
      const F = window.__film; F.clear();
      for (const t of tops) F.note(t.x, t.y, { k: hot && t.id === hot.id ? 1 : 0.55, s: hot && t.id === hot.id ? 1.25 : 0.9 });
      F.frost('摆在哪，就唱在哪', { x: d.cx, y: d.cy - d.r * 0.62, size: 27 });
    }, [tops, hot, d]);
    await frames(page, 2);
    await jpg(page, path.join(RAW, `B2_${k}.jpg`));
    variants.push({ k, pos, pol, dist, hot, n: tops.length });
  }
  fs.copyFileSync(path.join(RAW, 'B2_a.jpg'), fin('B2'));
  log('B2', { reactions: res, variants });
  await page.close();
}

// ———————————————— B3：钥匙特写，手指拧，盒子转起来；霜字「拧一下」 ————————————————
if (want('B3')) {
  const { page, ev } = await make();
  await ev((c) => window.__v2.applyCode(c), enc([...BASE_PROPS, LAMP2])); await frames(page, 30); await sleep(2500);
  await hideChrome(page);
  const kw = await vec(page, 'v.key.getWorldPosition(new V()).toArray()');
  const out = [];
  const cams = { a: { daz: 0.0, dist: 30, pol: 1.24, dy: 3.2 }, b: { daz: -0.3, dist: 30, pol: 1.22, dy: 3.4 }, c: { daz: 0.3, dist: 30, pol: 1.22, dy: 3.4 }, d: { daz: -0.15, dist: 36, pol: 1.2, dy: 4.2 } };
  for (const [k, c] of Object.entries(cams)) {
    await frameOn(page, { x: kw[0], y: kw[1] + c.dy, z: kw[2], dist: c.dist, pol: c.pol, daz: c.daz });
    await sleep(500);
    await raw(page, `B3_${k}_still`);
    out.push({ k, key: await ev(() => window.__v2.keyScreen()), dome: await ev(() => window.__v2.domeRect()) });
  }
  const C = cams[process.env.B3CAM || 'a'];
  const camB3 = { x: kw[0], y: kw[1] + C.dy, z: kw[2], dist: C.dist, pol: C.pol, daz: C.daz };
  await frameOn(page, camB3);
  await sleep(600);
  const ks = await ev(() => window.__v2.keyScreen()), d = await ev(() => window.__v2.domeRect());
  await raw(page, 'B3_raw');
  await ev(([ks]) => { const F = window.__film; F.clear(); F.finger(ks.x + 2, ks.y + 52, { ripple: 2 }); F.frost('拧一下', { x: innerWidth * 0.66, y: 150, size: 38, dark: true }); }, [ks]);
  await frames(page, 2); await jpg(page, fin('B3'));
  log('B3', { kw, out, ks, d });
  await page.close();
}

// ———————————————— K2：平安夜揭晓峰值（星挂上树顶那一刻起：银转金、红金灯串、金粉、大雪），树梢近景 ————————————————
// ———————————————— W1：平安夜完整因果的代表帧 = 放歌时礼物盒自己拆开（换一个机位：整棵树 + 树脚礼物） ————————————————
if (want('K2') || want('W1')) {
  const { page, ev } = await make();
  await ev((c) => window.__v2.applyCode(c), enc(FULL_PROPS.filter((p) => p !== STAR))); await frames(page, 30); await sleep(2500);
  await hideChrome(page);
  const tree = await ev(() => window.__v2.props.find((p) => p.type === 'tree' && p.step === 5).id);
  await ev(() => window.__v2.selectTool('star')); await sleep(2000);
  const crown = await ev((id) => { const v = window.__v2, V = v.camera.position.constructor, p = v.props.find((q) => q.id === id); const m = p.g.userData.mounts.top; const w = m.getWorldPosition(new V()); const h = p.g.userData.height * p.g.scale.y; return { mid: v.worldScreen(p.x, p.g.position.y + h * 0.62, p.z), w: w.toArray() }; }, tree);
  await page.touchscreen.touchStart(crown.mid.x, crown.mid.y);
  await sleep(200); await page.touchscreen.touchMove(crown.mid.x + 2, crown.mid.y + 1); await sleep(250);
  await page.touchscreen.touchEnd();
  await sleep(60);
  await ev(() => window.__v2.selectTool('look'));
  const W0 = crown.w;
  const camK2 = { x: W0[0], y: W0[1] - 2.6, z: W0[2], dist: 27, pol: 1.3, daz: 0.32 };
  const st = await ev((id) => { const v = window.__v2, r = v.getResult(); return { wonders: r.wonders.map((w) => w.key), crown: r.propStates[id] && r.propStates[id].partner && r.propStates[id].partner.crown }; }, tree);
  const prog = [];
  const t0 = Date.now();
  for (let i = 0; i < 18; i++) {
    await frameOn(page, camK2);
    const pr = await fxProg(page);
    prog.push({ i, ms: Date.now() - t0, key: pr && pr.key, u: pr && +(+pr.u).toFixed(2) });
    await raw(page, `K2_${String(i).padStart(2, '0')}`);
    await sleep(110);
  }
  log('K2', { crown, st, prog, camK2 });
  await sleep(2500);
  // W1：放歌，等礼物盒拆开（第一次过线）；机位与 K2 不同：整棵树 + 树脚礼物，两个侧向机位交替截
  await ev(() => { window.__gift = []; window.__v2.bus.on('gift:open', (e) => window.__gift.push({ ...e, t: performance.now() })); window.__v2.autoWind(); });
  const gifts = await ev(() => window.__v2.props.filter((p) => p.type === 'gift').map((p) => ({ id: p.id, step: p.step, x: p.x, z: p.z })));
  let opened = null;
  const tw = Date.now();
  for (let i = 0; i < 1500 && Date.now() - tw < 70000; i++) { opened = await ev(() => window.__gift.length ? window.__gift : null); if (opened) break; await sleep(30); }
  const g = gifts.find((q) => opened && q.id === opened[0].id) || gifts[0];
  const camA = { x: (W0[0] * 0.45 + g.x * 0.55), y: 4.0, z: (W0[2] * 0.45 + g.z * 0.55), dist: 50, pol: 1.2, daz: 1.25 };
  const camB = { ...camA, daz: -1.25 };
  const w1 = [];
  for (let i = 0; i < 12; i++) { const cm = i % 2 ? camB : camA; await frameOn(page, cm); await raw(page, `W1_${i % 2 ? 'B' : 'A'}_${String(i).padStart(2, '0')}`); w1.push(Date.now() - tw); await sleep(60); }
  log('W1', { gifts, opened, w1, camA, camB });
  // K2 的峰值：第 3 圈（top，每答一句亮上一层 + 金环），全曲最满的一段
  await ev(() => { window.__lap = -1; window.__v2.bus.on('song:lap', (e) => { window.__lap = e.lap; }); });
  const camP = { x: W0[0], y: W0[1] - 3.8, z: W0[2], dist: 36, pol: 1.29, daz: 0.38 };
  for (let i = 0; i < 2000 && Date.now() - tw < 120000; i++) { if ((await ev(() => window.__lap)) >= 2) break; await sleep(50); }
  const lapAt = Date.now() - tw;
  for (let i = 0; i < 16; i++) { await frameOn(page, camP); await raw(page, `K2p_${String(i).padStart(2, '0')}`); await sleep(220); }
  log('K2p', { lapAt, camP });
  await page.close();
}

// ———————————————— W2：盒子在转，背景换三次（炉边 → 小镇 → 窗台），借旋转做匹配剪辑：同一机位、同一转角各截一张，拼成三联 ————————————————
if (want('W2')) {
  const { page, ev } = await make();
  await ev((c) => window.__v2.applyCode(c), FULL); await frames(page, 30); await sleep(2500);
  await hideChrome(page);
  await ev(() => window.__v2.resetView()); await sleep(1200);
  const out = [];
  for (const [k, bg, pos] of [['warm', 0, 9.0], ['town', 2, 10.5], ['window', 4, 12.0]]) {
    await ev(([bg, pos]) => { const v = window.__v2; v.setLook({ bg }); v.stage.setState('playing'); v.spinTo(pos); }, [bg, pos]);
    await sleep(3500); await frames(page, 10);
    await ev((pos) => window.__v2.spinTo(pos), pos); await frames(page, 3);
    await raw(page, `W2_${k}`);
    out.push({ k, bg, pos, look: await ev(() => window.__v2.look) });
  }
  log('W2', out);
  await page.close();
}

// ———————————————— P1：雪聚成居民（小签「这只盒子像你」）→ 人格卡落定（佳音领唱人「小指挥」） ————————————————
if (want('P1')) {
  const { page, ev } = await make();
  await ev((c) => window.__v2.applyCode(c), FULL); await frames(page, 30); await sleep(2500);
  await hideChrome(page);
  await ev(() => window.__v2.resetView()); await sleep(1200);
  await ev(() => { const v = window.__v2; v.bus.emit('song:start', { laps: 4 }); v.persona.capture(); v.bus.emit('song:over', { why: 'end' }); });
  for (const [ms, n] of [[450, 'P1_snow_a'], [500, 'P1_snow_b'], [700, 'P1_snow_c']]) { await sleep(ms); await raw(page, n); }
  await sleep(1800);
  const vis = await ev(() => window.__v2.persona.visitor);
  await raw(page, 'P1_visitor_tag');
  await ev(() => window.__v2.persona.openCard());
  for (const [ms, n] of [[300, 'P1_card_fly'], [700, 'P1_card_sil'], [1000, 'P1_card_color'], [1300, 'P1_card_name']]) { await sleep(ms); await raw(page, n); }
  await sleep(2500);
  await raw(page, 'P1_card_settled');
  const st = await ev(() => window.__v2.persona.state);
  log('P1', { vis, st });
  await page.close();
}

// ———————————————— S1：写信 → 折信进信封 → 滴蜡 → 压印（图章选「树」，和收礼信封上同一枚） ————————————————
if (want('S1')) {
  const { page, ev } = await make();
  await ev((c) => window.__v2.applyCode(c), FULL); await frames(page, 30); await sleep(2500);
  await hideChrome(page);
  await ev((L) => window.__v2.setLetter(L), LETTER);
  await ev(() => window.__v2.ritual.openWrite()); await sleep(1500);
  const pick = await ev(() => { const b = [...document.querySelectorAll('#rt-stage button, #rt-write button')].find((q) => /「树」/.test(q.textContent)); if (b) b.click(); return b ? b.textContent : null; });
  await sleep(600);
  await raw(page, 'S1_write');
  await ev(() => { window.__t0 = performance.now(); window.__v2.ritual.seal(); });
  const shots = [];
  for (let i = 0; i < 28; i++) { const ms = await ev(() => Math.round(performance.now() - window.__t0)); const n = `S1_${String(i).padStart(2, '0')}_${ms}`; await raw(page, n); shots.push(n); if (ms > 5600) break; await sleep(40); }
  const T = await ev(() => window.__v2.ritual.timeline);
  log('S1', { pick, T, shots });
  await page.close();
}

// ———————————————— K1：全屏真实收礼信封（加载屏上那只，深蓝底 / 白信封 / 红蜡封「树」），放大；指尖点在蜡封上 ————————————————
if (want('K1')) {
  const page = await browser.newPage();
  await page.setViewport({ width: W, height: H, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await page.evaluateOnNewDocument(() => { try { localStorage.clear(); } catch (e) { /* */ } window.WebSocket = class { addEventListener() {} removeEventListener() {} send() {} close() {} }; });
  await page.goto(`${BASE}?capture&ff=invite#${GIFT}`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => document.querySelector('#boot .bt-env.tap'), { timeout: 240000, polling: 100 });
  await sleep(900);
  await raw(page, 'K1_env_raw');
  await page.addScriptTag({ content: OVERLAY });
  // 放大：整块加载屏按信封中心放大 1.38 倍（真实文字跟着放大）；「打开盒子 / 第一次打开要多等一会儿」那两行加载进度不进片
  const geo = await page.evaluate(() => {
    const env = document.querySelector('#boot .bt-env'), r = env.getBoundingClientRect();
    const cx = r.x + r.width / 2, cy = r.y + r.height * 0.75;
    const dy = innerHeight * 0.4 - (r.y + r.height / 2); const s = document.createElement('style'); s.textContent = `#boot { transform: translateY(${dy}px) scale(1.38); transform-origin: ${cx}px ${cy}px; }`; document.head.appendChild(s);
    const hide = [...document.querySelectorAll('#boot *')].filter((e) => (e.children.length === 0 && /打开盒子|第一次打开/.test(e.textContent)) || /bar|prog/.test(e.className || ''));
    for (const e of hide) e.style.visibility = 'hidden';
    return { r: { x: r.x, y: r.y, w: r.width, h: r.height }, hid: hide.map((e) => e.textContent) };
  });
  await sleep(300);
  const r2 = await page.evaluate(() => { const r = document.querySelector('#boot .bt-env').getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; });
  const seal = { x: r2.x + r2.w / 2, y: r2.y + r2.h * 0.5 };
  await page.evaluate((p) => window.__film.finger(p.x + 4, p.y + 6, { ripple: 2, r0: 26 }), seal);
  await frames(page, 2); await jpg(page, fin('K1'));
  // 点下去：蜡裂、金光（备选帧，不带光点）
  await page.evaluate(() => window.__film.clear());
  await page.touchscreen.tap(seal.x, seal.y);
  for (let i = 0; i < 6; i++) { await sleep(90); await raw(page, `K1_crack_${i}`); }
  log('K1', { geo, r2, seal });
  await page.close();
}

// ———————————————— R1：同一只信封 → 拆 → 读 → 拧 → 唱完，同一位居民雪聚成守盒人（小签「这只盒子的守盒人」）；R2：「我也做一个」 ————————————————
if (want('R1') || want('R2')) {
  const { page, ev } = await make(`${BASE}?capture#${GIFT}`);
  await page.waitForFunction(() => document.querySelector('.rt-env'), { timeout: 60000 }); await sleep(1500);
  await hideChrome(page);
  await raw(page, 'R1_env_on_table');
  await ev(() => window.__v2.ritual.unseal());
  await page.waitForFunction(() => window.__v2.ritual.state === 'recv-open', { timeout: 20000 }); await sleep(600);
  await raw(page, 'R1_letter_open');
  await ev(() => window.__v2.ritual.putAway()); await sleep(2000);
  await raw(page, 'R1_letter_strip');
  await ev(() => { window.__guard = null; window.__v2.bus.on('guard:shown', (e) => { window.__guard = e; }); window.__v2.autoWind(); });
  const t0 = Date.now();
  let k = 0;
  for (;;) {
    await sleep(1000);
    const g = await ev(() => window.__guard);
    if (g) break;
    if ((Date.now() - t0) % 15000 < 1000) await raw(page, `R1_song_${String(++k).padStart(2, '0')}`);
    if (Date.now() - t0 > 200000) break;
  }
  await sleep(900);
  const vis = await ev(() => window.__v2.persona.visitor);
  const tag = await ev(() => { const t = document.querySelector('#pz-tag'); return t ? { on: t.classList.contains('on'), text: t.textContent } : null; });
  await raw(page, 'R1_guard');
  fs.copyFileSync(path.join(RAW, 'R1_guard.jpg'), fin('R1'));
  const end = await ev(() => { const b = document.querySelector('#recv-end .re-make'); if (!b) return null; const r = b.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, w: r.width, vis: getComputedStyle(document.querySelector('#recv-end')).opacity }; });
  await sleep(1500);
  await raw(page, 'R2_buttons');
  if (end) { await ev((p) => { window.__film.clear(); window.__film.finger(p.x + 8, p.y + 4, { ripple: 2 }); }, end); await frames(page, 2); await raw(page, 'R2_tap_make'); }
  log('R1', { ms: Date.now() - t0, vis, tag, end });
  await page.close();
}
if (want('R2')) {
  const { page, ev } = await make();
  await ev(() => window.__v2.clear()); await ev(() => window.__v2.setLook({ bg: 3 }));
  await frames(page, 30); await sleep(2500);
  await hideChrome(page); await ev(() => window.__v2.resetView()); await sleep(1500);
  await raw(page, 'R2_empty');
  await ev(() => { const F = window.__film; F.clear(); F.dim(0.62, { grad: true }); F.endcard({ y: 0.44 }); });
  await frames(page, 2); await jpg(page, fin('R2'));
  await page.close();
}

await browser.close();
