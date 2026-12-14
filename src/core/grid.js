// 格位几何：圈、拍、坐标、相邻。方案 §3、§5。
//
// 约定（其他模块照此对齐）：
// - 圈 ring 0..7：ring 0 是最外圈（半径 6.7，音最低），ring 7 是最内圈（半径 2.5，音最高）。
//   ring 下标 = 音阶级数下标，所以「外圈低、内圈高」。
// - 拍 step 0..31：转盘本地坐标里，step s 的角度 a = s × 2π/32，从 +z 轴转向 +x 轴量。
//   本地坐标 x = r·sin(a)，z = r·cos(a)（y 朝上，转盘在 y=0 平面）。
// - 提灯在世界坐标 +z 方向（角度 0）。转盘绕 y 轴的旋转 rotation.y(t) = −2π·t/lap，
//   从上往下看是顺时针；t 时刻在灯下的拍 = t/lap × 32。所以 step 越大越晚响。
//   若画面想把提灯放到别的方位，给转盘和提灯同时加同一个常量角即可。

export const RINGS = 8;
export const STEPS = 32;
export const CELLS = RINGS * STEPS;
export const OUTER_RADIUS = 6.7; // ring 0
export const RING_GAP = 0.6;
export const INNER_RADIUS = 2.5; // ring 7
export const STAGE_RADIUS = 2.2; // 中央舞台
export const TABLE_RADIUS = 7.2; // 转盘
export const ADJACENT_DIST = 1.35; // 相邻：中心距离严格小于它（评审 1.6：由 1.25 改为 1.35）
export const STEP_ANGLE = (2 * Math.PI) / STEPS;

export function isValidCell(ring, step) {
  return Number.isInteger(ring) && Number.isInteger(step) && ring >= 0 && ring < RINGS && step >= 0 && step < STEPS;
}

/** 圈半径。用整数运算避免 6.7−0.6×7 的浮点尾差。 */
export function ringRadius(ring) {
  return (67 - 6 * ring) / 10;
}

export function stepAngle(step) {
  return step * STEP_ANGLE;
}

export function cellIndex(ring, step) {
  return ring * STEPS + step;
}

export function cellFromIndex(i) {
  return { ring: Math.floor(i / STEPS), step: i % STEPS };
}

export function cellKey(ring, step) {
  return `${ring}:${step}`;
}

/** 格位 → 转盘本地坐标 {x, z} */
export function cellToLocal(ring, step) {
  const r = ringRadius(ring);
  const a = stepAngle(step);
  return { x: r * Math.sin(a), z: r * Math.cos(a) };
}

// 预计算 256 个格位中心
const CENTERS = Array.from({ length: CELLS }, (_, i) => {
  const { ring, step } = cellFromIndex(i);
  return cellToLocal(ring, step);
});

/**
 * 本地坐标 → 最近格位 {ring, step, dist}。按欧氏距离精确比较全部 256 格；
 * 距离相同按 ring 小、step 小优先。是否「在转盘上」由调用方用 dist 自行判断。
 */
export function localToCell(x, z) {
  let best = 0;
  let bestD = Infinity;
  for (let i = 0; i < CELLS; i++) {
    const c = CENTERS[i];
    const d = (c.x - x) ** 2 + (c.z - z) ** 2;
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  return { ...cellFromIndex(best), dist: Math.sqrt(bestD) };
}

/** 两格位中心距离。参数为 {ring, step}。 */
export function cellDistance(a, b) {
  const p = CENTERS[cellIndex(a.ring, a.step)];
  const q = CENTERS[cellIndex(b.ring, b.step)];
  return Math.hypot(p.x - q.x, p.z - q.z);
}

/** 相邻：不同格位且中心距离 < 1.35 */
export function isAdjacent(a, b) {
  if (a.ring === b.ring && a.step === b.step) return false;
  return cellDistance(a, b) < ADJACENT_DIST;
}

// 预计算相邻表（内圈更密，相邻数量更多，这是预期行为）
const NEIGHBORS = Array.from({ length: CELLS }, (_, i) => {
  const a = cellFromIndex(i);
  const out = [];
  for (let j = 0; j < CELLS; j++) {
    if (j === i) continue;
    const b = cellFromIndex(j);
    if (isAdjacent(a, b)) out.push(Object.freeze(b));
  }
  return Object.freeze(out);
});

/** 某格位的全部相邻格位（按 ring、step 升序），返回只读数组 */
export function neighborsOf(ring, step) {
  return NEIGHBORS[cellIndex(ring, step)];
}

/** 每圈一个格位的相邻数量，供文档与调试 */
export function neighborCountByRing() {
  return Array.from({ length: RINGS }, (_, r) => NEIGHBORS[cellIndex(r, 0)].length);
}
