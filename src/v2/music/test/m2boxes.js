// M2 试听 / 压力用的盒子（粗网格 + 立件，和 G 交给求值器的 base 同一个形状）：给 render-m2.mjs 和 selftest 用。
// 地面直接按粗网格画（codec3 符号 = 种类 × 3 + 高度级），立件按（拍, 半径档 rq）摆。求值用 A 线的 src/v2/react（evaluate），
// 所以这些盒子听到的反应和真页面一致；A 线改了规则，这里的反应也跟着变（各盒子注释里写的是 11-30 的求值结果）。
import { GRID, GRID_EXT, CELL, CELLS, OUT, R_Q, PROP_KINDS } from '../../contract.js';

const KI = { none: 0, grass: 1, snow: 2, water: 3, flower: 4, path: 5, snowgrass: 6 };
const LV = { flat: 0, terrace: 1, dig: 2 };
const TAU = Math.PI * 2;
/** 第 s 段的方位角范围（度）：第 k 拍在 θ = k·360/32 */
const degOf = (x, z) => ((Math.atan2(z, x) * 180) / Math.PI + 360) % 360;
/** 音高带 b 的中心半径（main.js / score.js 同式） */
export const bandR = (b) => 6.6 - ((b + 0.5) * 5.6) / 8;
export const rqOf = (r) => Math.max(0, Math.min(255, Math.round(r / R_Q)));
/** fn(x, z, r, deg) → [种类, 高度级] 或种类名 */
export function paintGrid(fn) {
  const g = new Uint8Array(CELLS).fill(OUT);
  for (let j = 0; j < GRID; j++) for (let i = 0; i < GRID; i++) {
    const x = -GRID_EXT + (i + 0.5) * CELL, z = -GRID_EXT + (j + 0.5) * CELL, r = Math.hypot(x, z);
    if (r >= 7.0) continue;
    let v = fn(x, z, r, degOf(x, z));
    if (typeof v === 'string') v = [v, 'flat'];
    g[j * GRID + i] = KI[v[0]] * 3 + LV[v[1] || 'flat'];
  }
  return g;
}
/** [种类, 拍, 音高带 或 { r }] → base 立件 */
export function propsOf(list) {
  return list.map(([kind, step, b], i) => ({ id: i + 1, kind, step, rq: rqOf(typeof b === 'object' ? b.r : bandR(b)), yaw: 0 }));
}
const inSeg = (deg, a, b) => (a <= b ? deg >= a && deg < b : deg >= a || deg < b);

/**
 * 节日树盒：草地为主，正前方一个池塘；池边一棵小松（在水边 → 滋长），旁边一盏灯（挨着 → 点亮）→ 节日树（灯点亮 = lamp 变体）。
 * 另有苔石、雪人、第二棵小松（被第一棵接力点亮）凑成一首；后方一片雪（大调，草比雪多得多）。
 */
export function festiveBox() {
  const grid = paintGrid((x, z, r, d) => {
    if (inSeg(d, 95, 150) && r > 2.6 && r < 5.4) return ['water', 'dig'];
    if (inSeg(d, 230, 290) && r > 2) return 'snow';
    if (inSeg(d, 320, 350) && r < 4) return 'flower';
    if (inSeg(d, 175, 215) && r > 4.6) return 'path';
    return 'grass';
  });
  const props = propsOf([
    ['lamp', 0, 5], ['stone', 2, 3], ['tree', 6, 4], ['stone', 9, 1],
    ['tree', 11, { r: 2.45 }], ['lamp', 12, { r: 2.2 }], ['stone', 15, 5], ['snowman', 18, 2],
    ['tree', 20, 3], ['stone', 22, 6], ['snowman', 25, 3], ['stone', 27, 1], ['lamp', 29, 4], ['tree', 31, 5],
  ]);
  return { grid, props, speed: 1 };
}

/**
 * 平安夜盒（E-p2，S-p1 R6 / R7）：节日树盒 + 一颗星挂在节日树（第 11 拍那棵小松）的树顶（同 step、rq）+ 树下一个礼物盒（第 12 拍，往里 1.2）。
 * 求值器给 top = 'eve'；草多 → 大调
 */
export function eveBox() {
  const b = festiveBox();
  const T = b.props.find((p) => p.kind === 'tree' && p.step === 11);
  const id = Math.max(...b.props.map((p) => p.id));
  return { ...b, props: [...b.props, { id: id + 1, kind: 'star', step: T.step, rq: T.rq, yaw: 0 }, { id: id + 2, kind: 'gift', step: 12, rq: T.rq - 40, yaw: 0 }] };
}

/**
 * 扩展盒（E-p3，X-A / X-B）：一条径向的小溪横穿一段环形小路 → 第 9 拍一座小桥；两棵缠灯串的小松（第 6 拍那棵还挂着星、落着一只鸟），
 * 一对挨着的雪人对望（第 24、25 拍），第 2 拍的小灯上落着一只鸟，地上一只鸟，小住客看雪人。草多 → 大调
 */
export function xBox() {
  const grid = paintGrid((x, z, r, d) => {
    if (inSeg(d, 100, 108) && r > 2.4 && r < 6.2) return ['water', 'dig'];
    if (inSeg(d, 60, 150) && r > 4.1 && r < 4.9) return 'path';
    if (inSeg(d, 230, 290) && r > 2) return 'snow';
    return 'grass';
  });
  const props = propsOf([
    ['tree', 6, 3], ['lights', 6, 3], ['star', 6, 3], ['bird', 6, 3],
    ['lamp', 2, 5], ['stone', 11, 2], ['tree', 20, 2], ['lights', 20, 2],
    ['snowman', 24, 3], ['snowman', 25, { r: bandR(3) + 0.2 }], ['bird', 2, 5], ['bird', 14, 4],
    ['gift', 7, 5], ['lily', 28, 4], ['guest', 26, 4], ['tree', 30, 5],
  ]);
  return { grid, props, speed: 1 };
}
/**
 * 指标对照用（E-p3）：给任意盒子加上扩展——地上画一段环形小路 + 一条横穿它的小溪（第 9 拍左右一座桥），
 * 前三棵小松各缠一串灯串，第一盏灯 / 第一个雪人头上落一只鸟，地上再放一只；为了不超过 36 件，从后往前拿掉同样多件非小松的立件
 */
export function addX(box) {
  const grid = Uint8Array.from(box.grid);
  for (let j = 0; j < GRID; j++) for (let i = 0; i < GRID; i++) {
    const x = -GRID_EXT + (i + 0.5) * CELL, z = -GRID_EXT + (j + 0.5) * CELL, r = Math.hypot(x, z), d = degOf(x, z);
    if (r >= 7.0) continue;
    if (inSeg(d, 100, 108) && r > 2.4 && r < 6.2) grid[j * GRID + i] = KI.water * 3 + LV.dig;
    else if (inSeg(d, 60, 150) && r > 4.1 && r < 4.9) grid[j * GRID + i] = KI.path * 3;
  }
  const props = box.props.map((p) => ({ ...p }));
  let id = Math.max(0, ...props.map((p) => p.id));
  const add = [];
  for (const t of props.filter((p) => p.kind === 'tree').slice(0, 3)) add.push({ id: ++id, kind: 'lights', step: t.step, rq: t.rq, yaw: 0 });
  for (const k of ['lamp', 'snowman']) { const h = props.find((p) => p.kind === k); if (h) add.push({ id: ++id, kind: 'bird', step: h.step, rq: h.rq, yaw: 0 }); }
  const used = new Set(props.map((p) => p.step));
  const free = [...Array(32).keys()].find((k) => !used.has((k + 13) % 32));
  add.push({ id: ++id, kind: 'bird', step: ((free ?? 0) + 13) % 32, rq: rqOf(3.2), yaw: 0 });
  let out = [...props, ...add];
  while (out.length > 36) { const i = out.map((p) => !['tree', 'lights', 'bird'].includes(p.kind) && !add.includes(p)).lastIndexOf(true); out.splice(i, 1); }
  return { ...box, grid, props: out };
}

/**
 * 极光盒：左后方一大片水（挖低），三个雪人站在水边把它冻成一大片连通的冰（≥ 40 格），一颗星星挨着冰 → 映光 → 极光。
 * 草和雪大致各半、雪略多 → 小调（极光是冷的那个）。
 */
export function auroraBox() {
  const grid = paintGrid((x, z, r, d) => {
    if (inSeg(d, 170, 250) && r > 2.2 && r < 6.2) return ['water', 'dig'];
    if (inSeg(d, 250, 360) || inSeg(d, 0, 75)) return 'snow';
    if (inSeg(d, 75, 110) && r > 4.5) return 'path';
    return 'grass';
  });
  const props = propsOf([
    ['lamp', 1, 5], ['stone', 4, 3], ['tree', 7, 4], ['stone', 10, 2], ['lamp', 13, 6],
    ['snowman', 17, { r: 3.4 }], ['snowman', 19, { r: 4.3 }], ['star', 21, { r: 2.6 }], ['snowman', 20, { r: 5.4 }],
    ['stone', 26, 1], ['tree', 28, 5], ['lily', 30, 3],
  ]);
  return { grid, props, speed: 1 };
}

/**
 * 融雪转大调：雪比草多一点（小调）。before = 不放灯；after = 两盏灯站在雪上（融掉一圈雪 → 雪少于草 → 下一圈开头转大调）。
 */
export function meltFlipBox(withLamps) {
  const grid = paintGrid((x, z, r, d) => {
    if (inSeg(d, 0, 152)) return 'grass';
    if (inSeg(d, 300, 330) && r > 3 && r < 5) return ['water', 'dig'];
    return 'snow';
  });
  const list = [
    ['tree', 1, 4], ['stone', 4, 2], ['snowman', 8, 5], ['tree', 11, 3], ['stone', 14, 5],
    ['snowman', 18, 4], ['stone', 21, 2], ['snowman', 24, 6], ['tree', 27, 3], ['stone', 30, 5],
  ];
  if (withLamps) list.push(['lamp', 19, { r: 2.4 }], ['lamp', 23, { r: 3.6 }], ['lamp', 16, { r: 4.9 }], ['lamp', 26, { r: 2.3 }], ['lamp', 14, { r: 5.6 }]);
  return { grid, props: propsOf(list), speed: 1 };
}

/** 压力盒：36 件，8 种立件轮着摆（含新三样和小住客），全岛刷满，反应、跟随音、装饰、奇观尽量都触发 */
export function stressBox() {
  const grid = paintGrid((x, z, r, d) => {
    const s = Math.floor(d / 45);
    if (s === 2 || s === 6) return r > 2 && r < 5.8 ? ['water', 'dig'] : 'snow';
    if (s === 1 || s === 5) return ['snow', r < 3 ? 'terrace' : 'flat'];
    if (s === 3) return r > 4.8 ? 'path' : 'grass';
    return [r < 2.6 ? 'flower' : 'grass', r < 3.2 ? 'terrace' : 'flat'];
  });
  const kinds = ['lamp', 'tree', 'snowman', 'star', 'lily', 'stone', 'gift', 'tree', 'snowman', 'lamp', 'guest', 'lily'];
  const list = [];
  for (let i = 0; i < 36; i++) list.push([kinds[i % kinds.length], (i * 7 + (i >> 3)) % 32, { r: 1.4 + ((i * 5) % 11) * 0.48 }]);
  return { grid, props: propsOf(list), speed: 1 };
}

/** 把求值器要的 base 补上音乐要的 band（BAND 表由调用方给，和 G 一样按 rq 取） */
export function scoreOf(box, BAND, react) {
  return { ground: { sample: () => ({ type: 'none', terrace: false }) }, props: box.props.map((p) => ({ id: p.id, kind: p.kind, step: p.step, band: BAND[p.rq] })), speed: box.speed ?? 1, react };
}
export { PROP_KINDS, TAU };

/**
 * 示范盒 + 反应：示范盒（src/v2/react/fixtures/boxes.json 的 demo，即 demo2.js 刷出来的粗网格）原样，再加 extra 件立件。
 * 默认加两盏灯：第 16 拍一盏挨着第 17 拍的小松（点亮 + 暖意，脚下的雪化掉），第 23 拍一盏挨着台地上第 21 拍的雪人（炉边 + 融雪）。
 */
export function demoBox(decodeBox3, code, extra = [['lamp', 16, { r: 2.8 }], ['lamp', 23, { r: 3.7 }]]) {
  const d = decodeBox3(code);
  if (!d.ok) throw new Error('示范盒解码失败 ' + d.error);
  const props = d.box.props.map((p, i) => ({ id: i + 1, kind: p.kind, step: p.step, rq: p.rq, yaw: 0 }));
  const more = propsOf(extra).map((p, j) => ({ ...p, id: props.length + j + 1 }));
  return { grid: d.box.grid, props: [...props, ...more], speed: d.box.speed ?? 1 };
}
