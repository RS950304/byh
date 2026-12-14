// C2 测试页的场景（纯数据，不依赖 three，node 也能跑：node src/v2/fx/wonder/check-scenes.mjs）。
// 每个场景 = 一张粗网格（codec3 符号）+ 若干步立件（每步是完整立件表；同一件 id 不变，diff 才认得）。
// 立件按（拍 step, 半径 r）摆，和壳的吸附一致：x = r·cos(step·2π/32)，z = r·sin(step·2π/32)。
// 默认机位看过去，岛的「正前方」约在第 4 拍（45°）方向；「后方」约第 20 拍。
import { GRID, OUT, KINDS, sym, cellCenter, GRID_R } from '../../data/codec3.js';

const KI = Object.fromEntries(KINDS.map((k, i) => [k, i]));
const LV = { flat: 0, terrace: 1, dig: 2 };
const A = (2 * Math.PI) / 32;
export const polar = (step, r) => [r * Math.cos(step * A), r * Math.sin(step * A)];

function makeGrid(base = 'snowgrass') {
  const g = new Uint8Array(GRID * GRID).fill(OUT);
  for (let j = 0; j < GRID; j++) for (let i = 0; i < GRID; i++) {
    const [x, z] = cellCenter(i, j);
    if (Math.hypot(x, z) < GRID_R) g[j * GRID + i] = sym(KI[base], 0);
  }
  return g;
}
function disk(g, cx, cz, rad, kind, level = 'flat', wob = 0) {
  for (let j = 0; j < GRID; j++) for (let i = 0; i < GRID; i++) {
    const n = j * GRID + i;
    if (g[n] === OUT) continue;
    const [x, z] = cellCenter(i, j);
    const a = Math.atan2(z - cz, x - cx);
    const rr = rad * (1 + wob * Math.sin(3 * a + 1.3) + wob * 0.6 * Math.sin(5 * a + 0.4));
    if (Math.hypot(x - cx, z - cz) <= rr) g[n] = sym(KI[kind], LV[level]);
  }
  return g;
}
const P = (id, kind, step, r, yaw = 0) => ({ id, kind, step, r, yaw });

export const SCENES = {
  /** 点亮：灯 → 小松 A → 小松 B（接力，暖白）；星星 → 铃兰（冷白）。雪地 */
  lit: {
    label: '点亮（灯→松→松接力；星→铃兰）',
    grid() { const g = makeGrid('snow'); disk(g, 2.1, 1.9, 1.7, 'grass', 'flat', 0.15); return g; },
    base: [P(1, 'tree', 5, 2.4, 1.2), P(2, 'tree', 7, 3.6, 2.6), P(5, 'lily', 0, 5.0, 0.6), P(6, 'stone', 10, 3.0, 1)],
    steps: [[], [P(3, 'lamp', 3, 3.3, 0.3)], [P(4, 'star', 1, 4.2, 0)]],
    shot: { target: [2.1, 1.7, 1.9], az: 0.9, pol: 1.2, dist: 17 },
  },
  /** 拆礼物：礼物挨着雪人（小雪人）、挨着小松（嫩芽）、挨着小灯（彩纸） */
  gift: {
    label: '拆礼物（雪人旁 / 松旁 / 灯旁）',
    grid() { const g = makeGrid('snow'); disk(g, 0.3, 3.6, 1.2, 'grass', 'flat', 0.2); return g; },
    base: [P(1, 'snowman', 5, 3.4, 0.4), P(2, 'gift', 4, 2.9, 0.85), P(3, 'tree', 9, 3.4, 1.5), P(4, 'gift', 8, 2.3, 0.85), P(5, 'lamp', 1, 2.1, 0.2), P(6, 'gift', 0, 3.0, 0.85)],
    steps: [[]],
    shot: { target: [2.0, 0.55, 2.0], az: 0.85, pol: 1.12, dist: 8.5 },
  },
  /** 节日树（灯路）：池边的小松长大，挨着小灯被点亮 */
  festLamp: {
    label: '节日树·灯点亮（逐层暖白）',
    grid() { const g = makeGrid('snow'); disk(g, 1.0, 2.2, 2.3, 'grass', 'flat', 0.15); disk(g, 3.35, 3.35, 1.2, 'water', 'dig', 0.1); return g; },
    base: [P(1, 'tree', 4, 3.0, 2.0), P(5, 'stone', 7, 2.6, 0.4)],
    steps: [[], [P(2, 'lamp', 6, 3.6, 0.6)]],
    shot: { target: [1.9, 2.4, 2.0], az: 0.8, pol: 1.22, dist: 20 },
  },
  /** 节日树（星路）：同一棵，星星点亮 → 冷白螺旋往上、一路转暖 */
  festStar: {
    label: '节日树·星星点亮（冷→暖螺旋）',
    grid() { const g = makeGrid('snow'); disk(g, 1.0, 2.2, 2.3, 'grass', 'flat', 0.15); disk(g, 3.35, 3.35, 1.2, 'water', 'dig', 0.1); return g; },
    base: [P(1, 'tree', 4, 3.0, 2.0), P(5, 'stone', 7, 2.6, 0.4)],
    steps: [[], [P(2, 'star', 2, 4.0, 0)]],
    shot: { target: [1.9, 2.4, 2.0], az: 0.8, pol: 1.22, dist: 20 },
  },
  /** 节日树（雪松）：站在雪上挂了霜，星星点亮 → 冷白，保持冷白 */
  festCedar: {
    label: '节日树·雪松（挂霜，冷白）',
    grid() { const g = makeGrid('snow'); disk(g, 3.35, 3.35, 1.2, 'water', 'dig', 0.1); return g; },
    base: [P(1, 'tree', 4, 3.0, 2.0), P(5, 'snowman', 7, 2.4, 0.4)],
    steps: [[], [P(2, 'star', 2, 4.0, 0)]],
    shot: { target: [1.9, 2.4, 2.0], az: 0.8, pol: 1.22, dist: 20 },
  },
  /** 极光：后方一片池塘，三个雪人冻成一大片冰，星星映亮 */
  aurora: {
    label: '极光（后方冰湖 + 三雪人 + 星星）',
    grid() { const g = makeGrid('snow'); disk(g, -2.3, -2.3, 2.05, 'water', 'dig', 0.08); return g; },
    base: [P(1, 'snowman', 20, 1.4, 0.8), P(2, 'snowman', 23, 2.34, 1.4), P(3, 'snowman', 17, 2.34, 0.2), P(6, 'tree', 26, 4.4, 1), P(7, 'stone', 13, 3.9, 0.4)],
    steps: [[], [P(4, 'star', 20, 0.45, 0)]],
    shot: { target: [-1.0, 3.2, -1.2], az: 0.75, pol: 1.22, dist: 21 },
  },
};

/** 第 k 步的完整立件表（base + 前 k 步累加） */
export function propsAt(scene, k) {
  const out = [...scene.base];
  for (let s = 0; s <= k && s < scene.steps.length; s++) out.push(...scene.steps[s]);
  return out;
}
/** 给求值器的 base */
export function baseOf(grid, props, R_Q = 0.03) {
  return { grid, props: props.map((p) => ({ id: p.id, kind: p.kind, step: p.step, rq: Math.round(p.r / R_Q), yaw: 0 })) };
}
