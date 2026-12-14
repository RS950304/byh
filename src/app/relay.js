// 传导的那一跳：一小团热、光、水、冷从施加方飞到承受方，落到时承受方刚好开始变（美术圣经 7.1 的三种传导）。
// 热贴着草面走、像点着的引线；光走一道高弧；水珠一蹦一蹦（矮抛物线、落点溅一小圈）；冷是一口雪粉；风是一道风线。
// 因果连线（评审汇总第 6 节）：反应发生时从起因到结果画一条带箭头的短弧，属性色，画完停一会儿淡出；撤走时从结果往起因缩回去。
// 全部在转盘本地坐标里：小团一个绘制调用、线条（ribbons.js）一个绘制调用，没有时都不画。只依赖传入的时间。
import * as THREE from 'three';
import { FxBatch, SHAPE, MODE, clamp01, lerp, easeOut, easeInOut } from '../world/props/_util-b.js';
import { propScale } from './pieces.js';
import { createRibbons } from './ribbons.js';

const COL = {
  ember: new THREE.Color('#F08A3C'), emberCore: new THREE.Color('#FFE0A0'), emberEdge: new THREE.Color('#C4502A'),
  gold: new THREE.Color('#FFE08A'), goldCore: new THREE.Color('#FFF2C4'), goldEdge: new THREE.Color('#D98E2B'),
  water: new THREE.Color('#8FD9C9'), waterEdge: new THREE.Color('#1D5A6C'), white: new THREE.Color('#FFFFFF'),
  snow: new THREE.Color('#F4F7FF'), snowEdge: new THREE.Color('#8FA8E0'), wind: new THREE.Color('#FFFFFF'),
};
// 从多高飞出、落到多高（乘道具尺度）
const OUT_Y = { lamp: 0.34, stone: 0.28, star: 0.75, pine: 0.75, snow: 0.3, pond: 0.06, shroom: 0.4, mill: 0.62, bell: 0.45, gift: 0.3 };
const IN_Y = { stone: 0.16, snow: 0.18, pond: 0.06, bell: 0.14, pine: 0.16, shroom: 0.14, gift: 0.3, lamp: 0.3, mill: 0.5, star: 0.6 };
const yOf = (tab, e) => (e.form === 'ice' || e.form === 'pond' ? 0.08 : tab[e.kind] ?? 0.3) * propScale(e.ring);

/** 连线颜色 [芯, 边]：芯是属性色（美术圣经 6.11），边是同色的深色 */
const LINK_COL = {
  warm: ['#FF9A3C', '#7A2A12'], light: ['#FFE48C', '#8A5A12'], water: ['#5FDCC8', '#0E4450'], cold: ['#DCE9FF', '#34529A'],
  wind: ['#FFFFFF', '#3E6E78'], live: ['#B4E878', '#2C5A22'], stone: ['#E6D8BC', '#5A4A38'],
  rope: ['#F0543E', '#FFE7C2'], ropeBad: ['#9A8F88', '#4A4440'],
};
for (const k of Object.keys(LINK_COL)) LINK_COL[k] = LINK_COL[k].map((c) => new THREE.Color(c));
const GREY = new THREE.Color('#A9B6C8');
const MAX_LINKS = 16, MAX_ROPES = 10;

export function createRelay(world, { quality }) {
  const low = quality === 'low';
  const B = new FxBatch(90);
  B.mesh.renderOrder = 9;
  B.mesh.visible = false;
  world.turntable.add(B.mesh);
  const R = createRibbons(MAX_LINKS + MAX_ROPES);
  world.turntable.add(R.mesh);
  let list = [];
  let links = [];
  let ropes = null;            // 拉线工具开着时要加粗的红绳，null 为不画

  function at(h, k, out) {
    const { A, Bp, arc } = h;
    out[0] = lerp(A[0], Bp[0], k); out[2] = lerp(A[2], Bp[2], k);
    out[1] = lerp(A[1], Bp[1], k) + arc * 4 * k * (1 - k);
    return out;
  }
  const p = [0, 0, 0];
  function draw(h, t) {
    const a = (t - h.t0) / h.dur;
    if (a < 0 || a > 2.2) return;
    const s = h.s, k = h.kind === 'water' ? clamp01(a) : easeInOut(a);
    if (a < 1) {
      if (h.kind === 'warm') {
        for (let i = 4; i >= 0; i--) {                                   // 一串炭火，头大尾小
          const q = k - i * 0.1; if (q < 0) continue;
          at(h, q, p);
          B.add({ p, s: (0.34 - 0.045 * i) * s, col: COL.emberEdge, a: 0.75 - 0.12 * i, shape: SHAPE.dot, add: 0, bias: 0.1 });
          B.add({ p, s: (0.22 - 0.03 * i) * s, col: i ? COL.ember : COL.emberCore, a: 1, shape: SHAPE.dot, add: 0, bias: 0.12 });
        }
        at(h, k, p); B.add({ p, s: 1.1 * s, col: COL.ember, a: 0.5, shape: SHAPE.glow, add: 1, bias: 0.1 });
      } else if (h.kind === 'light') {
        for (let i = 5; i >= 1; i--) { const q = k - i * 0.07; if (q < 0) continue; at(h, q, p); B.add({ p, s: (0.22 - 0.03 * i) * s, col: COL.goldEdge, a: 0.9 - 0.13 * i, shape: SHAPE.dot, add: 0, bias: 0.1 }); }
        at(h, k, p);
        B.add({ p, s: 0.36 * s, col: COL.goldEdge, a: 0.85, shape: SHAPE.star, add: 0, rot: t * 6, bias: 0.11 });
        B.add({ p, s: 0.27 * s, col: COL.goldCore, a: 1, shape: SHAPE.star, add: 0, rot: t * 6, bias: 0.13 });
        B.add({ p, s: 1.1 * s, col: COL.gold, a: 0.55, shape: SHAPE.glow, add: 1, bias: 0.1 });
      } else if (h.kind === 'water') {
        for (let i = 2; i >= 0; i--) {
          const q = k - i * 0.13; if (q < 0) continue;
          at(h, q, p);
          const d = (0.27 - 0.07 * i) * s;
          B.add({ p, s: d, col: COL.waterEdge, a: 0.9, shape: SHAPE.dot, add: 0, bias: 0.1 });
          B.add({ p, s: d * 0.76, col: COL.water, a: 1, shape: SHAPE.dot, add: 0, bias: 0.12 });
          if (!i) B.add({ p: [p[0] - 0.02 * s, p[1] + 0.045 * s, p[2]], s: d * 0.26, col: COL.white, a: 1, shape: SHAPE.dot, add: 0, bias: 0.14 });
        }
      } else if (h.kind === 'cold') {
        const n = low ? 6 : 9;
        for (const pass of [0, 1]) for (let i = 0; i < n; i++) {
          const q = clamp01(k * 1.2 - i * 0.03);
          if (q <= 0 || q >= 1) continue;
          at(h, q, p);
          const w = 0.2 * s * Math.sin(Math.PI * q);
          p[0] += Math.sin(i * 2.4 + t * 5) * w; p[1] += Math.cos(i * 1.9) * w * 0.8; p[2] += Math.cos(i * 2.4 + t * 5) * w;
          const d = (0.09 + 0.04 * (i % 3)) * s;
          if (!pass) B.add({ p, s: d * 1.3, col: COL.snowEdge, a: 0.8, shape: SHAPE.dot, add: 0, bias: 0.1 });
          else B.add({ p, s: d, col: COL.snow, a: 1, shape: SHAPE.dot, add: 0, bias: 0.12 });
        }
      } else {
        for (let i = 0; i < 3; i++) { at(h, clamp01(k + i * 0.06), p); p[1] += (i - 1) * 0.1 * s; B.add({ p, s: [0.5 * s, 0.2 * s], col: COL.wind, a: 0.85 * (1 - a), shape: SHAPE.arc, add: 0, bias: 0.1 }); }
      }
    }
    // 落点：热和光是一圈光环，水溅一小圈，冷是一蓬雪粉
    const e = (a - 0.9) / 1.2;
    if (e > 0 && e < 1) {
      const [x, y, z] = h.Bp;
      if (h.kind === 'warm' || h.kind === 'light') {
        const c = h.kind === 'warm' ? COL.ember : COL.gold;
        B.add({ p: [x, 0.16, z], s: (0.5 + 1.0 * easeOut(e)) * s, col: c, a: 0.85 * (1 - e), shape: SHAPE.ring, add: 1, mode: MODE.flat });
        B.add({ p: [x, y, z], s: 0.9 * s, col: c, a: 0.5 * (1 - e), shape: SHAPE.glow, add: 1, bias: 0.3 });
      } else if (h.kind === 'water' || h.kind === 'cold') {
        const n = low ? 5 : 7, wet = h.kind === 'water';
        for (let i = 0; i < n; i++) {
          const an = (i / n) * Math.PI * 2 + 0.4, r = (0.1 + 0.34 * easeOut(e)) * s;
          const q = [x + Math.cos(an) * r, y + (wet ? 0.3 : 0.2) * s * 4 * e * (1 - e) * (0.7 + 0.3 * (i % 2)), z + Math.sin(an) * r];
          B.add({ p: q, s: (wet ? 0.11 : 0.12) * s * (1 - 0.4 * e), col: wet ? COL.waterEdge : COL.snowEdge, a: 1 - e, shape: SHAPE.dot, add: 0, bias: 0.1 });
          B.add({ p: q, s: (wet ? 0.08 : 0.09) * s * (1 - 0.4 * e), col: wet ? COL.water : COL.snow, a: 1 - e, shape: SHAPE.dot, add: 0, bias: 0.12 });
        }
        if (wet) B.add({ p: [x, 0.16, z], s: (0.3 + 0.7 * easeOut(e)) * s, col: COL.water, a: 0.8 * (1 - e), shape: SHAPE.ring, add: 0, mode: MODE.flat });
      }
    }
  }

  const bead = [0, 0, 0];
  const col = new THREE.Color(), colE = new THREE.Color();
  /** 一条因果连线此刻的样子；返回 false 表示画完了 */
  function drawLink(h, t) {
    const a = t - h.t0;
    if (a < 0) return true;
    if (a > h.end + 0.4) return false;
    const on = (u, out) => {
      const w = 4 * u * (1 - u);
      out[0] = lerp(h.A[0], h.Bp[0], u) + h.bx * w; out[2] = lerp(h.A[2], h.Bp[2], u) + h.bz * w;
      out[1] = lerp(h.A[1], h.Bp[1], u) + h.arc * w;
    };
    let u1, alpha;
    if (h.reverse) {                                    // 撤走：整条先亮出来，再从结果一头缩回起因
      u1 = 1 - easeInOut((a - 0.18) / h.draw);
      alpha = Math.min(1, a / 0.1);
      if (u1 <= 0.01) return false;
    } else {
      u1 = easeOut(a / h.draw);
      alpha = 1 - clamp01((a - h.end) / 0.4);
    }
    const [c0, e0] = LINK_COL[h.kind] || LINK_COL.light;
    col.copy(c0); colE.copy(e0);
    if (h.reverse) col.lerp(GREY, 0.4);
    R.add(on, 0, u1, h.big ? 4.8 : 3.8, col, colE, 0.96 * alpha, Math.min(0.34, u1));
    if (u1 < 0.995) {
      on(u1, bead);
      if (!h.reverse) B.add({ p: bead, s: 1.1 * h.s, col: c0, a: 0.6, shape: SHAPE.glow, add: 1, bias: 0.38 });
      B.add({ p: bead, s: 0.3 * h.s, col: e0, a: alpha, shape: SHAPE.dot, add: 0, bias: 0.4 });
      B.add({ p: bead, s: 0.21 * h.s, col: c0, a: alpha, shape: SHAPE.dot, add: 0, bias: 0.42 });
    }
    return true;
  }
  function drawRopes() {
    for (const r of ropes) {
      const [c, e] = LINK_COL[r.bad ? 'ropeBad' : 'rope'];
      R.add((u, out) => {
        const w = 4 * u * (1 - u);
        for (let k = 0; k < 3; k++) out[k] = lerp(r.a[k], r.b[k], u) + (r.mid ? (r.mid[k] - (r.a[k] + r.b[k]) / 2) * w : 0);
      }, 0, 1, r.hot ? 4.6 : 2.8, c, e, r.hot ? 1 : 0.85, r.hot ? 0.14 : 0);
    }
  }

  return {
    /**
     * 因果连线：from 起因、to 结果 { x, z, ring, step, kind, form }；kind 为颜色（warm light water cold wind live stone）；
     * t0 开始的时刻；draw 画多久；end 从 t0 算起第几秒开始淡出；reverse 撤走（从结果缩回起因）；big 首次发现（粗一点）。
     * 同一条规则、同一对的旧线直接换掉
     */
    link({ kind, rule, from, to, t0, draw: dur = 0.5, end = 1.1, reverse = false, big = false }) {
      const s = (propScale(from.ring) + propScale(to.ring)) / 2 / 1.4;
      const dist = Math.hypot(to.x - from.x, to.z - from.z) || 1;
      const ux = (to.x - from.x) / dist, uz = (to.z - from.z) / dist;
      const ia = Math.min(0.12 * s, dist * 0.12), ib = Math.min(0.1 * s, dist * 0.1);
      const A = [from.x + ux * ia, yOf(OUT_Y, from) * 0.8 + 0.1, from.z + uz * ia];
      const Bp = [to.x - ux * ib, yOf(IN_Y, to) + 0.2 * s, to.z - uz * ib];
      const key = `${from.ring}:${from.step}>${to.ring}:${to.step}`;
      links = links.filter((l) => l.key !== key || l.rule !== rule);
      // 同一对之间有两条反应（如融雪与倒影）：后一条往旁边弯，别压在一起
      const lane = links.filter((l) => l.key === key && !l.reverse === !reverse).length;
      const side = lane ? (lane % 2 ? 1 : -1) * 0.34 * s * Math.ceil(lane / 2) : 0;
      links.push({ bx: -uz * side, bz: ux * side, key, kind, rule, A, Bp, s, t0, draw: dur, end, reverse, big, arc: 0.22 + 0.2 * dist });
      if (links.length > MAX_LINKS) links.shift();
    },
    /** 拉线工具：要加粗的红绳 [{ a, b, mid（转盘本地 [x, y, z]，绳子是过三点的抛物线）, hot, bad }]；传 null 收起 */
    setRopes(l) { ropes = l && l.length ? l.slice(0, MAX_ROPES) : null; },
    /** 自动化：此刻还在的连线 */
    get links() { return links.map(({ A, Bp, ...x }) => ({ ...x })); },
    /** h：{ kind: 'warm'|'light'|'water'|'cold'|'wind', from, to: { x, z, ring, kind, form }, t0, dur } */
    add({ kind, from, to, t0, dur }) {
      const s = (propScale(from.ring) + propScale(to.ring)) / 2 / 1.4;
      const A = [from.x, yOf(OUT_Y, from), from.z], Bp = [to.x, yOf(IN_Y, to), to.z];
      list.push({ kind, A, Bp, s, t0, dur, arc: { warm: 0.12, light: 0.55, water: 0.75, cold: 0.45, wind: 0.05 }[kind] * s });
      if (list.length > 14) list.shift();
    },
    clear() { list = []; links = []; B.mesh.visible = false; R.begin(); R.end(); },
    get active() { return list.length; },
    update(t) {
      R.begin();
      if (!list.length && !links.length) B.mesh.visible = false;
      else {
        B.begin();
        list = list.filter((h) => t < h.t0 + h.dur * 2.3 && t >= h.t0 - 8);
        for (const h of list) draw(h, t);
        links = links.filter((h) => t >= h.t0 - 8 && drawLink(h, t));
        B.end();
      }
      if (ropes) drawRopes();
      R.end();
    },
  };
}
