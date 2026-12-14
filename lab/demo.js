import { rng as _rng } from './util.js';
import { DOME, islandR, profileAt, domeFits } from './dome.js';

/**
 * 罩形对比用：立件按当前罩形走现有放置规则（整个包围体装进罩子）。放不下就照提示「往中间挪」到允许半径；
 * 连罩心都放不下就不摆。结果记在 DEMO_NOTES 里供图注。
 */
export const DEMO_NOTES = [];
if (typeof window !== 'undefined' && !window.__demoNotes) window.__demoNotes = DEMO_NOTES;   // 图注用（测量脚本读；只认页面主实例）
function placeFit(terrain, addProp, type, x, z, yaw, animate) {
  const p = addProp(type, x, z, yaw, false);
  const prof = profileAt(p.g);
  let res = domeFits(prof, x, z, terrain.height(x, z));
  if (!res.ok) {
    const d = Math.hypot(x, z);
    for (let k = 0; k < 6 && !res.ok && res.maxR > 0.05; k++) {
      const s = Math.max(0, res.maxR - 0.05) / d;
      const nx = x * s, nz = z * s;
      res = domeFits(prof, nx, nz, terrain.height(nx, nz));
      if (res.ok) { p.x = nx; p.z = nz; p.g.position.set(nx, terrain.height(nx, nz), nz); DEMO_NOTES.push(`${type} 顶罩，往中间挪 ${(d - Math.hypot(nx, nz)).toFixed(1)}`); }
    }
    if (!res.ok) { p.dying = true; p.t = 0; p.g.visible = false; DEMO_NOTES.push(`${type} 放不下（高 ${prof.h.toFixed(2)}），按规则不摆`); return null; }
  }
  if (animate) { p.t = 0; p.g.scale.setScalar(0.001); }
  return p;
}
// 示范场景：全部用笔刷刷出来（与手刷走同一个 stamp）
// 一块一级台地（左后），一条从台地流下来的溪流和石岸，溪边一片花丛，右半边雪地；
// 大树站在台地右侧的平地上（不叠在台地顶，免得顶罩），灯在池边，雪人在雪地里
export function runDemo({ terrain, addProp, settle, animate = false }) {
  DEMO_NOTES.length = 0;
  if (DOME.island) return runIslandDemo({ terrain, addProp, settle, animate });
  const jobs = [];
  const line = (tool, pts, r, amt, spacing = 0.25) => {
    for (let k = 0; k < pts.length - 1; k++) {
      const [x0, z0] = pts[k], [x1, z1] = pts[k + 1];
      const d = Math.hypot(x1 - x0, z1 - z0), n = Math.max(1, Math.ceil(d / (r * spacing)));
      for (let s = 0; s < n; s++) { const t = s / n; jobs.push(() => terrain.stamp(tool, x0 + (x1 - x0) * t, z0 + (z1 - z0) * t, r, amt)); }
    }
    const [xe, ze] = pts[pts.length - 1];
    jobs.push(() => terrain.stamp(tool, xe, ze, r, amt));
    jobs.push(() => terrain.endStroke());
  };
  const dab = (tool, x, z, r, amt, times = 1) => { for (let k = 0; k < times; k++) jobs.push(() => terrain.stamp(tool, x, z, r, amt)); };

  // 1 草：满铺
  for (let z = -6.6; z <= 6.6; z += 0.9) line('grass', [[-7, z], [7, z]], 1.3, 0.5);
  // 2 台地：几笔叠成不规则平台，上面再垒一小层
  for (const [x, z, r] of [[-2.7, -2.6, 2.3], [-3.8, -1.2, 1.8], [-1.7, -4.0, 1.6], [-4.0, -3.6, 1.8], [-1.8, -1.7, 1.5]]) dab('raise', x, z, r, 0.1, 5);
  // 3 池塘：先挖低
  // 4 溪流：台地顶 → 坎边 → 跌下 → 汇入池塘
  line('water', [[-3.0, -2.6], [-2.4, -1.7], [-1.6, -0.9], [-0.9, -0.2], [-0.3, 0.6], [0.4, 1.3], [1.1, 1.9]], 0.5, 0.55);
  dab('water', 1.35, 2.05, 1.15, 0.5, 3);
  dab('water', 0.8, 2.4, 0.8, 0.5, 2);
  // 5 半边雪地（右后方）+ 台地顶上一层雪
  for (const [a, b] of [[[2.6, -6.4], [2.4, -2.0]], [[4.2, -5.6], [3.8, 0.5]], [[5.6, -4.0], [5.4, 3.2]], [[3.0, -1.2], [3.6, 1.2]], [[6.6, -1.5], [6.2, 2.5]], [[4.8, 1.5], [5.0, 4.2]]]) line('snow', [a, b], 1.35, 0.6);
  dab('snow', -3.2, -3.1, 1.0, 0.5, 2);
  // 6 花丛：沿溪与池边
  for (const [x, z, r] of [[-0.3, 1.3, 0.6], [0.4, 2.9, 0.6], [-0.95, 0.75, 0.5], [2.25, 2.85, 0.55], [-1.6, 0.0, 0.45], [2.6, 1.5, 0.45]]) dab('flower', x, z, r, 0.45, 2);
  // 7 一小段路：从前沿走到灯下
  line('path', [[0.2, 6.7], [0.7, 5.6], [1.5, 4.6], [2.0, 3.9]], 0.42, 0.35);
  // 8 立件
  jobs.push(() => { settle(); });
  jobs.push(() => placeFit(terrain, addProp, 'tree', 0.9, -3.0, 0.4, animate));
  jobs.push(() => placeFit(terrain, addProp, 'stone', -1.05, 0.05, 1.1, animate));
  jobs.push(() => placeFit(terrain, addProp, 'lamp', 2.15, 3.35, 0.3, animate));
  jobs.push(() => placeFit(terrain, addProp, 'snowman', 3.7, -0.5, 0.35, animate));

  if (!animate) { for (const j of jobs) j(); settle(); return Promise.resolve(); }
  return new Promise((res) => {
    let k = 0;
    const tick = () => {
      for (let s = 0; s < 6 && k < jobs.length; s++) jobs[k++]();
      if (k < jobs.length) requestAnimationFrame(tick); else res();
    };
    tick();
  });
}

// 不规则岛（罩形对比 island）：同一套内容——岛本身是一级台地（轮廓 dome.js islandR），岛外一圈低地全刷成雪；
// 溪流在岛顶从左后流到右前的湾口，跌下崖进湾里的池塘；花沿溪；岛顶右侧一小片雪；路在雪地里通到灯下。
function runIslandDemo({ terrain, addProp, settle, animate }) {
  const jobs = [];
  const line = (tool, pts, r, amt, spacing = 0.25) => {
    for (let k = 0; k < pts.length - 1; k++) {
      const [x0, z0] = pts[k], [x1, z1] = pts[k + 1];
      const d = Math.hypot(x1 - x0, z1 - z0), n = Math.max(1, Math.ceil(d / (r * spacing)));
      for (let s = 0; s < n; s++) { const t = s / n; jobs.push(() => terrain.stamp(tool, x0 + (x1 - x0) * t, z0 + (z1 - z0) * t, r, amt)); }
    }
    const [xe, ze] = pts[pts.length - 1];
    jobs.push(() => terrain.stamp(tool, xe, ze, r, amt));
    jobs.push(() => terrain.endStroke());
  };
  const dab = (tool, x, z, r, amt, times = 1) => { for (let k = 0; k < times; k++) jobs.push(() => terrain.stamp(tool, x, z, r, amt)); };
  const inset = (x, z) => islandR(Math.atan2(z, x)) - Math.hypot(x, z);   // >0 在岛内
  const grid = (step, f) => { for (let z = -7; z <= 7; z += step) for (let x = -7; x <= 7; x += step) if (Math.hypot(x, z) < 6.95) f(x, z); };

  // 1 岛：台地按轮廓填满
  grid(0.45, (x, z) => { if (inset(x, z) >= 0.45) dab('raise', x, z, 0.7, 0.12, 6); });
  jobs.push(() => terrain.endStroke());
  // 2 草：岛顶
  grid(0.6, (x, z) => { if (inset(x, z) >= 0.2) dab('grass', x, z, 0.9, 0.5); });
  // 3 岛外雪地：一圈低地全刷雪
  grid(0.55, (x, z) => { if (inset(x, z) <= -0.35) dab('snow', x, z, 0.85, 0.6); });
  jobs.push(() => terrain.endStroke());
  // 4 池塘：湾里挖低（自动蓄水）
  dab('dig', 2.7, 4.75, 1.15, 0.12, 7);
  dab('dig', 2.0, 4.6, 0.8, 0.12, 5);
  dab('dig', 3.4, 4.6, 0.8, 0.12, 5);
  jobs.push(() => terrain.endStroke());
  // 5 溪流：岛顶左后 → 湾口跌下
  line('water', [[-2.6, -2.2], [-1.9, -1.2], [-1.1, -0.4], [-0.2, 0.6], [0.7, 1.6], [1.5, 2.6], [2.1, 3.4]], 0.5, 0.55);
  // 6 岛顶右侧一小片雪
  for (const [a, b] of [[[2.6, -3.6], [3.4, -0.6]], [[3.8, -2.8], [4.2, 0.2]]]) line('snow', [a, b], 1.1, 0.6);
  // 7 花：沿溪
  for (const [x, z, r] of [[-0.4, 1.2, 0.6], [0.4, 2.4, 0.55], [-1.0, 0.7, 0.5], [1.6, 1.4, 0.5], [-1.7, -0.2, 0.45], [-2.2, -2.9, 0.45]]) dab('flower', x, z, r, 0.45, 2);
  // 8 小路：雪地里从前沿走到灯下
  line('path', [[-0.6, 6.75], [-0.2, 6.2], [0.6, 5.9]], 0.42, 0.35);
  // 9 立件
  jobs.push(() => { settle(); });
  jobs.push(() => placeFit(terrain, addProp, 'tree', 0.9, -3.0, 0.4, animate));
  jobs.push(() => placeFit(terrain, addProp, 'stone', -1.05, 0.05, 1.1, animate));
  jobs.push(() => placeFit(terrain, addProp, 'lamp', 1.0, 5.75, 0.3, animate));
  jobs.push(() => placeFit(terrain, addProp, 'snowman', 3.5, -1.6, 0.35, animate));

  if (!animate) { for (const j of jobs) j(); settle(); return Promise.resolve(); }
  return new Promise((res) => {
    let k = 0;
    const tick = () => {
      for (let s = 0; s < 12 && k < jobs.length; s++) jobs[k++]();
      if (k < jobs.length) requestAnimationFrame(tick); else res();
    };
    tick();
  });
}

// —— 随机刷（第二轮任务三）：模拟不同类型的用户，同一 kind + seed 结果确定 ——
// 笔触按真实手刷折算：落点间距 0.25 半径，每点强度 = move×0.25 + rate/60（约 60 帧/秒拖动），
// 按住不动 = 每帧 rate/60。立件先问 fits()（与界面放置同一判断），放不下就跳过。
const TOOL_K = {
  grass: { rate: 1.1, move: 0.34 }, flower: { rate: 0.9, move: 0.3 }, snow: { rate: 1.1, move: 0.34 },
  water: { rate: 0.8, move: 0.3, rmul: 0.75 }, path: { rate: 1.0, move: 0.32, rmul: 0.65 },
  raise: { rate: 0.75, move: 0.04 }, dig: { rate: 0.6, move: 0.04 }, erase: { rate: 1.2, move: 0.4 },
};
export const RANDOM_KINDS = ['lazy', 'newbie', 'snowwater', 'plateau', 'sparse', 'stream', 'center', 'careful'];
export const RANDOM_NAMES = { lazy: '只刷草的懒人', newbie: '乱涂的新手', snowwater: '只刷雪和水', plateau: '刷满台地', sparse: '刷得很少很空', stream: '一条长溪流', center: '中心堆满', careful: '认真布置' };

export function runRandom({ terrain, addProp, settle, fits, kind, seed }) {
  const R = _rng(seed * 7919 + RANDOM_KINDS.indexOf(kind) * 104729 + 13);
  const U = (a, b) => a + (b - a) * R();
  const pick = (arr) => arr[Math.floor(R() * arr.length) % arr.length];
  const inDisk = (rmax) => { const a = R() * 6.2832, d = rmax * Math.sqrt(R()); return [Math.cos(a) * d, Math.sin(a) * d]; };
  const stroke = (tool, pts, size, passes = 1) => {
    const T = TOOL_K[tool], r = size * (T.rmul ?? 1), amt = T.move * 0.25 + T.rate / 60;
    for (let p = 0; p < passes; p++) {
      for (let k = 0; k < pts.length - 1; k++) {
        const [x0, z0] = pts[k], [x1, z1] = pts[k + 1];
        const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, z1 - z0) / (r * 0.25)));
        for (let s = 0; s < n; s++) { const t = s / n; terrain.stamp(tool, x0 + (x1 - x0) * t, z0 + (z1 - z0) * t, r, amt); }
      }
      terrain.endStroke();
    }
  };
  const hold = (tool, x, z, size, frames) => { const T = TOOL_K[tool]; for (let f = 0; f < frames; f++) terrain.stamp(tool, x, z, size * (T.rmul ?? 1), T.rate / 60); terrain.endStroke(); };
  // 随手一笔：起点 + 平滑转向的折线，夹在岛内
  const wander = (len, rmax = 6.4, start = null, turn = 0.6, step = 0.35) => {
    let [x, z] = start || inDisk(rmax * 0.85); let a = R() * 6.2832; const pts = [[x, z]];
    for (let s = 0; s < len / step; s++) {
      a += (R() - 0.5) * turn;
      let nx = x + Math.cos(a) * step, nz = z + Math.sin(a) * step;
      if (Math.hypot(nx, nz) > rmax) { a += Math.PI * 0.7; nx = x + Math.cos(a) * step; nz = z + Math.sin(a) * step; }
      x = nx; z = nz; pts.push([x, z]);
    }
    return pts;
  };
  // 来回涂抹（懒人填满）：之字形扫过一个区域
  const scrub = (tool, cx, cz, w, h, size, rows, ang = 0) => {
    const ca = Math.cos(ang), sa = Math.sin(ang), pts = [];
    for (let k = 0; k <= rows; k++) {
      const v = -h / 2 + (h * k) / rows, u0 = k % 2 ? w / 2 : -w / 2, u1 = -u0;
      for (const u of [u0, u1]) pts.push([cx + u * ca - v * sa + U(-0.2, 0.2), cz + u * sa + v * ca + U(-0.2, 0.2)]);
    }
    stroke(tool, pts.filter(([x, z]) => Math.hypot(x, z) < 6.9), size);
  };
  const props = [];
  const put = (type, x, z) => {
    const yaw = type === 'snowman' ? null : R() * 6.2832;
    if (fits && !fits(type, x, z)) return false;
    props.push([type, x, z, yaw]);
    return true;
  };
  const tryPut = (type, rmax, tries = 6) => { for (let k = 0; k < tries; k++) { const [x, z] = inDisk(rmax); if (put(type, x, z)) return true; } return false; };

  switch (kind) {
    case 'lazy': { // 只刷草：大笔刷来回涂几大片，不一定涂满
      const n = 2 + Math.floor(R() * 3);
      for (let k = 0; k < n; k++) { const [x, z] = inDisk(3.5); scrub('grass', x, z, U(4, 9), U(3, 6), U(1.5, 2.2), 3 + Math.floor(R() * 3), R() * 3); }
      if (R() < 0.5) tryPut('tree', 4);
      break;
    }
    case 'newbie': { // 乱涂：每笔随机工具、随机大小，立件随手点
      const tools = ['grass', 'grass', 'flower', 'snow', 'water', 'path', 'raise', 'dig', 'flower', 'snow'];
      const n = 12 + Math.floor(R() * 8);
      for (let k = 0; k < n; k++) {
        const t = pick(tools), size = U(0.5, 2.0);
        if (t === 'raise' || t === 'dig') { if (R() < 0.5) hold(t, ...inDisk(5), size, 40 + Math.floor(R() * 80)); else stroke(t, wander(U(2, 6)), size, 3); }
        else stroke(t, wander(U(2, 9)), size);
      }
      for (let k = 0, m = 3 + Math.floor(R() * 5); k < m; k++) tryPut(pick(['tree', 'stone', 'lamp', 'snowman', 'lamp', 'stone']), 6, 2);
      break;
    }
    case 'snowwater': { // 只刷雪和水
      for (let k = 0, n = 3 + Math.floor(R() * 3); k < n; k++) { const [x, z] = inDisk(3.5); scrub('snow', x, z, U(4, 8), U(3, 6), U(1.2, 2.0), 3, R() * 3); }
      for (let k = 0, n = 2 + Math.floor(R() * 3); k < n; k++) stroke('water', wander(U(3, 8), 6, null, 0.5), U(0.6, 1.4));
      if (R() < 0.6) tryPut('snowman', 5);
      break;
    }
    case 'plateau': { // 刷满台地：抬高大面积，再随手铺草
      for (let k = 0, n = 5 + Math.floor(R() * 4); k < n; k++) stroke('raise', wander(U(4, 9), 6.3), U(1.4, 2.2), 4);
      scrub('grass', 0, 0, 12, 12, 2.0, 6, R());
      if (R() < 0.5) for (let k = 0; k < 2; k++) stroke(pick(['snow', 'flower']), wander(U(3, 6)), U(0.9, 1.6));
      tryPut('tree', 5); if (R() < 0.6) tryPut('lamp', 5);
      break;
    }
    case 'sparse': { // 刷得很少：两三笔小草，一件立件
      for (let k = 0, n = 2 + Math.floor(R() * 3); k < n; k++) stroke(pick(['grass', 'grass', 'flower', 'snow']), wander(U(1.5, 4)), U(0.45, 0.9));
      tryPut(pick(['tree', 'lamp', 'snowman', 'stone']), 4);
      break;
    }
    case 'stream': { // 一条长溪流：草铺大半 + 一笔横贯的水
      scrub('grass', U(-1, 1), U(-1, 1), U(9, 12), U(8, 11), U(1.6, 2.1), 5, R());
      const a = R() * 6.28, s = [Math.cos(a) * 6.0, Math.sin(a) * 6.0];
      const pts = [s]; let x = s[0], z = s[1], h = a + Math.PI + U(-0.4, 0.4);
      for (let k = 0; k < 40; k++) { h += U(-0.45, 0.45); x += Math.cos(h) * 0.32; z += Math.sin(h) * 0.32; if (Math.hypot(x, z) > 6.3) break; pts.push([x, z]); }
      stroke('water', pts, U(0.7, 1.2));
      if (R() < 0.6) stroke('flower', pts.slice(4, 14).map(([x, z]) => [x + 0.9, z + 0.6]), 0.6);
      tryPut('stone', 4); tryPut('tree', 5);
      break;
    }
    case 'center': { // 中心堆满：所有东西挤在 r<2.5
      for (const t of ['grass', 'flower', 'snow', 'water', 'raise', 'path', 'flower']) {
        const [x, z] = inDisk(1.5);
        if (t === 'raise') hold(t, x, z, U(1.0, 1.6), 90); else stroke(t, wander(U(2, 4), 2.5, [x, z], 1.2, 0.25), U(0.7, 1.3));
      }
      for (const t of ['tree', 'lamp', 'snowman', 'stone', 'lamp', 'tree', 'stone']) tryPut(t, 2.2, 4);
      break;
    }
    case 'careful': { // 认真布置：铺草 → 一侧台地 → 台上溪流下到池塘 → 沿溪花 → 另一侧雪 → 小路 → 立件
      const a0 = R() * 6.28, ca = Math.cos(a0), sa = Math.sin(a0);
      const P = (u, v) => [u * ca - v * sa, u * sa + v * ca];
      scrub('grass', 0, 0, 13, 13, 1.8, 8, a0);
      for (const [u, v, r] of [[-3, -2.5, 2.0], [-3.8, -0.8, 1.6], [-1.9, -3.8, 1.5]]) hold('raise', ...P(u, v), r, 160);
      hold('dig', ...P(1.4, 1.8), 1.1, 140);
      const sw = [[-3.0, -2.6], [-2.2, -1.5], [-1.2, -0.4], [-0.2, 0.6], [0.8, 1.4], [1.4, 1.8]].map(([u, v]) => P(u + U(-0.2, 0.2), v + U(-0.2, 0.2)));
      stroke('water', sw, 0.65);
      stroke('flower', sw.slice(2).map(([x, z]) => [x + 0.7 * ca, z + 0.7 * sa]), 0.55);
      for (const v of [-4, -1.5, 1]) stroke('snow', [P(3.3, v - 1.5), P(5.4, v + 1.2)], 1.4);
      stroke('path', [P(0.5, 6.4), P(1.2, 4.6), P(1.6, 3.0)], 0.6);
      put('tree', ...P(1.2, -3.0)); put('stone', ...P(-0.6, 0.3)); put('lamp', ...P(2.4, 2.6)); put('snowman', ...P(4.0, 0.0));
      break;
    }
  }
  settle();
  for (const [t, x, z, yaw] of props) addProp(t, x, z, yaw, false);
  settle();
}
