// 画面层公用：色板、公共 uniform、GLSL 片段。
// 色值、比例、光的设定以 docs/美术圣经.html 为准；这里是唯一的落点，其他文件不要再写死颜色。
// 方位用钟面：镜头在 6 点（世界 +z），12 点是远端（-z），3 点是 +x。
import * as THREE from 'three';

export const R = 7.2;                 // 转盘半径
export const STAGE_R = 2.2;
export const TWO_PI = Math.PI * 2;

const c = (hex) => new THREE.Color(hex);

/** 钟点 → 世界水平方向 [x, z] */
export function clockDir(h) {
  const a = (h / 12) * TWO_PI;
  return [Math.sin(a), -Math.cos(a)];
}
/** 钟点 → 「从 +z 转向 +x」量的角度（与 src/core/grid.js 的 stepAngle 同一约定） */
export function clockAngle(h) {
  const [x, z] = clockDir(h);
  return Math.atan2(x, z);
}

// —— 色板（美术圣经 2 节）。三级色一律按 [亮, 中, 暗] ——
export const PAL = {
  bg: [c('#1F3152'), c('#17243A'), c('#0F1828')],
  wood: [c('#C98A55'), c('#8E5534'), c('#4A2A22')],
  brass: [c('#F2C76A'), c('#B9802F'), c('#6B4318')],
  grassNear: [c('#C6DE6E'), c('#5FA65A'), c('#1F5446')],   // 尖、身、根（灯下）
  grassFar: [c('#4F9C84'), c('#2B6B5E'), c('#143C40')],    // 尖、身、根（远离灯）
  frost: c('#D7EEE2'),
  soil: c('#1A4A42'),
  snow: [c('#FFF0D2'), c('#E9EDF7'), c('#A2B4DC')],      // 暗级去紫：向月光白靠（评审汇总 4.3）
  stone: [c('#E3D5C3'), c('#9E9690'), c('#4A5778')],
  red: [c('#F0705A'), c('#E0483A'), c('#9E2B2B')],
  gold: [c('#FFE08A'), c('#F5C24B'), c('#B9802F')],
  mint: [c('#A8EAD8'), c('#5CC9B5'), c('#2E8C7A')],
  paper: [c('#FBF3E0'), c('#EBDDBF'), c('#B9A27A')],
  lampCore: c('#FFF2C4'),
  lamp: c('#FFB866'),
  lampOuter: c('#F08A3C'),
  ember: c('#C4502A'),
  moon: c('#A9C6FF'),
  shadow: c('#143C40'),      // 脚下软影
  night: c('#1E3566'),       // 离灯很远时暗部往这里靠（饱和的夜蓝，不是黑）
  lidSky: [c('#1B2D52'), c('#17243A')],
  mote: c('#FFE08A'),
  snowAir: c('#8FA8E0'),
  placeholder: [c('#F4F1E8'), c('#C9CED6'), c('#7F8DB0')],
};

// —— 光的设定（美术圣经 3 节）——
export const LIGHT = {
  clock: 8,             // 提灯与触发线在 8 点方向
  radius: 4.6,          // 距盘心
  wickY: 2.9,           // 灯芯高于盘面
  // 光斑半轴。美术圣经写 2.6 × 1.7，实测亮区只占盘面一成多、撑不起明暗重心；
  // 第二轮放大到 3.4 × 2.4，归一化距离 1.4 以内（明显受光）约占盘面三分之一
  spotA: 3.4,
  spotB: 2.4,
  swayDeg: 3, swayPeriod: 3.4,
  moonClock: 2, moonElev: 35,
};

export const MAX_PULSE = 16;
export const MAX_POINT_LIGHTS = 16;

// —— 公共 uniform：全局只有这一份，所有自定义材质共享同一批 {value} ——
export const SHARED = {
  uTime: { value: 0 },
  uLampPos: { value: new THREE.Vector3() },             // 灯芯世界坐标
  uSpot: { value: new THREE.Vector4(0, 0, 1, 0) },      // 光斑中心 xz，半径方向的单位向量 xz
  uLampLevel: { value: 1 },                             // 0 到 1（入场时渐亮，含闪烁）
  uLampCol: { value: PAL.lamp.clone() },
  uMoonDir: { value: new THREE.Vector3() },
  uMoonCol: { value: PAL.moon.clone() },
  uNight: { value: PAL.night.clone() },
  // 天气（themes.js）：环境光色、灯下光色的乘子，明暗取值的整体抬升
  uAmbTint: { value: new THREE.Vector3(1, 1, 1) },
  uLitTint: { value: new THREE.Vector3(1, 1, 1) },
  uAmbLift: { value: 0 },
  uShadowCol: { value: PAL.shadow.clone() },
  uPulse: { value: Array.from({ length: MAX_PULSE }, () => new THREE.Vector4(0, 0, -100, 0)) },
  uShadowField: { value: null },                        // 脚下软影场（转盘本地坐标）
  uSpin: { value: 0 },                                  // 转盘当前的 rotation.y
  uEdit: { value: new THREE.Vector4(0, 0, -1, 0) },     // x 编辑模式 0/1，y 触发线在转盘本地的角度，z 高亮的圈（-1 无），w 高亮的拍
  uHiCell: { value: new THREE.Vector3(0, 0, 0) },       // 高亮格位的本地 x、z，第三项 0/1
  // 摆在地上的小光源（小灯等）：转盘本地 x、z，半径，强度；颜色；个数
  uPL: { value: Array.from({ length: MAX_POINT_LIGHTS }, () => new THREE.Vector4(0, 0, 1, 0)) },
  uPLCol: { value: Array.from({ length: MAX_POINT_LIGHTS }, () => new THREE.Color(1, 0.72, 0.4)) },
  uPLCount: { value: 0 },
};
{
  const [mx, mz] = clockDir(LIGHT.moonClock);
  const e = THREE.MathUtils.degToRad(LIGHT.moonElev);
  SHARED.uMoonDir.value.set(mx * Math.cos(e), Math.sin(e), mz * Math.cos(e)).normalize();
}

// —— GLSL：提灯。解析式椭圆光斑 + smoothstep 衰减（不用平方反比）——
export const GLSL_LAMP = /* glsl */ `
uniform vec3 uLampPos;
uniform vec4 uSpot;
uniform float uLampLevel;
uniform vec3 uLampCol;
uniform vec3 uMoonDir;
uniform vec3 uMoonCol;
uniform vec3 uNight;
uniform vec3 uAmbTint, uLitTint;
uniform float uAmbLift;
uniform float uSpin;
uniform vec4 uPL[${MAX_POINT_LIGHTS}];
uniform vec3 uPLCol[${MAX_POINT_LIGHTS}];
uniform int uPLCount;
// 世界 xz → 转盘本地 xz
vec2 toLocal(vec2 w) { float c = cos(uSpin), s = sin(uSpin); return vec2(w.x * c - w.y * s, w.x * s + w.y * c); }
// 小光源照暖周围地面。传转盘本地 xz；返回 rgb 光色（按强度加权），a 受光量 0..1
vec4 pointLights(vec2 lp) {
  vec4 acc = vec4(0.0);
  for (int i = 0; i < ${MAX_POINT_LIGHTS}; i++) {
    if (i >= uPLCount) break;
    vec4 L = uPL[i];
    float a = (1.0 - smoothstep(0.12, 1.0, distance(lp, L.xy) / L.z)) * L.w;
    acc.rgb += uPLCol[i] * a; acc.a += a;
  }
  acc.rgb /= max(acc.a, 0.001);
  acc.a = min(acc.a, 1.0);
  return acc;
}
float lampDist(vec2 xz) {
  vec2 d = xz - uSpot.xy;
  vec2 q = vec2(dot(d, uSpot.zw), dot(d, vec2(-uSpot.w, uSpot.z))) / vec2(${LIGHT.spotA.toFixed(2)}, ${LIGHT.spotB.toFixed(2)});
  return length(q);
}
float lampAttenD(float d) {
  // 一条更柔的曲线：0.25 以内满亮，到 2.0 平滑降到 0（d=1 处约 60%）
  return 1.0 - smoothstep(0.25, 2.0, d);
}
float lampAtten(vec2 xz) { return lampAttenD(lampDist(xz)) * uLampLevel; }
// 三段软阶：暗、中、亮，段间约 8% 的软过渡
vec3 tone3(vec3 dk, vec3 md, vec3 lt, float v) {
  vec3 col = mix(dk, md, smoothstep(0.14, 0.22, v));
  return mix(col, lt, smoothstep(0.52, 0.60, v));
}
// 月光只做窄的冷亮边
float moonRim(vec3 n, vec3 v) {
  float f = 1.0 - max(dot(n, v), 0.0);
  return smoothstep(0.58, 0.78, f) * smoothstep(0.05, 0.45, dot(n, uMoonDir));
}
`;

// —— GLSL：脉冲。xy 为转盘本地 xz，z 起始时间，w 强度。返回 xy 推开方向与幅度，z 亮度 ——
export const GLSL_PULSE = /* glsl */ `
uniform vec4 uPulse[${MAX_PULSE}];
uniform float uTime;
vec3 pulseField(vec2 p) {
  vec3 acc = vec3(0.0);
  for (int i = 0; i < ${MAX_PULSE}; i++) {
    vec4 pu = uPulse[i];
    float age = uTime - pu.z;
    if (age < 0.0 || age > 1.0) continue;
    vec2 dv = p - pu.xy;
    float d = length(dv);
    if (d > 2.0) continue;
    float ringR = 0.3 + 0.7 * smoothstep(0.0, 0.35, age);
    float fade = (1.0 - smoothstep(0.3, 0.95, age)) * pu.w;
    float ring = exp(-pow((d - ringR) / 0.3, 2.0)) * fade;
    float core = smoothstep(ringR, 0.0, d) * (1.0 - smoothstep(0.0, 0.45, age)) * pu.w;
    acc.xy += (dv / max(d, 0.001)) * (ring * 0.5 + core * 0.3);
    acc.z += ring * 0.7 + core * 0.9;
  }
  return acc;
}
`;

// —— GLSL：编辑模式的格位圆点（美术圣经 5.3）。返回 0..1：权重 × 离圆点的接近程度 ——
// 没拿东西：触发线上每圈一个点（固定在世界里）。拿着东西：所在圈 32 个点，相邻两圈更淡。
export const GLSL_EDIT = /* glsl */ `
uniform vec4 uEdit;
uniform vec3 uHiCell;
float editDot(vec2 p, float rad) {
  if (uEdit.x < 0.01) return 0.0;
  float r = length(p);
  float ringF = clamp(floor((6.7 - r) / 0.6 + 0.5), 0.0, 7.0);
  float rr = 6.7 - 0.6 * ringF;
  float w, sa;
  if (uEdit.z < -0.5) { sa = uEdit.y; w = 0.25; }
  else {
    float da = 0.19634954;
    sa = floor(atan(p.x, p.y) / da + 0.5) * da;
    float dr = abs(ringF - uEdit.z);
    w = dr < 0.5 ? 0.4 : (dr < 1.5 ? 0.15 : 0.0);
  }
  vec2 c = rr * vec2(sin(sa), cos(sa));
  return w * (1.0 - smoothstep(rad * 0.55, rad, distance(p, c))) * uEdit.x;
}
`;

// —— GLSL：脚下软影场 ——
export const FIELD_E = 7.6;   // 场贴图覆盖转盘本地 [-E, E]
export const GLSL_SHADOWFIELD = /* glsl */ `
uniform sampler2D uShadowField;
uniform vec3 uShadowCol;
float blobShadow(vec2 localXZ) {
  return texture2D(uShadowField, localXZ / ${FIELD_E.toFixed(1)} * 0.5 + 0.5).r;
}
`;

export const GLSL_HASH = /* glsl */ `
float h21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vn(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1, 0)), u.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), u.x), u.y);
}
`;

// 自定义着色器结尾统一用它：不做色调映射，只转色彩空间（美术圣经 3.6）
// 桌面高档是半精度多重采样：细三角面边缘的插值量会外推到三角面之外，mix 出负的颜色，转色彩空间后成黑点，所以这里先截到 0
export const GLSL_OUT = /* glsl */ `
  gl_FragColor.rgb = max(gl_FragColor.rgb, vec3(0.0));
  #include <colorspace_fragment>
`;

// —— 确定性随机 ——
export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
export const clamp01 = (x) => Math.min(1, Math.max(0, x));

/** 给几何体整体刷一个顶点色（合并批次用） */
export function tintGeo(geo, color, attr = 'color') {
  const n = geo.attributes.position.count;
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { col[i * 3] = color.r; col[i * 3 + 1] = color.g; col[i * 3 + 2] = color.b; }
  geo.setAttribute(attr, new THREE.BufferAttribute(col, 3));
  return geo;
}
