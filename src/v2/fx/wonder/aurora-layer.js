// 极光光幕：一次绘制调用。贴着罩子内壁、在冰面正上方的罩顶，一条带褶的光幕。
// 形状全在顶点着色器里按 (u, v) 算：u 沿光幕走（方位角），v 往上（仰角）。下沿最亮（青绿），往上淡成紫。
// 参数：phi 中心方位（atan2(z, x) 约定，岛坐标 = 世界坐标）、span 方位跨度、e0 下沿仰角、h 往上的仰角高度、
//       rise 升起进度（0..1，下沿往上展开）、k 总强度、cyan（平安夜在场：只留青色）、pulse（答音时下沿一亮）
import * as THREE from 'three';
import { RD, BASE_TOP } from '../../../../lab/terrain.js';
import { DOME } from '../../../../lab/dome.js';

// [fixlight] 12-03「极光像贴在玻璃上」：光幕原来在离玻璃 0.32 的同心球壳上，和玻璃几乎重合；冰在镜头一侧（常见：前景池）时，
//   这片壳正好在罩子轮廓附近，被侧着看 → 压成一条贴着玻璃轮廓的青带，加色叠起来又最亮，读成玻璃上的一道污痕。
//   改：光幕往罩里收（壳半径 RD − INSET，和玻璃拉开，转视角时和玻璃有视差），并按「这片光幕正对 / 侧对镜头」淡掉侧对的部分
//   （真极光是一片幕，侧着看几乎看不见；正对时照原样亮）。形状、颜色、升起、脉动都不变。
const INSET = 1.05;

export class AuroraLayer {
  constructor() {
    const U = this.U = {
      uPhi: { value: 0 }, uSpan: { value: 1.2 }, uE0: { value: 0.75 }, uH: { value: 0.45 },
      uRc: { value: (DOME.globe ? DOME.Rs : RD) - INSET }, uBaseY: { value: BASE_TOP }, uB: { value: DOME.globe ? 1 : DOME.b || 1 }, uCy: { value: DOME.globe ? DOME.c : 0 },   // [globe·r12] 水晶球：同心球壳（球心高 uCy）
      uRise: { value: 0 }, uK: { value: 0 }, uCyan: { value: 0 }, uPulse: { value: 0 }, uTime: { value: 0 },
      uA: { value: new THREE.Color('#38ffae') }, uM: { value: new THREE.Color('#3fe0ff') }, uC: { value: new THREE.Color('#a06bff') },
    };
    const g = new THREE.PlaneGeometry(1, 1, 120, 18);
    const m = new THREE.ShaderMaterial({
      uniforms: U,
      vertexShader: /* glsl */ `
        uniform float uPhi, uSpan, uE0, uH, uRc, uBaseY, uB, uCy, uTime;
        varying vec2 vUv; varying float vNear; varying float vFace;
        void main() {
          vUv = uv;
          float u = uv.x, v = uv.y, t = uTime;
          float phi = uPhi + (u - 0.5) * uSpan + 0.045 * sin(u * 7.0 + t * 0.31) + 0.02 * sin(u * 17.0 - t * 0.5);
          float e = uE0 + 0.075 * sin(u * 5.3 + t * 0.21 + 1.3) + 0.035 * sin(u * 12.0 - t * 0.37) + v * uH;
          e = min(e, 1.48);
          float rr = uRc * (1.0 - 0.035 * v - 0.025 * sin(u * 13.0 + t * 0.45) * v);
          vec3 p = vec3(rr * cos(e) * cos(phi), uBaseY + uCy + uB * rr * sin(e), rr * cos(e) * sin(phi));
          // 光幕在罩子靠镜头这一侧时（挡在岛前面）淡一些；在远侧（从罩里往外看）全亮
          vec3 c0 = vec3(0.0, uBaseY + uCy, 0.0);
          vNear = dot(normalize(p - c0), normalize(cameraPosition - c0));
          vFace = abs(dot(normalize(p - c0), normalize(cameraPosition - p)));   // [fixlight] 1 = 正对镜头，0 = 侧对（贴着罩子轮廓）
          gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform float uRise, uK, uCyan, uPulse, uTime;
        uniform vec3 uA, uM, uC;
        varying vec2 vUv; varying float vNear; varying float vFace;
        float h21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }
        void main() {
          float u = vUv.x, v = vUv.y, t = uTime;
          float lower = smoothstep(0.0, 0.05, v);
          float body = exp(-v * 2.4) * 0.8 + 0.2 * (1.0 - v);
          float rn = vn(vec2(u * 58.0 + t * 0.12, v * 0.9 - t * 0.04));
          float rays = 0.2 + 0.8 * rn * rn;
          rays *= 0.6 + 0.4 * vn(vec2(u * 11.0 - t * 0.07, 3.0));
          float folds = 0.72 + 0.28 * sin(u * 21.0 + t * 0.55 + sin(u * 5.0 + t * 0.2) * 2.0);
          float ends = smoothstep(0.0, 0.2, u) * smoothstep(1.0, 0.8, u);
          ends *= 0.75 + 0.25 * vn(vec2(u * 6.0 + t * 0.1, 7.0));
          float rise = smoothstep(uRise, uRise - 0.14, v);
          float ev = v / 0.07;
          float edge = exp(-ev * ev) * (1.0 + 2.5 * uPulse);       // 下沿亮线（答音时一亮）
          vec3 col = mix(uA, uM, smoothstep(0.05, 0.35, v));
          col = mix(col, uC, smoothstep(0.3, 0.9, v) * (1.0 - uCyan));
          col = mix(col, uM, uCyan * 0.7);
          float near = 1.0 - 0.6 * smoothstep(0.15, 0.7, vNear);
          float face = smoothstep(0.1, 0.5, vFace);                // [fixlight] 侧对镜头的那段淡掉（不再压成贴玻璃的一条）
          float a = uK * lower * (body * rays * folds + edge * 0.6) * ends * rise * near * face;
          gl_FragColor = vec4(col * a * 1.7, 1.0);
        }`,
      transparent: true, depthWrite: false, depthTest: true, side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending, toneMapped: false, fog: false,
    });
    this.mesh = new THREE.Mesh(g, m);
    this.mesh.name = 'wonder-aurora';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 7;
    this.mesh.visible = false;
  }
  /** 放到冰片 (cx, cz) 正上方的罩顶 */
  place(cx, cz) {
    const U = this.U, d = Math.hypot(cx, cz), Rc = U.uRc.value;
    U.uPhi.value = d > 0.2 ? Math.atan2(cz, cx) : 0.9;
    const eIce = Math.acos(Math.min(0.95, d / Rc));          // 冰片正上方那点在罩上的仰角
    U.uE0.value = Math.max(0.38, Math.min(0.8, eIce - 0.75));  // 下沿压低：光幕从冰面那一侧的罩壁升起，往罩顶长
  }
  set({ k, rise, span, h, cyan, pulse, time }) {
    const U = this.U;
    U.uK.value = k; U.uRise.value = rise; U.uSpan.value = span; U.uH.value = h; U.uCyan.value = cyan; U.uPulse.value = pulse; U.uTime.value = time;
    this.mesh.visible = k > 0.003 && rise > 0.003;
  }
  dispose() { this.mesh.geometry.dispose(); this.mesh.material.dispose(); }
}
