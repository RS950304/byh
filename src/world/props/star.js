// 星星 star：「一根棒棒糖，糖是星形的」。美术圣经 6 节 star 条、7 节 N5。冷光：金色、自发光、不出暖。
//
// 跳到树顶（N5 点亮小松，状态 topper）：
//   jumpTo(target, { delay, duration }) —— target 为树尖的转盘本地坐标 [x, y, z]；下蹲 0.12 秒、沿抛物线飞 0.45 秒、
//   拖 6 粒星屑、落下停住。原地留空杆，杆顶一粒带光晕的小金点。jumpBack({ delay }) 原路跳回杆顶。
//   setState 带 topper 时：opts.topperPos（转盘本地 [x,y,z]）优先，其次 derived.topperLocal（道具本地），都没有时默认跳到道具本地 [0.5, 0.9, 0]。
//   松树被「压一下」由松那边做（landAt 回调：opts.onLand 在落地时刻被调用一次）。
import * as THREE from 'three';
import { PAL } from '../shared.js';
import {
  bake, merge, createPropMaterial, FxBatch, SHAPE, MODE,
  rng, toLocalPoint, hasState, lerp, easeOut, easeInOut, springBack, pulse, clamp01, lampShade,
} from './_util-b.js';

const C = (h) => new THREE.Color(h);
const STICK = [C('#FBF3E0'), C('#F2E6C8'), C('#B9A27A')];
const STICK_H = 0.6;
const HOME = [0, 0.75, 0];
const RO = 0.17, RI = 0.075;

function starGeometry() {
  const lite = [PAL.gold[0], PAL.gold[0], PAL.gold[1]];
  const mid = [PAL.gold[0], PAL.gold[1], PAL.gold[2]];
  const dark = [PAL.gold[1], PAL.gold[2], PAL.gold[2]];
  const ring = [];
  for (let k = 0; k < 5; k++) {
    const th = Math.PI / 2 + (k * 2 * Math.PI) / 5;
    ring.push({ p: [Math.cos(th - 0.07) * RO * 0.97, Math.sin(th - 0.07) * RO * 0.97], kind: 'tipB' });
    ring.push({ p: [Math.cos(th + 0.07) * RO * 0.97, Math.sin(th + 0.07) * RO * 0.97], kind: 'tipA' });
    const ti = th + Math.PI / 5;
    ring.push({ p: [Math.cos(ti) * RI, Math.sin(ti) * RI], kind: 'in' });
  }
  // ring 按逆时针：tipB(右肩) → tipA(左肩) → inner → 下一个 tip…
  const parts = [];
  const tri = (a, b, c, tones) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([...a, ...b, ...c], 3));
    g.computeVertexNormals();
    parts.push(bake(g, tones, 1));
  };
  const E = 0.022, BUL = 0.055;
  const n = ring.length;
  for (let i = 0; i < n; i++) {
    const a = ring[i], b = ring[(i + 1) % n];
    // 正面：每个角两片，一亮一中，像折纸棱
    const tones = a.kind === 'tipB' ? lite : a.kind === 'tipA' ? lite : mid;
    const toneF = a.kind === 'in' ? mid : a.kind === 'tipB' ? lite : lite;
    tri([0, 0, BUL], [a.p[0], a.p[1], E], [b.p[0], b.p[1], E], a.kind === 'in' ? lite : (a.kind === 'tipA' ? mid : toneF));
    tri([0, 0, -BUL], [b.p[0], b.p[1], -E], [a.p[0], a.p[1], -E], a.kind === 'in' ? mid : (a.kind === 'tipA' ? dark : mid));
    // 侧边：暗棱
    tri([a.p[0], a.p[1], -E], [b.p[0], b.p[1], -E], [b.p[0], b.p[1], E], dark);
    tri([a.p[0], a.p[1], -E], [b.p[0], b.p[1], E], [a.p[0], a.p[1], E], dark);
    void tones;
  }
  return merge(parts);
}

export const states = [
  { name: '基础', derived: {} },
  { name: '跳上树顶', derived: { states: ['topper'], topperLocal: [0.5, 0.95, 0] } },
];

export default {
  id: 'star',
  states,
  create(ctx) {
    const seed = ctx.seed | 0;
    const scale = ctx.scale ?? 1;
    const r = rng(seed, 1);
    const group = new THREE.Group();
    const inner = new THREE.Group();
    inner.scale.setScalar(scale);
    group.add(inner);

    const stickGeo = merge([bake(new THREE.CylinderGeometry(0.02, 0.02, STICK_H, 5).translate(0, STICK_H / 2, 0), STICK)]);
    const stickMat = createPropMaterial({ floor: 0.3, night: 0 });
    inner.add(new THREE.Mesh(stickGeo, stickMat));

    const pivot = new THREE.Group();
    pivot.position.set(...HOME);
    inner.add(pivot);
    const starGeo = starGeometry();
    const starMat = createPropMaterial({ night: 0 });
    const star = new THREE.Mesh(starGeo, starMat);
    pivot.add(star);

    const batch = new FxBatch(24);
    batch.sizeScale = scale;
    inner.add(batch.mesh);

    const footprint = { r: 0.17 * scale, h: 0.92 };
    const S = {
      topper: false, pos: HOME.slice(), jump: null, trigT0: -1e9, trigS: 1, key: '',
    };
    const ph = r() * 6.28;
    let now = 0;

    function targetOf(d, opts) {
      if (opts && opts.topperPos) return toLocalPoint(group, opts.topperPos, scale);
      if (d && d.topperLocal) return d.topperLocal.slice();
      return [0.5, 0.9, 0];
    }
    function startJump(from, to, t0, onLand) {
      S.jump = { from: from.slice(), to: to.slice(), t0, squat: 0.12, dur: 0.45, onLand, landed: false };
    }
    function posAt(t) {
      const J = S.jump;
      if (!J) return { p: S.pos, squash: 0, flying: false, k: 1 };
      const a = t - J.t0;
      if (a < J.squat) return { p: J.from, squash: a < 0 ? 0 : Math.sin((Math.PI * a) / J.squat) * 0.25, flying: false, k: 0 };
      const k = clamp01((a - J.squat) / J.dur);
      const apex = Math.max(J.from[1], J.to[1]) + 0.3;
      const y0 = J.from[1], y1 = J.to[1];
      // 过三点 (0,y0) (0.5,apex) (1,y1) 的抛物线
      const A = 2 * y1 + 2 * y0 - 4 * apex, Bq = 4 * apex - 3 * y0 - y1;
      const y = A * k * k + Bq * k + y0;
      const land = a - J.squat - J.dur;
      return { p: [lerp(J.from[0], J.to[0], k), y, lerp(J.from[2], J.to[2], k)], squash: land > 0 ? springBack(land, 2.5, 7) * 0.2 : 0, flying: k > 0 && k < 1, k };
    }

    const api = {
      group,
      footprint,
      setState(d = {}, opts = {}) {
        const topper = hasState(d, 'topper');
        const to = targetOf(d, opts);
        const key = JSON.stringify([topper, to.map((v) => v.toFixed(3))]);
        if (key === S.key) return;
        S.key = key;
        const anim = !!opts.animate;
        const cur = posAt(now).p.slice();
        S.topper = topper;
        const dest = topper ? to : HOME.slice();
        if (anim) startJump(cur, dest, now + (opts.delay || 0), opts.onLand);
        else { S.jump = null; S.pos = dest; }
        S.pos = dest;
      },
      /** 沿抛物线跳到 target（转盘本地 [x,y,z]）并停住 */
      jumpTo(target, opt = {}) {
        const cur = posAt(now).p.slice();
        const to = toLocalPoint(group, target, scale);
        S.topper = true; S.pos = to;
        startJump(cur, to, now + (opt.delay || 0), opt.onLand);
        if (opt.duration) S.jump.dur = opt.duration;
      },
      /** 原路跳回杆顶 */
      jumpBack(opt = {}) {
        const cur = posAt(now).p.slice();
        S.topper = false; S.pos = HOME.slice();
        startJump(cur, HOME, now + (opt.delay || 0), opt.onLand);
      },
      trigger(s = 1) { S.trigT0 = now; S.trigS = s; },
      update(dt, t) {
        now = t;
        const age = t - S.trigT0;
        const P = posAt(t);
        if (S.jump && !S.jump.landed && P.k >= 1 && t - S.jump.t0 >= S.jump.squat + S.jump.dur) {
          S.jump.landed = true;
          if (S.jump.onLand) S.jump.onLand();
        }
        pivot.position.set(...P.p);
        // 待机：绕竖轴左右转 ±25 度（4 秒）；灯扫到：原地转一整圈（0.4 秒）并放大到 130% 再回
        const spin = age >= 0 && age < 0.4 ? easeInOut(age / 0.4) * Math.PI * 2 : 0;
        star.rotation.y = (25 * Math.PI / 180) * Math.sin((t / 4) * Math.PI * 2 + ph) + spin;
        const big = 1 + 0.3 * Math.sin(Math.PI * clamp01(age / 0.5)) * (age >= 0 ? 1 : 0) * S.trigS;
        star.scale.set(big * (1 + P.squash * 0.5), big * (1 - P.squash), big);
        const breath = 1 + 0.08 * Math.sin(t * 2.1 + ph);
        const fl = pulse(age, 0.06, 0.5) * S.trigS;
        starMat.uniforms.uGlowGain.value = breath * (1 + 0.35 * fl);
        starMat.uniforms.uFlash.value = fl;

        const B = batch;
        B.begin();
        // 光晕 0.8u（金，冷光）
        B.add({ p: P.p, s: 0.8 * breath * (1 + 0.3 * fl), col: PAL.gold[0], a: 0.55 * (1 - 0.5 * lampShade(group)), shape: SHAPE.glow, add: 1 });
        // 灯扫到：5 粒小星屑朝五个角飞出 0.4u
        if (age >= 0 && age < 0.5) {
          const k = age / 0.5;
          const ry = star.rotation.y;
          for (let i = 0; i < 5; i++) {
            const th = Math.PI / 2 + (i * 2 * Math.PI) / 5;
            const lx = Math.cos(th) * (0.12 + 0.4 * easeOut(k)), ly = Math.sin(th) * (0.12 + 0.4 * easeOut(k));
            B.add({ p: [P.p[0] + lx * Math.cos(ry), P.p[1] + ly, P.p[2] - lx * Math.sin(ry)], s: 0.07 * (1 - k * 0.5), col: PAL.gold[0], a: 1 - k, shape: SHAPE.star, add: 1, rot: k * 4 });
          }
        }
        // 杆顶小金点：星星不在杆上时留着，表示这里仍是一颗星
        const away = Math.hypot(P.p[0] - HOME[0], P.p[1] - HOME[1], P.p[2] - HOME[2]);
        if (away > 0.05) {
          const top = [0, STICK_H + 0.02, 0];
          const a = clamp01((away - 0.05) / 0.1);
          B.add({ p: top, s: 0.05, col: PAL.gold[0], a, shape: SHAPE.dot, add: 1 });
          B.add({ p: top, s: 0.2, col: PAL.gold[1], a: 0.5 * a * (1 + fl), shape: SHAPE.glow, add: 1 });
          // 灯扫到这个格位：一道细光从杆顶连到树顶闪一下
          if (age >= 0 && age < 0.35 && !P.flying) {
            B.add({ p: top, b: P.p, s: [0.03, 1], col: PAL.gold[0], a: 0.9 * (1 - age / 0.35), shape: SHAPE.line, add: 1, mode: MODE.segment });
          }
        }
        // 起跳后拖 6 粒星屑
        if (P.flying) {
          const J = S.jump;
          for (let i = 1; i <= 6; i++) {
            const kk = P.k - i * 0.05;
            if (kk < 0) break;
            const A = 2 * J.to[1] + 2 * J.from[1] - 4 * (Math.max(J.from[1], J.to[1]) + 0.3);
            const Bq = 4 * (Math.max(J.from[1], J.to[1]) + 0.3) - 3 * J.from[1] - J.to[1];
            B.add({ p: [lerp(J.from[0], J.to[0], kk), A * kk * kk + Bq * kk + J.from[1], lerp(J.from[2], J.to[2], kk)], s: 0.05 * (1 - i / 8), col: PAL.gold[0], a: 1 - i / 7, shape: SHAPE.star, add: 1, rot: i });
          }
        }
        // 通用：脚下暖色光圈
        if (age >= 0 && age < 0.35) {
          const k = age / 0.35;
          B.add({ p: [0, 0.14, 0], s: lerp(0.2, 0.9, easeOut(k)), col: PAL.lamp, a: 0.5 * (1 - k), shape: SHAPE.ring, add: 1, mode: MODE.flat });
        }
        B.end();
      },
      dispose() { stickGeo.dispose(); stickMat.dispose(); starGeo.dispose(); starMat.dispose(); batch.dispose(); },
    };
    return api;
  },
};
