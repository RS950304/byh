// 水洼 pond：「一片贴在地上的青色豆荚」。美术圣经 6 节 pond 条、7 节 N2/N8/N11/N12/W4。
// 形态：水（基础）、冰 frozen、映光冰 litIce、倒影 reflection、泉眼 spring、温泉 hotSpring。
// 水面是一张手绘波带着色器（不做反射折射）；倒影、光条、冻结线、裂冰都画在着色器里。
// 泉眼的小瀑布整条画在这里：水从石头顶上靠近水洼的一侧涌出，朝盘外偏一点（从镜头这边看不会被石头挡住），
// 划一道矮弧落进水里；落点有白沫、同心波纹、水冠。石头离多远由应用层补的 derived.partnerDist.N11 给（没有时按 1 单位）。
//
// 方向扩展（props-api 之外，可选）：opts.partnerDirs 或 derived.partnerDirs = { N2:[x,z], N8:[x,z], N11:[x,z], N12:[x,z] }，
// 转盘本地坐标里「从本物指向那位邻居」的方向；不给时按种子取一个固定方向。
// 倒影形状：opts.reflectKind 或 derived.reflectKind = 'star' | 'lamp' | 'dot'（默认 'dot'）。
import * as THREE from 'three';
import { SHARED, GLSL_LAMP, GLSL_HASH, PAL } from '../shared.js';
import {
  bake, flatten, merge, createPropMaterial, FxBatch, SHAPE, MODE, GLSL_STAR5,
  Tween, rng, toLocalDir, partnerDir, hasState, clamp01, lerp, easeOut, pulse, lampShade,
} from './_util-b.js';

const C = (h) => new THREE.Color(h);
const WATER = [C('#8FD9C9'), C('#3C9A96'), C('#1D5A6C')];
const MILK = [C('#B4EBDC'), C('#45B9AD'), C('#1B8488')];     // 温泉：玉色的水，心里深、岸边浅。再白就和雪、和泡泡糊在一起
const ICE = [C('#F0FAFF'), C('#A8D8EF'), C('#5B97C6')];
const RIM = C('#C9F0E4');
const LAMP_REF = C('#FFD08A');
const SURF_Y = 0.015;     // 水面高度。地表草窝把占地内的草全部收掉，贴地即可
const ICE_H = 0.03;       // 冰面抬高成薄板
const HOT_SX = 1.32, HOT_SZ = 1.42;      // 温泉比平时的水洼只大一小圈：再大就没过紧邻的石头和灯，像站在水里

/** 豆形轮廓：12 边，长 0.56、宽 0.40，+z 一侧凹进去 */
function beanOutline(n = 12, jitter = null) {
  const pts = [];
  for (let i = 0; i < n; i++) {
    const th = (i / n) * Math.PI * 2;
    let dAng = Math.atan2(Math.sin(th - Math.PI / 2), Math.cos(th - Math.PI / 2));
    let k = (1 - 0.2 * Math.exp(-Math.pow(dAng / 0.55, 2))) * (1 + 0.07 * Math.cos(th));
    if (jitter) k *= jitter(i);
    pts.push([Math.cos(th) * 0.28 * k, Math.sin(th) * 0.2 * k]);
  }
  return pts;
}

function fanGeometry(pts, y) {
  const pos = [], edge = [], top = [], nrm = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    pos.push(0, y, 0, b[0], y, b[1], a[0], y, a[1]);
    edge.push(0, 1, 1); top.push(1, 1, 1); nrm.push(0, 1, 0, 0, 1, 0, 0, 1, 0);
  }
  return { pos, edge, top, nrm };
}

function waterGeometry(pts) {
  const f = fanGeometry(pts, SURF_Y);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(f.pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(f.nrm, 3));
  g.setAttribute('aEdge', new THREE.Float32BufferAttribute(f.edge, 1));
  g.setAttribute('aTop', new THREE.Float32BufferAttribute(f.top, 1));
  return g;
}

function iceGeometry(pts) {
  const y1 = SURF_Y + ICE_H;
  const f = fanGeometry(pts, y1);
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    const nx = b[1] - a[1], nz = -(b[0] - a[0]);
    const l = Math.hypot(nx, nz) || 1;
    f.pos.push(a[0], 0, a[1], b[0], 0, b[1], b[0], y1, b[1], a[0], 0, a[1], b[0], y1, b[1], a[0], y1, a[1]);
    for (let k = 0; k < 6; k++) { f.edge.push(1); f.top.push(0); f.nrm.push(-nx / l, 0, -nz / l); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(f.pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(f.nrm, 3));
  g.setAttribute('aEdge', new THREE.Float32BufferAttribute(f.edge, 1));
  g.setAttribute('aTop', new THREE.Float32BufferAttribute(f.top, 1));
  return g;
}

const VERT = /* glsl */ `
  attribute float aEdge; attribute float aTop;
  varying vec2 vP; varying float vEdge; varying vec3 vWp; varying float vTop;
  void main() {
    vP = position.xz; vEdge = aEdge; vTop = aTop;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWp = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }`;

const FRAG = /* glsl */ `
  varying vec2 vP; varying float vEdge; varying vec3 vWp; varying float vTop;
  uniform float uT, uHot, uWarmIce, uCrack, uBreak, uFlash, uWhite, uSurfY, uReflFlash, uIceFlash, uLampRefOn;
  uniform vec3 uW0, uW1, uW2, uM0, uM1, uM2, uI0, uI1, uI2, uRimC, uGold, uCore, uLampRef, uSnowLt, uSnowMd, uCenterW;
  uniform vec4 uRip[4];
  uniform vec4 uSpring;   // 落点 xz、量、水冠年龄
  uniform vec4 uRefl;     // 位置 xz、形状（1 星 2 灯 3 圆点）、量
  uniform vec4 uFreeze;   // 冷源方向 xz、进度、-
  uniform vec4 uBar;      // 光源方向 xz、进度、爆亮
  ${GLSL_LAMP}
  ${GLSL_HASH}
  ${GLSL_STAR5}

  // 手绘波带：中色打底，带里一笔一笔断开的亮/暗波纹
  vec3 bands(vec2 q, float slide, vec3 c0, vec3 c1, vec3 c2) {
    float bw = 0.046;
    float yy = q.y + slide;
    float bi = floor(yy / bw);
    float f = fract(yy / bw);
    float h = h21(vec2(bi, 3.7));
    // 每条带切成一段段短笔触，笔触两头尖
    float xx = q.x / 0.15 + h * 7.0;
    float ci = floor(xx), fx = fract(xx);
    float hc = h21(vec2(ci, bi + 11.0));
    float len = 0.6 + 0.38 * hc;
    float taper = clamp(1.0 - pow((fx - 0.5) / (len * 0.5), 2.0), 0.0, 1.0);
    float center = 0.5 + 0.2 * sin(q.x * 30.0 + h * 6.28);
    float thick = (0.12 + 0.08 * h) * sqrt(taper);
    float s = (1.0 - smoothstep(thick * 0.5, thick, abs(f - center))) * step(0.02, taper);
    vec3 base = mix(c1, c2, 0.3 * (1.0 - vEdge));
    vec3 sc = hc < 0.36 ? c0 : (hc < 0.7 ? mix(c1, c2, 0.75) : c1);
    return mix(base, sc, s);
  }

  float segDist(vec2 p, vec2 a, vec2 b) {
    vec2 pa = p - a, ba = b - a;
    float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);
    return length(pa - ba * h);
  }

  vec3 iceTop(vec2 p, float la) {
    // 冰面以「中」级色为主，亮级只给灯下的一片斜向渐亮，暗级给离灯的一侧：不许整块发白（会和雪混）
    float diag = clamp((p.x * 0.8 - p.y) * 3.0, -1.0, 1.0);
    vec3 c = mix(uI1, uI2, 0.35 * (1.0 - la) + 0.15 * max(-diag, 0.0));
    c = mix(c, uI0, 0.45 * smoothstep(0.2, 1.0, la * (0.6 + 0.4 * diag)));
    // 两三道斜的白色反光条
    vec2 ax = normalize(vec2(1.0, 0.75));
    float a = dot(p, ax), b = dot(p, vec2(-ax.y, ax.x));
    float st = (1.0 - smoothstep(0.009, 0.014, abs(a + 0.07))) * (1.0 - smoothstep(0.06, 0.08, abs(b + 0.01)));
    st = max(st, (1.0 - smoothstep(0.004, 0.007, abs(a + 0.04))) * (1.0 - smoothstep(0.035, 0.05, abs(b - 0.01))));
    st = max(st, (1.0 - smoothstep(0.007, 0.011, abs(a - 0.09))) * (1.0 - smoothstep(0.04, 0.055, abs(b - 0.02))));
    c = mix(c, uI0 * 1.04, st * 0.9);
    // 一道细裂纹（折线）
    float cr = min(segDist(p, vec2(-0.02, 0.07), vec2(0.035, 0.02)), segDist(p, vec2(0.035, 0.02), vec2(0.05, -0.05)));
    cr = min(cr, segDist(p, vec2(0.035, 0.02), vec2(0.1, 0.045)));
    c = mix(c, uI2, (1.0 - smoothstep(0.0025, 0.005, cr)) * 0.85);
    return c;
  }

  void main() {
    vec2 p = vP;
    float la = lampAtten(vWp.xz);
    float far = 1.0 - smoothstep(0.0, 0.32, la);
    vec3 w0 = mix(uW0, uM0, uHot), w1 = mix(uW1, uM1, uHot), w2 = mix(uW2, uM2, uHot);
    vec3 col;

    // —— 水 ——
    // 泉眼时波带换成以落点为圆心的同心波纹
    vec2 sd = p - uSpring.xy;
    float sdist = length(sd);
    vec3 lin = bands(p, uT * 0.032, w0, w1, w2);
    vec3 con = bands(vec2(atan(sd.y, sd.x) * 0.09, -sdist), uT * 0.08, w0, w1, w2);
    vec3 water = mix(lin, con, uSpring.z);
    // 泉眼：每 0.8 秒一圈扩到岸边；落点一小团白沫
    if (uSpring.z > 0.0) {
      for (int k = 0; k < 3; k++) {
        float s = fract(uT / 2.4 + float(k) / 3.0);
        float rr = 0.03 + s * 0.36;
        float ring = 1.0 - smoothstep(0.0, 0.008 + 0.006 * s, abs(sdist - rr));
        water = mix(water, uRimC, ring * (1.0 - s) * 0.85 * uSpring.z);
      }
      float ca = uSpring.w;
      if (ca >= 0.0 && ca < 0.9) {
        float rr = 0.03 + ca * 0.42;
        float ring = 1.0 - smoothstep(0.0, 0.014, abs(sdist - rr));
        water = mix(water, vec3(1.0), ring * (1.0 - ca / 0.9) * uSpring.z);
      }
      float foam = 1.0 - smoothstep(0.022, 0.05, sdist + (vn(p * 70.0 + uT * 4.0) - 0.5) * 0.03);
      water = mix(water, vec3(0.96, 1.0, 0.98), foam * uSpring.z);
    }
    // 灯扫到的同心圈、水珠落回的小圈
    for (int i = 0; i < 4; i++) {
      vec4 r = uRip[i];
      float age = uT - r.z;
      if (age < 0.0 || age > 0.7) continue;
      float d = length(p - r.xy);
      float k = age / 0.6;
      float r1 = mix(0.05, 0.25, 1.0 - pow(1.0 - clamp(k, 0.0, 1.0), 2.0));
      float r2 = r1 * 0.55;
      float ring = max(1.0 - smoothstep(0.0, 0.01, abs(d - r1)), 0.7 * (1.0 - smoothstep(0.0, 0.009, abs(d - r2))));
      water = mix(water, uRimC, ring * (1.0 - clamp(age / 0.7, 0.0, 1.0)) * r.w);
    }
    // 倒影：光源形状，被波带切成几段并左右错动
    if (uRefl.w > 0.0) {
      vec2 rp = p - uRefl.xy;
      float sy = (rp.y + uT * 0.032) / 0.05;
      float sl = floor(sy);
      rp.x += sin(sl * 2.3 + uT * 2.1) * 0.007;
      float gap = smoothstep(0.0, 0.22, fract(sy)) * (1.0 - smoothstep(0.8, 1.0, fract(sy)));
      vec2 q = vec2(rp.x, -rp.y) / 0.08;
      float dd;
      if (uRefl.z < 1.5) dd = sdStar5(q, 0.95, 0.45);
      else if (uRefl.z < 2.5) { vec2 b = abs(q) - vec2(0.55, 0.7); dd = length(max(b, 0.0)) + min(max(b.x, b.y), 0.0); }
      else dd = length(q) - 0.5;
      float m = (1.0 - smoothstep(-0.04, 0.1, dd)) * mix(0.55, 1.0, gap);
      water = mix(water, uGold * (1.0 + 0.6 * uReflFlash), clamp(m * uRefl.w, 0.0, 1.0));
    }

    // 温泉：岸边一圈暖光，水面几片暖色光斑慢慢漂
    if (uHot > 0.01) {
      float wl = smoothstep(0.52, 0.66, vn(vec2(p.x * 9.0 + uT * 0.22, p.y * 17.0 - uT * 0.12)));
      float we = smoothstep(0.70, 0.98, vEdge);
      water = mix(water, vec3(1.0, 0.72, 0.36), clamp(we * 0.50 + wl * 0.22 * (1.0 - we), 0.0, 0.8) * uHot);
    }

    // —— 冰 ——
    vec3 ice = iceTop(p, la);
    #ifdef ICE
    if (vTop < 0.5) ice = mix(uI2, uI1, 0.35 + 0.4 * la);
    // 退回：裂纹变多、冰板碎开下沉，缝里露出水
    if (uCrack > 0.0) {
      vec2 c0 = vec2(0.02, -0.01);
      vec2 dv = p - c0;
      float ang = atan(dv.y, dv.x);
      float best = 1.0;
      for (int k = 0; k < 5; k++) {
        if (float(k) >= uCrack * 5.0) break;
        float a0 = float(k) * 1.2566 + 0.4 * sin(float(k) * 3.1);
        vec2 dir = vec2(cos(a0), sin(a0));
        float along = dot(dv, dir);
        float perp = abs(dot(dv, vec2(-dir.y, dir.x)) + 0.01 * sin(along * 60.0));
        if (along > 0.0) best = min(best, perp);
      }
      float gw = 0.003 + uBreak * 0.03;
      float gapm = 1.0 - smoothstep(gw, gw + 0.004, best);
      ice = mix(ice, mix(ice, w1, 0.75), uBreak);
      ice = mix(ice, uI2, gapm * (1.0 - uBreak));
      ice = mix(ice, water, gapm * uBreak);
    }
    #endif
    // 映光冰：冰色向暖偏一档
    ice = mix(ice, mix(ice, uI2, 0.34 * la) * vec3(1.06, 1.0, 0.86) + uGold * 0.05 * (1.0 - la), uWarmIce);

    // 结冰：一条白色冻结线从冷源那一侧扫过，线后变成冰
    float frz = 0.0, frost = 0.0;
    #ifdef ICE
    frz = 1.0;
    #else
    if (uFreeze.z > 0.0) {
      float s = dot(p, uFreeze.xy);
      float L = mix(0.36, -0.36, uFreeze.z) + (vn(p * 45.0) - 0.5) * 0.035;
      frz = smoothstep(L - 0.004, L + 0.004, s);
      frost = 1.0 - smoothstep(0.0, 0.016, abs(s - L));
    }
    #endif
    col = mix(water, ice, frz);
    col = mix(col, vec3(1.0), frost * 0.9);

    // 岸线细亮边
    float rim = smoothstep(0.9, 0.95, vEdge) * vTop;
    col = mix(col, mix(mix(uRimC, vec3(1.0, 0.80, 0.48), uHot), uI0, frz), rim * 0.9);

    // 映光冰：横贯的光条 + 流动
    if (frz > 0.5 && uBar.z > 0.0) {
      vec2 dl = uBar.xy;
      float al = dot(p, dl), pr = dot(p, vec2(-dl.y, dl.x));
      float hw = 0.05 * (1.0 + uBar.w);
      float m = 1.0 - smoothstep(hw * 0.45, hw, abs(pr));
      m *= 1.0 - smoothstep(0.17, 0.27, abs(al));
      m *= smoothstep(mix(0.3, -0.3, uBar.z) - 0.02, mix(0.3, -0.3, uBar.z) + 0.02, al);
      float flow = 0.7 + 0.3 * sin((al / 0.6 + uT / 1.5) * 6.2832);
      col = mix(col, uGold * 0.9, clamp((1.0 - smoothstep(hw * 0.9, hw * 1.5, abs(pr))) * smoothstep(0.0, 0.3, m + 0.25) * (1.0 - smoothstep(0.17, 0.27, abs(al))) * uBar.z * 0.55 * vTop, 0.0, 1.0));
      col = mix(col, uCore * (1.0 + 0.5 * uBar.w), clamp(m * flow * vTop, 0.0, 1.0));
    }

    // 提灯的倒影：水上是一枚被波带切碎的拉长暖色，冰上是一个清晰的椭圆，随转盘转动滑过
    if (uLampRefOn > 0.0) {
      vec3 Cm = cameraPosition;
      vec3 M = vec3(uLampPos.x, 2.0 * uSurfY - uLampPos.y, uLampPos.z);
      vec3 P = Cm + (M - Cm) * ((Cm.y - uSurfY) / max(Cm.y - M.y, 1e-3));
      vec2 off = P.xz - uCenterW.xz;
      float L = length(off), lim = 0.12;
      if (L > lim) off *= lim / L;
      vec2 pc = uCenterW.xz + off;
      vec2 ax = normalize(pc - Cm.xz);
      vec2 dd = vWp.xz - pc;
      float u = dot(dd, ax), v = dot(dd, vec2(-ax.y, ax.x));
      float lit = lampAtten(uCenterW.xz);
      float wm = (1.0 - smoothstep(0.7, 1.0, length(vec2(u / 0.085, v / 0.026))));
      wm *= 0.45 + 0.55 * step(0.4, fract(u / 0.022 + uT * 0.8));
      float im = 1.0 - smoothstep(0.85, 1.0, length(vec2(u / 0.06, v / 0.04)));
      float m = mix(wm, im, frz) * lit * vTop * (1.0 + uIceFlash);
      col = mix(col, uLampRef * (1.0 + 0.5 * uIceFlash), clamp(m, 0.0, 1.0));
    }

    // 雪退回：水面从边缘向中心泛白
    float wh = smoothstep(1.02 - uWhite - 0.06, 1.02 - uWhite, vEdge) * step(0.001, uWhite);
    col = mix(col, mix(uSnowMd, uSnowLt, la), wh);

    // 离灯远：暗部往夜蓝靠；灯下：微微染暖
    col = mix(col, mix(col * 0.55, vec3(0.03, 0.06, 0.14), 0.4), far * 0.45);
    col += uLampCol * 0.05 * la * (1.0 - 0.8 * frz * uWarmIce);
    col = mix(col, col * 1.25 + 0.03, uFlash);
    gl_FragColor = vec4(col, 1.0);
    #include <colorspace_fragment>
  }`;

/**
 * 水面核心：pond 自己用，snow 化掉之后也直接用它（「造型与 pond 基础形态完全相同」）。
 * frame：应用层摆放的那个 group（用来把转盘本地方向换到道具本地）；batch：共用的特效批次。
 */
export function createPondCore(ctx, { frame, batch }) {
  const seed = ctx.seed | 0;
  const low = ctx.quality === 'low';
  const r = rng(seed, 11);
  const root = new THREE.Group();     // 坐标系与外层一致；粒子坐标都在这里
  const body = new THREE.Group();     // 雪化时摊开、退回时收拢
  root.add(body);

  const outline = beanOutline(12);
  const iceOutline = beanOutline(10, (i) => (i % 2 === 0 ? 1.06 + 0.04 * Math.sin(seed + i) : 0.9 + 0.03 * Math.cos(seed * 1.7 + i)));

  const U = {
    ...SHARED,
    uT: { value: 0 }, uHot: { value: 0 }, uWarmIce: { value: 0 }, uCrack: { value: 0 }, uBreak: { value: 0 },
    uFlash: { value: 0 }, uWhite: { value: 0 }, uSurfY: { value: SURF_Y }, uReflFlash: { value: 0 }, uIceFlash: { value: 0 },
    uLampRefOn: { value: 1 },
    uW0: { value: WATER[0] }, uW1: { value: WATER[1] }, uW2: { value: WATER[2] },
    uM0: { value: MILK[0] }, uM1: { value: MILK[1] }, uM2: { value: MILK[2] },
    uI0: { value: ICE[0] }, uI1: { value: ICE[1] }, uI2: { value: ICE[2] },
    uRimC: { value: RIM }, uGold: { value: PAL.gold[0] }, uCore: { value: PAL.lampCore }, uLampRef: { value: LAMP_REF },
    uSnowLt: { value: PAL.snow[0] }, uSnowMd: { value: PAL.snow[1] }, uCenterW: { value: new THREE.Vector3() },
    uRip: { value: [0, 1, 2, 3].map(() => new THREE.Vector4(0, 0, -100, 0)) },
    uSpring: { value: new THREE.Vector4(0, 0, 0, -1) },
    uRefl: { value: new THREE.Vector4(0, 0, 3, 0) },
    uFreeze: { value: new THREE.Vector4(1, 0, 0, 0) },
    uBar: { value: new THREE.Vector4(1, 0, 0, 0) },
  };
  const waterMat = new THREE.ShaderMaterial({ uniforms: U, vertexShader: VERT, fragmentShader: FRAG });
  const iceMat = new THREE.ShaderMaterial({ uniforms: U, vertexShader: VERT, fragmentShader: FRAG, defines: { ICE: 1 } });
  const water = new THREE.Mesh(waterGeometry(outline), waterMat);
  const ice = new THREE.Mesh(iceGeometry(iceOutline), iceMat);
  body.add(water, ice);

  // 岸边卵石：常态 2 颗；温泉时换成外扩后的 2 颗 + 另外 3 颗（同一网格，drawRange 切换）
  const pebMat = createPropMaterial({ colors: PAL.stone, night: 0.5 });
  const pebs = [];
  const placePeb = (ang, size, sx, sz, salt) => {
    const rr = rng(seed, salt);
    const g = flatten(new THREE.IcosahedronGeometry(size / 2, 0));
    g.scale(1 + rr() * 0.25, 0.55 + rr() * 0.15, 1 - rr() * 0.1);
    g.rotateY(rr() * 6.28);
    const th = ang;
    // 找轮廓在这个角度上的半径
    const k = (1 - 0.2 * Math.exp(-Math.pow(Math.atan2(Math.sin(th - Math.PI / 2), Math.cos(th - Math.PI / 2)) / 0.55, 2))) * (1 + 0.07 * Math.cos(th));
    const rx = Math.cos(th) * 0.28 * k * sx, rz = Math.sin(th) * 0.2 * k * sz;
    const out = 1 + (size * 0.45) / Math.hypot(rx, rz);
    g.translate(rx * out, SURF_Y - 0.015 + size * 0.2, rz * out);
    pebs.push(bake(g, PAL.stone));
  };
  const a1 = Math.PI * 0.82 + r() * 0.3, a2 = -Math.PI * 0.12 + r() * 0.3;
  placePeb(a1, 0.1, 1, 1, 1); placePeb(a2, 0.07, 1, 1, 2);
  placePeb(a1, 0.1, HOT_SX, HOT_SZ, 1); placePeb(a2, 0.07, HOT_SX, HOT_SZ, 2);
  placePeb(Math.PI * 1.35, 0.08, HOT_SX, HOT_SZ, 3); placePeb(Math.PI * 0.32, 0.065, HOT_SX, HOT_SZ, 4); placePeb(-Math.PI * 0.55, 0.075, HOT_SX, HOT_SZ, 5);
  const per = pebs.map((g) => g.attributes.position.count);
  const pebGeo = merge(pebs);
  const pebbles = new THREE.Mesh(pebGeo, pebMat);
  const pebRange = (hot) => {
    if (hot) pebGeo.setDrawRange(per[0] + per[1], per[2] + per[3] + per[4] + per[5] + per[6]);
    else pebGeo.setDrawRange(0, per[0] + per[1]);
  };
  pebRange(false);
  body.add(pebbles);

  // —— 状态 ——
  const S = {
    ice: false, freezeT0: -1e9, thawT0: -1e9,
    dirs: { N2: [1, 0], N8: [1, 0], N11: [1, 0], N12: [1, 0] },
    bar: new Tween(0), refl: new Tween(0), spring: new Tween(0), hot: new Tween(0),
    hotT0: -1e9, hotAnim: false, reflT0: -1e9, barT0: -1e9,
    springDist: 1, fz: 0.5, reflKind: 3, trigT0: -1e9, trigS: 1, chimeT0: -1e9, chimeS: 1,
    key: '',
  };
  let now = 0;

  const footprint = { r: 0.28, h: 0.02 };

  function setVisual(d, opts = {}) {
    const states = d.states || [];
    const wantIce = d.form === 'ice' || states.includes('frozen');
    const kindName = opts.reflectKind || d.reflectKind || 'dot';
    const key = JSON.stringify([wantIce, states.slice().sort(), kindName, opts.partnerDirs || d.partnerDirs || null]);
    if (key === S.key) return;
    S.key = key;
    const anim = !!opts.animate;
    const t0 = anim ? now + (opts.delay || 0) : -1e9;
    for (const [rule, salt] of [['N2', 2], ['N8', 8], ['N11', 11], ['N12', 12]]) S.dirs[rule] = partnerDir(d, opts, rule, seed, salt);

    S.springDist = (d.partnerDist && d.partnerDist.N11) || 1;
    if (wantIce !== S.ice) {
      if (wantIce) { S.freezeT0 = t0; S.thawT0 = -1e9; } else { S.thawT0 = t0; S.freezeT0 = -1e9; }
      S.ice = wantIce;
    }
    if (anim) S.fz = opts.slow ? 0.5 : 0.24;            // 冻结线扫过的时长：平时压短，第一次发现放慢
    const iceStart = anim && wantIce && S.freezeT0 > -1e8 && now < S.freezeT0 + S.fz ? S.fz + (opts.slow ? 0.2 : 0.02) : 0;
    const lit = wantIce && states.includes('litIce');
    if (S.bar.set(lit ? 1 : 0, now, anim ? t0 + iceStart + (lit ? 0.1 : 0) : -1e9, anim ? (opts.slow ? 0.35 : 0.22) : 0.001, easeOut) && lit) S.barT0 = t0 + iceStart;
    const refl = !wantIce && states.includes('reflection');
    S.reflKind = kindName === 'star' ? 1 : kindName === 'lamp' ? 2 : 3;
    if (S.refl.set(refl ? 1 : 0, now, anim ? t0 + (refl ? 0.3 : 0) : -1e9, anim ? 0.25 : 0.001) && refl) S.reflT0 = t0;
    const spring = !wantIce && states.includes('spring');
    S.spring.set(spring ? 1 : 0, now, anim ? t0 + 0.3 : -1e9, anim ? 0.5 : 0.001);
    const hot = !wantIce && states.includes('hotSpring');
    if (S.hot.set(hot ? 1 : 0, now, anim ? t0 + (hot ? 0.5 : 0) : -1e9, anim ? (hot ? 1.0 : 0.6) : 0.001) && hot) { S.hotT0 = t0; S.hotAnim = anim; }
    footprint.r = hot ? 0.36 : 0.28;
    footprint.h = wantIce ? 0.04 : 0.02;
  }

  /** 落点（道具本地）：朝石头一侧，再往盘外（本地 +z）让一点 */
  function springAt(d) {
    const x = d[0] * 0.15, z = d[1] * 0.1 + 0.055;
    return [x, z];
  }
  function trigger(s = 1) { S.trigT0 = now; S.trigS = s; }
  function chime(s = 1) { S.chimeT0 = now; S.chimeS = s; }

  const tmpV = new THREE.Vector3();
  /** spread：雪化时水面摊开的比例（0 到 1）；white：退回时从边缘泛白的比例 */
  function update(t, { spread = 1, white = 0 } = {}) {
    now = t;
    U.uT.value = t;
    body.scale.set(spread, 1, spread);
    U.uWhite.value = white;

    const L = (rule) => toLocalDir(frame, S.dirs[rule]);
    const dFreeze = L('N2'), dBar = L('N8'), dSpring = L('N11'), dRefl = L('N12');

    // 冰与水的切换
    let showIce = S.ice, freezeK = 0, crack = 0, brk = 0, sinkY = 0;
    const fp = (t - S.freezeT0) / S.fz;
    if (S.ice && fp < 1 && S.freezeT0 > -1e8) { showIce = false; freezeK = clamp01(fp); }
    const tp = (t - S.thawT0) / 0.7;
    if (!S.ice && tp < 1 && S.thawT0 > -1e8) {
      if (tp >= 0) { showIce = true; crack = clamp01(tp / 0.3); brk = clamp01((tp - 0.3) / 0.7); sinkY = -ICE_H * brk; }
      else showIce = true;
    }
    water.visible = !showIce; ice.visible = showIce;
    ice.position.y = sinkY;
    U.uFreeze.value.set(dFreeze[0], dFreeze[1], freezeK, 0);
    U.uCrack.value = crack; U.uBreak.value = brk;

    const bar = S.bar.at(t);
    const refl = S.refl.at(t), spring = S.spring.at(t), hot = S.hot.at(t);
    U.uWarmIce.value = bar > 0 ? Math.min(1, bar * 1.5) : 0;
    const tAge = t - S.trigT0;
    const barFlash = S.ice ? (tAge < 0.08 ? tAge / 0.08 : Math.max(0, 1 - (tAge - 0.08) / 0.8)) * (tAge >= 0 ? 1 : 0) : 0;
    U.uBar.value.set(dBar[0], dBar[1], bar, barFlash * S.trigS);
    U.uRefl.value.set(dRefl[0] * 0.085, dRefl[1] * 0.06, S.reflKind, refl);
    const sp = springAt(dSpring);
    U.uSpring.value.set(sp[0], sp[1], spring, S.chimeT0 > -1e8 ? t - S.chimeT0 : -1);
    U.uHot.value = hot;
    water.scale.set(lerp(1, HOT_SX, hot), 1, lerp(1, HOT_SZ, hot));
    pebRange(hot > 0.5);

    // 灯扫到
    const reflLead = refl > 0.5 ? 0.1 : 0;      // 倒影先亮，水珠再跳
    U.uReflFlash.value = pulse(tAge, 0.05, 0.5) * S.trigS;
    U.uIceFlash.value = S.ice ? pulse(tAge, 0.05, 0.6) * S.trigS : 0;
    U.uFlash.value = S.ice ? 0 : pulse(tAge, 0.06, 0.4) * 0.25 * S.trigS;
    if (!S.ice) {
      U.uRip.value[0].set(0, 0, S.trigT0 + reflLead, 0.9 * S.trigS);
      U.uRip.value[1].set(0, 0, S.trigT0 + reflLead + 0.4, 0.6 * S.trigS);
    } else {
      U.uRip.value[0].z = U.uRip.value[1].z = -100;
    }
    U.uRip.value[2].set(U.uRefl.value.x, U.uRefl.value.y, S.reflT0 + 0.3, 0.8);
    U.uRip.value[3].set(sp[0], sp[1], S.chimeT0, 0);

    root.updateWorldMatrix(true, false);
    tmpV.set(0, 0, 0).applyMatrix4(root.matrixWorld);
    U.uCenterW.value.copy(tmpV);
    U.uSurfY.value = tmpV.y + (showIce ? SURF_Y + ICE_H : SURF_Y) * spread;

    // —— 粒子 ——
    const B = batch;
    const sc = spread;
    // 水珠从水心跳起 0.35u，0.4 秒落回
    if (!S.ice) {
      const a = tAge - reflLead;
      if (a >= 0 && a < 0.4) {
        const k = a / 0.4;
        B.add({ p: [0, SURF_Y + 0.35 * S.trigS * 4 * k * (1 - k) + 0.02, 0], s: 0.09, col: RIM, a: 1, shape: SHAPE.dot, add: 0 });
      }
    } else if (tAge >= 0 && tAge < 0.6) {
      // 冰：3 粒冰晶弹起
      for (let i = 0; i < 3; i++) {
        const ang = i * 2.1 + seed * 0.37, k = tAge / 0.6;
        const rr = 0.04 + 0.12 * k;
        B.add({ p: [Math.cos(ang) * rr, SURF_Y + ICE_H + 0.25 * 4 * k * (1 - k), Math.sin(ang) * rr], s: 0.14, col: '#F0FAFF', a: 1 - k * 0.6, shape: SHAPE.sparkle, add: 1 });
      }
    }
    // 结冰结束：「叮」一下十字光 + 3 粒冰晶
    if (S.ice && S.freezeT0 > -1e8 && fp >= 1 && t - S.freezeT0 - S.fz < 0.4) {
      const k = (t - S.freezeT0 - S.fz) / 0.4;
      B.add({ p: [-dFreeze[0] * 0.08, SURF_Y + ICE_H + 0.06, -dFreeze[1] * 0.08], s: 0.5 * (1 - k * 0.5), col: '#FFFFFF', a: 1 - k, shape: SHAPE.sparkle, add: 1 });
      for (let i = 0; i < 3; i++) {
        const ang = i * 2.1 + 0.5, rr = 0.06 + 0.1 * k;
        B.add({ p: [Math.cos(ang) * rr, SURF_Y + ICE_H + 0.2 * 4 * k * (1 - k), Math.sin(ang) * rr], s: 0.14, col: '#F0FAFF', a: 1 - k, shape: SHAPE.sparkle, add: 1 });
      }
    }
    // 映光冰：金色光晕 + 出口冰沿 3 粒闪烁金点；进场时一缕金光落到近侧冰沿
    if (bar > 0.01) {
      const shade = lampShade(frame);                 // 灯下光晕减半再减：保住冰面上那道斜光条
      B.add({ p: [0, SURF_Y + ICE_H + 0.03, 0], s: 0.6 * (1 + 0.3 * barFlash), col: PAL.gold[0], a: 0.3 * (1 - 0.8 * shade) * Math.min(1, bar * 1.3) * (1 + 0.5 * barFlash), shape: SHAPE.glow, add: 1 });
      for (let i = 0; i < 3; i++) {
        const lit = clamp01((bar - 0.7 - i * 0.1) / 0.1);
        const tw = 0.6 + 0.4 * Math.sin(t * 5.1 + i * 2.3 + seed);
        const off = (i - 1) * 0.045;
        const ex = -dBar[0] * 0.25 - dBar[1] * off, ez = -dBar[1] * 0.25 + dBar[0] * off;
        B.add({ p: [ex, SURF_Y + ICE_H + 0.02, ez], s: 0.13, col: PAL.gold[0], a: lit * tw, shape: SHAPE.sparkle, add: 1 });
      }
    }
    if (S.barT0 > -1e8) {
      const a = t - S.barT0;
      if (a >= 0 && a < 0.2) {
        const k = a / 0.2;
        B.add({ p: [dBar[0] * 0.28, SURF_Y + ICE_H + 0.5 * (1 - k), dBar[1] * 0.28], s: 0.13, col: PAL.gold[0], a: 1, shape: SHAPE.dot, add: 0 });
      }
    }
    // 倒影进场：一粒光点落进水里
    if (S.reflT0 > -1e8) {
      const a = t - S.reflT0;
      if (a >= 0 && a < 0.3) {
        const k = a / 0.3;
        B.add({ p: [U.uRefl.value.x, SURF_Y + 0.55 * (1 - k * k), U.uRefl.value.y], s: 0.13, col: PAL.gold[0], a: 1, shape: SHAPE.dot, add: 0 });
      }
    }
    // 泉眼：落点 3 粒循环水沫；每四拍的大水珠落下时跳起一个小水冠
    if (spring > 0.01) {
      // 一线瀑布：石头顶 → 落点的一道矮弧，深青边、浅青身、白高光，高光顺着水往下跑
      const gap = Math.max(0.5, S.springDist / (frame.userData.scale || 1));
      const lip = [dSpring[0] * (gap - 0.17) + 0.02, 0.30, dSpring[1] * (gap - 0.17) + 0.06];
      const end = [sp[0], SURF_Y, sp[1]];
      const NS = 6, grow = clamp01(spring * 1.1);
      const at = (k) => [lerp(lip[0], end[0], k), lip[1] + 0.13 * 4 * k * (1 - k) * 0.7 - (lip[1] - end[1]) * k * k, lerp(lip[2], end[2], k)];
      const pts = [];
      for (let q = 0; q <= NS; q++) pts.push(at((q / NS) * grow));
      for (const [w, c, al] of [[0.15, '#1D5A6C', 0.95], [0.1, '#8FD9C9', 1], [0.03, '#D8F5EC', 0.9]]) {
        for (let q = 0; q < NS; q++) B.add({ p: pts[q], b: pts[q + 1], s: [w * (1.15 - 0.3 * Math.abs(q / NS - 0.5)), 1], col: c, a: al, shape: SHAPE.stream, add: 0, mode: MODE.segment, bias: 0.04 + w * 0.02 });
      }
      for (let q = 0; q < 3; q++) {
        const k = ((t * 1.5 + q / 3) % 1) * grow;
        B.add({ p: at(k), b: at(Math.min(grow, k + 0.12)), s: [0.055, 1], col: '#FFFFFF', a: 0.95, shape: SHAPE.stream, add: 0, mode: MODE.segment, bias: 0.07 });
      }
      // 石头顶上一个小水窝
      B.add({ p: lip, s: 0.14, col: '#1D5A6C', a: 0.9 * grow, shape: SHAPE.dot, add: 0, bias: 0.03 });
      B.add({ p: lip, s: 0.1, col: '#C9F0E4', a: grow, shape: SHAPE.dot, add: 0, bias: 0.06 });
      const n = low ? 3 : 5;
      for (let i = 0; i < n; i++) {
        const ph = (t * 1.6 + i / n) % 1;
        const ang = i * 2.4 + seed;
        const rr = 0.03 + ph * 0.09;
        B.add({ p: [(sp[0] + Math.cos(ang) * rr) * sc, SURF_Y + 0.13 * 4 * ph * (1 - ph) + 0.01, (sp[1] + Math.sin(ang) * rr) * sc], s: 0.062, col: '#F4FFFB', a: spring, shape: SHAPE.dot, add: 0, bias: 0.05 });
      }
      const ca = t - S.chimeT0;
      if (ca >= 0 && ca < 0.5) {
        const k = ca / 0.5;
        // 大水珠落下、跳起一圈水冠
        for (let i = 0; i < 7; i++) {
          const ang = (i / 7) * Math.PI * 2;
          const rr = 0.05 + 0.12 * k;
          const q = [sp[0] + Math.cos(ang) * rr, SURF_Y + 0.32 * S.chimeS * 4 * k * (1 - k), sp[1] + Math.sin(ang) * rr];
          B.add({ p: q, s: 0.085, col: '#3C9A96', a: 1 - k * 0.5, shape: SHAPE.dot, add: 0, bias: 0.08 });
          B.add({ p: q, s: 0.062, col: '#F4FFFB', a: 1 - k * 0.3, shape: SHAPE.dot, add: 0, bias: 0.1 });
        }
      }
    }
    // 温泉：5 张白汽轮流升起（升 0.7u，放大到 0.5u，不透明度上限 16%）
    if (hot > 0.01) {
      const n = low ? 3 : 5;
      const rr2 = rng(seed, 77);
      for (let i = 0; i < n; i++) {
        const ph = (t / 3.2 + i / n) % 1;
        const ox = (rr2() - 0.5) * 0.4, oz = (rr2() - 0.5) * 0.22;
        B.add({ p: [ox + Math.sin(t * 0.7 + i) * 0.04, SURF_Y + 0.05 + ph * 0.7, oz], s: lerp(0.14, 0.5, ph), col: '#F6F2EA', a: 0.16 * Math.sin(Math.PI * ph) * hot, shape: SHAPE.puff, add: 0 });
      }
      if (S.hotAnim) {
        const a = t - S.hotT0;
        // 「咕嘟」三个大泡
        for (let i = 0; i < 3; i++) {
          const b = a - i * 0.18;
          if (b >= 0 && b < 0.3) B.add({ p: [(i - 1) * 0.1, SURF_Y + 0.02 + b * 0.15, (i % 2) * 0.05 - 0.02], s: 0.05 + b * 0.25, col: '#F4FFFB', a: 1 - b / 0.3, shape: SHAPE.ring, add: 0 });
        }
        // 一大团白汽腾起
        if (a >= 0.5 && a < 1.7) {
          const k = (a - 0.5) / 1.2;
          for (let i = 0; i < 4; i++) {
            const ang = i * 1.57 + 0.4;
            B.add({ p: [Math.cos(ang) * 0.1 * (1 + k), 0.1 + k * 0.5 + i * 0.04, Math.sin(ang) * 0.06 * (1 + k)], s: 0.4 + k * 0.5, col: '#F6F2EA', a: 0.4 * Math.sin(Math.PI * k), shape: SHAPE.puff, add: 0 });
          }
        }
      }
    }
  }

  function dispose() {
    water.geometry.dispose(); ice.geometry.dispose(); pebGeo.dispose();
    waterMat.dispose(); iceMat.dispose(); pebMat.dispose();
  }

  return {
    root, body, pebbles, footprint, setVisual, trigger, chime, update, dispose,
    get springLocal() { const q = springAt(toLocalDir(frame, S.dirs.N11)); return [q[0], SURF_Y, q[1]]; },
  };
}

export const states = [
  { name: '水', derived: {} },
  { name: '冰', derived: { form: 'ice', states: ['frozen'], partnerDirs: { N2: [-1, 0] } } },
  { name: '映光冰', derived: { form: 'ice', states: ['frozen', 'litIce'], partnerDirs: { N2: [-1, 0], N8: [0.6, -0.8] } } },
  { name: '倒影·星', derived: { states: ['reflection'], reflectKind: 'star', partnerDirs: { N12: [0, -1] } } },
  { name: '倒影·灯', derived: { states: ['reflection'], reflectKind: 'lamp', partnerDirs: { N12: [0, -1] } } },
  { name: '泉眼', derived: { states: ['spring'], partnerDirs: { N11: [1, 0] } } },
  { name: '温泉', derived: { states: ['spring', 'hotSpring'], partnerDirs: { N11: [1, 0] } } },
];

export default {
  id: 'pond',
  states,
  create(ctx) {
    const scale = ctx.scale ?? 1;
    const group = new THREE.Group();
    const inner = new THREE.Group();
    inner.scale.setScalar(scale);
    group.add(inner);
    const batch = new FxBatch(96);
    group.userData.scale = scale;
    batch.sizeScale = scale;
    const core = createPondCore(ctx, { frame: group, batch });
    inner.add(core.root);
    core.root.add(batch.mesh);
    const footprint = { r: 0.28 * scale, h: 0.02 };
    let lastT = 0;
    const api = {
      group,
      footprint,
      setState(derived, opts = {}) {
        core.setVisual(derived || {}, opts);
        footprint.r = core.footprint.r * scale; footprint.h = core.footprint.h;
      },
      trigger(strength = 1) { core.trigger(strength); },
      /** 泉眼每四拍的自鸣：大水珠落下、水冠跳起、波纹加亮一圈 */
      chime(strength = 1) { core.chime(strength); },
      /** 瀑布落点（转盘本地坐标），给石头那边的瀑布对准 */
      get springPoint() {
        const l = core.springLocal;
        const v = new THREE.Vector3(l[0] * scale, l[1], l[2] * scale).applyAxisAngle(new THREE.Vector3(0, 1, 0), group.rotation.y).add(group.position);
        return [v.x, v.y, v.z];
      },
      update(dt, t) {
        lastT = t;
        batch.begin();
        core.update(t);
        batch.end();
      },
      dispose() { core.dispose(); batch.dispose(); },
    };
    return api;
  },
};
