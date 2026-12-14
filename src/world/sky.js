// 背景（靛青夜的缓径向渐变）、落雪、灯屑。规格见美术圣经 2 节与 5.5。
import * as THREE from 'three';
import { PAL, R, SHARED, GLSL_LAMP, GLSL_OUT, mulberry32 } from './shared.js';

function createBackground() {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  const mat = new THREE.ShaderMaterial({
    depthTest: false, depthWrite: false,
    uniforms: { uA: { value: PAL.bg[0].clone() }, uB: { value: PAL.bg[1].clone() }, uC: { value: PAL.bg[2].clone() }, uCenter: { value: new THREE.Vector2(0.0, 0.1) }, uAspect: { value: 1.6 }, uDim: { value: 1 } },
    vertexShader: /* glsl */ `varying vec2 vP; void main() { vP = position.xy; gl_Position = vec4(position.xy, 1.0, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uA, uB, uC; uniform vec2 uCenter; uniform float uAspect, uDim;
      varying vec2 vP;
      void main() {
        vec2 d = vP - uCenter;
        d.x *= max(uAspect, 1.0); d.y *= max(1.0 / uAspect, 1.0);
        float r = length(d);
        vec3 col = mix(uA, uB, smoothstep(0.0, 0.85, r));
        col = mix(col, uC, smoothstep(0.75, 1.9, r) * 0.55);
        col = mix(uC, col, uDim);
        gl_FragColor = vec4(col, 1.0);
        ${GLSL_OUT}
      }`,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = -1000;
  return mesh;
}

function createSnow(quality) {
  const n = quality === 'low' ? 72 : 130;                 // 圣诞雪夜全开，别的天气按 uAmt 抽掉后面的
  const rnd = mulberry32(606);
  const seed = new Float32Array(n * 4), misc = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const a = rnd() * Math.PI * 2, r = Math.sqrt(rnd()) * (R + 1.6);
    seed.set([Math.cos(a) * r, rnd(), Math.sin(a) * r, rnd()], i * 4);
    misc.set([0.04 + rnd() * 0.05, 0.5 + rnd() * 0.4, (i + 0.5) / n], i * 3);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(n * 3), 3));
  geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 4));
  geo.setAttribute('aMisc', new THREE.BufferAttribute(misc, 3));
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: { ...SHARED, uPx: { value: 30 }, uWarm: { value: PAL.snow[0] }, uCold: { value: PAL.snowAir.clone() }, uAmt: { value: 1 }, uSize: { value: 1 }, uWind: { value: 0 }, uFallT: { value: 0 } },
    vertexShader: /* glsl */ `
      attribute vec4 aSeed; attribute vec3 aMisc;
      uniform float uTime, uPx, uAmt, uSize, uWind, uFallT;
      varying float vLit; varying float vFade;
      ${GLSL_LAMP}
      void main() {
        float H = 9.5;
        float y = H - mod(aSeed.y * H + uFallT * aMisc.y, H);
        vec3 p = vec3(aSeed.x, y, aSeed.z);
        p.x += sin(uTime * 0.7 + aSeed.w * 6.283) * 0.2 + uWind * (y - H * 0.5) * 0.45;
        p.z += cos(uTime * 0.53 + aSeed.w * 9.1) * 0.2;
        // 只有进入光斑的雪片是奶油色且带光晕
        float near = 1.0 - smoothstep(1.2, 3.2, distance(p, uLampPos + vec3(0.0, -1.0, 0.0)));
        vLit = near * uLampLevel;
        vFade = smoothstep(0.02, 0.5, y) * (1.0 - smoothstep(H - 1.5, H, y)) * (1.0 - smoothstep(uAmt - 0.04, uAmt, aMisc.z)) * step(0.001, uAmt);
        vec4 mv = viewMatrix * vec4(p, 1.0);
        gl_PointSize = max(aMisc.x * uSize * (1.0 + 2.2 * vLit) * uPx * 2.0 / -mv.z, 1.5);
        gl_Position = vFade < 0.003 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uWarm, uCold;
      varying float vLit; varying float vFade;
      void main() {
        float d = length(gl_PointCoord - 0.5) * 2.0;
        float core = 1.0 - smoothstep(mix(0.55, 0.22, vLit), mix(1.0, 0.5, vLit), d);
        float halo = (1.0 - smoothstep(0.0, 1.0, d)) * 0.35 * vLit;
        float a = max(core, halo) * mix(0.72, 1.0, vLit) * vFade;
        gl_FragColor = vec4(mix(uCold, uWarm, vLit), a);
        ${GLSL_OUT}
      }`,
  });
  const pts = new THREE.Points(geo, mat);
  pts.frustumCulled = false;
  pts.renderOrder = 10;
  return pts;
}

function createMotes() {
  const n = 36;                                            // 平时 12 个，春泉 36 个（uAmt）
  const rnd = mulberry32(88);
  const base = new Float32Array(n * 3), ph = new Float32Array(n * 4), idx = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const outside = i % 3 === 2; idx[i] = i;
    const a = rnd() * Math.PI * 2;
    const r = outside ? R * 1.14 + 1.0 + rnd() * 2.5 : 1.0 + Math.sqrt(rnd()) * (R - 1.6);
    base.set([Math.sin(a) * r, outside ? -1.5 + rnd() * 4.5 : 0.5 + rnd() * 1.0, Math.cos(a) * r], i * 3);
    ph.set([rnd() * 6.283, rnd() * 6.283, 0.14 + rnd() * 0.12, 2 + rnd() * 2], i * 4);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(base, 3));
  geo.setAttribute('aPh', new THREE.BufferAttribute(ph, 4));
  geo.setAttribute('aI', new THREE.BufferAttribute(idx, 1));
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uTime: SHARED.uTime, uLampLevel: SHARED.uLampLevel, uPx: { value: 30 }, uCol: { value: PAL.mote.clone() }, uAmt: { value: 12 }, uSize: { value: 1 } },
    vertexShader: /* glsl */ `
      attribute vec4 aPh; attribute float aI;
      uniform float uTime, uPx, uLampLevel, uAmt, uSize;
      varying float vB;
      void main() {
        vec3 p = position;
        float w = aPh.z;
        p.x += sin(uTime * w + aPh.x) * 1.1 + sin(uTime * w * 2.3 + aPh.y) * 0.25;
        p.z += cos(uTime * w * 0.9 + aPh.y) * 1.1 + cos(uTime * w * 1.9 + aPh.x) * 0.25;
        p.y += sin(uTime * w * 1.3 + aPh.x * 2.0) * 0.35;
        vB = (0.55 + 0.45 * sin(uTime * 6.283 / aPh.w + aPh.y)) * smoothstep(0.1, 0.6, uLampLevel) * clamp(uAmt - aI, 0.0, 1.0);
        vec4 mv = viewMatrix * vec4(p, 1.0);
        gl_PointSize = max(0.3 * uSize * uPx * 2.0 / -mv.z, 4.0);
        gl_Position = vB < 0.004 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uCol; varying float vB;
      void main() {
        float d = length(gl_PointCoord - 0.5) * 2.0;
        float core = 1.0 - smoothstep(0.12, 0.26, d);
        float halo = pow(1.0 - min(d, 1.0), 2.0) * 0.45;
        gl_FragColor = vec4(uCol * (core + halo) * vB, 1.0);
        ${GLSL_OUT}
      }`,
  });
  const pts = new THREE.Points(geo, mat);
  pts.frustumCulled = false;
  pts.renderOrder = 11;
  return pts;
}

/** 盖子夜空上的小流星：每 7 到 11 秒一颗，划过盖子三分之一。只依赖时间，拨时间可复现 */
const METEOR_DUR = 0.8;
const meteorStart = (k) => { const r = mulberry32(9000 + k)(); return 9 * k + 3 + (r * 2 - 1); };      // 相邻两颗间隔 9 ± 2 秒
export function createLidMotion(lidFx) {
  let soonAt = null, quiet = 0, lastStart = -99, lastT = 0;
  const level = { stars: 1, cloud: 1, meteors: 1 };
  return {
    level,
    /** 过 sec 秒来一颗（首页第一眼） */
    soon(t, sec) { soonAt = t + sec; },
    /** 最近一颗的起飞时刻 */
    get last() { return lastStart; },
    /** 星、云、流星的浓淡（0 到 1），乘在天气之上 */
    set({ stars = 1, cloud = 1, meteors = 1 } = {}) { level.stars = stars; level.cloud = cloud; level.meteors = meteors; },
    /** busy：极光或流星雨正在盖子上演时为真，小流星让位 */
    update(t, busy, lampLevel) {
      const dt = Math.min(0.1, Math.max(0, t - lastT)); lastT = t;
      quiet += ((busy ? 1 : 0) - quiet) * Math.min(1, dt * 4);
      const k = Math.max(0, Math.floor((t - 3) / 9));
      let t0 = -99, id = 0;
      for (let i = Math.max(0, k - 1); i <= k + 1; i++) { const ms = meteorStart(i); if (ms <= t && ms > t0) { t0 = ms; id = i; } }
      if (soonAt !== null && soonAt <= t && soonAt > t0) { t0 = soonAt; id = 777; }
      lastStart = t0;
      const x = (t - t0) / METEOR_DUR;
      if (!(x > 0 && x < 1.5)) { lidFx.shootK.value = 0; return; }
      const r = mulberry32(5000 + id * 31);
      const left = r() < 0.5 ? -1 : 1;
      const ax = 0.5 + left * (-0.22 + r() * 0.25), ay = 0.66 + r() * 0.16;
      const bx = ax + left * 0.31, by = ay - 0.10 - 0.09 * r();
      const h = Math.min(1, x), tl = Math.max(0, Math.min(1, (x - 0.42) / 0.95));
      lidFx.shoot.value.set(ax + (bx - ax) * tl, ay + (by - ay) * tl, ax + (bx - ax) * h, ay + (by - ay) * h);
      lidFx.shootK.value = Math.min(1, x * 6) * (1 - Math.max(0, (x - 1) / 0.5)) * (1 - quiet) * level.meteors * Math.min(1, lampLevel * 1.6);
    },
  };
}

export function createSky({ quality }) {
  const group = new THREE.Group(); group.name = 'sky';
  const bg = createBackground();
  const snow = createSnow(quality);
  const motes = createMotes();
  group.add(bg, snow, motes);
  let dimIntro = 1, dimWonder = 1, fallSpeed = 1;
  const applyDim = () => { bg.material.uniforms.uDim.value = dimIntro * dimWonder; };
  return {
    group, bg, snow, motes,
    /** pxPerUnitAt1：距离相机 1 个单位处，1 个场景单位对应的屏幕像素的一半（drawingBuffer 像素） */
    setProjection(pxScale, aspect) {
      snow.material.uniforms.uPx.value = pxScale;
      motes.material.uniforms.uPx.value = pxScale;
      bg.material.uniforms.uAspect.value = aspect;
    },
    setDim(k) { dimIntro = k; applyDim(); },
    /** 天气：背景色、落雪、光点（themes.js 的键） */
    setLook(L) {
      const u = bg.material.uniforms; u.uA.value.copy(L.bgA); u.uB.value.copy(L.bgB); u.uC.value.copy(L.bgC);
      const s = snow.material.uniforms; s.uAmt.value = L.fall; s.uSize.value = L.fallSize; s.uWind.value = L.fallWind; s.uCold.value.copy(L.fallCol);
      fallSpeed = L.fallSpeed;
      snow.visible = L.fall > 0.005;
      const m = motes.material.uniforms; m.uAmt.value = L.motes; m.uSize.value = L.moteSize; m.uCol.value.copy(L.moteCol);
    },
    /** 落雪的相位按速度走（速度随天气变，所以不能直接乘时间） */
    update(t) { snow.material.uniforms.uFallT.value = t * fallSpeed; },
    /** 首次发现奇观时的全盒暗一拍：1 正常，0 全暗 */
    setWonderDim(k) { dimWonder = 0.25 + 0.75 * Math.min(1, k); applyDim(); },
  };
}
