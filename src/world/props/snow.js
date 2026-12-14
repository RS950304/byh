// 雪堆 snow：「一个歪向一边的白色小山包」。美术圣经 6 节 snow 条、7 节 N1。
// 化掉后（form 为 pond 或 ice）直接用水洼的水面核心，所以冰、映光冰、倒影、泉眼、温泉都和 pond 一模一样。
import * as THREE from 'three';
import { PAL } from '../shared.js';
import { createPondCore } from './pond.js';
import {
  bake, merge, createPropMaterial, FxBatch, SHAPE, MODE,
  rng, clamp01, lerp, easeIn, easeOut, backOut, springBack, pulse, partnerDir, toLocalDir,
} from './_util-b.js';

const ORANGE = new THREE.Color('#F08A3C');
const MELT = 0.5, MELT_SLOW = 1.15;       // 融雪表演总长：平时压短（后面还有格子在等水），第一次发现放慢
const UNMELT = 0.9;

function snowGeometry(seed) {
  const r = rng(seed, 5);
  const jit = (g, amt) => {
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i);
      if (y < 0.005) continue;
      const k = Math.sin(p.getX(i) * 31 + seed) * Math.cos(p.getZ(i) * 27 + seed * 0.3);
      p.setXYZ(i, p.getX(i) * (1 + k * amt), y * (1 + k * amt * 0.6), p.getZ(i) * (1 + k * amt));
    }
    g.computeVertexNormals();
    return g;
  };
  // 大的：直径 0.46、高 0.30，顶点向一侧歪
  const big = new THREE.SphereGeometry(0.23, 10, 5, 0, Math.PI * 2, 0, Math.PI / 2);
  big.scale(1, 0.3 / 0.23, 0.92);
  {
    const p = big.attributes.position;
    for (let i = 0; i < p.count; i++) { const y = p.getY(i); p.setX(i, p.getX(i) - 0.07 * (y / 0.3) * (y / 0.3)); }
  }
  jit(big, 0.035);
  big.translate(-0.04, 0, 0);
  // 小的：直径 0.26，偏在一侧，坐在大的肩上，略高于地
  const small = new THREE.SphereGeometry(0.13, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2);
  small.scale(1, 0.17 / 0.13, 0.95);
  jit(small, 0.04);
  small.translate(0.17, 0.015, 0.03 + (r() - 0.5) * 0.04);
  return merge([bake(big, PAL.snow), bake(small, PAL.snow)]);
}

export const states = [
  { name: '基础', derived: {} },
  { name: '融雪', derived: { form: 'pond', formPath: ['snow', 'pond'], states: ['melted'] } },
  { name: '化后结冰', derived: { form: 'ice', formPath: ['snow', 'pond', 'ice'], states: ['melted', 'frozen'], partnerDirs: { N2: [1, 0] } } },
];

export default {
  id: 'snow',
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

    const geo = snowGeometry(seed);
    const mat = createPropMaterial({ colors: PAL.snow, night: 0.3, lo: 0.1, gam: 1.6, sky: 0.3 });
    const pile = new THREE.Mesh(geo, mat);
    pile.rotation.y = r() * 0.6 - 0.3;
    inner.add(pile);

    const batch = new FxBatch(96);
    group.userData.scale = scale;
    batch.sizeScale = scale;
    const core = createPondCore(ctx, { frame: group, batch });
    inner.add(core.root);
    core.root.add(batch.mesh);
    core.body.visible = false;

    const footprint = { r: 0.24 * scale, h: 0.3 };
    const S = { melted: false, dur: MELT, dir: [1, 0], meltT0: -1e9, unmeltT0: -1e9, trigT0: -1e9, trigS: 1, key: '' };
    const sparkP = 2 + r() * 1.0, sparkOff = r() * 3, breathPh = r() * 6.28;
    let now = 0;

    function setState(d = {}, opts = {}) {
      const melted = !!d.form && d.form !== 'snow';
      const anim = !!opts.animate;
      const delay = opts.delay || 0;
      if (melted !== S.melted) {
        S.melted = melted;
        if (melted) { S.meltT0 = anim ? now + delay : -1e9; S.unmeltT0 = -1e9; S.dur = opts.slow ? MELT_SLOW : MELT; S.dir = partnerDir(d, opts, 'N1', seed, 1); }
        else { S.unmeltT0 = anim ? now + delay : -1e9; S.meltT0 = -1e9; core.setVisual({ form: 'pond', states: [] }, { animate: false }); }
      }
      if (melted) {
        // 先化，化完再接着做水面上的事（结冰、倒影、泉眼……）
        const extra = anim && S.meltT0 > -1e8 ? Math.max(0, S.meltT0 + S.dur - now) : 0;
        core.setVisual(d, { ...opts, delay: anim ? Math.max(delay, extra) : 0 });
        footprint.r = core.footprint.r * scale; footprint.h = core.footprint.h;
      } else {
        footprint.r = 0.24 * scale; footprint.h = 0.3;
      }
    }

    function update(dt, t) {
      now = t;
      batch.begin();
      const B = batch;
      const tAge = t - S.trigT0;

      // —— 融雪 / 退回 的进度 ——
      let shift = null, pileY = 1, pileXZ = 1, pileVis = true, tint = 0, spread = 0, white = 0, pondVis = false, pebVis = false, sparkOn = 1;
      if (S.melted) {
        const a = S.meltT0 > -1e8 ? t - S.meltT0 : 99;
        if (a < 0) { /* 延迟中：还是雪 */ }
        else {
          // x：表演进度 0 到 1。先被染橙并朝热源一侧垮，再整个往背灯一侧塌出去、摊成一片水；
          // 白汽升得比小灯还高，水珠从背灯一侧滚出来——灯挡在前面时也看得出雪在化
          const x = a / S.dur;
          const away = toLocalDir(group, S.dir), ax = -away[0], az = -away[1];
          tint = x < 0.2 ? x / 0.2 : Math.max(0, 1 - (x - 0.55) / 0.25);
          const c = clamp01((x - 0.16) / 0.52);
          pileY = 1 - easeIn(c); pileXZ = 1 + 0.4 * easeOut(c);
          shift = [ax * 0.16 * easeOut(c), az * 0.16 * easeOut(c)];
          pileVis = c < 1;
          spread = x < 0.16 ? 0 : x < 0.75 ? 1.28 * easeOut((x - 0.16) / 0.59) : lerp(1.28, 1, clamp01((x - 0.75) / 0.5));
          pondVis = x >= 0.16;
          pebVis = !pileVis;
          sparkOn = a < 0.1 ? 1 : 0;
          // 白汽：一串小云团（夜蓝边、奶油身），从热源那一侧冒起来往上翻
          const sa = (a - 0.18 * S.dur) / 1.25;
          if (sa > 0 && sa < 1) {
            const n = low ? 5 : 8;
            for (const pass of [0, 1]) for (let i = 0; i < n; i++) {
              const u = clamp01(sa * 1.5 - i * 0.07);
              if (u <= 0 || u >= 1) continue;
              const an = i * 2.4, rr = 0.06 + 0.13 * u;
              const q = [-ax * 0.1 * (1 - u) + Math.cos(an) * rr, 0.12 + u * (0.62 + 0.1 * (i % 3)), -az * 0.1 * (1 - u) + Math.sin(an) * rr * 0.7];
              const sz = (0.15 + 0.24 * u) * (1 - 0.15 * (i % 3)), al = Math.min(1, (1 - u) * 2.4) * Math.min(1, u * 6);
              if (!pass) B.add({ p: [q[0] + 0.015, q[1] - 0.025, q[2]], s: sz * 1.16, col: '#7C93CC', a: 0.55 * al, shape: SHAPE.cloud, add: 0, bias: 0.1, rot: an });
              else B.add({ p: q, s: sz, col: i % 2 ? '#FBF6EA' : '#FFF0D2', a: 0.92 * al, shape: SHAPE.cloud, add: 0, bias: 0.12, rot: an });
            }
          }
          // 5 粒水珠从背灯一侧滚出
          const da = (x - 0.25) / 0.85;
          if (da > 0 && da < 1) {
            for (let i = 0; i < 5; i++) {
              const ang = Math.atan2(az, ax) + (i - 2) * 0.55;
              const rr = 0.2 + 0.32 * easeOut(da);
              const q = [Math.cos(ang) * rr, 0.07 + 0.1 * Math.abs(Math.sin(da * 8 + i)) * (1 - da), Math.sin(ang) * rr];
              const al = 1 - da * da;
              B.add({ p: q, s: 0.105, col: '#1D5A6C', a: al, shape: SHAPE.dot, add: 0, bias: 0.05 });
              B.add({ p: q, s: 0.08, col: '#8FD9C9', a: al, shape: SHAPE.dot, add: 0, bias: 0.07 });
              B.add({ p: [q[0] - 0.012, q[1] + 0.018, q[2]], s: 0.026, col: '#FFFFFF', a: al, shape: SHAPE.dot, add: 0, bias: 0.09 });
            }
          }
        }
      } else {
        const a = S.unmeltT0 > -1e8 ? t - S.unmeltT0 : 99;
        if (a < 0) { pileVis = false; pondVis = true; spread = 1; pebVis = true; sparkOn = 0; }
        else if (a < UNMELT) {
          // 水面从边缘向中心泛白收拢，再鼓成雪堆
          white = clamp01(a / 0.45);
          spread = lerp(1, 0.45, easeIn(clamp01(a / 0.5)));
          pondVis = a < 0.5; pebVis = false;
          const g = clamp01((a - 0.45) / 0.45);
          pileVis = g > 0;
          pileY = backOut(g, 2.0); pileXZ = lerp(0.6, 1, easeOut(g));
          sparkOn = a > 0.82 ? 1 : 0;
        }
      }

      // —— 待机：呼吸 2%；灯扫到：果冻一样塌到 75% 再鼓回 ——
      const br = 1 + 0.02 * Math.sin((t / 3) * Math.PI * 2 + breathPh);
      const sq = springBack(tAge, 2.0, 6) * 0.25 * S.trigS;
      pile.scale.set(pileXZ * br * (1 + sq * 0.45), pileY * br * (1 - sq), pileXZ * br * (1 + sq * 0.45));
      pile.position.set(shift ? shift[0] : 0, 0, shift ? shift[1] : 0);
      pile.visible = pileVis && pileY > 0.01;
      mat.uniforms.uFlash.value = pulse(tAge, 0.02, 0.5) * 0.6 * S.trigS;
      mat.uniforms.uTint.value.set(ORANGE.r, ORANGE.g, ORANGE.b, tint * 0.3);
      mat.uniforms.uFlash.value = Math.max(mat.uniforms.uFlash.value, tint * 0.5);
      core.body.visible = pondVis;
      core.pebbles.visible = pebVis;

      if (pile.visible) {
        const top = 0.31 * pileY * br;
        // 十字闪光：每 2 到 3 秒亮一次（0.3 秒）
        const ph = (t + sparkOff) % sparkP;
        const sa = ph < 0.3 ? Math.sin((Math.PI * ph) / 0.3) : 0;
        if (sparkOn) {
          B.add({ p: [-0.09, top + 0.03, 0.02], s: 0.14 * (0.6 + 0.4 * sa), col: '#FFFFFF', a: 0.25 + 0.75 * sa, shape: SHAPE.sparkle, add: 1 });
        }
        // 灯扫到：顶上扬起 6 粒雪粉再落回
        if (tAge >= 0 && tAge < 0.75) {
          const k = tAge / 0.75;
          for (let i = 0; i < 6; i++) {
            const ang = i * 1.05 + seed;
            const rr = 0.04 + 0.12 * k;
            B.add({ p: [-0.05 + Math.cos(ang) * rr, top + (0.18 + 0.06 * (i % 3)) * 4 * k * (1 - k), Math.sin(ang) * rr], s: 0.07, col: PAL.snow[0], a: 1 - k * 0.5, shape: SHAPE.dot, add: 0 });
          }
        }
      }
      // 灯扫到（通用）：脚下暖色光圈 0.2u 扩到 0.9u（350 毫秒）
      if (!S.melted && tAge >= 0 && tAge < 0.35) {
        const k = tAge / 0.35;
        B.add({ p: [0, 0.13, 0], s: lerp(0.2, 0.9, easeOut(k)), col: PAL.lamp, a: 0.55 * (1 - k), shape: SHAPE.ring, add: 1, mode: MODE.flat });
      }

      core.update(t, { spread: Math.max(spread, 0.001), white });
      batch.end();
    }

    return {
      group,
      footprint,
      setState,
      trigger(s = 1) { S.trigT0 = now; S.trigS = s; if (S.melted) core.trigger(s); },
      chime(s = 1) { core.chime(s); },
      update,
      dispose() { geo.dispose(); mat.dispose(); core.dispose(); batch.dispose(); },
    };
  },
};
