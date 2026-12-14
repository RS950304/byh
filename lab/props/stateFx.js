// D2 立件状态层（第六轮 M2）：状态只改参数，不换材质、不换几何、不切 #define。
//
// 每件实例一份材质（各自的 uniform），程序缓存键与同种立件完全相同 → 共用一份着色器程序：
//   stateMaterial(key, opts) = kit.js 的 propMaterial(key, { instance: true })（D1 加的同键新实例），外加一层状态着色（本文件 ST_*）。
//
// 顶点属性（PropKit 部件上追加，tag() 写，finishTags() 给没写的部件补 0，否则 mergeGeometries 合不上）：
//   aSt = (head 0/1, op, seq 0..1 或权重, glow 0..1)
//     op：0 无 / 1 生长件（grow 0→1 时从支点长出来）/ 2 睁眼 / 3 闭眼 / 4 耳朵（seq 存左右 ±1）/ 5 脸颊（seq = 红晕权重）
//         6 铃（过线依次点头，seq = 从上往下的序）/ 7 生长铃（1 + 6）
//     glow：点亮时这块发光的权重（铃兰的铃）
//   aSq = op 的支点（立件本地）
// uniform（每件实例自己的一份）：
//   uSt0 = (grow, frost, lit, tone)      tone 0 暖白 → 1 冷白
//   uSt1 = (litProg, fest, cross, warm)  warm = 雪人炉边脸红
//   uSt2 = (pose, ear, litMode, lift)    pose 小住客 0 蜷 → 1 抬头；lift 围巾飘起
//   uSt3 = (frostY0, frostY1, 0, 0)      挂霜从下往上爬的本地高度范围
//   uHeadR / uHeadT / uHeadP：head=1 的顶点做 p' = T + R (p − P)（雪人转头、小住客的头）
//   uLiftAx：围巾飘起的转轴（本地）
import * as THREE from 'three';
import { propMaterial } from './kit.js';
import { SHADE } from '../shade.js';

export const ST_OP = Object.freeze({ NONE: 0, GROW: 1, EYE_OPEN: 2, EYE_SHUT: 3, EAR: 4, CHEEK: 5, BELL: 6, GROW_BELL: 7 });

export function stUniforms() {
  return {
    uSt0: { value: new THREE.Vector4(0, 0, 0, 0) },
    uSt1: { value: new THREE.Vector4(0, 0, 0, 0) },
    uSt2: { value: new THREE.Vector4(0, 0, 0, 0) },
    uSt3: { value: new THREE.Vector4(0, 1, 0, 0) },
    uHeadR: { value: new THREE.Matrix3() },
    uHeadT: { value: new THREE.Vector3() },
    uHeadP: { value: new THREE.Vector3() },
    uLiftAx: { value: new THREE.Vector3(1, 0, 0) },
  };
}

const ST_VERT_PARS = /* glsl */ `
attribute vec4 aSt; attribute vec3 aSq;
uniform vec4 uSt0, uSt1, uSt2, uSt3; uniform mat3 uHeadR; uniform vec3 uHeadT, uHeadP, uLiftAx;
vec3 st_rot(vec3 v, vec3 k, float a) { float c = cos(a), s = sin(a); return v * c + cross(k, v) * s + k * dot(k, v) * (1.0 - c); }
#ifdef ST_MAIN
varying vec4 vSt;
#endif
`;
// 接在 morphtarget_vertex 之后（skinning_vertex 之前）：小住客的姿态是形变目标，头在它之上再转
const ST_VERT = /* glsl */ `
{
  float op = aSt.y;
  vec3 q = transformed;
  #ifdef ST_MAIN
    vec3 qn = objectNormal;
    vSt = aSt;
  #endif
  // 生长件：从支点长出来（按 seq 错开一点）
  if ((op > 0.5 && op < 1.5) || op > 6.5) {
    float k = clamp((uSt0.x - aSt.z * 0.3) / 0.7, 0.0, 1.0);
    q = aSq + (q - aSq) * (k * k * (3.0 - 2.0 * k));
  }
  // 眼：睁眼竖向压扁 = 眨眼（最后 30% 再整体缩到支点，不留一片压扁的黑片露在脸上）；闭眼的弧整体缩放
  if (op > 1.5 && op < 3.5) {
    float o = smoothstep(0.3, 0.75, uSt2.x), oz = smoothstep(0.0, 0.3, o);
    q = op < 2.5 ? aSq + (q - aSq) * vec3(oz, max(o, 0.0), oz) : aSq + (q - aSq) * (1.0 - o);
  }
  // 耳：ear 1 竖起（建模姿态），0 往后贴、向外撇
  if (op > 3.5 && op < 4.5) {
    float r = 1.0 - uSt2.y;
    vec3 d = st_rot(q - aSq, vec3(1.0, 0.0, 0.0), -0.65 * r);
    q = aSq + st_rot(d, vec3(0.0, 0.0, 1.0), -aSt.z * 0.45 * r);
    #ifdef ST_MAIN
      qn = st_rot(st_rot(qn, vec3(1.0, 0.0, 0.0), -0.65 * r), vec3(0.0, 0.0, 1.0), -aSt.z * 0.45 * r);
    #endif
  }
  #ifdef ST_MAIN
  // 铃：过线时从上往下依次点头（cross u 0→1，u = 1 复原）
  if (op > 5.5) {
    float u = uSt1.z, l = clamp((u - aSt.z * 0.5) / 0.5, 0.0, 1.0);
    float a = sin(l * 6.2832) * (1.0 - l) * 0.6 * step(0.0001, u);
    q = aSq + st_rot(q - aSq, vec3(0.0, 0.0, 1.0), a);
    qn = st_rot(qn, vec3(0.0, 0.0, 1.0), a);
  }
  // 围巾飘起（布料件，支点在结）
  if (uSt2.w > 0.0 && aFx.w > 1.5 && aFx.z > 0.0) {
    float a = uSt2.w * aFx.z * (0.95 + 0.12 * sin(uShadeTime * 4.3 + aFx.z * 5.0));
    q = aPivot + st_rot(q - aPivot, uLiftAx, a);
    qn = st_rot(qn, uLiftAx, a);
  }
  #endif
  // 头：p' = T + R (p − P)
  if (aSt.x > 0.5) {
    q = uHeadT + uHeadR * (q - uHeadP);
    #ifdef ST_MAIN
      qn = uHeadR * qn;
    #endif
  }
  transformed = q;
  #ifdef ST_MAIN
    objectNormal = qn;
  #endif
}
`;
const ST_FRAG_PARS = /* glsl */ `
varying vec4 vSt;
uniform vec4 uSt0, uSt1, uSt2, uSt3;
`;
// 接在 applyRamp 的「outgoingLight = sc + …」之前：可读 sc、L0、nW、vShadeW，以及 kit 的 vTone、vFx、vObj
const ST_FRAG = /* glsl */ `
{
  // 挂霜：从下往上爬（frost 0→1 = 霜线从脚到顶），朝上的面先白；铃整只变霜铃（偏冷、轮廓亮）
  if (uSt0.y > 0.001) {
    float fy = (vObj.y - uSt3.x) / max(uSt3.y - uSt3.x, 1e-3);
    float fz = uSt0.y * 1.15 - fy + (sh_fbm(vObj.xz * 9.0 + vObj.y * 5.0) - 0.5) * 0.14;
    float fm = smoothstep(-0.02, 0.08, fz);
    float bell = step(5.5, vSt.y);
    float up = smoothstep(-0.25, 0.75, nW.y);
    vec3 vv = normalize(cameraPosition - vShadeW);
    float rim = pow(1.0 - max(dot(nW, vv), 0.0), 2.0);
    float fk = fm * mix(0.3 + 0.62 * up, 0.9, bell);
    sc = mix(sc, shadeRamp(ROW_SNOW, L0 + vTone.y + 0.16 + 0.3 * rim * (0.4 + 0.6 * bell)), fk);
  }
  // 炉边：脸颊红晕
  if (abs(vSt.y - 5.0) < 0.5 && uSt1.w > 0.001) sc = mix(sc, shadeRamp(ROW_FABRIC, L0 + 0.44), clamp(vSt.z, 0.0, 1.0) * uSt1.w * 0.6);
  // 点亮：像小灯笼。按 seq 依次亮（litProg），tone 暖白 → 冷白，fest 红金相间
  if (vSt.w > 0.001 && uSt0.z > 0.001) {
    float seq = vSt.y > 5.5 ? vSt.z : 0.0;
    float on = smoothstep(seq, seq + 0.08, uSt1.x * 1.08);
    vec3 gc = mix(mix(shadeRamp(ROW_WHITE, 1.0), shadeRamp(ROW_BRASS, 1.0), 0.45), shadeRamp(ROW_SNOW, 0.62) * 1.08, uSt0.w);
    float par = step(0.5, fract(seq * 3.0 + 0.25));
    gc = mix(gc, mix(shadeRamp(ROW_RED, 0.72) * 1.15, shadeRamp(ROW_BRASS, 1.0), par), uSt1.y);
    float fl = 1.0 + 0.04 * sin(uShadeTime * 6.0 + seq * 17.0);
    sc = mix(sc, gc * (0.7 + 1.1 * vSt.w) * fl, clamp(vSt.w, 0.0, 1.0) * on * uSt0.z);
  }
}
`;

/** 同键新实例 + 状态层。opts 同 propMaterial。返回的材质 userData.SU = 本实例的状态 uniform（userData.U 仍是 kit 那份，也是本实例自己的） */
export function stateMaterial(key, opts = {}) {
  const m = propMaterial(key, { ...opts, instance: true });   // kit.js（D1）的 instance 选项：新材质、同缓存键
  const prev = m.onBeforeCompile, prevKey = m.customProgramCacheKey;
  const SU = stUniforms();
  m.userData.SU = SU;
  m.onBeforeCompile = (sh, r) => {
    prev.call(m, sh, r);
    Object.assign(sh.uniforms, SU);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\n#define ST_MAIN\n' + ST_VERT_PARS)
      .replace('#include <skinning_vertex>', ST_VERT + '\n#include <skinning_vertex>');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\n' + ST_FRAG_PARS)
      .replace('outgoingLight = sc + totalEmissiveRadiance;', ST_FRAG + '\noutgoingLight = sc + totalEmissiveRadiance;');
  };
  m.customProgramCacheKey = () => prevKey.call(m) + '|d2st:1';
  return m;
}

/** 阴影深度材质（头在着色器里转的立件用：小住客）。共用同一份状态 uniform；不含铃、围巾（阴影里看不出） */
export function stateDepthMaterial(SU) {
  const m = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, SU);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\n' + ST_VERT_PARS)
      .replace('#include <skinning_vertex>', ST_VERT + '\n#include <skinning_vertex>');
  };
  m.customProgramCacheKey = () => 'd2st-depth:1';
  return m;
}

/** 给 PropKit.add 返回的部件几何写状态属性。st = { head, op, seq, glow }（数或 fn(p)），pivot = [x,y,z] */
export function tag(g, { head = 0, op = 0, seq = 0, glow = 0 } = {}, pivot = [0, 0, 0]) {
  const P = g.attributes.position, n = P.count, a = new Float32Array(n * 4), q = new Float32Array(n * 3);
  const p = new THREE.Vector3();
  const val = (x) => (typeof x === 'function' ? x(p) : x);
  for (let i = 0; i < n; i++) {
    p.fromBufferAttribute(P, i);
    a[i * 4] = val(head); a[i * 4 + 1] = val(op); a[i * 4 + 2] = val(seq); a[i * 4 + 3] = val(glow);
    q[i * 3] = pivot[0]; q[i * 3 + 1] = pivot[1]; q[i * 3 + 2] = pivot[2];
  }
  g.setAttribute('aSt', new THREE.BufferAttribute(a, 4));
  g.setAttribute('aSq', new THREE.BufferAttribute(q, 3));
  return g;
}
/** 没打标签的部件补 0（合并前调用） */
export function finishTags(kit) {
  for (const g of kit.parts) if (!g.attributes.aSt) tag(g);
  return kit;
}

const _m4 = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(0, 0, 0, 'YXZ'), _v = new THREE.Vector3();
/** 头的旋转：先绕 y（转头 yaw），再绕 x（低头 pitch），再绕 z（歪头 roll）；可再左乘一个基础姿态四元数 */
export function setHead(SU, { yaw = 0, pitch = 0, roll = 0, base = null, T = null, P = null } = {}) {
  _e.set(pitch, yaw, roll, 'YXZ');
  _q.setFromEuler(_e);
  if (base) _q.multiply(base);
  _m4.makeRotationFromQuaternion(_q);
  SU.uHeadR.value.setFromMatrix4(_m4);
  if (T) SU.uHeadT.value.copy(T);
  if (P) SU.uHeadP.value.copy(P);
}

/** 世界坐标的目标 → 立件本地的水平转角（立件朝 +z）与俯仰；obj 必须是立件的根 Group */
export function localAim(obj, target, from) {
  obj.updateWorldMatrix(true, false);
  _v.copy(target);
  obj.worldToLocal(_v);
  const dx = _v.x - from.x, dy = _v.y - from.y, dz = _v.z - from.z;
  return { yaw: Math.atan2(dx, dz), pitch: -Math.atan2(dy, Math.hypot(dx, dz)) };
}

/** 角度差归到 (−π, π] */
export const wrapA = (a) => a - Math.PI * 2 * Math.floor((a + Math.PI) / (Math.PI * 2));
export const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
export const smooth01 = (x) => { const t = clamp01(x); return t * t * (3 - 2 * t); };
export { SHADE };
