// 小灯 lamp：「一座发光的小岗亭」。美术圣经 6 节 lamp 条。
// 光与暖的区分（6.11）：灯罩与光晕是「光」——奶油金 #FFF2C4 / #FFE08A；火苗是「暖」——橙红 #F08A3C。
// 地表小光源：地表着色器目前没有登记接口，这里先用一张贴在草尖高度的加色软圆片代替，
// 同时在返回对象上给出 light = { x, z, r, strength }（道具本地坐标，r 随亮闪变化），供地表以后接入。
//
// 额外接口：reach(dir, kind)——作为施加方时光晕朝对方「探」一下；dir 为转盘本地方向 [x,z]，kind: 'warm'|'light'|'both'。
// 方向扩展：opts.partnerDirs / derived.partnerDirs 的 N9 = 指向风车的方向（被风带时火苗朝背风一侧歪）。
import * as THREE from 'three';
import { PAL } from '../shared.js';
import {
  bake, merge, createPropMaterial, FxBatch, SHAPE, MODE,
  rng, toLocalDir, partnerDir, hasState, lerp, easeOut, pulse, lampShade,
} from './_util-b.js';

const C = (h) => new THREE.Color(h);
const POST = [C('#9A6A2E'), C('#6B4318'), C('#3E2610')];
const CREAM = [PAL.lampCore, PAL.lampCore, PAL.lampCore];
const FLAME = C('#F08A3C');

const Y_BODY0 = 0.17, Y_BODY1 = 0.47;

function bar(a, b, w) {
  const va = new THREE.Vector3(...a), vb = new THREE.Vector3(...b);
  const len = va.distanceTo(vb);
  const g = new THREE.BoxGeometry(w, len, w);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), vb.clone().sub(va).normalize());
  g.applyMatrix4(new THREE.Matrix4().compose(va.clone().add(vb).multiplyScalar(0.5), q, new THREE.Vector3(1, 1, 1)));
  return g;
}

function lampGeometry() {
  const parts = [];
  const sq = (g) => g.rotateY(Math.PI / 4);
  // 短桩
  parts.push(bake(new THREE.CylinderGeometry(0.035, 0.042, 0.15, 6).translate(0, 0.075, 0), POST));
  // 灯座（方板）
  parts.push(bake(sq(new THREE.CylinderGeometry(0.2, 0.2, 0.03, 4)).translate(0, Y_BODY0 - 0.015, 0), PAL.brass));
  // 灯身四面：四棱台，下宽 0.30、上宽 0.22、高 0.30，自发光
  const s2 = Math.SQRT2;
  parts.push(bake(sq(new THREE.CylinderGeometry(0.22 / s2 * 0.97, 0.3 / s2 * 0.97, Y_BODY1 - Y_BODY0, 4, 1, true)).translate(0, (Y_BODY0 + Y_BODY1) / 2, 0), CREAM, 1));
  // 四根角柱（黄铜框）
  for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
    parts.push(bake(bar([sx * 0.15, Y_BODY0, sz * 0.15], [sx * 0.11, Y_BODY1, sz * 0.11], 0.03), PAL.brass));
  }
  // 顶框、四棱锥顶帽、提环
  parts.push(bake(sq(new THREE.CylinderGeometry(0.168, 0.168, 0.03, 4)).translate(0, Y_BODY1 + 0.005, 0), PAL.brass));
  parts.push(bake(sq(new THREE.ConeGeometry(0.235, 0.13, 4)).translate(0, Y_BODY1 + 0.02 + 0.065, 0), PAL.brass));
  parts.push(bake(new THREE.TorusGeometry(0.038, 0.012, 4, 8).translate(0, Y_BODY1 + 0.15 + 0.03, 0), PAL.brass));
  return merge(parts);
}

export const states = [
  { name: '基础', derived: {} },
  { name: '被风带', derived: { states: ['windborne'], partnerDirs: { N9: [1, 0] } } },
];

export default {
  id: 'lamp',
  states,
  create(ctx) {
    const seed = ctx.seed | 0;
    const scale = ctx.scale ?? 1;
    const r = rng(seed, 1);
    const group = new THREE.Group();
    const inner = new THREE.Group();
    inner.scale.setScalar(scale);
    group.add(inner);

    const geo = lampGeometry();
    const mat = createPropMaterial({ night: 0.5 });
    const body = new THREE.Mesh(geo, mat);
    inner.add(body);
    const batch = new FxBatch(16);
    batch.sizeScale = scale;
    inner.add(batch.mesh);

    const footprint = { r: 0.17 * scale, h: 0.66 };
    const light = { x: 0, z: 0, r: 0.9 * scale, strength: 0.35 };
    const S = { wind: false, windDir: [1, 0], trigT0: -1e9, trigS: 1, reachT0: -1e9, reachDir: [1, 0], reachKind: 'light', key: '' };
    const ph = r() * 6.28;
    let now = 0;

    return {
      group,
      footprint,
      light,
      setState(d = {}, opts = {}) {
        S.wind = hasState(d, 'windborne');
        S.windDir = partnerDir(d, opts, 'N9', seed, 9);
      },
      trigger(s = 1) { S.trigT0 = now; S.trigS = s; },
      reach(dir, kind = 'light') { S.reachT0 = now; S.reachDir = dir; S.reachKind = kind; },
      update(dt, t) {
        now = t;
        const age = t - S.trigT0;
        // 亮闪：80 毫秒升到 160%，500 毫秒落回
        const fl = pulse(age, 0.08, 0.5) * S.trigS;
        const breath = 1 + 0.06 * Math.sin(t * 2 * Math.PI / 0.9 * 0.5 + ph) + 0.03 * Math.sin(t * 7.3 + ph);
        mat.uniforms.uGlowGain.value = (1 + 0.35 * fl) * (1 - 0.08 * lampShade(group));
        mat.uniforms.uFlash.value = fl * 0.5;
        light.r = lerp(0.9, 1.4, fl) * scale;

        const B = batch;
        B.begin();
        const cy = (Y_BODY0 + Y_BODY1) / 2;
        // 光晕贴片（光：奶油金）
        const sh = lampShade(group);                     // 走到提灯下：自己的光晕、地光收起来，免得雪面过曝
        B.add({ p: [0, cy, 0], s: 1.0 * breath * (1 + 0.25 * fl), col: PAL.gold[0], a: 0.55 * (1 - 0.72 * sh) * (1 + 0.35 * fl), shape: SHAPE.glow, add: 1 });
        // 地面小光源（贴在草尖高度）
        B.add({ p: [0, 0.14, 0], s: 2 * light.r / scale, col: PAL.lamp, a: 0.13 * (1 - sh) * breath * (1 + 0.5 * fl), shape: SHAPE.disc, add: 1, mode: MODE.flat });
        // 火苗（暖：橙红）。周期 0.9 秒左右摆、伸缩 15%；被风带时朝背风一侧歪 35 度、拉长 40%
        const sw = Math.sin((t / 0.9) * Math.PI * 2 + ph);
        const st = 1 + 0.15 * Math.sin((t / 0.9) * Math.PI * 2 * 1.5 + ph * 0.7);
        let lean = 0.12 * sw, len = 0.15 * st;
        let ldx = 1, ldz = 0;
        if (S.wind && age >= 0 && age < 0.5) {
          const k = Math.sin(Math.PI * Math.min(1, age / 0.5));
          const d = toLocalDir(group, S.windDir);
          ldx = -d[0]; ldz = -d[1];
          lean = lerp(lean, 35 * Math.PI / 180, k);
          len *= 1 + 0.4 * k;
        }
        const base = [0, 0.255, 0];
        const tip = [base[0] + ldx * Math.sin(lean) * len, base[1] + Math.cos(lean) * len, base[2] + ldz * Math.sin(lean) * len];
        if (!(S.wind && age >= 0 && age < 0.5)) { tip[0] = base[0] + Math.sin(lean) * len; tip[2] = 0; }
        B.add({ p: base, b: tip, s: [0.1 * (1 + 0.2 * fl), 1], col: FLAME, a: 1, shape: SHAPE.flame, add: 0, mode: MODE.segment, bias: 0.2 });
        // 灯扫到（通用）：脚下暖色光圈 0.2u 扩到 0.9u
        if (age >= 0 && age < 0.35) {
          const k = age / 0.35;
          B.add({ p: [0, 0.14, 0], s: lerp(0.2, 0.9, easeOut(k)), col: PAL.lamp, a: 0.5 * (1 - k), shape: SHAPE.ring, add: 1, mode: MODE.flat });
        }
        // 作为施加方：光晕朝对方探一下（0.3 秒）；给暖是橙色，给光是奶油金，两样都给时先橙后金
        const ra = t - S.reachT0;
        if (ra >= 0 && ra < 0.45) {
          const d = toLocalDir(group, S.reachDir);
          const seq = S.reachKind === 'both' ? [[0, FLAME], [0.1, PAL.gold[0]]] : [[0, S.reachKind === 'warm' ? FLAME : PAL.gold[0]]];
          for (const [off, col] of seq) {
            const k = (ra - off) / 0.3;
            if (k < 0 || k > 1) continue;
            const e = Math.sin(Math.PI * k);
            B.add({ p: [d[0] * 0.3 * e, cy, d[1] * 0.3 * e], s: 0.7 + 0.3 * e, col, a: 0.5 * e, shape: SHAPE.glow, add: 1 });
          }
        }
        B.end();
      },
      dispose() { geo.dispose(); mat.dispose(); batch.dispose(); },
    };
  },
};
