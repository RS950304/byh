// 铃兰（第六轮 M2·D2）：两片宽叶（扫掠带扭）+ 弯茎 + 一串铃（车削钟形，花边口沿，挂在细花梗上）
//   一串 5 个铃；滋长 grow 后多 2 个（从茎梢长出来），整体 ×1.25 → 7 个铃（设计稿 §5、art.md：保留铃兰，一铃一音）
//   一个网格、一个材质 = 1 次绘制调用（阴影另 1 次）；状态全是 uniform（stateFx.js），过线 = 铃从上往下依次点头
//   尺寸：总高约 0.84（岛直径 14 的 6%），主体宽约 0.42
import * as THREE from 'three';
import { PropKit, lathe, sweep, TRS, ROW, groundAO } from './kit.js';
import { stateMaterial, tag, finishTags, ST_OP, clamp01 } from './stateFx.js';
import { rng } from '../util.js';

const H = 0.84;

export function buildLily({ seed = 1, low = false } = {}) {
  const r = rng(seed * 13 + 5);
  const kit = new PropKit();
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  const LSEG = low ? 12 : 18, BSEG = low ? 8 : 12;

  // —— 两片宽叶：叶柄细、中部最宽、尖头；叶面朝外微卷，叶脉方向的竖笔 ——
  const LEAF = { row: ROW.PINE, ofs: 0.06, gloss: 0.15, snow: (p) => 0.35 * Math.min(1, p.y / 0.5) };
  const leaf = (yaw, len, wid, lean, tw) => {
    const pts = [V(0, 0.0, 0), V(0.02, len * 0.3, 0), V(0.05 + lean * 0.3, len * 0.62, 0), V(0.1 + lean, len * 0.9, 0), V(0.15 + lean * 1.4, len, 0)];
    const g = sweep(new THREE.CatmullRomCurve3(pts), {
      segs: LSEG, radial: 8, up: V(1, 0, 0),
      rw: (t) => 0.006 + wid * Math.pow(Math.sin(Math.PI * Math.min(1, t * 1.04)), 0.85) * (t < 0.12 ? t / 0.12 : 1),
      rh: (t) => 0.007 + 0.01 * (1 - t),
      twist: (t) => tw * t,
    });
    kit.add(g, { ...LEAF, ao: groundAO(0.18, 0.14) }, TRS(0, 0, 0, 0, yaw, 0));
  };
  const a0 = Math.PI * 0.7 + (r() - 0.5) * 0.3;          // 茎固定弯向本地 +x（点头轴 = 本地 z），叶围着它；整件朝向由 G 的 yaw 给
  leaf(a0, 0.64, 0.08, 0.1, 0.5);
  leaf(a0 + Math.PI * 0.62, 0.54, 0.072, 0.13, -0.4);
  // 叶脚的两片小鞘叶（深色，接地）
  for (const [k, s] of [[0, 1], [1, 0.8]]) {
    const yy = a0 + 1.4 + k * 2.6;
    const g = sweep(new THREE.CatmullRomCurve3([V(0, 0, 0), V(0.02, 0.06 * s, 0), V(0.05, 0.11 * s, 0)]), { segs: 6, radial: 6, up: V(1, 0, 0), rw: (t) => 0.03 * Math.sin(Math.PI * Math.min(1, t * 1.1 + 0.15)), rh: 0.006 });
    kit.add(g, { row: ROW.PINE, ofs: -0.1, ao: groundAO(0.2, 0.1) }, TRS(0, 0, 0, 0, yy, 0));
  }

  // —— 弯茎：从两叶之间升起，到顶往一侧弯下（铃挂在弯下的这一段） ——
    const R = V;   // 茎平面 = 本地 x–y 平面
  const stemPts = [R(0, 0, 0), R(0.0, 0.3, 0), R(0.02, 0.58, 0), R(0.08, 0.76, 0.0), R(0.2, H - 0.02, 0), R(0.34, 0.78, 0), R(0.44, 0.64, 0)];
  const stem = new THREE.CatmullRomCurve3(stemPts);
  kit.add(sweep(stem, { segs: low ? 14 : 22, radial: 6, rw: (t) => 0.012 - 0.006 * t }), { row: ROW.PINE, ofs: 0.12, gloss: 0.1, snow: 0.3 });

  // —— 铃：7 个位置，前 5 个常在（自上而下、由大到小），后 2 个是生长件（grow 时从茎梢长出） ——
  const NB = 7;
  const bell = (s) => {
    // 钟形外壁往下、口沿外翻成花边，再从口沿内侧回到顶（有厚度，口里看得见暗的内壁）
    const prof = [
      [0.0, 0.0], [0.016, -0.002], [0.03, -0.01], [0.039, -0.024], [0.043, -0.04], [0.046, -0.052],
      [0.054, -0.061], [0.062, -0.066], [0.058, -0.069], [0.046, -0.063], [0.036, -0.05], [0.032, -0.03], [0.02, -0.014], [0.0, -0.01],
    ].map(([a, b]) => [a * s, b * s]);
    return lathe(prof, BSEG, { mod: (ang, rr, y) => (y < -0.05 * s ? 1 + 0.13 * Math.cos(ang * 6) : 1) });
  };
  const PED = { row: ROW.PINE, ofs: 0.14 };
  const bells = [];
  for (let i = 0; i < NB; i++) {
    const t = 0.56 + (i / (NB - 1)) * 0.42;                    // 茎上的位置（弯下的那一段）
    const S = stem.getPointAt(t);
    const s = (i < 5 ? 1.02 - i * 0.1 : 0.56 - (i - 5) * 0.1) * 1.05;   // 大 → 小；生长出的两个是小花苞
    const side = (i % 2 ? 1 : -1) * (0.018 + r() * 0.012);
    const drop = 0.045 + 0.012 * s;
    const B = S.clone().add(R(0.012, -drop, side));             // 铃顶（花梗末端）
    const grow = i >= 5;
    const seq = i / (NB - 1);
    const pivot = S.toArray();
    const st = { op: grow ? ST_OP.GROW_BELL : ST_OP.BELL, seq };   // 花梗跟铃一起点头、一起长出（不发光）
    // 花梗：从茎上弯下来
    const pg = sweep(new THREE.CatmullRomCurve3([S.clone(), S.clone().add(R(0.012, -drop * 0.35, side * 0.6)), B.clone().add(V(0, 0.004, 0))]), { segs: 4, radial: 4, rw: 0.0042 });
    tag(kit.add(pg, PED), st, pivot);
    // 铃：口朝下，略偏向茎外侧；铃口内暖一点（ofs），点亮时内壁最亮
    const tilt = (r() - 0.5) * 0.3;
    const bg = bell(s);
    const m = new THREE.Matrix4().makeTranslation(B.x, B.y, B.z).multiply(TRS(0, 0, 0, tilt, r() * 6, tilt * 0.6));
    const g = kit.add(bg, {
      row: ROW.WHITE, gloss: 0.3,
      ofs: (p) => 0.06 + 0.12 * clamp01((B.y - p.y) / (0.066 * s) - 0.55),
      sway: 0.7, kind: 1, pivot: B.toArray(),
    }, m);
    // 发光权重：越靠口沿、越靠内壁越亮（内壁 = 离铃中轴近的那层）
    tag(g, {
      op: grow ? ST_OP.GROW_BELL : ST_OP.BELL, seq,
      glow: (p) => { const d = Math.hypot(p.x - B.x, p.z - B.z) / (0.062 * s), v = clamp01((B.y - p.y) / (0.066 * s)); return clamp01(0.45 + 0.55 * v - 0.25 * Math.max(0, d - 0.8)); },
    }, pivot);
    bells.push({ S, B, s, grow });
  }

  finishTags(kit);
  const mat = stateMaterial('lily', {
    term: 0.8, floor: 0.08, gain: 1.45, mottle: 0.07, bands: 0.5,
    // 叶：顺叶脉的竖笔；铃（WHITE）冷暖交替，冷 0.4；细件干笔轻擦
    brush: { tile: 0.8, ang: 1.3, jit: 0.25, stroke: 0.05, dry: 0.2, dryLift: 0.14, tintMot: 0, temper: [ROW.PATH, ROW.CLIFF, 0.15, 0.4] },
  });
  mat.userData.SU.uSt3.value.set(0, H, 0, 0);
  const mesh = kit.build(mat);
  const g = new THREE.Group();
  g.add(mesh);

  const SU = mat.userData.SU;
  const state = { grow: 0, frost: 0, lit: 0, tone: 0, litProg: 1, fest: 0 };
  let crossU = 0;
  const apply = () => {
    const sc = 1 + 0.25 * clamp01(state.grow);
    mesh.scale.setScalar(sc);
    SU.uSt0.value.set(clamp01(state.grow), clamp01(state.frost), clamp01(state.lit), clamp01(state.tone));
    SU.uSt1.value.set(clamp01(state.litProg), clamp01(state.fest), crossU, 0);
  };
  g.userData = {
    type: 'lily',
    height: H,
    parts: { bells: bells.map((b) => ({ pivot: b.B.toArray(), grow: b.grow })) },   // 铃是虚拟件（着色器里点头），这里只给支点
    // 点亮 = 铃自己像小灯笼（C2 的 lights.js 见 ownBulbs 就只把 lit / litProg / tone 交给 applyState，不另画灯珠）
    ownBulbs: true,
    lightAnchors: bells.filter((b) => !b.grow).map((b) => [b.B.x, b.B.y - 0.035 * b.s, b.B.z]),   // 常在的 5 个铃心（本地，未滋长）
    state,
    applyState(partial = {}) { for (const k in partial) if (k in state) state[k] = partial[k]; apply(); return state; },
    actions: { cross(u) { crossU = u >= 1 ? 0 : clamp01(u); apply(); } },
  };
  apply();
  return g;
}
