// 底座与发条钥匙（照 lab/refs/dome_target.png）：
//   上漆胡桃木圆座：顶面一圈金边 → 外凸的上唇 → 一道金色嵌线 → 略鼓的座身 → 圆角收底；
//   侧面右前方：圆形黄铜钥匙座（四颗螺丝）+ 短轴 + 雕花柄 + 上下两个圆环。
// 底座和钥匙是「盒子」不是「岛」，走产品图的物理材质（清漆木、黄铜），反射一张自制的深蓝影棚环境图；
// 岛内仍用 shade.js 的色阶。环境图只挂在这两种材质上，不设 scene.environment，岛不受影响。
import * as THREE from 'three';
import { RD, BASE_TOP } from './terrain.js';
import { rng } from './util.js';
import { LUXE, roomEnv, luxeWoodTextures, LUXE_WOODS, spunAnisoTexture, escutcheonBump } from './luxe.js';

let ENV = null, RENDERER = null, ENV_KIND = 'warm';
/** 当前底座环境图（玻璃罩精装折射版的菲涅尔反射也采样它） */
export function caseEnv() { return ENV; }
/** 影棚环境图：深蓝圆顶 + 左上大柔光箱 + 右后竖条轮廓光 + 头顶一块暖光（罩内灯火）。精装（LUXE.env）换成暖色房间 */
export function initCaseEnv(renderer) {
  if (renderer) RENDERER = renderer;
  if (ENV) return ENV;
  if (LUXE.env && RENDERER) { ENV = roomEnv(RENDERER, ENV_KIND); return ENV; }
  const s = new THREE.Scene();
  const sky = new THREE.SphereGeometry(50, 32, 16);
  const col = [], p = sky.attributes.position, c = new THREE.Color();
  for (let k = 0; k < p.count; k++) {
    const t = p.getY(k) / 50;
    c.set(t > 0 ? '#1d2342' : '#0a0c18').lerp(new THREE.Color(t > 0 ? '#2a3156' : '#141830'), 1 - Math.abs(t));
    col.push(c.r * 0.7, c.g * 0.7, c.b * 0.7);
  }
  sky.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  s.add(new THREE.Mesh(sky, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })));
  const panel = (w, h, color, k, pos) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(k), side: THREE.DoubleSide }));
    m.position.set(...pos); m.lookAt(0, 0, 0); s.add(m);
  };
  panel(26, 14, '#eef2ff', 2.6, [-22, 20, 18]);     // 左上前方主柔光（木面上的大片高光、玻璃上的弧光）
  panel(5, 30, '#c9d6ff', 1.8, [26, 4, -8]);        // 右后轮廓光（座身右缘一道亮边）
  panel(14, 14, '#ffb46a', 1.4, [0, 26, 0]);        // 头顶暖光（顶面与上唇被罩内灯火照暖）
  panel(30, 4, '#ffd9a8', 0.5, [0, -6, 30]);        // 前下方一点暖反光（钥匙下缘）
  const pm = new THREE.PMREMGenerator(renderer);
  ENV = pm.fromScene(s, 0.02).texture;
  pm.dispose();
  return ENV;
}
/** 精装：按背景换环境图（warm 暖光斑 / deepBlue 深蓝）。只换贴图，不换程序；没开 LUXE.env 时什么都不做 */
export function setCaseEnvKind(kind) {
  if (!LUXE.env || !RENDERER || !ENV || kind === ENV_KIND) return;
  const old = ENV;
  ENV_KIND = kind; ENV = roomEnv(RENDERER, kind);
  const all = new Set([...ENV_USERS, ...METAL_MATS.main, ...METAL_MATS.dark]);
  if (MATS) all.add(MATS.wood);
  for (const m of all) if (m.envMap === old) m.envMap = ENV;
}
const ENV_USERS = new Set();

/**
 * 底座木 / 漆纹理（颜色直接烘进去）：横向年轮 + 低频扭曲出山形花纹 + 细导管纹。
 * kind：walnut 胡桃（默认，原样）、ebony 黑檀（更密更暗的细纹）、peacock 孔雀绿漆（无年轮，只留极淡的刷痕起伏）
 */
export const WOODS = {
  walnut: { dark: [30, 13, 8], mid: [74, 36, 20], light: [130, 70, 40], rings: 48, warp: 0.22, rough: 0.5, coat: 0.1, seed: 17 },
  ebony: { dark: [9, 7, 8], mid: [20, 15, 15], light: [46, 34, 31], rings: 96, warp: 0.1, rough: 0.34, coat: 0.07, seed: 23 },
  peacock: { dark: [10, 36, 40], mid: [20, 62, 66], light: [40, 92, 94], rings: 0, warp: 0, rough: 0.26, coat: 0.05, seed: 29 },
};
const _woodTex = {};
function woodTexture(kind = 'walnut') {
  if (_woodTex[kind]) return _woodTex[kind];
  const P = WOODS[kind] || WOODS.walnut;
  const W = 2048, H = 512;
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const g = cv.getContext('2d');
  const img = g.createImageData(W, H), d = img.data;
  const r = rng(P.seed);
  // 周期值噪声（横向无缝）
  const N = 64, tab = new Float32Array(N * N); for (let k = 0; k < tab.length; k++) tab[k] = r();
  const vn = (x, y, f) => {
    const X = x * f, Y = y * f, xi = Math.floor(X), yi = Math.floor(Y), fx = X - xi, fy = Y - yi;
    const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
    const Pp = Math.round(f) % N || N;
    const a = tab[((yi % N + N) % N) * N + ((xi % Pp + Pp) % Pp)], b = tab[((yi % N + N) % N) * N + (((xi + 1) % Pp + Pp) % Pp)];
    const c2 = tab[(((yi + 1) % N + N) % N) * N + ((xi % Pp + Pp) % Pp)], e = tab[(((yi + 1) % N + N) % N) * N + (((xi + 1) % Pp + Pp) % Pp)];
    return (a + (b - a) * sx) * (1 - sy) + (c2 + (e - c2) * sx) * sy;
  };
  const { dark, mid, light } = P;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const u = x / W, v = y / H;
    let t;
    if (P.rings) {
      const warp = (vn(u, v, 4) - 0.5) * P.warp + (vn(u, v * 2, 12) - 0.5) * 0.05;
      const ring = v * P.rings + warp * 10;
      t = Math.pow(Math.abs(Math.sin(ring * Math.PI)), 0.6);     // 年轮：亮的晚材 / 暗的早材
      t = 0.38 + 0.34 * t + (vn(u, v, 24) - 0.5) * 0.22;
      t += (vn(u * 1, v * 40, 64) - 0.5) * 0.18;                    // 细导管纹（沿横向拉长）
      t *= 0.85 + 0.3 * vn(u, v, 3);
    } else t = 0.5 + (vn(u, v, 6) - 0.5) * 0.14 + (vn(u, v * 8, 32) - 0.5) * 0.04;   // 漆面：只有极淡的刷痕
    const k = Math.min(1, Math.max(0, t));
    const c0 = k < 0.5 ? dark : mid, c1 = k < 0.5 ? mid : light, w = k < 0.5 ? k * 2 : k * 2 - 1;
    const i = (y * W + x) * 4;
    d[i] = c0[0] + (c1[0] - c0[0]) * w; d[i + 1] = c0[1] + (c1[1] - c0[1]) * w; d[i + 2] = c0[2] + (c1[2] - c0[2]) * w; d[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping; t.wrapT = THREE.ClampToEdgeWrapping;
  t.anisotropy = 8;
  t.repeat.set(3, 1);
  _woodTex[kind] = t;
  return t;
}

/** 钥匙柄上的卷草浮雕（凹凸贴图） */
function filigreeTexture() {
  const S = 256, cv = document.createElement('canvas'); cv.width = cv.height = S;
  const g = cv.getContext('2d');
  g.fillStyle = '#808080'; g.fillRect(0, 0, S, S);
  g.lineCap = 'round';
  const curl = (x, y, r0, dir, turns) => {
    g.beginPath();
    for (let k = 0; k <= 60; k++) { const t = k / 60, a = dir * t * turns * Math.PI * 2, r = r0 * (1 - 0.8 * t); const px = x + Math.cos(a) * r, py = y + Math.sin(a) * r; k ? g.lineTo(px, py) : g.moveTo(px, py); }
    g.stroke();
  };
  for (const [lw, col] of [[7, '#2a2a2a'], [4, '#e6e6e6']]) {
    g.lineWidth = lw; g.strokeStyle = col;
    // 中脊 + 上下对称的卷草
    g.beginPath(); g.moveTo(S * 0.08, S * 0.5); g.lineTo(S * 0.92, S * 0.5); g.stroke();
    for (const sy of [1, -1]) {
      curl(S * 0.32, S * (0.5 - sy * 0.2), S * 0.12, sy, 1.1);
      curl(S * 0.62, S * (0.5 - sy * 0.24), S * 0.14, -sy, 1.2);
      curl(S * 0.84, S * (0.5 - sy * 0.14), S * 0.08, sy, 1.0);
    }
  }
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.NoColorSpace;
  return t;
}

/** 车削（绕 y 轴），v 按轮廓弧长分布，木纹不被挤压 */
function lathe(prof, seg) {
  const pts = prof.map(([x, y]) => new THREE.Vector2(x, y));
  const geo = new THREE.LatheGeometry(pts, seg);
  const arc = [0]; for (let j = 1; j < pts.length; j++) arc.push(arc[j - 1] + pts[j].distanceTo(pts[j - 1]));
  const L = arc[arc.length - 1], uv = geo.attributes.uv, np = pts.length;
  for (let i = 0; i <= seg; i++) for (let j = 0; j < np; j++) uv.setY(i * np + j, arc[j] / L);
  return geo;
}

/** [fixlight] 直射高光软压：m = 最大通道，过了膝点 K 按指数趋近 CAP（只动月光这类平行光的直射项，点光本来就关着） */
const DIRECT_KNEE = 0.3, DIRECT_CAP = 0.75;
const CAP_DIRECT_GLSL = `
{
  float dsM = max(max(reflectedLight.directSpecular.r, reflectedLight.directSpecular.g), reflectedLight.directSpecular.b);
  if (dsM > ${DIRECT_KNEE.toFixed(2)}) reflectedLight.directSpecular *= (${DIRECT_KNEE.toFixed(2)} + ${(DIRECT_CAP - DIRECT_KNEE).toFixed(2)} * (1.0 - exp(-(dsM - ${DIRECT_KNEE.toFixed(2)}) / ${(DIRECT_CAP - DIRECT_KNEE).toFixed(2)}))) / dsM;
  #ifdef USE_CLEARCOAT
  float ccM = max(max(clearcoatSpecularDirect.r, clearcoatSpecularDirect.g), clearcoatSpecularDirect.b);
  if (ccM > ${DIRECT_KNEE.toFixed(2)}) clearcoatSpecularDirect *= (${DIRECT_KNEE.toFixed(2)} + ${(DIRECT_CAP - DIRECT_KNEE).toFixed(2)} * (1.0 - exp(-(ccM - ${DIRECT_KNEE.toFixed(2)}) / ${(DIRECT_CAP - DIRECT_KNEE).toFixed(2)}))) / ccM;
  #endif
}
`;
/**
 * [edit·b3] 换外观（礼盒款 / 钥匙柄）时的扫光：uSweep = (光带中心 0..1 屏幕横向、强度、半宽、斜率)，uSweepPx = 渲染目标像素尺寸。
 *   光带沿屏幕从左扫到右（带一点斜），只加在底座、钥匙这几份共用 noPoint 的材质上；越朝镜头的面越亮（像清漆上走过一道反光）。
 *   由 v2 的 fx/touch.js 驱动；lab 页面强度一直是 0。
 */
export const SWEEP = { uniforms: { uSweep: { value: new THREE.Vector4(-1, 0, 0.07, 0.35) }, uSweepPx: { value: new THREE.Vector2(1, 1) } } };
const SWEEP_GLSL = `
if (uSweep.y > 0.001) {
  vec2 sp = gl_FragCoord.xy / uSweepPx;
  float d = (sp.x + (sp.y - 0.5) * uSweep.w - uSweep.x) / uSweep.z;
  float fac = 0.35 + 0.65 * pow(clamp(dot(normalize(vViewPosition), -normal), 0.0, 1.0), 0.5);
  outgoingLight += vec3(1.0, 0.86, 0.62) * uSweep.y * exp(-d * d) * fac;
}
`;
/** 底座材质（共享，换罩形重建时复用） */
let MATS = null;
function mats() {
  if (MATS) return MATS;
  const env = ENV;
  const wood = new THREE.MeshPhysicalMaterial({
    map: LUXE.base ? null : woodTexture('walnut'), color: '#ffffff', roughness: 0.5, metalness: 0,
    clearcoat: 1, clearcoatRoughness: 0.1, envMap: env, envMapIntensity: 1.3,
  });
  const brass = new THREE.MeshPhysicalMaterial({ color: '#e8b65a', metalness: 1, roughness: 0.26, envMap: env, envMapIntensity: 2.4 });
  const brassEngr = brass.clone(); brassEngr.bumpMap = filigreeTexture(); brassEngr.bumpScale = 6.0;
  const brassDark = new THREE.MeshPhysicalMaterial({ color: '#8a6428', metalness: 1, roughness: 0.45, envMap: env, envMapIntensity: 0.9 });
  if (LUXE.base) {
    // 精装：底层更粗（0.5–0.6）、清漆更亮（0.03–0.05），两层分得开 = 「木纹在下、倒影在上」。粗糙度 / 金属度走遮罩贴图（描金、金属细线）
    wood.roughness = 1; wood.metalness = 1; wood.clearcoatRoughness = 0.05; wood.envMapIntensity = 1.15;
  }
  // 罩内路灯的点光不照底座（否则清漆上一颗橙色亮斑）；底座的暖意由环境图头顶暖光给
  // [fixlight] 12-03 钥匙柄过曝：月光（平行光 2.4）在抛光黄铜（粗糙度 0.26）上是一个针尖高光，GGX 峰值约 150 倍，
  //   播放时盒子转到某些方位（钥匙柄的圆环正好把月光反给镜头），HDR 远超泛光阈值 1.02 → 钥匙柄整片糊成金色光团（扫方位 × 钥匙转角，
  //   最亮那格钥匙框里 20% 是热像素；?perf=off 一样，不是后期链）。底座和钥匙走「产品图」的影棚环境反射，月光只给一点方向感：
  //   直射高光（含清漆层）过了膝点就软压到 DIRECT_CAP 以下，进不了泛光；环境反射、漫反射一点不动。共用这一个函数 = 程序数不变。
  //   [edit·b3] 换外观时一道光从左到右扫过底座（SWEEP，屏幕空间的一条斜光带）：同一个函数里加，程序数不变；强度 0 时画面不变
  const noPoint = (m) => { m.onBeforeCompile = (sh) => {
    sh.uniforms.uSweep = SWEEP.uniforms.uSweep; sh.uniforms.uSweepPx = SWEEP.uniforms.uSweepPx;
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec4 uSweep; uniform vec2 uSweepPx;')
      .replace('#include <lights_fragment_begin>', THREE.ShaderChunk.lights_fragment_begin.replace('#if ( NUM_POINT_LIGHTS > 0 ) && defined( RE_Direct )', '#if 0') + CAP_DIRECT_GLSL)
      .replace('#include <opaque_fragment>', SWEEP_GLSL + '#include <opaque_fragment>');
  }; };
  for (const m of [wood, brass, brassEngr, brassDark]) { noPoint(m); ENV_USERS.add(m); }
  MATS = { wood, brass, brassEngr, brassDark, noPoint };
  METAL_MATS.main.add(brass); METAL_MATS.main.add(brassEngr); METAL_MATS.dark.add(brassDark);
  return MATS;
}

// —— 礼盒款（第六轮 F）：木 / 漆 + 金属。只改参数（贴图、颜色、粗糙度），不换材质、不改程序 ——
/** 跟礼盒款金属走的材质：main = 主色件（钥匙、描线、罩顶钮、经线），dark = 暗部件（螺丝槽）。别的模块可以登记自己的克隆材质 */
export const METAL_MATS = { main: new Set(), dark: new Set() };
export function registerMetal(mat, part = 'main') { (METAL_MATS[part] || METAL_MATS.main).add(mat); if (mat.envMap) ENV_USERS.add(mat); return mat; }
/** 共享的黄铜材质（罩顶钮、珠子等要和底座同一份金属时用；带「不吃点光」） */
export function caseMetal() { return mats().brass; }
let CUR_METAL = null;
/** metal = { color, dark, rough, roughDark, env }（src/v2/contract.js 的 METALS 一项）。环境反射强度：主件 env，暗件 env × 0.38（原比例 0.9 / 2.4） */
export function setMetal(metal) {
  mats();
  CUR_METAL = metal;
  // userData.roughAdd：精装拉丝件在礼盒款粗糙度上再加一点（抛光边 / 拉丝面两种表面处理）；userData.envMul：精装拉丝件反射收一点（见 luxeKeyMats）
  for (const m of METAL_MATS.main) { m.color.set(metal.color); m.roughness = metal.rough + (m.userData.roughAdd || 0); m.envMapIntensity = metal.env * (m.userData.envMul ?? 1); }
  for (const m of METAL_MATS.dark) { m.color.set(metal.dark); m.roughness = metal.roughDark + (m.userData.roughAdd || 0); m.envMapIntensity = metal.env * 0.375 * (m.userData.envMul ?? 1); }
}
export function currentMetal() { return CUR_METAL; }
/** 底座木 / 漆：kind ∈ WOODS 的键 */
export function setWood(kind) {
  const { wood } = mats();
  if (LUXE.base && LAYOUT && RENDERER) {
    const k = LUXE_WOODS[kind] ? kind : 'walnut', P = LUXE_WOODS[k];
    const T = luxeWoodTextures(RENDERER, k, LAYOUT);
    wood.map = T.map; wood.roughnessMap = T.mask; wood.metalnessMap = T.mask;
    wood.clearcoatRoughness = P.coat;
    return;
  }
  const P = WOODS[kind] || WOODS.walnut;
  wood.map = woodTexture(WOODS[kind] ? kind : 'walnut');
  wood.roughness = P.rough; wood.clearcoatRoughness = P.coat;
}
export function woodMaterial() { return mats().wood; }

/**
 * 底座：H 高、R 外半径（最鼓处）。顶面在 BASE_TOP，玻璃罩落在 RD 处。
 * 比例照参考量得：H ≈ 0.37·RD，R ≈ 1.11·RD；金嵌线在离顶 30%。
 */
export function buildPedestal(g, H, R, o = {}) {
  LAST_PROFILE = null;
  if (LUXE.base) return buildPedestalLuxe(g, H, R, o);
  const { wood, brass } = mats();
  const T = BASE_TOP;
  const yIn = -0.3 * H;                   // 金嵌线
  const prof = [
    [0, -H], [R - 0.35, -H], [R - 0.14, -H + 0.04], [R - 0.04, -H + 0.16], [R, -H + 0.36],      // 圆角收底
    [R + 0.02, -H * 0.66], [R, yIn - 0.1], [R - 0.05, yIn - 0.03], [R - 0.07, yIn],              // 略鼓的座身 → 嵌线槽
    [R - 0.05, yIn + 0.03], [R - 0.01, yIn + 0.12], [R + 0.03, yIn * 0.55], [R + 0.01, yIn * 0.28], // 上唇外凸
    [R - 0.08, -0.07], [R - 0.2, -0.015], [R - 0.32, 0],                                          // 上唇圆进顶面
    [RD + 0.18, 0], [RD + 0.1, -0.02], [RD - 0.25, -0.02], [0, -0.02],                             // 顶面（罩脚外一圈平台）
  ].map(([x, y]) => [x, y + T]);
  const geo = lathe(prof, 220);
  const base = new THREE.Mesh(geo, wood);
  base.receiveShadow = true; base.castShadow = false;
  g.add(base);
  // 金线：嵌线、顶面外缘、罩脚座环
  const band = (r, y, tube) => { const m = new THREE.Mesh(new THREE.TorusGeometry(r, tube, 8, 220), brass); m.rotation.x = Math.PI / 2; m.position.y = y; m.scale.z = 1.6; g.add(m); return m; };
  band(R - 0.035, T + yIn, 0.042);
  band(R - 0.3, T + 0.004, 0.022);
  band(RD + 0.03, T + 0.02, 0.05);
  // 地面接触阴影（底座下一圈柔影，背景是贴图没有地面）
  const sh = new THREE.Mesh(new THREE.CircleGeometry(R * 1.45, 64), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: { uR: { value: R } },
    vertexShader: 'varying vec2 vP; void main(){ vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'uniform float uR; varying vec2 vP; void main(){ float d = length(vP + vec2(-0.6, 0.9)) / uR; gl_FragColor = vec4(0.02, 0.02, 0.06, 0.55 * smoothstep(1.4, 0.9, d)); }',
  }));
  sh.rotation.x = -Math.PI / 2; sh.position.y = T - H - 0.01; sh.renderOrder = -1;
  sh.userData.contactShadow = true;                       // v2 的 look.js 有 3D 台面（自带接触阴影）时把它藏起来
  g.add(sh);
}

/** 钥匙柄的盾形（原样 / 精装共用） */
function bladeShape() {
  const sh = new THREE.Shape();
  const x0 = 1.24, x1 = 2.0;
  // 参考的柄是一块宽盾：靠轴一端窄、靠环一端几乎和环一样高，上下缘内凹、两角带小卷
  sh.moveTo(x0, 0.2);
  sh.bezierCurveTo(x0 + 0.3, 0.2, x0 + 0.45, 0.42, x1 - 0.12, 0.6);
  sh.quadraticCurveTo(x1 - 0.02, 0.64, x1, 0.52);
  sh.lineTo(x1, -0.52);
  sh.quadraticCurveTo(x1 - 0.02, -0.64, x1 - 0.12, -0.6);
  sh.bezierCurveTo(x0 + 0.45, -0.42, x0 + 0.3, -0.2, x0, -0.2);
  sh.closePath();
  return { sh, x0, x1 };
}

// ———————————————————————— 精装（LUXE.base）：阶梯线脚底座 + 扇贝雕花钥匙座 ————————————————————————
let LAYOUT = null;          // 精装底座的贴图分带（setWood 换款时按它重新生成贴图）
/**
 * 精装底座轮廓（y 从底座顶面量起，自下而上）：
 *   圆角底脚（bullnose）→ 平台阶 → 凹线（cove）→ 略鼓的鼓身（瘤木；中上部一道真凹槽嵌黄铜半圆条，上下各一道黄杨木浅线）
 *   → 黄铜珠线 → 凹线外挑 → 上檐（直纹 / 孔雀款描金卷草）→ 圆角上唇 → 凹线升起的内平台 → 罩脚座
 * 每段圆角都是真弧，法线连续，所以每条边上是一道连续细亮线。
 */
function luxeProfile(H, R, o = {}) {
  if (o.globe) return globeProfile(H, R);   // [p17] 水晶球款（默认）换成加了线脚、小脚的版本；其它罩形（对比用）仍走下面这一版
  // [globe·r12] o.globe：水晶球款（照用户参考图）—— 鼓身略收腰、往下微微外撇；嵌线槽多一道（两道金线叠在上半），金线集中在上部
  const G = !!o.globe;
  const pts = [], mark = {};
  const P = (x, y) => pts.push([x, y]);
  const quarter = (x0, y0, x1, y1, vertFirst, n = 6) => {
    for (let i = 1; i <= n; i++) {
      const t = (i / n) * Math.PI / 2;
      const a = vertFirst ? 1 - Math.cos(t) : Math.sin(t), b = vertFirst ? Math.sin(t) : 1 - Math.cos(t);
      P(x0 + (x1 - x0) * a, y0 + (y1 - y0) * b);
    }
  };
  const yb = -H;
  const FL = G ? 0.06 : 0;                                       // [globe·r12] 底脚再外撇一点
  P(R - 0.3, yb); P(R - 0.06 + FL, yb);
  quarter(R - 0.06 + FL, yb, R + 0.04 + FL, yb + 0.1, false);           // 底脚下圆角
  P(R + 0.04 + FL, yb + 0.17);
  quarter(R + 0.04 + FL, yb + 0.17, R - 0.05 + FL * 0.5, yb + 0.27, true);    // 底脚上圆角
  P(R - 0.09 + FL * 0.5, yb + 0.27);
  quarter(R - 0.09 + FL * 0.5, yb + 0.27, R - 0.035 + FL * 0.5, yb + 0.36, true);   // 凹线
  mark.drum0 = pts.length - 1;
  const y0 = yb + 0.36, y1 = -0.72, yG = -1.02;
  // 鼓腹：原款略鼓（+0.02）；水晶球款收腰（中段往里 0.09）、往下外撇（底部 +0.03），和参考那种「上细下稳」的座子一样
  const xb = G
    ? (y) => { const u = (y - y0) / (y1 - y0); return R - 0.035 - 0.09 * Math.sin(Math.PI * Math.min(1, u * 1.15)) + 0.03 * (1 - u) * (1 - u); }
    : (y) => R - 0.035 + 0.02 * Math.sin(Math.PI * (y - y0) / (y1 - y0));
  const run = (ya, yc, n) => { for (let i = 1; i <= n; i++) { const y = ya + (yc - ya) * i / n; P(xb(y), y); } };
  const groove = (y) => { const x = G ? xb(y) : R - 0.035; P(x - 0.015, y - 0.045); P(x - 0.03, y - 0.02); P(x - 0.033, y); P(x - 0.03, y + 0.02); P(x - 0.015, y + 0.045); };   // 嵌线槽（相对鼓面）
  const yG2 = G ? yG - 0.4 : null;                                    // [globe·r12] 第二道嵌线（金线叠两道）
  if (G) { run(y0, yG2 - 0.07, 9); groove(yG2); P(xb(yG2 + 0.07), yG2 + 0.07); run(yG2 + 0.07, yG - 0.13, 3); }
  else run(y0, yG - 0.13, 9);
  mark.line0 = pts.length - 1;
  run(yG - 0.13, yG - 0.07, 2);
  groove(yG);   // 嵌线槽
  P(xb(yG + 0.07), yG + 0.07); run(yG + 0.07, yG + 0.13, 2); mark.line1 = pts.length - 1;
  run(yG + 0.13, y1, 4);
  mark.drum1 = pts.length - 1;
  P(R - 0.06, y1 + 0.02); P(R - 0.07, y1 + 0.06); P(R - 0.06, y1 + 0.1);   // 珠线下的浅槽（珠线是黄铜环）
  quarter(R - 0.06, y1 + 0.1, R + 0.02, y1 + 0.18, true);       // 凹线外挑到上檐
  mark.frieze0 = pts.length - 1;
  P(R + 0.025, -0.42); P(R + 0.02, -0.28);
  mark.frieze1 = pts.length - 1;
  quarter(R + 0.02, -0.28, R + 0.07, -0.23, false, 4);         // 上唇外挑
  P(R + 0.07, -0.19);
  quarter(R + 0.07, -0.19, R - 0.06, -0.06, true, 8);          // 上唇圆角（bullnose）
  P(R - 0.26, -0.06);
  quarter(R - 0.26, -0.06, R - 0.34, 0, false, 4);             // 凹线升起内平台
  P(R - 0.36, 0);
  P(RD + 0.18, 0); P(RD + 0.1, -0.02); P(RD - 0.3, -0.02);     // 顶面（罩脚外一圈平台）
  return { pts, mark, yG, y1, yG2, xb: G ? xb : () => R - 0.035 };   // 老款嵌线按原来的绝对位置
}
/**
 * [p17] 水晶球款底座轮廓（R2 工匠盲评：「直筒、无线脚、无脚，像糖果铁盒」）。y 从底座顶面量起，自下而上：
 *   底板（封底，小脚另建，FOOT_H 高）→ 座脚线脚：圆凸（torus）+ 退台 + 凹线（scotia）→ 收腰鼓身（两道嵌线槽，嵌暗一点的黄铜）
 *   → 珠线槽（黄铜珠线）→ 凹线外挑（cove）→ 上檐立面 → 圆凸上唇（ovolo）→ 圆角收进顶面 → 内平台（罩脚外的黄铜压圈另建）
 * 出挑量从原来的 0.03–0.07 放大到 0.2–0.25：原来全景下线脚只读成一道道细线，现在轮廓上看得出凸凹和明暗。
 * 鼓身上下沿让开钥匙座（钥匙座半径约 1，中心在离顶约 1.5 处；dome.js buildBase 按台面反算的位置不变）。
 */
export const FOOT_H = 0.44;   // [scene·r2] 0.36 → 0.44：球脚放大（座脚线脚整体上移 0.08，鼓身平底腰从约 0.95 缩到约 0.87，蜡印照样找最长的那段放）
function globeProfile(H, R) {
  const pts = [], mark = {};
  const P = (x, y) => pts.push([x, y]);
  // 四分之一圆弧（端点不重复）：vertFirst = 起点切线竖直；否则起点切线水平
  const quarter = (x0, y0, x1, y1, vertFirst, n = 8) => {
    for (let i = 1; i <= n; i++) {
      const t = (i / n) * Math.PI / 2;
      const a = vertFirst ? 1 - Math.cos(t) : Math.sin(t), b = vertFirst ? Math.sin(t) : 1 - Math.cos(t);
      P(x0 + (x1 - x0) * a, y0 + (y1 - y0) * b);
    }
  };
  const yp = -H + FOOT_H;                                        // 座底（小脚顶）
  const y0 = yp + 0.38, y1 = -0.62, yG = -1.0, yG2 = -1.4;        // 鼓身下沿 / 上沿、两道嵌线（嵌线高度同原来）
  // 收腰：同样往里收 0.09、往下微撇，但腰身改成平底（四次方）、最细处略偏下。封存后的蜡印（ritual sealScreen）
  //   找鼓身正面最长的一段「法线水平」放，原来的正弦腰两头坡陡、又被座脚线脚占去一截，只剩 0.45 → 蜡印缩成一半；平底腰留出约 0.95（原来直筒那版是 0.9）
  const xb = (y) => { const u = (y - y0) / (y1 - y0), w = (u - 0.4) / 0.6; return R - 0.035 - 0.09 * (1 - w * w * w * w) + 0.02 * (1 - u) * (1 - u); };
  // 底板 + 座脚线脚
  P(0, yp); P(R - 0.02, yp);
  quarter(R - 0.02, yp, R + 0.2, yp + 0.11, false);              // 圆凸下半（凸：圆心在材料里）
  quarter(R + 0.2, yp + 0.11, R + 0.06, yp + 0.22, true);        // 圆凸上半
  P(R + 0.03, yp + 0.22); P(R + 0.03, yp + 0.25);                // 退台（座脚线脚比上一版矮 0.1，让给小脚；鼓身下沿不动）
  quarter(R + 0.03, yp + 0.28, xb(y0), y0, false);               // 凹线（scotia：圆心在外面）
  mark.drum0 = pts.length - 1;
  // 收腰鼓身 + 两道嵌线槽
  const run = (ya, yc, n) => { for (let i = 1; i <= n; i++) { const y = ya + (yc - ya) * i / n; P(xb(y), y); } };
  const groove = (y) => { const x = xb(y); P(x - 0.015, y - 0.045); P(x - 0.03, y - 0.02); P(x - 0.033, y); P(x - 0.03, y + 0.02); P(x - 0.015, y + 0.045); };
  run(y0, yG2 - 0.07, 9); groove(yG2); P(xb(yG2 + 0.07), yG2 + 0.07);
  run(yG2 + 0.07, yG - 0.13, 3); mark.line0 = pts.length - 1;
  run(yG - 0.13, yG - 0.07, 2); groove(yG); P(xb(yG + 0.07), yG + 0.07);
  run(yG + 0.07, yG + 0.13, 2); mark.line1 = pts.length - 1;
  run(yG + 0.13, y1, 4);
  mark.drum1 = pts.length - 1;
  // 上檐：珠线槽 → 凹线外挑 → 立面 → 圆凸上唇 → 圆角收进顶面
  P(R - 0.07, y1 + 0.02); P(R - 0.085, y1 + 0.05); P(R - 0.07, y1 + 0.08);
  quarter(R - 0.07, y1 + 0.08, R + 0.14, y1 + 0.24, true);       // 凹线（cove，圆心在外下方）
  mark.frieze0 = pts.length - 1;
  P(R + 0.14, -0.24);                                            // 上檐立面
  mark.frieze1 = pts.length - 1;
  quarter(R + 0.14, -0.24, R + 0.24, -0.15, false, 6);           // 圆凸上唇（下半）
  P(R + 0.24, -0.12);
  quarter(R + 0.24, -0.12, R + 0.08, -0.03, true);               // 圆角收进顶面
  P(R - 0.18, -0.03);
  quarter(R - 0.18, -0.03, R - 0.24, 0, false, 4);               // 小凹线升到内平台
  P(R - 0.26, 0);
  P(RD + 0.18, 0); P(RD + 0.1, -0.02); P(RD - 0.3, -0.02);       // 顶面（罩脚外一圈平台）
  return { pts, mark, yG, y1, yG2, xb, drumY: [y0, y1], globe: true };
}
/** [globe·r12] 最近一次建的精装底座：离底座顶面 y（≤ 0）处座身的半径（钥匙贴座身用；没建过 = null） */
let LAST_PROFILE = null;
export function pedestalRadiusAt(y) { return LAST_PROFILE ? LAST_PROFILE(y) : null; }
function buildPedestalLuxe(g, H, R, o = {}) {
  const { wood, brass } = mats();
  const T = BASE_TOP;
  const { pts, mark, yG, y1, yG2, xb, drumY, globe } = luxeProfile(H, R, o);
  const [dy0, dy1] = drumY || [-H + 0.36, -0.72];
  LAST_PROFILE = (y) => (y <= dy1 && y >= dy0 ? xb(y) : R);
  const prof = pts.map(([x, y]) => [x, y + T]);
  const geo = lathe(prof, globe && LUXE.low ? 200 : 256);   // [p17] 手机：线脚、小脚、压圈加了三角形，座身圆周分段 256 → 200 抵掉（手机屏上看不出棱）
  // 贴图分带（v 按弧长）：瘤木只在鼓身，上下线脚走直纹封边
  const arc = [0]; for (let j = 1; j < prof.length; j++) arc.push(arc[j - 1] + Math.hypot(prof[j][0] - prof[j - 1][0], prof[j][1] - prof[j - 1][1]));
  const L = arc[arc.length - 1], v = (i) => +(arc[i] / L).toFixed(4);
  const repeat = 2;           // 一圈 2 块贴图（原 3）：瘤木纹放大 1.5 倍（第八轮美术：全景下太碎）；直纹、嵌线跟着按单位长度算，描金卷草按世界长度不变
  LAYOUT = { repeat, tileW: +(2 * Math.PI * R / repeat).toFixed(3), L: +L.toFixed(3), lineW: +(0.014 / L).toFixed(5),
    drum: [v(mark.drum0), v(mark.drum1)], frieze: [v(mark.frieze0), v(mark.frieze1)],
    // [p17] 水晶球款不再画浅色嵌线（第八轮美术「金线偏多」：鼓身只留两道暗黄铜嵌线 + 上下两道主黄铜）
    lines: globe ? [] : [v(mark.line0), v(mark.line1), +(v(mark.frieze0) + 0.035 / L).toFixed(4), +(v(mark.frieze1) - 0.035 / L).toFixed(4)] };
  if (!wood.map || !wood.metalnessMap) setWood('walnut');
  const base = new THREE.Mesh(geo, wood);
  base.receiveShadow = true; base.castShadow = false;
  g.add(base);
  // 罩内的顶面（被岛盖住）：一块圆片封口
  const cap = new THREE.Mesh(new THREE.CircleGeometry(RD - 0.29, 96), wood);
  cap.rotation.x = -Math.PI / 2; cap.position.y = T - 0.02; cap.receiveShadow = true;
  g.add(cap);
  // 黄铜：嵌线槽里的半圆条、鼓身顶的珠线、内平台外缘细线、罩脚座环
  const band = (r, y, tube, sz = 1.6) => { const m = new THREE.Mesh(new THREE.TorusGeometry(r, tube, 10, 256), brass); m.rotation.x = Math.PI / 2; m.position.y = y; m.scale.z = sz; g.add(m); return m; };
  if (globe) {
    // [p17] 黄铜分主次（第八轮美术：「金线偏多、亮度接近，木座读成一圈圈描边」）：
    //   主 = 上檐下的珠线 + 罩脚外的压圈；鼓身两道嵌线用同一份黄铜、反射收到约六成（跟礼盒款金属走）；去掉内平台那道细线
    const inlay = inlayBrass();
    const ring = (r, y, tube, mat) => { const m = new THREE.Mesh(new THREE.TorusGeometry(r, tube, 8, LUXE.low ? 200 : 256), mat); m.rotation.x = Math.PI / 2; m.position.y = y; g.add(m); return m; };
    ring(xb(yG) - 0.027, T + yG, 0.036, inlay);
    ring(xb(yG2) - 0.027, T + yG2, 0.036, inlay);
    ring(R - 0.05, T + y1 + 0.05, 0.055, brass);
    g.add(bezel(brass));
    addFeet(g, H, R, inlay);
  } else {
    band(xb(yG) - 0.027, T + yG, 0.04, 1.0);
    if (yG2 != null) band(xb(yG2) - 0.027, T + yG2, 0.04, 1.0);   // [globe·r12] 第二道金线
    band(R - 0.035, T + y1 + 0.06, 0.05, 1.0);
    band(R - 0.37, T + 0.006, 0.02);
    band(RD + 0.03, T + 0.02, 0.05);
  }
  const sh = new THREE.Mesh(new THREE.CircleGeometry(R * 1.45, 64), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: { uR: { value: R } },
    vertexShader: 'varying vec2 vP; void main(){ vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'uniform float uR; varying vec2 vP; void main(){ float d = length(vP + vec2(-0.6, 0.9)) / uR; gl_FragColor = vec4(0.02, 0.02, 0.06, 0.55 * smoothstep(1.4, 0.9, d)); }',
  }));
  sh.rotation.x = -Math.PI / 2; sh.position.y = T - H - 0.01; sh.renderOrder = -1;
  sh.userData.contactShadow = true;
  g.add(sh);
}

/** [p17] 嵌线黄铜：共享黄铜的克隆，环境反射 × 0.5（同一份程序；跟礼盒款金属走，见 setMetal 的 envMul） */
let INLAY = null;
function inlayBrass() {
  if (INLAY) return INLAY;
  const { brass, noPoint } = mats();
  INLAY = brass.clone(); noPoint(INLAY);
  INLAY.userData.envMul = 0.5; INLAY.envMapIntensity *= 0.5;
  registerMetal(INLAY, 'main');
  return INLAY;
}
/**
 * [p17] 罩脚外的黄铜压圈（R2 工匠：「玻璃罩落进去的地方没有压圈」）：贴着罩脚玻璃环（RD − 0.03 … RD + 0.07）外侧，
 *   内沿一道立边扣住玻璃，顶上一道圆凸，外沿压一圈台阶落到木面上。车削，世界坐标（y 从 BASE_TOP 起）
 */
function bezel(mat) {
  const T = BASE_TOP, r0 = RD + 0.075;
  // 一道半圆凸（圆心离木面 0.1、宽 0.36，顶高 0.27 比玻璃环 0.22 略高：正面看罩脚收进黄铜里）+ 外沿一小级台阶落到木面。
  //   做成圆凸而不是平顶：竖直的金属面只映出房间暗处（发褐、读成木头），圆凸上总有一段对着头顶的暖光，读成黄铜
  const prof = [[r0, -0.02], [r0, 0.1]];
  for (let i = 0; i <= 14; i++) { const a = Math.PI - (i / 14) * Math.PI; prof.push([r0 + 0.18 + Math.cos(a) * 0.18, 0.1 + Math.sin(a) * 0.17]); }
  prof.push([r0 + 0.36, 0.07], [r0 + 0.4, 0.05], [r0 + 0.43, 0.02], [r0 + 0.435, -0.02]);
  for (const q of prof) q[1] += T;
  const m = new THREE.Mesh(lathe(prof, LUXE.low ? 200 : 256), mat);
  m.geometry.computeVertexNormals();
  m.name = 'pedestalBezel';
  return m;
}
/**
 * [p17] 四只车削黄铜球脚（嵌线那份收了反射的黄铜，和上下两道主黄铜分主次）：高 FOOT_H，落在台面上，座底悬空 FOOT_H。
 *   外形 = 扁圆球 + 细颈 + 顶上一片托盘，托盘往上伸进座脚圆凸（交线藏在里面）。脚心放在座身外缘（R − 0.02），球肚探出座脚圆凸约 0.33。
 *   方位 = 默认机位 ±45° 再隔 90°：正面一对、背后一对（像家具正面照：前两只脚 + 脚间露出座底的暗缝 = 托起来）。
 *   试过「正前一只 + 左右轮廓各一只」：轮廓上那两只被座脚圆凸挡住，正面只剩中间一只。
 *   试过木脚：脚在台面接触阴影最暗的一圈里，同色的木头和暗缝糊成一片，全景只读成两个小鼓包；黄铜球脚映桌面暖光，一眼是脚。
 */
function addFeet(g, H, R, mat) {
  const T = BASE_TOP, fh = FOOT_H;
  // [scene·r2] 球脚放大（全景里只读成四颗小钉）：横向 1.3 → 1.7（最鼓处半径 0.55 → 0.71），球身随 FOOT_H 0.36 → 0.44 等比拉高（原轮廓按 0.36 画的，y 乘 FOOT_H / 0.36）
  const ky = fh / 0.36;
  const prof = [[0, 0], [0.26, 0], [0.31, 0.012], [0.35, 0.04], [0.4, 0.09], [0.42, 0.14], [0.41, 0.19], [0.36, 0.235], [0.29, 0.262],
    [0.25, 0.276], [0.24, 0.29], [0.3, 0.3], [0.33, 0.315], [0.335, 0.34], [0.31, 0.36]].map(([x, y]) => [x * 1.7, y * ky]).concat([[0.3 * 1.7, fh + 0.06], [0, fh + 0.06]]);   // 托盘往上伸进座脚圆凸 0.06（交线藏在里面）
  const geo = lathe(prof, LUXE.low ? 20 : 32);
  geo.computeVertexNormals();
  const yb = T - H;
  for (let k = 0; k < 4; k++) {
    const az = 0.32 + Math.PI / 4 + k * Math.PI / 2, r = R - 0.08;   // [scene·r2] 脚胖了，脚心往里收 0.06（球肚探出座脚圆凸的量和原来差不多，不显得往外撇）
    const f = new THREE.Mesh(geo, mat);
    f.position.set(Math.sin(az) * r, yb, Math.cos(az) * r);
    f.rotation.y = az;
    f.name = 'pedestalFoot';
    g.add(f);
  }
}

/** 精装黄铜：拉丝面（各向异性，旋压同心纹 / 沿柄直纹）+ 抛光边（原共享黄铜）。都跟礼盒款金属走 */
let LUXE_KEY_MATS = null;
function luxeKeyMats() {
  if (LUXE_KEY_MATS) return LUXE_KEY_MATS;
  const { brass, brassEngr, noPoint } = mats();
  const mk = (base, o) => { const m = base.clone(); Object.assign(m, o); noPoint(m); registerMetal(m, 'main'); return m; };
  const aniso = spunAnisoTexture(), bump = escutcheonBump();
  for (const t of [aniso, bump]) { t.repeat.set(1 / 1.6, 1 / 1.6); t.offset.set(0.5, 0.5); }
  // 第 1 阶段（第八轮美术 / 艺术总监：精装钥匙发橙、太亮、几乎没有明暗，抢了岛里的灯）：
  //   各向异性把房间柔光带沿旋压纹拉成整圈亮环，盘面一大片同时进高光 → R 通道先饱和 = 发橙、发平。
  //   拉丝强度 0.85 → 0.3（柄 0.45 → 0.15）、粗糙度反而略降（拉丝纹更清楚，暗处映出暗房间 = 有明暗），反射 × envMul：
  //   盘面 / 柄 0.7、杆 0.6、抛光件（环、领圈、轴环、盘边）0.72。钥匙比默认版大 1.27 倍，同样的反射强度亮像素多 1.6 倍
  const face = mk(brass, { anisotropy: 0.3, anisotropyMap: aniso, bumpMap: bump, bumpScale: 2.2 });
  face.userData.roughAdd = -0.04; face.userData.envMul = 0.7;
  const blade = mk(brassEngr, { anisotropy: 0.15 });
  blade.userData.roughAdd = -0.04; blade.userData.envMul = 0.7;
  const polish = mk(brass, {});
  polish.userData.envMul = 0.72;
  // 钥匙杆：卷草刻花（同一张卷草图转 90°，沿杆走，绕杆 3 道）
  const fil = brassEngr.bumpMap.clone(); fil.needsUpdate = true;
  fil.wrapS = fil.wrapT = THREE.RepeatWrapping; fil.center.set(0.5, 0.5); fil.rotation = Math.PI / 2; fil.repeat.set(3, 1.6);
  const shaft = mk(brass, { bumpMap: fil, bumpScale: 3.0 });
  shaft.userData.envMul = 0.6;
  for (const m of [face, blade, shaft, polish]) { m.envMapIntensity *= m.userData.envMul; m.roughness += m.userData.roughAdd || 0; }
  LUXE_KEY_MATS = { face, blade, shaft, polish };
  return LUXE_KEY_MATS;
}
/** 精装钥匙身：16 瓣扇贝钥匙座（挤出 + 圆倒角）+ 中心衬套 + 6 颗圆头一字螺钉 + 带领圈的刻花杆 + 倒角更圆的柄 */
function luxeKeyBody(k, alongX) {
  const { brass, brassEngr, brassDark } = mats();
  const LM = luxeKeyMats();
  const R0 = 0.7, LOB = 0.07;
  const pts = [];
  for (let i = 0; i < 256; i++) { const a = (i / 256) * Math.PI * 2, r = R0 + LOB * Math.sqrt(Math.abs(Math.cos(8 * a))); pts.push(new THREE.Vector2(Math.cos(a) * r, Math.sin(a) * r)); }
  const plate = new THREE.ExtrudeGeometry(new THREE.Shape(pts), { depth: 0.06, bevelEnabled: true, bevelThickness: 0.04, bevelSize: 0.04, bevelSegments: 4, curveSegments: 4 });
  plate.rotateY(Math.PI / 2); plate.translate(0.04, 0, 0);          // 挤出方向 → +x，背面贴座身
  // 中心衬套（钥匙孔）：带两道台阶。第一个子件必须是共享黄铜（stage/index.js 拿 key.children[0].material 当经线材质）
  const boss = alongX(lathe([[0.31, 0.13], [0.31, 0.16], [0.28, 0.19], [0.24, 0.2], [0.22, 0.24], [0.2, 0.28], [0.15, 0.3], [0, 0.3]], 48));
  k.add(new THREE.Mesh(boss, brass));
  k.add(new THREE.Mesh(plate, [LM.face, LM.polish]));                      // 组 0 = 正反两面（拉丝 + 刻花），组 1 = 侧边与倒角（抛光）
  // 6 颗圆头一字螺钉（落在扇贝内的外圈刻线上）
  for (let i = 0; i < 6; i++) {
    const a = Math.PI / 6 + i * Math.PI / 3, y = Math.sin(a) * 0.6, z = Math.cos(a) * 0.6;
    const sc = new THREE.Mesh(new THREE.SphereGeometry(0.062, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), brass);
    sc.rotation.z = -Math.PI / 2; sc.scale.y = 0.55; sc.position.set(0.14, y, z);
    k.add(sc);
    const slot = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.1, 0.016), brassDark);
    slot.position.set(0.168, y, z); slot.rotation.x = a * 1.7;
    k.add(slot);
  }
  // 杆：贴座一道领圈 + 刻花杆身 + 近柄的轴环
  const collar = alongX(lathe([[0.15, 0.28], [0.19, 0.3], [0.2, 0.35], [0.18, 0.4], [0.15, 0.42], [0, 0.42]], 32));
  k.add(new THREE.Mesh(collar, LM.polish));
  const shaft = alongX(lathe([[0.135, 0.4], [0.135, 1.0], [0, 1.0]], 32));
  k.add(new THREE.Mesh(shaft, LM.shaft));
  const ring = alongX(lathe([[0.135, 1.0], [0.2, 1.03], [0.22, 1.1], [0.2, 1.17], [0.17, 1.2], [0.17, 1.28], [0, 1.28]], 32));
  k.add(new THREE.Mesh(ring, LM.polish));
  // 柄：倒角更大、更圆（5 段），拉丝沿柄
  const { sh, x0, x1 } = bladeShape();
  const blade = new THREE.ExtrudeGeometry(sh, { depth: 0.07, bevelEnabled: true, bevelThickness: 0.045, bevelSize: 0.04, bevelSegments: 5, curveSegments: 20 });
  blade.translate(0, 0, -0.035);
  const bt = brassEngr.bumpMap; bt.repeat.set(1 / (x1 - x0), 1 / 1.28); bt.offset.set(-x0 / (x1 - x0), 0.64 / 1.28);
  k.add(new THREE.Mesh(blade, [LM.blade, LM.polish]));
}

/** 发条钥匙：局部 +x 朝外（轴向），+y 向上。尺寸照参考：钥匙座直径约 1.8、两环外径约 1.25、整柄高约 2.8 */
export function buildKey() {
  const { brass, brassEngr, brassDark } = mats();
  const k = new THREE.Group();
  const alongX = (geo) => { geo.rotateZ(-Math.PI / 2); return geo; };       // 车削轴 y → x
  if (LUXE.base) { luxeKeyBody(k, alongX); return finishKey(k, luxeKeyMats().polish); }   // 精装：柄（双环 / 心形）用收了反射的抛光黄铜
  // 钥匙座：带斜边的圆盘 + 中心凸台
  const plate = alongX(lathe([[0, 0], [0.88, 0], [0.88, 0.05], [0.8, 0.12], [0.34, 0.13], [0.3, 0.24], [0.2, 0.27], [0, 0.27]], 64));
  k.add(new THREE.Mesh(plate, brass));
  // 四颗一字螺丝
  for (let i = 0; i < 4; i++) {
    const a = Math.PI / 4 + i * Math.PI / 2;
    const sc = new THREE.Mesh(new THREE.SphereGeometry(0.075, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), brass);
    sc.rotation.z = -Math.PI / 2; sc.scale.y = 0.6; sc.position.set(0.12, Math.sin(a) * 0.6, Math.cos(a) * 0.6);
    k.add(sc);
    const slot = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.12, 0.018), brassDark);
    slot.position.set(0.16, Math.sin(a) * 0.6, Math.cos(a) * 0.6); slot.rotation.x = a * 1.7;
    k.add(slot);
  }
  // 轴与轴环
  const shaft = alongX(lathe([[0, 0.2], [0.15, 0.2], [0.15, 1.0], [0.2, 1.04], [0.22, 1.1], [0.2, 1.16], [0.17, 1.2], [0.17, 1.28], [0, 1.28]], 24));
  k.add(new THREE.Mesh(shaft, brass));
  // 雕花柄：两侧内凹、上下尖角的盾形，挤出带倒角
  const { sh, x0, x1 } = bladeShape();
  const blade = new THREE.ExtrudeGeometry(sh, { depth: 0.08, bevelEnabled: true, bevelThickness: 0.035, bevelSize: 0.03, bevelSegments: 3, curveSegments: 16 });
  blade.translate(0, 0, -0.04);
  const bt = brassEngr.bumpMap; bt.repeat.set(1 / (x1 - x0), 1 / 1.28); bt.offset.set(-x0 / (x1 - x0), 0.64 / 1.28);
  k.add(new THREE.Mesh(blade, brassEngr));
  return finishKey(k, brass);
}
/** 钥匙柄两款 + 收尾（原样 / 精装共用） */
function finishKey(k, brass) {
  // —— 钥匙柄（第六轮 F：双环 / 心形两款，同一外框；切换只改可见性，钥匙对象不换，main.js 拿着的引用一直有效）——
  const handles = {};
  // 双环（默认）：两个圆环，圆角方截面，车削后转到 xy 平面
  {
    const h = new THREE.Group(); h.name = 'handle:doubleRing';
    const ringGeo = () => {
      const g2 = lathe([[0.4, -0.08], [0.6, -0.08], [0.64, -0.04], [0.64, 0.04], [0.6, 0.08], [0.4, 0.08], [0.37, 0.04], [0.37, -0.04], [0.4, -0.08]], 64);
      g2.rotateX(Math.PI / 2);
      return g2;
    };
    for (const sy of [1, -1]) {
      const ring = new THREE.Mesh(ringGeo(), brass);
      ring.position.set(2.42, sy * 0.66, 0);
      h.add(ring);
    }
    // 两环相接处的小结
    const knot = new THREE.Mesh(new THREE.SphereGeometry(0.14, 16, 12), brass); knot.position.set(2.05, 0, 0); knot.scale.set(1, 1.2, 0.75); h.add(knot);
    handles.doubleRing = h;
  }
  // 心形：尖朝轴、两瓣朝外；外框和双环一样（x 1.9–3.06、y ±1.3），中间镂空，笔画最细处 ≥ 环管宽（0.27）
  {
    const h = new THREE.Group(); h.name = 'handle:heart';
    // 参数心形：hx ∈ ±16（我们的 y），hy ∈ [−17, 12]（我们的 x，尖在 −17）。外形 x = 2.42 + (hy + 5)·0.04 → 1.94–3.10，y = hx·0.08 → ±1.28。
    // 镂空 = 同形缩到 0.38 倍、绕 hy = −6 缩：尖、凹口处笔画都 ≈ 0.27（= 环管宽），两侧 ≈ 0.8。
    const SX = 0.04, SY = 0.08, CX = 2.42, F = 0.38, C0 = -6;
    const heartPts = (f) => {
      const pts = [];
      for (let i = 0; i < 128; i++) {
        const t = (i / 128) * Math.PI * 2;
        const hx = 16 * Math.pow(Math.sin(t), 3);
        const hy = 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t);
        pts.push(new THREE.Vector2(CX + (C0 + 5) * SX + (hy - C0) * SX * f, hx * SY * f));
      }
      return pts;
    };
    const outer = new THREE.Shape(heartPts(1));
    const hole = new THREE.Path(heartPts(F).reverse());
    outer.holes.push(hole);
    const geo = new THREE.ExtrudeGeometry(outer, { depth: 0.1, bevelEnabled: true, bevelThickness: 0.05, bevelSize: 0.045, bevelSegments: 4, curveSegments: 48 });
    geo.translate(0, 0, -0.05);
    h.add(new THREE.Mesh(geo, brass));
    // 心尖和柄之间的小结（和双环同位）
    const knot = new THREE.Mesh(new THREE.SphereGeometry(0.13, 16, 12), brass); knot.position.set(2.04, 0, 0); knot.scale.set(1.1, 1, 0.8); h.add(knot);
    h.visible = false;
    handles.heart = h;
  }
  for (const h of Object.values(handles)) k.add(h);
  k.userData.handles = handles;
  k.traverse((o) => { if (o.isMesh) o.castShadow = false; });
  return k;
}

/** 换钥匙柄（name ∈ doubleRing | heart；不认识的按默认） */
export function setKeyHandle(key, name) {
  const H = key && key.userData.handles;
  if (!H) return;
  const pick = H[name] ? name : 'doubleRing';
  for (const [n, g] of Object.entries(H)) g.visible = n === pick;
}

/** 罩顶钮：收住经线的顶端。底在 y = 0（贴罩顶外表面），朝 +y；跟礼盒款金属（同一份共享黄铜材质） */
export function buildKnob() {
  const { brass } = mats();
  const prof = [[0, -0.06], [0.62, -0.06], [0.6, -0.02], [0.5, 0.04], [0.36, 0.08], [0.22, 0.12], [0.16, 0.18], [0.15, 0.24],
    [0.2, 0.29], [0.24, 0.36], [0.25, 0.44], [0.22, 0.53], [0.15, 0.6], [0.07, 0.64], [0.05, 0.7], [0.07, 0.76], [0.04, 0.82], [0, 0.84]];
  const geo = lathe(prof, 48);
  geo.computeVertexNormals();
  const m = new THREE.Mesh(geo, brass);
  m.castShadow = false; m.name = 'domeKnob';
  return m;
}
