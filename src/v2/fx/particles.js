// 共用粒子池（contract §5「粒子共用 C1 的一个池」）。两种：
//   glow：叠加发光（灯尘、霜闪、金粉）—— 直接借 stage 现有的 96 粒池（stage.emit），不新增绘制调用；
//   soft：正常混合的软雾团（热气、雪粉、冰雾）—— 本文件的一个 Points，1 次绘制，没有活粒子时不画。
// 粒子字段与 stage 的一致：p 位置、v 速度、g 重力、drag 阻尼、life 寿命、c 颜色、s 大小、a0 透明度；soft 另有 grow（寿命内放大倍数）、sway（横向摆幅）。
import * as THREE from 'three';

export const SOFT_N = 160;

export function createParticles({ scene, renderer, camera, stage }) {
  const N = SOFT_N;
  const geo = new THREE.BufferGeometry();
  const pos = new Float32Array(N * 3), col = new Float32Array(N * 3), size = new Float32Array(N), alpha = new Float32Array(N);
  const dyn = (a, k) => new THREE.BufferAttribute(a, k).setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('position', dyn(pos, 3)); geo.setAttribute('aCol', dyn(col, 3)); geo.setAttribute('aSize', dyn(size, 1)); geo.setAttribute('aA', dyn(alpha, 1));
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 20);
  const U = { uScale: { value: 600 } };
  const mat = new THREE.ShaderMaterial({
    uniforms: U, transparent: true, depthWrite: false, toneMapped: false,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,   // 预乘：颜色已乘过透明度
    vertexShader: /* glsl */ `attribute vec3 aCol; attribute float aSize, aA; uniform float uScale; varying vec3 vC; varying float vA;
      void main(){ vC = aCol; vA = aA; vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mv; gl_PointSize = aA > 0.0 ? uScale * aSize / -mv.z : 0.0; }`,
    fragmentShader: /* glsl */ `varying vec3 vC; varying float vA;
      void main(){ vec2 q = gl_PointCoord - 0.5; float d = dot(q, q) * 4.0; float a = exp(-d * 2.6) * (1.0 - smoothstep(0.7, 1.0, d)) * vA; gl_FragColor = vec4(vC * a, a); }`,
  });
  const points = new THREE.Points(geo, mat);
  points.name = 'fx-soft'; points.frustumCulled = false; points.renderOrder = 8; points.visible = false;
  scene.add(points);
  const P = Array.from({ length: N }, () => ({ life: 0, age: 0, p: new THREE.Vector3(), v: new THREE.Vector3(), g: 0, drag: 0, c: new THREE.Color(), s: 0.1, a0: 0.3, grow: 1, sway: 0, ph: 0 }));
  let cursor = 0;

  const api = {
    points,
    /** 软雾团 */
    soft(n, fn) {
      for (let i = 0; i < n; i++) {
        const q = P[cursor]; cursor = (cursor + 1) % N;
        q.age = 0; q.grow = 1; q.sway = 0; q.g = 0; q.drag = 0.5; q.ph = Math.random() * 6.28; fn(q, i);
      }
    },
    /** 发光粒子（借 stage 的池；stage 没有 emit 时静默） */
    glow(n, fn) { if (stage && stage.emit) stage.emit(n, fn); },
    alive() { let k = 0; for (const q of P) if (q.age < q.life) k++; return k; },
    update(dt, cam = camera) {
      let alive = 0;
      for (let i = 0; i < N; i++) {
        const q = P[i];
        if (q.age >= q.life) { alpha[i] = 0; continue; }
        q.age += dt; alive++;
        q.v.y += q.g * dt; q.v.multiplyScalar(Math.exp(-q.drag * dt)); q.p.addScaledVector(q.v, dt);
        const f = Math.min(1, q.age / q.life);
        const sw = q.sway ? Math.sin(q.age * 2.1 + q.ph) * q.sway * f : 0;
        pos[i * 3] = q.p.x + sw; pos[i * 3 + 1] = q.p.y; pos[i * 3 + 2] = q.p.z + sw * 0.6;
        col[i * 3] = q.c.r; col[i * 3 + 1] = q.c.g; col[i * 3 + 2] = q.c.b;
        size[i] = q.s * (1 + (q.grow - 1) * f);
        alpha[i] = q.a0 * Math.min(1, f * 5) * (1 - f) * (1 - f * 0.4);
      }
      points.visible = alive > 0;
      if (alive) {
        for (const k of ['position', 'aCol', 'aSize', 'aA']) geo.attributes[k].needsUpdate = true;
        U.uScale.value = renderer.domElement.height / (2 * Math.tan(THREE.MathUtils.degToRad((cam.fov ?? 26) / 2)));
      }
    },
    dispose() { scene.remove(points); geo.dispose(); mat.dispose(); },
  };
  return api;
}
