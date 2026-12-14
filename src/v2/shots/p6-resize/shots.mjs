// [resize·r12] 调大小验收：node src/v2/shots/p6-resize/shots.mjs [--phone]
//   电脑：选中小松（控制柄 + 小卡）、整体 / 宽 / 高各拉一次（真鼠标拖柄）的前后、拖到罩边被夹住、树顶挂星跟着长高、灯放大后光跟着变、
//         撤销 / 还原 / 挪动 / 拿走 / 挂星和调大小一起用、链接往返（新页面打开大小一致）、旧链接全 1×、程序数、控制台
//   手机：点选（触屏）、选中状态、双指捏合调整体、滑条
//   需要 dev 服务（5210）。产出：本目录 <dev>_*.jpg、report_<dev>.json
import fs from 'node:fs';
import path from 'node:path';
import { launch, open, frames, sleep, BASE, HERE, shot, writeJSON } from './_lib.mjs';
import { encodeBox3, decodeBox3 } from '../../data/codec3.js';

const phone = process.argv.includes('--phone');
const W = phone ? 390 : 1440, H = phone ? 844 : 900, D = phone ? 'phone' : 'desk';
const ROOT = path.resolve(HERE, '../../../..');
const FIX = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/v2/react/fixtures/boxes.json'), 'utf8'));
const demo = decodeBox3(FIX.demo).box;
// 场景：示范盒 + 一棵前景小松（拍 20，半径 2.4）+ 一盏灯（拍 26）+ 一个礼物盒（拍 16）
const BOX = encodeBox3({ ...demo, props: [...demo.props, { kind: 'tree', step: 20, rq: 80, yaw: 0.6 }, { kind: 'lamp', step: 26, rq: 120, yaw: 0 }, { kind: 'gift', step: 16, rq: 150, yaw: 0.4 }] });
const report = { phone, checks: {}, shots: [] };
const ok = (name, v, extra) => { report.checks[name] = extra === undefined ? !!v : { ok: !!v, ...extra }; console.log(v ? 'PASS' : 'FAIL', name, extra !== undefined ? JSON.stringify(extra) : ''); };
const browser = await launch(W, H);
await browser.defaultBrowserContext().overridePermissions('http://127.0.0.1:5210', ['clipboard-read', 'clipboard-write', 'clipboard-sanitized-write']);
const ev = (page, fn, arg) => page.evaluate(fn, arg);
async function snap(page, name, clip) { const f = `${D}_${name}.jpg`; await shot(page, f, clip); report.shots.push(f); }
const progs = (page) => ev(page, () => window.__v2.ctx.renderer.info.programs.length);
/** 立件 id（按种类和拍） */
const findProp = (page, kind, step) => ev(page, ([k, s]) => { const p = window.__v2.props.find((q) => !q.dying && q.type === k && (s == null || q.step === s)); return p ? p.id : null; }, [kind, step]);
/** 立件身上的一点（屏幕）：脚上 frac × 高 */
const bodyPt = (page, id, frac = 0.45) => ev(page, ([id, f]) => { const v = window.__v2, p = v.props.find((q) => q.id === id); const h = (p.g.userData.height || 1) * p.g.scale.y; return v.worldScreen(p.x, p.g.position.y + h * f, p.z); }, [id, frac]);
const handles = (page) => ev(page, () => window.__v2.resize.handles());
const size = (page, id) => ev(page, (id) => window.__v2.propSize(id), id);
const st = (page) => ev(page, () => ({ sel: window.__v2.resize.sel ? window.__v2.resize.sel.id : null, undo: window.__v2.undoDepth, tool: window.__v2.tool, app: window.__v2.appState }));
/** 区域：选中件 + 小卡 */
async function selClip(page, pad = 40) {
  return ev(page, ([pad, W, H]) => {
    const h = window.__v2.resize.handles(), c = document.getElementById('sizecard').getBoundingClientRect();
    const f = window.__v2.selFrame(window.__v2.resize.sel.id);
    const xs = [h.s.x, h.w.x, h.h.x, c.left, c.right, ...f.ring.map((r) => r[0])], ys = [h.s.y, h.w.y, h.h.y, c.top, c.bottom, ...f.ring.map((r) => r[1])];
    const x0 = Math.max(0, Math.min(...xs) - pad), y0 = Math.max(0, Math.min(...ys) - pad), x1 = Math.min(W, Math.max(...xs) + pad), y1 = Math.min(H, Math.max(...ys) + pad);
    return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
  }, [pad, W, H]);
}
/** 真鼠标拖：从 a 到 b，分 n 步；hold = 停在 b 的时候先截一张（不松手） */
async function drag(page, a, b, { n = 14, holdShot = null } = {}) {
  await page.mouse.move(a.x, a.y); await page.mouse.down();
  for (let i = 1; i <= n; i++) { await page.mouse.move(a.x + (b.x - a.x) * i / n, a.y + (b.y - a.y) * i / n); await frames(page, 1); }
  await frames(page, 4);
  if (holdShot) await holdShot();
  await page.mouse.up(); await frames(page, 4); await sleep(380);
}
/** 镜头推到某件立件跟前（岛坐标 → 盒子坐标；立刻到位，不缓动）；dist 会被夹到罩外 */
async function focusCam(page, id, { dist = 13, up = 1.2, pol = null } = {}) {
  await ev(page, ([id, dist, up, pol]) => {
    const v = window.__v2, p = v.props.find((q) => q.id === id), V = v.camera.position.constructor;
    const t = new V(p.x, p.g.position.y + up, p.z).applyAxisAngle(new V(0, 1, 0), -v.alpha);
    if (!v.camRig._cd0) { v.camRig._cd0 = v.camRig.clampDist; v.camRig.clampDist = (x) => Math.max(2, x); }   // 特写：只在截图里放开「镜头留在罩外」
    const d = dist;
    v.camRig.shot = 'close';                         // 别让界面量尺寸时的「全景重新适配」把镜头拉回去
    for (const c of [v.camGoal, v.cam]) { c.target.copy(t); c.dist = d; if (pol != null) c.pol = pol; }
  }, [id, dist, up, pol]);
  await frames(page, 12); await sleep(250);
}
const wide = async (page) => { await ev(page, () => { const r = window.__v2.camRig; if (r._cd0) { r.clampDist = r._cd0; delete r._cd0; } window.__v2.setShot('wide'); }); await frames(page, 20); await sleep(300); };
async function tap(page, pt) {
  if (phone) await page.touchscreen.tap(pt.x, pt.y);
  else { await page.mouse.move(pt.x, pt.y); await page.mouse.down(); await page.mouse.up(); }
  await frames(page, 6); await sleep(250);
}

// ———————————————— 打开：程序数、选中 ————————————————
const { page, errs } = await open(browser, BASE + '?capture', { phone, W, H });
await ev(page, (c) => window.__v2.applyCode(c), BOX);
await frames(page, 40); await sleep(phone ? 4500 : 3500);
report.programs0 = await progs(page);
const tree = await findProp(page, 'tree', 20), lamp = await findProp(page, 'lamp', 26), gift = await findProp(page, 'gift', 16);
report.ids = { tree, lamp, gift };
await snap(page, '00_打开');
// 点一下小松 = 唱一声 + 选中（真指针，「看」工具）
const tapsBefore = await ev(page, () => window.__v2.eventLog.length);
let tapEv = 0; await ev(page, () => { window.__tapN = 0; window.__v2.bus.on('tap:prop', () => { window.__tapN++; }); });
await tap(page, await bodyPt(page, tree, 0.4));
tapEv = await ev(page, () => window.__tapN);
const s0 = await st(page);
ok('点一下：选中 + 唱一声', s0.sel === tree && tapEv === 1, { sel: s0.sel, tree, tapEv, tool: s0.tool });
void tapsBefore;
await frames(page, 20); await sleep(500);
if (!phone) {
  await snap(page, '01_选中小松');
  await snap(page, '01_选中小松_特写', { ...(await selClip(page)), scale: 1.5 });
  report.programsSel = await progs(page);
  // 悬停控制柄
  const h = await handles(page);
  await page.mouse.move(h.s.x, h.s.y); await frames(page, 6); await sleep(250);
  await snap(page, '01b_悬停斜角柄', { ...(await selClip(page)), scale: 1.5 });
  await page.mouse.move(5, 5);

  // ———————————————— 整体 / 宽 / 高：真鼠标拖柄 ————————————————
  const runAxis = async (ax, name, dx, dy) => {   // dx / dy：拖的位移（斜角柄另算方向）
    await ev(page, (id) => window.__v2.setPropSize(id, { s: 1, w: 1, h: 1 }, false), tree); await frames(page, 6);
    const before = await size(page, tree), u0 = await ev(page, () => window.__v2.undoDepth);
    await snap(page, `02_${name}_前`, await selClip(page, 60));
    const hh = await handles(page), a = hh[ax];
    if (ax === 's') {                                  // 斜角柄沿着「脚心 → 斜角」那条线动：顺着它拖
      const F = (await ev(page, (id) => window.__v2.selFrame(id), tree)).F, L = Math.hypot(a.x - F.x, a.y - F.y);
      dx = (a.x - F.x) / L * 60; dy = (a.y - F.y) / L * 60;
    }
    let mid = null;
    await drag(page, a, { x: a.x + dx, y: a.y + dy }, { holdShot: async () => { mid = await handles(page); await snap(page, `02_${name}_拖动中`, await selClip(page, 60)); } });
    const after = await size(page, tree), u1 = await ev(page, () => window.__v2.undoDepth);
    await snap(page, `02_${name}_后`, await selClip(page, 60));
    // 柄跟手：拖动中柄离指针不远（没碰到上限时 < 6px）
    const follow = Math.hypot(mid[ax].x - (a.x + dx), mid[ax].y - (a.y + dy));
    const onGrid = [after.s, after.w, after.h].every((v) => Math.abs(Math.round(v * 25) - v * 25) < 1e-6);
    const others = ['s', 'w', 'h'].filter((k) => k !== ax).every((k) => after[k] === before[k]);
    ok(`拖${name}柄`, after[ax] !== before[ax] && others && onGrid && u1 === u0 + 1 && follow < 8, { before: before[ax], after: after[ax], follow: +follow.toFixed(1), undo: [u0, u1], scale: after.scale });
    return after;
  };
  await runAxis('s', '整体', 46, -46);
  await runAxis('w', '宽', 40, 0);
  await runAxis('h', '高', 0, -70);
  // 非等比特写（法线 / 光照 / 雪顶）：同一机位，1× / 宽 1.6 高 0.6 / 宽 0.6 高 1.6；不选中（只看立件本身）
  const snowman = await findProp(page, 'snowman'), stone = await findProp(page, 'stone');
  await ev(page, () => window.__v2.resize.clear());
  const closeClip = async (id, w = 560, h = 420) => { const c = await ev(page, (id) => { const v = window.__v2, p = v.props.find((q) => q.id === id); return v.worldScreen(p.x, p.g.position.y + 0.6 * (p.g.userData.height || 1), p.z); }, id); return { x: Math.max(0, Math.min(W - w, c.x - w / 2)), y: Math.max(0, Math.min(H - h, c.y - h / 2)), width: w, height: h }; };
  for (const [id, nm, up, dist, cw, chh] of [[tree, '小松', 2.6, 13, 760, 640], [gift, '礼物盒', 0.4, 5, 760, 560], [snowman, '雪人', 0.8, 6, 760, 560], [stone, '苔石', 0.3, 5, 760, 560]]) {
    await focusCam(page, id, { dist, up, pol: nm === '苔石' ? 0.95 : null });
    for (const [z, tag] of [[{ s: 1, w: 1, h: 1 }, '1x'], [{ s: nm === '小松' ? 1 : 1.3, w: 1.6, h: 0.6 }, '宽1.6高0.6'], [{ s: nm === '小松' ? 1 : 1.3, w: 0.6, h: 1.6 }, '宽0.6高1.6']]) {
      await ev(page, ([id, z]) => window.__v2.setPropSize(id, z, false), [id, z]); await frames(page, 10); await sleep(250);
      await snap(page, `03_${nm}_${tag}`, { ...(await closeClip(id, cw, chh)) });
    }
    await ev(page, (id) => window.__v2.setPropSize(id, { s: 1, w: 1, h: 1 }, false), id);
  }
  await wide(page);

  // ———————————————— 放大到罩边被夹住 ————————————————
  // 靠外的小松（拍 23，半径 4.5）：斜角柄一直往外拉，到边（玻璃罩 / 岛沿，取先碰到的）停住，柄带阻尼
  await ev(page, (c) => window.__v2.applyCode(c), encodeBox3({ ...demo, props: [...demo.props, { kind: 'tree', step: 23, rq: 150, yaw: 0.3 }] }));
  await frames(page, 30); await sleep(800);
  const edge = await findProp(page, 'tree', 23);
  await ev(page, (id) => window.__v2.select(id), edge); await frames(page, 10); await sleep(300);
  const limE = await ev(page, (id) => window.__v2.sizeLimits(id), edge);
  await snap(page, '04_罩边_前', await selClip(page, 80));
  const he = await handles(page);
  let midE = null;
  const Fe = (await ev(page, (id) => window.__v2.selFrame(id), edge)).F, Le = Math.hypot(he.s.x - Fe.x, he.s.y - Fe.y);
  const tgtE = { x: he.s.x + (he.s.x - Fe.x) / Le * 260, y: he.s.y + (he.s.y - Fe.y) / Le * 260 };
  await drag(page, he.s, tgtE, { n: 20, holdShot: async () => { midE = { h: await handles(page), size: await size(page, edge), lim: await ev(page, () => document.getElementById('rz').classList.contains('lim')), chip: await ev(page, () => document.querySelector('.rz-chip').textContent) }; await snap(page, '04_罩边_夹住_拖动中', await selClip(page, 80)); await snap(page, '04_罩边_夹住_全景'); } });
  const afterE = await size(page, edge);
  const fitE = await ev(page, (id) => { const v = window.__v2, p = v.props.find((q) => q.id === id); return { tight: p.tight }; }, edge);
  await snap(page, '04_罩边_松手', await selClip(page, 80));
  const rubber = Math.hypot(midE.h.s.x - tgtE.x, midE.h.s.y - tgtE.y) > 60;   // 手指拉出去 260 像素，柄停在上限附近（阻尼）
  ok('拉到边：停在上限（> 1×）、柄有阻尼、提示到边了', limE.s > 1.04 && limE.s < 1.8 && midE.size.s <= limE.s + 1e-6 && afterE.s <= limE.s + 1e-6 && afterE.s > 1 && midE.lim && /到边/.test(midE.chip) && rubber, { limS: +limE.s.toFixed(3), mid: +midE.size.s.toFixed(3), after: afterE.s, chip: midE.chip, gapPx: +Math.hypot(midE.h.s.x - tgtE.x, midE.h.s.y - tgtE.y).toFixed(0), tight: fitE.tight });
  // 放进罩里的检查：调大后整件轮廓仍在罩内（lab/props.js propFits）
  const fitsAll = await ev(page, () => window.__v2.props.filter((p) => !p.dying).every((p) => { const L = window.__v2.sizeLimits(p.id); return L.s >= p.size.s - 1e-6 && L.w >= p.size.w - 1e-6 && L.h >= p.size.h - 1e-6; }));
  ok('调大后没有一件超出罩内上限', fitsAll);

  // ———————————————— 树顶挂星跟着长高 ————————————————
  await ev(page, (c) => window.__v2.applyCode(c), BOX); await frames(page, 30); await sleep(600);
  const t2 = await findProp(page, 'tree', 20);
  const starTop = async (tid) => ev(page, (id) => { const v = window.__v2, s = v.props.find((q) => q.type === 'star' && !q.dying); const p = v.props.find((q) => q.id === id); const m = p.g.userData.mounts.top; const w = m.getWorldPosition(new v.camera.position.constructor()); const sb = s.g.children[0]; const sw = sb.getWorldPosition(new v.camera.position.constructor()); return { treeTop: +w.y.toFixed(3), star: +sw.y.toFixed(3), dx: +Math.hypot(sw.x - w.x, sw.z - w.z).toFixed(3) }; }, tid);
  // 拿星星工具点在小松上 = 挂上（真指针）
  await ev(page, () => window.__v2.selectTool('star'));
  await tap(page, await bodyPt(page, t2, 0.6));
  await ev(page, () => window.__v2.selectTool('look'));
  await frames(page, 40); await sleep(900);
  const hung = await ev(page, () => window.__v2.props.some((q) => q.type === 'star' && !q.dying));
  const st0 = await starTop(t2);
  await ev(page, (id) => window.__v2.select(id), t2); await frames(page, 6);
  await snap(page, '05_挂星_前', await selClip(page, 80));
  await snap(page, '05_挂星_前_全景');
  const ht = await handles(page);
  await drag(page, ht.h, { x: ht.h.x, y: ht.h.y - 60 });
  await frames(page, 30); await sleep(700);
  const st1 = await starTop(t2);
  await snap(page, '05_挂星_树长高后', await selClip(page, 80));
  ok('树顶挂星跟着树高走', hung && st1.treeTop > st0.treeTop + 0.3 && Math.abs((st1.star - st1.treeTop) - (st0.star - st0.treeTop)) < 0.12 && st1.dx < 0.1, { st0, st1, hung });
  // 挪树：星跟着挪；撤销挪树；撤销调高
  const moveTarget = await ev(page, () => window.__v2.worldScreen(0.6, 0.2, 2.2));   // 往岛中间挪（按在树脚附近，脚跟着指针走，不会被拖出岛）
  const tb = await bodyPt(page, t2, 0.06);
  await ev(page, () => window.__v2.selectTool('grass'));          // 拿着刷子按在立件上拖 = 挪它（「看」下拖是转视角）
  await ev(page, (id) => window.__v2.select(id), t2);
  await drag(page, tb, moveTarget, { n: 16 });
  await frames(page, 30); await sleep(700);
  const moved = await ev(page, (id) => { const p = window.__v2.props.find((q) => q.id === id); return { step: p.step, x: +p.x.toFixed(2), z: +p.z.toFixed(2), size: { ...p.size } }; }, t2);
  const st2 = await starTop(t2), selKept = (await st(page)).sel;
  ok('挪动调过大小的树：大小不变、星跟着走、仍选着', moved.step !== 20 && moved.size.h > 1 && st2.dx < 0.1 && selKept === t2, { moved, st2, selKept });
  await ev(page, () => window.__v2.selectTool('look'));
  await snap(page, '05_挂星_挪树后');
  const u = async () => { await ev(page, () => window.__v2.undo()); await frames(page, 20); await sleep(300); };
  await u();
  const back1 = await ev(page, (id) => { const p = window.__v2.props.find((q) => q.id === id); return p && { step: p.step, size: { ...p.size } }; }, t2);
  await u();
  const back2 = await ev(page, (id) => { const p = window.__v2.props.find((q) => q.id === id); return p && { step: p.step, size: { ...p.size } }; }, t2);
  const st3 = await starTop(t2);
  ok('撤销：先撤挪动（大小还在），再撤调高（回 1×），星仍挂着', back1.step === 20 && back1.size.h > 1 && back2.size.h === 1 && st3.dx < 0.1, { back1, back2, st3 });

  // ———————————————— 还原 / 撤销还原 / 拿走 ————————————————
  const gift2 = await findProp(page, 'gift', 16), lamp2 = await findProp(page, 'lamp', 26);   // 换过盒子：id 重取
  await ev(page, (id) => window.__v2.select(id), gift2); await frames(page, 6);
  await ev(page, (id) => window.__v2.setPropSize(id, { s: 1.4, w: 1.2, h: 0.8 }), gift2); await frames(page, 6);
  const uR0 = await ev(page, () => window.__v2.undoDepth);
  await page.click('.rz-reset'); await frames(page, 6);
  const afterReset = await size(page, gift2), uR1 = await ev(page, () => window.__v2.undoDepth);
  await u();
  const undoReset = await size(page, gift2);
  ok('还原 = 一步撤销', afterReset.s === 1 && afterReset.w === 1 && afterReset.h === 1 && uR1 === uR0 + 1 && undoReset.s === 1.4 && undoReset.w === 1.2 && undoReset.h === 0.8, { afterReset, undoReset });
  // 滑条：一次滑动 = 一步
  await ev(page, (id) => window.__v2.select(id), gift2); await frames(page, 6);
  const sl = await ev(page, () => { const r = document.querySelector('.rz-row[data-ax="w"] input').getBoundingClientRect(); return { x0: r.left + 9, x1: r.right - 9, y: r.top + r.height / 2 }; });
  const uS0 = await ev(page, () => window.__v2.undoDepth), w0 = (await size(page, gift2)).w;
  const thumbX = sl.x0 + (sl.x1 - sl.x0) * (w0 - 0.6) / 1.0;
  await drag(page, { x: thumbX, y: sl.y }, { x: thumbX + 60, y: sl.y }, { n: 10 });
  const w1 = (await size(page, gift2)).w, uS1 = await ev(page, () => window.__v2.undoDepth);
  await snap(page, '06_滑条_宽', await selClip(page, 40));
  ok('滑条：一次滑动 = 一步撤销，值在档上', w1 > w0 && uS1 === uS0 + 1 && Math.abs(Math.round(w1 * 25) - w1 * 25) < 1e-6, { w0, w1, undo: [uS0, uS1] });
  // 拿走（拖出岛）：选中取消，撤销回来大小还在
  const gp = await bodyPt(page, gift2, 0.3);
  await ev(page, () => window.__v2.selectTool('grass'));
  await drag(page, gp, { x: 30, y: 60 }, { n: 12 });
  await frames(page, 30); await sleep(500);
  const gone = await ev(page, (id) => !window.__v2.props.some((q) => q.id === id && !q.dying), gift2), selAfterRemove = (await st(page)).sel;
  await u();
  const giftBack = await size(page, gift2);
  ok('拿走调过大小的立件：取消选中；撤销回来大小还在', gone && selAfterRemove === null && giftBack && giftBack.w === w1 && giftBack.s === 1.4, { gone, selAfterRemove, giftBack });
  await ev(page, () => window.__v2.selectTool('look'));

  // ———————————————— 取消选中：空白处 / Esc / 切工具 / 开始演奏 ————————————————
  const reselect = async () => { await ev(page, (id) => window.__v2.select(id), lamp2); await frames(page, 4); };
  await reselect(); await tap(page, { x: 60, y: 80 }); const c1 = (await st(page)).sel;
  await reselect(); await page.keyboard.press('Escape'); await frames(page, 3); const c2 = (await st(page)).sel;
  await reselect(); await ev(page, () => document.querySelector('.pc[data-tool="snow"]').click()); await frames(page, 3); const c3 = (await st(page)).sel;
  await ev(page, () => window.__v2.selectTool('look'));
  await reselect(); await ev(page, () => window.__v2.autoWind()); await frames(page, 10); const c4 = (await st(page)).sel;
  await ev(page, () => window.__v2.stopSong()); await frames(page, 30); await sleep(1500);
  ok('取消选中：点空白 / Esc / 切工具 / 开始演奏', c1 === null && c2 === null && c3 === null && c4 === null, { c1, c2, c3, c4 });

  // ———————————————— 灯放大后光跟着变 ————————————————
  await ev(page, (c) => window.__v2.applyCode(c), BOX); await frames(page, 30); await sleep(600);
  const l2 = await findProp(page, 'lamp', 26);
  const lampState = () => ev(page, (id) => { const v = window.__v2, p = v.props.find((q) => q.id === id); const L = v.scene.children.filter((o) => o.isPointLight).find((o) => Math.hypot(o.position.x - p.x, o.position.z - p.z) < 1e-3); const S = v.ctx.terrain; return { lightY: +(L.position.y - p.g.position.y).toFixed(3), intensity: +L.intensity.toFixed(2), distance: +L.distance.toFixed(2) }; }, l2);
  const lampClip = async () => { const w = 900, h = 640; return { x: (W - w) / 2, y: Math.max(0, (H - h) / 2 - 60), width: w, height: h }; };
  await ev(page, (id) => window.__v2.resize.clear(), l2); await frames(page, 6);
  await focusCam(page, l2, { dist: 10, up: 0.9, pol: 1.0 });   // 往下看一点：灯脚下的光池看得见
  const L0 = await lampState();
  await snap(page, '07_灯_1x', await lampClip());
  await ev(page, (id) => window.__v2.setPropSize(id, { s: 1.6, w: 1, h: 1 }, false), l2); await frames(page, 12); await sleep(400);
  const L1 = await lampState();
  await snap(page, '07_灯_1.6x', await lampClip());
  await ev(page, (id) => window.__v2.setPropSize(id, { s: 0.7, w: 1, h: 1 }, false), l2); await frames(page, 12); await sleep(400);
  const L2 = await lampState();
  await snap(page, '07_灯_0.7x', await lampClip());
  await ev(page, (id) => window.__v2.setPropSize(id, { s: 1.2, w: 0.7, h: 1.6 }, false), l2); await frames(page, 12); await sleep(400);
  const L3 = await lampState();
  await snap(page, '07_灯_窄高', await lampClip());
  // 光晕是圆的（精灵按几何平均缩放）
  const haloRound = await ev(page, (id) => { const v = window.__v2, p = v.props.find((q) => q.id === id); const s = p.g.children.find((o) => o.isSprite); s.onBeforeRender(v.ctx.renderer, v.scene, v.camera); const e = s.matrixWorld.elements; return [Math.hypot(e[0], e[1], e[2]), Math.hypot(e[4], e[5], e[6])].map((x) => +x.toFixed(3)); }, l2);
  ok('灯放大：灯芯升高、光更强更远；缩小反之；非等比时光晕仍是圆的', L1.lightY > L0.lightY * 1.5 && L1.intensity > L0.intensity * 1.4 && L1.distance > L0.distance && L2.intensity < L0.intensity && Math.abs(haloRound[0] - haloRound[1]) < 1e-3, { L0, L1, L2, L3, haloRound });
  await ev(page, (id) => window.__v2.setPropSize(id, { s: 1, w: 1, h: 1 }, false), l2);
  await wide(page);
}

// ———————————————— 音乐 / 求值 / 人格不受大小影响 ————————————————
{
  await ev(page, (c) => window.__v2.applyCode(c), BOX); await frames(page, 20);
  const pick = async () => ev(page, () => { const v = window.__v2; const sc = v.buildScore(); return JSON.stringify({ base: v.getBase(), props: sc.props, react: v.getResult() && v.getResult().derived ? Object.keys(v.getResult()) : null }); });
  const a = await pick();
  await ev(page, () => { for (const p of window.__v2.props.filter((q) => !q.dying)) window.__v2.setPropSize(p.id, { s: 1.4, w: 0.8, h: 1.3 }, false); });
  const b = await pick();
  ok('调大小不改编曲 / 求值输入', a === b);
}

// ———————————————— 链接往返（新页面打开大小一致）+ 旧链接全 1× ————————————————
{
  await ev(page, (c) => window.__v2.applyCode(c), BOX); await frames(page, 20);
  const g = await findProp(page, 'gift', 16), t = await findProp(page, 'tree', 20), l = await findProp(page, 'lamp', 26);
  await ev(page, ([g, t, l]) => { window.__v2.setPropSize(g, { s: 1.4, w: 0.8, h: 1.2 }); window.__v2.setPropSize(t, { s: 0.8, w: 1.3, h: 1.5 }); window.__v2.setPropSize(l, { s: 1.6 }); }, [g, t, l]);
  const url = await ev(page, () => window.__v2.copyLink());
  const mine = await ev(page, () => window.__v2.props.filter((q) => !q.dying).map((q) => ({ kind: q.type, step: q.step, rq: Math.round(q.r / 0.03), size: { ...q.size }, scale: q.g.scale.toArray().map((x) => +x.toFixed(4)) })));
  const p2 = await open(browser, url.replace(/^https?:\/\/[^/]+\/v2\.html/, BASE) , { phone, W, H });
  await frames(p2.page, 30); await sleep(2500);
  const theirs = await p2.page.evaluate(() => ({ app: window.__v2.appState, props: window.__v2.props.filter((q) => !q.dying).map((q) => ({ kind: q.type, step: q.step, rq: Math.round(q.r / 0.03), size: { ...q.size }, scale: q.g.scale.toArray().map((x) => +x.toFixed(4)) })) }));
  const key = (q) => `${q.kind}:${q.step}:${q.rq}`;
  const same = mine.length === theirs.props.length && mine.every((m) => { const o = theirs.props.find((q) => key(q) === key(m)); return o && o.size.s === m.size.s && o.size.w === m.size.w && o.size.h === m.size.h && o.scale.every((v, i) => Math.abs(v - m.scale[i]) < 1e-3); });
  ok('链接往返：收礼页（新页面）打开，大小与缩放一致', same && theirs.app === 'receive', { n: mine.length, app: theirs.app, url: url.length, sized: theirs.props.filter((q) => q.size.s !== 1 || q.size.w !== 1 || q.size.h !== 1).map((q) => [q.kind, q.size]) });
  await snap(p2.page, '08_收礼页_调过大小');
  report.errsRecv = p2.errs.slice(0, 10);
  // 收礼页不能选中
  const pr = await p2.page.evaluate(() => { const v = window.__v2, p = v.props.find((q) => q.type === 'gift'); return v.select(p.id); });
  ok('收礼页点立件不出控制柄', pr === null, { pr });
  await p2.page.close();
  // 旧链接
  const p3 = await open(browser, BASE + '#' + FIX.demo, { phone, W, H });
  await frames(p3.page, 20);
  const old = await p3.page.evaluate(() => window.__v2.props.filter((q) => !q.dying).every((q) => q.size.s === 1 && q.size.w === 1 && q.size.h === 1 && q.g.scale.toArray().every((v) => Math.abs(v - q.fitScale) < 1e-6)));
  const reenc = await p3.page.evaluate(() => window.__v2.encode());
  ok('旧链接：照常打开，全部 1×', old, { reencodeSame: reenc === FIX.demo });
  await p3.page.close();
}

// ———————————————— 手机：触屏点选、选中状态、双指捏合 ————————————————
if (phone) {
  await ev(page, (c) => window.__v2.applyCode(c), BOX); await frames(page, 30); await sleep(1500);
  const t = await findProp(page, 'tree', 20);
  await tap(page, await bodyPt(page, t, 0.4));
  const s1 = await st(page);
  await frames(page, 20); await sleep(500);
  await snap(page, '01_手机_选中小松');
  // 热区 ≥ 44px
  const hit = await ev(page, () => [...document.querySelectorAll('.rz-h')].map((b) => { const r = b.getBoundingClientRect(); return [r.width, r.height]; }));
  ok('手机：点一下选中；控制柄热区 ≥ 44px', s1.sel === t && hit.every(([w, h]) => w >= 44 && h >= 44), { sel: s1.sel, hit });
  // 双指捏合（Puppeteer 多点触摸：每根手指一个 TouchHandle）：两指落在小松身上，张开
  const c = await bodyPt(page, t, 0.45);
  const s0 = await size(page, t), u0 = await ev(page, () => window.__v2.undoDepth);
  const cam0 = await ev(page, () => ({ ...window.__v2.camGoal, target: null }));
  const f1 = await page.touchscreen.touchStart(c.x - 4, c.y); await frames(page, 2);
  const f2 = await page.touchscreen.touchStart(c.x + 22, c.y + 6); await frames(page, 2);
  for (let i = 1; i <= 12; i++) { await f1.move(c.x - 4 - i * 2.4, c.y - i); await f2.move(c.x + 22 + i * 2.8, c.y + 6 + i); await frames(page, 1); }
  await frames(page, 3);
  await snap(page, '02_手机_捏合中');
  await f2.end(); await f1.end();
  await frames(page, 10); await sleep(400);
  const s2 = await size(page, t), u1 = await ev(page, () => window.__v2.undoDepth);
  const cam1 = await ev(page, () => ({ ...window.__v2.camGoal, target: null }));
  await snap(page, '02_手机_捏合后');
  ok('手机：双指捏合调整体（不转视角、一步撤销、在档上）', s2.s > s0.s && s2.w === s0.w && s2.h === s0.h && u1 === u0 + 1 && Math.abs(cam1.dist - cam0.dist) < 1e-3 && Math.abs(Math.round(s2.s * 25) - s2.s * 25) < 1e-6, { s0: s0.s, s2: s2.s, undo: [u0, u1], dist: [cam0.dist, cam1.dist] });
  // 滑条调高
  const sl = await ev(page, () => { const r = document.querySelector('.rz-row[data-ax="h"] input').getBoundingClientRect(); return { x0: r.left + 12, x1: r.right - 12, y: r.top + r.height / 2 }; });
  const tx = sl.x0 + (sl.x1 - sl.x0) * 0.4;
  const h1 = await page.touchscreen.touchStart(tx, sl.y);
  for (let i = 1; i <= 8; i++) { await h1.move(tx + i * 8, sl.y); await frames(page, 1); }
  await h1.end();
  await frames(page, 10); await sleep(400);
  const s3 = await size(page, t);
  await snap(page, '03_手机_滑条调高');
  ok('手机：滑条调高', s3.h > 1, { h: s3.h });
  // 两指在空处 = 原来的缩放视角（不调大小）
  await tap(page, { x: 30, y: 470 });                   // 画布左侧空处（上面一截是小卡）
  const s4 = await size(page, t), selAfter = (await st(page)).sel;
  const g1 = await page.touchscreen.touchStart(40, 480), g2 = await page.touchscreen.touchStart(100, 500);
  for (let i = 1; i <= 8; i++) { await g1.move(40 - i * 3, 480); await g2.move(100 + i * 3, 500); await frames(page, 1); }
  await g2.end(); await g1.end();
  await frames(page, 6);
  const cam2 = await ev(page, () => window.__v2.camGoal.dist);
  const s5 = await size(page, t);
  ok('手机：没选中时双指照旧是缩放视角', s5.s === s4.s && selAfter === null && Math.abs(cam2 - cam1.dist) > 1e-3, { selAfter, s4: s4.s, s5: s5.s, dist: [cam1.dist, cam2] });
}

report.programsEnd = await progs(page);
ok('着色器程序数不变（82）', report.programs0 === 82 && report.programsEnd === 82 && (report.programsSel == null || report.programsSel === 82), { p0: report.programs0, sel: report.programsSel, end: report.programsEnd });
report.errs = errs.slice(0, 20);
ok('控制台无报错', errs.length === 0, { n: errs.length });
writeJSON(`report_${D}.json`, report);
const fails = Object.entries(report.checks).filter(([, v]) => !(v === true || (v && v.ok)));
console.log(`\n${Object.keys(report.checks).length - fails.length}/${Object.keys(report.checks).length} 通过`);
await browser.close();
