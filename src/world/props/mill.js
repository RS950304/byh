// 风车 mill：「斜插着的一朵四瓣纸花」。美术圣经 6 节 mill 条、7 节 N9。
// 一直在转（每秒 0.8 圈；有会响的邻居时 1.4 圈）；灯扫到冲到每秒 4 圈、1.2 秒内减回。
//
// 额外接口：blow(target, opt)——N9 邻居响的那一刻调用。target 为邻居的转盘本地坐标 [x, z]（或 [x, y, z]），
//   opt = { color: '#hex' | THREE.Color（按邻居属性：雪粒 #E4EDFB、火星 #F08A3C、花瓣/针叶、水纹 #8FD9C9、光点 #FFE08A、砂粒 #E3D5C3），
//           shape: 'dot' | 'spark' | 'petal' | 'ring' | 'star'，count: 5~7，seconds: 两拍的秒数（默认 1.0），y: 起飞高度 }
//   风车转速冲高，3 道风线从风车吹向邻居并越过它；碎屑从邻居身上扬起，贴着盘面朝背离风车的方向飘两拍远，
//   在终点聚成一小团「噗」地散开。同一时刻邻居自己的半幅回弹由应用层调邻居的 trigger(0.5)。
import * as THREE from 'three';
import { PAL } from '../shared.js';
import {
  bake, flatten, merge, createPropMaterial, FxBatch, SHAPE, MODE,
  rng, toLocalPoint, hasState, lerp, easeOut, springBack,
} from './_util-b.js';

const LEAN = (12 * Math.PI) / 180;
const STICK_H = 0.62;
const BLADE_R = 0.22;
const SHAPES = { dot: SHAPE.dot, spark: SHAPE.sparkle, petal: SHAPE.petal, ring: SHAPE.ring, star: SHAPE.star };

function rotorGeometry() {
  const parts = [];
  const mint = PAL.mint, paper = PAL.paper;
  const mintFold = [PAL.mint[1], PAL.mint[2], PAL.mint[2].clone().multiplyScalar(0.8)];
  const paperFold = [PAL.paper[1], PAL.paper[2], PAL.paper[2].clone().multiplyScalar(0.8)];
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2 + Math.PI / 2;
    const A = [Math.cos(a) * BLADE_R, Math.sin(a) * BLADE_R, 0];
    const b = a - Math.PI / 4;
    const Bp = [Math.cos(b) * BLADE_R * 0.92, Math.sin(b) * BLADE_R * 0.92, 0.05];
    const M = [(A[0] + Bp[0]) * 0.42, (A[1] + Bp[1]) * 0.42, 0.012];
    const tri = (p, q, r, tones) => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute([...p, ...q, ...r], 3));
      g.computeVertexNormals();
      return bake(g, tones);
    };
    const O = [0, 0, 0.0];
    const even = i % 2 === 0;
    parts.push(tri(O, A, Bp, even ? mint : paper));
    parts.push(tri(O, Bp, M, even ? mintFold : paperFold));
  }
  // 中心朱红小钉 + 背后一粒木珠
  parts.push(bake(flatten(new THREE.OctahedronGeometry(0.032, 0)).translate(0, 0, 0.035), PAL.red));
  parts.push(bake(flatten(new THREE.OctahedronGeometry(0.024, 0)).translate(0, 0, -0.02), PAL.wood));
  return merge(parts);
}

export const states = [
  { name: '基础', derived: {} },
  { name: '带风（邻居会响）', derived: { involvedIn: ['N9'] } },
];

export default {
  id: 'mill',
  states,
  create(ctx) {
    const seed = ctx.seed | 0;
    const scale = ctx.scale ?? 1;
    const low = ctx.quality === 'low';
    const r = rng(seed, 1);
    const group = new THREE.Group();
    const inner = new THREE.Group();
    inner.scale.setScalar(scale);
    group.add(inner);

    // 斜插的木签（随阵风微弯：整体绕根部小幅摆）
    const lean = new THREE.Group();
    lean.rotation.z = -LEAN;
    inner.add(lean);
    const stickGeo = merge([bake(new THREE.CylinderGeometry(0.02, 0.022, STICK_H, 5).translate(0, STICK_H / 2, 0), PAL.wood)]);
    const stickMat = createPropMaterial({ floor: 0.3, night: 0 });
    lean.add(new THREE.Mesh(stickGeo, stickMat));
    // 顶端风车：盘面朝正面（+z）并上仰 15 度
    const hub = new THREE.Group();
    hub.position.set(0, STICK_H, 0.02);
    hub.rotation.set((-15 * Math.PI) / 180, 0, LEAN);
    lean.add(hub);
    const rotGeo = rotorGeometry();
    const rotMat = createPropMaterial({ side: THREE.DoubleSide, floor: 0.22, night: 0.3 });
    const rotor = new THREE.Mesh(rotGeo, rotMat);
    hub.add(rotor);

    const batch = new FxBatch(64);
    batch.sizeScale = scale;
    inner.add(batch.mesh);

    const footprint = { r: 0.22 * scale, h: 0.75 };
    const S = { base: 0.8, anchor: r() * 6.28, tb: 0, boosts: [], trigT0: -1e9, trigS: 1, blows: [], key: '' };
    const gustPh = r() * 6.28;
    let now = 0;
    const tmp = new THREE.Vector3();

    const addBoost = (amp) => {
      S.boosts.push({ t0: now, amp });
      if (S.boosts.length > 8) S.boosts.shift();
    };
    const turns = (t) => {
      let v = S.anchor + S.base * (t - S.tb);
      for (const b of S.boosts) {
        const a = t - b.t0;
        if (a > 0) v += (b.amp / 3.2) * (1 - Math.exp(-3.2 * a));
      }
      return v;
    };

    function hubLocal() {
      hub.updateWorldMatrix(true, false);
      inner.updateWorldMatrix(true, false);
      tmp.setFromMatrixPosition(hub.matrixWorld);
      inner.worldToLocal(tmp);
      return [tmp.x, tmp.y, tmp.z];
    }

    return {
      group,
      footprint,
      setState(d = {}, opts = {}) {
        const busy = hasState(d, 'windborne') || (d.involvedIn || []).includes('N9');
        const base = busy ? 1.4 : 0.8;
        if (base !== S.base) { S.anchor = turns(now); S.tb = now; S.base = base; }
      },
      trigger(s = 1) { S.trigT0 = now; S.trigS = s; addBoost((4 - S.base) * s); },
      blow(target, opt = {}) {
        const p3 = target.length === 3 ? target : [target[0], 0, target[1]];
        const L = toLocalPoint(group, p3, scale);
        const col = new THREE.Color(opt.color ?? '#E4EDFB');
        S.blows.push({ t0: now, L, col, edge: col.clone().lerp(new THREE.Color('#143C40'), 0.62), shape: SHAPES[opt.shape] ?? SHAPE.dot, n: Math.min(7, opt.count ?? 6), dur: opt.seconds ?? 1.0, y: opt.y ?? 0.18 });
        if (S.blows.length > 3) S.blows.shift();
        addBoost(2.2);
      },
      update(dt, t) {
        now = t;
        const age = t - S.trigT0;
        // 转：只依赖 t 与触发时刻
        rotor.rotation.z = -turns(t) * Math.PI * 2;
        // 木签随阵风微弯；灯扫到时向后一仰再回
        const gust = 0.025 * Math.sin(t * 1.3 + gustPh) * (0.6 + 0.4 * Math.sin(t * 0.47 + gustPh * 2));
        lean.rotation.z = -LEAN + gust;
        lean.rotation.x = -0.18 * springBack(age, 1.6, 4.5) * S.trigS;
        rotMat.uniforms.uFlash.value = stickMat.uniforms.uFlash.value = Math.max(0, age < 0 ? 0 : Math.exp(-age / 0.25)) * 0.6 * S.trigS;

        const B = batch;
        B.begin();
        const h = hubLocal();
        // 灯扫到：3 道短的白色风线顺风飞 0.8u（0.4 秒）
        if (age >= 0 && age < 0.45) {
          const k = age / 0.4;
          for (let i = 0; i < 3; i++) {
            const kk = Math.min(1, k + i * 0.08);
            B.add({ p: [h[0] + (i - 1) * 0.08, h[1] + (i - 1) * 0.07, h[2] + 0.1 + 0.8 * easeOut(kk)], s: [0.3, 0.12], col: '#FFFFFF', a: 0.95 * (1 - k * k), shape: SHAPE.arc, add: 0 });
          }
        }
        // 通用：脚下暖色光圈
        if (age >= 0 && age < 0.35) {
          const k = age / 0.35;
          B.add({ p: [0, 0.14, 0], s: lerp(0.2, 0.9, easeOut(k)), col: PAL.lamp, a: 0.5 * (1 - k), shape: SHAPE.ring, add: 1, mode: MODE.flat });
        }
        // N9：风线吹向邻居并越过它；碎屑沿背离风车的方向飘两拍远，终点聚团再散
        for (const bl of S.blows) {
          const a = t - bl.t0;
          if (a < 0 || a > bl.dur + 0.4) continue;
          const [lx, ly, lz] = bl.L;
          const dist = Math.hypot(lx, lz) || 1;
          const dx = lx / dist, dz = lz / dist;
          if (a < 0.5) {
            const k = a / 0.5;
            for (let i = 0; i < 3; i++) {
              const kk = Math.min(1, k * 1.1 + i * 0.07);
              const s = (dist + 0.4) * easeOut(kk);
              B.add({ p: [dx * s + -dz * (i - 1) * 0.14, 0.3 + (i - 1) * 0.12, dz * s + dx * (i - 1) * 0.14], s: [0.46, 0.2], col: '#FFFFFF', a: 0.9 * (1 - k), shape: SHAPE.arc, add: 0, bias: 0.1 });
            }
          }
          const n = low ? Math.min(5, bl.n) : bl.n;
          const rr = rng(seed + Math.round(bl.t0 * 100), 3);
          const end = [lx + dx * 1.2, lz + dz * 1.2];
          for (let i = 0; i < n; i++) {
            const o = [(rr() - 0.5) * 0.3, (rr() - 0.5) * 0.3], ph = rr() * 6.28, lag = rr() * 0.1;
            const k = Math.min(1, Math.max(0, (a - lag) / bl.dur));
            if (a - lag < 0) continue;
            let px, pz, py, al = 1;
            if (k < 1) {
              const e = easeOut(k);
              const gather = Math.max(0, (k - 0.75) / 0.25);
              px = lerp(lx + o[0], end[0], e) + -dz * Math.sin(k * 9 + ph) * 0.05 * (1 - gather);
              pz = lerp(lz + o[1], end[1], e) + dx * Math.sin(k * 9 + ph) * 0.05 * (1 - gather);
              px = lerp(px, end[0], gather * 0.7); pz = lerp(pz, end[1], gather * 0.7);
              py = bl.y + 0.1 * Math.sin(k * 7 + ph) + 0.28 * Math.sin(Math.PI * Math.min(1, k * 1.4));
            } else {
              // 「噗」地散开
              const q = (a - lag - bl.dur) / 0.35;
              if (q > 1) continue;
              const ang = (i / n) * Math.PI * 2 + ph * 0.2;
              px = end[0] + Math.cos(ang) * 0.18 * easeOut(q);
              pz = end[1] + Math.sin(ang) * 0.18 * easeOut(q);
              py = bl.y + 0.06 + 0.1 * q;
              al = 1 - q;
            }
            // 一片大的：底下垫一圈同色的深边，亮草、雪地上都读得出
            const petal = bl.shape === SHAPE.petal, sz = petal ? [0.17, 0.26] : bl.shape === SHAPE.ring ? 0.17 : 0.13, rot = ph + a * 3;
            const rim = petal ? [sz[0] * 1.35, sz[1] * 1.25] : sz * 1.35;
            B.add({ p: [px, py, pz], s: rim, col: bl.edge, a: al * 0.85, shape: bl.shape === SHAPE.sparkle ? SHAPE.dot : bl.shape, add: 0, rot, bias: 0.08 });
            B.add({ p: [px, py, pz], s: sz, col: bl.col, a: al, shape: bl.shape, add: 0, rot, bias: 0.1 });
            if (bl.shape === SHAPE.sparkle) B.add({ p: [px, py, pz], s: sz * 0.7, col: bl.col, a: al, shape: SHAPE.dot, add: 0, bias: 0.1 });
          }
        }
        B.end();
      },
      dispose() { stickGeo.dispose(); stickMat.dispose(); rotGeo.dispose(); rotMat.dispose(); batch.dispose(); },
    };
  },
};
