// 罩里的「扬雪」（G）：点罩子扬一团、摇一摇下一阵、暴风雪一圈、午夜钟后雪下大一圈。
// 一个 Points、一次绘制调用；粒子在 CPU 上走（≤ 320 粒），只在罩内活动，落到地面就淡掉。和 lab/dome.js 的常驻落雪分开（那是 F 的）。
import * as THREE from 'three';
import { DOME } from '../../../lab/dome.js';   // [globe·r12]

const N = 320;
export function createSnowFx({ scene, terrain, RD, BASE_TOP, LOW }) {
  const n = LOW ? 200 : N;
  const P = new Float32Array(n * 3), Vv = new Float32Array(n * 3), life = new Float32Array(n), size = new Float32Array(n), alpha = new Float32Array(n);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(P, 3));
  geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
  geo.setAttribute('aAlpha', new THREE.BufferAttribute(alpha, 1));
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 20);
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: { uScale: { value: 600 } },
    vertexShader: /* glsl */ `
      attribute float aSize; attribute float aAlpha; uniform float uScale; varying float vA;
      void main(){ vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mv; gl_PointSize = max(1.5, uScale * aSize / -mv.z); vA = aAlpha; }`,
    fragmentShader: /* glsl */ `
      varying float vA;
      void main(){ vec2 d = gl_PointCoord - 0.5; float a = smoothstep(0.5, 0.15, length(d)); if (vA * a < 0.003) discard; gl_FragColor = vec4(vec3(0.9, 0.93, 0.99), a * vA * 0.85); }`,
  });
  const pts = new THREE.Points(geo, mat);
  pts.frustumCulled = false; pts.renderOrder = 6; pts.name = 'snow-fx'; pts.visible = false;
  scene.add(pts);
  let rnd = 12345;
  const r = () => ((rnd = (rnd * 16807) % 2147483647) / 2147483647);
  let head = 0, alive = 0;
  const wind = { k: 0, until: 0, t: 0 };      // 暴风雪的风：绕 y 轴的切向速度
  const rain = { rate: 0, until: 0, acc: 0 };  // 持续从罩顶落雪（每秒几粒）
  // [globe·r12] 关雪的球 = 装得下整只罩子的球（水晶球 = 那颗球，球心在底座顶面上方 GS.cy；老罩形 = 原来的 RD 半球）。CY = 底座顶面（地面兜底），GC = 球心
  const GS = DOME.sphere || { cy: 0, R: RD };
  const CY = BASE_TOP, GC = BASE_TOP + GS.cy, RIN = GS.R - 0.45, TOP = GS.cy + RIN;

  function spawn(x, y, z, vx, vy, vz, sz = 0.04) {
    const k = head; head = (head + 1) % n;
    P.set([x, y, z], k * 3); Vv.set([vx, vy, vz], k * 3); life[k] = 1; size[k] = sz * (0.7 + r() * 0.8);
  }
  /** 罩内随机一点（上半部） */
  function inside(minY = 1.5) {
    for (let t = 0; t < 12; t++) {
      const a = r() * Math.PI * 2, d = Math.sqrt(r()) * (RIN - 0.4), y = minY + r() * (TOP - minY), dy = y - GS.cy;
      if (d * d + dy * dy < RIN * RIN) return [Math.cos(a) * d, CY + y, Math.sin(a) * d];
    }
    return [0, CY + 4, 0];
  }
  let time = 0;
  return {
    points: pts,
    /** 点罩子：从点击处往里扬一团（world 坐标） */
    puff(p, count = 46) {
      const c = new THREE.Vector3(0, CY + 2.5 + GS.cy * 0.5, 0), dir = c.clone().sub(p).normalize();
      const o = p.clone().addScaledVector(dir, 0.6);
      for (let k = 0; k < count; k++) {
        const s = 0.6 + r() * 1.4;
        spawn(o.x + (r() - 0.5) * 0.5, o.y + (r() - 0.5) * 0.5, o.z + (r() - 0.5) * 0.5,
          dir.x * s + (r() - 0.5) * 1.4, dir.y * s + 0.4 + r() * 0.8, dir.z * s + (r() - 0.5) * 1.4, 0.035 + r() * 0.03);
      }
    },
    /** 摇一摇：罩里扬起一阵雪 */
    shake(count = 140) {
      for (let k = 0; k < count; k++) { const [x, y, z] = inside(0.4); spawn(x, y, z, (r() - 0.5) * 2.4, 0.6 + r() * 1.6, (r() - 0.5) * 2.4, 0.03 + r() * 0.035); }
    },
    /** 暴风雪（sec 秒）：风 + 大雪 */
    blizzard(sec) { wind.until = time + sec; rain.until = time + sec; rain.rate = LOW ? 60 : 110; this.shake(90); },
    /** 雪下大一阵（午夜钟） */
    heavy(sec) { rain.until = Math.max(rain.until, time + sec); rain.rate = Math.max(rain.rate, LOW ? 30 : 50); },
    get windK() { return wind.k; },
    get active() { return alive; },
    update(dt, camera, renderer) {
      time += dt;
      wind.k += ((time < wind.until ? 1 : 0) - wind.k) * (1 - Math.exp(-dt * 1.5));
      if (time < rain.until) {
        rain.acc += rain.rate * dt;
        while (rain.acc >= 1) { rain.acc -= 1; const [x, y, z] = inside(GS.cy ? GS.cy + RIN * 0.3 : RIN * 0.55); spawn(x, y, z, (r() - 0.5) * 0.3, -0.6 - r() * 0.6, (r() - 0.5) * 0.3, 0.028 + r() * 0.03); }
      } else rain.acc = 0;
      alive = 0;
      for (let k = 0; k < n; k++) {
        if (life[k] <= 0) { alpha[k] = 0; continue; }
        alive++;
        const i = k * 3;
        let x = P[i], y = P[i + 1], z = P[i + 2];
        // 重力 + 空气阻力（雪片很快到收尾速度）+ 暴风雪的切向风
        Vv[i + 1] -= 2.2 * dt;
        const drag = Math.exp(-dt * 2.2);
        Vv[i] *= drag; Vv[i + 1] = Math.max(Vv[i + 1] * drag, -0.9); Vv[i + 2] *= drag;
        if (wind.k > 0.01) { const d = Math.hypot(x, z) + 0.3; Vv[i] += (-z / d) * 3.2 * wind.k * dt; Vv[i + 2] += (x / d) * 3.2 * wind.k * dt; }
        x += Vv[i] * dt + Math.sin(time * 1.3 + k) * 0.08 * dt; y += Vv[i + 1] * dt; z += Vv[i + 2] * dt + Math.cos(time * 1.1 + k * 0.7) * 0.08 * dt;
        // 关在罩里
        const dy = y - GC, rr = Math.sqrt(x * x + dy * dy + z * z);
        if (rr > RIN) { const s = RIN / rr; x *= s; z *= s; y = GC + dy * s; Vv[i] *= -0.3; Vv[i + 2] *= -0.3; }
        const gy = Math.hypot(x, z) < 7 ? terrain.height(x, z) : CY;
        if (y < gy + 0.02) { y = gy + 0.02; life[k] -= dt * 1.6; Vv[i] = Vv[i + 1] = Vv[i + 2] = 0; }
        else if (life[k] < 1) life[k] -= dt * 1.6;
        P[i] = x; P[i + 1] = y; P[i + 2] = z;
        alpha[k] = Math.min(1, life[k] * 1.5);
      }
      pts.visible = alive > 0;
      if (pts.visible) {
        mat.uniforms.uScale.value = innerHeight * renderer.getPixelRatio() / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)));
        geo.attributes.position.needsUpdate = true; geo.attributes.aAlpha.needsUpdate = true; geo.attributes.aSize.needsUpdate = true;
      }
    },
  };
}
